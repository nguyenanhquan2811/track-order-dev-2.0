"use server";

import { signIn } from "@/infrastructure/auth";
import { AuthError } from "next-auth";
import { sanitizeCallbackUrl } from "@/lib/safeCallbackUrl";

export async function loginAction(
  _prevState: { error: string | null },
  formData: FormData
) {
  // login
  try {
    const callbackUrl = sanitizeCallbackUrl(formData.get("callbackUrl"));

    await signIn("credentials", {
      phone: formData.get("phone"),
      password: formData.get("password"),
      turnstileResponse: formData.get("turnstileResponse"),
      redirectTo: callbackUrl,
    });

    return { error: null };
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      // Xử lý lỗi
      switch (error.type) {
        case "CredentialsSignin": {
          const code = "code" in error && typeof error.code === "string" ? error.code : undefined;

          if (code === "INCORRECT_PASSWORD") {
            return { error: "Số điện thoại hoặc mật khẩu không đúng." };
          }
          if (code === "INACTIVE_ACCOUNT") {
            return { error: "Tài khoản chưa được kích hoạt. Vui lòng chờ quản trị viên duyệt." };
          }
          if (code === "CAPTCHA_FAILED") {
            return { error: "Xác thực thất bại, vui lòng thử lại." };
          }
          if (code === "RATE_LIMITED") {
            return { error: "Quá nhiều lần thử. Vui lòng thử lại sau." };
          }
          // fallback nếu authorize() return null (không throw lỗi cụ thể)
          return { error: "Số điện thoại hoặc mật khẩu không đúng." };
        }
        default:
          return { error: "Không thể đăng nhập. Vui lòng thử lại." };
      }
    }
    throw error;
  }
}
