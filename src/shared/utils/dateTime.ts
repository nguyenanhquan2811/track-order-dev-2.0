/** Format a UTC Date for the application's fixed Vietnam timezone (UTC+7). */
export function formatDateTime(date: Date): string {
  const local = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const day = String(local.getUTCDate()).padStart(2, "0");
  const month = String(local.getUTCMonth() + 1).padStart(2, "0");
  const year = local.getUTCFullYear();
  const hour = String(local.getUTCHours()).padStart(2, "0");
  const minute = String(local.getUTCMinutes()).padStart(2, "0");
  return `${hour}:${minute} - ${day}/${month}/${year}`;
}
