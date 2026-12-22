"use client";

import { useEffect, useRef, useState } from "react";
import { updateDeliveryFromPanelCommand } from "@/modules/orders/actions";
import styles from "@/shared/components/order/orderDetail.module.css";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";
import { useLoadingScope } from "@/shared/context/LoadingContext";
import { useOrderActionPanel, type DeliverySnapshot } from "./OrderActionPanelContext";
import { OrderDelivery, OrderStatus } from "@prisma/client";
import type { OrderDeliveryCapabilities } from "@/permissions/orderDeliveryCapabilities";
import type { VehicleOption } from "@/modules/vehicles/types";

export interface ShipperOption {
  id: number;
  name: string;
  phone_number: string;
}

interface DeliveryDirtyFields {
  deliveryAddress: boolean;
  vehicleInfo: boolean;
  deliveryPersonId: boolean;
  dispatchNote: boolean;
}

const CLEAN_FIELDS: DeliveryDirtyFields = {
  deliveryAddress: false,
  vehicleInfo: false,
  deliveryPersonId: false,
  dispatchNote: false,
};

// Normalize text input để check state dirty
function normalizeText(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

// Check nếu 2 snapshot bằng nhau
function snapshotsEqual(left: DeliverySnapshot, right: DeliverySnapshot): boolean {
  return left.deliveryAddress === right.deliveryAddress &&
    left.vehicleInfo === right.vehicleInfo &&
    left.deliveryPersonId === right.deliveryPersonId &&
    left.dispatchNote === right.dispatchNote;
}

// Tạo snapshot thông tin vận chuyển
function createSnapshot(props: DeliveryActionsProps): DeliverySnapshot {
  return {
    deliveryAddress: normalizeText(props.initialAddress),
    vehicleInfo: normalizeText(props.initialVehicle),
    deliveryPersonId: props.initialShipperId ?? null,
    dispatchNote: normalizeText(props.initialDispatchNote),
  };
}

interface DeliveryActionsProps {
  orderId: number;
  orderDelivery: OrderDelivery;
  currentStatus?: OrderStatus;
  shippers: ShipperOption[];
  vehicleOptions: VehicleOption[];
  capabilities: OrderDeliveryCapabilities;
  initialAddress?: string | null;
  initialVehicle?: string | null;
  initialShipperId?: number | null;
  initialDispatchNote?: string | null;
  vehicleOnly?: boolean;
  exactVersion?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSavedSuccess?: (message: string) => void;
  onUncertainSave?: () => void;
}

/**
 * Component hiển thị thông tin vận chuyển và cho phép chỉnh sửa
 * Khi có thay đổi local so với server realtime
 */

export function DeliveryActions(props: DeliveryActionsProps) {
  const {
    orderId,
    orderDelivery,
    currentStatus,
    shippers,
    vehicleOptions,
    capabilities,
    initialAddress,
    initialVehicle,
    initialShipperId,
    initialDispatchNote,
    vehicleOnly = false,
    onDirtyChange,
    onSavedSuccess,
  } = props;
  const isDriverLocked = currentStatus === OrderStatus.DELIVERING;
  const {
    version,
    acceptVersion,
    refresh,
    setDeliveryIsDirty,
    acceptDeliverySnapshot,
  } = useOrderActionPanel();
  const initialSnapshot = createSnapshot(props);
  const [deliveryAddress, setDeliveryAddress] = useState(initialSnapshot.deliveryAddress ?? "");
  const [vehicleInfo, setVehicleInfo] = useState(initialSnapshot.vehicleInfo ?? "");
  const [deliveryPersonId, setDeliveryPersonId] = useState(
    initialSnapshot.deliveryPersonId === null ? "" : String(initialSnapshot.deliveryPersonId),
  );
  const [dispatchNote, setDispatchNote] = useState(initialSnapshot.dispatchNote ?? "");
  const [acknowledged, setAcknowledged] = useState(initialSnapshot);
  const [dirtyFields, setDirtyFields] = useState<DeliveryDirtyFields>(CLEAN_FIELDS);
  const [conflict, setConflict] = useState<DeliverySnapshot | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  useLoadingScope(isSubmitting, "Đang lưu điều phối…");
  const { feedback, setFeedback, clearFeedback } = useFeedback();
  const lastServerSnapshot = useRef(initialSnapshot);
  const isDirty = Object.values(dirtyFields).some(Boolean);
  const { markDirty, markClean } = useDirtyGuard(refresh);
  const hasCurrentVehicleOption = vehicleInfo === "" || vehicleOptions.some((vehicle) => vehicle.label === vehicleInfo);

  // effect xử lý khi có thay đổi local
  useEffect(() => {
    if (isDirty) markDirty();
    else markClean();
    setDeliveryIsDirty(isDirty);
    onDirtyChange?.(isDirty);
    return () => {
      onDirtyChange?.(false);
    };
  }, [isDirty, markClean, markDirty, onDirtyChange, setDeliveryIsDirty]);

  // effect xử lý khi có thay đổi từ server realtime
  useEffect(() => {
    const incoming: DeliverySnapshot = {
      deliveryAddress: normalizeText(initialAddress),
      vehicleInfo: normalizeText(initialVehicle),
      deliveryPersonId: initialShipperId ?? null,
      dispatchNote: normalizeText(initialDispatchNote),
    };
    if (snapshotsEqual(lastServerSnapshot.current, incoming)) return;
    const timer = window.setTimeout(() => {
      if (isDirty) {
        setConflict(incoming);
      } else {
        setDeliveryAddress(incoming.deliveryAddress ?? "");
        setVehicleInfo(incoming.vehicleInfo ?? "");
        setDeliveryPersonId(incoming.deliveryPersonId === null ? "" : String(incoming.deliveryPersonId));
        setDispatchNote(incoming.dispatchNote ?? "");
        setAcknowledged(incoming);
      }
      lastServerSnapshot.current = incoming;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialAddress, initialDispatchNote, initialShipperId, initialVehicle, isDirty]);



  // chấp nhận thay đổi thông tin vận chuyển khi có sự kiện realtime
  function acceptRemoteChange() {
    if (!conflict) return;
    setDeliveryAddress(conflict.deliveryAddress ?? "");
    setVehicleInfo(conflict.vehicleInfo ?? "");
    setDeliveryPersonId(conflict.deliveryPersonId === null ? "" : String(conflict.deliveryPersonId));
    setDispatchNote(conflict.dispatchNote ?? "");
    setAcknowledged(conflict);
    setDirtyFields(CLEAN_FIELDS);
    setConflict(null);
  }

  // tiếp tục chỉnh sửa thông tin vận chuyển khi có cập nhật mới của đơn đang sửa
  function continueEditing() {
    if (!conflict) return;
    const draft: DeliverySnapshot = {
      deliveryAddress: dirtyFields.deliveryAddress ? normalizeText(deliveryAddress) : conflict.deliveryAddress,
      vehicleInfo: dirtyFields.vehicleInfo ? normalizeText(vehicleInfo) : conflict.vehicleInfo,
      deliveryPersonId: dirtyFields.deliveryPersonId
        ? (deliveryPersonId ? Number(deliveryPersonId) : null)
        : conflict.deliveryPersonId,
      dispatchNote: dirtyFields.dispatchNote ? normalizeText(dispatchNote) : conflict.dispatchNote,
    };
    setDeliveryAddress(draft.deliveryAddress ?? "");
    setVehicleInfo(draft.vehicleInfo ?? "");
    setDeliveryPersonId(draft.deliveryPersonId === null ? "" : String(draft.deliveryPersonId));
    setDispatchNote(draft.dispatchNote ?? "");
    setAcknowledged(conflict);
    setDirtyFields({
      deliveryAddress: draft.deliveryAddress !== conflict.deliveryAddress,
      vehicleInfo: draft.vehicleInfo !== conflict.vehicleInfo,
      deliveryPersonId: draft.deliveryPersonId !== conflict.deliveryPersonId,
      dispatchNote: draft.dispatchNote !== conflict.dispatchNote,
    });
    setConflict(null);
  }

  // lưu thông tin vận chuyển lên server
  async function save() {
    if (!isDirty) {
      setFeedback({ type: "error", text: "Không có thông tin vận chuyển cần lưu." });
      return;
    }
    const allowDriverPatch = !isDriverLocked && !vehicleOnly && dirtyFields.deliveryPersonId;
    const allowAddressPatch = !vehicleOnly && dirtyFields.deliveryAddress;
    const allowDispatchNotePatch = !vehicleOnly && dirtyFields.dispatchNote;
    const allowVehiclePatch = dirtyFields.vehicleInfo;
    if (!allowDriverPatch && !allowAddressPatch && !allowDispatchNotePatch && !allowVehiclePatch) {
      setFeedback({ type: "error", text: "Không có thông tin vận chuyển cần lưu." });
      return;
    }
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const result = await updateDeliveryFromPanelCommand({
        orderId,
        version,
        // Dashboard dispatch rejects stale snapshots instead of opting into
        // the general editor's semantic rebase.
        expected: props.exactVersion ? undefined : {
          ...(allowAddressPatch ? { deliveryAddress: acknowledged.deliveryAddress } : {}),
          ...(allowVehiclePatch ? { vehicleInfo: acknowledged.vehicleInfo } : {}),
          ...(allowDriverPatch ? { deliveryPersonId: acknowledged.deliveryPersonId } : {}),
          ...(allowDispatchNotePatch ? { dispatchNote: acknowledged.dispatchNote } : {}),
        },
        ...(allowAddressPatch ? { deliveryAddress: normalizeText(deliveryAddress) } : {}),
        ...(allowVehiclePatch ? { vehicleInfo: normalizeText(vehicleInfo) } : {}),
        ...(allowDriverPatch
          ? { deliveryPersonId: deliveryPersonId ? Number(deliveryPersonId) : null }
          : {}),
        ...(allowDispatchNotePatch ? { dispatchNote: normalizeText(dispatchNote) } : {}),
      });
      if (!result.success) {
        setFeedback({ type: "error", text: result.error.message });
        refresh();
        return;
      }
      acceptVersion(result.data.version);
      const nextDriverId = allowDriverPatch
        ? (deliveryPersonId ? Number(deliveryPersonId) : null)
        : acknowledged.deliveryPersonId;
      const nextSnapshot: DeliverySnapshot = {
        deliveryAddress: allowAddressPatch ? normalizeText(deliveryAddress) : acknowledged.deliveryAddress,
        vehicleInfo: allowVehiclePatch ? normalizeText(vehicleInfo) : acknowledged.vehicleInfo,
        deliveryPersonId: nextDriverId,
        dispatchNote: allowDispatchNotePatch ? normalizeText(dispatchNote) : acknowledged.dispatchNote,
      };
      setAcknowledged(nextSnapshot);
      acceptDeliverySnapshot(nextSnapshot, result.data.version);
      setDirtyFields(CLEAN_FIELDS);
      setConflict(null);
      setFeedback({ type: "success", text: "Cập nhật thông tin vận chuyển thành công." });
      onSavedSuccess?.("Đã lưu thông tin giao hàng.");
      refresh();
    } catch (error) {
      if (props.onUncertainSave) {
        props.onUncertainSave();
        return;
      }
      console.error(error);
      setFeedback({
        type: "error",
        text: error instanceof Error ? error.message : "Không thể cập nhật thông tin vận chuyển.",
      });
      refresh();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className={styles.subActionCard}>
      {conflict && (
        <ConfirmDialog
          variant="warning"
          title="Có cập nhật mới"
          description="Có cập nhật mới cho thông tin giao hàng ghi đè thông tin đang chỉnh sửa. Bạn có muốn chấp nhận thay đổi hay tiếp tục chỉnh sửa?"
          confirmText="Chấp nhận thay đổi"
          cancelText="Tiếp tục chỉnh sửa"
          onConfirm={acceptRemoteChange}
          onCancel={continueEditing}
        />
      )}
      <ActionFeedback value={feedback} onDismiss={clearFeedback} />
      <span style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--color-primary)" }}>
        THÔNG TIN ĐIỀU PHỐI VẬN CHUYỂN
      </span>

      {/* Form chỉnh sửa thông tin vận chuyển */}
      <div className={styles.subInfoCard}>

        {/* Địa chỉ giao hàng */}
        {!vehicleOnly && capabilities.canEditAddress && (
          <div className={styles.field} style={{ gap: "0.25rem" }}>
            <label style={{ fontSize: "0.85rem", fontWeight: 600 }}>
              Địa chỉ giao hàng{orderDelivery === OrderDelivery.DELIVERY ? " *" : ""}
            </label>
            <input
              type="text"
              value={deliveryAddress}
              onChange={(event) => {
                const value = event.target.value;
                setDeliveryAddress(value);
                setDirtyFields((current) => ({
                  ...current,
                  deliveryAddress: normalizeText(value) !== acknowledged.deliveryAddress,
                }));
              }}
              placeholder="Nhập địa chỉ nhận hàng chi tiết"
              maxLength={500}
              className={styles.input}
              style={{ padding: "0.6rem 0.75rem", fontSize: "16px", minHeight: "44px" }}
              disabled={isSubmitting}
            />
          </div>
        )}

        {/* Chọn Shipper (X3: khóa khi Đang giao) */}
        {!vehicleOnly && capabilities.canAssignAnyDriver && (
          <div className={styles.field} style={{ gap: "0.25rem" }}>
            <label style={{ fontSize: "0.85rem", fontWeight: 600 }}>Người giao *</label>
            <select
              value={deliveryPersonId}
              onChange={(event) => {
                if (isDriverLocked) return;
                const value = event.target.value;
                setDeliveryPersonId(value);
                setDirtyFields((current) => ({
                  ...current,
                  deliveryPersonId: (value ? Number(value) : null) !== acknowledged.deliveryPersonId,
                }));
              }}
              className={styles.select}
              style={{ padding: "0.6rem 0.75rem", fontSize: "16px", minHeight: "44px" }}
              disabled={isSubmitting || isDriverLocked}
            >
              <option value="" style={{ fontStyle: "italic", color: "var(--color-muted)" }}>-- Chưa gán --</option>
              {shippers.map((shipper) => (
                <option key={shipper.id} value={shipper.id}>
                  {shipper.name} - {shipper.phone_number}
                </option>
              ))}
            </select>
            {isDriverLocked && (
              <span style={{ color: "var(--color-warning, #854807)", fontSize: "0.8rem" }}>
                Đang giao nên không thể đổi người phụ trách.
              </span>
            )}
          </div>
        )}

        {/* Chọn xe từ danh mục */}
        {capabilities.canEditVehicle && (
          <div className={styles.field} style={{ gap: "0.25rem" }}>
            <label style={{ fontSize: "0.85rem", fontWeight: 600 }}>
              Chọn xe{orderDelivery === OrderDelivery.DELIVERY ? " *" : ""}
            </label>
            <select
              value={vehicleInfo}
              onChange={(event) => {
                const value = event.target.value;
                setVehicleInfo(value);
                setDirtyFields((current) => ({
                  ...current,
                  vehicleInfo: normalizeText(value) !== acknowledged.vehicleInfo,
                }));
              }}
              className={styles.select}
              style={{ padding: "0.6rem 0.75rem", fontSize: "16px", minHeight: "44px" }}
              disabled={isSubmitting}
            >
              <option value="">-- Chưa chọn xe --</option>
              {!hasCurrentVehicleOption && vehicleInfo && (
                <option value={vehicleInfo}>{vehicleInfo} (thông tin cũ)</option>
              )}
              {vehicleOptions.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.label}>{vehicle.label}</option>
              ))}
            </select>
            {vehicleOptions.length === 0 && (
              <span style={{ color: "var(--color-muted)", fontSize: "0.75rem" }}>
                Chưa có xe đang hoạt động trong danh mục.
              </span>
            )}
          </div>
        )}

        {/* Ghi chú điều phối */}
        {!vehicleOnly && capabilities.canEditDispatchNote && (
          <div className={styles.field} style={{ gap: "0.25rem" }}>
            <label style={{ fontSize: "0.85rem", fontWeight: 600 }}>Ghi chú điều phối</label>
            <textarea
              value={dispatchNote}
              onChange={(event) => {
                const value = event.target.value;
                setDispatchNote(value);
                setDirtyFields((current) => ({
                  ...current,
                  dispatchNote: normalizeText(value) !== acknowledged.dispatchNote,
                }));
              }}
              placeholder="Ghi chú thêm cho shipper..."
              maxLength={1000}
              rows={2}
              className={styles.textarea}
              style={{ padding: "0.6rem 0.75rem", fontSize: "16px", minHeight: "44px" }}
              disabled={isSubmitting}
            />
          </div>
        )}
      </div>

      {/* Nút lưu thông tin vận chuyển */}
      <button
        type="button"
        onClick={() => void save()}
        className={styles.actionBtn}
        style={{ backgroundColor: "var(--color-primary)", width: "100%", maxWidth: "280px", minHeight: "48px", margin: "0 auto" }}
        disabled={isSubmitting || !isDirty || conflict !== null || (isDriverLocked && !vehicleOnly && !capabilities.canEditAddress && !capabilities.canEditVehicle && !capabilities.canEditDispatchNote)}
      >
        {isSubmitting ? "Đang lưu..." : vehicleOnly ? "Lưu xe" : "Lưu điều phối"}
      </button>
    </div>
  );
}
