const CALLBACK_BASE = "https://callback.invalid";

/** Chỉ cho phép đường dẫn nội bộ; loại URL tuyệt đối, protocol-relative và backslash. */
export function sanitizeCallbackUrl(value: FormDataEntryValue | string | null | undefined): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/";
  if (value.includes("\\") || /[\u0000-\u001F\u007F]/.test(value)) return "/";

  try {
    const url = new URL(value, CALLBACK_BASE);
    if (url.origin !== CALLBACK_BASE) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}
