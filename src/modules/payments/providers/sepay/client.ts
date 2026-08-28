import "server-only";

import { sepayApiV2ListSchema } from "./schema";

export class SepayApiError extends Error {
  constructor(message: string, public readonly status: number | null, public readonly retryable: boolean) {
    super(message);
    this.name = "SepayApiError";
  }
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function fetchSepayTransactionsPage({
  cursor,
  page = 1,
  token = process.env.SEPAY_API_TOKEN,
  fetchImpl = fetch,
}: {
  cursor: string | null;
  page?: number;
  token?: string;
  fetchImpl?: typeof fetch;
}) {
  if (!token) throw new SepayApiError("Chưa cấu hình mã truy cập API SePay.", null, false);
  const url = new URL("https://userapi.sepay.vn/v2/transactions");
  url.searchParams.set("per_page", "100");
  url.searchParams.set("page", String(page));
  url.searchParams.set("transaction_date_sort", "asc");
  url.searchParams.set("transfer_type", "in");
  url.searchParams.set("timestamp_format", "iso8601");
  if (cursor) url.searchParams.set("since_id", cursor);

  let lastStatus: number | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      if (attempt === 2) {
        throw new SepayApiError("Không thể kết nối API SePay sau nhiều lần thử.", null, true);
      }
      await wait(250 * (2 ** attempt));
      continue;
    }
    lastStatus = response.status;
    if (response.ok) {
      return sepayApiV2ListSchema.parse(await response.json());
    }
    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt === 2) {
      throw new SepayApiError("Yêu cầu tới API SePay thất bại.", response.status, retryable);
    }
    const retryAfterSeconds = Number(response.headers.get("retry-after") ?? "0");
    const backoff = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
      ? Math.min(retryAfterSeconds * 1000, 2_000)
      : 250 * (2 ** attempt);
    await wait(backoff);
  }
  throw new SepayApiError("Yêu cầu tới API SePay thất bại.", lastStatus, true);
}
