import { describe, expect, it } from "vitest";
import type { NotificationItem } from "@/modules/orders/types";
import { reconcileNotificationState, type NotificationState } from "./NotificationContext";

function notification(id: number, isRead = false): NotificationItem {
  return {
    notificationId: id,
    userId: 1,
    logId: 0,
    isRead,
    createdAt: new Date(),
    creatorName: "System",
    orderId: id,
    orderCode: `ORDER-${id}`,
    targetUrl: `/orders/${id}`,
    toStatus: null,
    toPayment: null,
    oldDeliveryPersonName: undefined,
    newDeliveryPersonName: undefined,
    presentation: {
      title: `ORDER-${id}`,
      label: "Cập nhật đơn hàng",
      description: "Đơn hàng có cập nhật mới.",
    },
  };
}

describe("reconcileNotificationState", () => {
  it("uses the durable snapshot without double-counting older unread items", () => {
    const state: NotificationState = {
      items: [notification(10), notification(9), notification(8)],
      unreadCount: 3,
      nextCursor: 8,
    };

    const result = reconcileNotificationState(state, {
      type: "SYNC",
      items: [notification(10), notification(9)],
      unreadCount: 3,
      nextCursor: 9,
    });

    expect(result.items.map((item) => item.notificationId)).toEqual([10, 9, 8]);
    expect(result.unreadCount).toBe(3);
  });

  it("preserves a newer realtime item that raced with the API snapshot", () => {
    const state: NotificationState = {
      items: [notification(11), notification(10)],
      unreadCount: 2,
      nextCursor: null,
    };

    const result = reconcileNotificationState(state, {
      type: "SYNC",
      items: [notification(10)],
      unreadCount: 1,
      nextCursor: null,
    });

    expect(result.items.map((item) => item.notificationId)).toEqual([11, 10]);
    expect(result.unreadCount).toBe(2);
  });

  it("accepts server read state as authoritative", () => {
    const state: NotificationState = {
      items: [notification(10)],
      unreadCount: 1,
      nextCursor: null,
    };

    const result = reconcileNotificationState(state, {
      type: "SYNC",
      items: [notification(10, true)],
      unreadCount: 0,
      nextCursor: null,
    });

    expect(result.items[0]?.isRead).toBe(true);
    expect(result.unreadCount).toBe(0);
  });
});
