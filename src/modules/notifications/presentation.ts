import { OrderStatus } from "@prisma/client";
import { NOTIFICATION_EVENT_CATALOG, NOTIFICATION_EVENT_CODES } from "./catalog";
import type { NotificationEventSnapshot, NotificationPresentation } from "./types";
import { PERMISSIONS } from "@/permissions/registry";
import { PAYMENT_LABELS, STATUS_LABELS } from "@/modules/orders/transitions";

export const NOTIFICATION_TITLE_MAX_CODE_POINTS = 80;
export const NOTIFICATION_BODY_MAX_CODE_POINTS = 240;

const FALLBACK_LABEL = "Cập nhật đơn hàng";
const FALLBACK_DESCRIPTION = "Đơn hàng có cập nhật mới.";
const UNASSIGNED_DELIVERY_PERSON = "chưa gán";
const MISSING_DELIVERY_ADDRESS = "Chưa có địa chỉ";
const NOTIFICATION_DESCRIPTION_MAX_CODE_POINTS = 170;

/** Cắt theo Unicode code point để không làm hỏng emoji hoặc ký tự ngoài BMP. */
export function truncateNotificationText(value: string, maxCodePoints: number): string {
    const codePoints = Array.from(value);
    if (codePoints.length <= maxCodePoints) return value;
    if (maxCodePoints <= 1) return "…".slice(0, maxCodePoints);
    return `${codePoints.slice(0, maxCodePoints - 1).join("")}…`;
}

function joinTitle(orderCode: string, detail?: string | null): string {
    return detail ? `${orderCode}: ${detail}` : orderCode;
}

function fitLabelBesideDescription(label: string, description: string): string {
    // Web Push chỉ có một trường body. Chừa nguyên dung lượng cho description nghiệp vụ,
    // rồi mới rút gọn label động (địa chỉ) để giữ được diễn biến quan trọng trước -> sau.
    const separatorLength = label && description ? 1 : 0;
    const labelBudget = Math.max(
        1,
        NOTIFICATION_BODY_MAX_CODE_POINTS - Array.from(description).length - separatorLength,
    );
    return truncateNotificationText(label, labelBudget);
}

function finishSentence(value: string): string {
    const trimmed = value.trim();
    if (!trimmed) return trimmed;
    return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function compactValue(value: string | null | undefined, emptyLabel = "đã xóa"): string {
    const normalized = value?.trim();
    return normalized ? `“${truncateNotificationText(normalized, 42)}”` : emptyLabel;
}

function joinVietnamese(items: string[]): string {
    if (items.length <= 1) return items[0] ?? "";
    return `${items.slice(0, -1).join(", ")} và ${items.at(-1)}`;
}

function appendOperationalNote(base: string, note: string | null | undefined): string {
    const normalizedNote = note?.trim();
    if (!normalizedNote) return finishSentence(base);
    return `${finishSentence(base)} ${finishSentence(normalizedNote)}`;
}

function withoutLeadingAction(value: string): string {
    return value.trim().replace(/^(thay đổi|cập nhật)\s+/i, "");
}

function withoutLeadingIcon(value: string): string {
    return value.replace(/^[^\p{L}\p{N}]+/u, "");
}

/**
 * Describe actor and previous value.
 * @param actorName - Name of the actor.
 * @param from - Previous value.
 * @param to - New value.
 * @param fallbackAction - Fallback action.
 * @returns String describing the actor and previous value.
 */
function describeActorAndPreviousValue(
    actorName: string,
    from: string | null,
    to: string | null,
    fallbackAction: string,
): string {
    if (from && to && from !== to) return `${actorName} chuyển từ ${from}`;
    return `${actorName} ${fallbackAction}`;
}

/**
 * Tạo nhãn ngắn (ví dụ: "Đơn hàng mới", "Thông tin giao hàng", "Người giao thay đổi"...).
 * Dùng cho phần `label` của notification, xuất hiện bên cạnh icon và dòng tiêu đề.
 */
function buildPresentationLabel(
    eventCode: string | null | undefined,
    snapshot: NotificationEventSnapshot,
    fallback: string,
): string {
    switch (eventCode) {
        case NOTIFICATION_EVENT_CODES.ORDER_CREATED:
            return "Đơn hàng mới";
        case NOTIFICATION_EVENT_CODES.ORDER_BASIC_INFO_UPDATED:
            return "Thông tin đơn hàng";
        case NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED:
            return "Thông tin giao hàng";
        case NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED:
            return snapshot.newDeliveryPersonName
                ? `Người giao: ${snapshot.newDeliveryPersonName}`
                : fallback;
        case NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED:
            return "Đã gỡ người giao";
        case NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED:
            return "Người giao thay đổi";
        case NOTIFICATION_EVENT_CODES.ORDER_DELETED:
            return "Đơn hàng đã xóa";
        case NOTIFICATION_EVENT_CODES.COMPLAINT_CREATED:
            return snapshot.complaintCode ? `Khiếu nại mới · ${snapshot.complaintCode}` : "Khiếu nại mới";
        case NOTIFICATION_EVENT_CODES.COMPLAINT_UPDATED:
            return snapshot.complaintCode ? `Cập nhật ${snapshot.complaintCode}` : "Cập nhật khiếu nại";
        case NOTIFICATION_EVENT_CODES.COMPLAINT_INVESTIGATING:
            return snapshot.complaintCode ? `Đang kiểm tra · ${snapshot.complaintCode}` : "Đang kiểm tra khiếu nại";
        case NOTIFICATION_EVENT_CODES.COMPLAINT_INFORMED:
            return snapshot.complaintCode ? `Đã thông tin · ${snapshot.complaintCode}` : "Đã thông tin khiếu nại";
        case NOTIFICATION_EVENT_CODES.COMPLAINT_RETURNED_TO_REVIEW:
            return snapshot.complaintCode ? `Kiểm tra lại · ${snapshot.complaintCode}` : "Kiểm tra lại khiếu nại";
        case NOTIFICATION_EVENT_CODES.COMPLAINT_PROCESSING:
            return snapshot.complaintCode ? `Giao bù/đổi · ${snapshot.complaintCode}` : "Đơn bù/đổi (KN)";
        case NOTIFICATION_EVENT_CODES.COMPLAINT_RESOLVED:
            return snapshot.complaintCode ? `Đã xử lý · ${snapshot.complaintCode}` : "Khiếu nại đã xử lý";
        case NOTIFICATION_EVENT_CODES.COMPLAINT_CANCELLED:
            return snapshot.complaintCode ? `Đã huỷ · ${snapshot.complaintCode}` : "Khiếu nại đã huỷ";
        default:
            return fallback;
    }
}

/**
 * Dựng nội dung chi tiết (rich description) cho notification:
 * - Đảm bảo luôn có dòng mở đầu tóm tắt (mục tiêu: ai + làm gì + kết quả).
 * - Ưu tiên hiển thị thông tin quan trọng nhất (trạng thái thay đổi / giao hàng / doanh thu / giảm giá) ngay đầu.
 */
function buildRichDescription(
    eventCode: string | null | undefined,
    snapshot: NotificationEventSnapshot,
    fallback: string,
    addressShownInLabel: boolean,
): string {
    const actorName = snapshot.actorName || "Hệ thống";
    const statusFrom = snapshot.fromStatus ? STATUS_LABELS[snapshot.fromStatus] : null;
    const statusTo = snapshot.toStatus ? STATUS_LABELS[snapshot.toStatus] : null;
    const paymentFrom = snapshot.fromPayment ? PAYMENT_LABELS[snapshot.fromPayment] : null;
    const paymentTo = snapshot.toPayment ? PAYMENT_LABELS[snapshot.toPayment] : null;
    let description = fallback;

    switch (eventCode) {
        // tạo đơn
        case NOTIFICATION_EVENT_CODES.ORDER_CREATED: {
            const actionLabel = snapshot.toStatus === OrderStatus.CUT_ORDER_CREATED
                ? "tạo đơn (Lệnh cắt)"
                : "tạo đơn";
            description = paymentTo
                ? `${actorName} ${actionLabel} · ${withoutLeadingIcon(paymentTo)}.`
                : `${actorName} ${actionLabel}.`;
            break;
        }

        // cập nhật thông tin cơ bản của đơn hàng
        case NOTIFICATION_EVENT_CODES.ORDER_BASIC_INFO_UPDATED:
            description = snapshot.changeNote?.trim()
                ? `${actorName}: ${finishSentence(withoutLeadingAction(snapshot.changeNote))}`
                : `${actorName} cập nhật.`;
            break;

        // thay đổi trạng thái đơn hàng
        case NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED:
        case NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED:
        case NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CUTTING:
        case NOTIFICATION_EVENT_CODES.ORDER_STATUS_CUTTING:
        case NOTIFICATION_EVENT_CODES.ORDER_STATUS_PULLING:
        case NOTIFICATION_EVENT_CODES.ORDER_STATUS_STOCK_READY:
        case NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARING:
        case NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARED:
        case NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERING:
        case NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERED:
        case NOTIFICATION_EVENT_CODES.ORDER_STATUS_CANCELLED: {
            const summary = describeActorAndPreviousValue(
                actorName,
                statusFrom,
                statusTo,
                eventCode === NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED
                    ? "chuyển lệnh cắt chờ kéo hàng"
                    : eventCode === NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CUTTING
                        ? "chuyển lệnh cắt chờ cắt"
                        : "cập nhật trạng thái",
            );
            description = appendOperationalNote(summary, snapshot.changeNote);
            break;
        }

        // thay đổi trạng thái thanh toán
        case NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_CASH:
        case NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAID:
        case NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAY_LATER:
        case NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_NOT_CONFIRMED:
        case NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_DEBT:
        case NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_AWAIT_APPROVAL: {
            const summary = describeActorAndPreviousValue(
                actorName,
                paymentFrom ? withoutLeadingIcon(paymentFrom) : null,
                paymentTo ? withoutLeadingIcon(paymentTo) : null,
                "cập nhật thanh toán",
            );
            description = appendOperationalNote(summary, snapshot.changeNote);
            break;
        }

        // cập nhật thông tin giao hàng
        case NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED: {
            const changedDetails: string[] = [];
            const addressChanged = snapshot.oldDeliveryAddress !== snapshot.newDeliveryAddress;
            if (addressChanged && !addressShownInLabel) {
                changedDetails.push(`địa chỉ → ${compactValue(snapshot.newDeliveryAddress, "Chưa có địa chỉ")}`);
            }
            if (snapshot.oldVehicleInfo !== snapshot.newVehicleInfo) {
                changedDetails.push(`phương tiện → ${compactValue(snapshot.newVehicleInfo)}`);
            }
            if (snapshot.oldDispatchNote !== snapshot.newDispatchNote) {
                changedDetails.push(`ghi chú điều phối → ${compactValue(snapshot.newDispatchNote)}`);
            }
            description = changedDetails.length
                ? `${actorName}: ${joinVietnamese(changedDetails)}.`
                : addressChanged && addressShownInLabel
                    ? `Cập nhật bởi ${actorName}.`
                    : snapshot.changeNote?.trim()
                        ? `${actorName}: ${finishSentence(withoutLeadingAction(snapshot.changeNote))}`
                        : fallback;
            break;
        }

        // gán nhân viên giao hàng
        case NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED:
            description = snapshot.newDeliveryPersonName
                ? `Phân công bởi ${actorName}.`
                : fallback;
            break;
        // hủy gán nhân viên giao hàng
        case NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED:
            description = snapshot.oldDeliveryPersonName
                ? `Người giao trước: ${snapshot.oldDeliveryPersonName} · thực hiện bởi ${actorName}.`
                : fallback;
            break;
        // gán lại nhân viên giao hàng
        case NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED:
            description = snapshot.oldDeliveryPersonName && snapshot.newDeliveryPersonName
                ? `${actorName}: ${snapshot.oldDeliveryPersonName} → ${snapshot.newDeliveryPersonName}.`
                : fallback;
            break;

        // hoạt động thanh toán
        case NOTIFICATION_EVENT_CODES.PAYMENT_ACTIVITY: {
            description = snapshot.changeNote?.trim()
                ? `${actorName}: ${finishSentence(withoutLeadingAction(snapshot.changeNote))}`
                : paymentFrom && paymentTo && paymentFrom !== paymentTo
                    ? `${actorName}: ${withoutLeadingIcon(paymentFrom)} → ${withoutLeadingIcon(paymentTo)}.`
                    : `${actorName} ghi nhận hoạt động mới.`;
            break;
        }

        // xóa đơn hàng
        case NOTIFICATION_EVENT_CODES.ORDER_DELETED:
            description = `Thực hiện bởi ${actorName}${statusTo ? ` · trạng thái cuối: ${statusTo}` : ""}.`;
            break;

        // luồng khiếu nại
        case NOTIFICATION_EVENT_CODES.COMPLAINT_CREATED:
            description = appendOperationalNote(`${actorName} tạo phiếu khiếu nại`, snapshot.changeNote);
            break;
        case NOTIFICATION_EVENT_CODES.COMPLAINT_UPDATED:
            description = appendOperationalNote(`${actorName} cập nhật thông tin khiếu nại`, snapshot.changeNote);
            break;
        case NOTIFICATION_EVENT_CODES.COMPLAINT_INVESTIGATING:
            description = appendOperationalNote(`${actorName} đã tiếp nhận và đang kiểm tra`, snapshot.changeNote);
            break;
        case NOTIFICATION_EVENT_CODES.COMPLAINT_INFORMED:
            description = appendOperationalNote(`${actorName} đã chốt kết luận kiểm tra`, snapshot.changeNote);
            break;
        case NOTIFICATION_EVENT_CODES.COMPLAINT_RETURNED_TO_REVIEW:
            description = appendOperationalNote(`${actorName} chuyển lại để Kho kiểm tra`, snapshot.changeNote);
            break;
        case NOTIFICATION_EVENT_CODES.COMPLAINT_PROCESSING:
            description = appendOperationalNote(
                `${actorName} xác nhận bù/đổi hàng, cần điều phối giao lại`,
                snapshot.changeNote,
            );
            break;
        case NOTIFICATION_EVENT_CODES.COMPLAINT_RESOLVED:
            description = appendOperationalNote(`${actorName} xác nhận đã xử lý xong khiếu nại`, snapshot.changeNote);
            break;
        case NOTIFICATION_EVENT_CODES.COMPLAINT_CANCELLED:
            description = appendOperationalNote(
                `${actorName} đã huỷ phiếu khiếu nại`,
                snapshot.cancellationReason ?? snapshot.changeNote,
            );
            break;

        default:
            break;
    }

    return truncateNotificationText(description, NOTIFICATION_DESCRIPTION_MAX_CODE_POINTS);
}

/**
 * Tạo nội dung thống nhất cho Push, Toast, Navbar và trang thông báo.
 *
 * Quyền dùng ở đây là quyền của người nhận/người đang xem (`viewerPermissions`),
 * tuyệt đối không phải quyền của actor đã gây ra sự kiện. Khi có nhiều quyền, nghiệp
 * vụ ưu tiên: tạo đơn/kế toán duyệt -> cập nhật thông tin -> giao hàng.
 */
export function buildNotificationPresentation(
    eventCode: string | null | undefined,
    snapshot: NotificationEventSnapshot,
    viewerPermissions: readonly string[],
): NotificationPresentation {
    const catalogItem = NOTIFICATION_EVENT_CATALOG.find((item) => item.code === eventCode);
    const catalogLabel = catalogItem?.label ?? FALLBACK_LABEL;
    const presentationLabel = buildPresentationLabel(eventCode, snapshot, catalogLabel);
    const orderCode = snapshot.orderCode || "Đơn hàng";
    if (eventCode === NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK) {
        return {
            title: truncateNotificationText(orderCode, NOTIFICATION_TITLE_MAX_CODE_POINTS),
            label: presentationLabel,
            description: catalogItem?.fallbackDescription ?? FALLBACK_DESCRIPTION,
        };
    }

    const canCreateOrder = viewerPermissions.includes(PERMISSIONS.ORDER.CREATE);
    const canApprovePayment = viewerPermissions.includes(PERMISSIONS.PAYMENT.APPROVE);
    const canUpdateInfor = viewerPermissions.includes(PERMISSIONS.ORDER.UPDATE_INFOR);
    const canUpdateDelivery = viewerPermissions.includes(PERMISSIONS.ORDER.UPDATE_DELIVERY);
    const addressShownInLabel = eventCode === NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED
        && !canCreateOrder
        && !canApprovePayment
        && !canUpdateInfor
        && canUpdateDelivery;
    const description = buildRichDescription(
        eventCode,
        snapshot,
        catalogItem?.fallbackDescription ?? FALLBACK_DESCRIPTION,
        addressShownInLabel,
    );
    if (canCreateOrder || canApprovePayment) {
        return {
            title: truncateNotificationText(
                joinTitle(orderCode, snapshot.customerName),
                NOTIFICATION_TITLE_MAX_CODE_POINTS,
            ),
            label: presentationLabel,
            description,
        };
    }

    if (canUpdateInfor) {
        // null nghĩa là đơn thực sự chưa có người giao; undefined là snapshot cũ chưa lưu trường này.
        const deliveryPersonName = snapshot.currentDeliveryPersonName === null
            ? UNASSIGNED_DELIVERY_PERSON
            : snapshot.currentDeliveryPersonName;
        return {
            title: truncateNotificationText(
                joinTitle(orderCode, deliveryPersonName),
                NOTIFICATION_TITLE_MAX_CODE_POINTS,
            ),
            label: presentationLabel,
            description,
        };
    }

    if (canUpdateDelivery && eventCode === NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED) {
        // Snapshot cũ dùng catalog label thay vì khẳng định sai rằng đơn chưa có địa chỉ.
        const addressLabel = snapshot.deliveryAddress === undefined
            ? presentationLabel
            : snapshot.deliveryAddress?.trim() || MISSING_DELIVERY_ADDRESS;
        return {
            title: truncateNotificationText(orderCode, NOTIFICATION_TITLE_MAX_CODE_POINTS),
            label: fitLabelBesideDescription(addressLabel, description),
            description,
        };
    }

    // Fallback phòng thủ cho role tùy chỉnh: recipient đã được rule cho phép nhận event,
    // nhưng không có một trong các quyền presentation chuyên biệt ở trên.
    return {
        title: truncateNotificationText(orderCode, NOTIFICATION_TITLE_MAX_CODE_POINTS),
        label: presentationLabel,
        description,
    };
}

export function buildNotificationBody(presentation: NotificationPresentation): string {
    return [presentation.label, presentation.description].filter(Boolean).join("\n");
}
