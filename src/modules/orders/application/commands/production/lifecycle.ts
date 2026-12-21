import "server-only";

import { OrderStatus, TypeNotification, type Order, type OrderProductionCase, type Prisma } from "@prisma/client";
import type { ProductionRecordContext } from "@/lib/authorization/business-actions";
import { orderErrors, type OrderOperationFailure } from "../../../domain/types";

/** Carry safe business failures out of an interactive transaction to force rollback. */
export class ProductionRollbackError extends Error {
  constructor(readonly failure: OrderOperationFailure) {
    super(failure.message);
  }
}

export function readActiveProductionCase(tx: Prisma.TransactionClient, orderId: number) {
  return tx.orderProductionCase.findFirst({ where: { orderId, closedAt: null } });
}

export function productionRecord(order: Order, activeCase: OrderProductionCase | null): ProductionRecordContext {
  return {
    orderId: order.id,
    orderStatus: order.orderStatus,
    createdById: order.createdById,
    deliveryPersonId: order.deliveryPersonId,
    // B2a validates the persisted shape (including stage code, ID and closedAt).
    activeCase: activeCase as ProductionRecordContext["activeCase"],
  };
}

/** The order row is already locked. STOCK_READY -> PREPARING closes the case cleanly and hands back to main preparation. */
export function planLegacyProductionTransition(order: Order, activeCase: OrderProductionCase | null, to: OrderStatus) {
  if (order.orderStatus === OrderStatus.CREATED && to === OrderStatus.NO_STOCK) {
    return activeCase ? "block" : "open";
  }
  if (order.orderStatus === OrderStatus.STOCK_READY && to === OrderStatus.PREPARING) {
    if (!activeCase) return "none";
    return activeCase.stage === "STOCK_READY" ? "close" : "block";
  }
  if (to === OrderStatus.CANCELLED || to === OrderStatus.CREATED || to === OrderStatus.NO_STOCK) {
    return activeCase ? "close" : "none";
  }
  if (
    activeCase ||
    order.orderStatus === OrderStatus.NO_STOCK ||
    order.orderStatus === OrderStatus.CUT_ORDER_CREATED ||
    order.orderStatus === OrderStatus.SUPPLIER_ORDERED ||
    order.orderStatus === OrderStatus.PULLING ||
    order.orderStatus === OrderStatus.WAREHOUSE_RECEIVED
  ) {
    return "block";
  }
  return "none";
}

/** Call only after a successful Order CAS. Both paths hold that same row lock. */
export async function openProductionCase(
  tx: Prisma.TransactionClient,
  data: Omit<Prisma.OrderProductionCaseUncheckedCreateInput, "id" | "cycle" | "version">,
  event: Pick<Prisma.OrderProductionEventUncheckedCreateInput, "actorId" | "action" | "fromStage" | "toStage">,
  createdAt?: Date,
) {
  const lastCycle = await tx.orderProductionCase.findFirst({
    where: { orderId: data.orderId }, orderBy: { cycle: "desc" }, select: { cycle: true },
  });
  const created = await tx.orderProductionCase.create({
    data: { ...data, cycle: (lastCycle?.cycle ?? 0) + 1, version: 0, ...(createdAt ? { createdAt } : {}) },
  });
  await tx.orderProductionEvent.create({
    data: { ...event, caseId: created.id, version: created.version, ...(createdAt ? { createdAt } : {}) },
  });
  return created;
}

/** A failed case CAS must throw: Order CAS has already written in this transaction. */
export async function updateProductionCase(
  tx: Prisma.TransactionClient,
  activeCase: OrderProductionCase,
  data: Pick<Prisma.OrderProductionCaseUpdateManyMutationInput, "stage" | "closedAt" | "cutOrderText" | "requestedSlaText">
    & { supplierId?: string },
  event: Pick<Prisma.OrderProductionEventUncheckedCreateInput, "actorId" | "action" | "fromStage" | "toStage">,
) {
  const { id, orderId, cycle, version, stage } = activeCase;
  const updated = await tx.orderProductionCase.updateMany({
    where: { id, orderId, cycle, version, stage, closedAt: null },
    data: { ...data, version: { increment: 1 } },
  });
  if (updated.count !== 1) throw new ProductionRollbackError(orderErrors.versionConflict());
  await tx.orderProductionEvent.create({ data: { ...event, caseId: id, version: version + 1 } });
  return { id, cycle, version: version + 1 };
}

/** Same Order audit semantics for legacy transitions and production compatibility mappings. */
export function recordOrderStatusChange(
  tx: Prisma.TransactionClient,
  order: Order,
  toStatus: OrderStatus,
  actorId: number,
  toPayment = order.paymentStatus,
  note?: string | null,
) {
  return tx.orderStatusLog.create({
    data: {
      orderId: order.id,
      fromStatus: order.orderStatus,
      toStatus,
      fromPayment: order.paymentStatus,
      toPayment,
      note,
      changedById: actorId,
      oldDeliveryPersonId: order.deliveryPersonId,
      newDeliveryPersonId: order.deliveryPersonId,
      typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
    },
    select: { id: true },
  });
}
