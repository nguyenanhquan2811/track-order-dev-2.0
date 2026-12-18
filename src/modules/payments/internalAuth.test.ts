import { afterEach, describe, expect, it } from "vitest";
import { isAuthorizedPaymentWorkerRequest } from "./internalAuth";

describe("payment worker bearer authentication", () => {
  afterEach(() => {
    delete process.env.PAYMENT_WORKER_SECRET;
    delete process.env.CRON_SECRET;
  });

  it("fails closed when the server secret is absent", () => {
    expect(isAuthorizedPaymentWorkerRequest("Bearer secret", undefined)).toBe(false);
  });

  it("only accepts an exact Bearer secret", () => {
    expect(isAuthorizedPaymentWorkerRequest("Bearer correct-secret", "correct-secret")).toBe(true);
    expect(isAuthorizedPaymentWorkerRequest("Bearer wrong-secret", "correct-secret")).toBe(false);
    expect(isAuthorizedPaymentWorkerRequest("Basic correct-secret", "correct-secret")).toBe(false);
    expect(isAuthorizedPaymentWorkerRequest(null, "correct-secret")).toBe(false);
  });

  it("chấp nhận CRON_SECRET khi không cấu hình secret worker riêng", () => {
    process.env.CRON_SECRET = "vercel-cron-secret";
    expect(isAuthorizedPaymentWorkerRequest("Bearer vercel-cron-secret")).toBe(true);
    expect(isAuthorizedPaymentWorkerRequest("Bearer secret-khac")).toBe(false);
  });

  it("chấp nhận cả secret worker và secret Vercel cron khi cùng tồn tại", () => {
    process.env.PAYMENT_WORKER_SECRET = "worker-secret";
    process.env.CRON_SECRET = "cron-secret";
    expect(isAuthorizedPaymentWorkerRequest("Bearer worker-secret")).toBe(true);
    expect(isAuthorizedPaymentWorkerRequest("Bearer cron-secret")).toBe(true);
    expect(isAuthorizedPaymentWorkerRequest("Bearer secret-khac")).toBe(false);
  });
});
