import { PushDeliveryStatus } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { cleanupPushData } from "./cleanup";

describe("push retention cleanup", () => {
  it("dọn terminal delivery trước rồi chỉ xóa inactive subscription không còn delivery", async () => {
    const calls: string[] = [];
    const db = {
      pushDelivery: {
        deleteMany: vi.fn(async () => { calls.push("deliveries"); return { count: 4 }; }),
      },
      pushSubscription: {
        deleteMany: vi.fn(async () => { calls.push("subscriptions"); return { count: 2 }; }),
      },
    };
    const now = new Date("2026-08-20T00:00:00.000Z");

    await expect(cleanupPushData(now, db as never)).resolves.toEqual({
      deletedDeliveries: 4,
      deletedSubscriptions: 2,
    });

    expect(calls).toEqual(["deliveries", "subscriptions"]);
    expect(db.pushDelivery.deleteMany).toHaveBeenCalledWith({
      where: {
        status: { in: [
          PushDeliveryStatus.SENT,
          PushDeliveryStatus.DEAD,
          PushDeliveryStatus.CANCELLED,
        ] },
        updatedAt: { lt: new Date("2026-07-21T00:00:00.000Z") },
      },
    });
    expect(db.pushSubscription.deleteMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ active: false, deliveries: { none: {} } }),
    }));
  });
});
