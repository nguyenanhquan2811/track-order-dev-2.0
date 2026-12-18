import { TypeNotification } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  broadcast: vi.fn(),
  drain: vi.fn(),
  loggerError: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/modules/realtime/actions", () => ({ broadcastOrderUpdate: mocks.broadcast }));
vi.mock("@/modules/notifications/push/drainPushOutbox", () => ({ drainPushOutbox: mocks.drain }));
vi.mock("@/infrastructure/logger", () => ({ logger: { error: mocks.loggerError } }));

import { publishCommittedOrderMutation } from "./mutationSupport";

const actor = {
  id: 7,
  name: "Admin",
  phone: "",
  roleId: 1,
  roleSlug: "admin",
  permissions: [],
  isActive: true,
};

// Mock dữ liệu cho commmit order mutation để test
function mutation(pushDeliveryIds: number[]) {
  return {
    orderId: 10,
    orderCode: "BH00010",
    createdById: 7,
    logId: 20,
    typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
    recipients: [],
    pushDeliveryIds,
    version: 2,
  };
}

describe("committed order publication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.broadcast.mockResolvedValue(undefined);
    mocks.drain.mockResolvedValue({ claimed: 2 });
  });

  it("đăng ký đúng một after và drain aggregate delivery IDs một lần", async () => {
    publishCommittedOrderMutation(actor, mutation([3, 4, 5]));

    expect(mocks.after).toHaveBeenCalledTimes(1);
    const callback = mocks.after.mock.calls[0][0] as () => Promise<void>;
    await callback();

    expect(mocks.broadcast).toHaveBeenCalledTimes(1);
    expect(mocks.drain).toHaveBeenCalledTimes(1);
    expect(mocks.drain).toHaveBeenCalledWith({
      source: "immediate",
      pushDeliveryIds: [3, 4, 5],
      maxDeliveries: 24,
      concurrency: 8,
      timeBudgetMs: 8_000,
    });
  });

  it("không drain toàn queue khi mutation không tạo push delivery", async () => {
    publishCommittedOrderMutation(actor, mutation([]));
    const callback = mocks.after.mock.calls[0][0] as () => Promise<void>;
    await callback();

    expect(mocks.broadcast).toHaveBeenCalledTimes(1);
    expect(mocks.drain).not.toHaveBeenCalled();
  });
});
