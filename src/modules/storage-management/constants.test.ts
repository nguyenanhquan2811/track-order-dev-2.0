import { OrderStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  DATABASE_LIMIT_BYTES,
  STORAGE_LIMIT_BYTES,
  hcmRunDate,
  isCleanupThresholdReached,
  isOrderCleanupEligible,
  percentage,
  storageRetryAt,
  usageLevel,
} from "./constants";

describe("storage cleanup policy", () => {
  const now = new Date("2026-09-02T05:00:00.000Z");

  it("kích hoạt tại đúng 90%, không kích hoạt ngay dưới ngưỡng", () => {
    expect(isCleanupThresholdReached(BigInt(449_999_999), DATABASE_LIMIT_BYTES)).toBe(false);
    expect(isCleanupThresholdReached(BigInt(450_000_000), DATABASE_LIMIT_BYTES)).toBe(true);
    expect(isCleanupThresholdReached(BigInt(900_000_000), STORAGE_LIMIT_BYTES)).toBe(true);
    expect(percentage(BigInt(450_000_000), DATABASE_LIMIT_BYTES)).toBe(90);
    expect(usageLevel(BigInt(400_000_000), DATABASE_LIMIT_BYTES)).toBe("warning");
  });

  it("CANCELLED đủ 30 ngày và mọi trạng thái khác đủ 90 ngày", () => {
    expect(isOrderCleanupEligible({ orderStatus: OrderStatus.CANCELLED, createdAt: new Date("2026-08-03T05:00:00Z") }, now)).toBe(true);
    expect(isOrderCleanupEligible({ orderStatus: OrderStatus.CANCELLED, createdAt: new Date("2026-08-04T05:00:00Z") }, now)).toBe(false);
    expect(isOrderCleanupEligible({ orderStatus: OrderStatus.DELIVERING, createdAt: new Date("2026-06-04T05:00:00Z") }, now)).toBe(true);
    expect(isOrderCleanupEligible({ orderStatus: OrderStatus.DELIVERED, createdAt: new Date("2026-06-05T05:00:00Z") }, now)).toBe(false);
  });

  it("gom mọi thời điểm trong cùng ngày Việt Nam về một runDate", () => {
    expect(hcmRunDate(new Date("2026-09-01T17:00:00Z")).toISOString()).toBe("2026-09-02T00:00:00.000Z");
    expect(hcmRunDate(new Date("2026-09-02T16:59:59Z")).toISOString()).toBe("2026-09-02T00:00:00.000Z");
  });

  it("backoff tăng lũy tiến và chặn ở 24 giờ", () => {
    expect(storageRetryAt(now, 1).getTime() - now.getTime()).toBe(60 * 60 * 1000);
    expect(storageRetryAt(now, 5).getTime() - now.getTime()).toBe(16 * 60 * 60 * 1000);
    expect(storageRetryAt(now, 10).getTime() - now.getTime()).toBe(24 * 60 * 60 * 1000);
  });
});
