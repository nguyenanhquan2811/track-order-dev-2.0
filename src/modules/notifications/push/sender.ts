import "server-only";

import webpush from "web-push";

export class PushConfigurationError extends Error {
    constructor() {
        super("Web Push VAPID configuration is missing");
        this.name = "PushConfigurationError";
    }
}

export interface PushSendInput {
    endpoint: string;
    p256dh: string;
    authKey: string;
    payload: string;
    timeoutMs?: number;
}

interface WebPushConfiguration {
    subject: string;
    publicKey: string;
    privateKey: string;
}

export function getWebPushConfiguration(): WebPushConfiguration {
    const subject = process.env.VAPID_SUBJECT;
    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;

    if (!subject || !publicKey || !privateKey) {
        throw new PushConfigurationError();
    }

    return { subject, publicKey, privateKey };
}

export async function sendWebPushNotification(input: PushSendInput): Promise<void> {
    const { subject, publicKey, privateKey } = getWebPushConfiguration();

    await webpush.sendNotification(
        {
            endpoint: input.endpoint,
            keys: {
                p256dh: input.p256dh,
                auth: input.authKey,
            },
        },
        input.payload,
        {
            TTL: 60 * 60,
            urgency: "high",
            timeout: Math.max(1, Math.min(input.timeoutMs ?? 5_000, 5_000)),
            vapidDetails: { subject, publicKey, privateKey },
        },
    );
}
