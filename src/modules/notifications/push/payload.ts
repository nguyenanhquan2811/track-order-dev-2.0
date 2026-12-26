import { z } from "zod";
import { NOTIFICATION_EVENT_CATALOG } from "../catalog";
import type {
    PreparedNotificationRecipient,
    WebPushPayloadV1,
} from "../types";
import {
    buildNotificationBody,
    buildNotificationPresentation,
    NOTIFICATION_BODY_MAX_CODE_POINTS,
    NOTIFICATION_TITLE_MAX_CODE_POINTS,
    truncateNotificationText,
} from "../presentation";
import { buildNotificationTargetUrl } from "../target";

export const WEB_PUSH_TITLE_MAX_CODE_POINTS = NOTIFICATION_TITLE_MAX_CODE_POINTS;
export const WEB_PUSH_BODY_MAX_CODE_POINTS = NOTIFICATION_BODY_MAX_CODE_POINTS;
export const WEB_PUSH_URL_MAX_CODE_POINTS = 512;
export const WEB_PUSH_MAX_BYTES = 3_500;

const FALLBACK_TITLE = "Track Order";
const FALLBACK_BODY = "Có cập nhật đơn hàng mới.";
const FALLBACK_URL = "/notifications";
const notificationEventCodes = NOTIFICATION_EVENT_CATALOG.map((item) => item.code) as [string, ...string[]];

// schema của webpush payload version 1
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

// Hàm cắt theo Unicode code point để không tạo nửa surrogate pair.
export function truncateWebPushText(value: string, maxCodePoints: number): string {
    return truncateNotificationText(value, maxCodePoints);
}

// lấy url an toàn
function getSafeRelativeUrl(recipient: PreparedNotificationRecipient): string {
    const url = buildNotificationTargetUrl({
        eventCode: recipient.eventCode,
        typeNotification: recipient.typeNotification,
        orderId: recipient.snapshot.orderId,
        orderCode: recipient.snapshot.orderCode,
        complaintId: recipient.snapshot.complaintId,
        rootOrderId: recipient.snapshot.rootOrderId,
    });
    return truncateWebPushText(url, WEB_PUSH_URL_MAX_CODE_POINTS);
}

// lấy tổng dung lượng của payload
export function getWebPushPayloadByteLength(payload: WebPushPayloadV1): number {
    return new TextEncoder().encode(JSON.stringify(payload)).byteLength;
}

// kiểm tra xem payload có nằm trong giới hạn cho phép không
export function isWebPushPayloadWithinLimits(payload: WebPushPayloadV1): boolean {
    return Array.from(payload.title).length <= WEB_PUSH_TITLE_MAX_CODE_POINTS
        && Array.from(payload.body).length <= WEB_PUSH_BODY_MAX_CODE_POINTS
        && Array.from(payload.url).length <= WEB_PUSH_URL_MAX_CODE_POINTS
        && getWebPushPayloadByteLength(payload) <= WEB_PUSH_MAX_BYTES;
}

/**
 * Tạo payload lock-screen theo quyền của chính recipient.
 * Presentation đã lọc dữ liệu theo nghiệp vụ trước khi được ghi vào push outbox.
 */
export function buildWebPushPayload(recipient: PreparedNotificationRecipient): WebPushPayloadV1 {
    const presentation = buildNotificationPresentation(
        recipient.eventCode,
        recipient.snapshot,
        recipient.viewerPermissions,
    );
    // thông tin base của payload
    const base = {
        version: 1 as const,
        notificationId: recipient.notificationId,
        eventCode: recipient.eventCode,
        title: truncateWebPushText(presentation.title, WEB_PUSH_TITLE_MAX_CODE_POINTS),
        // Web Push chỉ có body nên ghép label và catalog description thành hai dòng.
        body: truncateWebPushText(
            buildNotificationBody(presentation),
            WEB_PUSH_BODY_MAX_CODE_POINTS,
        ),
        url: getSafeRelativeUrl(recipient),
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
