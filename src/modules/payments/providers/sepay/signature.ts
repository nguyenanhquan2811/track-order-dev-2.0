import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type SepaySignatureVerification =
  | { ok: true; timestamp: number; deliveryFingerprint: string }
  | { ok: false; reason: "MISSING_SECRET" | "INVALID_TIMESTAMP" | "STALE_TIMESTAMP" | "INVALID_SIGNATURE_FORMAT" | "SIGNATURE_MISMATCH" };

export interface VerifySepaySignatureInput {
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  secret: string | undefined;
  now?: Date;
  replayWindowSeconds?: number;
}

export function verifySepayWebhookSignature({
  rawBody,
  signature,
  timestamp,
  secret,
  now = new Date(),
  replayWindowSeconds = 300,
}: VerifySepaySignatureInput): SepaySignatureVerification {
  if (!secret) return { ok: false, reason: "MISSING_SECRET" };
  if (!timestamp || !/^[0-9]{10,}$/.test(timestamp)) return { ok: false, reason: "INVALID_TIMESTAMP" };
  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds)) return { ok: false, reason: "INVALID_TIMESTAMP" };
  if (Math.abs(Math.floor(now.getTime() / 1000) - timestampSeconds) > replayWindowSeconds) {
    return { ok: false, reason: "STALE_TIMESTAMP" };
  }
  if (!signature || !/^sha256=[a-f0-9]{64}$/.test(signature)) {
    return { ok: false, reason: "INVALID_SIGNATURE_FORMAT" };
  }
  const expected = `sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex")}`;
  const receivedBuffer = Buffer.from(signature, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (receivedBuffer.length !== expectedBuffer.length || !timingSafeEqual(receivedBuffer, expectedBuffer)) {
    return { ok: false, reason: "SIGNATURE_MISMATCH" };
  }
  return {
    ok: true,
    timestamp: timestampSeconds,
    deliveryFingerprint: createHash("sha256").update(`${timestamp}.${signature}.${rawBody}`, "utf8").digest("hex"),
  };
}

