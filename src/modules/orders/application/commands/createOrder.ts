import "server-only";

import { OrderStatus, PaymentStatus, Prisma, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { requireBusinessActionV1 } from "@/modules/authz";
import { buildOrderCreatedEvent } from "@/modules/notifications/events/orderLifecycleEvents";
import { deriveCutOrderCreatedEvent, type OrderNotificationDraft } from "@/modules/notifications/events/productionEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { calculateSlaDeadline } from "@/shared/utils/sla";
import { createOrderSchema } from "@/modules/orders/schema";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { openProductionCase, productionRecord } from "./production/lifecycle";
import { orderErrors, orderResult } from "../../domain/types";
import { parseVndAmount } from "@/modules/payments/domain/amount";
import { createPaymentIntent, PaymentConfigurationError } from "@/modules/payments/application/intentLifecycle";
import { logger } from "@/infrastructure/logger";
import { runOrderOperation } from "../runOrderOperation";

const CreateOrderCommandSchema = createOrderSchema.extend({
  mutationId: z.string().uuid(),
});

interface CreateOrderData {
  orderId: number;
  orderCode: string;
  version: number;
  needsPaymentProof: boolean;
  cutOrderCreated?: boolean;
  productionCaseId?: string;
}

const StoredCreateOrderDataSchema = z.object({
  orderId: z.number().int().positive(),
  orderCode: z.string(),
  version: z.number().int().nonnegative(),
  needsPaymentProof: z.boolean(),
  cutOrderCreated: z.boolean().optional(),
  productionCaseId: z.string().optional(),
});

function parseStoredCreateOrderData(resultHash: string): CreateOrderData | null {
  try {
    const parsed = StoredCreateOrderDataSchema.safeParse(JSON.parse(resultHash));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Auto add "BH" prefix if not exists
function normalizeOrderCode(value: string): string {
  const normalized = value.trim().toUpperCase();
  return normalized.startsWith("BH") ? normalized : `BH${normalized}`;
}

// Create a new order
export async function createOrderCommand(input: unknown) {
  return runOrderOperation("order.create", async () => {
    const parsedResult = CreateOrderCommandSchema.safeParse(input);
    if (!parsedResult.success) return orderResult.failure(orderErrors.invalidInput());
    const parsed = parsedResult.data;
    const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.ORDER.CREATE, undefined);
    if (parsed.cutOrder) {
      const cutOrderDecision = authorizeBusinessAction(
        actor,
        BUSINESS_ACTIONS.PRODUCTION.CREATE_CUT_ORDER,
        {
          kind: "record",
          record: {
            orderId: 1,
            createdById: actor.id,
            deliveryPersonId: null,
            orderStatus: "NO_STOCK",
            activeCase: null,
          },
        },
      );
      if (!cutOrderDecision.allowed) {
        return orderResult.failure(orderErrors.forbidden("Bạn không có quyền lập lệnh cắt."));
      }
    }
    const orderCode = normalizeOrderCode(parsed.orderCode);

    // Validate order code
    // chỉ cho phép order code có đủ 5 số sau chữ BH 
    if (!/^BH\d{5}$/.test(orderCode)) {
      return orderResult.failure(orderErrors.invalidOrderCode());
    }

    // Validate payment status
    if (parsed.paymentStatus === PaymentStatus.PAID) {
      return orderResult.failure(orderErrors.paidOrderCreation());
    }

    // Idempotency key to prevent duplicate mutations
    const idempotencyKey = `create-order:${actor.id}:${parsed.mutationId}`;
    const previous = await prisma.mutationIdempotency.findUnique({ where: { mutationId: idempotencyKey } });
    if (previous && previous.expiresAt > new Date() && previous.resultHash) {
      const previousData = parseStoredCreateOrderData(previous.resultHash);
      if (previousData) {
        return orderResult.success(previousData, "Đơn hàng đã được tạo trước đó.");
      }
    }
    if (previous) {
      await prisma.mutationIdempotency.deleteMany({ where: { id: previous.id } });
    }

    // Calculate SLA deadline
    const createdAt = new Date();
    const slaDeadline = await calculateSlaDeadline(createdAt, parsed.orderType);
    const needsPaymentProof = parsed.paymentStatus === PaymentStatus.AWAIT_APPROVAL;
    const initialPaymentStatus = needsPaymentProof ? PaymentStatus.NOT_CONFIRMED : parsed.paymentStatus;
    const totalAmount = parsed.totalAmount ? parseVndAmount(parsed.totalAmount) : null;
    const hasCutOrder = Boolean(parsed.cutOrder);
    const initialOrderStatus = hasCutOrder ? OrderStatus.CUT_ORDER_CREATED : OrderStatus.CREATED;

    try {
      const committed = await prisma.$transaction(async (tx) => {
        const order = await tx.order.create({
          data: {
            orderCode,
            customerName: parsed.customerName,
            orderType: parsed.orderType,
            orderDelivery: parsed.orderDelivery,
            salesNote: parsed.salesNote,
            orderStatus: initialOrderStatus,
            paymentStatus: initialPaymentStatus,
            totalAmount,
            slaDeadline,
            createdById: actor.id,
            createdAt,
          },
        });
        if (initialPaymentStatus !== PaymentStatus.CASH && totalAmount !== null) {
          await createPaymentIntent(tx, {
            orderId: order.id,
            orderCode: order.orderCode,
            amount: totalAmount,
            actor: { id: actor.id, name: actor.name },
            now: createdAt,
          }, { allowUnavailableForOrderCreation: true });
        }
        const savedCase = parsed.cutOrder
          ? await openProductionCase(
              tx,
              {
                orderId: order.id,
                stage: "CUT_ORDER_CREATED",
                cutOrderText: parsed.cutOrder.cutOrderText,
                requestedSlaText: parsed.cutOrder.requestedSlaText,
              },
              {
                actorId: actor.id,
                action: "CREATE_CUT_ORDER",
                fromStage: null,
                toStage: "CUT_ORDER_CREATED",
              },
              createdAt,
            )
          : null;
        const log = await tx.orderStatusLog.create({
          data: {
            orderId: order.id,
            fromStatus: null,
            toStatus: initialOrderStatus,
            fromPayment: null,
            toPayment: initialPaymentStatus,
            note: hasCutOrder
              ? (needsPaymentProof ? "Chờ tải chứng từ thanh toán" : null)
              : (needsPaymentProof
                ? "Khởi tạo đơn; chờ tải chứng từ thanh toán"
                : "Khởi tạo đơn hàng từ hệ thống"),
            changedById: actor.id,
            createdAt,
            typeNotification: TypeNotification.CREATE_ORDER,
          },
          select: { id: true },
        });
        const notificationEvents: OrderNotificationDraft[] = [
          buildOrderCreatedEvent({
            orderId: order.id,
            orderCode: order.orderCode,
            orderCreatorId: actor.id,
            currentDeliveryPersonId: null,
            actor: { id: actor.id, name: actor.name },
            logId: log.id,
            toStatus: order.orderStatus,
            toPayment: initialPaymentStatus,
          }),
        ];
        if (savedCase) {
          notificationEvents.push(
            deriveCutOrderCreatedEvent(
              productionRecord(order, savedCase),
              order.orderCode,
              { id: actor.id, name: actor.name },
              log.id,
            ),
          );
        }
        const notificationBatch = await prepareOrderNotifications(tx, notificationEvents);
        const result: CreateOrderData = {
          orderId: order.id,
          orderCode: order.orderCode,
          version: order.version,
          needsPaymentProof,
          ...(savedCase ? { cutOrderCreated: true, productionCaseId: savedCase.id } : {}),
        };
        await tx.mutationIdempotency.create({
          data: {
            mutationId: idempotencyKey,
            resultHash: JSON.stringify(result),
            expiresAt: new Date(createdAt.getTime() + 24 * 60 * 60 * 1000),
          },
        });
        return {
          result,
          mutation: {
            orderId: order.id,
            orderCode: order.orderCode,
            createdById: actor.id,
            logId: log.id,
            typeNotification: TypeNotification.CREATE_ORDER,
            recipients: notificationBatch.recipients,
            pushDeliveryIds: notificationBatch.pushDeliveryIds,
            version: order.version,
          },
        };
      });

      publishCommittedOrderMutation(actor, committed.mutation);
      revalidatePath("/");
      revalidatePath("/orders");
      if (committed.result.cutOrderCreated) {
        revalidatePath("/tasks");
        revalidatePath("/orders/production");
        if (committed.result.productionCaseId) {
          revalidatePath(`/orders/production/${committed.result.productionCaseId}`);
        }
      }
      return orderResult.success(
        committed.result,
        committed.result.cutOrderCreated ? "Tạo đơn kèm lệnh cắt thành công." : "Tạo đơn hàng thành công.",
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const concurrentResult = await prisma.mutationIdempotency.findUnique({
          where: { mutationId: idempotencyKey },
          select: { resultHash: true, expiresAt: true },
        });
        if (concurrentResult?.resultHash && concurrentResult.expiresAt > new Date()) {
          const concurrentData = parseStoredCreateOrderData(concurrentResult.resultHash);
          if (concurrentData) {
            return orderResult.success(concurrentData, "Đơn hàng đã được tạo trước đó.");
          }
        }
        return orderResult.failure(orderErrors.duplicateOrderCode(orderCode));
      }
      if (error instanceof PaymentConfigurationError) {
        return orderResult.failure(orderErrors.defaultBankAccountRequired());
      }
      logger.error("Unexpected create-order transaction failure", {
        command: "order.create",
        actorId: actor.id,
        orderCode,
        errorType: error instanceof Error ? error.name : "UnknownError",
        errorCode: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined,
      });
      return orderResult.failure(orderErrors.createFailed());
    }
  }, { inputType: typeof input });
}
