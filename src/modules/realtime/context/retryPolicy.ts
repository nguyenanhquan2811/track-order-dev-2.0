export const REALTIME_TOKEN_RETRY_BASE_MS = 30_000;
export const REALTIME_TOKEN_RETRY_MAX_MS = 15 * 60_000;

/** Exponential backoff có jitter để các tab không retry đồng loạt. */
export function getRealtimeTokenRetryDelay(
  attempt: number,
  random: () => number = Math.random,
): number {
  const safeAttempt = Math.max(0, Math.min(20, Math.floor(attempt)));
  const exponentialDelay = Math.min(
    REALTIME_TOKEN_RETRY_MAX_MS,
    REALTIME_TOKEN_RETRY_BASE_MS * (2 ** safeAttempt),
  );
  const jitterMultiplier = 0.8 + Math.max(0, Math.min(1, random())) * 0.4;
  return Math.min(
    REALTIME_TOKEN_RETRY_MAX_MS,
    Math.round(exponentialDelay * jitterMultiplier),
  );
}
