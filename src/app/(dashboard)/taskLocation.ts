import type { DashboardWorkInput, MyWorkComplaintTask, MyWorkItem, MyWorkTask } from "@/modules/orders/queries";
import { dashboardLocation, type DashboardSearchParams } from "./dashboardLocation";

export function taskLocation(params: DashboardSearchParams): DashboardWorkInput {
  return dashboardLocation(params).work;
}

export function taskHref(input: DashboardWorkInput, dates: Record<string, string> = {}, focus?: string) {
  const params = new URLSearchParams({ work: "1" });
  const { group, stage, sla, q, cursor, sort } = input;
  if (group && group !== "needs") params.set("group", group);
  if (group !== "done" && stage) params.set("stage", stage);
  if (group !== "done" && sla) params.set("sla", sla);
  if (q?.trim()) params.set("q", q.trim().slice(0, 64));
  if (sort) params.set("sort", sort);
  if (cursor) params.set("cursor", String(cursor));
  for (const [key, value] of Object.entries(dashboardLocation(dates).dates)) params.set(key, value);
  return `/?${params}${focus ? `#${encodeURIComponent(focus)}` : ""}`;
}

export function taskOrderHref(item: Pick<MyWorkItem, "orderId" | "key">, input: DashboardWorkInput, dates: Record<string, string> = {}, task?: MyWorkTask) {
  const params = new URLSearchParams();
  if (task) {
    params.set("view", "actions");
    params.set("task", task);
  }
  params.set("returnTo", taskHref(input, dates, item.key));
  return `/orders/${item.orderId}?${params}`;
}

export function taskComplaintHref(
  item: Pick<MyWorkItem, "orderId" | "key">,
  complaintId: number,
  input: DashboardWorkInput,
  dates: Record<string, string> = {},
  complaintTask?: MyWorkComplaintTask | null,
) {
  const params = new URLSearchParams();
  if (complaintTask) {
    params.set("task", complaintTask);
  }
  params.set("returnTo", taskHref(input, dates, item.key));
  return `/orders/${item.orderId}/complaints/${complaintId}?${params}`;
}

export function isTaskFocus(key: string, group: DashboardWorkInput["group"]) {
  return group === "done"
    ? /^[poc]-[\w-]{1,80}$/.test(key)
    : /^(?:order|complaint)-[1-9]\d{0,9}$/.test(key);
}

function parseValidatedTaskUrl(raw: unknown) {
  if (typeof raw !== "string" || /[\\\u0000-\u001f\u007f]/u.test(raw)) return null;
  const path = raw.split(/[?#]/, 1)[0];
  if (path !== "/" && path !== "/tasks") return null;
  const url = new URL(raw, "https://local.invalid");
  if (path === "/" && (url.searchParams.getAll("work").length !== 1 || url.searchParams.get("work") !== "1")) return null;
  const params: DashboardSearchParams = {};
  for (const key of ["group", "stage", "sla", "q", "cursor", "sort", "period", "startDate", "endDate"]) {
    const values = url.searchParams.getAll(key);
    if (values.length === 1 && !/[\u0000-\u001f\u007f]/u.test(values[0])) params[key] = values[0];
  }
  return { ...dashboardLocation(params), key: url.hash.slice(1) };
}

/** A task link is navigation only. Never hydrate actor, task permissions or a destination from query data. */
export function taskReturn(raw: unknown, orderId: number): string | null {
  if (!Number.isSafeInteger(orderId) || orderId <= 0 || orderId > 2_147_483_647) return null;
  const parsed = parseValidatedTaskUrl(raw);
  if (!parsed) return null;
  const { work, dates, key } = parsed;
  const focus = work.group === "done" ? (isTaskFocus(key, "done") ? key : "tasks-title") : `order-${orderId}`;
  return taskHref(work, dates, focus);
}

export function taskComplaintReturn(raw: unknown, complaintId: number): string | null {
  if (!Number.isSafeInteger(complaintId) || complaintId <= 0 || complaintId > 2_147_483_647) return null;
  const parsed = parseValidatedTaskUrl(raw);
  if (!parsed) return null;
  const { work, dates, key } = parsed;
  const focus = work.group === "done" ? (isTaskFocus(key, "done") ? key : "tasks-title") : `complaint-${complaintId}`;
  return taskHref(work, dates, focus);
}
