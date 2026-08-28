import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("lịch worker thanh toán", () => {
  it("cấu hình đủ process, reconcile và retention theo nhịp đã khóa", () => {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8")) as {
      crons?: Array<{ path: string; schedule: string }>;
    };
    expect(config.crons).toEqual(expect.arrayContaining([
      { path: "/api/internal/payments/process", schedule: "* * * * *" },
      { path: "/api/internal/payments/provision", schedule: "* * * * *" },
      { path: "/api/internal/payments/reconcile", schedule: "*/15 * * * *" },
      { path: "/api/internal/payments/retention", schedule: "15 2 * * *" },
    ]));
  });
});
