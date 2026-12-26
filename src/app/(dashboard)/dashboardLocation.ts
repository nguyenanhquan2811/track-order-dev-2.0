import type { DashboardSla, DashboardWorkGroup, DashboardWorkInput, DashboardWorkStage } from "@/modules/orders/queries";
import { isValidVietnamDate } from "@/shared/utils/timezone";

export type DashboardSearchParams = Record<string, string | string[] | undefined>;
export const scalar = (value: string | string[] | undefined) =>
  typeof value === "string" && !/[\u0000-\u001f\u007f]/u.test(value) ? value : undefined;
export const STAGE_LABELS: Record<DashboardWorkStage, string> = {
  CREATED: "Kiểm tra hàng (Điều phối)",
  PREPARING: "Hoàn tất soạn (Điều phối)",
  AWAITING_CUT_ORDER: "Lập lệnh cắt (Sales)",
  CUT_ORDER_CUTTING: "Bắt đầu cắt (Điều phối)",
  CUT_ORDER_PULLING: "Xác nhận đang kéo (Thu mua)",
  CUTTING: "Xác nhận đã cắt xong (Điều phối)",
  PULLING: "Chụp ảnh nhập kho (Kho)",
  STOCK_READY: "Đã có hàng · Bắt đầu soạn (Điều phối)",
  DISPATCH: "Phân công giao/nhận",
  START: "Bắt đầu giao hàng",
  FINISH: "Hoàn tất giao hàng",
  PICKUP: "Bàn giao khách lấy",
  COORDINATION: "Chờ phối hợp",
  COMPLAINT_CREATED: "Tiếp nhận khiếu nại (Kho)",
  COMPLAINT_INVESTIGATING: "Kiểm tra & chốt khiếu nại (Kho)",
  COMPLAINT_INFORMED: "Phản hồi khiếu nại (Sales)",
};
export const SLA_LABELS: Record<DashboardSla, string> = {
  overdue: "Quá hạn", "due-soon": "Sắp đến hạn · 2 giờ",
  "outside-window": "Còn hơn 2 giờ", unavailable: "Không hiện SLA",
};
export const GROUP_LABELS: Record<DashboardWorkGroup, string> = {
  needs: "Cần xử lý", waiting: "Chờ phối hợp", done: "Đã làm hôm nay",
};

export function dashboardLocation(params: DashboardSearchParams) {
  const isKey = <T extends string>(value: string | undefined, labels: Record<T, string>): value is T =>
    !!value && Object.hasOwn(labels, value);
  const { group, stage, sla, q, cursor, sort, period, startDate, endDate } = Object.fromEntries(
    Object.entries(params).map(([key, value]) => [key, scalar(value)]),
  );
  const activeGroup = isKey(group, GROUP_LABELS) ? group : "needs";
  const work: DashboardWorkInput = {
    group: activeGroup, q: q?.trim().slice(0, 64) || undefined,
    stage: activeGroup !== "done" && isKey(stage, STAGE_LABELS) ? stage : undefined,
    sla: activeGroup !== "done" && isKey(sla, SLA_LABELS) ? sla : undefined,
    ...(sort === "newest" || sort === "oldest" ? { sort } : {}),
    cursor: cursor && /^[1-9]\d{0,9}$/.test(cursor) && Number(cursor) <= 2_147_483_647 ? Number(cursor) : undefined,
  };
  const dates: Record<string, string> = {};
  if (period === "today" || period === "week" || period === "month" || period === "custom") dates.period = period;
  else if (!period && (startDate || endDate)) dates.period = "custom";
  if (dates.period === "custom" && startDate && isValidVietnamDate(startDate)) dates.startDate = startDate;
  if (dates.period === "custom" && endDate && isValidVietnamDate(endDate)) dates.endDate = endDate;
  return { work, dates };
}

export function dashboardHref(path: "/", dates: Record<string, string>, work: DashboardWorkInput, focus?: number) {
  const params = new URLSearchParams(dates);
  for (const [name, value] of Object.entries(work)) if (value) params.set(name, String(value));
  return `${path}${params.size ? `?${params}` : ""}${focus ? `#order-${focus}` : ""}`;
}

export function dashboardOverviewHref(dates: Record<string, string>, work: DashboardWorkInput = {}, focus?: number) {
  const params = new URLSearchParams({ work: "0", ...dates });
  for (const [name, value] of Object.entries(work)) if (value) params.set(name, String(value));
  return `/?${params}${focus ? `#order-${focus}` : ""}`;
}

export function dashboardReturn(raw: unknown, orderId: number) {
  if (typeof raw !== "string" || /[\\\r\n\t]/.test(raw)) return null;
  const path = raw.split(/[?#]/, 1)[0];
  if (path !== "/") return null;
  const url = new URL(raw, "https://local.invalid");
  if (url.pathname !== path) return null;
  const workValues = url.searchParams.getAll("work");
  if (path === "/" && (workValues.length > 1 || (workValues.length === 1 && workValues[0] !== "0"))) return null;
  const { work, dates } = dashboardLocation(Object.fromEntries(url.searchParams));
  if (!url.searchParams.has("group")) delete work.group;
  if (path === "/" && workValues[0] === "0") return dashboardOverviewHref(dates, work, orderId);
  return dashboardHref(path, dates, work, orderId);
}
