import { beforeEach, describe, expect, it, vi } from "vitest";
import { TypeNotification } from "@prisma/client";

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
