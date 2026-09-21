import "server-only";

import { prisma } from "@/infrastructure/db";
import { readActivePaymentProvider, readPaymentEnvironmentFlags } from "../config";
import { requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { z } from "zod";
import {
  getPayOsGateway,
  normalizePayOsPaymentLinkTransactions,
  PayOsProviderError,
  type PayOsGateway,
} from "../providers/payos";
import { ingestCanonicalProviderTransaction } from "./ingest";
import { processBankTransaction } from "./processTransaction";

const MAX_PROVIDER_ATTEMPTS = 8;

interface RedirectUrls {
  returnUrl: string;
  cancelUrl: string;
}

function readRedirectUrls(): RedirectUrls {
  const returnUrl = process.env.PAYOS_RETURN_URL;
  const cancelUrl = process.env.PAYOS_CANCEL_URL;
  if (!returnUrl || !cancelUrl) throw new PayOsProviderError("Chưa cấu hình URL trả về của payOS.", false);
  for (const value of [returnUrl, cancelUrl]) {
    const url = new URL(value);
    const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url.protocol !== "https:" && !localHttp) {
      throw new PayOsProviderError("URL trả về của payOS không hợp lệ.", false);
    }
  }
  return { returnUrl, cancelUrl };
}

function nextAttempt(attempt: number): Date {
  return new Date(Date.now() + Math.min(60_000 * (2 ** Math.max(0, attempt - 1)), 30 * 60_000));
}

async function markRequestFailure(
  requestId: bigint,
  error: unknown,
  currentAttemptCount: number,
) {
  const attemptCount = currentAttemptCount + 1;
  const retryable = error instanceof PayOsProviderError ? error.retryable : true;
  const terminal = !retryable || attemptCount >= MAX_PROVIDER_ATTEMPTS;
  await prisma.paymentProviderRequest.update({
    select: { id: true },
    where: { id: requestId },
    data: {
      status: terminal ? "FAILED" : "RETRY",
      attemptCount,
      nextAttemptAt: terminal ? new Date("9999-12-31T00:00:00.000Z") : nextAttempt(attemptCount),
      lockedAt: null,
      lastError: error instanceof PayOsProviderError
        ? error.message
        : "Không thể tạo yêu cầu thanh toán payOS.",
    },
  });
}

async function claimProviderRequests(limit: number): Promise<bigint[]> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: bigint }>>`
      SELECT "id"
      FROM "payment_provider_requests"
      WHERE (
        ("status" IN ('PENDING', 'RETRY', 'CANCEL_PENDING') AND "nextAttemptAt" <= NOW())
        OR ("status" = 'PROVISIONING' AND "lockedAt" < NOW() - INTERVAL '5 minutes')
      )
      -- Create failures become terminal after the configured limit. Cancellation is
      -- intentionally retried forever (with capped backoff) because abandoning a
      -- remote payment link would leave a stale QR able to receive money.
      AND ("status" = 'CANCEL_PENDING' OR "attemptCount" < ${MAX_PROVIDER_ATTEMPTS})
      ORDER BY "createdAt" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT ${limit}
    `;
    const ids = rows.map((row) => row.id);
    if (ids.length > 0) {
      await tx.paymentProviderRequest.updateMany({
        where: { id: { in: ids }, status: { in: ["PENDING", "RETRY", "PROVISIONING"] } },
        data: { status: "PROVISIONING", lockedAt: new Date() },
      });
      await tx.paymentProviderRequest.updateMany({
        where: { id: { in: ids }, status: "CANCEL_PENDING" },
        data: { lockedAt: new Date() },
      });
    }
    return ids;
  });
}

export async function processPaymentProviderRequest(
  requestId: bigint,
  dependencies: { gateway?: PayOsGateway; redirectUrls?: RedirectUrls } = {},
) {
  const request = await prisma.paymentProviderRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      paymentIntentId: true,
      provider: true,
      providerOrderCode: true,
      providerPaymentId: true,
      status: true,
      attemptCount: true,
      paymentIntent: {
        select: {
          status: true,
          expectedAmount: true,
          paymentCode: true,
          accountNumberSnapshot: true,
          bankBinSnapshot: true,
        },
      },
    },
  });
  if (!request) return { status: "MISSING" as const };
  if (request.provider !== "PAYOS") return { status: "SKIPPED" as const };

  let gateway: PayOsGateway;
  try {
    gateway = dependencies.gateway ?? getPayOsGateway();
  } catch (error) {
    if (request.status === "CANCEL_PENDING") {
      const attemptCount = request.attemptCount + 1;
      await prisma.paymentProviderRequest.update({
        select: { id: true },
        where: { id: request.id },
        data: {
          status: "CANCEL_PENDING",
          attemptCount,
          nextAttemptAt: nextAttempt(attemptCount),
          lockedAt: null,
          lastError: error instanceof Error ? error.message : "Chưa thể kết nối payOS để hủy yêu cầu.",
        },
      });
    } else {
      await markRequestFailure(request.id, error, request.attemptCount);
    }
    return { status: "RETRY" as const };
  }
  if (request.status === "CANCEL_PENDING") {
    try {
      const providerOrderCode = Number(request.providerOrderCode);
      if (!Number.isSafeInteger(providerOrderCode)) {
        throw new PayOsProviderError("Mã yêu cầu payOS vượt giới hạn an toàn.", false);
      }
      const remoteIdentifier = request.providerPaymentId ?? providerOrderCode;
      let remote;
      try {
        remote = await gateway.cancelPaymentRequest(
          remoteIdentifier,
          "Yêu cầu thanh toán trong hệ thống đã đóng",
        );
      } catch {
        // Cancellation may have succeeded remotely, or the link may already be
        // PAID/terminal. GET by the same stable identifier makes this idempotent.
        remote = await gateway.getPaymentRequest(remoteIdentifier);
      }
      if (
        (request.providerPaymentId !== null && remote.id !== request.providerPaymentId)
        || BigInt(remote.orderCode) !== request.providerOrderCode
      ) {
        throw new PayOsProviderError("payOS trả về yêu cầu hủy không khớp khóa đối soát.", false);
      }
      for (const transaction of normalizePayOsPaymentLinkTransactions(remote)) {
        const ingested = await ingestCanonicalProviderTransaction(transaction);
        await processBankTransaction(ingested.bankTransactionId);
      }
      if (remote.status === "PAID") {
        await prisma.paymentProviderRequest.update({
          select: { id: true },
          where: { id: request.id },
          data: {
            providerPaymentId: remote.id,
            status: "COMPLETED",
            providerStatus: remote.status,
            lastSyncedAt: new Date(),
            lockedAt: null,
            lastError: null,
          },
        });
        return { status: "COMPLETED" as const };
      }
      if (!["CANCELLED", "EXPIRED"].includes(remote.status)) {
        throw new PayOsProviderError("Yêu cầu payOS cũ chưa được hủy hoàn toàn.", true);
      }
      await prisma.paymentProviderRequest.update({
        select: { id: true },
        where: { id: request.id },
        data: {
          status: "CANCELLED",
          providerPaymentId: remote.id,
          providerStatus: remote.status,
          cancelledAt: new Date(),
          lastSyncedAt: new Date(),
          lockedAt: null,
          lastError: null,
        },
      });
      return { status: "CANCELLED" as const };
    } catch (error) {
      if (error instanceof PayOsProviderError && error.status === 404 && request.providerPaymentId === null) {
        await prisma.paymentProviderRequest.update({
          select: { id: true },
          where: { id: request.id },
          data: {
            status: "CANCELLED",
            providerStatus: "NOT_FOUND",
            cancelledAt: new Date(),
            lastSyncedAt: new Date(),
            lockedAt: null,
            lastError: null,
          },
        });
        return { status: "CANCELLED" as const };
      }
      const attemptCount = request.attemptCount + 1;
      await prisma.paymentProviderRequest.update({
        select: { id: true },
        where: { id: request.id },
        data: {
          status: "CANCEL_PENDING",
          attemptCount,
          nextAttemptAt: nextAttempt(attemptCount),
          lockedAt: null,
          lastError: error instanceof Error ? error.message : "Chưa thể hủy yêu cầu payOS.",
        },
      });
      return { status: "RETRY" as const };
    }
  }

  if (request.paymentIntent.status !== "ACTIVE") {
    await prisma.paymentProviderRequest.update({
      select: { id: true },
      where: { id: request.id },
      data: request.providerPaymentId
        ? { status: "CANCEL_PENDING", nextAttemptAt: new Date(), lockedAt: null }
        : { status: "CANCELLED", cancelledAt: new Date(), lockedAt: null },
    });
    return { status: "CANCEL_PENDING" as const };
  }

  try {
    const redirectUrls = dependencies.redirectUrls ?? readRedirectUrls();
    const providerOrderCode = Number(request.providerOrderCode);
    const amount = Number(request.paymentIntent.expectedAmount);
    if (!Number.isSafeInteger(providerOrderCode) || !Number.isSafeInteger(amount)) {
      throw new PayOsProviderError("Mã hoặc số tiền thanh toán vượt giới hạn payOS.", false);
    }
    const created = await gateway.createPaymentRequest({
      orderCode: providerOrderCode,
      amount,
      description: request.paymentIntent.paymentCode,
      returnUrl: redirectUrls.returnUrl,
      cancelUrl: redirectUrls.cancelUrl,
    });
    if (
      created.orderCode !== providerOrderCode
      || created.amount !== amount
      || created.description.trim().toUpperCase() !== request.paymentIntent.paymentCode
      || created.accountNumber !== request.paymentIntent.accountNumberSnapshot
      || created.bin !== request.paymentIntent.bankBinSnapshot
    ) {
      throw new PayOsProviderError("payOS trả về thông tin không khớp yêu cầu hoặc tài khoản đã cấu hình.", false);
    }
    const now = new Date();
    const persisted = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "payment_intents" WHERE "id" = ${request.paymentIntentId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "payment_provider_requests" WHERE "id" = ${request.id} FOR UPDATE`;
      const [currentIntent, currentRequest] = await Promise.all([
        tx.paymentIntent.findUnique({ where: { id: request.paymentIntentId }, select: { status: true } }),
        tx.paymentProviderRequest.findUnique({ where: { id: request.id }, select: { status: true } }),
      ]);
      if (!currentIntent || !currentRequest) return { status: "ORPHANED" as const };
      const canBecomeReady = currentIntent.status === "ACTIVE" && currentRequest.status === "PROVISIONING";
      await tx.paymentProviderRequest.update({
        select: { id: true },
        where: { id: request.id },
        data: {
          providerPaymentId: created.paymentLinkId,
          providerStatus: created.status,
          qrPayload: created.qrCode,
          checkoutUrl: created.checkoutUrl,
          destinationBin: created.bin,
          destinationAccount: created.accountNumber,
          destinationAccountName: created.accountName,
          status: canBecomeReady ? "READY" : "CANCEL_PENDING",
          nextAttemptAt: canBecomeReady ? undefined : now,
          readyAt: now,
          lastSyncedAt: now,
          lockedAt: null,
          lastError: null,
        },
      });
      return { status: canBecomeReady ? "READY" as const : "CANCEL_PENDING" as const };
    });
    if (persisted.status === "ORPHANED") {
      // The local request was deleted while the provider call was in flight.
      // Best-effort cancellation prevents an untracked remote QR from remaining payable.
      await gateway.cancelPaymentRequest(created.paymentLinkId, "Yêu cầu thanh toán cục bộ không còn tồn tại");
      return { status: "CANCELLED" as const };
    }
    return persisted;
  } catch (error) {
    await markRequestFailure(request.id, error, request.attemptCount);
    return { status: "RETRY" as const };
  }
}

export async function processPaymentProviderRequestBatch(limit = 20) {
  const flags = readPaymentEnvironmentFlags();
  if (!flags.featureEnabled || !flags.providerRequestsEnabled || readActivePaymentProvider() !== "PAYOS") {
    return { enabled: false as const, claimed: 0, ready: 0, cancelled: 0, failed: 0 };
  }
  const startedAt = new Date();
  await prisma.paymentWorkerState.upsert({
    select: { id: true },
    where: { id: "provisioning" },
    update: { lastAttemptAt: startedAt },
    create: { id: "provisioning", lastAttemptAt: startedAt },
  });
  const ids = await claimProviderRequests(Math.max(1, Math.min(limit, 100)));
  let ready = 0;
  let cancelled = 0;
  let completed = 0;
  let failed = 0;
  for (const id of ids) {
    const result = await processPaymentProviderRequest(id);
    if (result.status === "READY") ready += 1;
    else if (result.status === "CANCELLED") cancelled += 1;
    else if (result.status === "COMPLETED") completed += 1;
    else if (result.status === "RETRY") failed += 1;
  }
  await prisma.paymentWorkerState.upsert({
    select: { id: true },
    where: { id: "provisioning" },
    update: {
      lastSuccessAt: new Date(),
      health: failed > 0 ? "DEGRADED" : "HEALTHY",
      lastError: failed > 0 ? `${failed} yêu cầu payOS chưa được xử lý.` : null,
      lastProcessedCount: ready + cancelled + completed,
    },
    create: {
      id: "provisioning",
      lastSuccessAt: new Date(),
      health: failed > 0 ? "DEGRADED" : "HEALTHY",
      lastError: failed > 0 ? `${failed} yêu cầu payOS chưa được xử lý.` : null,
      lastProcessedCount: ready + cancelled + completed,
    },
  });
  return { enabled: true as const, claimed: ids.length, ready, cancelled, completed, failed };
}

export function buildProviderRequestClaimSqlForContractTest(): string {
  return "FOR UPDATE SKIP LOCKED";
}

export async function retryPaymentProviderRequest(input: unknown) {
  const actor = await requireActor();
  const paymentIntentId = z.number().int().positive().parse(input);
  const request = await prisma.paymentProviderRequest.findUnique({
    where: { paymentIntentId },
    select: {
      id: true,
      providerPaymentId: true,
      paymentIntent: { select: { status: true, order: { select: { createdById: true, deliveryPersonId: true } } } },
    },
  });
  if (!request || request.paymentIntent.status !== "ACTIVE") {
    throw new Error("Yêu cầu thanh toán không còn khả dụng.");
  }
  if (request.providerPaymentId) {
    throw new Error("Yêu cầu đã có mã payOS và cần được kiểm tra trước khi tạo lại.");
  }
  if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.PROVIDER_REQUEST_RETRY, request.paymentIntent.order).allowed) {
    throw new Error("Bạn không có quyền thử lại yêu cầu thanh toán này.");
  }
  await prisma.paymentProviderRequest.update({
    select: { id: true },
    where: { id: request.id },
    data: {
      status: "PENDING",
      attemptCount: 0,
      nextAttemptAt: new Date(),
      lockedAt: null,
      lastError: null,
    },
  });
  return { success: true as const };
}
