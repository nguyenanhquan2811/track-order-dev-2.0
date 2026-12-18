import type { PaymentStatus } from "@prisma/client";
import { BUSINESS_ACTIONS } from "../business-actions";

/**
 * Policy classifier cho mutation chuyển trạng thái thanh toán.
 *
 * File không quyết định allow/deny. Nó chuyển intent cùng trạng thái payment hiện
 * tại thành action server-owned, để kernel áp đúng permission:
 * - `AWAIT_APPROVAL → PAID|NOT_CONFIRMED`: quyết định duyệt/từ chối, cần
 *   `PAYMENT.APPROVE` qua `payment.approval.decide`.
 * - Mọi transition khác: cập nhật thông thường, cần `PAYMENT.UPDATE` qua
 *   `payment.status.update`.
 *
 * Caller phải phân loại sau khi load trạng thái hiện tại từ DB; không nhận action
 * đã phân loại sẵn từ client.
 */
export function classifyPaymentTransition(fromPayment: PaymentStatus, toPayment: PaymentStatus) {
  return fromPayment === "AWAIT_APPROVAL" && (toPayment === "PAID" || toPayment === "NOT_CONFIRMED")
    ? BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE
    : BUSINESS_ACTIONS.PAYMENT.STATUS_UPDATE;
}
