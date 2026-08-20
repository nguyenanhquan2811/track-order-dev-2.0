import { afterEach, describe, expect, it } from "vitest";
import { PushConfigurationError, sendWebPushNotification } from "./sender";

const originalEnvironment = {
    subject: process.env.VAPID_SUBJECT,
    publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    privateKey: process.env.VAPID_PRIVATE_KEY,
};

afterEach(() => {
    const restore = (name: string, value: string | undefined) => {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
    };
    restore("VAPID_SUBJECT", originalEnvironment.subject);
    restore("NEXT_PUBLIC_VAPID_PUBLIC_KEY", originalEnvironment.publicKey);
    restore("VAPID_PRIVATE_KEY", originalEnvironment.privateKey);
});

describe("web push sender configuration", () => {
    it("fail closed trước network khi thiếu VAPID configuration", async () => {
        delete process.env.VAPID_SUBJECT;
        delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
        delete process.env.VAPID_PRIVATE_KEY;

        await expect(sendWebPushNotification({
            endpoint: "https://push.example.test/secret",
            p256dh: "p256dh",
            authKey: "auth",
            payload: "{}",
        })).rejects.toBeInstanceOf(PushConfigurationError);
    });
});
