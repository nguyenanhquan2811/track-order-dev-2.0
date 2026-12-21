import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentActor: vi.fn(),
  authorize: vi.fn(),
  getAuditLogsPage: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({
  getCurrentActor: mocks.getCurrentActor,
}));
vi.mock("@/lib/authorization/authorize-business-action.server", () => ({
  authorizeBusinessAction: mocks.authorize,
}));
vi.mock("@/modules/audit/queries", () => ({
  AUDIT_LOG_PAGE_SIZE: 50,
  getAuditLogsPage: mocks.getAuditLogsPage,
}));
vi.mock("@/infrastructure/httpRateLimit", () => ({
  distributedRateLimitResponse: mocks.rateLimit,
}));

import { GET } from "./route";

describe("GET /api/audit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCurrentActor.mockResolvedValue({ id: 1, isActive: true });
    mocks.authorize.mockReturnValue({ allowed: true });
    mocks.rateLimit.mockResolvedValue(null);
    mocks.getAuditLogsPage.mockResolvedValue({
      logs: [{ id: 10, createdAt: new Date("2026-12-20T09:00:00.000Z") }],
      hasMore: true,
      nextCursor: 10,
    });
  });

  it("serializes createdAt and enforces private no-store", async () => {
    const req = new NextRequest("https://app.example.test/api/audit?search=BH123&cursor=50&take=30");
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.getAuditLogsPage).toHaveBeenCalledWith({ search: "BH123", cursor: 50, take: 30 });
    const body = await res.json();
    expect(body.data.logs[0].createdAt).toBe("2026-12-20T09:00:00.000Z");
    expect(body.data.hasMore).toBe(true);
    expect(body.data.nextCursor).toBe(10);
  });

  it("blocks unauthorized or inactive actors", async () => {
    mocks.getCurrentActor.mockResolvedValueOnce({ id: 1, isActive: false });
    expect((await GET(new NextRequest("https://app.example.test/api/audit"))).status).toBe(401);

    mocks.authorize.mockReturnValueOnce({ allowed: false });
    expect((await GET(new NextRequest("https://app.example.test/api/audit"))).status).toBe(403);
  });

  it("rejects malformed cursor", async () => {
    const res = await GET(new NextRequest("https://app.example.test/api/audit?cursor=-5"));
    expect(res.status).toBe(400);
    expect(mocks.getAuditLogsPage).not.toHaveBeenCalled();
  });
});
