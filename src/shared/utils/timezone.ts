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
