import "server-only";

import { createHash, randomBytes } from "node:crypto";

export function createOpaqueTrackingToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(32).toString("base64url");
  return { rawToken, tokenHash: hashTrackingToken(rawToken) };
}

export function hashTrackingToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}
