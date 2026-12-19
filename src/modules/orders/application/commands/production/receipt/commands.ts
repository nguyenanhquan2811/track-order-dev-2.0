import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { orderErrors, orderResult, type OrderOperationFailure, type OrderOperationResult } from "../../../../domain/types";
import { prepareReceiptUpload, ReceiptStorageError, signReceiptViewUrls, verifyReceiptObject } from "../../../../server/productionReceiptStorage";
import { lockOrderForMutation } from "../../orderMutationConcurrency";
import { productionRecord, readActiveProductionCase } from "../lifecycle";
import { issueReceiptSchema, receiptEvidenceSchema, receiptSnapshotSchema, type ReceiptBinding, type ReceiptKind, type ReceiptProof, type ReceiptSnapshot } from "./input";
import { claimVerification, discardUnconsumedReceipt, findReceipt, listVerifiedReceipts, reserveReceipt, saveVerification } from "./repository";

const P = BUSINESS_ACTIONS.PRODUCTION;
const expired = { code: "RECEIPT_TICKET_EXPIRED", message: "Lượt tải ảnh đã hết hạn. Vui lòng tải lại ảnh." };
const busy = { code: "RECEIPT_VERIFY_RETRY", message: "Ảnh đang được kiểm tra. Vui lòng thử lại sau ít giây." };
const limited = { code: "RECEIPT_UPLOAD_LIMIT", message: "Đã đạt giới hạn tải ảnh nhập kho. Vui lòng thử lại sau." };
const storageNotReady = { code: "RECEIPT_STORAGE_NOT_READY", message: "Kho ảnh nhập kho chưa được cấu hình đúng. Vui lòng báo quản trị viên." };
const databaseNotReady = { code: "RECEIPT_DATABASE_NOT_READY", message: "Cơ sở dữ liệu chứng từ nhập kho chưa sẵn sàng. Vui lòng báo quản trị viên." };
const proof = (evidenceId: string, kind: ReceiptKind): ReceiptProof => ({ evidenceId, kind, status: "VERIFIED" });

async function runReceipt<T>(operation: "issue" | "finalize" | "status" | "discard", execute: () => Promise<OrderOperationResult<T>>): Promise<OrderOperationResult<T>> {
  try { return await execute(); } catch (error) {
    if (error instanceof AuthorizationError) {
      return orderResult.failure(error.code === "UNAUTHENTICATED" ? orderErrors.unauthenticated() : orderErrors.forbidden());
    }
    // Only log allowlisted outcomes, never raw exception/provider messages or storage identifiers.
    if (error instanceof ReceiptStorageError) {
      const { reason } = error;
      if (reason === "RECEIPT_OBJECT_NOT_FOUND") return orderResult.failure(orderErrors.uploadNotFound());
      if (reason === "RECEIPT_VERIFIER_BUSY") return orderResult.failure(busy);
      if (reason === "RECEIPT_FILE_TOO_LARGE") {
        return orderResult.failure({ code: reason, message: "Ảnh vượt giới hạn dung lượng của kho ảnh. Vui lòng chọn ảnh nhỏ hơn." });
      }
      logger.error("Production receipt operation failed", { operation, reason });
      if (reason === "RECEIPT_BUCKET_MISSING" || reason === "RECEIPT_BUCKET_NOT_PRIVATE_OR_CONFIGURED") {
        return orderResult.failure(storageNotReady);
      }
      if (reason === "RECEIPT_SIGN_FAILED") {
        return orderResult.failure({ code: reason, message: "Không thể chuẩn bị lượt tải ảnh. Vui lòng thử lại sau." });
      }
      return orderResult.failure(operation === "finalize" ? orderErrors.receiptVerificationUnavailable() : orderErrors.uploadServiceUnavailable());
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2010") {
      const sqlState = error.meta?.code;
      if (sqlState === "42P01" || sqlState === "42501") {
        logger.error("Production receipt operation failed", { operation, reason: "RECEIPT_DATABASE_NOT_READY", sqlState });
        return orderResult.failure(databaseNotReady);
      }
    }
    logger.error("Production receipt operation failed", { operation, reason: "RECEIPT_UNEXPECTED_ERROR" });
    return orderResult.failure(operation === "finalize" ? orderErrors.receiptVerificationUnavailable() : orderErrors.uploadServiceUnavailable());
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
    const allowed = await withScope(parsed.data, async () => orderResult.success(null));
    if (!allowed.success) return allowed;
    const sign = await prepareReceiptUpload(parsed.data.sizeBytes);
    const reserved = await withScope(parsed.data, async (tx, binding) => {
      const row = await reserveReceipt(tx, binding, parsed.data);
      return row ? orderResult.success({ row, binding }) : orderResult.failure(limited);
    });
    if (!reserved.success) return reserved;
    const { row, binding } = reserved.data;
    if (row.expiresAt.getTime() <= Date.now()) return orderResult.failure(expired);
    let ticket;
    try {
      ticket = await sign({ ...binding, evidenceId: row.evidenceId, kind: parsed.data.kind });
    } catch (error) {
      // Signing may have succeeded remotely, but no capability is returned to the browser.
      // Release the active slot; the failed attempt still counts toward rate limits.
      await withScope(parsed.data, async (tx, current) => {
        await discardUnconsumedReceipt(tx, current, row.evidenceId, { pendingOnly: true });
        return orderResult.success(null);
      }).catch(() => logger.warn("Production receipt slot release failed", { reason: "RECEIPT_SIGN_SLOT_RELEASE_FAILED" }));
      throw error;
    }
    // Recheck scope before returning the short-lived-to-the-app upload capability.
    return withScope(parsed.data, async (tx, current) => {
      const pending = await findReceipt(tx, current, row.evidenceId);
      if (!pending?.valid || pending.verified) return orderResult.failure(expired);
      return orderResult.success({ evidenceId: row.evidenceId, expiresAt: row.expiresAt.toISOString(), ...ticket });
    });
  });
}

function rejectUnverifiedReceipt(input: ReceiptSnapshot, evidenceId: string, failure: OrderOperationFailure) {
  return withScope(input, async (tx, current) => {
    const latest = await findReceipt(tx, current, evidenceId);
    if (latest?.verified) return orderResult.success(proof(evidenceId, latest.kind));
    if (latest) await discardUnconsumedReceipt(tx, current, evidenceId, { pendingOnly: true });
    // Release a slot, not the blob. A late upload remains quarantined for cleanup.
    return orderResult.failure(failure);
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
    let digest;
    try {
      digest = await verifyReceiptObject({ ...binding, evidenceId, kind: row.kind }, row);
    } catch (error) {
      if (error instanceof ReceiptStorageError && error.reason === "RECEIPT_OBJECT_NOT_FOUND") {
        return rejectUnverifiedReceipt(parsed.data, evidenceId, orderErrors.uploadNotFound());
      }
      throw error;
    }
    if (!digest) return rejectUnverifiedReceipt(parsed.data, evidenceId, orderErrors.invalidUpload());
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
  return runReceipt("status", async () => {
    const scoped = await withScope(parsed.data, async (tx, binding) => {
      const rows = await listVerifiedReceipts(tx, binding);
      return orderResult.success({ rows, binding });
    });
    if (!scoped.success) return scoped;
    const { rows, binding } = scoped.data;
    const urls = await signReceiptViewUrls(rows.map(({ evidenceId, kind }) => ({ ...binding, evidenceId, kind })));
    return orderResult.success(rows.map(({ evidenceId, kind }, index) => ({
      ...proof(evidenceId, kind),
      viewUrl: urls[index] ?? null,
    })));
  });
}

export async function discardProductionReceipt(input: unknown) {
  const parsed = receiptEvidenceSchema.safeParse(input);
  if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
  return runReceipt("discard", () => withScope(parsed.data, async (tx, binding) => {
    const discarded = await discardUnconsumedReceipt(tx, binding, parsed.data.evidenceId);
    return discarded ? orderResult.success({ discarded: true as const }) : orderResult.failure(orderErrors.invalidUpload());
  }));
}
