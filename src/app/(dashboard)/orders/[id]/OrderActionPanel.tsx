"use client";

import { useCallback, useState } from "react";
import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
import type { OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import styles from "@/shared/components/order/orderDetail.module.css";
import { DeliveryActions, type ShipperOption } from "./DeliveryActions";
import { LegacyPaymentActions } from "./LegacyPaymentActions";
import { OrderActionPanelProvider } from "./OrderActionPanelContext";
import { OrderStatusActions } from "./OrderStatusActions";
import { PaymentOperations } from "./PaymentOperations";
import type { OrderDeliveryCapabilities } from "@/permissions/orderDeliveryCapabilities";
import { canEditAnyOrderDeliveryField } from "@/permissions/orderDeliveryCapabilities";
import type { DeliverySnapshot } from "./DeliveryActions";
import type { VehicleOption } from "@/modules/vehicles/types";

interface ActionPanelProps {
  orderId: number;
  orderCode: string;
  version: number;
  createById: number;
  currentStatus: OrderStatus;
  orderDelivery: OrderDelivery;
  currentPaymentStatus: PaymentStatus;
  allowedTransitions: OrderStatus[];
  shippers: ShipperOption[];
  vehicleOptions: VehicleOption[];
  initialAddress?: string | null;
  initialVehicle?: string | null;
  initialShipperId?: number | null;
  initialDispatchNote?: string | null;
  photos?: OrderPhotoView[];
  actorId: number;
  permissions: string[];
  deliveryCapabilities: OrderDeliveryCapabilities;
  paymentOperations?: React.ComponentProps<typeof PaymentOperations>["data"] | null;
}

export default function OrderActionPanel({
  orderId,
  orderCode,
  version,
  createById,
  currentStatus,
  orderDelivery,
  currentPaymentStatus,
  allowedTransitions,
  shippers,
  vehicleOptions,
  initialAddress,
  initialVehicle,
  initialShipperId,
  initialDispatchNote,
  photos,
  actorId,
  permissions,
  deliveryCapabilities,
  paymentOperations,
}: ActionPanelProps) {
  const [deliveryIsDirty, setDeliveryIsDirty] = useState(false);
  const serverDeliverySnapshot: DeliverySnapshot = {
    deliveryAddress: initialAddress?.trim() || null,
    vehicleInfo: initialVehicle?.trim() || null,
    deliveryPersonId: initialShipperId ?? null,
    dispatchNote: initialDispatchNote?.trim() || null,
  };
  const [savedDeliverySnapshot, setSavedDeliverySnapshot] = useState<{
    version: number;
    snapshot: DeliverySnapshot;
  } | null>(null);
  const deliverySnapshot = savedDeliverySnapshot && savedDeliverySnapshot.version > version
    ? savedDeliverySnapshot.snapshot
    : serverDeliverySnapshot;
  const onDeliveryDirtyChange = useCallback((dirty: boolean) => setDeliveryIsDirty(dirty), []);
  const canUpdatePayment = hasPermission(permissions, PERMISSIONS.PAYMENT.UPDATE);
  const canApprovePayment = hasPermission(permissions, PERMISSIONS.PAYMENT.APPROVE);
  const canViewPayment = hasPermission(permissions, PERMISSIONS.PAYMENT.VIEW)
    || hasPermission(permissions, PERMISSIONS.PAYMENT.TRANSACTION_VIEW);
  const canUpdateStatus = hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_STATUS);
  const showDelivery = canEditAnyOrderDeliveryField(deliveryCapabilities) &&
    currentStatus !== OrderStatus.DELIVERED &&
    currentStatus !== OrderStatus.CANCELLED;
  const showPayment = canViewPayment;
  const showStatus = canUpdateStatus && allowedTransitions.length > 0;

  if (!showDelivery && !showPayment && !showStatus) {
    return (
      <div className={styles.actionForm}>
        <h3 className={styles.cardTitle}>Hành động</h3>
        <p style={{ color: "var(--color-muted)", fontSize: "0.9rem" }}>
          Tài khoản của bạn không có hành động nào khả dụng cho đơn hàng ở trạng thái này.
        </p>
      </div>
    );
  }

  return (
    <OrderActionPanelProvider initialVersion={version}>
      <div>
        <h3 className={styles.cardTitle}>Xử lý đơn hàng</h3>
        <div className={styles.actionForm}>

          {showDelivery && (
            <DeliveryActions
              orderId={orderId}
              orderDelivery={orderDelivery}
              shippers={shippers}
              vehicleOptions={vehicleOptions}
              capabilities={deliveryCapabilities}
              initialAddress={initialAddress}
              initialVehicle={initialVehicle}
              initialShipperId={initialShipperId}
              initialDispatchNote={initialDispatchNote}
              onDirtyChange={onDeliveryDirtyChange}
              onSnapshotChange={(snapshot, nextVersion) => {
                setSavedDeliverySnapshot({ version: nextVersion, snapshot });
              }}
            />
          )}

          {showPayment && (
            paymentOperations?.intent ? (
              <PaymentOperations
                data={paymentOperations}
                legacyPaymentPhotos={(photos ?? []).filter((photo) =>
                  photo.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT
                )}
              />
            ) : (
              <LegacyPaymentActions
                orderId={orderId}
                createById={createById}
                actorId={actorId}
                currentPaymentStatus={currentPaymentStatus}
                canUpdate={canUpdatePayment}
                canApprove={canApprovePayment}
                photos={photos}
              />
            )
          )}

          {showStatus && (
            <OrderStatusActions
              orderId={orderId}
              orderCode={orderCode}
              currentStatus={currentStatus}
              orderDelivery={orderDelivery}
              allowedTransitions={allowedTransitions}
              deliveryIsDirty={deliveryIsDirty}
              deliverySnapshot={deliverySnapshot}
            />
          )}
        </div>
      </div>
    </OrderActionPanelProvider>
  );
}
