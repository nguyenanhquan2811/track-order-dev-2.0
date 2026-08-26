import { describe, expect, it } from "vitest";
import {
  getRealtimeTokenRetryDelay,
  REALTIME_TOKEN_RETRY_BASE_MS,
  REALTIME_TOKEN_RETRY_MAX_MS,
} from "./retryPolicy";

describe("getRealtimeTokenRetryDelay", () => {
  it("backs off exponentially", () => {
    expect(getRealtimeTokenRetryDelay(0, () => 0.5)).toBe(REALTIME_TOKEN_RETRY_BASE_MS);
    expect(getRealtimeTokenRetryDelay(1, () => 0.5)).toBe(REALTIME_TOKEN_RETRY_BASE_MS * 2);
    expect(getRealtimeTokenRetryDelay(2, () => 0.5)).toBe(REALTIME_TOKEN_RETRY_BASE_MS * 4);
  });

  it("caps the delay", () => {
    expect(getRealtimeTokenRetryDelay(20, () => 1)).toBe(REALTIME_TOKEN_RETRY_MAX_MS);
  });

  it("adds bounded jitter", () => {
    expect(getRealtimeTokenRetryDelay(0, () => 0)).toBe(24_000);
    expect(getRealtimeTokenRetryDelay(0, () => 1)).toBe(36_000);
  });
});
