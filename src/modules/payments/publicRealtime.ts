import "server-only";

import { createHmac } from "node:crypto";
import { after } from "next/server";
import { logger } from "@/infrastructure/logger";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { readPaymentEnvironmentFlags } from "./config";

const PUBLIC_PAYMENT_REALTIME_TTL_SECONDS = 5 * 60;

export interface PublicPaymentRealtimeCredentials {
  accessToken: string;
  accessTokenExpiresAt: number;
  topicToken: string;
}

function hmac(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export function computePublicPaymentTopicToken(publicPaymentId: string): string {
  const secret = process.env.CHANNEL_SECRET;
  if (!secret) throw new Error("Thiếu cấu hình bảo mật cho cập nhật thanh toán trực tiếp.");
  return hmac(`public-payment:${publicPaymentId}`, secret).slice(0, 32);
}

export function createPublicPaymentRealtimeCredentials(
  publicPaymentId: string,
): PublicPaymentRealtimeCredentials | null {
  const flags = readPaymentEnvironmentFlags();
  const jwtSecret = process.env.SUPABASE_JWT_SECRET;
  if (!flags.featureEnabled || !flags.publicRealtimeEnabled || !jwtSecret) return null;

  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + PUBLIC_PAYMENT_REALTIME_TTL_SECONDS;
  const topicToken = computePublicPaymentTopicToken(publicPaymentId);
  const header = { alg: "HS256", typ: "JWT" };
  const payload = {
    aud: "authenticated",
    role: "authenticated",
    sub: `public-payment:${publicPaymentId}`,
    iat: now,
    exp: expiresAt,
    realtime_kind: "public_payment",
    payment_topic: topicToken,
  };
  const encodedHeader = Buffer.from(JSON.stringify(header)).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const unsignedToken = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac("sha256", jwtSecret).update(unsignedToken).digest("base64url");
  return {
    accessToken: `${unsignedToken}.${signature}`,
    accessTokenExpiresAt: expiresAt * 1000,
    topicToken,
  };
}

export interface PublicPaymentSignal {
  publicPaymentId: string;
  publicStatus: "PAID" | "AWAIT_APPROVAL" | "VERIFYING" | "NOT_CONFIRMED" | "CASH" | "CANCELLED";
  updatedAt: string;
  evidenceSubmitted: boolean;
}

async function broadcastPublicPaymentSignal(signal: PublicPaymentSignal): Promise<void> {
  const flags = readPaymentEnvironmentFlags();
  if (!flags.featureEnabled || !flags.publicRealtimeEnabled) return;
  const topicToken = computePublicPaymentTopicToken(signal.publicPaymentId);
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const channel = supabaseAdmin.channel(`public_payment_${topicToken}`, {
      config: { private: true },
    });
    try {
      const result = await channel.httpSend("public_payment_update", signal, { timeout: 5_000 });
      if (result.success) return;
      lastError = new Error(`Supabase từ chối cập nhật trực tiếp ở lần ${attempt}.`);
    } catch (error) {
      lastError = error;
    } finally {
      await supabaseAdmin.removeChannel(channel).catch(() => undefined);
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Không thể phát tín hiệu cập nhật thanh toán trực tiếp.");
}

export function publishCommittedPublicPaymentSignal(signal: PublicPaymentSignal): void {
  after(async () => {
    try {
      await broadcastPublicPaymentSignal(signal);
    } catch (error) {
      logger.error("Không thể phát cập nhật thanh toán công khai sau khi giao dịch đã lưu", {
        publicPaymentId: signal.publicPaymentId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}
