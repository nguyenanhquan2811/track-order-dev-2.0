import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";
import { NOTIFICATION_EVENT_CODES } from "@/modules/notifications/catalog";

const mocks = vi.hoisted(() => ({
  httpSend: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
}));

vi.mock("@/lib/supabaseServer", () => ({
  supabaseAdmin: {
    channel: mocks.channel,
    removeChannel: mocks.removeChannel,
  },
}));

import { broadcastOrderUpdate } from "./actions";

const payload = {
  orderId: 1,
  orderCode: "ORDER-1",
  version: 1,
  creator: { id: 1, name: "Tester" },
  createById: 1,
  typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
  logId: 1,
};

describe("broadcastOrderUpdate", () => {
  beforeEach(() => {
    process.env.CHANNEL_SECRET = "test-channel-secret";
    mocks.httpSend.mockReset();
    mocks.channel.mockReset();
    mocks.removeChannel.mockReset();
    mocks.channel.mockReturnValue({ httpSend: mocks.httpSend });
    mocks.removeChannel.mockResolvedValue("ok");
  });

  it("uses acknowledged HTTP broadcast", async () => {
    mocks.httpSend.mockResolvedValue({ success: true });

    await broadcastOrderUpdate(payload, []);

    expect(mocks.httpSend).toHaveBeenCalledOnce();
    expect(mocks.httpSend).toHaveBeenCalledWith("order_update", payload, { timeout: 5_000 });
  });

  it("phát presentation đã dựng theo viewerPermissions của recipient", async () => {
    mocks.httpSend.mockResolvedValue({ success: true });

    await broadcastOrderUpdate(payload, [{
      notificationId: 10,
      userId: 20,
      eventId: 30,
      eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERED,
      typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
      createdAt: new Date("2026-08-20T00:00:00.000Z"),
      viewerPermissions: [PERMISSIONS.ORDER.UPDATE_INFOR],
      snapshot: {
        orderId: 1,
        orderCode: "ORDER-1",
        actorName: "Actor",
        customerName: "Khách hàng A",
        deliveryAddress: "123 Đường A",
        currentDeliveryPersonName: "Tài xế B",
        fromStatus: OrderStatus.PREPARED,
        fromPayment: PaymentStatus.NOT_CONFIRMED,
        changeNote: null,
        toStatus: OrderStatus.DELIVERED,
        toPayment: PaymentStatus.PAID,
        oldDeliveryPersonName: null,
        newDeliveryPersonName: "Tài xế B",
      },
    }]);

    expect(mocks.httpSend).toHaveBeenCalledWith(
      "order_update",
      expect.objectContaining({
        presentation: {
          title: "ORDER-1: Tài xế B",
          label: "Trạng thái: Đã giao",
          description: "Actor chuyển từ Đã soạn.",
        },
      }),
      { timeout: 5_000 },
    );
  });

  it("retries once inside the same invocation", async () => {
    mocks.httpSend
      .mockRejectedValueOnce(new Error("temporary"))
      .mockResolvedValueOnce({ success: true });

    await broadcastOrderUpdate(payload, []);

    expect(mocks.httpSend).toHaveBeenCalledTimes(2);
    expect(mocks.removeChannel).toHaveBeenCalledTimes(2);
  });

  it("reports a persistent delivery failure", async () => {
    mocks.httpSend.mockRejectedValue(new Error("offline"));

    await expect(broadcastOrderUpdate(payload, [])).rejects.toThrow(
      "Realtime broadcast failed for 1/1 channels",
    );
    expect(mocks.httpSend).toHaveBeenCalledTimes(2);
  });
});
