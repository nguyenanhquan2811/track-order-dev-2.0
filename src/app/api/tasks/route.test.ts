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
    getMyWork: vi.fn(),
    rateLimit: vi.fn(),
    MockAuthorizationError,
  };
});

vi.mock("@/modules/authz", () => ({
  AuthorizationError: mocks.MockAuthorizationError,
  requireActor: mocks.requireActor,
}));
vi.mock("@/modules/orders/queries", () => ({
  getMyWork: mocks.getMyWork,
}));
vi.mock("@/infrastructure/httpRateLimit", () => ({
  distributedRateLimitResponse: mocks.rateLimit,
}));

import { GET } from "./route";

describe("GET /api/tasks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 7, isActive: true });
    mocks.rateLimit.mockResolvedValue(null);
    mocks.getMyWork.mockResolvedValue({
      counts: { needs: 1, waiting: 0, done: 0 },
      needsSla: { overdue: 0, dueSoon: 1 },
      stageCounts: {},
      matchedCount: 1,
      items: [],
      nextCursor: 42,
    });
  });

  it("parses valid filters and returns private no-store response", async () => {
    const req = new NextRequest("https://app.example.test/api/tasks?group=waiting&stage=PULLING&sla=due-soon&q=%20BH%20&sort=oldest&cursor=17");
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.getMyWork).toHaveBeenCalledWith({
      group: "waiting",
      q: "BH",
      stage: "PULLING",
      sla: "due-soon",
      sort: "oldest",
      cursor: 17,
    });
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.nextCursor).toBe(42);
  });

  it("ignores stage/sla when group is done and drops malformed cursor", async () => {
    const req = new NextRequest("https://app.example.test/api/tasks?group=done&stage=PULLING&sla=overdue&cursor=1.5");
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(mocks.getMyWork).toHaveBeenCalledWith({
      group: "done",
      q: undefined,
      stage: undefined,
      sla: undefined,
      cursor: undefined,
    });
  });

  it("maps AuthorizationError to 401/403", async () => {
    mocks.getMyWork.mockRejectedValueOnce(new mocks.MockAuthorizationError("denied", "UNAUTHORIZED"));
    expect((await GET(new NextRequest("https://app.example.test/api/tasks"))).status).toBe(403);
    mocks.requireActor.mockRejectedValueOnce(new mocks.MockAuthorizationError("unauth", "UNAUTHENTICATED"));
    expect((await GET(new NextRequest("https://app.example.test/api/tasks"))).status).toBe(401);
  });
});
