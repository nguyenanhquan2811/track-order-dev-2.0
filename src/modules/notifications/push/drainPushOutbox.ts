import "server-only";

import { Prisma, PushDeliveryStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import type { WebPushPayloadV1 } from "../types";
import { isWebPushPayloadWithinLimits, webPushPayloadV1Schema } from "./payload";
import {
    PushConfigurationError,
    getWebPushConfiguration,
    sendWebPushNotification,
    type PushSendInput,
} from "./sender";

const CLAIM_CHUNK_SIZE = 8;
const PROCESSING_RECLAIM_MINUTES = 5;
const MAX_NETWORK_ATTEMPTS = 6;
const DELIVERY_MAX_AGE_MS = 24 * 60 * 60 * 1_000;
const RETRY_DELAYS_MINUTES = [1, 5, 15, 60, 360] as const;

export interface DrainPushOutboxOptions {
    source: "immediate" | "cron";
    pushDeliveryIds?: number[];
    maxDeliveries: number;
    concurrency: number;
    timeBudgetMs: number;
}

export interface DrainPushOutboxResult {
    claimed: number;
    sent: number;
    retried: number;
    dead: number;
    cancelled: number;
    durationMs: number;
}

interface DrainDependencies {
    db: typeof prisma;
    sendNotification: (input: PushSendInput) => Promise<void>;
    assertConfiguration: () => unknown;
    now: () => Date;
}

interface ClaimedDelivery {
    id: number;
    notificationId: number;
    payload: Prisma.JsonValue;
    attemptCount: number;
    createdAt: Date;
    subscription: {
        id: number;
        endpoint: string;
        p256dh: string;
        authKey: string;
        active: boolean;
        expirationTime: Date | null;
        user: { isActive: boolean };
    };
}

interface MutableResultCounts {
    sent: number;
    retried: number;
    dead: number;
    cancelled: number;
}

type FailureDisposition =
    | { kind: "gone"; code: string }
    | { kind: "retry"; code: string }
    | { kind: "dead"; code: string };

function normalizeOptions(options: DrainPushOutboxOptions): DrainPushOutboxOptions {
    return {
        ...options,
        pushDeliveryIds: options.pushDeliveryIds
            ? Array.from(new Set(options.pushDeliveryIds.filter((id) => Number.isInteger(id) && id > 0)))
            : undefined,
        maxDeliveries: Math.max(0, Math.floor(options.maxDeliveries)),
        concurrency: Math.max(1, Math.floor(options.concurrency)),
        timeBudgetMs: Math.max(0, Math.floor(options.timeBudgetMs)),
    };
}

/** Query claim không tăng attemptCount; attempt chỉ tăng ngay trước network call. */
export function buildClaimPushDeliveriesQuery(
    limit: number,
    pushDeliveryIds?: number[],
): Prisma.Sql {
    const idFilter = pushDeliveryIds && pushDeliveryIds.length > 0
        ? Prisma.sql`AND "id" IN (${Prisma.join(pushDeliveryIds)})`
        : Prisma.empty;

    return Prisma.sql`
        UPDATE "push_deliveries"
        SET
            "status" = 'PROCESSING'::"PushDeliveryStatus",
            "lockedAt" = CURRENT_TIMESTAMP,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" IN (
            SELECT "id"
            FROM "push_deliveries"
            WHERE (
                (
                    "status" IN (
                        'PENDING'::"PushDeliveryStatus",
                        'RETRY'::"PushDeliveryStatus"
                    )
                    AND "nextAttemptAt" <= CURRENT_TIMESTAMP
                )
                OR (
                    "status" = 'PROCESSING'::"PushDeliveryStatus"
                    AND "lockedAt" < CURRENT_TIMESTAMP - (${PROCESSING_RECLAIM_MINUTES} * INTERVAL '1 minute')
                )
            )
            ${idFilter}
            ORDER BY "nextAttemptAt" ASC, "id" ASC
            FOR UPDATE SKIP LOCKED
            LIMIT ${limit}
        )
        RETURNING "id"
    `;
}

export async function mapWithConcurrency<T>(
    items: T[],
    concurrency: number,
    worker: (item: T) => Promise<void>,
): Promise<void> {
    let cursor = 0;
    const workerCount = Math.min(Math.max(1, concurrency), items.length);

    await Promise.all(Array.from({ length: workerCount }, async () => {
        while (cursor < items.length) {
            const item = items[cursor];
            cursor += 1;
            await worker(item);
        }
    }));
}

export function classifyPushFailure(error: unknown): FailureDisposition {
    if (error instanceof PushConfigurationError) {
        // Cấu hình là lỗi hạ tầng có thể sửa được, không phải lỗi vĩnh viễn của delivery.
        return { kind: "retry", code: "CONFIGURATION_ERROR" };
    }

    const statusCode = typeof error === "object" && error !== null && "statusCode" in error
        ? Number((error as { statusCode?: unknown }).statusCode)
        : null;

    if (statusCode === 404 || statusCode === 410) {
        return { kind: "gone", code: `HTTP_${statusCode}` };
    }
    if (statusCode === 429 || (statusCode !== null && statusCode >= 500)) {
        return { kind: "retry", code: `HTTP_${statusCode}` };
    }
    if (statusCode !== null) {
        return { kind: "dead", code: `HTTP_${statusCode}` };
    }
    return { kind: "retry", code: "NETWORK_ERROR" };
}

export function getNextRetryAt(attempt: number, now: Date): Date | null {
    if (attempt >= MAX_NETWORK_ATTEMPTS) return null;
    const delayMinutes = RETRY_DELAYS_MINUTES[Math.min(attempt - 1, RETRY_DELAYS_MINUTES.length - 1)];
    return new Date(now.getTime() + delayMinutes * 60 * 1_000);
}

async function cancelDelivery(
    delivery: ClaimedDelivery,
    deactivateSubscription: boolean,
    dependencies: DrainDependencies,
): Promise<void> {
    const updates: Prisma.PrismaPromise<unknown>[] = [
        dependencies.db.pushDelivery.updateMany({
            where: { id: delivery.id, status: PushDeliveryStatus.PROCESSING },
            data: {
                status: PushDeliveryStatus.CANCELLED,
                lockedAt: null,
                lastError: "PREFLIGHT_CANCELLED",
            },
        }),
    ];
    if (deactivateSubscription) {
        updates.push(dependencies.db.pushSubscription.updateMany({
            where: { id: delivery.subscription.id, active: true },
            data: { active: false },
        }));
    }
    await dependencies.db.$transaction(updates);
}

async function processClaimedDelivery(
    delivery: ClaimedDelivery,
    counts: MutableResultCounts,
    dependencies: DrainDependencies,
    deadlineAt: number,
): Promise<void> {
    const now = dependencies.now();
    const isExpired = delivery.subscription.expirationTime !== null
        && delivery.subscription.expirationTime <= now;
    const isTooOld = now.getTime() - delivery.createdAt.getTime() >= DELIVERY_MAX_AGE_MS;

    // Preflight phải chạy trước attempt increment và trước mọi network call.
    if (!delivery.subscription.active || isExpired || !delivery.subscription.user.isActive) {
        await cancelDelivery(
            delivery,
            isExpired || !delivery.subscription.user.isActive,
            dependencies,
        );
        counts.cancelled += 1;
        return;
    }

    if (isTooOld) {
        await dependencies.db.pushDelivery.updateMany({
            where: { id: delivery.id, status: PushDeliveryStatus.PROCESSING },
            data: {
                status: PushDeliveryStatus.DEAD,
                lockedAt: null,
                lastError: "DELIVERY_EXPIRED",
            },
        });
        counts.dead += 1;
        logger.warn("Web Push delivery expired before send", {
            deliveryId: delivery.id,
            notificationId: delivery.notificationId,
            code: "DELIVERY_EXPIRED",
        });
        return;
    }

    const parsedPayload = webPushPayloadV1Schema.safeParse(delivery.payload);
    const validPayload = parsedPayload.success
        ? parsedPayload.data as WebPushPayloadV1
        : null;
    if (!validPayload || !isWebPushPayloadWithinLimits(validPayload)) {
        await dependencies.db.pushDelivery.updateMany({
            where: { id: delivery.id, status: PushDeliveryStatus.PROCESSING },
            data: {
                status: PushDeliveryStatus.DEAD,
                lockedAt: null,
                lastError: "INVALID_PAYLOAD",
            },
        });
        counts.dead += 1;
        logger.warn("Web Push delivery payload rejected", {
            deliveryId: delivery.id,
            notificationId: delivery.notificationId,
            code: "INVALID_PAYLOAD",
        });
        return;
    }

    const remainingTimeMs = deadlineAt - Date.now();
    if (remainingTimeMs <= 0) {
        await dependencies.db.pushDelivery.updateMany({
            where: { id: delivery.id, status: PushDeliveryStatus.PROCESSING },
            data: {
                status: PushDeliveryStatus.RETRY,
                nextAttemptAt: now,
                lockedAt: null,
                lastError: "TIME_BUDGET_EXHAUSTED",
            },
        });
        counts.retried += 1;
        return;
    }

    const attemptUpdate = await dependencies.db.pushDelivery.updateMany({
        where: { id: delivery.id, status: PushDeliveryStatus.PROCESSING },
        data: { attemptCount: { increment: 1 } },
    });
    if (attemptUpdate.count === 0) return;

    const attempt = delivery.attemptCount + 1;
    const startedAt = Date.now();
    try {
        await dependencies.sendNotification({
            endpoint: delivery.subscription.endpoint,
            p256dh: delivery.subscription.p256dh,
            authKey: delivery.subscription.authKey,
            payload: JSON.stringify(validPayload),
            timeoutMs: Math.min(5_000, remainingTimeMs),
        });
        await dependencies.db.pushDelivery.updateMany({
            where: { id: delivery.id, status: PushDeliveryStatus.PROCESSING },
            data: {
                status: PushDeliveryStatus.SENT,
                sentAt: dependencies.now(),
                lockedAt: null,
                lastError: null,
            },
        });
        counts.sent += 1;
        logger.info("Web Push delivery sent", {
            deliveryId: delivery.id,
            notificationId: delivery.notificationId,
            attempt,
            duration: Date.now() - startedAt,
        });
    } catch (error) {
        const disposition = classifyPushFailure(error);
        const failedAt = dependencies.now();
        const tooOld = failedAt.getTime() - delivery.createdAt.getTime() >= DELIVERY_MAX_AGE_MS;

        if (disposition.kind === "gone") {
            await dependencies.db.$transaction([
                dependencies.db.pushDelivery.updateMany({
                    where: { id: delivery.id, status: PushDeliveryStatus.PROCESSING },
                    data: {
                        status: PushDeliveryStatus.DEAD,
                        lockedAt: null,
                        lastError: disposition.code,
                    },
                }),
                dependencies.db.pushSubscription.updateMany({
                    where: { id: delivery.subscription.id, active: true },
                    data: { active: false },
                }),
            ]);
            counts.dead += 1;
        } else {
            const nextAttemptAt = disposition.kind === "retry" && !tooOld
                ? getNextRetryAt(attempt, failedAt)
                : null;
            const willRetry = nextAttemptAt !== null;
            await dependencies.db.pushDelivery.updateMany({
                where: { id: delivery.id, status: PushDeliveryStatus.PROCESSING },
                data: {
                    status: willRetry ? PushDeliveryStatus.RETRY : PushDeliveryStatus.DEAD,
                    nextAttemptAt: nextAttemptAt ?? failedAt,
                    lockedAt: null,
                    lastError: disposition.code,
                },
            });
            if (willRetry) counts.retried += 1;
            else counts.dead += 1;
        }

        logger.warn("Web Push delivery failed", {
            deliveryId: delivery.id,
            notificationId: delivery.notificationId,
            attempt,
            disposition: disposition.kind,
            code: disposition.code,
            duration: Date.now() - startedAt,
        });
    }
}

async function updateWorkerAttempt(
    source: DrainPushOutboxOptions["source"],
    now: Date,
    db: typeof prisma,
): Promise<void> {
    const timestampField = source === "cron" ? "lastCronAttemptAt" : "lastImmediateAttemptAt";
    await db.pushWorkerState.upsert({
        where: { id: 1 },
        create: { id: 1, [timestampField]: now },
        // Chỉ một lần drain hoàn tất mới được xóa lastError. Nếu worker chết giữa
        // chừng, health endpoint vẫn phải giữ được nguyên nhân gần nhất.
        update: { [timestampField]: now },
    });
}

async function updateWorkerCompletion(
    source: DrainPushOutboxOptions["source"],
    now: Date,
    result: Omit<DrainPushOutboxResult, "durationMs">,
    db: typeof prisma,
): Promise<void> {
    const successField = source === "cron" ? "lastCronSuccessAt" : "lastImmediateSuccessAt";
    await db.pushWorkerState.upsert({
        where: { id: 1 },
        create: {
            id: 1,
            [successField]: now,
            lastClaimed: result.claimed,
            lastSent: result.sent,
            lastRetried: result.retried,
            lastDead: result.dead,
            lastCancelled: result.cancelled,
        },
        update: {
            [successField]: now,
            lastError: null,
            lastClaimed: result.claimed,
            lastSent: result.sent,
            lastRetried: result.retried,
            lastDead: result.dead,
            lastCancelled: result.cancelled,
        },
    });
}

async function updateWorkerFailure(
    source: DrainPushOutboxOptions["source"],
    now: Date,
    db: typeof prisma,
    code: "CONFIGURATION_ERROR" | "DRAIN_FAILED",
): Promise<void> {
    const attemptField = source === "cron" ? "lastCronAttemptAt" : "lastImmediateAttemptAt";
    await db.pushWorkerState.upsert({
        where: { id: 1 },
        create: { id: 1, [attemptField]: now, lastError: code },
        update: { [attemptField]: now, lastError: code },
    });
}

export async function drainPushOutbox(
    rawOptions: DrainPushOutboxOptions,
    dependencyOverrides: Partial<DrainDependencies> = {},
): Promise<DrainPushOutboxResult> {
    const options = normalizeOptions(rawOptions);
    const dependencies: DrainDependencies = {
        db: dependencyOverrides.db ?? prisma,
        sendNotification: dependencyOverrides.sendNotification ?? sendWebPushNotification,
        assertConfiguration: dependencyOverrides.assertConfiguration
            ?? (dependencyOverrides.sendNotification ? () => undefined : getWebPushConfiguration),
        now: dependencyOverrides.now ?? (() => new Date()),
    };
    const startedAt = Date.now();
    const deadlineAt = startedAt + options.timeBudgetMs;
    const counts: MutableResultCounts = { sent: 0, retried: 0, dead: 0, cancelled: 0 };
    let claimed = 0;
    const hasEmptyTargetSet = options.pushDeliveryIds !== undefined
        && options.pushDeliveryIds.length === 0;

    await updateWorkerAttempt(options.source, dependencies.now(), dependencies.db);

    try {
        // Kiểm tra VAPID trước khi claim để lỗi cấu hình không đầu độc từng delivery
        // thành DEAD. Explicit empty target là no-op nên không cần cấu hình push.
        if (!hasEmptyTargetSet && options.maxDeliveries > 0) {
            dependencies.assertConfiguration();
        }

        while (
            !hasEmptyTargetSet
            && claimed < options.maxDeliveries
            && Date.now() - startedAt < options.timeBudgetMs
        ) {
            const chunkLimit = Math.min(
                CLAIM_CHUNK_SIZE,
                options.maxDeliveries - claimed,
            );
            const claimedRows = await dependencies.db.$queryRaw<{ id: number }[]>(
                buildClaimPushDeliveriesQuery(chunkLimit, options.pushDeliveryIds),
            );
            if (claimedRows.length === 0) break;

            claimed += claimedRows.length;
            const deliveries = await dependencies.db.pushDelivery.findMany({
                where: { id: { in: claimedRows.map((row) => row.id) } },
                select: {
                    id: true,
                    notificationId: true,
                    payload: true,
                    attemptCount: true,
                    createdAt: true,
                    subscription: {
                        select: {
                            id: true,
                            endpoint: true,
                            p256dh: true,
                            authKey: true,
                            active: true,
                            expirationTime: true,
                            user: { select: { isActive: true } },
                        },
                    },
                },
            });

            await mapWithConcurrency(deliveries, options.concurrency, (delivery) =>
                processClaimedDelivery(delivery, counts, dependencies, deadlineAt));
        }

        const resultWithoutDuration = { claimed, ...counts };
        await updateWorkerCompletion(
            options.source,
            dependencies.now(),
            resultWithoutDuration,
            dependencies.db,
        );
        return {
            ...resultWithoutDuration,
            durationMs: Date.now() - startedAt,
        };
    } catch (error) {
        const code = error instanceof PushConfigurationError
            ? "CONFIGURATION_ERROR"
            : "DRAIN_FAILED";
        await updateWorkerFailure(
            options.source,
            dependencies.now(),
            dependencies.db,
            code,
        ).catch(() => undefined);
        logger.error("Web Push outbox drain failed", {
            source: options.source,
            claimed,
            code,
        });
        throw error;
    }
}
