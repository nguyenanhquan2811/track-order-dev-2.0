import "server-only";

import { OrderStatus, TypeNotification, type Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { deriveCutOrderCreatedEvent } from "@/modules/notifications/events/productionEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { decideProductionTransition, type ProductionReceiptKind, type ProductionStage } from "../../../domain/productionStateMachine";
import { isValidStatusTransition } from "../../../domain/orderStateMachine";
import { orderErrors, orderResult, type OrderOperationResult } from "../../../domain/types";
import { compareAndSwapOrder, lockOrderForMutation } from "../orderMutationConcurrency";
import { publishCommittedOrderMutation } from "../mutationSupport";
import { createProductionSupplierSchema, productionAdvanceSchema } from "./input";
import { openProductionCase, productionRecord, ProductionRollbackError, readActiveProductionCase, recordOrderStatusChange, updateProductionCase } from "./lifecycle";

const P = BUSINESS_ACTIONS.PRODUCTION;

type ProductionAdvanceResult = {
  orderVersion: number;
  caseId: string;
  cycle: number;
  caseVersion: number;
  stage: ProductionStage;
};

/** Internal C1 seam, never passed to a Server Action. Bind verified artifacts to
 * this exact actor/order/case/cycle. Any evidence writes MUST use this tx and
 * throw on failure, never perform irreversible storage/network side effects here.
 * The Order CAS already succeeded; missing evidence throws and rolls it back.
 */
export type VerifyProductionReceipt = (
  tx: Prisma.TransactionClient,
  snapshot: Readonly<{ actorId: number; orderId: number; caseId: string; cycle: number; caseVersion: number; orderVersion: number }>,
) => Promise<readonly ProductionReceiptKind[]>;

const evidenceRequired = { code: "RECEIPT_EVIDENCE_REQUIRED", message: "Cần xác minh ảnh hàng hóa và ảnh phiếu giao hàng trước khi xác nhận nhập kho." };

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
  verifyReceipt?: VerifyProductionReceipt,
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
        // A replay may have become out-of-stage. Only acknowledge stale versions for records this actor may already see.
        if (!matches && decision.reasonCode === "OUT_OF_SCOPE" && authorizeBusinessAction(actor, P.VIEW_DETAIL, { kind: "record", record }).allowed) {
          return orderResult.failure(orderErrors.versionConflict());
        }
        return orderResult.failure(orderErrors.forbidden());
      }
      if (!matches) return orderResult.failure(orderErrors.versionConflict());
      // Scope may be authorized for a missing case only on explicit legacy NO_STOCK initialization.
      if (!activeCase && (data.action !== "CREATE_CUT_ORDER" || order.orderStatus !== OrderStatus.NO_STOCK)) {
        return orderResult.failure(orderErrors.invalidStatusTransition());
      }
      const stage = record.activeCase?.stage ?? "AWAITING_CUT_ORDER";
      let supplierId: string | undefined;
      if (data.action === "CONFIRM_SUPPLIER_ORDER") {
        const supplier = await tx.productionSupplier.findUnique({ where: { id: data.supplierId }, select: { id: true } });
        if (!supplier) return orderResult.failure(orderErrors.invalidInput("Không tìm thấy nhà cung cấp đã chọn."));
        supplierId = supplier.id;
      }
      if (data.action === "CONFIRM_WAREHOUSE_RECEIPT" && !verifyReceipt) return orderResult.failure(evidenceRequired);
      const statusMapping = data.action === "START_CUTTING" ? OrderStatus.PREPARING
        : data.action === "FINISH_CUTTING" ? OrderStatus.PREPARED : undefined;
      if (statusMapping && !isValidStatusTransition(order.orderStatus, statusMapping, order.orderDelivery)) {
        return orderResult.failure(orderErrors.invalidStatusTransition());
      }

      // Validate ordinary transitions before any write; the verifier path below can consume verified receipts in the same tx.
      const candidate = decideProductionTransition({ stage, action: data.action, supplierId });
      if (!candidate.ok && candidate.reason !== "RECEIPT_EVIDENCE_REQUIRED") return orderResult.failure(orderErrors.invalidStatusTransition());
      if (!await compareAndSwapOrder(tx, order, statusMapping ? { orderStatus: statusMapping } : {})) {
        return orderResult.failure(orderErrors.versionConflict());
      }

      let next = candidate;
      if (data.action === "CONFIRM_WAREHOUSE_RECEIPT" && activeCase && verifyReceipt) {
        const verifiedReceiptKinds = await verifyReceipt(tx, {
          actorId: actor.id, orderId: order.id, caseId: activeCase.id, cycle: activeCase.cycle,
          caseVersion: activeCase.version, orderVersion: order.version,
        });
        next = decideProductionTransition({ stage, action: data.action, verifiedReceiptKinds });
      }
      if (!next.ok) throw new ProductionRollbackError(next.reason === "RECEIPT_EVIDENCE_REQUIRED" ? evidenceRequired : orderErrors.invalidStatusTransition());

      const change = {
        stage: next.stage,
        ...(data.action === "CREATE_CUT_ORDER" ? { cutOrderText: data.cutOrderText, requestedSlaText: data.requestedSlaText } : {}),
        ...(supplierId ? { supplierId } : {}),
      };
      const event = { actorId: actor.id, action: data.action, fromStage: activeCase ? stage : null, toStage: next.stage };
      const saved = activeCase
        ? await updateProductionCase(tx, activeCase, change, event)
        : await openProductionCase(tx, { orderId: order.id, ...change }, event);
      const log = statusMapping ? await recordOrderStatusChange(tx, order, statusMapping, actor.id) : undefined;
      if (data.action === "CREATE_CUT_ORDER") {
        const productionRecord = {
          ...record,
          activeCase: {
            id: saved.id, orderId: order.id, cycle: saved.cycle, stage: next.stage, closedAt: null,
          },
        };
        // Same transaction as CAS and audit. The existing worker drains outbox;
        // no new global order broadcast for this production-only step.
        await prepareOrderNotifications(tx, [deriveCutOrderCreatedEvent(productionRecord, order.orderCode, actor)]);
      }
      return orderResult.success({
        result: { orderVersion: order.version + 1, caseId: saved.id, cycle: saved.cycle, caseVersion: saved.version, stage: next.stage },
        order, log,
      });
    });
    if (!committed.success) return committed;

    const { result, order, log } = committed.data;
    try {
      if (log) {
        // Normal order refresh only. No new inbox events or misleading "soạn" push.
        publishCommittedOrderMutation(actor, {
          orderId: order.id, orderCode: order.orderCode, createdById: order.createdById,
          logId: log.id, typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
          recipients: [], pushDeliveryIds: [], version: result.orderVersion,
        });
        revalidatePath("/orders");
      }
      revalidatePath(`/orders/${order.id}`);
      revalidatePath(`/orders/${order.id}/edit`);
      revalidatePath(`/orders/${order.id}/actions`);
      revalidatePath("/orders/production");
      revalidatePath(`/orders/production/${result.caseId}`);
    } catch (error) {
      logger.error("Production changed but post-commit refresh failed", { orderId: order.id, errorType: error instanceof Error ? error.name : "UnknownError" });
    }
    return orderResult.success(result, "Đã cập nhật tiến độ sản xuất.");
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
    const supplier = await prisma.productionSupplier.create({ data: { name: parsed.data.name }, select: { id: true } });
    return orderResult.success({ supplierId: supplier.id }, "Đã thêm nhà cung cấp.");
  });
}
