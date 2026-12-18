import type { DashboardWorkInput, DashboardWorkItem } from "@/modules/orders/queries";
import { dashboardLocation, type DashboardSearchParams } from "./dashboardLocation";

export function taskLocation(params: DashboardSearchParams): DashboardWorkInput {
  return dashboardLocation(params).work;
}

export function taskHref(input: DashboardWorkInput, focus?: string) {
  const params = new URLSearchParams();
  const { group, stage, sla, q, cursor } = input;
  if (group && group !== "needs") params.set("group", group);
  if (group !== "done" && stage) params.set("stage", stage);
  if (group !== "done" && sla) params.set("sla", sla);
  if (q?.trim()) params.set("q", q.trim().slice(0, 64));
  if (cursor) params.set("cursor", String(cursor));
  return `/tasks${params.size ? `?${params}` : ""}${focus ? `#${encodeURIComponent(focus)}` : ""}`;
}

export function taskOrderHref(item: Pick<DashboardWorkItem, "orderId" | "key">, input: DashboardWorkInput) {
  const params = new URLSearchParams({ returnTo: taskHref(input, item.key) });
  return `/orders/${item.orderId}?${params}`;
}

/** A task link is navigation only. Never hydrate actor, task permissions or a destination from query data. */
export function taskReturn(raw: unknown, orderId: number): string | null {
  if (typeof raw !== "string" || /[\\\r\n\t]/.test(raw) || raw.split(/[?#]/, 1)[0] !== "/tasks") return null;
  const url = new URL(raw, "https://local.invalid");
  const params: DashboardSearchParams = {};
  for (const key of ["group", "stage", "sla", "q", "cursor"]) {
    const values = url.searchParams.getAll(key);
    if (values.length === 1) params[key] = values[0];
  }
  const input = taskLocation(params);
  const key = url.hash.slice(1);
  const focus = input.group === "done" && /^[po]-[\w-]{1,80}$/.test(key) ? key : `order-${orderId}`;
  return taskHref(input, focus);
}
