import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { orderErrors, orderResult, type OrderOperationResult } from "../../../../domain/types";
import { signReceiptUpload, verifyReceiptObject } from "../../../../server/productionReceiptStorage";
import { lockOrderForMutation } from "../../orderMutationConcurrency";
import { productionRecord, readActiveProductionCase } from "../lifecycle";
import { issueReceiptSchema, receiptEvidenceSchema, receiptSnapshotSchema, type ReceiptBinding, type ReceiptKind, type ReceiptProof, type ReceiptSnapshot } from "./input";
import { claimVerification, discardUnconsumedReceipt, findReceipt, listVerifiedReceipts, reserveReceipt, saveVerification } from "./repository";

const P = BUSINESS_ACTIONS.PRODUCTION;
const expired = { code: "RECEIPT_TICKET_EXPIRED", message: "Lượt tải ảnh đã hết hạn. Vui lòng tải lại ảnh." };
const busy = { code: "RECEIPT_VERIFY_RETRY", message: "Ảnh đang được kiểm tra. Vui lòng thử lại sau ít giây." };
const limited = { code: "RECEIPT_UPLOAD_LIMIT", message: "Đã đạt giới hạn tải ảnh nhập kho. Vui lòng thử lại sau." };
const proof = (evidenceId: string, kind: ReceiptKind): ReceiptProof => ({ evidenceId, kind, status: "VERIFIED" });

async function runReceipt<T>(operation: string, execute: () => Promise<OrderOperationResult<T>>): Promise<OrderOperationResult<T>> {
  try { return await execute(); } catch (error) {
    if (error instanceof AuthorizationError) {
      return orderResult.failure(error.code === "UNAUTHENTICATED" ? orderErrors.unauthenticated() : orderErrors.forbidden());
    }
    // Never log bearer credentials, storage identifiers, or provider payloads.
    logger.error("Production receipt operation failed", { operation, errorType: error instanceof Error ? error.name : "UnknownError" });
    return orderResult.failure(orderErrors.uploadServiceUnavailable());
  }
}

async function withScope<T>(input: ReceiptSnapshot, execute: (tx: Prisma.TransactionClient, b: ReceiptBinding) => Promise<OrderOperationResult<T>>) {
  const actor = await requireActor();
  return prisma.$transaction(async (tx) => {
    const order = await lockOrderForMutation(tx, input.orderId);
    if (!order) return orderResult.failure(orderErrors.forbidden());
    const active = await readActiveProductionCase(tx, order.id);
    const record = productionRecord(order, active);
    const goal = { kind: "record", record } as const;
    if (!active || !authorizeBusinessAction(actor, P.UPLOAD_RECEIPT, goal).allowed) {
      return orderResult.failure(orderErrors.forbidden());
    }
    if (order.version !== input.orderVersion || active.id !== input.case.caseId ||
        active.cycle !== input.case.cycle || active.version !== input.case.caseVersion) {
      return orderResult.failure(orderErrors.versionConflict());
    }
    return execute(tx, {
      actorId: actor.id, orderId: order.id, orderVersion: order.version,
      caseId: active.id, cycle: active.cycle, caseVersion: active.version,
    });
  });
}

export async function issueProductionReceipt(input: unknown) {
  const parsed = issueReceiptSchema.safeParse(input);
  if (!parsed.success) return orderResult.failure(orderErrors.invalidUpload());
  return runReceipt("issue", async () => {
    const reserved = await withScope(parsed.data, async (tx, binding) => {
      const row = await reserveReceipt(tx, binding, parsed.data);
      return row ? orderResult.success({ row, binding }) : orderResult.failure(limited);
    });
    if (!reserved.success) return reserved;
    const { row, binding } = reserved.data;
    if (row.expiresAt.getTime() <= Date.now()) return orderResult.failure(expired);
    const ticket = await signReceiptUpload({ ...binding, evidenceId: row.evidenceId, kind: parsed.data.kind });
    // Recheck scope before returning the short-lived-to-the-app upload capability.
    return withScope(parsed.data, async (tx, current) => {
      const pending = await findReceipt(tx, current, row.evidenceId);
      if (!pending?.valid || pending.verified) return orderResult.failure(expired);
      return orderResult.success({ evidenceId: row.evidenceId, expiresAt: row.expiresAt.toISOString(), ...ticket });
    });
  });
}

export async function finalizeProductionReceipt(input: unknown): Promise<OrderOperationResult<ReceiptProof>> {
  const parsed = receiptEvidenceSchema.safeParse(input);
  if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
  const { evidenceId } = parsed.data;
  return runReceipt("finalize", async () => {
    const preflight = await withScope(parsed.data, async (tx, binding) => {
      const row = await findReceipt(tx, binding, evidenceId);
      if (!row) return orderResult.failure(orderErrors.invalidUpload());
      if (!row.verified && !row.valid) return orderResult.failure(expired);
      if (!row.verified && !await claimVerification(tx, binding, evidenceId)) return orderResult.failure(busy);
      return orderResult.success({ row, binding });
    });
    if (!preflight.success) return preflight;
    const { row, binding } = preflight.data;
    if (row.verified) return orderResult.success(proof(evidenceId, row.kind));
    const digest = await verifyReceiptObject({ ...binding, evidenceId, kind: row.kind }, row);
    if (!digest) return orderResult.failure(orderErrors.invalidUpload());
    return withScope(parsed.data, async (tx, current) => {
      const latest = await findReceipt(tx, current, evidenceId);
      if (!latest) return orderResult.failure(orderErrors.invalidUpload());
      if (latest.verified) return orderResult.success(proof(evidenceId, latest.kind));
      if (!latest.valid || !await saveVerification(tx, current, evidenceId, digest)) return orderResult.failure(expired);
      return orderResult.success(proof(evidenceId, latest.kind));
    });
  });
}

export async function getProductionReceiptStatus(input: unknown) {
  const parsed = receiptSnapshotSchema.safeParse(input);
  if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
  return runReceipt("status", () => withScope(parsed.data, async (tx, binding) => {
    const rows = await listVerifiedReceipts(tx, binding);
    return orderResult.success(rows.map(({ evidenceId, kind }) => proof(evidenceId, kind)));
  }));
}

export async function discardProductionReceipt(input: unknown) {
  const parsed = receiptEvidenceSchema.safeParse(input);
  if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
  return runReceipt("discard", () => withScope(parsed.data, async (tx, binding) => {
    const discarded = await discardUnconsumedReceipt(tx, binding, parsed.data.evidenceId);
    return discarded ? orderResult.success({ discarded: true as const }) : orderResult.failure(orderErrors.invalidUpload());
  }));
}
