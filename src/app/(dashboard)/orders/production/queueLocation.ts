export const queuePath = "/orders/production";

export function queueHref(cursor?: number, search = "", focus?: number) {
  const params = new URLSearchParams();
  if (cursor) params.set("beforeOrderId", String(cursor));
  if (search.trim()) params.set("q", search.trim().slice(0, 64));
  return queuePath + (params.size ? `?${params}` : "") + (focus ? `#order-${focus}` : "");
}

export function queueReturn(raw: unknown, orderId: number) {
  if (typeof raw !== "string" || raw.split(/[?#]/)[0] !== queuePath) return queuePath;
  const url = new URL(raw, "https://local.invalid");
  const cursor = url.searchParams.get("beforeOrderId");
  if (cursor !== null && (!/^[1-9]\d{0,9}$/.test(cursor) || Number(cursor) > 2147483647)) return queuePath;
  return queueHref(Number(cursor), url.searchParams.get("q") ?? "", orderId);
}
