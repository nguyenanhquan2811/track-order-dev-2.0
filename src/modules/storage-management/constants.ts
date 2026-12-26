import type { OrderStatus } from "@prisma/client";

export const DATABASE_LIMIT_BYTES = BigInt(500_000_000);
export const STORAGE_LIMIT_BYTES = BigInt(1_000_000_000);
export const WARNING_PERCENT = 80;
export const CLEANUP_PERCENT = 90;
export const CLEANUP_ORDER_LIMIT = 200;
export const CANCELLED_RETENTION_DAYS = 30;
export const DEFAULT_RETENTION_DAYS = 30;
export const CLEANUP_LEASE_MINUTES = 10;
export const STORAGE_MAX_ATTEMPTS = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

export function cleanupCutoffs(now: Date) {
  return {
    cancelled: new Date(now.getTime() - CANCELLED_RETENTION_DAYS * DAY_MS),
    other: new Date(now.getTime() - DEFAULT_RETENTION_DAYS * DAY_MS),
  };
}

/**
 * Điều kiện chọn đơn gốc đủ hạn dọn 30 ngày:
 * - Không chọn rời đơn con KN (`parentOrderId: null`); đơn con sẽ được dọn cùng cụm đơn gốc.
 * - Không dọn nếu còn phiếu khiếu nại chưa đóng (`RESOLVED`/`CANCELLED`) hoặc phiếu vừa cập nhật chưa quá hạn lưu trữ.
 * - Không dọn nếu còn đơn con KN chưa kết thúc (`DELIVERED`/`CANCELLED`) hoặc vừa phát sinh/cập nhật chưa quá hạn lưu trữ.
 */
export function eligibleRootOrderClusterWhere(cutoffs: { cancelled: Date; other: Date }) {
  return {
    parentOrderId: null,
    complaints: {
      none: {
        OR: [
          { status: { notIn: ["RESOLVED", "CANCELLED"] as ("RESOLVED" | "CANCELLED")[] } },
          { updatedAt: { gt: cutoffs.other } },
        ],
      },
    },
    childOrders: {
      none: {
        OR: [
          { orderStatus: { notIn: ["DELIVERED", "CANCELLED"] as OrderStatus[] } },
          { createdAt: { gt: cutoffs.other } },
          { updatedAt: { gt: cutoffs.other } },
        ],
      },
    },
    OR: [
      { orderStatus: "CANCELLED" as OrderStatus, createdAt: { lte: cutoffs.cancelled } },
      { orderStatus: { not: "CANCELLED" as OrderStatus }, createdAt: { lte: cutoffs.other } },
    ],
  };
}

export function isOrderCleanupEligible(
  order: { orderStatus: OrderStatus; createdAt: Date },
  now: Date,
): boolean {
  const cutoffs = cleanupCutoffs(now);
  return order.createdAt <= (order.orderStatus === "CANCELLED" ? cutoffs.cancelled : cutoffs.other);
}

export function percentage(used: bigint, limit: bigint): number {
  if (limit <= BigInt(0)) return 0;
  return Number((used * BigInt(10_000)) / limit) / 100;
}

export function isCleanupThresholdReached(used: bigint, limit: bigint): boolean {
  return used * BigInt(100) >= limit * BigInt(CLEANUP_PERCENT);
}

export function usageLevel(used: bigint, limit: bigint): "normal" | "warning" | "cleanup" {
  const percent = percentage(used, limit);
  if (percent >= CLEANUP_PERCENT) return "cleanup";
  if (percent >= WARNING_PERCENT) return "warning";
  return "normal";
}

export function hcmRunDate(now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return new Date(`${values.year}-${values.month}-${values.day}T00:00:00.000Z`);
}

export function storageRetryAt(now: Date, attemptCount: number): Date {
  const hours = Math.min(2 ** Math.max(0, attemptCount - 1), 24);
  return new Date(now.getTime() + hours * 60 * 60 * 1000);
}
