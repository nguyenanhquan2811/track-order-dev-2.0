export const PASSWORD_MIN_LENGTH = 12;
export const BCRYPT_MAX_PASSWORD_BYTES = 72;

export function passwordByteLength(password: string): number {
  return new TextEncoder().encode(password).byteLength;
}
