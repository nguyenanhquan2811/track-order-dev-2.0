import { describe, expect, it, vi } from "vitest";
import fixture from "./__fixtures__/api-v2-list.json";
import { fetchSepayTransactionsPage } from "./client";

describe("SePay API v2 client", () => {
  it("uses the UUID cursor, inbound filter, ISO timestamps, and maximum page size", async () => {
    const fetchImpl = vi.fn(async (...args: Parameters<typeof fetch>) => {
      void args;
      return Response.json(fixture);
    });
    const cursor = "a1b2c3d4-e5f6-4890-abcd-ef1234567890";

    const result = await fetchSepayTransactionsPage({ cursor, page: 2, token: "token", fetchImpl });

    expect(result.data).toHaveLength(1);
    const [url, init] = fetchImpl.mock.calls[0];
    const requested = new URL(String(url));
    expect(requested.searchParams.get("since_id")).toBe(cursor);
    expect(requested.searchParams.get("per_page")).toBe("100");
    expect(requested.searchParams.get("page")).toBe("2");
    expect(requested.searchParams.get("transfer_type")).toBe("in");
    expect(requested.searchParams.get("timestamp_format")).toBe("iso8601");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer token");
  });

  it("retries HTTP 429 and succeeds without changing the cursor", async () => {
    const fetchImpl = vi.fn(async (...args: Parameters<typeof fetch>) => {
      void args;
      return Response.json(fixture);
    })
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "retry-after": "0" } }))
      .mockResolvedValueOnce(Response.json(fixture));

    await expect(fetchSepayTransactionsPage({ cursor: null, token: "token", fetchImpl }))
      .resolves.toMatchObject({ status: "success" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-retryable responses", async () => {
    const fetchImpl = vi.fn(async (...args: Parameters<typeof fetch>) => {
      void args;
      return new Response(null, { status: 401 });
    });
    await expect(fetchSepayTransactionsPage({ cursor: null, token: "token", fetchImpl }))
      .rejects.toMatchObject({ status: 401, retryable: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("thử lại khi mất kết nối và trả lỗi tiếng Việt nếu vẫn thất bại", async () => {
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockRejectedValueOnce(new TypeError("fetch failed"));

    await expect(fetchSepayTransactionsPage({
      cursor: null,
      token: "test-token",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })).rejects.toMatchObject({
      message: "Không thể kết nối API SePay sau nhiều lần thử.",
      retryable: true,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});
