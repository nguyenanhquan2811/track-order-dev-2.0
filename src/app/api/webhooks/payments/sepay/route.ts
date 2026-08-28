import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/infrastructure/logger";
import { readActivePaymentProvider, readPaymentEnvironmentFlags } from "@/modules/payments/config";
import {
  persistVerifiedSepayWebhook,
  pickSafeSepayHeaders,
  processWebhookInboxItem,
  sepayWebhookV1Schema,
  verifySepayWebhookSignature,
} from "@/modules/payments/webhooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  const flags = readPaymentEnvironmentFlags();
  if (!flags.featureEnabled || !flags.webhookIngestEnabled || readActivePaymentProvider() !== "SEPAY") {
    return NextResponse.json({ success: false }, { status: 503 });
  }
  const rawBody = await request.text();
  if (!rawBody || Buffer.byteLength(rawBody, "utf8") > 256 * 1024) {
    return NextResponse.json({ success: false }, { status: 400 });
  }
  const verification = verifySepayWebhookSignature({
    rawBody,
    signature: request.headers.get("x-sepay-signature"),
    timestamp: request.headers.get("x-sepay-timestamp"),
    secret: process.env.SEPAY_WEBHOOK_SECRET,
  });
  if (!verification.ok) {
    logger.warn("Webhook SePay bị từ chối", { reason: verification.reason });
    return NextResponse.json({ success: false }, { status: 401 });
  }
  try {
    sepayWebhookV1Schema.parse(JSON.parse(rawBody));
  } catch {
    return NextResponse.json({ success: false }, { status: 400 });
  }
  try {
    const inbox = await persistVerifiedSepayWebhook({
      rawBody,
      deliveryFingerprint: verification.deliveryFingerprint,
      providerTimestamp: new Date(verification.timestamp * 1000),
      safeHeaders: pickSafeSepayHeaders(request.headers),
    });
    try {
      await processWebhookInboxItem(inbox.id);
    } catch {
      logger.warn("Webhook SePay đã được lưu để worker thử lại", { inboxId: inbox.id.toString() });
    }
    return new NextResponse('{"success":true}', {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
