import { PushDeliveryStatus } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { NOTIFICATION_EVENT_CODES } from "../catalog";
import {
    buildClaimPushDeliveriesQuery,
    classifyPushFailure,
    drainPushOutbox,
    getNextRetryAt,
    mapWithConcurrency,
} from "./drainPushOutbox";
import { PushConfigurationError } from "./sender";

const fixedNow = new Date("2026-08-20T01:00:00.000Z");

function claimedDelivery(overrides: Record<string, unknown> = {}) {
    return {
        id: 11,
        notificationId: 22,
        payload: {
            version: 1,
            notificationId: 22,
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_CREATED,
            title: "BH00001: Tạo đơn hàng",
            body: "Có đơn hàng mới.",
            url: "/orders/1",
            tag: "order-1",
            createdAt: fixedNow.toISOString(),
        },
        attemptCount: 0,
        createdAt: new Date(fixedNow.getTime() - 1_000),
        subscription: {
            id: 33,
            endpoint: "https://push.example.test/subscription-secret",
            p256dh: "p256dh-secret",
            authKey: "auth-secret",
            active: true,
            expirationTime: null,
            user: { isActive: true },
        },
        ...overrides,
    };
}

function createDatabase(delivery = claimedDelivery(), hasClaim = true) {
    const pushDeliveryUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const pushSubscriptionUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const db = {
        $queryRaw: vi.fn().mockResolvedValue(hasClaim ? [{ id: 11 }] : []),
        $transaction: vi.fn(async (operations: Promise<unknown>[]) => Promise.all(operations)),
        pushDelivery: {
            findMany: vi.fn().mockResolvedValue(hasClaim ? [delivery] : []),
            updateMany: pushDeliveryUpdateMany,
        },
        pushSubscription: {
            updateMany: pushSubscriptionUpdateMany,
        },
        pushWorkerState: {
            upsert: vi.fn().mockResolvedValue({ id: 1 }),
        },
    };
    return { db, pushDeliveryUpdateMany, pushSubscriptionUpdateMany };
}

function drainOptions() {
    return {
        source: "cron" as const,
        maxDeliveries: 1,
        concurrency: 1,
        timeBudgetMs: 10_000,
    };
}

describe("push outbox claim and worker policy", () => {
    it("claim query dùng SKIP LOCKED và không tăng attemptCount", () => {
        const query = buildClaimPushDeliveriesQuery(8, [11, 12]);
        const sql = query.strings.join("?");

        expect(sql).toContain("FOR UPDATE SKIP LOCKED");
        expect(sql).toContain("PROCESSING");
        expect(query.values).toContain(5);
        expect(sql).toContain("INTERVAL '1 minute'");
        expect(sql).not.toContain("attemptCount");
    });

    it("giới hạn concurrency của worker pool", async () => {
        let active = 0;
        let peak = 0;

        await mapWithConcurrency(Array.from({ length: 12 }, (_, index) => index), 3, async () => {
            active += 1;
            peak = Math.max(peak, active);
            await new Promise((resolve) => setTimeout(resolve, 2));
            active -= 1;
        });

        expect(peak).toBe(3);
    });

    it("phân loại HTTP/network/configuration đúng retry policy", () => {
        expect(classifyPushFailure({ statusCode: 410 })).toEqual({ kind: "gone", code: "HTTP_410" });
        expect(classifyPushFailure({ statusCode: 429 })).toEqual({ kind: "retry", code: "HTTP_429" });
        expect(classifyPushFailure({ statusCode: 503 })).toEqual({ kind: "retry", code: "HTTP_503" });
        expect(classifyPushFailure({ statusCode: 401 })).toEqual({ kind: "dead", code: "HTTP_401" });
        expect(classifyPushFailure(new Error("socket"))).toEqual({ kind: "retry", code: "NETWORK_ERROR" });
        expect(classifyPushFailure(new PushConfigurationError())).toEqual({
            kind: "retry",
            code: "CONFIGURATION_ERROR",
        });
    });

    it("dùng lịch retry 1, 5, 15, 60, 360 phút và dừng ở attempt 6", () => {
        expect(getNextRetryAt(1, fixedNow)).toEqual(new Date("2026-08-20T01:01:00.000Z"));
        expect(getNextRetryAt(2, fixedNow)).toEqual(new Date("2026-08-20T01:05:00.000Z"));
        expect(getNextRetryAt(5, fixedNow)).toEqual(new Date("2026-08-20T07:00:00.000Z"));
        expect(getNextRetryAt(6, fixedNow)).toBeNull();
    });
});

describe("drainPushOutbox preflight and delivery", () => {
    it("preflight subscription inactive thành CANCELLED trước attempt/network", async () => {
        const delivery = claimedDelivery({
            subscription: { ...claimedDelivery().subscription, active: false },
        });
        const { db, pushDeliveryUpdateMany } = createDatabase(delivery);
        const sendNotification = vi.fn();

        const result = await drainPushOutbox(drainOptions(), {
            db: db as never,
            sendNotification,
            now: () => fixedNow,
        });

        expect(result.cancelled).toBe(1);
        expect(sendNotification).not.toHaveBeenCalled();
        expect(pushDeliveryUpdateMany).toHaveBeenCalledTimes(1);
        expect(pushDeliveryUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ status: PushDeliveryStatus.CANCELLED }),
        }));
        expect(pushDeliveryUpdateMany).not.toHaveBeenCalledWith(expect.objectContaining({
            data: { attemptCount: { increment: 1 } },
        }));
    });

    it("preflight user inactive deactivate subscription và không gọi network", async () => {
        const delivery = claimedDelivery({
            subscription: {
                ...claimedDelivery().subscription,
                user: { isActive: false },
            },
        });
        const { db, pushSubscriptionUpdateMany } = createDatabase(delivery);
        const sendNotification = vi.fn();

        const result = await drainPushOutbox(drainOptions(), {
            db: db as never,
            sendNotification,
            now: () => fixedNow,
        });

        expect(result.cancelled).toBe(1);
        expect(sendNotification).not.toHaveBeenCalled();
        expect(pushSubscriptionUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: { active: false },
        }));
    });

    it("preflight subscription hết hạn deactivate và không tăng attempt", async () => {
        const delivery = claimedDelivery({
            subscription: {
                ...claimedDelivery().subscription,
                expirationTime: new Date(fixedNow.getTime() - 1),
            },
        });
        const { db, pushDeliveryUpdateMany, pushSubscriptionUpdateMany } = createDatabase(delivery);
        const sendNotification = vi.fn();

        const result = await drainPushOutbox(drainOptions(), {
            db: db as never,
            sendNotification,
            now: () => fixedNow,
        });

        expect(result.cancelled).toBe(1);
        expect(sendNotification).not.toHaveBeenCalled();
        expect(pushDeliveryUpdateMany).toHaveBeenCalledTimes(1);
        expect(pushSubscriptionUpdateMany).toHaveBeenCalled();
    });

    it("tăng attempt ngay trước send và đánh dấu SENT khi thành công", async () => {
        const { db, pushDeliveryUpdateMany } = createDatabase();
        const sendNotification = vi.fn().mockResolvedValue(undefined);

        const result = await drainPushOutbox(drainOptions(), {
            db: db as never,
            sendNotification,
            now: () => fixedNow,
        });

        expect(result.sent).toBe(1);
        expect(sendNotification).toHaveBeenCalledTimes(1);
        expect(pushDeliveryUpdateMany.mock.calls[0][0]).toEqual(expect.objectContaining({
            data: { attemptCount: { increment: 1 } },
        }));
        expect(pushDeliveryUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ status: PushDeliveryStatus.SENT }),
        }));
    });

    it("payload DB không hợp lệ thành DEAD mà không tăng attempt hoặc gọi network", async () => {
        const { db, pushDeliveryUpdateMany } = createDatabase(claimedDelivery({ payload: { broken: true } }));
        const sendNotification = vi.fn();

        const result = await drainPushOutbox(drainOptions(), {
            db: db as never,
            sendNotification,
            now: () => fixedNow,
        });

        expect(result.dead).toBe(1);
        expect(sendNotification).not.toHaveBeenCalled();
        expect(pushDeliveryUpdateMany).toHaveBeenCalledTimes(1);
        expect(pushDeliveryUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                status: PushDeliveryStatus.DEAD,
                lastError: "INVALID_PAYLOAD",
            }),
        }));
    });

    it("payload DB vượt giới hạn byte thành DEAD trước network", async () => {
        const oversizedPayload = {
            ...claimedDelivery().payload,
            body: "📦".repeat(2_000),
        };
        const { db, pushDeliveryUpdateMany } = createDatabase(
            claimedDelivery({ payload: oversizedPayload }),
        );
        const sendNotification = vi.fn();

        const result = await drainPushOutbox(drainOptions(), {
            db: db as never,
            sendNotification,
            now: () => fixedNow,
        });

        expect(result.dead).toBe(1);
        expect(sendNotification).not.toHaveBeenCalled();
        expect(pushDeliveryUpdateMany).toHaveBeenCalledTimes(1);
    });

    it("delivery quá 24 giờ thành DEAD trước attempt và network", async () => {
        const delivery = claimedDelivery({
            createdAt: new Date(fixedNow.getTime() - 24 * 60 * 60 * 1_000),
        });
        const { db, pushDeliveryUpdateMany } = createDatabase(delivery);
        const sendNotification = vi.fn();

        const result = await drainPushOutbox(drainOptions(), {
            db: db as never,
            sendNotification,
            now: () => fixedNow,
        });

        expect(result.dead).toBe(1);
        expect(sendNotification).not.toHaveBeenCalled();
        expect(pushDeliveryUpdateMany).toHaveBeenCalledTimes(1);
        expect(pushDeliveryUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                status: PushDeliveryStatus.DEAD,
                lastError: "DELIVERY_EXPIRED",
            }),
        }));
        expect(pushDeliveryUpdateMany).not.toHaveBeenCalledWith(expect.objectContaining({
            data: { attemptCount: { increment: 1 } },
        }));
    });

    it("VAPID config lỗi dừng worker trước claim và giữ delivery trong queue", async () => {
        const { db, pushDeliveryUpdateMany } = createDatabase();
        const sendNotification = vi.fn();

        await expect(drainPushOutbox(drainOptions(), {
            db: db as never,
            sendNotification,
            assertConfiguration: () => { throw new PushConfigurationError(); },
            now: () => fixedNow,
        })).rejects.toBeInstanceOf(PushConfigurationError);

        expect(sendNotification).not.toHaveBeenCalled();
        expect(db.$queryRaw).not.toHaveBeenCalled();
        expect(pushDeliveryUpdateMany).not.toHaveBeenCalled();
        expect(db.pushWorkerState.upsert).toHaveBeenLastCalledWith(expect.objectContaining({
            update: expect.objectContaining({ lastError: "CONFIGURATION_ERROR" }),
        }));
    });

    it("truyền remaining time budget xuống socket timeout", async () => {
        const { db } = createDatabase();
        const sendNotification = vi.fn().mockResolvedValue(undefined);

        await drainPushOutbox({ ...drainOptions(), timeBudgetMs: 4_000 }, {
            db: db as never,
            sendNotification,
            now: () => fixedNow,
        });

        expect(sendNotification).toHaveBeenCalledWith(expect.objectContaining({
            timeoutMs: expect.any(Number),
        }));
        expect(sendNotification.mock.calls[0][0].timeoutMs).toBeGreaterThan(0);
        expect(sendNotification.mock.calls[0][0].timeoutMs).toBeLessThanOrEqual(4_000);
    });

    it("budget hết sau claim trả delivery về RETRY mà không tăng attempt/network", async () => {
        const { db, pushDeliveryUpdateMany } = createDatabase();
        const sendNotification = vi.fn();
        const clock = vi.spyOn(Date, "now");
        clock
            .mockReturnValueOnce(1_000)
            .mockReturnValueOnce(1_000)
            .mockReturnValue(6_000);

        try {
            const result = await drainPushOutbox({ ...drainOptions(), timeBudgetMs: 4_000 }, {
                db: db as never,
                sendNotification,
                now: () => fixedNow,
            });

            expect(result.retried).toBe(1);
            expect(sendNotification).not.toHaveBeenCalled();
            expect(pushDeliveryUpdateMany).toHaveBeenCalledTimes(1);
            expect(pushDeliveryUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
                data: expect.objectContaining({
                    status: PushDeliveryStatus.RETRY,
                    lastError: "TIME_BUDGET_EXHAUSTED",
                }),
            }));
        } finally {
            clock.mockRestore();
        }
    });

    it("HTTP 410 đánh dấu DEAD và deactivate subscription", async () => {
        const { db, pushSubscriptionUpdateMany } = createDatabase();
        const sendNotification = vi.fn().mockRejectedValue({ statusCode: 410 });

        const result = await drainPushOutbox(drainOptions(), {
            db: db as never,
            sendNotification,
            now: () => fixedNow,
        });

        expect(result.dead).toBe(1);
        expect(pushSubscriptionUpdateMany).toHaveBeenCalled();
    });

    it("HTTP 500 chuyển RETRY sau một phút", async () => {
        const { db, pushDeliveryUpdateMany } = createDatabase();
        const sendNotification = vi.fn().mockRejectedValue({ statusCode: 500 });

        const result = await drainPushOutbox(drainOptions(), {
            db: db as never,
            sendNotification,
            now: () => fixedNow,
        });

        expect(result.retried).toBe(1);
        expect(pushDeliveryUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                status: PushDeliveryStatus.RETRY,
                nextAttemptAt: new Date("2026-08-20T01:01:00.000Z"),
                lastError: "HTTP_500",
            }),
        }));
    });

    it("attempt thứ 6 thất bại kết thúc DEAD thay vì retry", async () => {
        const { db, pushDeliveryUpdateMany } = createDatabase(claimedDelivery({ attemptCount: 5 }));
        const sendNotification = vi.fn().mockRejectedValue({ statusCode: 500 });

        const result = await drainPushOutbox(drainOptions(), {
            db: db as never,
            sendNotification,
            now: () => fixedNow,
        });

        expect(result.dead).toBe(1);
        expect(result.retried).toBe(0);
        expect(pushDeliveryUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ status: PushDeliveryStatus.DEAD }),
        }));
    });

    it("cập nhật heartbeat ngay cả khi queue rỗng", async () => {
        const { db } = createDatabase(claimedDelivery(), false);

        const result = await drainPushOutbox(drainOptions(), {
            db: db as never,
            assertConfiguration: () => ({ subject: "mailto:admin@test.com", publicKey: "key", privateKey: "priv" }),
            now: () => fixedNow,
        });

        expect(result.claimed).toBe(0);
        expect(db.pushWorkerState.upsert).toHaveBeenCalledTimes(2);
    });

    it("target ID rỗng không được biến thành global drain", async () => {
        const { db } = createDatabase();

        const result = await drainPushOutbox({
            ...drainOptions(),
            pushDeliveryIds: [],
        }, {
            db: db as never,
            now: () => fixedNow,
        });

        expect(result.claimed).toBe(0);
        expect(db.$queryRaw).not.toHaveBeenCalled();
    });
});
