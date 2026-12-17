"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  CreditCard,
  FileText,
  History,
  Package,
  Trash2,
  Truck,
  XCircle,
} from "lucide-react";
import { OrderDelivery, OrderStatus, PhotoType } from "@prisma/client";
import { transitionOrderStatusCommand } from "@/modules/orders/actions";
import { STATUS_COLORS, STATUS_LABELS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import {
  getMissingPreparedRequirements,
  PREPARED_REQUIREMENT_LABELS,
} from "@/modules/orders/domain/preparedRequirements";
import {
  getMissingDeliveryPhotos,
  type DefaultOrderTaskSelection,
  type OrderActionTask,
  type OrderActionTaskId,
} from "@/modules/orders/domain/orderDetailActions";
import { CopyButton } from "@/shared/components/CopyButton";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import { handoff, rememberHandoff } from "../production/ProductionFeedback";
import PhotoUploadSection from "@/shared/components/order/OrderPhotos";
import { DeleteOrder } from "@/shared/components/order/DeleteOrder";
import { DeliveryActions } from "./DeliveryActions";
import { LegacyPaymentActions } from "./LegacyPaymentActions";
import { PaymentOperations } from "./PaymentOperations";
import {
  OrderActionPanelProvider,
  useOrderActionPanel,
  type DeliverySnapshot,
} from "./OrderActionPanelContext";
import { OrderHistoryDrawer } from "./OrderHistoryDrawer";
import { ProductionPanel, type ProductionOnlyAction } from "../production/ProductionPanel";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import styles from "./orderDetailUx.module.css";

type FoundContext = Extract<OrderDetailContextResult, { found: true }>;

const PHOTO_SECTION_TITLES: Record<PhotoType, string> = {
  BEFORE_DELIVERY: "Ảnh trước khi giao (bắt buộc trước Đang giao)",
  AFTER_DELIVERY: "Ảnh sau khi giao (bắt buộc trước Đã giao)",
  RECEIPT: "Ảnh phiếu giao hàng có chữ ký (bắt buộc trước Đã giao)",
  CONFIRM_RECEIPT_PAYMENT: "Ảnh thanh toán nhân viên",
};

function mapTaskToProductionAction(taskId: OrderActionTaskId): ProductionOnlyAction | null {
  switch (taskId) {
    case "cut":
      return "CREATE_CUT_ORDER";
    case "supplier":
      return "CONFIRM_SUPPLIER_ORDER";
    case "pulling":
      return "START_PULLING";
    case "stock":
      return "RECEIPT_AND_CONFIRM";
    case "cutting_start":
      return "START_CUTTING";
    case "cutting_finish":
      return "FINISH_CUTTING";
    default:
      return null;
  }
}

function taskIcon(taskId: OrderActionTaskId) {
  switch (taskId) {
    case "payment_ops":
    case "legacy_payment":
      return <CreditCard size={17} />;
    case "cut":
      return <FileText size={17} />;
    case "photos":
      return <Camera size={17} />;
    case "pulling":
    case "stock":
    case "cutting_start":
    case "cutting_finish":
    case "prepare":
    case "missing":
      return <Package size={17} />;
    case "reopen":
      return <History size={17} />;
    case "rollback":
      return <ArrowLeft size={17} />;
    case "cancel":
      return <XCircle size={17} />;
    case "delete":
      return <Trash2 size={17} />;
    default:
      return <Truck size={17} />;
  }
}

function buildDetailHref(orderId: number, returnTo: string) {
  return returnTo && returnTo !== "/orders"
    ? `/orders/${orderId}?returnTo=${encodeURIComponent(returnTo)}`
    : `/orders/${orderId}`;
}

function buildActionHref(orderId: number, returnTo: string, taskId: OrderActionTaskId) {
  const params = new URLSearchParams();
  params.set("task", taskId);
  if (returnTo && returnTo !== "/orders") {
    params.set("returnTo", returnTo);
  }
  return `/orders/${orderId}/actions?${params.toString()}`;
}

export function OrderActionsWorkspace({ ctx }: { ctx: FoundContext }) {
  const { order } = ctx;
  const serverDeliverySnapshot: DeliverySnapshot = {
    deliveryAddress: order.deliveryAddress?.trim() || null,
    vehicleInfo: order.vehicleInfo?.trim() || null,
    deliveryPersonId: order.deliveryPersonId ?? null,
    dispatchNote: order.dispatchNote?.trim() || null,
  };

  return (
    <OrderActionPanelProvider
      initialVersion={order.version}
      initialDeliverySnapshot={serverDeliverySnapshot}
    >
      <OrderActionsWorkspaceBody ctx={ctx} />
    </OrderActionPanelProvider>
  );
}

function OrderActionsWorkspaceBody({ ctx }: { ctx: FoundContext }) {
  const router = useRouter();
  const { order, returnTo, tasks, defaultTaskSelection, productionPresentation } = ctx;
  const {
    version,
    acceptVersion,
    refresh,
    deliveryIsDirty,
    deliverySnapshot,
  } = useOrderActionPanel();

  const detailHref = buildDetailHref(order.id, returnTo);

  const [userSelectedTaskId, setUserSelectedTaskId] = useState<OrderActionTaskId | null>(null);
  const [note, setNote] = useState("");
  const [acknowledgedStatus, setAcknowledgedStatus] = useState<OrderStatus>(order.orderStatus);
  const [statusConflict, setStatusConflict] = useState<OrderStatus | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [childDirty, setChildDirty] = useState(false);
  const [pendingActionConfirm, setPendingActionConfirm] = useState<{
    title: string;
    description: string;
    variant: "success" | "warning" | "danger";
    confirmText: string;
    toStatus: OrderStatus;
  } | null>(null);
  const [pendingNavDiscard, setPendingNavDiscard] = useState<
    | { kind: "task"; taskId: OrderActionTaskId }
    | { kind: "detail" }
    | null
  >(null);

  const { feedback, setFeedback, clearFeedback } = useFeedback();
  const lastServerStatusRef = useRef(order.orderStatus);
  const statusDirty = note.trim().length > 0;
  const isAnyWorkspaceDirty = statusDirty || childDirty || deliveryIsDirty || uploadingCount > 0;
  const { markDirty, markClean } = useDirtyGuard(refresh);

  useEffect(() => {
    if (isAnyWorkspaceDirty) markDirty();
    else markClean();
  }, [isAnyWorkspaceDirty, markClean, markDirty]);

  // Sync server status changes cleanly without clobbering active draft note
  useEffect(() => {
    if (lastServerStatusRef.current === order.orderStatus) return;
    const timer = window.setTimeout(() => {
      if (statusDirty) {
        setStatusConflict(order.orderStatus);
      } else {
        setAcknowledgedStatus(order.orderStatus);
      }
      lastServerStatusRef.current = order.orderStatus;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [order.orderStatus, statusDirty]);

  const selectionState: DefaultOrderTaskSelection = userSelectedTaskId
    ? tasks.some((t) => t.id === userSelectedTaskId)
      ? { kind: "selected", taskId: userSelectedTaskId }
      : { kind: "unavailable", requestedTask: userSelectedTaskId }
    : defaultTaskSelection;

  const selectedTaskId: OrderActionTaskId | null =
    selectionState.kind === "selected" ? selectionState.taskId : null;

  const handleUploadStateChange = useCallback((uploading: boolean) => {
    setUploadingCount((c) => Math.max(0, c + (uploading ? 1 : -1)));
  }, []);

  const activeTask: OrderActionTask | undefined = selectedTaskId
    ? tasks.find((t) => t.id === selectedTaskId)
    : undefined;

  const switchTaskImmediate = useCallback(
    (nextTaskId: OrderActionTaskId) => {
      setUserSelectedTaskId(nextTaskId);
      setNote("");
      setChildDirty(false);
      clearFeedback();
      const href = buildActionHref(order.id, returnTo, nextTaskId);
      window.history.replaceState(window.history.state, "", href);
    },
    [clearFeedback, order.id, returnTo],
  );

  const requestTaskSwitch = useCallback(
    (nextTaskId: OrderActionTaskId) => {
      if (nextTaskId === selectedTaskId) return;
      if (isAnyWorkspaceDirty) {
        setPendingNavDiscard({ kind: "task", taskId: nextTaskId });
        return;
      }
      switchTaskImmediate(nextTaskId);
    },
    [isAnyWorkspaceDirty, selectedTaskId, switchTaskImmediate],
  );

  const requestReturnToDetail = useCallback(() => {
    if (isAnyWorkspaceDirty) {
      setPendingNavDiscard({ kind: "detail" });
      return;
    }
    markClean();
    router.push(detailHref);
  }, [detailHref, isAnyWorkspaceDirty, markClean, router]);

  async function executeStatusTransition(toStatus: OrderStatus, skipNote = false) {
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const result = await transitionOrderStatusCommand({
        orderId: order.id,
        version,
        expectedOrderStatus: acknowledgedStatus,
        toStatus,
        note: skipNote ? undefined : note.trim() || undefined,
      });
      if (!result.success) {
        setFeedback({ type: "error", text: result.error.message });
        refresh();
        return;
      }
      acceptVersion(result.data.version);
      if (toStatus === OrderStatus.NO_STOCK && acknowledgedStatus === OrderStatus.CREATED) {
        rememberHandoff(order.id, handoff.MARK_NO_STOCK);
      }
      setAcknowledgedStatus(toStatus);
      setNote("");
      setStatusConflict(null);
      markClean();
      router.replace(detailHref);
      router.refresh();
    } catch (error) {
      setFeedback({
        type: "error",
        text: error instanceof Error ? error.message : "Không thể cập nhật trạng thái đơn hàng.",
      });
      refresh();
    } finally {
      setIsSubmitting(false);
    }
  }

  function handlePrimaryStatusSubmit(task: OrderActionTask) {
    if (uploadingCount > 0) {
      setFeedback({ type: "error", text: "Ảnh đang được tải lên. Vui lòng đợi hoàn tất." });
      return;
    }
    if (task.id === "start") {
      if (deliveryIsDirty) {
        setFeedback({ type: "error", text: "Hãy lưu thông tin điều phối trước khi bắt đầu giao." });
        return;
      }
      void executeStatusTransition(OrderStatus.DELIVERING);
      return;
    }
    if (task.id === "pickup") {
      // S05: Khách tự lấy không thêm hộp xác nhận thứ hai.
      void executeStatusTransition(OrderStatus.DELIVERED);
      return;
    }
    if (task.id === "finish") {
      setPendingActionConfirm({
        title: "Hoàn tất giao hàng?",
        description: `${order.orderCode} · ${order.customerName}. Xác nhận đơn hàng đã giao thành công?`,
        variant: "success",
        confirmText: "Xác nhận đã giao",
        toStatus: OrderStatus.DELIVERED,
      });
      return;
    }
    if (task.id === "prepare") {
      const toStatus =
        order.orderStatus === OrderStatus.CREATED ? OrderStatus.PREPARING : OrderStatus.PREPARED;
      void executeStatusTransition(toStatus);
      return;
    }
    if (task.id === "rollback") {
      setPendingActionConfirm({
        title: `${task.label}?`,
        description: `${order.orderCode} · Trả đơn về ${
          productionPresentation.cutStage === "CUT" ? "Đã cắt" : "Đã soạn"
        } để điều phối lại.`,
        variant: "warning",
        confirmText: "Xác nhận quay về",
        toStatus: OrderStatus.PREPARED,
      });
      return;
    }
    if (task.id === "cancel") {
      setPendingActionConfirm({
        title: "Hủy đơn hàng?",
        description: `${order.orderCode} · ${order.customerName}. Đơn vẫn được giữ trong hệ thống; yêu cầu thanh toán đang hoạt động sẽ bị đóng.`,
        variant: "danger",
        confirmText: "Xác nhận hủy đơn",
        toStatus: OrderStatus.CANCELLED,
      });
      return;
    }
    if (task.id === "reopen") {
      setPendingActionConfirm({
        title: "Mở lại đơn hàng?",
        description: `${order.orderCode} · Đơn sẽ về Đã tạo đơn. Thanh toán tiền mặt/đã trả giữ nguyên; trạng thái khác về Chưa thanh toán.`,
        variant: "warning",
        confirmText: "Xác nhận mở lại",
        toStatus: OrderStatus.CREATED,
      });
      return;
    }
    if (task.id === "missing") {
      if (task.missingSource === "production_mark_no_stock") {
        void executeStatusTransition(OrderStatus.NO_STOCK, true);
      } else {
        setPendingActionConfirm({
          title: "Ghi nhận thiếu hàng?",
          description: `${order.orderCode} · Đổi sang Chưa có hàng. Nếu có lượt sản xuất đang mở, lượt đó sẽ đóng.`,
          variant: "warning",
          confirmText: "Xác nhận thiếu hàng",
          toStatus: OrderStatus.NO_STOCK,
        });
      }
    }
  }

  // Live readiness evaluation for start / pickup / finish using live deliverySnapshot & saved photos (X5)
  const savedPhotoTypes = order.photos.map((p) => p.photoType);
  const liveMissingDelivery =
    activeTask?.id === "start" || activeTask?.id === "pickup"
      ? getMissingPreparedRequirements(order.orderDelivery, deliverySnapshot)
      : [];
  const liveMissingPhotos =
    activeTask && (activeTask.id === "start" || activeTask.id === "pickup" || activeTask.id === "finish")
      ? getMissingDeliveryPhotos(activeTask.id, order.orderDelivery, savedPhotoTypes)
      : [];

  const statusLabel = productionPresentation.statusLabel ?? STATUS_LABELS[order.orderStatus];
  const deliverySubtitle =
    order.orderDelivery === OrderDelivery.SELF_PICKUP
      ? "Khách tự lấy"
      : order.deliveryAddress || "Chưa có địa chỉ giao";

  const showFooterSubmit =
    activeTask &&
    ["start", "pickup", "finish", "prepare", "rollback", "cancel", "reopen", "missing"].includes(
      activeTask.id,
    );

  const primarySubmitBlocked =
    !activeTask ||
    isSubmitting ||
    statusConflict !== null ||
    uploadingCount > 0 ||
    (activeTask.id === "start" && (deliveryIsDirty || liveMissingDelivery.length > 0 || liveMissingPhotos.length > 0)) ||
    (activeTask.id === "pickup" && (deliveryIsDirty || liveMissingDelivery.length > 0 || liveMissingPhotos.length > 0)) ||
    (activeTask.id === "finish" && liveMissingPhotos.length > 0);

  const primaryButtonLabel = (() => {
    if (!activeTask) return "";
    if (isSubmitting) return "Đang xử lý...";
    if (activeTask.id === "finish" || activeTask.id === "pickup") return "Xác nhận đã giao";
    return activeTask.label;
  })();

  const renderTaskPanelBody = (task: OrderActionTask) => {
    if (task.id === "dispatch" || task.id === "vehicle") {
      return (
        <div className={styles.stack}>
          <DeliveryActions
            orderId={order.id}
            orderDelivery={order.orderDelivery}
            currentStatus={order.orderStatus}
            shippers={ctx.shippers}
            vehicleOptions={ctx.vehicleOptions}
            capabilities={ctx.deliveryCapabilities}
            initialAddress={order.deliveryAddress}
            initialVehicle={order.vehicleInfo}
            initialShipperId={order.deliveryPersonId}
            initialDispatchNote={order.dispatchNote}
            vehicleOnly={task.id === "vehicle"}
            onDirtyChange={setChildDirty}
          />
          <p className={styles.flag}>
            Lưu thông tin không tự chuyển trạng thái đơn.
            {order.orderStatus === OrderStatus.DELIVERING
              ? " Đang giao nên không thể đổi người phụ trách."
              : ""}
          </p>
        </div>
      );
    }

    if (task.id === "start" || task.id === "pickup" || task.id === "finish") {
      const requiredTypes = task.requiredPhotoTypes;
      const doneCount = requiredTypes.length - liveMissingPhotos.length;
      const pct = requiredTypes.length > 0 ? Math.round((100 * doneCount) / requiredTypes.length) : 100;
      return (
        <div className={styles.stack}>
          <p className={styles.heroSub} style={{ marginTop: 0 }}>
            {task.id === "finish"
              ? "Đối chiếu ảnh sau giao và phiếu có chữ ký trước khi xác nhận đã giao."
              : task.id === "start"
                ? "Kiểm tra thông tin đã lưu và tải ảnh trước khi rời kho."
                : "Khách tự lấy tại kho. Chỉ cần ảnh sau bàn giao, không yêu cầu xe hay phiếu."}
          </p>

          {task.id === "start" && (
            <div className={styles.flag}>
              <strong>
                {order.deliveryPerson?.name || (deliverySnapshot.deliveryPersonId ? "Đã gán người giao" : "Chưa gán người giao")}
                {" · "}
                {deliverySnapshot.vehicleInfo || "Chưa chọn xe"}
              </strong>
              <p>{deliverySnapshot.deliveryAddress || "Chưa có địa chỉ giao hàng"}</p>
            </div>
          )}

          {liveMissingDelivery.length > 0 && (
            <div className={`${styles.flag} ${styles.flagWarn}`}>
              <strong>
                Chưa đủ điều kiện giao hàng:{" "}
                {liveMissingDelivery.map((r) => PREPARED_REQUIREMENT_LABELS[r]).join(", ")}.
              </strong>
              <p>
                {task.remediationTaskId ? (
                  <button
                    type="button"
                    className={styles.plainBtn}
                    style={{ paddingInline: 0 }}
                    onClick={() => requestTaskSwitch(task.remediationTaskId!)}
                  >
                    Mở Điều phối giao hàng để bổ sung →
                  </button>
                ) : (
                  "Liên hệ điều phối để bổ sung thông tin còn thiếu."
                )}
              </p>
            </div>
          )}

          <div className={styles.sectionLine}>
            <h3>Ảnh minh chứng</h3>
            <small style={{ color: liveMissingPhotos.length === 0 ? "#087459" : "#854807", fontWeight: 700 }}>
              {doneCount}/{requiredTypes.length} đã đủ
            </small>
          </div>
          <div
            style={{
              height: 6,
              borderRadius: 6,
              background: "#e2eaf3",
              overflow: "hidden",
            }}
          >
            <div style={{ width: `${pct}%`, height: "100%", background: "#07816c" }} />
          </div>

          {requiredTypes.map((photoType) => (
            <div key={photoType} className={styles.proofBox}>
              <PhotoUploadSection
                orderId={order.id}
                photoType={photoType}
                label={PHOTO_SECTION_TITLES[photoType]}
                existingPhotos={ctx.photosByType[photoType]}
                onUploadingChange={handleUploadStateChange}
              />
            </div>
          ))}

          <label style={{ display: "grid", gap: 6, fontWeight: 600, fontSize: 14 }}>
            <span>Ghi chú cập nhật (không bắt buộc)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              rows={2}
              placeholder="Nhập ghi chú..."
              disabled={isSubmitting}
              style={{
                width: "100%",
                padding: 11,
                borderRadius: 10,
                border: "1px solid #c8d5e1",
                fontSize: 16,
              }}
            />
          </label>

          <div
            className={`${styles.flag} ${
              liveMissingPhotos.length > 0 || liveMissingDelivery.length > 0 || uploadingCount > 0
                ? styles.flagWarn
                : styles.flagGood
            }`}
          >
            {uploadingCount > 0
              ? "Ảnh đang được tải lên và xác nhận trên máy chủ..."
              : liveMissingDelivery.length > 0
                ? "Cần hoàn tất thông tin điều phối trước khi xác nhận."
                : liveMissingPhotos.length > 0
                  ? "Cần tải đủ ảnh minh chứng bắt buộc mới có thể xác nhận."
                  : "Đã đủ điều kiện và minh chứng. Kiểm tra lại trước khi xác nhận."}
          </div>
        </div>
      );
    }

    if (task.id === "photos") {
      const types: PhotoType[] = [
        ...(ctx.photoUploadCapabilities.canUploadBefore ? [PhotoType.BEFORE_DELIVERY] : []),
        ...(ctx.photoUploadCapabilities.canUploadAfter ? [PhotoType.AFTER_DELIVERY] : []),
        ...(ctx.photoUploadCapabilities.canUploadReceipt ? [PhotoType.RECEIPT] : []),
      ];
      return (
        <div className={styles.stack}>
          <div className={styles.flag}>
            {order.orderStatus === OrderStatus.DELIVERED
              ? "Đơn đã giao. Thêm hoặc xóa ảnh không mở lại trạng thái đơn."
              : "Tải lên hoặc kiểm tra ảnh giao hàng được phép."}
          </div>
          {types.map((photoType) => (
            <div key={photoType} className={styles.proofBox}>
              <PhotoUploadSection
                orderId={order.id}
                photoType={photoType}
                label={PHOTO_SECTION_TITLES[photoType]}
                existingPhotos={ctx.photosByType[photoType]}
                onUploadingChange={handleUploadStateChange}
              />
            </div>
          ))}
          <div>
            <button type="button" className={styles.primaryBtn} onClick={requestReturnToDetail}>
              Xong
            </button>
          </div>
        </div>
      );
    }

    if (
      task.id === "cut" ||
      task.id === "supplier" ||
      task.id === "pulling" ||
      task.id === "stock" ||
      task.id === "cutting_start" ||
      task.id === "cutting_finish"
    ) {
      const onlyAction = mapTaskToProductionAction(task.id);
      if (!onlyAction) return null;
      return (
        <ProductionPanel
          detail={ctx.productionDetail}
          canMarkNoStock={ctx.canMarkNoStock}
          orderId={order.id}
          orderVersion={order.version}
          supplierCatalog={ctx.supplierCatalog}
          onlyAction={onlyAction}
          onDirtyChange={setChildDirty}
          onCompleted={(message) => {
            rememberHandoff(order.id, message);
            markClean();
            router.replace(detailHref);
            router.refresh();
          }}
        />
      );
    }

    if (task.id === "payment_ops") {
      if (ctx.paymentLoadError || !ctx.paymentOperations) {
        return (
          <div className={styles.stack}>
            <div className={`${styles.flag} ${styles.flagDanger}`} role="alert">
              Không thể tải dữ liệu thanh toán chuyển khoản. Hệ thống không tự chuyển sang thanh toán thủ công.
            </div>
            <div>
              <button type="button" className={styles.secondaryBtn} onClick={() => router.refresh()}>
                Thử tải lại
              </button>
            </div>
          </div>
        );
      }
      return (
        <PaymentOperations
          data={ctx.paymentOperations}
          legacyPaymentPhotos={ctx.photosByType[PhotoType.CONFIRM_RECEIPT_PAYMENT]}
          onDirtyChange={setChildDirty}
          onCompleted={() => {
            markClean();
            router.replace(detailHref);
            router.refresh();
          }}
        />
      );
    }

    if (task.id === "legacy_payment") {
      return (
        <LegacyPaymentActions
          orderId={order.id}
          createById={order.createdById}
          actorId={ctx.actorId}
          currentPaymentStatus={order.paymentStatus}
          canUpdate={ctx.paymentCapabilities.canUpdate}
          canApprove={ctx.paymentCapabilities.canApprove}
          photos={ctx.photosWithCapabilities}
          onDirtyChange={setChildDirty}
          onSuccess={() => {
            markClean();
            router.replace(detailHref);
            router.refresh();
          }}
        />
      );
    }

    if (task.id === "delete") {
      return (
        <div className={styles.stack}>
          <div className={`${styles.flag} ${styles.flagDanger}`}>
            <strong>Vùng nguy hiểm · Xóa vĩnh viễn đơn {order.orderCode}</strong>
            <p>
              Xóa khác với hủy đơn. Hệ thống sẽ chặn xóa nếu đơn đã có phân bổ tài chính, bằng chứng, hồ sơ rà soát hoặc yêu cầu nhà cung cấp đang hoạt động.
            </p>
          </div>
          <div>
            <DeleteOrder orderId={order.id} version={order.version} />
          </div>
        </div>
      );
    }

    // prepare, rollback, cancel, reopen, missing
    const isRisky = task.riskLevel === "risky";
    const guidance = (() => {
      if (task.id === "prepare") {
        return order.orderStatus === OrderStatus.CREATED
          ? "Đơn sẽ chuyển sang Đang soạn."
          : "Xác nhận hoàn tất soạn hàng trước khi điều phối giao.";
      }
      if (task.id === "rollback") {
        return `Trả đơn về ${
          productionPresentation.cutStage === "CUT" ? "Đã cắt" : "Đã soạn"
        } để điều phối lại. Không đánh dấu đã giao.`;
      }
      if (task.id === "cancel") {
        return "Hủy khác với xóa. Đơn vẫn còn trong hệ thống; yêu cầu thanh toán đang hoạt động sẽ được đóng.";
      }
      if (task.id === "reopen") {
        return "Đơn về Đã tạo đơn. Thanh toán tiền mặt hoặc đã trả được giữ nguyên; các trạng thái khác về Chưa thanh toán và có thể tạo lại yêu cầu chuyển khoản nếu có tổng tiền.";
      }
      if (task.id === "missing") {
        return task.missingSource === "production_mark_no_stock"
          ? "Mở lượt xử lý thiếu hàng. Người tạo đơn sẽ lập lệnh cắt."
          : "Đổi sang Chưa có hàng. Nếu có lượt sản xuất đang mở, lượt đó sẽ đóng.";
      }
      return "";
    })();

    const hideNoteForF01 = task.id === "missing" && task.missingSource === "production_mark_no_stock";

    return (
      <div className={styles.stack}>
        <p className={`${styles.flag} ${isRisky ? styles.flagWarn : ""}`}>{guidance}</p>
        {!hideNoteForF01 && (
          <label style={{ display: "grid", gap: 6, fontWeight: 600, fontSize: 14 }}>
            <span>Ghi chú cập nhật (không bắt buộc)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Nhập ghi chú..."
              disabled={isSubmitting}
              style={{
                width: "100%",
                padding: 11,
                borderRadius: 10,
                border: "1px solid #c8d5e1",
                fontSize: 16,
              }}
            />
          </label>
        )}
      </div>
    );
  };

  return (
    <div className={styles.shell}>
      <div className={styles.wrap}>
        {/* Dialogs */}
        {statusConflict && (
          <ConfirmDialog
            isOpen
            variant="warning"
            title="Có cập nhật mới"
            description="Trạng thái đơn vừa thay đổi trên máy chủ. Bạn muốn nhận trạng thái mới hay giữ ghi chú đang nhập?"
            confirmText="Chấp nhận thay đổi"
            cancelText="Tiếp tục chỉnh sửa"
            onConfirm={() => {
              setAcknowledgedStatus(statusConflict);
              setNote("");
              setStatusConflict(null);
            }}
            onCancel={() => {
              setAcknowledgedStatus(statusConflict);
              setStatusConflict(null);
            }}
          />
        )}

        {pendingActionConfirm && (
          <ConfirmDialog
            isOpen
            variant={pendingActionConfirm.variant}
            badge={`Đơn hàng ${order.orderCode}`}
            title={pendingActionConfirm.title}
            description={pendingActionConfirm.description}
            note={note.trim() || undefined}
            confirmText={isSubmitting ? "Đang xử lý..." : pendingActionConfirm.confirmText}
            cancelText="Quay lại"
            isSubmitting={isSubmitting}
            onCancel={() => setPendingActionConfirm(null)}
            onConfirm={() => {
              const target = pendingActionConfirm.toStatus;
              setPendingActionConfirm(null);
              void executeStatusTransition(target);
            }}
          />
        )}

        {pendingNavDiscard && (
          <ConfirmDialog
            isOpen
            variant="warning"
            title="Bỏ thay đổi?"
            description="Dữ liệu đang chỉnh sửa hoặc ảnh đang tải chưa hoàn tất."
            confirmText="Bỏ thay đổi"
            cancelText="Tiếp tục sửa"
            onCancel={() => setPendingNavDiscard(null)}
            onConfirm={() => {
              const next = pendingNavDiscard;
              setPendingNavDiscard(null);
              setNote("");
              setChildDirty(false);
              markClean();
              if (next.kind === "detail") {
                router.push(detailHref);
              } else {
                switchTaskImmediate(next.taskId);
              }
            }}
          />
        )}

        {/* Crumb row */}
        <nav className={styles.crumb} aria-label="Điều hướng xử lý đơn">
          <button
            type="button"
            className={`${styles.plainBtn} ${styles.crumbBack}`}
            onClick={requestReturnToDetail}
          >
            <ArrowLeft size={16} />
            <span>Chi tiết đơn</span>
          </button>
          <OrderHistoryDrawer
            orderCode={order.orderCode}
            createdAt={order.createdAt}
            statusLogs={order.statusLogs}
            statusLabels={productionPresentation.logLabels}
            productionEvents={ctx.productionHistory ?? ctx.productionEvents}
          />
        </nav>

        {/* Hero */}
        <header className={styles.hero}>
          <div className={styles.heroMain}>
            <div className={styles.heroTitleRow}>
              <span className={styles.bh}>
                <h1>{order.orderCode}</h1>
                <CopyButton
                  text={order.orderCode}
                  title={`Sao chép mã ${order.orderCode}`}
                  ariaLabel={`Sao chép mã ${order.orderCode}`}
                  className={styles.copyBtn}
                />
              </span>
              <span
                className={styles.pill}
                style={{
                  backgroundColor: STATUS_COLORS[order.orderStatus],
                  color: STATUS_TEXT_COLORS[order.orderStatus],
                }}
              >
                {statusLabel}
              </span>
            </div>
            <p className={styles.heroSub}>
              {order.customerName} · {deliverySubtitle}
            </p>
          </div>
        </header>

        <ActionFeedback value={feedback} onDismiss={clearFeedback} />

        {/* Empty / Unavailable / Risky-only / Active Workspace */}
        {tasks.length === 0 ? (
          <section className={styles.card}>
            <div className={`${styles.cardInner} ${styles.stack}`}>
              <p className={styles.flag}>
                Tài khoản của bạn hiện không có thao tác khả dụng cho đơn hàng ở trạng thái này.
              </p>
              <div>
                <Link href={detailHref} className={styles.primaryBtn} prefetch={false}>
                  Về chi tiết đơn
                </Link>
              </div>
            </div>
          </section>
        ) : (
          <div className={styles.gridWork}>
            {/* Left Rail (Desktop) */}
            <aside className={`${styles.card} ${styles.sideRail}`} aria-label="Thao tác khả dụng">
              <div className={styles.railInner}>
                <small className={styles.kicker}>THAO TÁC KHẢ DỤNG</small>
                {tasks.map((t) => {
                  const isOn = activeTask?.id === t.id;
                  const isDanger = t.id === "cancel" || t.id === "delete";
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className={`${styles.railBtn} ${isOn ? styles.railBtnOn : ""} ${
                        isDanger ? styles.railBtnDanger : ""
                      }`}
                      aria-current={isOn ? "step" : undefined}
                      onClick={() => requestTaskSwitch(t.id)}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                        {taskIcon(t.id)}
                        <span>{t.label}</span>
                      </span>
                      {t.blocked && <span className={styles.railDot}>Thiếu</span>}
                    </button>
                  );
                })}

                <div className={`${styles.rule} ${styles.stack}`} style={{ marginTop: 10 }}>
                  <div className={styles.field}>
                    <small>Khách hàng</small>
                    <strong>{order.customerName}</strong>
                  </div>
                  <div className={styles.field}>
                    <small>Nhận hàng</small>
                    <strong>{deliverySubtitle}</strong>
                  </div>
                  <div className={styles.field}>
                    <small>Phụ trách</small>
                    <strong>{order.deliveryPerson?.name || "Chưa gán"}</strong>
                  </div>
                </div>
              </div>
            </aside>

            {/* Right Active Task Area */}
            <div>
              {/* Mobile selector */}
              {(tasks.length > 1 || selectionState.kind !== "selected") && (
                <div className={styles.mobileChoiceWrap}>
                  <select
                    aria-label="Chọn thao tác"
                    className={styles.mobileChoiceSelect}
                    value={activeTask?.id ?? ""}
                    onChange={(event) => {
                      const val = event.target.value as OrderActionTaskId;
                      if (val) requestTaskSwitch(val);
                    }}
                  >
                    {!activeTask && <option value="">— Chọn thao tác —</option>}
                    {tasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                        {t.blocked ? " (cần bổ sung)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectionState.kind === "unavailable" && !activeTask && (
                <section className={styles.card}>
                  <div className={`${styles.cardInner} ${styles.stack}`}>
                    <div className={`${styles.flag} ${styles.flagWarn}`} role="alert">
                      <strong>Thao tác không còn khả dụng.</strong>
                      <p>Vui lòng chọn một thao tác hợp lệ trong danh sách hoặc quay về chi tiết đơn.</p>
                    </div>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      {tasks.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={() => requestTaskSwitch(t.id)}
                        >
                          {taskIcon(t.id)}
                          <span>{t.label}</span>
                        </button>
                      ))}
                      <Link href={detailHref} className={styles.plainBtn} prefetch={false}>
                        Về chi tiết đơn
                      </Link>
                    </div>
                  </div>
                </section>
              )}

              {selectionState.kind === "choose_risky" && !activeTask && (
                <section className={styles.card}>
                  <div className={styles.cardTitle}>
                    <AlertTriangle size={20} />
                    <h2>Chọn thao tác</h2>
                  </div>
                  <div className={`${styles.cardInner} ${styles.stack}`}>
                    <p className={styles.flag}>
                      Chỉ còn các thao tác có tác động lớn. Chọn một thao tác bên dưới nếu bạn muốn tiếp tục.
                    </p>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      {tasks.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className={t.id === "cancel" || t.id === "delete" ? styles.dangerBtn : styles.secondaryBtn}
                          onClick={() => requestTaskSwitch(t.id)}
                        >
                          {taskIcon(t.id)}
                          <span>{t.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              )}

              {activeTask && (
                <section className={styles.card} aria-labelledby="active-task-heading">
                  <div className={styles.cardTitle}>
                    {taskIcon(activeTask.id)}
                    <h2 id="active-task-heading">{activeTask.label}</h2>
                    {activeTask.blocked && (
                      <span
                        className={styles.railDot}
                        style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 4 }}
                      >
                        Chưa đủ điều kiện
                      </span>
                    )}
                    {!activeTask.blocked &&
                      (activeTask.id === "start" || activeTask.id === "finish" || activeTask.id === "pickup") && (
                        <span
                          style={{
                            marginLeft: "auto",
                            color: "#087459",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            fontSize: 13,
                            fontWeight: 700,
                          }}
                        >
                          <CheckCircle2 size={15} />
                          Sẵn sàng
                        </span>
                      )}
                  </div>
                  <div className={styles.cardInner}>{renderTaskPanelBody(activeTask)}</div>
                </section>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Footer sticky cho các thao tác chuyển trạng thái chính */}
      {showFooterSubmit && activeTask && (
        <footer className={styles.foot}>
          <div className={styles.footRow}>
            <button
              type="button"
              className={`${styles.plainBtn} ${styles.desktopOnly}`}
              onClick={requestReturnToDetail}
            >
              <ArrowLeft size={16} />
              <span>Quay lại</span>
            </button>
            <span className={`${styles.footSub} ${styles.desktopOnly}`}>
              {order.orderCode} · {statusLabel}
            </span>
            <button
              type="button"
              className={activeTask.id === "cancel" ? styles.dangerBtn : styles.primaryBtn}
              disabled={primarySubmitBlocked}
              onClick={() => handlePrimaryStatusSubmit(activeTask)}
            >
              {primaryButtonLabel}
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
