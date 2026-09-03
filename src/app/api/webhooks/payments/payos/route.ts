import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/infrastructure/logger";
import { readActivePaymentProvider, readPaymentEnvironmentFlags } from "@/modules/payments/config";
import { getPayOsGateway, normalizePayOsWebhook, payOsWebhookSchema } from "@/modules/payments/providers/payos";
import type { PayOsWebhook, PayOsWebhookData } from "@/modules/payments/providers/payos/schema";
import {
  persistVerifiedProviderWebhook,
  pickSafePayOsHeaders,
  processWebhookInboxItem,
} from "@/modules/payments/webhooks";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  try {
    const flags = readPaymentEnvironmentFlags();
    if (!flags.featureEnabled || !flags.webhookIngestEnabled || readActivePaymentProvider() !== "PAYOS") {
      return apiError("Webhook thanh toán hiện không khả dụng.", { status: 503 });
    }
    const rawBody = await request.text();
    if (!rawBody || Buffer.byteLength(rawBody, "utf8") > 256 * 1024) {
      return apiError("Dữ liệu webhook không hợp lệ.", { status: 400 });
    }

    // xử lý request từ payos để verify webhook url
    let jsonBody;
    try {
      jsonBody = JSON.parse(rawBody);
    } catch {
      return apiError("Dữ liệu webhook không hợp lệ.", { status: 400 });
    }

    // Xử lý request xác thực (verify) webhook URL từ PayOS Dashboard.
    // LƯU Ý: Sau khi đã cài đặt thành công Webhook trên Dashboard, bạn có thể comment đoạn này lại để đảm bảo endpoint chỉ xử lý giao dịch.
    if (
      jsonBody?.data &&
      typeof jsonBody.data === "object" &&
      "token_key" in jsonBody.data &&
      "checksum_key" in jsonBody.data
    ) {
      logger.info("Đã nhận request xác thực webhook từ payOS");
      return NextResponse.json({ success: true }, { status: 200 });
    }


    let parsed: PayOsWebhook;
    let data: PayOsWebhookData;
    try {
      parsed = payOsWebhookSchema.parse(jsonBody);
      data = await getPayOsGateway().verifyWebhook(parsed);
    } catch (error) {
      logger.warn("Webhook payOS bị từ chối", {
        reason: error instanceof Error ? error.name : "UNKNOWN",
      });
      return apiError("Không thể xác thực webhook thanh toán.", { status: 401 });
    }
    if (!parsed.success || parsed.code !== "00" || data.code !== "00") {
      return apiError("Webhook không biểu thị giao dịch thành công.", { status: 400 });
    }
    const canonical = normalizePayOsWebhook(data);
    const deliveryFingerprint = createHash("sha256")
      .update(`PAYOS\u001f${parsed.signature}\u001f${data.paymentLinkId}\u001f${data.reference}`, "utf8")
      .digest("hex");
    const inbox = await persistVerifiedProviderWebhook({
      provider: "PAYOS",
      rawBody,
      deliveryFingerprint,
      providerTimestamp: new Date(canonical.occurredAt),
      safeHeaders: pickSafePayOsHeaders(request.headers),
    });
    try {
      await processWebhookInboxItem(inbox.id);
    } catch {
      logger.warn("Webhook payOS đã được lưu để worker thử lại", { inboxId: inbox.id.toString() });
    }
    return apiSuccess({}, { status: 200 });
  } catch {
    return apiError("Không thể ghi nhận webhook thanh toán.", { status: 500 });
  }
}
