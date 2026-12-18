import "server-only";

import { z } from "zod";
import {
  BCRYPT_MAX_PASSWORD_BYTES,
  PASSWORD_MIN_LENGTH,
  passwordByteLength,
} from "./passwordPolicy";

export const passwordSchema = z.string()
  .min(PASSWORD_MIN_LENGTH, `Mật khẩu phải có ít nhất ${PASSWORD_MIN_LENGTH} ký tự.`)
  .max(100, "Mật khẩu quá dài.")
  .refine(
    (password) => passwordByteLength(password) <= BCRYPT_MAX_PASSWORD_BYTES,
    `Mật khẩu không được vượt quá ${BCRYPT_MAX_PASSWORD_BYTES} byte UTF-8.`,
  );
