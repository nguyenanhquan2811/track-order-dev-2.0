"use client";

import { PhotoType } from "@prisma/client";
import type { OrderActionTask, OrderActionTaskId } from "@/modules/orders/domain/orderDetailActions";
import type { getMissingPreparedRequirements } from "@/modules/orders/domain/preparedRequirements";
import { rememberHandoff } from "../../production/ProductionFeedback";
import { ProductionPanel } from "../../production/ProductionPanel";
import { LegacyPaymentActions } from "../LegacyPaymentActions";
import { PaymentOperations } from "../PaymentOperations";
import type { DeliverySnapshot } from "../OrderActionPanelContext";
import { mapTaskToProductionAction, type FoundContext } from "./orderActionShared";
import {
  DispatchOrVehiclePanel,
  FinishEpodPanel,
  PhotosOnlyPanel,
  StartOrPickupPanel,
} from "./OrderDeliveryTaskPanel";
import { CheckStockPanel, DeleteOrderPanel, StatusNotePanel } from "./OrderStatusNotePanel";
import { CreateComplaintTaskPanel } from "../complaints/CreateComplaintTaskPanel";
import styles from "../orderDetailUx.module.css";

type OrderTaskPanelBodyProps = {
  ctx: FoundContext;
  task: OrderActionTask;
  version: number;
  exactVersion: boolean;
  workspaceBackHref: string;
  deliverySnapshot: DeliverySnapshot;
  liveMissingDelivery: ReturnType<typeof getMissingPreparedRequirements>;
  liveMissingPhotos: PhotoType[];
  uploadingCount: number;
  note: string;
  isSubmitting: boolean;
  statusConflictExists: boolean;
  onNoteChange: (value: string) => void;
  onUploadStateChange: (uploading: boolean, inputId: string) => void;
  onChildDirtyChange: (dirty: boolean) => void;
  onSwitchTask: (taskId: OrderActionTaskId) => void;
  onRequestExit: (href: string) => void;
  onExitToDetail: () => void;
  onCompleteAction: (nextVersion?: number) => void;
  onSavedDeliverySuccess: () => void;
  onUncertainSave: () => void;
  onRefresh: () => void;
};

export function OrderTaskPanelBody({
  ctx,
  task,
  version,
  exactVersion,
  workspaceBackHref,
  deliverySnapshot,
  liveMissingDelivery,
  liveMissingPhotos,
  uploadingCount,
  note,
  isSubmitting,
  statusConflictExists,
  onNoteChange,
  onUploadStateChange,
  onChildDirtyChange,
  onSwitchTask,
  onRequestExit,
  onExitToDetail,
  onCompleteAction,
  onSavedDeliverySuccess,
  onUncertainSave,
  onRefresh,
}: OrderTaskPanelBodyProps) {
  const { order, tasks } = ctx;

  if (task.id === "check_stock") {
    return <CheckStockPanel tasks={tasks} onSwitchTask={onSwitchTask} />;
  }

  if (task.id === "dispatch" || task.id === "vehicle") {
    return (
      <DispatchOrVehiclePanel
        ctx={ctx}
        task={task}
        exactVersion={exactVersion}
        onUploadStateChange={onUploadStateChange}
        onDirtyChange={onChildDirtyChange}
        onSavedSuccess={onSavedDeliverySuccess}
        onUncertainSave={onUncertainSave}
      />
    );
  }

  if (task.id === "finish" || (task.id === "pickup" && liveMissingDelivery.length === 0)) {
    return (
      <FinishEpodPanel
        ctx={ctx}
        version={version}
        blocked={uploadingCount > 0 || isSubmitting || statusConflictExists}
        onUploadStateChange={onUploadStateChange}
        onDirtyChange={onChildDirtyChange}
        onExit={onExitToDetail}
        onSuccess={(nextVersion) => onCompleteAction(nextVersion)}
      />
    );
  }

  if (task.id === "start" || task.id === "pickup") {
    return (
      <StartOrPickupPanel
        ctx={ctx}
        task={task}
        deliverySnapshot={deliverySnapshot}
        liveMissingDelivery={liveMissingDelivery}
        liveMissingPhotos={liveMissingPhotos}
        uploadingCount={uploadingCount}
        note={note}
        isSubmitting={isSubmitting}
        onNoteChange={onNoteChange}
        onUploadStateChange={onUploadStateChange}
        onSwitchTask={onSwitchTask}
      />
    );
  }

  if (task.id === "photos") {
    return (
      <PhotosOnlyPanel
        ctx={ctx}
        onUploadStateChange={onUploadStateChange}
        onDone={() => onRequestExit(workspaceBackHref)}
      />
    );
  }

  if (
    task.id === "cut" ||
    task.id === "start_cutting" ||
    task.id === "finish_cutting" ||
    task.id === "pulling" ||
    task.id === "stock" ||
    task.id === "switch_track"
  ) {
    const onlyAction = mapTaskToProductionAction(task.id);
    if (!onlyAction) return null;
    return (
      <ProductionPanel
        detail={ctx.productionDetail}
        canMarkNoStock={ctx.canMarkNoStock}
        orderId={order.id}
        orderVersion={version}
        supplierCatalog={ctx.supplierCatalog}
        warehouseReceiptPhotos={ctx.photosByType[PhotoType.WAREHOUSE_RECEIPT]}
        onlyAction={onlyAction}
        requireReadbackOnUnknown
        onDirtyChange={onChildDirtyChange}
        onUploadStateChange={onUploadStateChange}
        onCompleted={(message) => {
          rememberHandoff(order.id, message);
          onCompleteAction();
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
            <button type="button" className={styles.secondaryBtn} onClick={onRefresh}>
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
        onDirtyChange={onChildDirtyChange}
        onCompleted={() => onCompleteAction()}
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
        onDirtyChange={onChildDirtyChange}
        onUploadingChange={onUploadStateChange}
        onSuccess={() => onCompleteAction()}
      />
    );
  }

  if (task.id === "create_complaint") {
    return (
      <CreateComplaintTaskPanel
        orderId={order.id}
        orderCode={order.orderCode}
        returnTo={ctx.returnTo}
        onDirtyChange={onChildDirtyChange}
        onUploadStateChange={onUploadStateChange}
      />
    );
  }

  if (task.id === "delete") {
    return <DeleteOrderPanel order={order} />;
  }

  return (
    <StatusNotePanel
      task={task}
      orderStatus={order.orderStatus}
      note={note}
      isSubmitting={isSubmitting}
      onNoteChange={onNoteChange}
    />
  );
}
