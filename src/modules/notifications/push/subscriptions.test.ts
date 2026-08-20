import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  upsert: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@/infrastructure/db", () => ({
  prisma: {
    pushSubscription: mocks,
  },
}));

import {
  deactivatePushSubscription,
  listPushSubscriptions,
  upsertPushSubscription,
} from "./subscriptions";

const endpoint = "https://push.example.test/private-endpoint";
const deviceId = "64c3e4ed-f687-4fa2-82e9-3e221eab4667";
const now = new Date("2026-08-20T01:00:00.000Z");

function safeRecord() {
  return {
    id: 1,
    deviceId,
    deviceLabel: "Chrome desktop",
    active: true,
    expirationTime: null,
    lastSeenAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

describe("push subscription lifecycle", () => {
  beforeEach(() => vi.clearAllMocks());

  it("list chỉ select và trả các field an toàn", async () => {
    mocks.findMany.mockResolvedValue([safeRecord()]);

    const result = await listPushSubscriptions(9);

    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 9 },
      select: expect.not.objectContaining({ endpoint: true, p256dh: true, authKey: true }),
    }));
    expect(result[0]).not.toHaveProperty("endpoint");
    expect(result[0]).not.toHaveProperty("p256dh");
    expect(result[0]).not.toHaveProperty("authKey");
  });

  it("upsert gắn subscription vào actor hiện tại và kích hoạt lại thiết bị", async () => {
    mocks.upsert.mockResolvedValue(safeRecord());

    const result = await upsertPushSubscription(9, {
      deviceId,
      endpoint,
      expirationTime: null,
      keys: { p256dh: "public-key", auth: "auth-key" },
      deviceLabel: "Chrome desktop",
    });

    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { endpoint },
      create: expect.objectContaining({ userId: 9, active: true, authKey: "auth-key" }),
      update: expect.objectContaining({ userId: 9, active: true, authKey: "auth-key" }),
    }));
    expect(result).not.toHaveProperty("endpoint");
  });

  it("DELETE semantics chỉ soft-deactivate đúng thiết bị thuộc actor", async () => {
    mocks.updateMany.mockResolvedValue({ count: 1 });

    await expect(deactivatePushSubscription(9, { deviceId, endpoint }))
      .resolves.toEqual({ deactivated: true });

    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { userId: 9, deviceId, endpoint, active: true },
      data: { active: false },
    });
  });

  it("từ chối endpoint không HTTPS", async () => {
    await expect(upsertPushSubscription(9, {
      deviceId,
      endpoint: "http://push.example.test/subscription",
      expirationTime: null,
      keys: { p256dh: "public-key", auth: "auth-key" },
    })).rejects.toThrow("Push endpoint must use HTTPS");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
