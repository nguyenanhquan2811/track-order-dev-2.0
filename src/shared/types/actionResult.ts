export type WithSuccessMessage<T> = T extends { success: true }
  ? T & { message: string }
  : T;

/** Bảo đảm mọi success đi qua Server Action đều có message; failure giữ error. */
export function withSuccessMessage<T extends { success: boolean }>(
  result: T,
  message: string,
): WithSuccessMessage<T> {
  return (result.success ? { ...result, message } : result) as WithSuccessMessage<T>;
}
