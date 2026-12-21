import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class MockAuthorizationError extends Error {
    constructor(message: string, public readonly code: "UNAUTHENTICATED" | "UNAUTHORIZED") {
      super(message);
    }
  }
  return {
    requireActor: vi.fn(),
    getProductionQueue: vi.fn(),
    rateLimit: vi.fn(),
    MockAuthorizationError,
  };
});

vi.mock("@/modules/authz", () => ({
  AuthorizationError: mocks.MockAuthorizationError,
  requireActor: mocks.requireActor,
}));
vi.mock("@/modules/orders/productionQueries", () => ({
  getProductionQueue: mocks.getProductionQueue,
}));
vi.mock("@/infrastructure/httpRateLimit", () => ({
  distributedRateLimitResponse: mocks.rateLimit,
}));

import { GET } from "./route";

describe("GET /api/production/queue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 7, isActive: true });
    mocks.rateLimit.mockResolvedValue(null);
    mocks.getProductionQueue.mockResolvedValue({ items: [], nextBeforeOrderId: 12 });
  });

  it("passes beforeOrderId and clamped limit", async () => {
    const req = new NextRequest("https://app.example.test/api/production/queue?beforeOrderId=50&limit=99");
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.getProductionQueue).toHaveBeenCalledWith({ beforeOrderId: 50, limit: 50 });
  });

  it("rejects malformed beforeOrderId", async () => {
    const req = new NextRequest("https://app.example.test/api/production/queue?beforeOrderId=abc");
    const res = await GET(req);
    expect(res.status).toBe(400);
    expect(mocks.getProductionQueue).not.toHaveBeenCalled();
  });

  it("maps AuthorizationError to 403", async () => {
    mocks.getProductionQueue.mockRejectedValueOnce(new mocks.MockAuthorizationError("denied", "UNAUTHORIZED"));
    expect((await GET(new NextRequest("https://app.example.test/api/production/queue"))).status).toBe(403);
  });
});
