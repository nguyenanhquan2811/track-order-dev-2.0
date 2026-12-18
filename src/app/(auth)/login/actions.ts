"use server";

import { signIn } from "@/infrastructure/auth";
import { AuthError } from "next-auth";
import { sanitizeCallbackUrl } from "@/lib/safeCallbackUrl";

export interface LoginActionState {
  success: boolean;
  error: string | null;
  message: string | null;
  redirectTo: string | null;
}

export async function loginAction(
  _prevState: LoginActionState,
  formData: FormData
): Promise<LoginActionState> {
  // login
  try {
    const callbackUrl = sanitizeCallbackUrl(formData.get("callbackUrl"));

    const redirectTo = await signIn("credentials", {
      phone: formData.get("phone"),
      password: formData.get("password"),
      turnstileResponse: formData.get("turnstileResponse"),
      redirectTo: callbackUrl,
      redirect: false,
    });

    return {
      success: true,
      error: null,
      message: "Đăng nhập thành công.",
      redirectTo: typeof redirectTo === "string" ? redirectTo : callbackUrl,
    };
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      // Xử lý lỗi
      switch (error.type) {
        case "CredentialsSignin": {
          const code = "code" in error && typeof error.code === "string" ? error.code : undefined;

          if (code === "INCORRECT_PASSWORD") {
            return { success: false, error: "Số điện thoại hoặc mật khẩu không đúng.", message: null, redirectTo: null };
          }
          if (code === "INACTIVE_ACCOUNT") {
            return { success: false, error: "Tài khoản chưa được kích hoạt. Vui lòng chờ quản trị viên duyệt.", message: null, redirectTo: null };
          }
          if (code === "CAPTCHA_FAILED") {
            return { success: false, error: "Xác thực thất bại, vui lòng thử lại.", message: null, redirectTo: null };
          }
          if (code === "RATE_LIMITED") {
            return { success: false, error: "Quá nhiều lần thử. Vui lòng thử lại sau.", message: null, redirectTo: null };
          }
          // fallback nếu authorize() return null và không trả lỗi cụ thể
          return { success: false, error: "Số điện thoại hoặc mật khẩu không đúng.", message: null, redirectTo: null };
        }
        default:
          return { success: false, error: "Không thể đăng nhập. Vui lòng thử lại.", message: null, redirectTo: null };
      }
    }
    return { success: false, error: "Không thể đăng nhập. Vui lòng thử lại.", message: null, redirectTo: null };
  }
}
