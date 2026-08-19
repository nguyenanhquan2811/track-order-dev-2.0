"use server";

import { signIn } from "@/infrastructure/auth";
import { AuthError } from "next-auth";
import { headers } from "next/headers";
import isRateLimited from "@/lib/rateLimit";

// verify turnstile
async function verifyTurnstile(token: string, ip: string): Promise<boolean> {
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      secret: process.env.TURNSTILE_SECRET_KEY,
      response: token,
      remoteip: ip,
    }),
  });
  const data = await res.json();
  return data.success === true;
}

const LOGIN_RATE_LIMIT = 7;

export async function loginAction(
  _prevState: { error: string | null },
  formData: FormData
) {
  // get ip address
  const headersList = await headers();
  const ip = headersList.get("x-forwarded-for")?.split(",")[0]?.trim() || headersList.get("x-real-ip") || "unknown";
  // get turnstile token
  const token = formData.get("turnstileResponse") as string;

  // verify turnstile
  const isHuman = await verifyTurnstile(token, ip);
  if (!isHuman) {
    return { error: "Xác thực thất bại, vui lòng thử lại." };
  }

  // check rate limit
  const rl = isRateLimited(ip, "login", LOGIN_RATE_LIMIT);
  if (rl.limited) {
    return { error: `Quá nhiều lần thử. Vui lòng đợi ${Math.ceil(rl.retryAfterMs / 1000)}s.` };
  }

  // login
  try {
    const callbackUrl = formData.get("callbackUrl")?.toString() || "/";

    await signIn("credentials", {
      phone: formData.get("phone"),
      password: formData.get("password"),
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
            return { error: "Tài khoản chưa được kích hoạt hoặc chưa có phân quyền. Vui lòng đợi Admin duyệt." };
          }
          // fallback nếu authorize() return null (không throw lỗi cụ thể)
          return { error: "Số điện thoại hoặc mật khẩu không đúng." };
        }
        default:
          return { error: "Đã xảy ra lỗi. Vui lòng thử lại sau." };
      }
    }
    throw error;
  }
}
