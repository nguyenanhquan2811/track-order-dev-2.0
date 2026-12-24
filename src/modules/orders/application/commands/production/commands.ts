import "server-only";

import { OrderStatus, PhotoType, TypeNotification } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { deriveProductionStatusEvent } from "@/modules/notifications/events/productionEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import {
  decideProductionTransition,
  type ProductionStage,
  type ProductionTrack,
} from "../../../domain/productionStateMachine";
import { isValidStatusTransition } from "../../../domain/orderStateMachine";
import { orderErrors, orderResult, type OrderOperationResult } from "../../../domain/types";
import { productionTrackLabel } from "../../../productionStageLabels";
import { compareAndSwapOrder, lockOrderForMutation } from "../orderMutationConcurrency";
import { publishCommittedOrderMutation } from "../mutationSupport";
import { createProductionSupplierSchema, productionAdvanceSchema } from "./input";
import {
  openProductionCase,
  productionRecord,
  ProductionRollbackError,
  readActiveProductionCase,
  recordOrderStatusChange,
  updateProductionCase,
} from "./lifecycle";

const P = BUSINESS_ACTIONS.PRODUCTION;

type ProductionAdvanceResult = {
  orderVersion: number;
  caseId: string;
  cycle: number;
  caseVersion: number;
  stage: ProductionStage;
  nextTrack: ProductionTrack;
  orderStatus: OrderStatus;
};

const receiptRequired = {
  code: "RECEIPT_EVIDENCE_REQUIRED",
  message: "Cần chụp hoặc tải lên tối thiểu 1 ảnh xác nhận nhập kho trước khi chuyển sang Đã có hàng.",
};

async function runProductionOperation<T>(label: string, execute: () => Promise<OrderOperationResult<T>>): Promise<OrderOperationResult<T>> {
  try {
    return await execute();
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return orderResult.failure(error.code === "UNAUTHENTICATED" ? orderErrors.unauthenticated() : orderErrors.forbidden());
    }
    if (error instanceof ProductionRollbackError) return orderResult.failure(error.failure);
    logger.error("Unexpected production command failure", { command: label, errorType: error instanceof Error ? error.name : "UnknownError" });
    return orderResult.failure(orderErrors.operationFailed());
  }
}

export async function advanceProductionCommand(
  input: unknown,
): Promise<OrderOperationResult<ProductionAdvanceResult>> {
  const parsed = productionAdvanceSchema.safeParse(input);
  if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
  const data = parsed.data;

  return runProductionOperation(data.action, async () => {
    const actor = await requireActor();
    const committed = await prisma.$transaction(async (tx) => {
      const order = await lockOrderForMutation(tx, data.orderId);
      if (!order) return orderResult.failure(orderErrors.notFound());
      const activeCase = await readActiveProductionCase(tx, order.id);
      const record = productionRecord(order, activeCase);
      const decision = authorizeBusinessAction(actor, P[data.action], { kind: "record", record });
      const matches = order.version === data.orderVersion && (
        data.case === null ? activeCase === null : activeCase !== null &&
        activeCase.id === data.case.caseId && activeCase.cycle === data.case.cycle && activeCase.version === data.case.caseVersion
      );
      if (!decision.allowed) {
        if (!matches && decision.reasonCode === "OUT_OF_SCOPE" && authorizeBusinessAction(actor, P.VIEW_DETAIL, { kind: "record", record }).allowed) {
          return orderResult.failure(orderErrors.versionConflict());
        }
        return orderResult.failure(orderErrors.forbidden());
      }
      if (!matches) return orderResult.failure(orderErrors.versionConflict());
      if (!activeCase && (data.action !== "CREATE_CUT_ORDER" || order.orderStatus !== OrderStatus.NO_STOCK)) {
        return orderResult.failure(orderErrors.invalidStatusTransition());
      }

      const stage = record.activeCase?.stage ?? "AWAITING_CUT_ORDER";
      const currentTrack = record.activeCase?.nextTrack ?? null;
      let supplier: { id: string; name: string } | null = null;
      if (data.action === "START_PULLING") {
        supplier = await tx.productionSupplier.findUnique({
          where: { id: data.supplierId },
          select: { id: true, name: true },
        });
        if (!supplier) {
          return orderResult.failure(orderErrors.invalidInput("Không tìm thấy nhà cung cấp đã chọn."));
        }
      }
      const hasWarehouseReceiptPhoto = data.action === "CONFIRM_WAREHOUSE_RECEIPT"
        ? Boolean(await tx.deliveryPhoto.findFirst({
            where: { orderId: order.id, photoType: PhotoType.WAREHOUSE_RECEIPT },
            select: { id: true },
          }))
        : false;

      const next = decideProductionTransition({
        stage,
        currentTrack,
        action: data.action,
        nextTrack: data.action === "CREATE_CUT_ORDER" ? data.nextTrack : undefined,
        targetTrack: data.action === "SWITCH_TRACK" ? data.targetTrack : undefined,
        supplierId: supplier?.id,
        hasWarehouseReceiptPhoto,
      });
      if (!next.ok) {
        return orderResult.failure(
          next.reason === "RECEIPT_EVIDENCE_REQUIRED"
            ? receiptRequired
            : next.reason === "SUPPLIER_REQUIRED"
              ? orderErrors.invalidInput("Vui lòng chọn nhà cung cấp trước khi chuyển Đang kéo.")
              : orderErrors.invalidStatusTransition(),
        );
      }

      const keepsOrderStatus = data.action === "SWITCH_TRACK" && order.orderStatus === next.orderStatus;
      if (!keepsOrderStatus && !isValidStatusTransition(order.orderStatus, next.orderStatus, order.orderDelivery)) {
        return orderResult.failure(orderErrors.invalidStatusTransition());
      }
      const procurementNote = data.action === "START_PULLING" && data.procurementNote !== undefined
        ? data.procurementNote.trim() || null
        : undefined;
      if (!await compareAndSwapOrder(tx, order, {
        orderStatus: next.orderStatus,
        ...(procurementNote !== undefined ? { procurementNote } : {}),
      })) {
        return orderResult.failure(orderErrors.versionConflict());
      }

      const change = {
        stage: next.stage,
        nextTrack: next.nextTrack,
        ...(data.action === "CREATE_CUT_ORDER"
          ? { cutOrderText: data.cutOrderText, requestedSlaText: data.requestedSlaText }
          : {}),
        ...(supplier ? { supplierId: supplier.id } : {}),
      };
      const transitionAt = new Date();
      const saved = activeCase
        ? await updateProductionCase(tx, activeCase, change)
        : await openProductionCase(tx, { orderId: order.id, ...change }, transitionAt);

      const note = data.action === "CREATE_CUT_ORDER"
        ? `Hướng tiếp theo: ${productionTrackLabel[next.nextTrack]}`
        : data.action === "START_PULLING" && supplier
          ? `Nhà cung cấp: ${supplier.name}`
          : data.action === "SWITCH_TRACK"
            ? keepsOrderStatus
              ? `Đổi hướng lệnh cắt sang ${productionTrackLabel[next.nextTrack]}`
              : `Chuyển hướng từ ${productionTrackLabel[currentTrack === "CUTTING" ? "CUTTING" : "PULLING"]} sang ${productionTrackLabel[next.nextTrack]}`
            : undefined;

      const log = await recordOrderStatusChange(tx, order, next.orderStatus, actor.id, order.paymentStatus, note, transitionAt);
      const updatedRecord = {
        ...record,
        orderStatus: next.orderStatus,
        activeCase: {
          id: saved.id,
          orderId: order.id,
          cycle: saved.cycle,
          stage: next.stage,
          nextTrack: next.nextTrack,
          closedAt: null,
        },
      };
      const notificationBatch = await prepareOrderNotifications(tx, [
        deriveProductionStatusEvent({
          productionRecord: updatedRecord,
          orderCode: order.orderCode,
          toStatus: next.orderStatus,
          toPayment: order.paymentStatus,
          actor: { id: actor.id, name: actor.name },
          logId: log.id,
        }),
      ]);

      return orderResult.success({
        result: {
          orderVersion: order.version + 1,
          caseId: saved.id,
          cycle: saved.cycle,
          caseVersion: saved.version,
          stage: next.stage,
          nextTrack: next.nextTrack,
          orderStatus: next.orderStatus,
        },
        mutation: {
          orderId: order.id,
          orderCode: order.orderCode,
          createdById: order.createdById,
          logId: log.id,
          typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
          recipients: notificationBatch.recipients,
          pushDeliveryIds: notificationBatch.pushDeliveryIds,
          version: order.version + 1,
        },
      });
    });
    if (!committed.success) return committed;

    const { result, mutation } = committed.data;
    try {
      publishCommittedOrderMutation(actor, mutation);
      revalidatePath("/");
      revalidatePath("/orders");
      revalidatePath("/tasks");
      revalidatePath(`/orders/${mutation.orderId}`);
      revalidatePath(`/orders/${mutation.orderId}/edit`);
    } catch (error) {
      logger.error("Production changed but post-commit refresh failed", {
        orderId: mutation.orderId,
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
    }
    return orderResult.success(result, "Đã cập nhật trạng thái đơn hàng.");
  });
}

export async function createProductionSupplierCommand(input: unknown): Promise<OrderOperationResult<{ supplierId: string }>> {
  const parsed = createProductionSupplierSchema.safeParse(input);
  if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
  return runProductionOperation("CREATE_SUPPLIER", async () => {
    const actor = await requireActor();
    if (!authorizeBusinessAction(actor, P.CREATE_SUPPLIER, { kind: "supplier_catalog" }).allowed) {
      return orderResult.failure(orderErrors.forbidden());
    }
    const supplier = await prisma.productionSupplier.create({
      data: { name: parsed.data.name },
      select: { id: true },
    });
    return orderResult.success({ supplierId: supplier.id }, "Đã thêm nhà cung cấp.");
  });
}
