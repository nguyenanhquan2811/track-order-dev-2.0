"use server";

import { signIn } from "@/infrastructure/auth";
import { AuthError } from "next-auth";

export async function loginAction(prevState: any, formData: FormData) {
  try {
    const callbackUrl = formData.get("callbackUrl")?.toString() || "/";

    await signIn("credentials", {
      phone: formData.get("phone"),
      password: formData.get("password"),
      redirectTo: callbackUrl,
    });

    return { error: null };
  } catch (error: any) {
    if (error instanceof AuthError) {

      // Xử lý lỗi từ authorize()
      switch (error.type) {
        case "CredentialsSignin":
          return { error: "Số điện thoại hoặc mật khẩu không đúng." };
        case "CallbackRouteError":
          if ((error.cause?.err as any)?.message === "INACTIVE_ACCOUNT") {
            return { error: "Tài khoản chưa được kích hoạt hoặc chưa có phân quyền. Vui lòng đợi Admin duyệt." };
          }
          return { error: "Lỗi hệ thống đăng nhập." };
        default:
          return { error: "Đã xảy ra lỗi. Vui lòng thử lại sau." };
      }
    }
    throw error;
  }
}
