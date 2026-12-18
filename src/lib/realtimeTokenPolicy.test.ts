import { describe, expect, it } from "vitest";
import {
  getRealtimeTokenRefreshDelay,
  REALTIME_TOKEN_REFRESH_MIN_DELAY_MS,
  REALTIME_TOKEN_TTL_SECONDS,
} from "./realtimeTokenPolicy";

describe("getRealtimeTokenRefreshDelay", () => {
  it("giữ token 30 phút trong khoảng 25 phút trước khi làm mới", () => {
    const now = Date.UTC(2026, 8, 7);
    const expiresAt = now + REALTIME_TOKEN_TTL_SECONDS * 1000;

    expect(getRealtimeTokenRefreshDelay(expiresAt, now)).toBe(25 * 60 * 1000);
  });

  it("không tạo vòng lặp một giây khi đồng hồ client bị lệch", () => {
    const now = Date.UTC(2026, 8, 7);

    expect(getRealtimeTokenRefreshDelay(now - 1, now)).toBe(
      REALTIME_TOKEN_REFRESH_MIN_DELAY_MS,
    );
  });
});
