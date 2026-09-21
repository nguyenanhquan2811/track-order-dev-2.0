import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { processWebhookInboxItem } from "./ingest";
import { readPaymentEnvironmentFlags } from "../config";

const MAX_INBOX_ATTEMPTS = 8;

async function claimInbox(limit: number): Promise<bigint[]> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: bigint }>>`
      SELECT "id"
      FROM "webhook_inbox"
      WHERE (
        ("status" IN ('RECEIVED', 'RETRY') AND "nextAttemptAt" <= NOW())
        OR ("status" = 'PROCESSING' AND "lockedAt" < NOW() - INTERVAL '5 minutes')
      )
      AND "attemptCount" < ${MAX_INBOX_ATTEMPTS}
      ORDER BY "receivedAt" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT ${limit}
    `;
    const ids = rows.map((row) => row.id);
    if (ids.length > 0) {
      await tx.webhookInbox.updateMany({
        where: { id: { in: ids } },
        data: { status: "PROCESSING", lockedAt: new Date() },
      });
    }
    return ids;
  });
}

export async function processPaymentInboxBatch(limit = 25) {
  const safeLimit = Math.max(1, Math.min(limit, 100));
  const startedAt = new Date();
  await prisma.paymentWorkerState.upsert({
    select: { id: true },
    where: { id: "inbox" },
    update: { lastAttemptAt: startedAt },
    create: { id: "inbox", lastAttemptAt: startedAt },
  });
  const ids = await claimInbox(safeLimit);
  let processed = 0;
  let failed = 0;
  for (const id of ids) {
    try {
      await processWebhookInboxItem(id);
      processed += 1;
    } catch {
      failed += 1;
      const inbox = await prisma.webhookInbox.findUnique({
        where: { id },
        select: { attemptCount: true },
      });
      if ((inbox?.attemptCount ?? 0) >= MAX_INBOX_ATTEMPTS) {
        await prisma.$transaction(async (tx) => {
          await tx.webhookInbox.update({ select: { id: true }, where: { id }, data: { status: "FAILED", lockedAt: null } });
          const transaction = await tx.bankTransaction.findFirst({ where: { webhookInboxId: id }, select: { id: true } });
          if (transaction) {
            const existing = await tx.paymentReviewCase.findFirst({
              where: { bankTransactionId: transaction.id, reason: "PROCESSING_FAILED", status: "OPEN" },
              select: { id: true },
            });
            if (!existing) {
              await tx.paymentReviewCase.create({
                select: { id: true },
                data: { bankTransactionId: transaction.id, reason: "PROCESSING_FAILED" },
              });
            }
            await tx.bankTransaction.update({ select: { id: true }, where: { id: transaction.id }, data: { status: "NEEDS_REVIEW" } });
          }
        });
      }
    }
  }
  await prisma.paymentWorkerState.upsert({
    select: { id: true },
    where: { id: "inbox" },
    update: {
      lastSuccessAt: new Date(),
      health: failed > 0 ? "DEGRADED" : "HEALTHY",
      lastError: failed > 0 ? `${failed} mục trong hàng đợi xử lý thất bại.` : null,
      lastProcessedCount: processed,
    },
    create: {
      id: "inbox",
      lastSuccessAt: new Date(),
      health: failed > 0 ? "DEGRADED" : "HEALTHY",
      lastError: failed > 0 ? `${failed} mục trong hàng đợi xử lý thất bại.` : null,
      lastProcessedCount: processed,
    },
  });
  return { claimed: ids.length, processed, failed };
}

export async function getPaymentHealthSnapshot() {
  const [workers, oldestInbox, reviewQueueSize, reviewByReason, oldestUnreconciled, lastInbox, providerRequestBacklog] = await Promise.all([
    prisma.paymentWorkerState.findMany({ orderBy: { id: "asc" } }),
    prisma.webhookInbox.findFirst({
      where: { status: { in: ["RECEIVED", "PROCESSING", "RETRY"] } },
      orderBy: { receivedAt: "asc" },
      select: { receivedAt: true },
    }),
    prisma.paymentReviewCase.count({ where: { status: "OPEN" } }),
    prisma.paymentReviewCase.groupBy({
      by: ["reason"],
      where: { status: "OPEN" },
      _count: { _all: true },
      orderBy: { reason: "asc" },
    }),
    prisma.bankTransaction.findFirst({
      where: { reconciliationStatus: "UNRECONCILED" },
      orderBy: { occurredAt: "asc" },
      select: { occurredAt: true },
    }),
    prisma.webhookInbox.findFirst({ orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }),
    prisma.paymentProviderRequest.count({
      where: { status: { in: ["PENDING", "PROVISIONING", "RETRY", "CANCEL_PENDING", "FAILED"] } },
    }),
  ]);
  const flags = readPaymentEnvironmentFlags();
  const now = Date.now();
  const workerMap = new Map(workers.map((worker) => [worker.id, worker]));
  const issues: string[] = [];
  if (workers.some((worker) => worker.health === "FAILED")) {
    issues.push("Có worker thanh toán đang báo lỗi.");
  }
  if (flags.featureEnabled && flags.webhookIngestEnabled) {
    const inboxSuccess = workerMap.get("inbox")?.lastSuccessAt?.getTime() ?? 0;
    const reconciliationSuccess = workerMap.get("reconciliation")?.lastSuccessAt?.getTime() ?? 0;
    if (now - inboxSuccess > 5 * 60_000) issues.push("Worker xử lý webhook chưa chạy thành công trong 5 phút gần đây.");
    if (now - reconciliationSuccess > 30 * 60_000) issues.push("Worker đối soát chưa chạy thành công trong 30 phút gần đây.");
  }
  if (flags.featureEnabled && flags.providerRequestsEnabled) {
    const provisioningSuccess = workerMap.get("provisioning")?.lastSuccessAt?.getTime() ?? 0;
    if (now - provisioningSuccess > 5 * 60_000) {
      issues.push("Worker chuẩn bị yêu cầu payOS chưa chạy thành công trong 5 phút gần đây.");
    }
  }
  const healthy = issues.length === 0;
  return {
    healthy,
    enabled: flags.featureEnabled,
    webhookIngestEnabled: flags.webhookIngestEnabled,
    providerRequestsEnabled: flags.providerRequestsEnabled,
    shadowMode: flags.shadowMode,
    autoApprovalEnvironmentEnabled: flags.autoApprovalEnabled,
    issues,
    lastWebhookReceivedAt: lastInbox?.receivedAt.toISOString() ?? null,
    oldestUnprocessedInboxAt: oldestInbox?.receivedAt.toISOString() ?? null,
    oldestUnprocessedInboxAgeSeconds: oldestInbox
      ? Math.max(0, Math.floor((now - oldestInbox.receivedAt.getTime()) / 1000))
      : null,
    reviewQueueSize,
    providerRequestBacklog,
    reviewByReason: reviewByReason.map((item) => ({ reason: item.reason, count: item._count._all })),
    oldestUnreconciledAt: oldestUnreconciled?.occurredAt.toISOString() ?? null,
    workers: workers.map((worker) => ({
      id: worker.id,
      cursor: worker.apiV2Cursor,
      health: worker.health,
      lastAttemptAt: worker.lastAttemptAt?.toISOString() ?? null,
      lastSuccessAt: worker.lastSuccessAt?.toISOString() ?? null,
      lastError: worker.lastError
        ? "Lần chạy gần nhất gặp lỗi. Vui lòng kiểm tra nhật ký máy chủ."
        : null,
      lastProcessedCount: worker.lastProcessedCount,
    })),
  };
}

export function buildClaimSqlForContractTest() {
  return Prisma.sql`FOR UPDATE SKIP LOCKED`;
}
