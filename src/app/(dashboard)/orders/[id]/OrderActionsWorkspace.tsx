"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { OrderStatus } from "@prisma/client";
import { transitionOrderStatusCommand } from "@/modules/orders/actions";
import { getMissingPreparedRequirements } from "@/modules/orders/domain/preparedRequirements";
import {
  getMissingDeliveryPhotos,
  type DefaultOrderTaskSelection,
  type OrderActionTask,
  type OrderActionTaskId,
} from "@/modules/orders/domain/orderDetailActions";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import { handoff, rememberHandoff } from "../production/ProductionFeedback";
import {
  OrderActionPanelProvider,
  useOrderActionPanel,
  type DeliverySnapshot,
} from "./OrderActionPanelContext";
import { OrderActionDialogs } from "./order-component/OrderActionDialogs";
import {
  ChooseRiskyTaskCard,
  MutationReadbackAlert,
  NoTasksCard,
  UnavailableTaskCard,
} from "./order-component/OrderActionEmptyStates";
import { OrderActionFooter } from "./order-component/OrderActionFooter";
import {
  taskIcon,
  type FoundContext,
  type PendingActionConfirm,
  type PendingNavDiscard,
} from "./order-component/orderActionShared";
import { OrderTaskPanelBody } from "./order-component/OrderTaskPanelBody";
import styles from "./orderDetailUx.module.css";

type WorkspaceProps = {
  ctx: FoundContext;
  detailHref: string;
  requestExitRef: RefObject<((href: string) => void) | null>;
  onExitToDetail?: () => void;
};

export function OrderActionsWorkspace({ ctx, detailHref, requestExitRef, onExitToDetail }: WorkspaceProps) {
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
      <OrderActionsWorkspaceBody
        ctx={ctx}
        detailHref={detailHref}
        requestExitRef={requestExitRef}
        onExitToDetail={onExitToDetail}
      />
    </OrderActionPanelProvider>
  );
}

function OrderActionsWorkspaceBody({ ctx, detailHref, requestExitRef, onExitToDetail }: WorkspaceProps) {
  const router = useRouter();
  const { order, returnTo, tasks, defaultTaskSelection, productionPresentation } = ctx;
  const {
    version,
    acceptVersion,
    refresh,
    deliveryIsDirty,
    deliverySnapshot,
  } = useOrderActionPanel();

  const workspaceBackHref = ctx.fromDashboard ? returnTo : detailHref;
  const exactVersion = ctx.fromDashboard || /^\/tasks(?:[?#]|$)/.test(returnTo);

  const [userSelectedTaskId, setUserSelectedTaskId] = useState<OrderActionTaskId | null>(null);
  const [note, setNote] = useState("");
  const [needsMutationReadback, setNeedsMutationReadback] = useState(false);
  const [acknowledgedStatus, setAcknowledgedStatus] = useState<OrderStatus>(order.orderStatus);
  const [statusConflict, setStatusConflict] = useState<OrderStatus | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadingInputs, setUploadingInputs] = useState<Set<string>>(() => new Set());
  const uploadingCount = uploadingInputs.size;
  const [childDirty, setChildDirty] = useState(false);
  const [pendingActionConfirm, setPendingActionConfirm] = useState<PendingActionConfirm | null>(null);
  const [pendingNavDiscard, setPendingNavDiscard] = useState<PendingNavDiscard | null>(null);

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

  const handleUploadStateChange = useCallback((uploading: boolean, inputId: string) => {
    setUploadingInputs((current) => {
      if (current.has(inputId) === uploading) return current;
      const next = new Set(current);
      if (uploading) next.add(inputId);
      else next.delete(inputId);
      return next;
    });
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
    },
    [clearFeedback],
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

  const navigateExit = useCallback((href: string) => {
    if (href === detailHref && onExitToDetail) {
      onExitToDetail();
      return;
    }
    router.push(href);
  }, [detailHref, onExitToDetail, router]);

  const requestExit = useCallback((href: string) => {
    if (isSubmitting) return;
    if (isAnyWorkspaceDirty) {
      setPendingNavDiscard({ kind: "exit", href });
      return;
    }
    markClean();
    navigateExit(href);
  }, [isAnyWorkspaceDirty, isSubmitting, markClean, navigateExit]);

  useEffect(() => {
    requestExitRef.current = requestExit;
    return () => { requestExitRef.current = null; };
  }, [requestExitRef, requestExit]);

  function finishAction() {
    onExitToDetail?.();
    router.replace(detailHref);
  }

  function handleCompleteAction(nextVersion?: number) {
    if (typeof nextVersion === "number") {
      acceptVersion(nextVersion);
    }
    markClean();
    finishAction();
    router.refresh();
  }

  async function executeStatusTransition(toStatus: OrderStatus, skipNote = false) {
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const result = await transitionOrderStatusCommand({
        orderId: order.id,
        version,
        expectedOrderStatus: exactVersion ? undefined : acknowledgedStatus,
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
      finishAction();
      router.refresh();
    } catch {
      // Missing a response does not mean the status change was rolled back.
      setNeedsMutationReadback(true);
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
    if (task.id === "prepare") {
      const toStatus =
        order.orderStatus === OrderStatus.CREATED || order.orderStatus === OrderStatus.STOCK_READY
          ? OrderStatus.PREPARING
          : OrderStatus.PREPARED;
      void executeStatusTransition(toStatus);
      return;
    }
    if (task.id === "rollback") {
      setPendingActionConfirm({
        title: "Huỷ giao hàng?",
        description: `${order.orderCode} · Trả đơn về Đã soạn để điều phối lại.`,
        variant: "warning",
        confirmText: "Xác nhận huỷ giao",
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
        description: `${order.orderCode} · Đơn sẽ về Đã tạo. Thanh toán tiền mặt/đã trả giữ nguyên; trạng thái khác về Chưa thanh toán.`,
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
          description: `${order.orderCode} · Đổi sang Chưa có hàng. Khi Sales lập lệnh cắt tiếp theo sẽ tính sang đợt mới.`,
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

  const showFooterSubmit =
    activeTask &&
    ["start", "pickup", "prepare", "rollback", "cancel", "reopen", "missing"].includes(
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

  if (needsMutationReadback) {
    return <MutationReadbackAlert />;
  }

  return (
    <>
      <OrderActionDialogs
        orderCode={order.orderCode}
        note={note}
        isSubmitting={isSubmitting}
        statusConflict={statusConflict}
        pendingActionConfirm={pendingActionConfirm}
        pendingNavDiscard={pendingNavDiscard}
        onAcceptStatusConflict={(status) => {
          setAcknowledgedStatus(status);
          setNote("");
          setStatusConflict(null);
        }}
        onKeepEditingStatusConflict={(status) => {
          setAcknowledgedStatus(status);
          setStatusConflict(null);
        }}
        onCancelActionConfirm={() => setPendingActionConfirm(null)}
        onConfirmAction={(target) => {
          setPendingActionConfirm(null);
          void executeStatusTransition(target);
        }}
        onCancelNavDiscard={() => setPendingNavDiscard(null)}
        onConfirmNavDiscard={(next) => {
          setPendingNavDiscard(null);
          setNote("");
          setChildDirty(false);
          markClean();
          if (next.kind === "exit") {
            navigateExit(next.href);
          } else {
            switchTaskImmediate(next.taskId);
          }
        }}
      />

      <ActionFeedback value={feedback} onDismiss={clearFeedback} />

      {tasks.length === 0 ? (
        <NoTasksCard onBack={() => requestExit(workspaceBackHref)} />
      ) : (
        <div className={styles.gridWork}>
          <div>
            {selectionState.kind === "unavailable" && !activeTask && (
              <UnavailableTaskCard onBack={() => requestExit(workspaceBackHref)} />
            )}

            {selectionState.kind === "choose_risky" && !activeTask && (
              <ChooseRiskyTaskCard tasks={tasks} onSelectTask={requestTaskSwitch} />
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
                <div className={styles.cardInner}>
                  <OrderTaskPanelBody
                    ctx={ctx}
                    task={activeTask}
                    version={version}
                    exactVersion={exactVersion}
                    workspaceBackHref={workspaceBackHref}
                    deliverySnapshot={deliverySnapshot}
                    liveMissingDelivery={liveMissingDelivery}
                    liveMissingPhotos={liveMissingPhotos}
                    uploadingCount={uploadingCount}
                    note={note}
                    isSubmitting={isSubmitting}
                    statusConflictExists={statusConflict !== null}
                    onNoteChange={setNote}
                    onUploadStateChange={handleUploadStateChange}
                    onChildDirtyChange={setChildDirty}
                    onSwitchTask={requestTaskSwitch}
                    onRequestExit={requestExit}
                    onExitToDetail={() => {
                      markClean();
                      navigateExit(detailHref);
                    }}
                    onCompleteAction={handleCompleteAction}
                    onSavedDeliverySuccess={() => {
                      markClean();
                      finishAction();
                    }}
                    onUncertainSave={() => setNeedsMutationReadback(true)}
                    onRefresh={() => router.refresh()}
                  />
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {showFooterSubmit && activeTask && (
        <OrderActionFooter
          activeTask={activeTask}
          label={primaryButtonLabel}
          disabled={primarySubmitBlocked}
          onSubmit={handlePrimaryStatusSubmit}
        />
      )}
    </>
  );
}
