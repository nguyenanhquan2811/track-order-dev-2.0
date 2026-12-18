import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { Prisma, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { NOTIFICATION_EVENT_CODES } from "@/modules/notifications/catalog";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { publishCommittedOrderMutation } from "@/modules/orders/application/commands/mutationSupport";
import { resolvePublicTrackingGrant } from "@/modules/tracking/application/resolvePublicTrackingGrant";
import { TRACKING_SCOPES } from "@/modules/tracking/domain/scopes";
import { readPaymentEnvironmentFlags, resolvePaymentFeatures } from "../config";
import { publishCommittedPublicPaymentSignal } from "../publicRealtime";
import { publicResult } from "@/modules/tracking/domain/publicResult";

const ALLOWED_EVIDENCE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
] as const;
const MAX_EVIDENCE_FILE_SIZE = 5 * 1024 * 1024;
const EVIDENCE_TICKET_TTL_MS = 10 * 60 * 1000;

const issueEvidenceSchema = z.object({
  files: z.array(z.object({
    mimeType: z.enum(ALLOWED_EVIDENCE_MIME_TYPES),
    sizeBytes: z.number().int().positive().max(MAX_EVIDENCE_FILE_SIZE),
  })).min(1).max(3),
});

const finalizeEvidenceSchema = z.object({
  mutationId: z.string().uuid(),
  ticketIds: z.array(z.string().uuid()).min(1).max(3),
  note: z.string().trim().max(1000).optional().nullable(),
}).superRefine((value, context) => {
  if (new Set(value.ticketIds).size !== value.ticketIds.length) {
    context.addIssue({ code: "custom", path: ["ticketIds"], message: "Danh sách ảnh có mục bị trùng." });
  }
});

export class PublicPaymentEvidenceError extends Error {
  constructor(
    public readonly status: 400 | 403 | 404 | 409 | 410 | 503,
    message: string,
  ) {
    super(message);
    this.name = "PublicPaymentEvidenceError";
  }
}

function evidenceBucket(): string {
  return process.env.PAYMENT_EVIDENCE_BUCKET?.trim() || "payment-evidence";
}

function extensionForMime(mimeType: typeof ALLOWED_EVIDENCE_MIME_TYPES[number]): string {
  if (mimeType === "image/jpeg") return "jpg";
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/heif") return "heif";
  return "heic";
}

async function requireEvidenceIntent(rawToken: string) {
  const grantResult = await resolvePublicTrackingGrant(rawToken, TRACKING_SCOPES.PAYMENT_EVIDENCE_CREATE);
  if (!grantResult.success) return grantResult;
  const grant = grantResult.data;
  const [intent, settings] = await Promise.all([
    prisma.paymentIntent.findFirst({
      where: { orderId: grant.orderId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: {
        order: {
          select: { orderStatus: true, paymentStatus: true },
        },
        providerRequest: {
          select: { status: true, readyAt: true },
        },
        evidenceSubmissions: { select: { id: true }, take: 1 },
      },
    }),
    prisma.paymentSettings.findUnique({ where: { id: 1 } }),
  ]);
  const features = resolvePaymentFeatures(readPaymentEnvironmentFlags(), {
    autoApprovalEnabled: settings?.autoApprovalEnabled ?? false,
    evidenceEnabled: settings?.evidenceEnabled ?? false,
  });
  if (!features.evidence) {
    return publicResult.failure(404, "Gửi ảnh thanh toán hiện chưa được bật.");
  }
  if (!intent || intent.status !== "ACTIVE") {
    return publicResult.failure(409, "Yêu cầu thanh toán này không còn nhận ảnh xác nhận.");
  }
  if (intent.order.orderStatus === "CANCELLED") {
    return publicResult.failure(409, "Đơn hàng đã hủy nên không thể gửi ảnh thanh toán.");
  }
  if (intent.order.paymentStatus === "PAID") {
    return publicResult.failure(409, "Thanh toán đã được xác nhận; bạn không cần gửi thêm ảnh.");
  }
  if (intent.order.paymentStatus === "CASH") {
    return publicResult.failure(409, "Đơn hàng được ghi nhận thanh toán bằng tiền mặt.");
  }
  if (intent.evidenceSubmissions.length > 0) {
    return publicResult.failure(409, "Ảnh thanh toán đã được gửi trước đó và đang chờ kiểm tra.");
  }
  if (intent.provider === "PAYOS" && (
    intent.providerRequest?.status !== "READY"
    || !intent.providerRequest.readyAt
  )) {
    return publicResult.failure(409, "Mã QR thanh toán vẫn đang được chuẩn bị.");
  }
  const evidenceDelayStartedAt = intent.provider === "PAYOS"
    ? intent.providerRequest!.readyAt!
    : intent.createdAt;
  const availableAt = new Date(
    evidenceDelayStartedAt.getTime() + (settings?.evidenceDelayMinutes ?? 15) * 60_000,
  );
  if (availableAt > new Date()) {
    return publicResult.failure(
      409,
      `Bạn có thể gửi ảnh sau ${availableAt.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}. Hệ thống vẫn đang chờ ngân hàng cập nhật.`,
    );
  }
  return publicResult.success({ grant, intent }, "Yêu cầu thanh toán có thể nhận ảnh xác nhận.");
}

export async function issuePublicEvidenceUploadUrls(rawToken: string, input: unknown) {
  const parsed = issueEvidenceSchema.safeParse(input);
  if (!parsed.success) {
    return publicResult.failure(400, "Thông tin ảnh không hợp lệ. Chỉ chọn tối đa 3 ảnh, mỗi ảnh không quá 5 MB.");
  }
  const required = await requireEvidenceIntent(rawToken);
  if (!required.success) return required;
  const { grant, intent } = required.data;
  try {
    const data = parsed.data;
    const bucket = evidenceBucket();
    const expiresAt = new Date(Date.now() + EVIDENCE_TICKET_TTL_MS);
    const tickets = data.files.map((file) => {
      const id = randomUUID();
      return {
        id,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        path: `payments/${intent.publicId}/evidence/${id}.${extensionForMime(file.mimeType)}`,
      };
    });

    await prisma.paymentEvidenceUploadTicket.createMany({
      data: tickets.map((ticket) => ({
        id: ticket.id,
        paymentIntentId: intent.id,
        trackingTokenId: grant.tokenId,
        storageBucket: bucket,
        storageKey: ticket.path,
        expectedMimeType: ticket.mimeType,
        expectedSizeBytes: ticket.sizeBytes,
        expiresAt,
      })),
    });

    const uploads = [];
    for (const ticket of tickets) {
      const { data: signed, error } = await supabaseAdmin.storage
        .from(bucket)
        .createSignedUploadUrl(ticket.path);
      if (error || !signed) {
        await prisma.paymentEvidenceUploadTicket.deleteMany({
          where: { id: { in: tickets.map((item) => item.id) }, consumedAt: null },
        }).catch(() => undefined);
        return publicResult.failure(503, "Dịch vụ tải ảnh đang gián đoạn. Vui lòng thử lại sau.");
      }
      uploads.push({
        ticketId: ticket.id,
        bucket,
        path: ticket.path,
        token: signed.token,
        expiresAt: expiresAt.toISOString(),
      });
    }
    return publicResult.success(uploads, "Chuẩn bị tải ảnh thanh toán thành công.");
  } catch {
    return publicResult.failure(500, "Chưa thể chuẩn bị tải ảnh. Vui lòng thử lại sau.");
  }
}

interface VerifiedEvidenceFile {
  ticketId: string;
  storageBucket: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

async function verifyEvidenceObject(ticket: {
  id: string;
  storageBucket: string;
  storageKey: string;
  expectedMimeType: string;
  expectedSizeBytes: number;
}) {
  const storage = supabaseAdmin.storage.from(ticket.storageBucket);
  const [{ data: objectInfo, error: infoError }, { data: blob, error: downloadError }] = await Promise.all([
    storage.info(ticket.storageKey),
    storage.download(ticket.storageKey),
  ]);
  if (infoError || !objectInfo || downloadError || !blob) {
    return publicResult.failure(400, "Không tìm thấy một ảnh đã tải lên. Vui lòng chọn ảnh và thử lại.");
  }
  const bytes = Buffer.from(await blob.arrayBuffer());
  const metadata = (objectInfo.metadata ?? {}) as { size?: number; mimetype?: string };
  const actualSize = Number(metadata.size ?? bytes.byteLength);
  const actualMime = String(metadata.mimetype ?? blob.type ?? "").toLowerCase();
  if (actualSize !== ticket.expectedSizeBytes || bytes.byteLength !== ticket.expectedSizeBytes) {
    return publicResult.failure(400, "Kích thước ảnh không khớp với tệp đã chọn.");
  }
  if (actualMime && actualMime !== ticket.expectedMimeType.toLowerCase()) {
    return publicResult.failure(400, "Định dạng ảnh không khớp với tệp đã chọn.");
  }
  return publicResult.success({
    ticketId: ticket.id,
    storageBucket: ticket.storageBucket,
    storageKey: ticket.storageKey,
    mimeType: ticket.expectedMimeType,
    sizeBytes: ticket.expectedSizeBytes,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  }, "Xác minh ảnh thanh toán thành công.");
}

export async function finalizePublicPaymentEvidence(rawToken: string, input: unknown) {
  const parsed = finalizeEvidenceSchema.safeParse(input);
  if (!parsed.success) {
    return publicResult.failure(400, "Thông tin gửi xác nhận không hợp lệ. Vui lòng kiểm tra ảnh và ghi chú.");
  }
  const grantResult = await resolvePublicTrackingGrant(rawToken, TRACKING_SCOPES.PAYMENT_EVIDENCE_CREATE);
  if (!grantResult.success) return grantResult;
  const grant = grantResult.data;
  const data = parsed.data;
  try {
    const existingMutation = await prisma.paymentEvidenceSubmission.findUnique({
    where: { mutationId: data.mutationId },
    select: {
      publicId: true,
      paymentIntent: { select: { orderId: true } },
      trackingTokenId: true,
    },
  });
  if (existingMutation) {
    if (
      existingMutation.paymentIntent.orderId !== grant.orderId
      || existingMutation.trackingTokenId !== grant.tokenId
    ) {
      return publicResult.failure(409, "Mã gửi ảnh đã được sử dụng cho một yêu cầu thanh toán khác.");
    }
    return publicResult.success(
      { submissionId: existingMutation.publicId, unchanged: true as const },
      "Ảnh thanh toán đã được ghi nhận trước đó.",
    );
  }

  const tickets = await prisma.paymentEvidenceUploadTicket.findMany({
    where: { id: { in: data.ticketIds } },
    orderBy: { createdAt: "asc" },
  });
  if (tickets.length !== data.ticketIds.length) {
    return publicResult.failure(400, "Một hoặc nhiều lượt tải ảnh không hợp lệ.");
  }
  const first = tickets[0];
  if (tickets.some((ticket) =>
    ticket.paymentIntentId !== first.paymentIntentId
    || ticket.trackingTokenId !== grant.tokenId
    || ticket.consumedAt !== null
    || ticket.expiresAt <= new Date()
  )) {
    return publicResult.failure(410, "Lượt tải ảnh đã hết hạn hoặc đã được sử dụng. Vui lòng chọn ảnh lại.");
  }
  const intent = await prisma.paymentIntent.findUnique({
    where: { id: first.paymentIntentId },
    select: { orderId: true },
  });
  if (!intent || intent.orderId !== grant.orderId) {
    return publicResult.failure(403, "Ảnh không thuộc yêu cầu thanh toán của link này.");
  }

  const verifiedFiles: VerifiedEvidenceFile[] = [];
  for (const ticket of tickets) {
    const verified = await verifyEvidenceObject(ticket);
    if (!verified.success) return verified;
    verifiedFiles.push(verified.data);
  }
  const now = new Date();
  const committed = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${grant.orderId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "payment_intents" WHERE "id" = ${first.paymentIntentId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "payment_evidence_upload_tickets" WHERE "id" IN (${Prisma.join(data.ticketIds)}) ORDER BY "id" FOR UPDATE`;

    const retry = await tx.paymentEvidenceSubmission.findUnique({
      where: { mutationId: data.mutationId },
      select: {
        publicId: true,
        paymentIntentId: true,
        trackingTokenId: true,
      },
    });
    if (retry) {
      if (
        retry.paymentIntentId !== first.paymentIntentId
        || retry.trackingTokenId !== grant.tokenId
      ) {
        return publicResult.failure(409, "Mã gửi ảnh đã được sử dụng cho một yêu cầu thanh toán khác.");
      }
      return publicResult.success(
        { submissionId: retry.publicId, mutation: null },
        "Ảnh thanh toán đã được ghi nhận trước đó.",
      );
    }

    const [currentOrder, currentIntent, currentTickets, priorSubmission] = await Promise.all([
      tx.order.findUnique({ where: { id: grant.orderId } }),
      tx.paymentIntent.findUnique({ where: { id: first.paymentIntentId } }),
      tx.paymentEvidenceUploadTicket.findMany({ where: { id: { in: data.ticketIds } } }),
      tx.paymentEvidenceSubmission.findUnique({ where: { paymentIntentId: first.paymentIntentId } }),
    ]);
    if (!currentOrder || !currentIntent || currentIntent.orderId !== currentOrder.id) {
      return publicResult.failure(404, "Không tìm thấy yêu cầu thanh toán.");
    }
    if (priorSubmission) {
      return publicResult.failure(409, "Ảnh thanh toán đã được gửi trước đó và đang chờ kiểm tra.");
    }
    if (currentIntent.status !== "ACTIVE" || currentOrder.orderStatus === "CANCELLED") {
      return publicResult.failure(409, "Yêu cầu thanh toán này không còn nhận ảnh xác nhận.");
    }
    if (currentOrder.paymentStatus === "PAID") {
      return publicResult.failure(409, "Thanh toán đã được xác nhận; bạn không cần gửi thêm ảnh.");
    }
    if (currentTickets.length !== data.ticketIds.length || currentTickets.some((ticket) =>
      ticket.consumedAt !== null || ticket.expiresAt <= now || ticket.trackingTokenId !== grant.tokenId
    )) {
      return publicResult.failure(410, "Lượt tải ảnh đã hết hạn hoặc đã được sử dụng.");
    }

    const submission = await tx.paymentEvidenceSubmission.create({
      data: {
        paymentIntentId: currentIntent.id,
        trackingTokenId: grant.tokenId,
        mutationId: data.mutationId,
        customerNote: data.note?.trim() || null,
        files: {
          create: verifiedFiles.map((file) => ({
            storageBucket: file.storageBucket,
            storageKey: file.storageKey,
            mimeType: file.mimeType,
            sizeBytes: file.sizeBytes,
            sha256: file.sha256,
          })),
        },
      },
      select: { publicId: true },
    });
    await tx.paymentEvidenceUploadTicket.updateMany({
      where: { id: { in: data.ticketIds }, consumedAt: null },
      data: { consumedAt: now },
    });

    const shouldAwaitApproval = currentOrder.paymentStatus !== "AWAIT_APPROVAL";
    if (shouldAwaitApproval) {
      await tx.order.update({
        where: { id: currentOrder.id },
        data: { paymentStatus: "AWAIT_APPROVAL", version: { increment: 1 } },
      });
    }
    const log = await tx.orderStatusLog.create({
      data: {
        orderId: currentOrder.id,
        fromStatus: currentOrder.orderStatus,
        toStatus: currentOrder.orderStatus,
        fromPayment: currentOrder.paymentStatus,
        toPayment: "AWAIT_APPROVAL",
        note: `Khách hàng đã gửi ${verifiedFiles.length} ảnh xác nhận thanh toán`,
        changedById: null,
        typeNotification: TypeNotification.PAYMENT_ACTIVITY,
      },
      select: { id: true },
    });
    await tx.paymentAuditEvent.create({
      data: {
        eventType: "PAYMENT_EVIDENCE_SUBMITTED",
        orderId: currentOrder.id,
        paymentIntentId: currentIntent.id,
        actorType: "CUSTOMER",
        actorDisplay: "Khách hàng",
        decisionSource: "CUSTOMER",
        metadata: { fileCount: verifiedFiles.length, hasNote: Boolean(data.note?.trim()) },
      },
    });
    const notificationBatch = await prepareOrderNotifications(tx, [{
      eventCode: NOTIFICATION_EVENT_CODES.PAYMENT_ACTIVITY,
      typeNotification: TypeNotification.PAYMENT_ACTIVITY,
      orderId: currentOrder.id,
      orderCode: currentOrder.orderCode,
      orderCreatorId: currentOrder.createdById,
      currentDeliveryPersonId: currentOrder.deliveryPersonId,
      oldDeliveryPersonId: currentOrder.deliveryPersonId,
      newDeliveryPersonId: currentOrder.deliveryPersonId,
      actor: { id: null, name: "Khách hàng", type: "CUSTOMER" },
      logId: log.id,
      toStatus: currentOrder.orderStatus,
      toPayment: "AWAIT_APPROVAL",
    }]);
    return publicResult.success({
      submissionId: submission.publicId,
      mutation: {
        orderId: currentOrder.id,
        orderCode: currentOrder.orderCode,
        createdById: currentOrder.createdById,
        logId: log.id,
        typeNotification: TypeNotification.PAYMENT_ACTIVITY,
        recipients: notificationBatch.recipients,
        pushDeliveryIds: notificationBatch.pushDeliveryIds,
        version: currentOrder.version + (shouldAwaitApproval ? 1 : 0),
        publicPaymentId: currentIntent.publicId,
      },
    }, "Ghi nhận ảnh thanh toán thành công.");
  });

  if (!committed.success) return committed;
  const committedData = committed.data;
  if (committedData.mutation) {
    publishCommittedOrderMutation({ id: 0, name: "Khách hàng" }, committedData.mutation);
    publishCommittedPublicPaymentSignal({
      publicPaymentId: committedData.mutation.publicPaymentId,
      publicStatus: "AWAIT_APPROVAL",
      updatedAt: now.toISOString(),
      evidenceSubmitted: true,
    });
  }
  return publicResult.success(
    { submissionId: committedData.submissionId },
    "Ghi nhận ảnh thanh toán thành công.",
  );
  } catch {
    return publicResult.failure(500, "Chưa thể ghi nhận ảnh thanh toán. Vui lòng thử lại sau.");
  }
}
