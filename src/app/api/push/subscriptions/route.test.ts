import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  list: vi.fn(),
  upsert: vi.fn(),
  deactivate: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({
  AuthorizationError: class AuthorizationError extends Error {},
  requireActor: mocks.requireActor,
}));
vi.mock("@/modules/notifications/push/subscriptions", () => ({
  listPushSubscriptions: mocks.list,
  upsertPushSubscription: mocks.upsert,
  deactivatePushSubscription: mocks.deactivate,
}));
vi.mock("@/infrastructure/httpRateLimit", () => ({
  distributedRateLimitResponse: mocks.rateLimit,
}));

import { DELETE, GET, POST } from "./route";

const actor = { id: 12, isActive: true };

describe("push subscription API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue(actor);
    mocks.rateLimit.mockResolvedValue(null);
    mocks.list.mockResolvedValue([]);
    mocks.upsert.mockResolvedValue({ id: 1 });
    mocks.deactivate.mockResolvedValue({ deactivated: true });
  });

  it("GET lấy subscription theo actor đã xác thực", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(mocks.list).toHaveBeenCalledWith(12);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("POST chặn cross-origin trước khi mutate", async () => {
    const request = new NextRequest("https://app.example.test/api/push/subscriptions", {
      method: "POST",
      headers: { origin: "https://evil.example.test", "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const response = await POST(request);

    expect(response.status).toBe(403);
    expect(mocks.requireActor).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("POST luôn dùng actor id, không nhận ownership từ payload", async () => {
    const body = { endpoint: "https://push.example.test/x" };
    const request = new NextRequest("https://app.example.test/api/push/subscriptions", {
      method: "POST",
      headers: { origin: "https://app.example.test", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(mocks.upsert).toHaveBeenCalledWith(12, body);
  });

  it("POST từ chối body không phải JSON", async () => {
    const request = new NextRequest("https://app.example.test/api/push/subscriptions", {
      method: "POST",
      headers: { origin: "https://app.example.test", "content-type": "text/plain" },
      body: "{}",
    });
    const response = await POST(request);

    expect(response.status).toBe(415);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("DELETE gọi soft-deactivate service theo actor", async () => {
    const body = { deviceId: "device", endpoint: "https://push.example.test/x" };
    const request = new NextRequest("https://app.example.test/api/push/subscriptions", {
      method: "DELETE",
      headers: { origin: "https://app.example.test", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const response = await DELETE(request);

    expect(response.status).toBe(200);
    expect(mocks.deactivate).toHaveBeenCalledWith(12, body);
  });
});
