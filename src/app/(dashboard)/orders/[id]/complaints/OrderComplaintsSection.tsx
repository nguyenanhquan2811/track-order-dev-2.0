"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, Plus, Upload } from "lucide-react";
import type {
  OrderComplaintIssueType,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderComplaintVerdict,
  OrderStatus,
} from "@prisma/client";
import { createComplaint } from "@/modules/complaints/actions";
import { uploadComplaintPhotosDirect } from "@/modules/complaints/client/uploadComplaintPhotos";
import {
  COMPLAINT_STATUS_LABELS,
  summarizeComplaintDecision,
} from "@/modules/complaints/domain/labels";
import { STATUS_LABELS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { Modal } from "@/shared/components/Modal";
import styles from "./complaints.module.css";

export interface OrderComplaintListItem {
  id: number;
  code: string;
  sequence: number;
  status: OrderComplaintStatus;
  verdict: OrderComplaintVerdict | null;
  issueType: OrderComplaintIssueType | null;
  resolution: OrderComplaintResolution | null;
  note: string;
  cancellationReason: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  replacementOrder: {
    id: number;
    orderCode: string;
    orderStatus: OrderStatus;
  } | null;
  _count: { photos: number };
}

async function uploadSelectedPhotos(complaintId: number, files: File[]): Promise<string | null> {
  if (files.length === 0) return null;
  const finalized = await uploadComplaintPhotosDirect(complaintId, files);
  return finalized.success ? null : finalized.error.message;
}

export function OrderComplaintsSection({
  orderId,
  orderCode,
  complaints,
  canCreate,
}: {
  orderId: number;
  orderCode: string;
  complaints: OrderComplaintListItem[];
  canCreate: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await createComplaint({ orderId, note });
      if (!res.success) {
        setError(res.error.message);
        return;
      }
      let uploadErr: string | null = null;
      if (files.length > 0) {
        uploadErr = await uploadSelectedPhotos(res.data.complaintId, files);
      }
      // Luôn đóng modal và điều hướng sang phiếu vừa tạo để tránh bấm gửi lại gây tạo trùng KN.
      setOpen(false);
      setNote("");
      setFiles([]);
      const target = uploadErr
        ? `/orders/${orderId}/complaints/${res.data.complaintId}?uploadError=${encodeURIComponent(uploadErr)}`
        : `/orders/${orderId}/complaints/${res.data.complaintId}`;
      router.push(target);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className={styles.card} aria-labelledby="order-complaints-title" style={{ gridColumn: "1 / -1" }}>
      <div className={styles.cardHeader}>
        <h2 id="order-complaints-title">
          <AlertTriangle size={18} aria-hidden="true" />
          Khiếu nại ({complaints.length})
        </h2>
        {canCreate && (
          <button type="button" className={styles.btnPrimary} onClick={() => setOpen(true)}>
            <Plus size={16} aria-hidden="true" />
            Tạo khiếu nại
          </button>
        )}
      </div>
      <div className={styles.cardBody}>
        {complaints.length === 0 ? (
          <p className={styles.muted} style={{ margin: 0 }}>
            Chưa có phiếu khiếu nại nào cho đơn {orderCode}.
          </p>
        ) : (
          <div className={styles.stack} style={{ gap: 10 }}>
            {complaints.map((item) => {
              const summary = summarizeComplaintDecision(item);
              const statusTone = styles[`status_${item.status.toLowerCase()}` as keyof typeof styles] ?? "";
              return (
                <div key={item.id} className={styles.listCard}>
                  <div className={styles.listCardTop}>
                    <div className={styles.btnRow}>
                      <strong>{item.code}</strong>
                      <span className={`${styles.statusBadge} ${statusTone}`}>
                        {COMPLAINT_STATUS_LABELS[item.status]}
                      </span>
                      {summary && <span className={styles.knTag}>{summary}</span>}
                    </div>
                    <span className={styles.muted}>{formatDateTime(new Date(item.updatedAt))}</span>
                  </div>
                  <p style={{ margin: 0, fontSize: "0.88rem" }}>{item.note}</p>
                  {item.cancellationReason && (
                    <p style={{ margin: 0, fontSize: "0.84rem", color: "#b91c1c" }}>
                      Lý do huỷ: {item.cancellationReason}
                    </p>
                  )}
                  <div className={styles.btnRow}>
                    <Link
                      href={`/orders/${orderId}/complaints/${item.id}`}
                      className={styles.btnSecondary}
                      prefetch={false}
                    >
                      Mở phiếu {item.code}
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                    {item.replacementOrder && (
                      <Link
                        href={`/orders/${item.replacementOrder.id}`}
                        className={styles.btnSecondary}
                        prefetch={false}
                      >
                        Đơn {item.replacementOrder.orderCode} · {STATUS_LABELS[item.replacementOrder.orderStatus]}
                      </Link>
                    )}
                    <span className={styles.muted}>{item._count.photos} ảnh</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {open && (
        <Modal
          isOpen={open}
          onClose={() => { if (!submitting) setOpen(false); }}
          title={`Tạo phiếu khiếu nại · ${orderCode}`}
        >
          <form onSubmit={handleSubmit} className={styles.stack} style={{ gap: 12 }}>
            {error && <div className={`${styles.feedback} ${styles.feedbackError}`} role="alert">{error}</div>}
            <div className={styles.decisionGroup}>
              <label htmlFor="complaint-create-note" className={styles.decisionLabel}>
                Nội dung / ghi chú khiếu nại *
              </label>
              <textarea
                id="complaint-create-note"
                className={styles.textarea}
                rows={4}
                required
                minLength={3}
                maxLength={2000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Mô tả chi tiết tình trạng khách báo (thiếu số lượng, lỗi chất lượng, mã sản phẩm...)"
              />
            </div>
            <div className={styles.decisionGroup}>
              <label className={styles.decisionLabel}>Ảnh khiếu nại (không bắt buộc)</label>
              <label className={styles.uploadLabel}>
                <Upload size={15} aria-hidden="true" />
                Chọn ảnh ({files.length})
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic"
                  multiple
                  className={styles.fileInputHidden}
                  onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 10))}
                />
              </label>
              {files.length > 0 && (
                <small className={styles.muted}>{files.map((f) => f.name).join(", ")}</small>
              )}
            </div>
            <div className={styles.btnRow} style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={submitting}
                onClick={() => setOpen(false)}
              >
                Đóng
              </button>
              <button type="submit" className={styles.btnPrimary} disabled={submitting || note.trim().length < 3}>
                {submitting ? "Đang tạo..." : "Tạo phiếu khiếu nại"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
