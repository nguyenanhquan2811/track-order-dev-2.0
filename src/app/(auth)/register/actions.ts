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
    | { success: string; error?: undefined }  // thành công
    | { error: string; success?: undefined };  // thất bại


// register action
export async function registerAction(prevStage: FormState, formData: FormData) {
    const smsTokenFace = formData.get("SMS")?.toString().trim();
    const renderedAtEntry = formData.get("rendered_at");
    const renderedAt = Number(renderedAtEntry);
    if (renderedAtEntry === null || !Number.isFinite(renderedAt) || Date.now() - renderedAt < 4000 || smsTokenFace) {
        return { success: "Bạn đã đăng ký thành công. Vui lòng kiểm tra SMS để kích hoạt tài khoản." };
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
        return { error: `Vui lòng chờ ${retryAfterSeconds(precheck.resetAt)} giây trước khi thử lại.` };
    }

    // verify turnstile
    const isHuman = await verifyTurnstile(token, ip);
    if (!isHuman) {
        return { error: "Xác thực thất bại, vui lòng thử lại." };
    }

    // check rate limit
    const attemptLimit = await consumeDistributedRateLimit({
        identifier: ip,
        route: "auth:register:attempt",
        limit: 7,
        windowSecs: 60,
    });
    if (!attemptLimit.allowed) {
        return { error: `Vui lòng chờ ${retryAfterSeconds(attemptLimit.resetAt)} giây trước khi thử lại.` };
    }

    // register
    try {
        const name = formData.get("name")?.toString();
        const phone = formData.get("phone")?.toString().trim();
        const password = formData.get("password")?.toString();
        const confirmPassword = formData.get("confirmPassword")?.toString();


        if (!name || !phone || !password || !confirmPassword) {
            return { error: "Vui lòng điền đầy đủ thông tin." };
        }
        return registerInactiveUser({ name, phone, password, confirmPassword });
    } catch (error) {
        logger.error("Không thể đăng ký người dùng", {
            errorType: error instanceof Error ? error.name : "UnknownError",
        });
        return { error: "Không thể đăng ký. Vui lòng thử lại." };
    }
}
