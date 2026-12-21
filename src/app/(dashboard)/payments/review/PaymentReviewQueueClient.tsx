"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { linkReviewCaseToOrderAction } from "@/modules/payments/actions";
import styles from "./page.module.css";

interface ReviewQueueData {
  permissions: {
    canLink: boolean;
    canViewRaw: boolean;
  };
  cases: Array<{
    id: string;
    reason: string;
    candidateCode: string | null;
    createdAt: string;
    order: { id: number; orderCode: string; orderStatus: string; paymentStatus: string } | null;
    intent: { publicId: string; expectedAmount: string; status: string; paymentCode: string } | null;
    transaction: {
      id: string;
      direction: string;
      destinationAccount: string;
      amount: string;
      occurredAt: string;
      content: string | null;
      bankReference: string | null;
      paymentCode: string | null;
      status: string;
      reconciliationStatus: string;
      raw?: { body: string | null; headers: unknown; retentionDeletedAt: string | null };
    };
  }>;
  failedDeliveries: Array<{
    id: string;
    provider: string;
    attemptCount: number;
    lastError: string | null;
    receivedAt: string;
  }>;
  oldestUnreconciledAt: string | null;
}

const REASONS: Record<string, string> = {
  AMOUNT_UNDERPAID: "Khách chuyển thiếu tiền",
  AMOUNT_OVERPAID: "Khách chuyển thừa tiền",
  PAYMENT_CODE_MISSING: "Thiếu mã thanh toán",
  PAYMENT_CODE_UNKNOWN: "Không tìm thấy mã đơn hàng",
  AMBIGUOUS_PAYMENT_CODE: "Mã thanh toán không xác định duy nhất",
  DESTINATION_ACCOUNT_MISMATCH: "Sai tài khoản nhận tiền",
  SUPERSEDED_INTENT: "Khách sử dụng yêu cầu thanh toán cũ",
  AUTO_APPROVAL_LIMIT_EXCEEDED: "Vượt ngưỡng tự động xác nhận",
  TRANSACTION_ALREADY_ALLOCATED: "Giao dịch đã được phân bổ",
  PRIOR_TRANSACTION_FOR_INTENT: "Đơn đã có giao dịch trước đó",
  AMBIGUOUS_PROVIDER_CORRELATION: "Dữ liệu nhà cung cấp có nhiều giao dịch tương tự",
  PROCESSING_FAILED: "Xử lý giao dịch thất bại",
  AUTO_APPROVAL_DISABLED: "Tự động xác nhận đang tắt",
  SHADOW_MODE: "Đang chạy chế độ theo dõi thử nghiệm",
  PROVIDER_REQUEST_NOT_FOUND: "Không tìm thấy yêu cầu payOS tương ứng",
  PROVIDER_REQUEST_MISMATCH: "Khóa đối chiếu payOS không khớp",
};

function money(value: string): string {
  return `${new Intl.NumberFormat("vi-VN").format(Number(value))} ₫`;
}

export function PaymentReviewQueueClient({ data }: { data: ReviewQueueData }) {
  const router = useRouter();
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  async function linkCase(reviewCaseId: string, form: HTMLFormElement) {
    const formData = new FormData(form);
    setLinkingId(reviewCaseId);
    setFeedback(null);
    try {
      const result = await linkReviewCaseToOrderAction({
        reviewCaseId,
        orderCode: formData.get("orderCode"),
        note: formData.get("note"),
      });
      if (!result.success) {
        setFeedback({ type: "error", text: result.error });
        return;
      }
      setFeedback({
        type: "success",
        text: result.unchanged
          ? "Giao dịch đã được liên kết với đơn này trước đó."
          : "Đã liên kết giao dịch với đơn hàng. Bạn có thể mở đơn để tiếp tục duyệt.",
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Mất kết nối khi liên kết giao dịch. Vui lòng kiểm tra mạng và thử lại." });
    } finally {
      setLinkingId(null);
    }
  }

  return (
    <>
      <div className={styles.summary}>
        <div className={styles.metric}><span>Đang chờ xử lý</span><strong>{data.cases.length}</strong></div>
        <div className={styles.metric}><span>Webhook xử lý thất bại</span><strong>{data.failedDeliveries.length}</strong></div>
        <div className={styles.metric}>
          <span>Giao dịch chưa đối soát lâu nhất</span>
          <strong>{data.oldestUnreconciledAt ? new Date(data.oldestUnreconciledAt).toLocaleDateString("vi-VN") : "Không có"}</strong>
        </div>
      </div>
      {feedback && <div className={`${styles.feedback} ${feedback.type === "error" ? styles.error : ""}`} role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</div>}
      <div className={styles.list}>
        {data.cases.length === 0 ? (
          <div className={styles.empty}>Không có giao dịch nào đang chờ kiểm tra.</div>
        ) : data.cases.map((review) => (
          <article key={review.id} className={styles.card}>
            <div className={styles.cardHeader}>
              <div className={styles.reason}>{REASONS[review.reason] ?? "Giao dịch cần kiểm tra thủ công"}</div>
              <div className={styles.amount}>{money(review.transaction.amount)}</div>
            </div>
            <div className={styles.details}>
              <div>Thời gian: <strong>{new Date(review.transaction.occurredAt).toLocaleString("vi-VN")}</strong></div>
              <div>Mã nhận diện: <strong>{review.transaction.paymentCode || review.candidateCode || "Không có"}</strong></div>
              <div>Tài khoản nhận: <strong>{review.transaction.destinationAccount}</strong></div>
              <div>Tham chiếu: <strong>{review.transaction.bankReference || "Không có"}</strong></div>
              <div style={{ gridColumn: "1 / -1" }}>Nội dung: <strong>{review.transaction.content || "Không có"}</strong></div>
            </div>
            {review.transaction.raw && (
              <details className={styles.raw}>
                <summary>Dữ liệu gốc dành cho người có quyền nâng cao</summary>
                <pre>{review.transaction.raw.body || "Dữ liệu gốc đã hết thời gian lưu trữ."}</pre>
                {review.transaction.raw.headers != null && <pre>{JSON.stringify(review.transaction.raw.headers, null, 2)}</pre>}
              </details>
            )}
            {review.order ? (
              <div className={styles.actions}>
                <Link className={styles.link} href={`/orders/${review.order.id}?returnTo=${encodeURIComponent("/payments/review")}`}>Mở đơn {review.order.orderCode}</Link>
              </div>
            ) : data.permissions.canLink ? (
              <form className={styles.linkForm} onSubmit={(event) => {
                event.preventDefault();
                void linkCase(review.id, event.currentTarget);
              }}>
                <input name="orderCode" placeholder="Mã đơn, ví dụ BH123" required />
                <input name="note" placeholder="Ghi chú liên kết" required />
                <button className={styles.button} disabled={linkingId !== null}>
                  {linkingId === review.id ? "Đang liên kết..." : "Liên kết với đơn"}
                </button>
              </form>
            ) : (
              <div className={styles.permissionNote}>Bạn có quyền xem nhưng chưa được phép liên kết giao dịch với đơn hàng.</div>
            )}
          </article>
        ))}
      </div>
      {data.failedDeliveries.length > 0 && (
        <div className={styles.list}>
          <h2>Webhook chưa xử lý được</h2>
          {data.failedDeliveries.map((delivery) => (
            <article key={delivery.id} className={styles.card}>
              <div className={styles.reason}>Dữ liệu từ nhà cung cấp thanh toán chưa được xử lý</div>
              <div className={styles.details}>
                <div>Số lần thử: <strong>{delivery.attemptCount}</strong></div>
                <div>Nhận lúc: <strong>{new Date(delivery.receivedAt).toLocaleString("vi-VN")}</strong></div>
                <div style={{ gridColumn: "1 / -1" }}>Lỗi gần nhất: <strong>{delivery.lastError || "Không có thông tin"}</strong></div>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
