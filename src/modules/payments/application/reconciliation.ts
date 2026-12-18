import "server-only";

import { prisma } from "@/infrastructure/db";
import { readActivePaymentProvider, readPaymentEnvironmentFlags } from "../config";
import { fetchSepayTransactionsPage } from "../providers/sepay/client";
import { normalizeSepayApiV2 } from "../providers/sepay/normalize";
import { ingestCanonicalProviderTransaction } from "./ingest";
import { processBankTransaction } from "./processTransaction";
import {
  getPayOsGateway,
  normalizePayOsPaymentLinkTransactions,
  type PayOsGateway,
} from "../providers/payos";

async function runPayOsRecovery({
  limit = 50,
  gateway = getPayOsGateway(),
}: {
  limit?: number;
  gateway?: PayOsGateway;
} = {}) {
  const requests = await prisma.paymentProviderRequest.findMany({
    where: {
      provider: "PAYOS",
      status: "READY",
      paymentIntent: { status: "ACTIVE" },
    },
    orderBy: [{ lastSyncedAt: "asc" }, { id: "asc" }],
    take: Math.max(1, Math.min(limit, 100)),
    select: { id: true, providerPaymentId: true, providerOrderCode: true },
  });
  let processed = 0;
  let recovered = 0;
  let failed = 0;
  for (const request of requests) {
    if (!request.providerPaymentId) continue;
    try {
      const paymentLink = await gateway.getPaymentRequest(request.providerPaymentId);
      if (
        paymentLink.id !== request.providerPaymentId
        || BigInt(paymentLink.orderCode) !== request.providerOrderCode
      ) {
        throw new Error("payOS trả về payment request không khớp khóa đối soát.");
      }
      await prisma.paymentProviderRequest.update({
        select: { id: true },
        where: { id: request.id },
        data: { providerStatus: paymentLink.status, lastSyncedAt: new Date(), lastError: null },
      });
      for (const canonical of normalizePayOsPaymentLinkTransactions(paymentLink)) {
        const ingested = await ingestCanonicalProviderTransaction(canonical);
        await processBankTransaction(ingested.bankTransactionId);
        if (ingested.created) recovered += 1;
        processed += 1;
      }
    } catch {
      failed += 1;
      await prisma.paymentProviderRequest.update({
        select: { id: true },
        where: { id: request.id },
        data: {
          lastSyncedAt: new Date(),
          lastError: "Không thể đồng bộ yêu cầu payOS trong lượt recovery gần nhất.",
        },
      }).catch(() => undefined);
    }
  }
  return { processed, recovered, failed, cursor: null };
}

async function runSepayRecovery({ maxPages = 10 }: { maxPages?: number } = {}) {
  const worker = await prisma.paymentWorkerState.upsert({
    where: { id: "reconciliation" },
    update: { lastAttemptAt: new Date() },
    create: { id: "reconciliation", lastAttemptAt: new Date() },
    select: { apiV2Cursor: true },
  });
  let cursor = worker.apiV2Cursor;
  let processed = 0;
  let recovered = 0;
  for (let batch = 1; batch <= Math.max(1, Math.min(maxPages, 50)); batch += 1) {
    const response = await fetchSepayTransactionsPage({ cursor, page: 1 });
    for (const providerTransaction of response.data) {
      const ingested = await ingestCanonicalProviderTransaction(normalizeSepayApiV2(providerTransaction));
      await processBankTransaction(ingested.bankTransactionId);
      if (ingested.created) recovered += 1;
      processed += 1;
      cursor = providerTransaction.id;
      await prisma.paymentWorkerState.update({ select: { id: true }, where: { id: "reconciliation" }, data: { apiV2Cursor: cursor } });
    }
    if (!response.meta.pagination.has_more) break;
  }
  return { processed, recovered, failed: 0, cursor };
}

export async function runPaymentReconciliation({
  maxPages = 10,
  payOsGateway,
}: {
  maxPages?: number;
  payOsGateway?: PayOsGateway;
} = {}) {
  const flags = readPaymentEnvironmentFlags();
  if (!flags.featureEnabled || !flags.webhookIngestEnabled) {
    return { enabled: false as const, processed: 0, recovered: 0, cursor: null };
  }
  const startedAt = new Date();
  await prisma.paymentWorkerState.upsert({
    select: { id: true },
    where: { id: "reconciliation" },
    update: { lastAttemptAt: startedAt },
    create: { id: "reconciliation", lastAttemptAt: startedAt },
  });
  try {
    const result = readActivePaymentProvider() === "PAYOS"
      ? await runPayOsRecovery({ gateway: payOsGateway })
      : await runSepayRecovery({ maxPages });
    await prisma.paymentWorkerState.update({
      select: { id: true },
      where: { id: "reconciliation" },
      data: {
        ...(result.cursor ? { apiV2Cursor: result.cursor } : {}),
        lastSuccessAt: new Date(),
        health: result.failed > 0 ? "DEGRADED" : "HEALTHY",
        lastError: result.failed > 0
          ? `${result.failed} yêu cầu thanh toán chưa đồng bộ được trong lượt gần nhất.`
          : null,
        lastProcessedCount: result.processed,
      },
    });
    return { enabled: true as const, ...result };
  } catch (error) {
    await prisma.paymentWorkerState.update({
      select: { id: true },
      where: { id: "reconciliation" },
      data: {
        health: "FAILED",
        lastError: "Không thể hoàn tất đồng bộ giao dịch từ nhà cung cấp thanh toán.",
        lastProcessedCount: 0,
      },
    });
    throw error;
  }
}
