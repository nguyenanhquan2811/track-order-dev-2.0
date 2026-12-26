"use client";

import { OrderDelivery, OrderStatus, PhotoType } from "@prisma/client";
import {
  PREPARED_REQUIREMENT_LABELS,
  type getMissingPreparedRequirements,
} from "@/modules/orders/domain/preparedRequirements";
import type { OrderActionTask, OrderActionTaskId } from "@/modules/orders/domain/orderDetailActions";
import PhotoUploadSection from "@/shared/components/order/OrderPhotos";
import { DeliveryActions } from "../DeliveryActions";
import { EpodFinish } from "../EpodFinish";
import type { DeliverySnapshot } from "../OrderActionPanelContext";
import {
  getAllowedDeliveryPhotoTypes,
  PHOTO_SECTION_TITLES,
  type FoundContext,
} from "./orderActionShared";
import styles from "../orderDetailUx.module.css";

type DispatchOrVehiclePanelProps = {
  ctx: FoundContext;
  task: OrderActionTask;
  exactVersion: boolean;
  onUploadStateChange: (uploading: boolean, inputId: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  onSavedSuccess: () => void;
  onUncertainSave: () => void;
};

export function DispatchOrVehiclePanel({
  ctx,
  task,
  exactVersion,
  onUploadStateChange,
  onDirtyChange,
  onSavedSuccess,
  onUncertainSave,
}: DispatchOrVehiclePanelProps) {
  const { order } = ctx;
  const photoTypes = getAllowedDeliveryPhotoTypes(ctx.photoUploadCapabilities);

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
        exactVersion={exactVersion}
        onSavedSuccess={onSavedSuccess}
        onUncertainSave={onUncertainSave}
        onDirtyChange={onDirtyChange}
      />
      <p className={styles.flag}>
        Chỉ lưu thông tin, không đổi trạng thái.
        {order.orderStatus === OrderStatus.DELIVERING
          ? " Không đổi được người giao khi đang giao."
          : ""}
      </p>
      {photoTypes.length > 0 && (
        <>
          <div className={`${styles.sectionLine} ${styles.rule}`}>
            <h3>Ảnh giao nhận</h3>
          </div>
          {photoTypes.map((photoType) => (
            <div key={photoType} className={styles.proofBox}>
              <PhotoUploadSection
                orderId={order.id}
                photoType={photoType}
                label={PHOTO_SECTION_TITLES[photoType]}
                existingPhotos={ctx.photosByType[photoType]}
                onUploadingChange={onUploadStateChange}
              />
            </div>
          ))}
        </>
      )}
    </div>
  );
}

type PhotosOnlyPanelProps = {
  ctx: FoundContext;
  onUploadStateChange: (uploading: boolean, inputId: string) => void;
  onDone: () => void;
};

export function PhotosOnlyPanel({ ctx, onUploadStateChange, onDone }: PhotosOnlyPanelProps) {
  const { order } = ctx;
  const types = getAllowedDeliveryPhotoTypes(ctx.photoUploadCapabilities);

  return (
    <div className={styles.stack}>
      <div className={styles.flag}>
        {order.orderStatus === OrderStatus.DELIVERED
          ? "Thêm/xóa ảnh không đổi trạng thái đơn."
          : "Tải hoặc kiểm tra ảnh giao hàng."}
      </div>
      {types.map((photoType) => (
        <div key={photoType} className={styles.proofBox}>
          <PhotoUploadSection
            orderId={order.id}
            photoType={photoType}
            label={PHOTO_SECTION_TITLES[photoType]}
            existingPhotos={ctx.photosByType[photoType]}
            onUploadingChange={onUploadStateChange}
          />
        </div>
      ))}
      <div>
        <button type="button" className={styles.primaryBtn} onClick={onDone}>
          Xong
        </button>
      </div>
    </div>
  );
}

type FinishEpodPanelProps = {
  ctx: FoundContext;
  version: number;
  blocked: boolean;
  onUploadStateChange: (uploading: boolean, inputId: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  onExit: () => void;
  onSuccess: (nextVersion: number) => void;
};

export function FinishEpodPanel({
  ctx,
  version,
  blocked,
  onUploadStateChange,
  onDirtyChange,
  onExit,
  onSuccess,
}: FinishEpodPanelProps) {
  const { order } = ctx;

  return (
    <div className={styles.stack}>
      <EpodFinish
        key={order.id}
        onExit={onExit}
        onDirtyChange={onDirtyChange}
        afterPhoto={
          <PhotoUploadSection
            orderId={order.id}
            photoType={PhotoType.AFTER_DELIVERY}
            label={PHOTO_SECTION_TITLES.AFTER_DELIVERY}
            existingPhotos={ctx.photosByType[PhotoType.AFTER_DELIVERY]}
            onUploadingChange={onUploadStateChange}
          />
        }
        receiptPhoto={
          <PhotoUploadSection
            orderId={order.id}
            photoType={PhotoType.RECEIPT}
            label={PHOTO_SECTION_TITLES.RECEIPT}
            existingPhotos={ctx.photosByType[PhotoType.RECEIPT]}
            onUploadingChange={onUploadStateChange}
          />
        }
        blocked={blocked}
        orderId={order.id}
        orderCode={order.orderCode}
        customerName={order.customerName}
        address={
          order.deliveryAddress ??
          (order.orderDelivery === OrderDelivery.SELF_PICKUP ? "Khách tự đến lấy" : "Chưa có địa chỉ")
        }
        version={version}
        hasAfterPhoto={ctx.photosByType[PhotoType.AFTER_DELIVERY].length > 0}
        hasReceiptPhoto={ctx.photosByType[PhotoType.RECEIPT].length > 0}
        onSuccess={onSuccess}
      />
    </div>
  );
}

type StartOrPickupPanelProps = {
  ctx: FoundContext;
  task: OrderActionTask;
  deliverySnapshot: DeliverySnapshot;
  liveMissingDelivery: ReturnType<typeof getMissingPreparedRequirements>;
  liveMissingPhotos: PhotoType[];
  uploadingCount: number;
  note: string;
  isSubmitting: boolean;
  onNoteChange: (value: string) => void;
  onUploadStateChange: (uploading: boolean, inputId: string) => void;
  onSwitchTask: (taskId: OrderActionTaskId) => void;
};

export function StartOrPickupPanel({
  ctx,
  task,
  deliverySnapshot,
  liveMissingDelivery,
  liveMissingPhotos,
  uploadingCount,
  note,
  isSubmitting,
  onNoteChange,
  onUploadStateChange,
  onSwitchTask,
}: StartOrPickupPanelProps) {
  const { order } = ctx;
  const requiredTypes = task.requiredPhotoTypes;
  const doneCount = requiredTypes.length - liveMissingPhotos.length;
  const pct = requiredTypes.length > 0 ? Math.round((100 * doneCount) / requiredTypes.length) : 100;

  return (
    <div className={styles.stack}>
      <p className={styles.heroSub} style={{ marginTop: 0 }}>
        {task.id === "start" ? "Tải ảnh trước khi rời kho." : "Chỉ cần ảnh sau bàn giao."}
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
                onClick={() => onSwitchTask(task.remediationTaskId!)}
              >
                {task.remediationTaskId === "vehicle" ? "Cập nhật xe giao →" : "Bổ sung thông tin giao hàng →"}
              </button>
            ) : (
              "Liên hệ điều phối để bổ sung thông tin còn thiếu."
            )}
          </p>
        </div>
      )}

      <div className={styles.sectionLine}>
        <h3>Ảnh minh chứng</h3>
        <small className={liveMissingPhotos.length === 0 ? styles.hintGood : styles.hintWarn}>
          {doneCount}/{requiredTypes.length} đã đủ
        </small>
      </div>
      <div className={styles.progressTrack}>
        <div className={styles.progressFill} style={{ width: `${pct}%` }} />
      </div>

      {requiredTypes.map((photoType) => (
        <div key={photoType} className={styles.proofBox}>
          <PhotoUploadSection
            orderId={order.id}
            photoType={photoType}
            label={PHOTO_SECTION_TITLES[photoType]}
            existingPhotos={ctx.photosByType[photoType]}
            onUploadingChange={onUploadStateChange}
          />
        </div>
      ))}

      <label className={styles.fieldLabel}>
        <span>Ghi chú cập nhật (không bắt buộc)</span>
        <textarea
          value={note}
          onChange={(e) => onNoteChange(e.target.value)}
          maxLength={1000}
          rows={2}
          placeholder="Nhập ghi chú..."
          disabled={isSubmitting}
          className={styles.fieldTextarea}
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
          ? "Đang tải ảnh…"
          : liveMissingDelivery.length > 0
            ? "Chưa đủ thông tin điều phối."
            : liveMissingPhotos.length > 0
              ? "Cần tải đủ ảnh bắt buộc."
              : "Đã đủ điều kiện, sẵn sàng xác nhận."}
      </div>
    </div>
  );
}
