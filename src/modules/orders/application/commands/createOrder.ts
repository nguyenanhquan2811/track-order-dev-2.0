import "server-only";

import { OrderStatus, PaymentStatus, Prisma, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requirePermissionV2 } from "@/modules/authz";
import { buildOrderCreatedEvent } from "@/modules/notifications/events/orderLifecycleEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { PERMISSIONS } from "@/permissions/registry";
import { calculateSlaDeadline } from "@/shared/utils/sla";
import { createOrderSchema } from "@/modules/orders/schema";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { OrderOperationError, orderErrors } from "../../domain/types";
import { parseVndAmount } from "@/modules/payments/domain/amount";
import { createPaymentIntent, PaymentConfigurationError } from "@/modules/payments/application/intentLifecycle";
import { logger } from "@/infrastructure/logger";

const CreateOrderCommandSchema = createOrderSchema.extend({
  mutationId: z.string().uuid(),
});

interface CreateOrderResult {
  success: true;
  orderId: number;
  orderCode: string;
  version: number;
  needsPaymentProof: boolean;
}

// Auto add "BH" prefix if not exists
function normalizeOrderCode(value: string): string {
  const normalized = value.trim().toUpperCase();
  return normalized.startsWith("BH") ? normalized : `BH${normalized}`;
}

// Create a new order
export async function createOrderCommand(input: unknown): Promise<CreateOrderResult> {
  // Parse input
  const parsed = CreateOrderCommandSchema.parse(input);
  const actor = await requirePermissionV2(PERMISSIONS.ORDER.CREATE);
  const orderCode = normalizeOrderCode(parsed.orderCode);

  // Validate order code
  if (!/^BH\d{3,5}$/.test(orderCode)) {
    throw orderErrors.invalidOrderCode();
  }
  // Validate payment status
  if (parsed.paymentStatus === PaymentStatus.PAID) {
    throw orderErrors.paidOrderCreation();
  }

  // Idempotency key to prevent duplicate mutations
  const idempotencyKey = `create-order:${actor.id}:${parsed.mutationId}`;
  const previous = await prisma.mutationIdempotency.findUnique({ where: { mutationId: idempotencyKey } });
  if (previous && previous.expiresAt > new Date() && previous.resultHash) {
    return JSON.parse(previous.resultHash) as CreateOrderResult;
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

  try {
    const committed = await prisma.$transaction(async (tx) => {
      const order = await tx.order.create({
        data: {
          orderCode,
          customerName: parsed.customerName,
          orderType: parsed.orderType,
          orderDelivery: parsed.orderDelivery,
          salesNote: parsed.salesNote,
          orderStatus: OrderStatus.CREATED,
          paymentStatus: initialPaymentStatus,
          totalAmount,
          slaDeadline,
          createdById: actor.id,
          createdAt,
        },
      });
      if (initialPaymentStatus !== PaymentStatus.CASH) {
        if (totalAmount === null) throw orderErrors.paymentAmountRequired();
        await createPaymentIntent(tx, {
          orderId: order.id,
          orderCode: order.orderCode,
          amount: totalAmount,
          actor: { id: actor.id, name: actor.name },
          now: createdAt,
        }, { allowUnavailableForOrderCreation: true });
      }
      const log = await tx.orderStatusLog.create({
        data: {
          orderId: order.id,
          fromStatus: null,
          toStatus: OrderStatus.CREATED,
          fromPayment: null,
          toPayment: initialPaymentStatus,
          note: needsPaymentProof
            ? "Khởi tạo đơn; chờ tải chứng từ thanh toán"
            : "Khởi tạo đơn hàng từ hệ thống",
          changedById: actor.id,
          createdAt,
          typeNotification: TypeNotification.CREATE_ORDER,
        },
        select: { id: true },
      });
      const event = buildOrderCreatedEvent({
        orderId: order.id,
        orderCode: order.orderCode,
        orderCreatorId: actor.id,
        currentDeliveryPersonId: null,
        actor: { id: actor.id, name: actor.name },
        logId: log.id,
        toStatus: order.orderStatus,
        toPayment: initialPaymentStatus,
      });
      const notificationBatch = await prepareOrderNotifications(tx, [event]);
      const result: CreateOrderResult = {
        success: true,
        orderId: order.id,
        orderCode: order.orderCode,
        version: order.version,
        needsPaymentProof,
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
    return committed.result;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const concurrentResult = await prisma.mutationIdempotency.findUnique({
        where: { mutationId: idempotencyKey },
        select: { resultHash: true, expiresAt: true },
      });
      if (concurrentResult?.resultHash && concurrentResult.expiresAt > new Date()) {
        return JSON.parse(concurrentResult.resultHash) as CreateOrderResult;
      }
      throw orderErrors.duplicateOrderCode(orderCode);
    }
    if (error instanceof OrderOperationError) throw error;
    if (error instanceof PaymentConfigurationError) throw orderErrors.defaultBankAccountRequired();
    logger.error("Unexpected create-order transaction failure", {
      command: "order.create",
      actorId: actor.id,
      orderCode,
      errorType: error instanceof Error ? error.name : "UnknownError",
      errorCode: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined,
    });
    throw orderErrors.createFailed();
  }
}
