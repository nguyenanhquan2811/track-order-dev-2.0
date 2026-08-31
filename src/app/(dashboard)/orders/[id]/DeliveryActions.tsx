"use client";

import { useEffect, useRef, useState } from "react";
import { updateDeliveryFromPanelCommand } from "@/modules/orders/actions";
import styles from "@/shared/components/order/orderDetail.module.css";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import { OrderRealtimeConflictDialog } from "@/shared/components/order/OrderRealtimeConflictDialog";
import { ActionFeedback, type ActionFeedbackValue } from "./ActionFeedback";
import { useOrderActionPanel } from "./OrderActionPanelContext";
import { OrderDelivery } from "@prisma/client";
import type { OrderDeliveryCapabilities } from "@/permissions/orderDeliveryCapabilities";
import type { VehicleOption } from "@/modules/vehicles/types";

export interface ShipperOption {
  id: number;
  name: string;
  phone_number: string;
}

export interface DeliverySnapshot {
  deliveryAddress: string | null;
  vehicleInfo: string | null;
  deliveryPersonId: number | null;
  dispatchNote: string | null;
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
  shippers: ShipperOption[];
  vehicleOptions: VehicleOption[];
  capabilities: OrderDeliveryCapabilities;
  initialAddress?: string | null;
  initialVehicle?: string | null;
  initialShipperId?: number | null;
  initialDispatchNote?: string | null;
  onDirtyChange: (dirty: boolean) => void;
  onSnapshotChange: (snapshot: DeliverySnapshot, version: number) => void;
}

/**
 * Component hiển thị thông tin vận chuyển và cho phép chỉnh sửa
 * Khi có thay đổi local so với server realtime
 */

export function DeliveryActions(props: DeliveryActionsProps) {
  const {
    orderId,
    orderDelivery,
    shippers,
    vehicleOptions,
    capabilities,
    onDirtyChange,
    onSnapshotChange,
    initialAddress,
    initialVehicle,
    initialShipperId,
    initialDispatchNote,
  } = props;
  const { version, acceptVersion, refresh } = useOrderActionPanel();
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
  const [feedback, setFeedback] = useState<ActionFeedbackValue>(null);
  const lastServerSnapshot = useRef(initialSnapshot);
  const isDirty = Object.values(dirtyFields).some(Boolean);
  const { markDirty, markClean } = useDirtyGuard(refresh);
  const hasCurrentVehicleOption = vehicleInfo === "" || vehicleOptions.some((vehicle) => vehicle.label === vehicleInfo);

  // effect xử lý khi có thay đổi local
  useEffect(() => {
    if (isDirty) markDirty();
    else markClean();
    onDirtyChange(isDirty);
  }, [isDirty, markClean, markDirty, onDirtyChange]);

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

  // nếu có feedback thì hiển thị trong 5s
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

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
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const result = await updateDeliveryFromPanelCommand({
        orderId,
        version,
        expected: {
          ...(dirtyFields.deliveryAddress ? { deliveryAddress: acknowledged.deliveryAddress } : {}),
          ...(dirtyFields.vehicleInfo ? { vehicleInfo: acknowledged.vehicleInfo } : {}),
          ...(dirtyFields.deliveryPersonId ? { deliveryPersonId: acknowledged.deliveryPersonId } : {}),
          ...(dirtyFields.dispatchNote ? { dispatchNote: acknowledged.dispatchNote } : {}),
        },
        ...(dirtyFields.deliveryAddress ? { deliveryAddress: normalizeText(deliveryAddress) } : {}),
        ...(dirtyFields.vehicleInfo ? { vehicleInfo: normalizeText(vehicleInfo) } : {}),
        ...(dirtyFields.deliveryPersonId
          ? { deliveryPersonId: deliveryPersonId ? Number(deliveryPersonId) : null }
          : {}),
        ...(dirtyFields.dispatchNote ? { dispatchNote: normalizeText(dispatchNote) } : {}),
      });
      if (!result.success) {
        setFeedback({ type: "error", text: result.error.message });
        refresh();
        return;
      }
      acceptVersion(result.data.version);
      setAcknowledged({
        deliveryAddress: normalizeText(deliveryAddress),
        vehicleInfo: normalizeText(vehicleInfo),
        deliveryPersonId: deliveryPersonId ? Number(deliveryPersonId) : null,
        dispatchNote: normalizeText(dispatchNote),
      });
      onSnapshotChange({
        deliveryAddress: normalizeText(deliveryAddress),
        vehicleInfo: normalizeText(vehicleInfo),
        deliveryPersonId: deliveryPersonId ? Number(deliveryPersonId) : null,
        dispatchNote: normalizeText(dispatchNote),
      }, result.data.version);
      setDirtyFields(CLEAN_FIELDS);
      setConflict(null);
      setFeedback({ type: "success", text: "Cập nhật thông tin vận chuyển thành công." });
      refresh();
    } catch (error) {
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
        <OrderRealtimeConflictDialog
          scope="delivery"
          onAcceptRemote={acceptRemoteChange}
          onContinueEditing={continueEditing}
        />
      )}
      <ActionFeedback value={feedback} />
      <span style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--color-primary)" }}>
        THÔNG TIN ĐIỀU PHỐI VẬN CHUYỂN
      </span>

      {/* Form chỉnh sửa thông tin vận chuyển */}
      <div className={styles.subInfoCard}>

        {/* Địa chỉ giao hàng */}
        {capabilities.canEditAddress && (
          <div className={styles.field} style={{ gap: "0.25rem" }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 600 }}>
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
              style={{ padding: "0.4rem 0.5rem" }}
              disabled={isSubmitting}
            />
          </div>
        )}

        {/* Chọn Shipper */}
        {capabilities.canAssignAnyDriver && (
          <div className={styles.field} style={{ gap: "0.25rem" }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 600 }}>Chọn Shipper *</label>
            <select
              value={deliveryPersonId}
              onChange={(event) => {
                const value = event.target.value;
                setDeliveryPersonId(value);
                setDirtyFields((current) => ({
                  ...current,
                  deliveryPersonId: (value ? Number(value) : null) !== acknowledged.deliveryPersonId,
                }));
              }}
              className={styles.select}
              style={{ padding: "0.4rem 0.5rem" }}
              disabled={isSubmitting}
            >
              <option value="" style={{ fontStyle: "italic", color: "var(--color-muted)" }}>-- Chưa gán --</option>
              {shippers.map((shipper) => (
                <option key={shipper.id} value={shipper.id}>
                  {shipper.name} - {shipper.phone_number}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Chọn xe từ danh mục */}
        {capabilities.canEditVehicle && (
          <div className={styles.field} style={{ gap: "0.25rem" }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 600 }}>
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
              style={{ padding: "0.4rem 0.5rem" }}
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
        {capabilities.canEditDispatchNote && (
          <div className={styles.field} style={{ gap: "0.25rem" }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 600 }}>Ghi chú điều phối</label>
            <input
              type="text"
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
              className={styles.input}
              style={{ padding: "0.4rem 0.5rem" }}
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
        style={{ backgroundColor: "var(--color-primary)", width: "fit-content", margin: "0 auto" }}
        disabled={isSubmitting || !isDirty || conflict !== null}
      >
        {isSubmitting ? "Đang lưu..." : "Lưu thông tin vận chuyển"}
      </button>
    </div>
  );
}
