const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function vietnamDateString(date = new Date()): string {
  return new Date(date.getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
}

export function isValidVietnamDate(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  return candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() === month - 1 &&
    candidate.getUTCDate() === day;
}

export function startOfVietnamDate(value: string): Date {
  return new Date(`${value}T00:00:00+07:00`);
}

export function vietnamDateRange(
  requestedStart?: string,
  requestedEnd?: string,
  now = new Date(),
) {
  const today = vietnamDateString(now);
  const startDate = requestedStart && isValidVietnamDate(requestedStart) ? requestedStart : today;
  const requestedValidEnd = requestedEnd && isValidVietnamDate(requestedEnd) ? requestedEnd : startDate;
  const endDate = requestedValidEnd < startDate ? startDate : requestedValidEnd;
  const startInclusive = startOfVietnamDate(startDate);
  const endExclusive = new Date(startOfVietnamDate(endDate).getTime() + 24 * 60 * 60 * 1000);
  return { startDate, endDate, startInclusive, endExclusive };
}

export type DashboardPeriod = "today" | "week" | "month" | "custom";

/** Calendar periods use Vietnam dates and half-open UTC bounds for server queries. */
export function vietnamDashboardDateRange(
  requestedPeriod?: string,
  requestedStart?: string,
  requestedEnd?: string,
  now = new Date(),
) {
  const period: DashboardPeriod = requestedPeriod === "week" || requestedPeriod === "month" || requestedPeriod === "custom"
    ? requestedPeriod
    : !requestedPeriod && (requestedStart || requestedEnd) ? "custom" : "today";
  if (period === "custom") return { ...vietnamDateRange(requestedStart, requestedEnd, now), period };

  const today = vietnamDateString(now);
  const start = new Date(`${today}T00:00:00Z`);
  let startDate = today;
  let endDate = today;
  if (period === "week") {
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    startDate = start.toISOString().slice(0, 10);
    endDate = end.toISOString().slice(0, 10);
  } else if (period === "month") {
    const [year, month] = today.split("-").map(Number);
    startDate = `${year}-${String(month).padStart(2, "0")}-01`;
    endDate = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  }
  return { ...vietnamDateRange(startDate, endDate, now), period };
}
