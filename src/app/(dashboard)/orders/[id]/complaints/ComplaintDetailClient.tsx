"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  CheckCircle2,
  ClipboardCheck,
  History,
  Image as ImageIcon,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import {
  OrderComplaintIssueType,
  OrderComplaintLogAction,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderComplaintVerdict,
  OrderDelivery,
  OrderStatus,
  OrderType,
  PhotoType,
} from "@prisma/client";
import {
  acceptComplaint,
  cancelComplaint,
  decideComplaint,
  deleteComplaintPhoto,
  resolveComplaint,
  returnComplaintToReview,
  updateComplaint,
} from "@/modules/complaints/actions";
import { uploadComplaintPhotosDirect } from "@/modules/complaints/client/uploadComplaintPhotos";
import {
  COMPLAINT_LOG_ACTION_LABELS,
  COMPLAINT_RESOLUTION_LABELS,
  COMPLAINT_STATUS_LABELS,
  COMPLAINT_STEPPER_ORDER,
  summarizeComplaintDecision,
} from "@/modules/complaints/domain/labels";
import { ORDER_DELIVERY_LABELS, ORDER_TYPE_DETAIL_LABELS, STATUS_LABELS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { Modal } from "@/shared/components/Modal";
import { useRealtimeRefresh } from "@/shared/hooks/useRealtimeRefresh";
import styles from "./complaints.module.css";

interface ComplaintDetailData {
  id: number;
  orderId: number;
  sequence: number;
  code: string;
  status: OrderComplaintStatus;
  verdict: OrderComplaintVerdict | null;
  issueType: OrderComplaintIssueType | null;
  resolution: OrderComplaintResolution | null;
  note: string;
  resolutionNote: string | null;
  cancellationReason: string | null;
  cancelledAt: Date | string | null;
  resolvedAt: Date | string | null;
  closedAt: Date | string | null;
  version: number;
  createdAt: Date | string;
  updatedAt: Date | string;
  createdBy: { id: number; name: string };
  cancelledBy: { id: number; name: string } | null;
  rootOrder: {
    id: number;
    orderCode: string;
    customerName: string;
    orderType: OrderType;
    orderDelivery: OrderDelivery;
    orderStatus: OrderStatus;
    deliveryAddress: string | null;
    deliveredAt: Date | string | null;
    createdById: number;
    createdByName: string;
    deliveryPersonName: string | null;
    epod: { recipientName: string; recipientType: string; capturedAt: Date | string } | null;
  };
  replacementOrder: {
    id: number;
    orderCode: string;
    orderStatus: OrderStatus;
    deliveryPersonName: string | null;
    slaDeadline: Date | string;
  } | null;
  photos: Array<{
    id: number;
    filePath: string;
    thumbnailPath: string | null;
    createdAt: Date | string;
    uploadedByName: string | null;
  }>;
  rootDeliveryPhotos: Array<{
    id: number;
    photoType: PhotoType;
    filePath: string;
    thumbnailPath: string | null;
  }>;
  logs: Array<{
    id: number;
    action: OrderComplaintLogAction;
    fromStatus: OrderComplaintStatus | null;
    toStatus: OrderComplaintStatus | null;
    fromResolution: OrderComplaintResolution | null;
    toResolution: OrderComplaintResolution | null;
    note: string | null;
    createdAt: Date | string;
    actorName: string;
  }>;
}

interface ComplaintCapabilities {
  canUpdateContent: boolean;
  canReview: boolean;
  canClose: boolean;
  canCancel: boolean;
  cancelBlockedReason: string | null;
}

const DELIVERY_PHOTO_LABELS: Record<PhotoType, string> = {
  BEFORE_DELIVERY: "Trước giao",
  AFTER_DELIVERY: "Sau giao",
  RECEIPT: "Phiếu ký",
  CONFIRM_RECEIPT_PAYMENT: "Thanh toán",
  WAREHOUSE_RECEIPT: "Nhập kho",
};

function stepIndex(status: OrderComplaintStatus): number {
  return COMPLAINT_STEPPER_ORDER.indexOf(status);
}

export function ComplaintDetailClient({
  complaint,
  capabilities,
  initialUploadError,
}: {
  complaint: ComplaintDetailData;
  capabilities: ComplaintCapabilities;
  initialUploadError?: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; text: string } | null>(
    initialUploadError
      ? { kind: "error", text: `Đã tạo phiếu ${complaint.code}, nhưng tải ảnh lỗi: ${initialUploadError}. Bạn có thể bấm "Thêm ảnh" bên dưới để tải lại.` }
      : null,
  );

  // Content edit state (Sales)
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(complaint.note);

  // Review decision tree state (Warehouse)
  const [verdict, setVerdict] = useState<OrderComplaintVerdict | null>(complaint.verdict);
  const [issueType, setIssueType] = useState<OrderComplaintIssueType | null>(complaint.issueType);
  const [resolution, setResolution] = useState<OrderComplaintResolution | null>(complaint.resolution);
  const [resolutionNote, setResolutionNote] = useState(complaint.resolutionNote ?? "");
  const [replacementOrderType, setReplacementOrderType] = useState<OrderType>(complaint.rootOrder.orderType);

  // Sales actions at INFORMED
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnNote, setReturnNote] = useState("");
  const [resolveNote, setResolveNote] = useState("");

  // Cancel modal
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  useEffect(() => {
    setNoteDraft(complaint.note);
    setVerdict(complaint.verdict);
    setIssueType(complaint.issueType);
    setResolution(complaint.resolution);
    setResolutionNote(complaint.resolutionNote ?? "");
    setReplacementOrderType(complaint.rootOrder.orderType);
  }, [
    complaint.version,
    complaint.note,
    complaint.verdict,
    complaint.issueType,
    complaint.resolution,
    complaint.resolutionNote,
    complaint.rootOrder.orderType,
  ]);

  const isResolutionDraftDirty =
    complaint.status === OrderComplaintStatus.INVESTIGATING
    && capabilities.canReview
    && (
      verdict !== complaint.verdict
      || issueType !== complaint.issueType
      || resolution !== complaint.resolution
      || resolutionNote !== (complaint.resolutionNote ?? "")
    );
  const isResolveNoteDirty =
    complaint.status === OrderComplaintStatus.INFORMED
    && capabilities.canClose
    && resolveNote.trim().length > 0;

  useRealtimeRefresh({
    isDirty: editingNote || cancelOpen || returnOpen || isResolutionDraftDirty || isResolveNoteDirty,
  });

  const activeStep = stepIndex(complaint.status);
  const decisionSummary = summarizeComplaintDecision(complaint);
  const statusTone = styles[`status_${complaint.status.toLowerCase()}` as keyof typeof styles] ?? "";

  const isSpawningResolution =
    resolution === OrderComplaintResolution.COMPENSATE ||
    resolution === OrderComplaintResolution.EXCHANGE;

  const canSubmitDecision = Boolean(
    verdict &&
    resolution &&
    (verdict === OrderComplaintVerdict.INVALID || issueType) &&
    resolutionNote.trim().length >= 3,
  );

  const runAction = async (fn: () => Promise<{ success: boolean; message?: string; error?: { message: string } }>) => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fn();
      if (!res.success) {
        setFeedback({ kind: "error", text: res.error?.message ?? "Thao tác thất bại." });
        return false;
      }
      if (res.message) setFeedback({ kind: "success", text: res.message });
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  };

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setFeedback(null);
    setBusy(true);
    try {
      const fin = await uploadComplaintPhotosDirect(complaint.id, Array.from(files).slice(0, 10));
      if (!fin.success) {
        setFeedback({ kind: "error", text: fin.error.message });
        return;
      }
      setFeedback({ kind: "success", text: fin.message ?? "Đã tải ảnh khiếu nại." });
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.wrapper}>
      {/* Header */}
      <div className={styles.header}>
        <div>
          <nav className={styles.breadcrumb} aria-label="Đường dẫn khiếu nại">
            <Link href="/complaints" prefetch={false}>Khiếu nại</Link>
            <span>/</span>
            <Link href={`/orders/${complaint.rootOrder.id}`} prefetch={false}>
              <ArrowLeft size={13} style={{ verticalAlign: "middle", marginRight: 3 }} />
              Đơn gốc {complaint.rootOrder.orderCode}
            </Link>
            <span>/</span>
            <span>{complaint.code}</span>
          </nav>
          <div className={styles.titleRow} style={{ marginTop: 6 }}>
            <h1 className={styles.title}>
              Khiếu nại {complaint.code} · {complaint.rootOrder.orderCode}
            </h1>
            <span className={`${styles.statusBadge} ${statusTone}`}>
              {COMPLAINT_STATUS_LABELS[complaint.status]}
            </span>
            {decisionSummary && <span className={styles.knTag}>{decisionSummary}</span>}
          </div>
        </div>
        {capabilities.canCancel && (
          <button
            type="button"
            className={styles.btnDanger}
            disabled={busy}
            onClick={() => setCancelOpen(true)}
          >
            <Ban size={15} aria-hidden="true" />
            Huỷ khiếu nại
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`${styles.feedback} ${feedback.kind === "error" ? styles.feedbackError : styles.feedbackSuccess}`}
          role="alert"
        >
          {feedback.text}
        </div>
      )}

      {/* Cancel Banner */}
      {complaint.status === OrderComplaintStatus.CANCELLED && (
        <div className={styles.cancelBanner} role="status">
          <strong>Phiếu khiếu nại {complaint.code} đã bị huỷ</strong>
          <p>Lý do: {complaint.cancellationReason || "Không có ghi chú lý do."}</p>
          <small>
            {complaint.cancelledBy ? `Thực hiện bởi ${complaint.cancelledBy.name}` : "Đã huỷ"}
            {complaint.cancelledAt ? ` · ${formatDateTime(new Date(complaint.cancelledAt))}` : ""}
          </small>
        </div>
      )}

      {/* Blue Status Stepper */}
      {complaint.status !== OrderComplaintStatus.CANCELLED && (
        <ol className={styles.stepper} aria-label="Tiến trình khiếu nại" style={{ listStyle: "none", margin: 0 }}>
          {COMPLAINT_STEPPER_ORDER.map((step, idx) => {
            const isActive = step === complaint.status;
            const isDone = activeStep > idx || complaint.status === OrderComplaintStatus.RESOLVED;
            return (
              <li
                key={step}
                className={`${styles.stepItem} ${isActive ? styles.stepActive : isDone ? styles.stepDone : ""}`}
                aria-current={isActive ? "step" : undefined}
              >
                <span className={styles.stepDot}>{idx + 1}</span>
                <span>{COMPLAINT_STATUS_LABELS[step]}</span>
              </li>
            );
          })}
        </ol>
      )}

      <div className={styles.grid}>
        {/* Left column: Complaint info, Evidence, Root order reference */}
        <div className={styles.stack}>
          {/* Complaint Info */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2>
                <AlertTriangle size={17} aria-hidden="true" />
                Thông tin phiếu {complaint.code}
              </h2>
              {capabilities.canUpdateContent && !editingNote && (
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => {
                    setNoteDraft(complaint.note);
                    setEditingNote(true);
                  }}
                >
                  Sửa nội dung
                </button>
              )}
            </div>
            <div className={styles.cardBody}>
              <div className={styles.metaGrid}>
                <div className={styles.metaField}>
                  <small>Khách hàng</small>
                  <strong>{complaint.rootOrder.customerName}</strong>
                </div>
                <div className={styles.metaField}>
                  <small>Sales tạo phiếu</small>
                  <strong>{complaint.createdBy.name}</strong>
                </div>
                <div className={styles.metaField}>
                  <small>Ngày tạo</small>
                  <strong>{formatDateTime(new Date(complaint.createdAt))}</strong>
                </div>
                <div className={styles.metaField}>
                  <small>Cập nhật gần nhất</small>
                  <strong>{formatDateTime(new Date(complaint.updatedAt))}</strong>
                </div>
              </div>

              <div className={styles.decisionGroup}>
                <span className={styles.decisionLabel}>Ghi chú khiếu nại</span>
                {editingNote ? (
                  <div className={styles.stack} style={{ gap: 8 }}>
                    <textarea
                      className={styles.textarea}
                      rows={4}
                      maxLength={2000}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                    />
                    <div className={styles.btnRow}>
                      <button
                        type="button"
                        className={styles.btnPrimary}
                        disabled={busy || noteDraft.trim().length < 3}
                        onClick={async () => {
                          const ok = await runAction(() => updateComplaint({
                            complaintId: complaint.id,
                            version: complaint.version,
                            note: noteDraft,
                          }));
                          if (ok) setEditingNote(false);
                        }}
                      >
                        <Save size={15} aria-hidden="true" />
                        Lưu & báo Kho
                      </button>
                      <button
                        type="button"
                        className={styles.btnSecondary}
                        disabled={busy}
                        onClick={() => setEditingNote(false)}
                      >
                        Huỷ
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={styles.noteBox}>{complaint.note}</div>
                )}
              </div>

              {complaint.resolutionNote && (
                <div className={styles.decisionGroup}>
                  <span className={styles.decisionLabel}>Kết luận / phản hồi của Kho</span>
                  <div className={styles.noteBox}>{complaint.resolutionNote}</div>
                </div>
              )}

              {complaint.replacementOrder && (
                <div className={styles.childOrderBox}>
                  <strong>Đơn giao bù/đổi liên kết: {complaint.replacementOrder.orderCode}</strong>
                  <span className={styles.muted}>
                    Trạng thái: {STATUS_LABELS[complaint.replacementOrder.orderStatus]}
                    {complaint.replacementOrder.deliveryPersonName
                      ? ` · Tài xế: ${complaint.replacementOrder.deliveryPersonName}`
                      : " · Chưa phân công tài xế"}
                  </span>
                  {complaint.status === OrderComplaintStatus.PROCESSING && (
                    <small style={{ color: "#0e7490" }}>
                      Phiếu sẽ tự động chuyển Đã xử lý ngay khi đơn {complaint.replacementOrder.orderCode} giao thành công.
                    </small>
                  )}
                  <div className={styles.btnRow} style={{ marginTop: 4 }}>
                    <Link
                      href={`/orders/${complaint.replacementOrder.id}`}
                      className={styles.btnPrimary}
                      prefetch={false}
                    >
                      Mở đơn {complaint.replacementOrder.orderCode}
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Evidence Comparison */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2>
                <ImageIcon size={17} aria-hidden="true" />
                Ảnh khiếu nại ({complaint.photos.length})
              </h2>
              {capabilities.canUpdateContent && (
                <label className={styles.uploadLabel}>
                  <Upload size={14} aria-hidden="true" />
                  Thêm ảnh
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic"
                    multiple
                    disabled={busy}
                    className={styles.fileInputHidden}
                    onChange={(e) => {
                      void handlePhotoUpload(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
            </div>
            <div className={styles.cardBody}>
              {complaint.photos.length === 0 ? (
                <p className={styles.muted} style={{ margin: 0 }}>Chưa có ảnh khiếu nại.</p>
              ) : (
                <div className={styles.photoGrid}>
                  {complaint.photos.map((photo) => (
                    <div key={photo.id} className={styles.photoCard}>
                      <a href={photo.filePath} target="_blank" rel="noreferrer">
                        <img src={photo.thumbnailPath ?? photo.filePath} alt="Ảnh khiếu nại" />
                      </a>
                      {capabilities.canUpdateContent && (
                        <button
                          type="button"
                          className={styles.photoDeleteBtn}
                          aria-label="Xoá ảnh khiếu nại"
                          disabled={busy}
                          onClick={() => void runAction(() => deleteComplaintPhoto({
                            complaintId: complaint.id,
                            photoId: photo.id,
                          }))}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className={styles.decisionGroup} style={{ marginTop: 8, paddingTop: 12, borderTop: "1px solid #f1f5f9" }}>
                <span className={styles.decisionLabel}>
                  Đối chiếu ảnh giao hàng đơn gốc ({complaint.rootOrder.orderCode})
                </span>
                {complaint.rootOrder.epod && (
                  <small className={styles.muted}>
                    Người ký nhận: {complaint.rootOrder.epod.recipientName} · {formatDateTime(new Date(complaint.rootOrder.epod.capturedAt))}
                  </small>
                )}
                {complaint.rootDeliveryPhotos.length === 0 ? (
                  <small className={styles.muted}>Đơn gốc chưa có ảnh giao hàng.</small>
                ) : (
                  <div className={styles.photoGrid}>
                    {complaint.rootDeliveryPhotos.map((photo) => (
                      <div key={photo.id} className={styles.photoCard} title={DELIVERY_PHOTO_LABELS[photo.photoType]}>
                        <a href={photo.filePath} target="_blank" rel="noreferrer">
                          <img src={photo.thumbnailPath ?? photo.filePath} alt={DELIVERY_PHOTO_LABELS[photo.photoType]} />
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Right column: Actions + Unified Log */}
        <div className={styles.stack}>
          {/* Warehouse: Accept Review */}
          {complaint.status === OrderComplaintStatus.CREATED && capabilities.canReview && (
            <section className={styles.card}>
              <div className={styles.cardHeader}>
                <h2><ClipboardCheck size={17} aria-hidden="true" />Tiếp nhận kiểm tra (Kho)</h2>
              </div>
              <div className={styles.cardBody}>
                <p className={styles.muted} style={{ margin: 0 }}>
                  Xác nhận Kho đã nhận phiếu khiếu nại {complaint.code} để bắt đầu kiểm tra và thông báo cho Sales.
                </p>
                <button
                  type="button"
                  className={styles.btnPrimary}
                  disabled={busy}
                  onClick={() => void runAction(() => acceptComplaint({
                    complaintId: complaint.id,
                    version: complaint.version,
                  }))}
                >
                  Tiếp nhận kiểm tra
                </button>
              </div>
            </section>
          )}

          {/* Warehouse: Green Decision Tree */}
          {complaint.status === OrderComplaintStatus.INVESTIGATING && capabilities.canReview && (
            <section className={styles.card}>
              <div className={styles.cardHeader}>
                <h2><ClipboardCheck size={17} aria-hidden="true" />Chốt hướng xử lý (Kho)</h2>
              </div>
              <div className={styles.cardBody}>
                <div className={styles.decisionTree}>
                  <div className={styles.decisionGroup}>
                    <span className={styles.decisionLabel}>1. Kết luận kiểm tra</span>
                    <div className={styles.optionRow}>
                      <button
                        type="button"
                        className={`${styles.optionBtn} ${verdict === OrderComplaintVerdict.INVALID ? styles.optionBtnActive : ""}`}
                        onClick={() => {
                          setVerdict(OrderComplaintVerdict.INVALID);
                          setIssueType(null);
                          setResolution(OrderComplaintResolution.INVALID_NO_ACTION);
                        }}
                      >
                        Khiếu nại sai
                      </button>
                      <button
                        type="button"
                        className={`${styles.optionBtn} ${verdict === OrderComplaintVerdict.VALID ? styles.optionBtnActive : ""}`}
                        onClick={() => {
                          setVerdict(OrderComplaintVerdict.VALID);
                          setIssueType(null);
                          setResolution(null);
                        }}
                      >
                        Khiếu nại đúng
                      </button>
                    </div>
                  </div>

                  {verdict === OrderComplaintVerdict.VALID && (
                    <div className={styles.decisionGroup}>
                      <span className={styles.decisionLabel}>2. Phân loại vấn đề</span>
                      <div className={styles.optionRow}>
                        <button
                          type="button"
                          className={`${styles.optionBtn} ${issueType === OrderComplaintIssueType.QUANTITY ? styles.optionBtnAmberActive : ""}`}
                          onClick={() => {
                            setIssueType(OrderComplaintIssueType.QUANTITY);
                            setResolution(null);
                          }}
                        >
                          Số lượng
                        </button>
                        <button
                          type="button"
                          className={`${styles.optionBtn} ${issueType === OrderComplaintIssueType.QUALITY ? styles.optionBtnAmberActive : ""}`}
                          onClick={() => {
                            setIssueType(OrderComplaintIssueType.QUALITY);
                            setResolution(null);
                          }}
                        >
                          Chất lượng
                        </button>
                      </div>
                    </div>
                  )}

                  {verdict === OrderComplaintVerdict.VALID && issueType === OrderComplaintIssueType.QUANTITY && (
                    <div className={styles.decisionGroup}>
                      <span className={styles.decisionLabel}>3. Hướng xử lý số lượng</span>
                      <div className={styles.optionRow}>
                        <button
                          type="button"
                          className={`${styles.optionBtn} ${resolution === OrderComplaintResolution.NO_COMPENSATION ? styles.optionBtnActive : ""}`}
                          onClick={() => setResolution(OrderComplaintResolution.NO_COMPENSATION)}
                        >
                          Không bù
                        </button>
                        <button
                          type="button"
                          className={`${styles.optionBtn} ${resolution === OrderComplaintResolution.COMPENSATE ? styles.optionBtnActive : ""}`}
                          onClick={() => setResolution(OrderComplaintResolution.COMPENSATE)}
                        >
                          Bù hàng
                        </button>
                      </div>
                    </div>
                  )}

                  {verdict === OrderComplaintVerdict.VALID && issueType === OrderComplaintIssueType.QUALITY && (
                    <div className={styles.decisionGroup}>
                      <span className={styles.decisionLabel}>3. Hướng xử lý chất lượng</span>
                      <div className={styles.optionRow}>
                        <button
                          type="button"
                          className={`${styles.optionBtn} ${resolution === OrderComplaintResolution.EXCHANGE ? styles.optionBtnActive : ""}`}
                          onClick={() => setResolution(OrderComplaintResolution.EXCHANGE)}
                        >
                          Đổi hàng
                        </button>
                        <button
                          type="button"
                          className={`${styles.optionBtn} ${resolution === OrderComplaintResolution.NO_EXCHANGE ? styles.optionBtnActive : ""}`}
                          onClick={() => setResolution(OrderComplaintResolution.NO_EXCHANGE)}
                        >
                          Không đổi hàng
                        </button>
                      </div>
                    </div>
                  )}

                  {isSpawningResolution && (
                    <div className={styles.decisionGroup}>
                      <label htmlFor="replacement-order-type" className={styles.decisionLabel}>
                        Mức SLA đơn {complaint.rootOrder.orderCode}-{complaint.code}
                      </label>
                      <select
                        id="replacement-order-type"
                        className={styles.select}
                        value={replacementOrderType}
                        onChange={(e) => setReplacementOrderType(e.target.value as OrderType)}
                      >
                        {Object.entries(ORDER_TYPE_DETAIL_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>{label}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className={styles.decisionGroup}>
                    <label htmlFor="resolution-note" className={styles.decisionLabel}>
                      Ghi chú kết luận kiểm tra *
                    </label>
                    <textarea
                      id="resolution-note"
                      className={styles.textarea}
                      rows={3}
                      maxLength={2000}
                      value={resolutionNote}
                      onChange={(e) => setResolutionNote(e.target.value)}
                      placeholder="Nhập lý do kết luận / hướng xử lý để thông báo cho Sales..."
                    />
                  </div>

                  {resolution && (
                    <div className={styles.previewBox}>
                      {isSpawningResolution
                        ? `Khi chốt "${COMPLAINT_RESOLUTION_LABELS[resolution]}", phiếu sẽ chuyển Đang xử lý và tự sinh đơn ${complaint.rootOrder.orderCode}-${complaint.code} ở trạng thái Đã soạn cho Điều phối & Giao hàng (không thu tiền).`
                        : `Khi chốt "${COMPLAINT_RESOLUTION_LABELS[resolution]}", phiếu sẽ chuyển Đã thông tin và gửi thông báo đích danh cho Sales tạo đơn.`}
                    </div>
                  )}

                  <button
                    type="button"
                    className={styles.btnSuccess}
                    disabled={busy || !canSubmitDecision}
                    onClick={() => {
                      if (!verdict || !resolution) return;
                      void runAction(() => decideComplaint({
                        complaintId: complaint.id,
                        version: complaint.version,
                        verdict,
                        issueType,
                        resolution,
                        resolutionNote,
                        ...(isSpawningResolution ? { replacementOrderType } : {}),
                      }));
                    }}
                  >
                    <CheckCircle2 size={16} aria-hidden="true" />
                    Chốt hướng xử lý
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Sales: Close or Return at INFORMED */}
          {complaint.status === OrderComplaintStatus.INFORMED && capabilities.canClose && (
            <section className={styles.card}>
              <div className={styles.cardHeader}>
                <h2><CheckCircle2 size={17} aria-hidden="true" />Phản hồi của Sales</h2>
              </div>
              <div className={styles.cardBody}>
                <div className={styles.previewBox}>
                  Kho kết luận: <strong>{decisionSummary ?? "Đã thông tin"}</strong>
                </div>
                <div className={styles.decisionGroup}>
                  <label htmlFor="resolve-note" className={styles.decisionLabel}>Ghi chú khi đóng (không bắt buộc)</label>
                  <textarea
                    id="resolve-note"
                    className={styles.textarea}
                    rows={2}
                    maxLength={1000}
                    value={resolveNote}
                    onChange={(e) => setResolveNote(e.target.value)}
                    placeholder="Ví dụ: Đã trao đổi và khách đồng ý kết luận..."
                  />
                </div>
                <div className={styles.btnRow}>
                  <button
                    type="button"
                    className={styles.btnSuccess}
                    disabled={busy}
                    onClick={() => void runAction(() => resolveComplaint({
                      complaintId: complaint.id,
                      version: complaint.version,
                      note: resolveNote || null,
                    }))}
                  >
                    <CheckCircle2 size={15} aria-hidden="true" />
                    Xác nhận đã xử lý
                  </button>
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    disabled={busy}
                    onClick={() => setReturnOpen(true)}
                  >
                    <RotateCcw size={15} aria-hidden="true" />
                    Chuyển lại Đang kiểm tra
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Root Order Quick Card */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h3>Đơn hàng gốc {complaint.rootOrder.orderCode}</h3>
            </div>
            <div className={styles.cardBody}>
              <div className={styles.metaGrid}>
                <div className={styles.metaField}>
                  <small>Trạng thái</small>
                  <strong>{STATUS_LABELS[complaint.rootOrder.orderStatus]}</strong>
                </div>
                <div className={styles.metaField}>
                  <small>Hình thức</small>
                  <strong>{ORDER_DELIVERY_LABELS[complaint.rootOrder.orderDelivery]}</strong>
                </div>
                <div className={styles.metaField} style={{ gridColumn: "1 / -1" }}>
                  <small>Địa chỉ giao</small>
                  <strong>{complaint.rootOrder.deliveryAddress || "Chưa có địa chỉ"}</strong>
                </div>
              </div>
              <Link href={`/orders/${complaint.rootOrder.id}`} className={styles.btnSecondary} prefetch={false}>
                Xem đơn gốc {complaint.rootOrder.orderCode}
              </Link>
            </div>
          </section>

          {/* Unified Timeline Log */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2><History size={17} aria-hidden="true" />Lịch sử xử lý ({complaint.logs.length})</h2>
            </div>
            <div className={styles.cardBody}>
              {complaint.logs.length === 0 ? (
                <p className={styles.muted} style={{ margin: 0 }}>Chưa có lịch sử.</p>
              ) : (
                <ul className={styles.timeline}>
                  {complaint.logs.map((log) => (
                    <li key={log.id} className={styles.timelineItem}>
                      <div className={styles.timelineHead}>
                        <span className={styles.timelineAction}>
                          {COMPLAINT_LOG_ACTION_LABELS[log.action]}
                        </span>
                        <span className={styles.timelineMeta}>{formatDateTime(new Date(log.createdAt))}</span>
                      </div>
                      <div className={styles.timelineMeta}>
                        {log.actorName}
                        {log.fromStatus && log.toStatus && log.fromStatus !== log.toStatus
                          ? ` · ${COMPLAINT_STATUS_LABELS[log.fromStatus]} → ${COMPLAINT_STATUS_LABELS[log.toStatus]}`
                          : ""}
                      </div>
                      {log.note && <div className={styles.timelineNote}>{log.note}</div>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Modal: Return to Investigating */}
      {returnOpen && (
        <Modal
          isOpen={returnOpen}
          onClose={() => { if (!busy) setReturnOpen(false); }}
          title="Chuyển lại cho Kho kiểm tra"
        >
          <div className={styles.stack} style={{ gap: 12 }}>
            <label htmlFor="return-reason" className={styles.decisionLabel}>
              Lý do chuyển lại *
            </label>
            <textarea
              id="return-reason"
              className={styles.textarea}
              rows={4}
              maxLength={2000}
              value={returnNote}
              onChange={(e) => setReturnNote(e.target.value)}
              placeholder="Ghi rõ lý do khách phản hồi / bằng chứng bổ sung để Kho kiểm tra lại..."
            />
            <div className={styles.btnRow} style={{ justifyContent: "flex-end" }}>
              <button type="button" className={styles.btnSecondary} disabled={busy} onClick={() => setReturnOpen(false)}>
                Đóng
              </button>
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={busy || returnNote.trim().length < 3}
                onClick={async () => {
                  const ok = await runAction(() => returnComplaintToReview({
                    complaintId: complaint.id,
                    version: complaint.version,
                    note: returnNote,
                  }));
                  if (ok) {
                    setReturnOpen(false);
                    setReturnNote("");
                  }
                }}
              >
                Gửi lại Kho
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal: Cancel Complaint */}
      {cancelOpen && (
        <Modal
          isOpen={cancelOpen}
          onClose={() => { if (!busy) setCancelOpen(false); }}
          title={`Huỷ phiếu khiếu nại ${complaint.code}`}
        >
          <div className={styles.stack} style={{ gap: 12 }}>
            {complaint.replacementOrder && (
              <div className={`${styles.feedback} ${styles.feedbackError}`}>
                Lưu ý: Huỷ phiếu {complaint.code} sẽ <strong>tự động huỷ luôn đơn {complaint.replacementOrder.orderCode}</strong> và hiển thị lý do huỷ trên màn hình đơn đó.
              </div>
            )}
            <label htmlFor="cancel-reason" className={styles.decisionLabel}>
              Lý do huỷ *
            </label>
            <textarea
              id="cancel-reason"
              className={styles.textarea}
              rows={3}
              maxLength={1000}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Nhập lý do huỷ phiếu khiếu nại..."
            />
            <div className={styles.btnRow} style={{ justifyContent: "flex-end" }}>
              <button type="button" className={styles.btnSecondary} disabled={busy} onClick={() => setCancelOpen(false)}>
                Đóng
              </button>
              <button
                type="button"
                className={`${styles.btnDanger} ${styles.btnDangerSolid}`}
                disabled={busy || cancelReason.trim().length < 3}
                onClick={async () => {
                  const ok = await runAction(() => cancelComplaint({
                    complaintId: complaint.id,
                    version: complaint.version,
                    reason: cancelReason,
                  }));
                  if (ok) {
                    setCancelOpen(false);
                    setCancelReason("");
                  }
                }}
              >
                Xác nhận huỷ
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
