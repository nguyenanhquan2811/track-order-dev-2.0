"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Pencil,
  RotateCcw,
  Save,
  Truck,
  Users,
  X,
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
  COMPLAINT_RESOLUTION_LABELS,
  COMPLAINT_STATUS_LABELS,
  summarizeComplaintDecision,
} from "@/modules/complaints/domain/labels";
import {
  ORDER_DELIVERY_LABELS,
  ORDER_TYPE_DETAIL_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
  STATUS_TEXT_COLORS,
} from "@/modules/orders/transitions";
import { orderErrors, orderResult } from "@/modules/orders/domain/types";
import { OrderPhotoPicker, ViewImageMulti } from "@/shared/components/order/OrderPhotos";
import { ActionFeedback, type ActionFeedbackValue } from "@/shared/components/ActionFeedback";
import { ReturnLink } from "@/shared/components/navigation/ReturnLink";
import { useLoadingScope } from "@/shared/context/LoadingContext";
import { useRealtimeRefresh } from "@/shared/hooks/useRealtimeRefresh";
import { compressImages } from "@/shared/utils/upload-photos-helper";
import { formatDateTime } from "@/shared/utils/dateTime";
import { isTaskReturnHref } from "../orderDetailNavigation";
import { OrderActionOverlay } from "../OrderActionOverlay";
import { ComplaintHistoryDrawer } from "./ComplaintHistoryDrawer";
import uxStyles from "../orderDetailUx.module.css";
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
    actorRoleName?: string | null;
  }>;
}

interface ComplaintCapabilities {
  canUpdateContent: boolean;
  canReview: boolean;
  canClose: boolean;
  canCancel: boolean;
  cancelBlockedReason: string | null;
}

type ComplaintTaskId = "accept" | "decide" | "resolve" | "return" | "edit" | "cancel";

interface ComplaintActionTask {
  id: ComplaintTaskId;
  label: string;
  description: string;
  kind: "primary" | "secondary" | "danger";
}

function ComplaintCodeCopyBadge({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const textArea = document.createElement("textarea");
      textArea.value = code;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand("copy");
      document.body.removeChild(textArea);
    }
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={`${uxStyles.bh} ${copied ? uxStyles.bhCopied : ""}`}
      title={copied ? "Đã copy mã khiếu nại" : `Sao chép mã ${code}`}
      aria-label={copied ? "Đã copy mã khiếu nại" : `Sao chép mã ${code}`}
    >
      <h1>{code}</h1>
      <span className={uxStyles.bhFeedback} aria-hidden="true">
        {copied ? (
          <>
            <Check size={15} strokeWidth={2.5} />
            <span>Đã copy</span>
          </>
        ) : (
          <>
            <Copy size={15} strokeWidth={2} />
            <span>Copy</span>
          </>
        )}
      </span>
      <span className={uxStyles.srOnly} role="status" aria-live="polite">
        {copied ? "Đã copy mã khiếu nại" : ""}
      </span>
    </button>
  );
}

function describeComplaintFlow(complaint: ComplaintDetailData): string {
  const decision = summarizeComplaintDecision(complaint);
  if (decision) return decision;
  switch (complaint.status) {
    case OrderComplaintStatus.CREATED:
      return "Chờ Kho tiếp nhận kiểm tra";
    case OrderComplaintStatus.INVESTIGATING:
      return "Kho đang kiểm tra thực tế";
    case OrderComplaintStatus.INFORMED:
      return "Đã thông tin cho Sales";
    case OrderComplaintStatus.PROCESSING:
      return complaint.replacementOrder
        ? `Đang giao bù/đổi (${complaint.replacementOrder.orderCode})`
        : "Đang xử lý bù/đổi";
    case OrderComplaintStatus.RESOLVED:
      return "Hoàn tất xử lý khiếu nại";
    case OrderComplaintStatus.CANCELLED:
      return "Đã huỷ phiếu khiếu nại";
  }
}

function nextComplaintResponsible(complaint: ComplaintDetailData): {
  owner: string;
  relation: string | null;
  personal: boolean;
  work: string;
} | null {
  switch (complaint.status) {
    case OrderComplaintStatus.CREATED:
      return {
        owner: "Kho",
        relation: null,
        personal: false,
        work: "Tiếp nhận phiếu để kiểm tra",
      };
    case OrderComplaintStatus.INVESTIGATING:
      return {
        owner: "Kho",
        relation: null,
        personal: false,
        work: "Chốt kết luận & hướng xử lý",
      };
    case OrderComplaintStatus.INFORMED:
      return {
        owner: complaint.rootOrder.createdByName,
        relation: "Sales đơn gốc",
        personal: true,
        work: "Phản hồi khách & xác nhận đóng phiếu",
      };
    case OrderComplaintStatus.PROCESSING: {
      const driverName = complaint.replacementOrder?.deliveryPersonName?.trim() || null;
      return {
        owner: driverName || "Điều phối / Giao hàng",
        relation: driverName ? "Người giao đơn KN" : null,
        personal: Boolean(driverName),
        work: complaint.replacementOrder
          ? `Giao hoàn tất đơn ${complaint.replacementOrder.orderCode}`
          : "Giao hoàn tất đơn bù/đổi",
      };
    }
    case OrderComplaintStatus.RESOLVED:
    case OrderComplaintStatus.CANCELLED:
      return null;
  }
}

function resolveComplaintTasks(
  complaint: ComplaintDetailData,
  capabilities: ComplaintCapabilities,
): ComplaintActionTask[] {
  const tasks: ComplaintActionTask[] = [];

  if (complaint.status === OrderComplaintStatus.CREATED && capabilities.canReview) {
    tasks.push({
      id: "accept",
      label: "Tiếp nhận kiểm tra",
      description: "Xác nhận Kho nhận phiếu và báo Sales",
      kind: "primary",
    });
  }

  if (complaint.status === OrderComplaintStatus.INVESTIGATING && capabilities.canReview) {
    tasks.push({
      id: "decide",
      label: "Chốt hướng xử lý",
      description: "Chọn kết luận đúng/sai và hướng bù/đổi",
      kind: "primary",
    });
  }

  if (complaint.status === OrderComplaintStatus.INFORMED && capabilities.canClose) {
    tasks.push({
      id: "resolve",
      label: "Xác nhận đã xử lý",
      description: "Đóng phiếu sau khi thống nhất với khách",
      kind: "primary",
    });
    tasks.push({
      id: "return",
      label: "Chuyển lại Đang kiểm tra",
      description: "Gửi lại Kho kèm lý do kiểm tra thêm",
      kind: "secondary",
    });
  }

  if (capabilities.canUpdateContent) {
    tasks.push({
      id: "edit",
      label: "Cập nhật nội dung & ảnh",
      description: "Sửa ghi chú hoặc bổ sung ảnh khiếu nại",
      kind: "secondary",
    });
  }

  if (capabilities.canCancel) {
    tasks.push({
      id: "cancel",
      label: "Huỷ phiếu khiếu nại",
      description: complaint.replacementOrder
        ? `Huỷ phiếu và tự động huỷ đơn ${complaint.replacementOrder.orderCode}`
        : "Đóng phiếu khiếu nại về Đã huỷ",
      kind: "danger",
    });
  }

  return tasks;
}

function ComplaintTaskMenu({
  tasks,
  mobile = false,
  onSelect,
}: {
  tasks: readonly ComplaintActionTask[];
  mobile?: boolean;
  onSelect: (taskId: ComplaintTaskId) => void;
}) {
  const moreRef = useRef<HTMLDetailsElement>(null);
  const closeMore = useCallback(() => {
    const details = moreRef.current;
    if (!details || !details.open) return;
    details.open = false;
    details.querySelector("summary")?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!mobile) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && moreRef.current?.open) {
        event.preventDefault();
        closeMore();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closeMore, mobile]);

  const primary = tasks.find((t) => t.kind === "primary");
  const secondary = tasks.filter((t) => t.kind === "secondary");
  const danger = tasks.filter((t) => t.kind === "danger");

  if (!primary && secondary.length === 0 && danger.length === 0) return null;

  const hasPrimary = Boolean(primary);
  const hasChoices = secondary.length > 0 || danger.length > 0;

  const renderChoiceButton = (task: ComplaintActionTask) => (
    <button
      key={task.id}
      type="button"
      className={uxStyles.v9Choice}
      data-desc={task.description}
      onClick={() => {
        closeMore();
        onSelect(task.id);
      }}
    >
      {task.label}
    </button>
  );

  const choices = (
    <>
      {secondary.map(renderChoiceButton)}
      {danger.length > 0 && (
        <details className={uxStyles.v9Danger}>
          <summary>Vùng nguy hiểm</summary>
          <div className={uxStyles.v9DangerBody}>
            {danger.map(renderChoiceButton)}
          </div>
        </details>
      )}
    </>
  );

  return (
    <div
      className={mobile ? uxStyles.v9MobileBar : uxStyles.v9Actions}
      aria-label="Thao tác khiếu nại"
      data-bottom-action-bar={mobile ? "" : undefined}
    >
      {!mobile && <strong>Thao tác khiếu nại</strong>}
      {!mobile && hasPrimary && <small>Bước tiếp theo</small>}

      {mobile && hasChoices && (
        <details
          ref={moreRef}
          className={`${uxStyles.v9More} ${!hasPrimary ? uxStyles.v9MoreOnly : ""}`}
        >
          <summary aria-label={hasPrimary ? "Thao tác khác" : "Thao tác khiếu nại"}>
            {hasPrimary ? "•••" : "Thao tác khiếu nại"}
          </summary>
          <div className={uxStyles.v9MenuBackdrop} aria-hidden="true" onClick={closeMore} />
          <div className={uxStyles.v9Menu}>
            <div className={uxStyles.v9MenuHeader}>
              <span>Thao tác khiếu nại</span>
              <button
                type="button"
                className={uxStyles.iconBtn}
                aria-label="Đóng"
                onClick={closeMore}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            {choices}
          </div>
        </details>
      )}

      {primary && (
        <button
          type="button"
          className={uxStyles.primaryBtn}
          onClick={() => onSelect(primary.id)}
        >
          {primary.label}
        </button>
      )}

      {!mobile && choices}
    </div>
  );
}

export function ComplaintDetailClient({
  complaint,
  capabilities,
  returnTo,
  initialTask,
  initialUploadError,
}: {
  complaint: ComplaintDetailData;
  capabilities: ComplaintCapabilities;
  returnTo: string;
  initialTask?: string | null;
  initialUploadError?: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  useLoadingScope(busy, "Đang xử lý khiếu nại…");

  const [feedback, setFeedback] = useState<ActionFeedbackValue>(
    initialUploadError
      ? {
          type: "error",
          text: `Đã tạo phiếu ${complaint.code}, nhưng tải ảnh lỗi: ${initialUploadError}. Bạn có thể mở "Cập nhật nội dung & ảnh" để tải lại.`,
        }
      : null,
  );

  const tasks = resolveComplaintTasks(complaint, capabilities);
  const [activeTask, setActiveTask] = useState<ComplaintTaskId | null>(() => {
    if (!initialTask) return null;
    const found = tasks.find((t) => t.id === initialTask);
    return found ? found.id : null;
  });

  // Draft states for overlays
  const [acceptNote, setAcceptNote] = useState("");
  const [noteDraft, setNoteDraft] = useState(complaint.note);

  const [verdict, setVerdict] = useState<OrderComplaintVerdict | null>(complaint.verdict);
  const [issueType, setIssueType] = useState<OrderComplaintIssueType | null>(complaint.issueType);
  const [resolution, setResolution] = useState<OrderComplaintResolution | null>(complaint.resolution);
  const [resolutionNote, setResolutionNote] = useState(complaint.resolutionNote ?? "");
  const [replacementOrderType, setReplacementOrderType] = useState<OrderType>(
    complaint.rootOrder.orderType,
  );
  const [replacementOrderDelivery, setReplacementOrderDelivery] = useState<OrderDelivery>(
    complaint.rootOrder.orderDelivery,
  );

  const [returnNote, setReturnNote] = useState("");
  const [resolveNote, setResolveNote] = useState("");
  const [cancelReason, setCancelReason] = useState("");

  const [syncedVersion, setSyncedVersion] = useState(complaint.version);
  if (syncedVersion !== complaint.version) {
    setSyncedVersion(complaint.version);
    setNoteDraft(complaint.note);
    setVerdict(complaint.verdict);
    setIssueType(complaint.issueType);
    setResolution(complaint.resolution);
    setResolutionNote(complaint.resolutionNote ?? "");
    setReplacementOrderType(complaint.rootOrder.orderType);
    setReplacementOrderDelivery(complaint.rootOrder.orderDelivery);
  }

  useRealtimeRefresh({
    isDirty: activeTask !== null || busy || uploadingPhotos,
  });

  const flowSummary = describeComplaintFlow(complaint);
  const statusTone =
    styles[`status_${complaint.status.toLowerCase()}` as keyof typeof styles] ?? "";
  const responsible = nextComplaintResponsible(complaint);
  const responsibleInitials = responsible?.personal
    ? responsible.owner
        .trim()
        .split(/\s+/)
        .slice(-2)
        .map((p) => p[0])
        .join("")
        .toUpperCase()
    : null;

  const isSpawningResolution =
    resolution === OrderComplaintResolution.COMPENSATE ||
    resolution === OrderComplaintResolution.EXCHANGE;

  const canSubmitDecision = Boolean(
    verdict &&
      resolution &&
      (verdict === OrderComplaintVerdict.INVALID || issueType) &&
      resolutionNote.trim().length >= 1,
  );

  const isFromTasks = isTaskReturnHref(returnTo);
  const isFromComplaintsTable = /^\/complaints(?:[?#]|$)/.test(returnTo);
  const backLabel = isFromTasks
    ? "Công việc của tôi"
    : isFromComplaintsTable
      ? "Danh sách khiếu nại"
      : `Đơn hàng ${complaint.rootOrder.orderCode}`;

  const selfDetailHref =
    returnTo && returnTo !== `/orders/${complaint.rootOrder.id}`
      ? `/orders/${complaint.orderId}/complaints/${complaint.id}?returnTo=${encodeURIComponent(returnTo)}`
      : `/orders/${complaint.orderId}/complaints/${complaint.id}`;

  const rootOrderHref = isFromComplaintsTable
    ? `/orders/${complaint.rootOrder.id}?returnTo=${encodeURIComponent(selfDetailHref)}`
    : `/orders/${complaint.rootOrder.id}`;

  const runAction = async (
    fn: () => Promise<{ success: boolean; message?: string; error?: { message: string } }>,
  ) => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fn();
      if (!res.success) {
        setFeedback({ type: "error", text: res.error?.message ?? "Thao tác thất bại." });
        return false;
      }
      if (res.message) setFeedback({ type: "success", text: res.message });
      setActiveTask(null);
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  };

  const handlePhotoUpload = async (incoming: File[]) => {
    if (incoming.length === 0 || uploadingPhotos || busy) return;
    setFeedback(null);
    setUploadingPhotos(true);
    try {
      const compressed = await compressImages(incoming.slice(0, 10), 1280, 0.45);
      const fin = await uploadComplaintPhotosDirect(complaint.id, compressed);
      if (!fin.success) {
        setFeedback({ type: "error", text: fin.error.message });
        return;
      }
      setFeedback({ type: "success", text: fin.message ?? "Đã tải ảnh khiếu nại." });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Không thể tải ảnh khiếu nại. Vui lòng thử lại." });
    } finally {
      setUploadingPhotos(false);
    }
  };

  const handleDeleteComplaintPhoto = async (photoId: number) => {
    const res = await deleteComplaintPhoto({
      complaintId: complaint.id,
      photoId,
    });
    if (!res.success) {
      return orderResult.failure(
        orderErrors.invalidInput(res.error?.message ?? "Không thể xóa ảnh khiếu nại."),
      );
    }
    return orderResult.success({ deleted: true }, res.message);
  };

  const beforeCount = complaint.rootDeliveryPhotos.filter(
    (p) => p.photoType === PhotoType.BEFORE_DELIVERY,
  ).length;
  const afterCount = complaint.rootDeliveryPhotos.filter(
    (p) => p.photoType === PhotoType.AFTER_DELIVERY,
  ).length;
  const receiptCount = complaint.rootDeliveryPhotos.filter(
    (p) => p.photoType === PhotoType.RECEIPT,
  ).length;

  const overlayTitleByTask: Record<ComplaintTaskId, string> = {
    accept: `Tiếp nhận kiểm tra · ${complaint.code}`,
    decide: `Chốt hướng xử lý · ${complaint.code}`,
    resolve: `Xác nhận đã xử lý · ${complaint.code}`,
    return: `Chuyển lại kiểm tra · ${complaint.code}`,
    edit: `Cập nhật phiếu · ${complaint.code}`,
    cancel: `Huỷ phiếu khiếu nại · ${complaint.code}`,
  };

  return (
    <div className={uxStyles.shell}>
      <div className={uxStyles.wrap}>
        {/* Top Crumb + History Drawer (giống orders/id) */}
        <nav className={uxStyles.crumb} aria-label="Điều hướng phiếu khiếu nại">
          <ReturnLink
            href={returnTo}
            className={`${uxStyles.plainBtn} ${uxStyles.crumbBack}`}
            prefetch={false}
          >
            <ArrowLeft size={16} aria-hidden="true" /> {backLabel}
          </ReturnLink>

          <ComplaintHistoryDrawer
            complaintCode={complaint.code}
            orderCode={complaint.rootOrder.orderCode}
            createdAt={complaint.createdAt}
            logs={complaint.logs}
          />
        </nav>

        <ActionFeedback value={feedback} onDismiss={() => setFeedback(null)} />

        {/* Header: chỉ Mã KN, Mã BH đơn gốc, Trạng thái KN và Luồng xử lý */}
        <header className={uxStyles.hero}>
          <div className={uxStyles.heroMain}>
            <div className={uxStyles.heroTitleRow}>
              <ComplaintCodeCopyBadge code={complaint.code} />
              <Link
                href={rootOrderHref}
                className={styles.bhOrderChip}
                title={`Mở đơn gốc ${complaint.rootOrder.orderCode}`}
                prefetch={false}
              >
                {complaint.rootOrder.orderCode}
              </Link>
              <span className={`${styles.statusPill} ${statusTone}`}>
                {COMPLAINT_STATUS_LABELS[complaint.status]}
              </span>
            </div>
            <p className={uxStyles.heroSub}>
              Luồng xử lý: <strong>{flowSummary}</strong>
            </p>
          </div>
        </header>

        <div className={uxStyles.v9DetailLayout}>
          <div className={uxStyles.grid}>
            {/* Banner khi phiếu đã bị huỷ */}
            {complaint.status === OrderComplaintStatus.CANCELLED && (
              <div className={`${uxStyles.flag} ${uxStyles.flagDanger} ${uxStyles.wide}`} role="status">
                <strong>Phiếu khiếu nại {complaint.code} đã bị huỷ</strong>
                <p>Lý do: {complaint.cancellationReason || "Không có ghi chú lý do."}</p>
                <p className={uxStyles.metaTimestamp}>
                  {complaint.cancelledBy
                    ? `Thực hiện bởi ${complaint.cancelledBy.name}`
                    : "Đã huỷ"}
                  {complaint.cancelledAt
                    ? ` · ${formatDateTime(new Date(complaint.cancelledAt))}`
                    : ""}
                </p>
              </div>
            )}

            {/* Thẻ 1: Chi tiết phiếu khiếu nại */}
            <section className={uxStyles.card} aria-labelledby="complaint-detail-basic-title">
              <div className={uxStyles.cardTitle}>
                <AlertTriangle size={20} aria-hidden="true" />
                <h2 id="complaint-detail-basic-title">Chi tiết phiếu khiếu nại</h2>
                {capabilities.canUpdateContent && (
                  <button
                    type="button"
                    className={`${uxStyles.plainBtn} ${uxStyles.cardTitleAction}`}
                    onClick={() => {
                      setNoteDraft(complaint.note);
                      setActiveTask("edit");
                    }}
                  >
                    <Pencil size={15} aria-hidden="true" />
                    <span>Sửa</span>
                  </button>
                )}
              </div>

              <div className={`${uxStyles.cardInner} ${uxStyles.stack}`}>
                <div className={uxStyles.pair}>
                  <div className={`${uxStyles.field} ${uxStyles.wide} ${uxStyles.fieldBig}`}>
                    <small>Khách hàng</small>
                    <strong>{complaint.rootOrder.customerName}</strong>
                    <p className={`${uxStyles.metaTimestamp} ${uxStyles.customerCreatedMeta}`}>
                      Tạo lúc {formatDateTime(new Date(complaint.createdAt))} bởi{" "}
                      {complaint.createdBy.name}
                    </p>
                  </div>

                  {responsible && (
                    <div
                      className={`${uxStyles.wide} ${uxStyles.v9Responsible} ${
                        responsible.personal
                          ? uxStyles.v9ResponsiblePersonal
                          : uxStyles.v9ResponsibleDept
                      }`}
                      role="group"
                      aria-label="Phụ trách bước tiếp theo"
                    >
                      <span className={uxStyles.v9ResponsibleAvatar} aria-hidden="true">
                        {responsibleInitials || <Users size={20} />}
                      </span>
                      <div className={uxStyles.v9ResponsibleBody}>
                        <small>Phụ trách bước tiếp theo</small>
                        <strong>
                          {responsible.owner}
                          {responsible.relation && <small>{responsible.relation}</small>}
                        </strong>
                        <span className={uxStyles.v9ResponsibleTask}>
                          <ArrowRight size={16} aria-hidden="true" />
                          {responsible.work}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className={uxStyles.field}>
                    <small>Loại đơn gốc</small>
                    <strong>{ORDER_TYPE_DETAIL_LABELS[complaint.rootOrder.orderType]}</strong>
                  </div>
                  <div className={uxStyles.field}>
                    <small>Nhận hàng</small>
                    <strong>{ORDER_DELIVERY_LABELS[complaint.rootOrder.orderDelivery]}</strong>
                  </div>
                </div>

                {/* Đơn con bù/đổi liên kết (nếu có) */}
                {complaint.replacementOrder && (
                  <div className={styles.replacementCallout} role="region" aria-label="Đơn giao bù/đổi liên kết">
                    <div className={styles.replacementHeader}>
                      <div className={styles.replacementTitle}>
                        <Truck size={16} aria-hidden="true" />
                        <span>Đơn bù/đổi: {complaint.replacementOrder.orderCode}</span>
                        <span
                          className={uxStyles.pill}
                          style={{
                            backgroundColor: STATUS_COLORS[complaint.replacementOrder.orderStatus],
                            color: STATUS_TEXT_COLORS[complaint.replacementOrder.orderStatus],
                          }}
                        >
                          {STATUS_LABELS[complaint.replacementOrder.orderStatus]}
                        </span>
                      </div>
                      <Link
                        href={`/orders/${complaint.replacementOrder.id}?returnTo=${encodeURIComponent(selfDetailHref)}`}
                        className={uxStyles.plainBtn}
                        style={{ minHeight: 34, padding: "4px 8px" }}
                        prefetch={false}
                      >
                        <span>Mở đơn</span>
                        <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    </div>
                    <p className={uxStyles.metaTimestamp}>
                      Người giao:{" "}
                      <strong>
                        {complaint.replacementOrder.deliveryPersonName || "Chưa phân công"}
                      </strong>{" "}
                      · Hạn giao:{" "}
                      {formatDateTime(new Date(complaint.replacementOrder.slaDeadline))}
                    </p>
                    {complaint.status === OrderComplaintStatus.PROCESSING && (
                      <p className={uxStyles.metaTimestamp}>
                        Phiếu sẽ tự động chuyển <strong>Đã xử lý</strong> ngay khi đơn{" "}
                        {complaint.replacementOrder.orderCode} giao thành công.
                      </p>
                    )}
                  </div>
                )}

                <div className={`${uxStyles.field} ${uxStyles.noteBox}`}>
                  <small>Nội dung khiếu nại</small>
                  <strong>{complaint.note}</strong>
                </div>

                {complaint.resolutionNote && (
                  <div className={`${uxStyles.field} ${uxStyles.noteBox}`}>
                    <small>Kết luận / phản hồi của Kho</small>
                    <strong>{complaint.resolutionNote}</strong>
                  </div>
                )}

                <div className={`${uxStyles.sectionLine} ${uxStyles.rule}`}>
                  <h3>Ảnh khiếu nại</h3>
                  <small>{complaint.photos.length} ảnh</small>
                </div>

                {complaint.photos.length > 0 ? (
                  <div className={uxStyles.proofBox}>
                    <ViewImageMulti
                      filePaths={complaint.photos.map((p) => p.filePath)}
                      thumbnailPaths={complaint.photos.map((p) => p.thumbnailPath)}
                      photoIds={complaint.photos.map((p) => p.id)}
                      deletePermissions={complaint.photos.map(() => capabilities.canUpdateContent)}
                      onDeletePhoto={handleDeleteComplaintPhoto}
                      onDeleted={() => router.refresh()}
                    />
                  </div>
                ) : (
                  <p className={uxStyles.metaTimestamp}>Chưa có ảnh khiếu nại.</p>
                )}
              </div>
            </section>

            {/* Thẻ 2: Đối chiếu giao hàng đơn gốc */}
            <section className={uxStyles.card} aria-labelledby="complaint-root-delivery-title">
              <div className={uxStyles.cardTitle}>
                <Truck size={20} aria-hidden="true" />
                <h2 id="complaint-root-delivery-title">
                  Đối chiếu giao hàng · {complaint.rootOrder.orderCode}
                </h2>
                <Link
                  href={rootOrderHref}
                  className={`${uxStyles.plainBtn} ${uxStyles.cardTitleAction}`}
                  prefetch={false}
                >
                  <span>Đơn gốc</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </div>

              <div className={`${uxStyles.cardInner} ${uxStyles.stack}`}>
                <div className={uxStyles.pair}>
                  <div className={`${uxStyles.field} ${uxStyles.wide} ${uxStyles.fieldBig}`}>
                    <small>
                      {complaint.rootOrder.orderDelivery === OrderDelivery.SELF_PICKUP
                        ? "Điểm lấy hàng"
                        : "Địa chỉ giao hàng"}
                    </small>
                    <strong>
                      {complaint.rootOrder.deliveryAddress ||
                        (complaint.rootOrder.orderDelivery === OrderDelivery.SELF_PICKUP
                          ? "Khách tự đến lấy"
                          : "Chưa gán địa chỉ")}
                    </strong>
                  </div>
                  <div className={uxStyles.field}>
                    <small>Sales tạo đơn gốc</small>
                    <strong>{complaint.rootOrder.createdByName}</strong>
                  </div>
                  <div className={uxStyles.field}>
                    <small>Người giao đơn gốc</small>
                    <strong>{complaint.rootOrder.deliveryPersonName || "Chưa gán"}</strong>
                  </div>
                  {complaint.rootOrder.deliveredAt && (
                    <div className={`${uxStyles.field} ${uxStyles.wide}`}>
                      <small>Thời điểm hoàn tất giao</small>
                      <strong>{formatDateTime(new Date(complaint.rootOrder.deliveredAt))}</strong>
                    </div>
                  )}
                </div>

                {complaint.rootOrder.epod && (
                  <div className={`${uxStyles.flag} ${uxStyles.flagGood}`}>
                    Người ký nhận (ePOD):{" "}
                    <strong>{complaint.rootOrder.epod.recipientName}</strong> ·{" "}
                    {formatDateTime(new Date(complaint.rootOrder.epod.capturedAt))}
                  </div>
                )}

                <div className={`${uxStyles.sectionLine} ${uxStyles.rule}`}>
                  <h3>Ảnh giao hàng đơn gốc</h3>
                  <small>
                    Trước: {beforeCount} · Sau: {afterCount}
                    {complaint.rootOrder.orderDelivery !== OrderDelivery.SELF_PICKUP
                      ? ` · Phiếu: ${receiptCount}`
                      : ""}
                  </small>
                </div>

                {complaint.rootDeliveryPhotos.length > 0 ? (
                  <div className={uxStyles.proofBox}>
                    <ViewImageMulti
                      filePaths={complaint.rootDeliveryPhotos.map((p) => p.filePath)}
                      thumbnailPaths={complaint.rootDeliveryPhotos.map((p) => p.thumbnailPath)}
                      photoIds={complaint.rootDeliveryPhotos.map((p) => p.id)}
                    />
                  </div>
                ) : (
                  <p className={uxStyles.metaTimestamp}>Đơn gốc chưa có ảnh giao hàng.</p>
                )}
              </div>
            </section>
          </div>

          <ComplaintTaskMenu
            tasks={tasks}
            onSelect={(taskId) => setActiveTask(taskId)}
          />
        </div>

        {tasks.length === 0 && <div className={uxStyles.bottomClearance} />}
      </div>

      {tasks.length > 0 && (
        <ComplaintTaskMenu
          tasks={tasks}
          mobile
          onSelect={(taskId) => setActiveTask(taskId)}
        />
      )}

      {/* Floating Action Drawer (OrderActionOverlay - giống hệt orders/id) */}
      {activeTask && (
        <OrderActionOverlay
          title={overlayTitleByTask[activeTask]}
          subtitle={`${complaint.rootOrder.orderCode} · ${complaint.rootOrder.customerName}`}
          wide={activeTask === "decide"}
          onRequestClose={() => {
            if (!busy && !uploadingPhotos) setActiveTask(null);
          }}
        >
          {/* 1. Kho tiếp nhận kiểm tra */}
          {activeTask === "accept" && (
            <section className={uxStyles.card}>
              <div className={uxStyles.cardTitle}>
                <ClipboardCheck size={19} aria-hidden="true" />
                <h2>Tiếp nhận kiểm tra (Kho)</h2>
              </div>
              <div className={`${uxStyles.cardInner} ${uxStyles.stack}`}>
                <div className={uxStyles.flag}>
                  Xác nhận bộ phận Kho đã nhận phiếu <strong>{complaint.code}</strong> để bắt đầu
                  kiểm tra và gửi thông báo cho Sales.
                </div>
                <label htmlFor="accept-complaint-note" className={uxStyles.fieldLabel}>
                  <span>Ghi chú tiếp nhận (không bắt buộc)</span>
                  <textarea
                    id="accept-complaint-note"
                    className={uxStyles.fieldTextarea}
                    rows={3}
                    maxLength={1000}
                    disabled={busy}
                    value={acceptNote}
                    onChange={(e) => setAcceptNote(e.target.value)}
                    placeholder="Ví dụ: Đang đối chiếu camera đóng hàng và phiếu xuất kho..."
                  />
                </label>
                <button
                  type="button"
                  className={uxStyles.primaryBtn}
                  style={{ width: "100%" }}
                  disabled={busy}
                  onClick={() =>
                    void runAction(() =>
                      acceptComplaint({
                        complaintId: complaint.id,
                        version: complaint.version,
                        note: acceptNote.trim() || null,
                      }),
                    )
                  }
                >
                  <ClipboardCheck size={17} aria-hidden="true" />
                  {busy ? "Đang xử lý..." : "Xác nhận tiếp nhận kiểm tra"}
                </button>
              </div>
            </section>
          )}

          {/* 2. Kho chốt hướng xử lý */}
          {activeTask === "decide" && (
            <section className={uxStyles.card}>
              <div className={uxStyles.cardTitle}>
                <ClipboardCheck size={19} aria-hidden="true" />
                <h2>Chốt hướng xử lý (Kho)</h2>
              </div>
              <div className={`${uxStyles.cardInner} ${uxStyles.stack}`}>
                <fieldset disabled={busy} className={styles.fieldset}>
                  <legend className={styles.legend}>1. Kết luận kiểm tra</legend>
                  <div className={styles.optionGrid}>
                    <button
                      type="button"
                      className={`${styles.optionBtn} ${
                        verdict === OrderComplaintVerdict.INVALID ? styles.optionBtnActive : ""
                      }`}
                      onClick={() => {
                        setVerdict(OrderComplaintVerdict.INVALID);
                        setIssueType(null);
                        setResolution(OrderComplaintResolution.INVALID_NO_ACTION);
                      }}
                    >
                      <strong>Khiếu nại sai</strong>
                      <small>Chuyển Đã thông tin cho Sales</small>
                    </button>
                    <button
                      type="button"
                      className={`${styles.optionBtn} ${
                        verdict === OrderComplaintVerdict.VALID ? styles.optionBtnActive : ""
                      }`}
                      onClick={() => {
                        setVerdict(OrderComplaintVerdict.VALID);
                        setIssueType(null);
                        setResolution(null);
                      }}
                    >
                      <strong>Khiếu nại đúng</strong>
                      <small>Chọn phân loại số lượng / chất lượng</small>
                    </button>
                  </div>
                </fieldset>

                {verdict === OrderComplaintVerdict.VALID && (
                  <fieldset disabled={busy} className={styles.fieldset}>
                    <legend className={styles.legend}>2. Phân loại vấn đề</legend>
                    <div className={styles.optionGrid}>
                      <button
                        type="button"
                        className={`${styles.optionBtn} ${
                          issueType === OrderComplaintIssueType.QUANTITY
                            ? styles.optionBtnActive
                            : ""
                        }`}
                        onClick={() => {
                          setIssueType(OrderComplaintIssueType.QUANTITY);
                          setResolution(null);
                        }}
                      >
                        <strong>Số lượng</strong>
                        <small>Giao thiếu hoặc sai số lượng</small>
                      </button>
                      <button
                        type="button"
                        className={`${styles.optionBtn} ${
                          issueType === OrderComplaintIssueType.QUALITY
                            ? styles.optionBtnActive
                            : ""
                        }`}
                        onClick={() => {
                          setIssueType(OrderComplaintIssueType.QUALITY);
                          setResolution(null);
                        }}
                      >
                        <strong>Chất lượng</strong>
                        <small>Lỗi quy cách hoặc chất lượng hàng</small>
                      </button>
                    </div>
                  </fieldset>
                )}

                {verdict === OrderComplaintVerdict.VALID &&
                  issueType === OrderComplaintIssueType.QUANTITY && (
                    <fieldset disabled={busy} className={styles.fieldset}>
                      <legend className={styles.legend}>3. Hướng xử lý số lượng</legend>
                      <div className={styles.optionGrid}>
                        <button
                          type="button"
                          className={`${styles.optionBtn} ${
                            resolution === OrderComplaintResolution.NO_COMPENSATION
                              ? styles.optionBtnActive
                              : ""
                          }`}
                          onClick={() => setResolution(OrderComplaintResolution.NO_COMPENSATION)}
                        >
                          <strong>Không bù</strong>
                          <small>Báo Sales trao đổi với khách</small>
                        </button>
                        <button
                          type="button"
                          className={`${styles.optionBtn} ${
                            resolution === OrderComplaintResolution.COMPENSATE
                              ? styles.optionBtnActive
                              : ""
                          }`}
                          onClick={() => setResolution(OrderComplaintResolution.COMPENSATE)}
                        >
                          <strong>Bù hàng</strong>
                          <small>
                            Tự sinh đơn {complaint.rootOrder.orderCode}-{complaint.code}
                          </small>
                        </button>
                      </div>
                    </fieldset>
                  )}

                {verdict === OrderComplaintVerdict.VALID &&
                  issueType === OrderComplaintIssueType.QUALITY && (
                    <fieldset disabled={busy} className={styles.fieldset}>
                      <legend className={styles.legend}>3. Hướng xử lý chất lượng</legend>
                      <div className={styles.optionGrid}>
                        <button
                          type="button"
                          className={`${styles.optionBtn} ${
                            resolution === OrderComplaintResolution.EXCHANGE
                              ? styles.optionBtnActive
                              : ""
                          }`}
                          onClick={() => setResolution(OrderComplaintResolution.EXCHANGE)}
                        >
                          <strong>Đổi hàng</strong>
                          <small>
                            Tự sinh đơn {complaint.rootOrder.orderCode}-{complaint.code}
                          </small>
                        </button>
                        <button
                          type="button"
                          className={`${styles.optionBtn} ${
                            resolution === OrderComplaintResolution.NO_EXCHANGE
                              ? styles.optionBtnActive
                              : ""
                          }`}
                          onClick={() => setResolution(OrderComplaintResolution.NO_EXCHANGE)}
                        >
                          <strong>Không đổi hàng</strong>
                          <small>Báo Sales trao đổi với khách</small>
                        </button>
                      </div>
                    </fieldset>
                  )}

                {isSpawningResolution && (
                  <>
                    <label htmlFor="replacement-order-type" className={uxStyles.fieldLabel}>
                      <span>
                        Mức SLA đơn {complaint.rootOrder.orderCode}-{complaint.code}
                      </span>
                      <select
                        id="replacement-order-type"
                        className={styles.selectInput}
                        disabled={busy}
                        value={replacementOrderType}
                        onChange={(e) => setReplacementOrderType(e.target.value as OrderType)}
                      >
                        {Object.entries(ORDER_TYPE_DETAIL_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label htmlFor="replacement-order-delivery" className={uxStyles.fieldLabel}>
                      <span>Phương thức giao hàng</span>
                      <select
                        id="replacement-order-delivery"
                        className={styles.selectInput}
                        disabled={busy}
                        value={replacementOrderDelivery}
                        onChange={(e) => setReplacementOrderDelivery(e.target.value as OrderDelivery)}
                      >
                        {Object.entries(ORDER_DELIVERY_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}

                <label htmlFor="resolution-note" className={uxStyles.fieldLabel}>
                  <span>Ghi chú kết luận kiểm tra *</span>
                  <textarea
                    id="resolution-note"
                    className={uxStyles.fieldTextarea}
                    rows={3}
                    maxLength={2000}
                    disabled={busy}
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    placeholder="Nhập lý do kết luận / hướng xử lý để thông báo cho Sales và bộ phận liên quan..."
                  />
                </label>

                {resolution && (
                  <div className={uxStyles.flag}>
                    {isSpawningResolution
                      ? `Khi chốt "${COMPLAINT_RESOLUTION_LABELS[resolution]}", phiếu chuyển Đang xử lý và tự sinh đơn ${complaint.rootOrder.orderCode}-${complaint.code} ở trạng thái Đã soạn cho Điều phối & Giao hàng (không thu tiền).`
                      : `Khi chốt "${COMPLAINT_RESOLUTION_LABELS[resolution]}", phiếu chuyển Đã thông tin và gửi thông báo cho Sales tạo đơn gốc.`}
                  </div>
                )}

                <button
                  type="button"
                  className={uxStyles.primaryBtn}
                  style={{ width: "100%" }}
                  disabled={busy || !canSubmitDecision}
                  onClick={() => {
                    if (!verdict || !resolution) return;
                    void runAction(() =>
                      decideComplaint({
                        complaintId: complaint.id,
                        version: complaint.version,
                        verdict,
                        issueType,
                        resolution,
                        resolutionNote,
                        ...(isSpawningResolution ? { replacementOrderType, replacementOrderDelivery } : {}),
                      }),
                    );
                  }}
                >
                  <CheckCircle2 size={17} aria-hidden="true" />
                  {busy ? "Đang lưu kết luận..." : "Chốt hướng xử lý"}
                </button>
              </div>
            </section>
          )}

          {/* 3. Sales xác nhận đã xử lý */}
          {activeTask === "resolve" && (
            <section className={uxStyles.card}>
              <div className={uxStyles.cardTitle}>
                <CheckCircle2 size={19} aria-hidden="true" />
                <h2>Xác nhận đã xử lý</h2>
              </div>
              <div className={`${uxStyles.cardInner} ${uxStyles.stack}`}>
                <div className={uxStyles.flag}>
                  Kho kết luận: <strong>{flowSummary}</strong>
                </div>
                <label htmlFor="resolve-note" className={uxStyles.fieldLabel}>
                  <span>Ghi chú khi đóng phiếu (không bắt buộc)</span>
                  <textarea
                    id="resolve-note"
                    className={uxStyles.fieldTextarea}
                    rows={3}
                    maxLength={1000}
                    disabled={busy}
                    value={resolveNote}
                    onChange={(e) => setResolveNote(e.target.value)}
                    placeholder="Ví dụ: Đã trao đổi và khách đồng ý phương án..."
                  />
                </label>
                <button
                  type="button"
                  className={uxStyles.primaryBtn}
                  style={{ width: "100%" }}
                  disabled={busy}
                  onClick={() =>
                    void runAction(() =>
                      resolveComplaint({
                        complaintId: complaint.id,
                        version: complaint.version,
                        note: resolveNote.trim() || null,
                      }),
                    )
                  }
                >
                  <CheckCircle2 size={17} aria-hidden="true" />
                  {busy ? "Đang xác nhận..." : "Xác nhận đã xử lý"}
                </button>
              </div>
            </section>
          )}

          {/* 4. Sales chuyển lại Đang kiểm tra */}
          {activeTask === "return" && (
            <section className={uxStyles.card}>
              <div className={uxStyles.cardTitle}>
                <RotateCcw size={19} aria-hidden="true" />
                <h2>Chuyển lại Kho kiểm tra</h2>
              </div>
              <div className={`${uxStyles.cardInner} ${uxStyles.stack}`}>
                <div className={`${uxStyles.flag} ${uxStyles.flagWarn}`}>
                  Phiếu sẽ quay lại trạng thái <strong>Đang kiểm tra</strong> và thông báo ngay cho
                  bộ phận Kho kèm lý do bên dưới.
                </div>
                <label htmlFor="return-reason" className={uxStyles.fieldLabel}>
                  <span>Lý do chuyển lại *</span>
                  <textarea
                    id="return-reason"
                    className={uxStyles.fieldTextarea}
                    rows={4}
                    maxLength={2000}
                    disabled={busy}
                    value={returnNote}
                    onChange={(e) => setReturnNote(e.target.value)}
                    placeholder="Ghi rõ phản hồi của khách hoặc bằng chứng bổ sung để Kho kiểm tra lại..."
                  />
                </label>
                <button
                  type="button"
                  className={uxStyles.primaryBtn}
                  style={{ width: "100%" }}
                  disabled={busy || returnNote.trim().length < 3}
                  onClick={async () => {
                    const ok = await runAction(() =>
                      returnComplaintToReview({
                        complaintId: complaint.id,
                        version: complaint.version,
                        note: returnNote.trim(),
                      }),
                    );
                    if (ok) setReturnNote("");
                  }}
                >
                  <RotateCcw size={17} aria-hidden="true" />
                  {busy ? "Đang gửi lại..." : "Gửi lại Kho kiểm tra"}
                </button>
              </div>
            </section>
          )}

          {/* 5. Sales cập nhật nội dung & ảnh khiếu nại */}
          {activeTask === "edit" && (
            <section className={uxStyles.card}>
              <div className={uxStyles.cardTitle}>
                <Pencil size={19} aria-hidden="true" />
                <h2>Cập nhật nội dung &amp; ảnh</h2>
              </div>
              <div className={`${uxStyles.cardInner} ${uxStyles.stack}`}>
                <label htmlFor="edit-complaint-note" className={uxStyles.fieldLabel}>
                  <span>Nội dung khiếu nại *</span>
                  <textarea
                    id="edit-complaint-note"
                    className={uxStyles.fieldTextarea}
                    rows={4}
                    maxLength={2000}
                    disabled={busy}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                  />
                </label>

                <button
                  type="button"
                  className={uxStyles.primaryBtn}
                  style={{ width: "100%" }}
                  disabled={busy || uploadingPhotos || noteDraft.trim().length < 3}
                  onClick={() =>
                    void runAction(() =>
                      updateComplaint({
                        complaintId: complaint.id,
                        version: complaint.version,
                        note: noteDraft.trim(),
                      }),
                    )
                  }
                >
                  <Save size={17} aria-hidden="true" />
                  {busy ? "Đang lưu..." : "Lưu ghi chú & báo Kho"}
                </button>

                <div className={`${uxStyles.sectionLine} ${uxStyles.rule}`}>
                  <h3>Ảnh khiếu nại</h3>
                  <small>{complaint.photos.length} ảnh</small>
                </div>

                <div className={uxStyles.proofBox}>
                  <OrderPhotoPicker
                    label="Thêm ảnh khiếu nại (tải lên sẽ tự lưu & báo Kho)"
                    multiple
                    disabled={busy || uploadingPhotos}
                    isUploading={uploadingPhotos}
                    uploadingLabel="Đang nén & tải ảnh..."
                    onFilesSelected={(selected) => void handlePhotoUpload(selected)}
                  >
                    <ViewImageMulti
                      filePaths={complaint.photos.map((p) => p.filePath)}
                      thumbnailPaths={complaint.photos.map((p) => p.thumbnailPath)}
                      photoIds={complaint.photos.map((p) => p.id)}
                      deletePermissions={complaint.photos.map(() => capabilities.canUpdateContent)}
                      onDeletePhoto={handleDeleteComplaintPhoto}
                      onDeleted={() => router.refresh()}
                    />
                  </OrderPhotoPicker>
                </div>
              </div>
            </section>
          )}

          {/* 6. Huỷ phiếu khiếu nại */}
          {activeTask === "cancel" && (
            <section className={uxStyles.card}>
              <div className={uxStyles.cardTitle}>
                <Ban size={19} aria-hidden="true" />
                <h2>Huỷ phiếu khiếu nại {complaint.code}</h2>
              </div>
              <div className={`${uxStyles.cardInner} ${uxStyles.stack}`}>
                {complaint.replacementOrder ? (
                  <div className={`${uxStyles.flag} ${uxStyles.flagDanger}`}>
                    Lưu ý: Huỷ phiếu <strong>{complaint.code}</strong> sẽ{" "}
                    <strong>
                      tự động huỷ luôn đơn {complaint.replacementOrder.orderCode}
                    </strong>{" "}
                    và hiển thị lý do huỷ trên màn hình đơn đó.
                  </div>
                ) : (
                  <div className={`${uxStyles.flag} ${uxStyles.flagWarn}`}>
                    Phiếu khiếu nại <strong>{complaint.code}</strong> sẽ chuyển về Đã huỷ và khoá
                    thao tác xử lý.
                  </div>
                )}

                <label htmlFor="cancel-complaint-reason" className={uxStyles.fieldLabel}>
                  <span>Lý do huỷ *</span>
                  <textarea
                    id="cancel-complaint-reason"
                    className={uxStyles.fieldTextarea}
                    rows={3}
                    maxLength={1000}
                    disabled={busy}
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Nhập lý do huỷ phiếu khiếu nại..."
                  />
                </label>

                <button
                  type="button"
                  className={uxStyles.dangerBtn}
                  style={{ width: "100%" }}
                  disabled={busy || cancelReason.trim().length < 3}
                  onClick={async () => {
                    const ok = await runAction(() =>
                      cancelComplaint({
                        complaintId: complaint.id,
                        version: complaint.version,
                        reason: cancelReason.trim(),
                      }),
                    );
                    if (ok) setCancelReason("");
                  }}
                >
                  <Ban size={17} aria-hidden="true" />
                  {busy ? "Đang huỷ phiếu..." : "Xác nhận huỷ phiếu"}
                </button>
              </div>
            </section>
          )}
        </OrderActionOverlay>
      )}
    </div>
  );
}
