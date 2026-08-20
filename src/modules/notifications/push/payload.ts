import { TypeNotification } from "@prisma/client";
import { z } from "zod";
import { PAYMENT_LABELS, STATUS_LABELS } from "@/modules/orders/transitions";
import { NOTIFICATION_EVENT_CATALOG } from "../catalog";
import type {
    NotificationEventSnapshot,
    PreparedNotificationRecipient,
    WebPushPayloadV1,
} from "../types";

export const WEB_PUSH_TITLE_MAX_CODE_POINTS = 80;
export const WEB_PUSH_BODY_MAX_CODE_POINTS = 180;
export const WEB_PUSH_URL_MAX_CODE_POINTS = 512;
export const WEB_PUSH_MAX_BYTES = 3_500;

const FALLBACK_TITLE = "Track Order";
const FALLBACK_BODY = "Có cập nhật đơn hàng mới.";
const FALLBACK_URL = "/notifications";
const notificationEventCodes = NOTIFICATION_EVENT_CATALOG.map((item) => item.code) as [string, ...string[]];

export const webPushPayloadV1Schema = z.object({
    version: z.literal(1),
    notificationId: z.number().int().positive(),
    eventCode: z.enum(notificationEventCodes),
    title: z.string().min(1),
    body: z.string(),
    url: z.string().startsWith("/").max(WEB_PUSH_URL_MAX_CODE_POINTS),
    tag: z.string().min(1).max(128),
    createdAt: z.string().datetime(),
}).strict();

/** Cắt theo Unicode code point để không tạo nửa surrogate pair. */
export function truncateWebPushText(value: string, maxCodePoints: number): string {
    const codePoints = Array.from(value);
    if (codePoints.length <= maxCodePoints) return value;
    if (maxCodePoints <= 1) return "…".slice(0, maxCodePoints);
    return `${codePoints.slice(0, maxCodePoints - 1).join("")}…`;
}

function getSafeRelativeUrl(snapshot: NotificationEventSnapshot, isDeleted: boolean): string {
    const url = isDeleted ? "/orders" : `/orders/${snapshot.orderId}`;
    return truncateWebPushText(url, WEB_PUSH_URL_MAX_CODE_POINTS);
}

function getBody(recipient: PreparedNotificationRecipient): string {
    if (
        recipient.typeNotification === TypeNotification.UPDATE_ORDER_STATUS
        && recipient.snapshot.toStatus
    ) {
        return `Trạng thái đơn hàng: ${STATUS_LABELS[recipient.snapshot.toStatus]}`;
    }

    if (
        recipient.typeNotification === TypeNotification.UPDATE_PAYMENT_STATUS
        && recipient.snapshot.toPayment
    ) {
        return `Trạng thái thanh toán: ${PAYMENT_LABELS[recipient.snapshot.toPayment]}`;
    }

    const catalogItem = NOTIFICATION_EVENT_CATALOG.find((item) => item.code === recipient.eventCode);
    return catalogItem?.description ?? "Có cập nhật đơn hàng mới.";
}

export function getWebPushPayloadByteLength(payload: WebPushPayloadV1): number {
    return new TextEncoder().encode(JSON.stringify(payload)).byteLength;
}

export function isWebPushPayloadWithinLimits(payload: WebPushPayloadV1): boolean {
    return Array.from(payload.title).length <= WEB_PUSH_TITLE_MAX_CODE_POINTS
        && Array.from(payload.body).length <= WEB_PUSH_BODY_MAX_CODE_POINTS
        && Array.from(payload.url).length <= WEB_PUSH_URL_MAX_CODE_POINTS
        && getWebPushPayloadByteLength(payload) <= WEB_PUSH_MAX_BYTES;
}

/**
 * Tạo payload lock-screen không chứa actor, khách hàng, địa chỉ, ghi chú hay chứng từ.
 */
export function buildWebPushPayload(recipient: PreparedNotificationRecipient): WebPushPayloadV1 {
    const catalogItem = NOTIFICATION_EVENT_CATALOG.find((item) => item.code === recipient.eventCode);
    const label = catalogItem?.label ?? "Cập nhật đơn hàng";
    const isDeleted = recipient.typeNotification === TypeNotification.DELETE_ORDER;
    const base = {
        version: 1 as const,
        notificationId: recipient.notificationId,
        eventCode: recipient.eventCode,
        title: truncateWebPushText(
            `${recipient.snapshot.orderCode}: ${label}`,
            WEB_PUSH_TITLE_MAX_CODE_POINTS,
        ),
        body: truncateWebPushText(getBody(recipient), WEB_PUSH_BODY_MAX_CODE_POINTS),
        url: getSafeRelativeUrl(recipient.snapshot, isDeleted),
        tag: `order-${recipient.snapshot.orderId}`,
        createdAt: recipient.createdAt.toISOString(),
    } satisfies WebPushPayloadV1;

    if (isWebPushPayloadWithinLimits(base)) return base;

    return {
        ...base,
        title: FALLBACK_TITLE,
        body: FALLBACK_BODY,
        url: FALLBACK_URL,
    };
}
