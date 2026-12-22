"use client";

import { useEffect, useMemo, useState } from "react";
import {
  approvePaymentManuallyAction,
  reconcileBankTransactionAction,
  rejectPaymentReviewAction,
  retryPaymentProviderRequestAction,
} from "@/modules/payments/actions";
import { ViewImageMulti, type OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";
import { useLoadingScope } from "@/shared/context/LoadingContext";
import { useOrderActionPanel } from "./OrderActionPanelContext";
import styles from "./PaymentOperations.module.css";

interface PaymentOperationsData {
  order: {
    id: number;
    orderCode: string;
    orderStatus: string;
    paymentStatus: string;
    totalAmount: string | null;
    version: number;
  };
  intent: null | {
    id: number;
    publicId: string;
    status: string;
    expectedAmount: string;
    currency: string;
    paymentCode: string;
    bankName: string;
    accountNumber: string;
    accountName: string;
    createdAt: string;
    paidAt: string | null;
    providerRequest: null | {
      status: string;
      providerPaymentId: string | null;
      providerOrderCode: string | null;
      providerStatus: string | null;
      readyAt: string | null;
      lastError: string | null;
    };
    transactions: Array<{
      id: string;
      direction: string;
      amount: string;
      occurredAt: string;
      content: string | null;
      bankReference: string | null;
      providerPaymentId: string | null;
      providerOrderCode: string | null;
      paymentCode: string | null;
      destinationAccount: string;
      status: string;
      reconciliationStatus: string;
      allocated: boolean;
    }>;
    reviews: Array<{ id: string; transactionId: string; reason: string; createdAt: string }>;
    evidence: Array<{
      id: string;
      note: string | null;
      createdAt: string;
      files: Array<{ id: string; mimeType: string; sizeBytes: number; url: string | null }>;
    }>;
  };
  permissions: {
    canApprove: boolean;
    canReconcile: boolean;
    canViewRaw: boolean;
    canRetryProviderRequest: boolean;
  };
}

const REVIEW_LABELS: Record<string, string> = {
  AMOUNT_UNDERPAID: "Số tiền nhận được thấp hơn số tiền cần thanh toán",
  AMOUNT_OVERPAID: "Số tiền nhận được cao hơn số tiền cần thanh toán",
  MULTIPLE_TRANSFERS_NOT_SUPPORTED: "Có nhiều giao dịch cần kiểm tra thủ công",
  PAYMENT_CODE_MISSING: "Giao dịch thiếu mã thanh toán",
  PAYMENT_CODE_UNKNOWN: "Không tìm thấy đơn hàng phù hợp với mã thanh toán",
  AMBIGUOUS_PAYMENT_CODE: "Mã thanh toán khớp với nhiều yêu cầu",
  DESTINATION_ACCOUNT_MISMATCH: "Tài khoản nhận tiền không khớp",
  INTENT_CANCELLED: "Yêu cầu thanh toán đã đóng",
  SUPERSEDED_INTENT: "Khách đã dùng mã thanh toán cũ",
  ORDER_CANCELLED: "Đơn hàng đã hủy",
  ORDER_ALREADY_PAID: "Đơn hàng đã được xác nhận thanh toán",
  AUTO_APPROVAL_LIMIT_EXCEEDED: "Giao dịch vượt ngưỡng tự động xác nhận",
  TRANSACTION_ALREADY_ALLOCATED: "Giao dịch đã được dùng cho thanh toán khác",
  PRIOR_TRANSACTION_FOR_INTENT: "Yêu cầu thanh toán đã có giao dịch trước đó",
  UNVERIFIED_PROVIDER_EVENT: "Sự kiện từ nhà cung cấp chưa được xác minh",
  AMBIGUOUS_PROVIDER_CORRELATION: "Không thể xác định duy nhất giao dịch từ nhà cung cấp",
  PROCESSING_FAILED: "Xử lý giao dịch gặp lỗi",
  AUTO_APPROVAL_DISABLED: "Tự động xác nhận đang tắt",
  SHADOW_MODE: "Giao dịch đang được theo dõi thử nghiệm",
  OUTBOUND_TRANSACTION: "Đây là giao dịch tiền ra",
  PROVIDER_REQUEST_NOT_FOUND: "Không tìm thấy yêu cầu payOS tương ứng",
  PROVIDER_REQUEST_MISMATCH: "Khóa đối chiếu payOS không khớp yêu cầu thanh toán",
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  NOT_CONFIRMED: "Chưa xác nhận",
  PAY_LATER: "Thanh toán sau",
  DEBT: "Công nợ",
  AWAIT_APPROVAL: "Chờ kế toán kiểm tra",
  PAID: "Đã thanh toán",
  CASH: "Tiền mặt",
};

const RECONCILIATION_LABELS: Record<string, string> = {
  UNRECONCILED: "Chưa đối soát",
  RECONCILED: "Đã đối soát",
  NOT_APPLICABLE: "Không cần đối soát",
  DISPUTED: "Có tranh chấp",
};

const PROVIDER_REQUEST_STATUS_LABELS: Record<string, string> = {
  PENDING: "Chờ cấp phát",
  PROVISIONING: "Đang cấp phát",
  READY: "Đã tạo QR",
  COMPLETED: "Hoàn thành",
  RETRY: "Chờ thử lại",
  FAILED: "Lỗi cấp phát",
  CANCEL_PENDING: "Chờ hủy",
  CANCELLED: "Đã hủy",
};

const PROVIDER_STATUS_LABELS: Record<string, string> = {
  PENDING: "Đang chờ thanh toán",
  PROCESSING: "Đang xử lý",
  COMPLETED: "Hoàn thành",
  CANCELED: "Đã hủy",
  CANCELLED: "Đã hủy",
  FAILED: "Thất bại",
  PAID: "Đã thanh toán",
  EXPIRED: "Đã hết hạn",
  NOT_FOUND: "Không tìm thấy",
};

function money(value: string): string {
  return `${new Intl.NumberFormat("vi-VN").format(Number(value))} ₫`;
}

export function PaymentOperations({
  data,
  legacyPaymentPhotos = [],
  onDirtyChange,
  onCompleted,
}: {
  data: PaymentOperationsData;
  legacyPaymentPhotos?: OrderPhotoView[];
  onDirtyChange?: (dirty: boolean) => void;
  onCompleted?: (message: string) => void;
}) {
  const { version, acceptVersion, refresh } = useOrderActionPanel();
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  useLoadingScope(isSubmitting, "Đang xử lý thanh toán…");
  const { feedback, setFeedback, clearFeedback } = useFeedback();
  const intent = data.intent;
  const selectedTotal = useMemo(() => intent?.transactions
    .filter((transaction) => selected.includes(transaction.id))
    .reduce((sum, transaction) => sum + BigInt(transaction.amount), BigInt(0)) ?? BigInt(0), [intent, selected]);

  const isDirty = selected.length > 0 || note.trim().length > 0;
  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  if (!intent) {
    return <div className={styles.empty}>Chưa có yêu cầu thanh toán chuyển khoản. Có thể bổ sung số tiền sau để tạo yêu cầu.</div>;
  }
  const intentId = intent.id;

  //
  function toggleTransaction(transactionId: string) {
    setSelected((current) => current.includes(transactionId)
      ? current.filter((id) => id !== transactionId)
      : [...current, transactionId]);
  }

  // 
  async function approve() {
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const result = await approvePaymentManuallyAction({
        orderId: data.order.id,
        paymentIntentId: intentId,
        transactionIds: selected,
        note: note.trim() || null,
        version,
      });
      if (!result.success) {
        setFeedback({ type: "error", text: result.error });
        return;
      }
      acceptVersion(result.version);
      const successText = result.unchanged
        ? "Thanh toán đã được xác nhận trước đó. Dữ liệu mới nhất đang được tải lại."
        : "Đã xác nhận thanh toán thành công.";
      setFeedback({ type: "success", text: successText });
      setSelected([]);
      setNote("");
      onCompleted?.(successText);
      refresh();
    } catch {
      setFeedback({ type: "error", text: "Mất kết nối khi xác nhận thanh toán. Vui lòng kiểm tra mạng và thử lại." });
    } finally {
      setIsSubmitting(false);
    }
  }

  // hiển thị lỗi thiếu note khi từ chối thanh toán
  async function reject() {
    if (!note.trim()) {
      setFeedback({ type: "error", text: "Vui lòng nhập lý do từ chối thanh toán." });
      return;
    }
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const result = await rejectPaymentReviewAction({
        orderId: data.order.id,
        paymentIntentId: intentId,
        note,
        version,
      });
      if (!result.success) {
        setFeedback({ type: "error", text: result.error });
        return;
      }
      acceptVersion(result.version);
      const successText = result.unchanged
        ? "Thanh toán đã được từ chối trước đó. Dữ liệu mới nhất đang được tải lại."
        : "Đã từ chối và đưa thanh toán về trạng thái chưa xác nhận.";
      setFeedback({ type: "success", text: successText });
      setSelected([]);
      setNote("");
      onCompleted?.(successText);
      refresh();
    } catch {
      setFeedback({ type: "error", text: "Mất kết nối khi từ chối thanh toán. Vui lòng kiểm tra mạng và thử lại." });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function reconcile(transactionId: string, status: "RECONCILED" | "DISPUTED") {
    if (status === "DISPUTED" && !note.trim()) {
      setFeedback({ type: "error", text: "Vui lòng nhập lý do trước khi đánh dấu giao dịch có tranh chấp." });
      return;
    }
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const result = await reconcileBankTransactionAction({ transactionId, status, note: note.trim() || null });
      if (!result.success) {
        setFeedback({ type: "error", text: result.error });
        return;
      }
      setFeedback({
        type: "success",
        text: status === "RECONCILED" ? "Đã đánh dấu giao dịch đã đối soát." : "Đã ghi nhận giao dịch có tranh chấp.",
      });
      refresh();
    } catch {
      setFeedback({ type: "error", text: "Mất kết nối khi cập nhật đối soát. Vui lòng kiểm tra mạng và thử lại." });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function retryQr() {
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const result = await retryPaymentProviderRequestAction(intentId);
      setFeedback(result.success
        ? { type: "success", text: "Đã đưa yêu cầu tạo QR vào hàng đợi xử lý lại." }
        : { type: "error", text: result.error });
      if (result.success) refresh();
    } catch {
      setFeedback({ type: "error", text: "Mất kết nối khi thử tạo lại QR." });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className={styles.section}>
      {/* hiển thị lỗi hoặc thành công từ server action */}
      <ActionFeedback value={feedback} onDismiss={clearFeedback} />

      {/* thông tin tóm tắt thanh toán chuyển khoản */}
      <div className={styles.summary}>
        <strong>Thanh toán chuyển khoản</strong>
        <div className={styles.summaryGrid}>
          <Summary label="Số tiền cần thanh toán" value={money(intent.expectedAmount)} />
          <Summary label="Trạng thái" value={PAYMENT_STATUS_LABELS[data.order.paymentStatus] ?? "Chưa xác định"} />
          <Summary label="Mã thanh toán" value={intent.paymentCode} />
          <Summary label="Tài khoản nhận" value={`${intent.accountNumber} — ${intent.accountName}`} />

          {/* hiển thị yêu cầu payOS */}
          {intent.providerRequest && (
            <Summary
              label="Yêu cầu QR"
              value={`${PROVIDER_REQUEST_STATUS_LABELS[intent.providerRequest.status] ?? intent.providerRequest.status}${intent.providerRequest.providerStatus
                ? ` · ${PROVIDER_STATUS_LABELS[intent.providerRequest.providerStatus] ?? intent.providerRequest.providerStatus}`
                : ""
                }`}
            />
          )}
        </div>

        {/* hiển thị lỗi yêu cầu payOS */}
        {intent.providerRequest?.lastError && (
          <div className={styles.feedbackError} role="alert">
            {intent.providerRequest.lastError}
            {data.permissions.canRetryProviderRequest &&
              intent.status === "ACTIVE" &&
              intent.providerRequest.status === "FAILED" &&
              !intent.providerRequest.providerPaymentId && (
                <button type="button" className={styles.secondaryButton} disabled={isSubmitting} onClick={() => void retryQr()}>
                  Thử tạo lại QR
                </button>
              )}
          </div>
        )}
      </div>

      {/* hiển thị lý do cần kiểm tra trước khi duyệt thanh toán */}
      {intent.reviews.length > 0 && (
        <div className={styles.decision}>
          <h4 className={styles.heading}>Lý do cần kiểm tra</h4>
          {intent.reviews.map((review) => (
            <div key={review.id} className={styles.transactionMeta}>
              • {REVIEW_LABELS[review.reason] ?? "Giao dịch cần được kế toán kiểm tra"}
            </div>
          ))}
        </div>
      )}

      {/* hiển thị danh sách giao dịch ngân hàng được liên kết */}
      <div>
        <h4 className={styles.heading}>Giao dịch liên quan</h4>
        {intent.transactions.length === 0 ? (
          <div className={styles.empty}>Chưa có giao dịch ngân hàng được liên kết.</div>
        ) : intent.transactions.map((transaction) => (
          <label key={transaction.id} className={styles.transaction}>
            {data.permissions.canApprove &&
              data.order.paymentStatus === "AWAIT_APPROVAL" &&
              intent.status === "ACTIVE" &&
              !transaction.allocated && (
                <input
                  type="checkbox"
                  checked={selected.includes(transaction.id)}
                  disabled={isSubmitting}
                  onChange={() => toggleTransaction(transaction.id)}
                />
              )}

            {/* thông tin chi tiết giao dịch ngân hàng */}
            <div className={styles.transactionBody}>
              <div className={styles.value}>{money(transaction.amount)}</div>
              <div className={styles.transactionMeta}>
                {new Date(transaction.occurredAt).toLocaleString("vi-VN")}<br />
                Nội dung: {transaction.content || "Không có"}<br />
                Mã tham chiếu: {transaction.bankReference || "Không có"}
              </div>
              <span className={styles.badge}>
                {transaction.allocated ? "Đã phân bổ" : "Chưa phân bổ"} · {RECONCILIATION_LABELS[transaction.reconciliationStatus] ?? "Chưa xác định"}
              </span>

              {/* hiển thị nút đối soát và tranh chấp */}
              {data.permissions.canReconcile && transaction.allocated && (
                <div className={styles.actions} style={{ marginTop: "0.55rem" }}>
                  <button type="button" className={styles.secondaryButton} disabled={isSubmitting} onClick={() => void reconcile(transaction.id, "RECONCILED")}>
                    Đã đối soát
                  </button>
                  <button type="button" className={styles.dangerButton} disabled={isSubmitting} onClick={() => void reconcile(transaction.id, "DISPUTED")}>
                    Có tranh chấp
                  </button>
                </div>
              )}
            </div>
          </label>
        ))}
      </div>

      {/* hiển thị ảnh khách hàng gửi */}
      {intent.evidence.map((evidence) => (
        <div key={evidence.id} className={styles.evidence}>
          <h4 className={styles.heading}>Ảnh khách hàng gửi</h4>
          {evidence.note && <div className={styles.transactionMeta}>Ghi chú: {evidence.note}</div>}
          <div className={styles.evidenceLinks}>
            {evidence.files.map((file, index) => file.url
              ? <a key={file.id} href={file.url} target="_blank" rel="noreferrer">Xem ảnh {index + 1}</a>
              : <span key={file.id} className={styles.transactionMeta}>Ảnh {index + 1} không còn khả dụng</span>)}
          </div>
        </div>
      ))}

      {/* hiển thị ảnh thanh toán do nhân viên tải lên */}
      {legacyPaymentPhotos.length > 0 && (
        <div className={styles.evidence}>
          <h4 className={styles.heading}>Ảnh thanh toán do nhân viên tải lên</h4>
          <ViewImageMulti
            filePaths={legacyPaymentPhotos.map((photo) => photo.filePath)}
            thumbnailPaths={legacyPaymentPhotos.map((photo) => photo.thumbnailPath)}
            photoIds={legacyPaymentPhotos.map((photo) => photo.id)}
            deletePermission={false}
          />
        </div>
      )}

      {/* hiển thị nút duyệt thanh toán */}
      {data.permissions.canApprove && data.order.paymentStatus === "AWAIT_APPROVAL" && intent.status === "ACTIVE" && (
        <div className={styles.decision}>
          <h4 className={styles.heading}>Quyết định kế toán</h4>
          <textarea
            className={styles.note}
            value={note}
            maxLength={1000}
            disabled={isSubmitting}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Nhập ghi chú; bắt buộc khi tổng tiền không khớp, khi không chọn giao dịch hoặc khi từ chối"
          />
          <div className={styles.transactionMeta}>
            Tổng giao dịch đã chọn: {money(selectedTotal.toString())}
            {selected.length > 0 && (() => {
              const expected = BigInt(intent.expectedAmount);
              const diff = selectedTotal - expected;
              if (diff === BigInt(0)) return " · Khớp số tiền cần thanh toán";
              return diff < BigInt(0)
                ? ` · Thiếu ${money((-diff).toString())} (cần ghi chú nếu vẫn duyệt)`
                : ` · Thừa ${money(diff.toString())} (cần ghi chú nếu vẫn duyệt)`;
            })()}
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.button} disabled={isSubmitting} onClick={() => void approve()}>
              {isSubmitting ? "Đang xử lý..." : "Xác nhận đã thanh toán"}
            </button>
            <button type="button" className={styles.dangerButton} disabled={isSubmitting} onClick={() => void reject()}>
              Từ chối thanh toán
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return <div><span className={styles.label}>{label}</span><span className={styles.value}>{value}</span></div>;
}
