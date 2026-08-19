"use server";

import { headers } from "next/headers";
import isRateLimited from "@/lib/rateLimit";
import { registerInactiveUser } from "@/modules/users/registration";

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

export type FormState =
    | { success: string; error?: undefined }  // thành công
    | { error: string; success?: undefined };  // thất bại


// register action
export async function registerAction(prevStage: FormState, formData: FormData) {
    // get turnstile token
    const token = formData.get("cf-turnstile-response") as string;

    // get ip address
    const headersList = await headers();
    const ip = headersList.get("x-forwarded-for")?.split(",")[0]?.trim() || headersList.get("x-real-ip") || "unknown";

    // verify turnstile
    const isHuman = await verifyTurnstile(token, ip);
    if (!isHuman) {
        return { error: "Xác thực thất bại, vui lòng thử lại." };
    }

    // check rate limit
    const { limited, retryAfterMs } = isRateLimited(ip, "register", 7);
    if (limited) {
        return { error: `Vui lòng chờ ${Math.ceil(retryAfterMs / 1000)} giây trước khi thử lại.` };
    }

    // register
    try {
        const name = formData.get("name")?.toString();
        const phone = formData.get("phone")?.toString().trim();
        const password = formData.get("password")?.toString();
        const sms_token_face = formData.get("SMS")?.toString().trim();
        const confirmPassword = formData.get("confirmPassword")?.toString();
        const renderedAt = Number(formData.get("rendered_at"));

        // check bot
        if (Date.now() - renderedAt < 4000) {
            return { success: "Bạn đã đăng ký thành công. Vui lòng kiểm tra SMS để kích hoạt tài khoản." }; // pretend success để bot nghĩ là thành công
        }
        if (sms_token_face) {
            return { success: "Bạn đã đăng ký thành công. Vui lòng kiểm tra SMS để kích hoạt tài khoản." }; // pretend success để bot nghĩ là thành công
        }


        if (!name || !phone || !password || !confirmPassword) {
            return { error: "Vui lòng điền đầy đủ thông tin." };
        }
        return registerInactiveUser({ name, phone, password, confirmPassword });
    } catch (error) {
        console.error("Register error:", error);
        return { error: "Đã xảy ra lỗi. Vui lòng thử lại sau." };
    }
}
