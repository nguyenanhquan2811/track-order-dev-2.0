import "server-only";

import { NextResponse } from "next/server";
import {
  consumeDistributedRateLimit,
  type DistributedRateLimitInput,
} from "@/infrastructure/distributedRateLimit";
import { apiError } from "@/infrastructure/apiResponse";

export function retryAfterSeconds(resetAt: Date): number {
  return Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000));
}

export async function distributedRateLimitResponse(
  input: DistributedRateLimitInput,
): Promise<NextResponse | null> {
  const result = await consumeDistributedRateLimit(input);
  if (result.allowed) return null;

  return apiError(
    "Quá nhiều yêu cầu. Vui lòng thử lại sau.",
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": String(retryAfterSeconds(result.resetAt)),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(Math.ceil(result.resetAt.getTime() / 1000)),
      },
    },
  );
}
