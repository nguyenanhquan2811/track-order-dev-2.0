import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { supabaseAdmin } from "@/lib/supabaseServer";

const RETENTION_DAYS = 90;

export async function runPaymentRetention(now = new Date()) {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  await prisma.paymentWorkerState.upsert({
    where: { id: "retention" },
    update: { lastAttemptAt: now },
    create: { id: "retention", lastAttemptAt: now },
  });

  try {
    const [files, abandonedTickets] = await Promise.all([
      prisma.paymentEvidenceFile.findMany({
        where: { retentionStatus: "ACTIVE", createdAt: { lt: cutoff } },
        take: 100,
        orderBy: { createdAt: "asc" },
        select: { id: true, storageBucket: true, storageKey: true },
      }),
      prisma.paymentEvidenceUploadTicket.findMany({
        where: { consumedAt: null, expiresAt: { lt: now } },
        take: 100,
        orderBy: { expiresAt: "asc" },
        select: { id: true, storageBucket: true, storageKey: true },
      }),
    ]);

    const removable = [
      ...files.flatMap((file) => file.storageKey
        ? [{ kind: "file" as const, id: file.id, bucket: file.storageBucket, key: file.storageKey }]
        : []),
      ...abandonedTickets.map((ticket) => ({
        kind: "ticket" as const,
        id: ticket.id,
        bucket: ticket.storageBucket,
        key: ticket.storageKey,
      })),
    ];
    const removedFileIds: bigint[] = [];
    const removedTicketIds: string[] = [];
    for (const bucket of new Set(removable.map((item) => item.bucket))) {
      const items = removable.filter((item) => item.bucket === bucket);
      if (items.length === 0) continue;
      const { error } = await supabaseAdmin.storage.from(bucket).remove(items.map((item) => item.key));
      if (error) throw new Error("Không thể xóa ảnh thanh toán đã hết thời gian lưu trữ.");
      for (const item of items) {
        if (item.kind === "file") removedFileIds.push(item.id);
        else removedTicketIds.push(item.id);
      }
    }

    const [rawWebhook, evidenceFiles, evidenceSubmissions, expiredTickets, consumedTickets] = await prisma.$transaction([
      prisma.webhookInbox.updateMany({
        where: { receivedAt: { lt: cutoff }, retentionDeletedAt: null },
        data: { rawBody: null, safeHeaders: Prisma.DbNull, retentionDeletedAt: now },
      }),
      prisma.paymentEvidenceFile.updateMany({
        where: { id: { in: removedFileIds }, retentionStatus: "ACTIVE" },
        data: { storageKey: null, retentionStatus: "PURGED", retentionDeletedAt: now },
      }),
      prisma.paymentEvidenceSubmission.updateMany({
        where: { createdAt: { lt: cutoff }, retentionDeletedAt: null },
        data: { customerNote: null, retentionDeletedAt: now },
      }),
      prisma.paymentEvidenceUploadTicket.deleteMany({ where: { id: { in: removedTicketIds }, consumedAt: null } }),
      prisma.paymentEvidenceUploadTicket.deleteMany({ where: { consumedAt: { not: null }, createdAt: { lt: cutoff } } }),
    ]);
    const result = {
      rawWebhookPurged: rawWebhook.count,
      evidenceFilesPurged: evidenceFiles.count,
      evidenceSubmissionsRedacted: evidenceSubmissions.count,
      abandonedTicketsDeleted: expiredTickets.count,
      consumedTicketsDeleted: consumedTickets.count,
    };
    await prisma.paymentWorkerState.update({
      where: { id: "retention" },
      data: {
        lastSuccessAt: new Date(),
        health: "HEALTHY",
        lastError: null,
        lastProcessedCount: Object.values(result).reduce((sum, count) => sum + count, 0),
      },
    });
    return result;
  } catch (error) {
    await prisma.paymentWorkerState.update({
      where: { id: "retention" },
      data: {
        health: "FAILED",
        lastError: "Không thể dọn dữ liệu thanh toán đã hết thời gian lưu trữ.",
      },
    });
    throw error;
  }
}
