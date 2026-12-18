"use server";

import { headers } from "next/headers";
import { registerInactiveUser } from "@/modules/users/registration";
import { consumeDistributedRateLimit } from "@/infrastructure/distributedRateLimit";
import { getClientIpFromHeaders } from "@/infrastructure/getClientIp";
import { retryAfterSeconds } from "@/infrastructure/httpRateLimit";
import { logger } from "@/infrastructure/logger";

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
    | { success: true; error: null; message: string }
    | { success: false; error: string | null; message: null };


// register action
export async function registerAction(_prevState: FormState, formData: FormData): Promise<FormState> {
  try {
    const smsTokenFace = formData.get("SMS")?.toString().trim();
    const renderedAtEntry = formData.get("rendered_at");
    const renderedAt = Number(renderedAtEntry);
    if (renderedAtEntry === null || !Number.isFinite(renderedAt) || Date.now() - renderedAt < 4000 || smsTokenFace) {
        return {
            success: true as const,
            error: null,
            message: "Bạn đã đăng ký thành công. Vui lòng chờ quản trị viên kích hoạt tài khoản.",
        };
    }

    // get turnstile token
    const token = formData.get("cf-turnstile-response") as string;

    // get ip address
    const headersList = await headers();
    const ip = getClientIpFromHeaders(headersList);
    const precheck = await consumeDistributedRateLimit({
        identifier: ip,
        route: "auth:register:precheck",
        limit: 20,
        windowSecs: 60,
    });
    if (!precheck.allowed) {
        return { success: false as const, error: `Vui lòng chờ ${retryAfterSeconds(precheck.resetAt)} giây trước khi thử lại.`, message: null };
    }

    // verify turnstile
    const isHuman = await verifyTurnstile(token, ip);
    if (!isHuman) {
        return { success: false as const, error: "Xác thực thất bại, vui lòng thử lại.", message: null };
    }

    // check rate limit
    const attemptLimit = await consumeDistributedRateLimit({
        identifier: ip,
        route: "auth:register:attempt",
        limit: 7,
        windowSecs: 60,
    });
    if (!attemptLimit.allowed) {
        return { success: false as const, error: `Vui lòng chờ ${retryAfterSeconds(attemptLimit.resetAt)} giây trước khi thử lại.`, message: null };
    }

    // register
        const name = formData.get("name")?.toString();
        const phone = formData.get("phone")?.toString().trim();
        const password = formData.get("password")?.toString();
        const confirmPassword = formData.get("confirmPassword")?.toString();


        if (!name || !phone || !password || !confirmPassword) {
            return { success: false as const, error: "Vui lòng điền đầy đủ thông tin.", message: null };
        }
        const result = await registerInactiveUser({ name, phone, password, confirmPassword });
        return result.success
            ? { success: true as const, error: null, message: result.message }
            : { success: false as const, error: result.error, message: null };
    } catch (error) {
        logger.error("Không thể đăng ký người dùng", {
            errorType: error instanceof Error ? error.name : "UnknownError",
        });
        return { success: false as const, error: "Không thể đăng ký. Vui lòng thử lại.", message: null };
    }
}
