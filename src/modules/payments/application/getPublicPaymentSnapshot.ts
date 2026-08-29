import "server-only";

import type { OrderStatus, PaymentStatus } from "@prisma/client";
import type { PaymentProviderRequestStatus } from "@prisma/client";
import QRCode from "qrcode";
import { prisma } from "@/infrastructure/db";
import { resolvePublicTrackingGrant } from "@/modules/tracking/application/resolvePublicTrackingGrant";
import { TRACKING_SCOPES } from "@/modules/tracking/domain/scopes";
import { readPaymentEnvironmentFlags, resolvePaymentFeatures } from "../config";
import type { PublicPaymentSnapshot, PublicPaymentStatus } from "../publicTypes";
import { buildVietQrQuickLink } from "../qr/vietQr";
import { publicResult } from "@/modules/tracking/domain/publicResult";

const STATUS_LABELS: Record<PublicPaymentStatus, string> = {
  UNAVAILABLE: "Chưa có thông tin thanh toán chuyển khoản",
  NOT_CONFIRMED: "Chưa ghi nhận thanh toán",
  PREPARING_QR: "Đang chuẩn bị mã thanh toán",
  QR_ERROR: "Mã thanh toán tạm thời chưa sẵn sàng",
  VERIFYING: "Đang xác minh giao dịch",
  AWAIT_APPROVAL: "Đang kiểm tra thanh toán",
  PAID: "Thanh toán thành công",
  CASH: "Thanh toán bằng tiền mặt",
  CANCELLED: "Đơn hàng đã hủy",
};

export function resolvePublicStatus(input: {
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  hasOpenReview: boolean;
  providerRequestStatus?: PaymentProviderRequestStatus | null;
  requiresProviderRequest?: boolean;
}): PublicPaymentStatus {
  if (input.orderStatus === "CANCELLED") return "CANCELLED";
  if (input.paymentStatus === "PAID") return "PAID";
  if (input.paymentStatus === "CASH") return "CASH";
  if (input.paymentStatus === "AWAIT_APPROVAL") return "AWAIT_APPROVAL";
  if (input.hasOpenReview) return "VERIFYING";
  if (input.requiresProviderRequest && input.providerRequestStatus === "FAILED") return "QR_ERROR";
  if (input.requiresProviderRequest && input.providerRequestStatus !== "READY") return "PREPARING_QR";
  return "NOT_CONFIRMED";
}

export function arePublicPaymentUpdatesComplete(status: PublicPaymentStatus): boolean {
  return status === "PAID" || status === "CASH" || status === "CANCELLED";
}

function unavailableSnapshot(updatedAt: Date): PublicPaymentSnapshot {
  return {
    available: false,
    updatesComplete: false,
    status: "UNAVAILABLE",
    statusLabel: STATUS_LABELS.UNAVAILABLE,
    amount: null,
    currency: null,
    bank: null,
    qrUrl: null,
    evidence: { enabled: false, submitted: false, availableAt: null },
    updatedAt: updatedAt.toISOString(),
  };
}

export async function getPublicPaymentSnapshot(rawToken: string) {
  const grantResult = await resolvePublicTrackingGrant(rawToken, TRACKING_SCOPES.PAYMENT_VIEW);
  if (!grantResult.success) return grantResult;
  const grant = grantResult.data;
  try {
    const [order, settings] = await Promise.all([
    prisma.order.findUnique({
      where: { id: grant.orderId },
      select: {
        orderStatus: true,
        paymentStatus: true,
        totalAmount: true,
        updatedAt: true,
        paymentIntents: {
          take: 1,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            publicId: true,
            expectedAmount: true,
            currency: true,
            paymentCode: true,
            bankBinSnapshot: true,
            bankNameSnapshot: true,
            accountNumberSnapshot: true,
            accountNameSnapshot: true,
            status: true,
            provider: true,
            createdAt: true,
            updatedAt: true,
            providerRequest: {
              select: {
                status: true,
                qrPayload: true,
                destinationAccount: true,
                destinationAccountName: true,
                readyAt: true,
                updatedAt: true,
              },
            },
            reviewCases: {
              where: { status: "OPEN" },
              select: { id: true },
              take: 1,
            },
            evidenceSubmissions: {
              select: { id: true },
              take: 1,
            },
          },
        },
      },
    }),
    prisma.paymentSettings.findUnique({ where: { id: 1 } }),
  ]);
    if (!order) {
      return publicResult.success(unavailableSnapshot(new Date()), "Đơn hàng chưa có thông tin thanh toán.");
    }

  const features = resolvePaymentFeatures(readPaymentEnvironmentFlags(), {
    autoApprovalEnabled: settings?.autoApprovalEnabled ?? false,
    evidenceEnabled: settings?.evidenceEnabled ?? false,
  });
  const intent = order.paymentIntents[0];
    if (!features.publicQr || !intent || order.totalAmount === null) {
      return publicResult.success(unavailableSnapshot(order.updatedAt), "Đơn hàng chưa có thông tin thanh toán.");
    }

  const status = resolvePublicStatus({
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    hasOpenReview: intent.reviewCases.length > 0,
    providerRequestStatus: intent.providerRequest?.status ?? null,
    requiresProviderRequest: intent.provider === "PAYOS",
  });
  const providerReady = intent.provider !== "PAYOS" || intent.providerRequest?.status === "READY";
  const canShowTransfer = intent.status === "ACTIVE"
    && providerReady
    && status !== "PAID"
    && status !== "CASH"
    && status !== "CANCELLED";
  const amount = status === "CASH"
    ? order.totalAmount.toString()
    : intent.expectedAmount.toString();
  const evidenceAvailableAt = new Date(
    (intent.providerRequest?.readyAt ?? intent.createdAt).getTime()
      + (settings?.evidenceDelayMinutes ?? 15) * 60_000,
  );
  const evidenceEnabled = features.evidence
    && grant.scopes.includes(TRACKING_SCOPES.PAYMENT_EVIDENCE_CREATE)
    && canShowTransfer;

  let qrUrl: string | null = null;
  if (canShowTransfer) {
    qrUrl = intent.provider === "PAYOS" && intent.providerRequest?.qrPayload
      ? await QRCode.toDataURL(intent.providerRequest.qrPayload, { margin: 1, width: 420, errorCorrectionLevel: "M" })
      : buildVietQrQuickLink({
          bankBin: intent.bankBinSnapshot,
          accountNumber: intent.accountNumberSnapshot,
          accountName: intent.accountNameSnapshot,
          expectedAmount: amount,
          paymentCode: intent.paymentCode,
        });
  }
  const destinationAccount = intent.providerRequest?.destinationAccount ?? intent.accountNumberSnapshot;
  const destinationAccountName = intent.providerRequest?.destinationAccountName ?? intent.accountNameSnapshot;
    return publicResult.success({
    available: true,
    updatesComplete: arePublicPaymentUpdatesComplete(status),
    status,
    statusLabel: STATUS_LABELS[status],
    amount,
    currency: "VND" as const,
    bank: canShowTransfer ? {
      bankName: intent.bankNameSnapshot,
      accountNumber: destinationAccount,
      accountName: destinationAccountName,
      paymentCode: intent.paymentCode,
    } : null,
    qrUrl,
    evidence: {
      enabled: evidenceEnabled,
      submitted: intent.evidenceSubmissions.length > 0,
      availableAt: evidenceEnabled ? evidenceAvailableAt.toISOString() : null,
    },
    updatedAt: new Date(Math.max(
      order.updatedAt.getTime(),
      intent.updatedAt.getTime(),
      intent.providerRequest?.updatedAt.getTime() ?? 0,
    )).toISOString(),
    }, "Tải thông tin thanh toán thành công.");
  } catch {
    return publicResult.failure(500, "Chưa thể tải thông tin thanh toán. Vui lòng thử lại sau.");
  }
}
