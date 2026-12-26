import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProof: vi.fn(),
}));

vi.mock("@/modules/orders/actions", () => ({
  getDeliveryEpodProofAction: mocks.getProof,
}));

import {
  fetchAndCacheEpodProof,
  getCachedEpodProof,
  invalidateEpodProofCache,
  setCachedEpodProof,
} from "./epodProofCache";

const sampleProof = {
  orderCode: "BH00153",
  recipientName: "Vũ Văn Hùng",
  recipientType: "CUSTOMER",
  deliveredItems: [],
  signaturePng: "AAAA",
  capturedAt: "2026-12-26T13:06:10.297Z",
  actor: { name: "Tài xế A" },
};

describe("epodProofCache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("window", {});
    invalidateEpodProofCache(153);
    invalidateEpodProofCache(154);
    invalidateEpodProofCache(155);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("caches found proof synchronously and avoids duplicate fetches", async () => {
    mocks.getProof.mockResolvedValueOnce({ success: true, data: sampleProof });

    const [first, second] = await Promise.all([
      fetchAndCacheEpodProof(153),
      fetchAndCacheEpodProof(153),
    ]);

    expect(mocks.getProof).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({ status: "found", proof: sampleProof });
    expect(second).toMatchObject({ status: "found", proof: sampleProof });
    expect(getCachedEpodProof(153)).toMatchObject({ status: "found", proof: sampleProof });

    const third = await fetchAndCacheEpodProof(153);
    expect(mocks.getProof).toHaveBeenCalledTimes(1);
    expect(third).toMatchObject({ status: "found", proof: sampleProof });
  });

  it("caches NOT_FOUND as missing", async () => {
    mocks.getProof.mockResolvedValueOnce({
      success: false,
      error: { code: "NOT_FOUND", message: "Không có chữ ký." },
    });

    const result = await fetchAndCacheEpodProof(154);
    expect(result).toMatchObject({ status: "missing" });
    expect(getCachedEpodProof(154)).toMatchObject({ status: "missing" });
  });

  it("does not cache transient or forbidden errors", async () => {
    mocks.getProof.mockResolvedValueOnce({
      success: false,
      error: { code: "FORBIDDEN", message: "Không có quyền." },
    });

    const result = await fetchAndCacheEpodProof(155);
    expect(result).toMatchObject({ status: "error", message: "Không có quyền." });
    expect(getCachedEpodProof(155)).toBeNull();
  });

  it("prevents stale in-flight fetches from overwriting a newer saved proof", async () => {
    let resolveStale!: (value: unknown) => void;
    mocks.getProof.mockReturnValueOnce(new Promise((resolve) => {
      resolveStale = resolve;
    }));

    const inflight = fetchAndCacheEpodProof(153);
    setCachedEpodProof(153, sampleProof);

    resolveStale({
      success: false,
      error: { code: "NOT_FOUND", message: "Không có chữ ký." },
    });
    await inflight;

    expect(getCachedEpodProof(153)).toMatchObject({ status: "found", proof: sampleProof });
  });
});
