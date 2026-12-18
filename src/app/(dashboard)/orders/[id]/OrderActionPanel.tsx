import "server-only";

import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import type { OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import styles from "@/shared/components/order/orderDetail.module.css";
import { DeliveryActions, type ShipperOption } from "./DeliveryActions";
import { LegacyPaymentActions } from "./LegacyPaymentActions";
import {
  OrderActionPanelProvider,
  type DeliverySnapshot,
} from "./OrderActionPanelContext";
import { OrderStatusActions } from "./OrderStatusActions";
import { PaymentOperations } from "./PaymentOperations";
import type { OrderDeliveryCapabilities } from "@/permissions/orderDeliveryCapabilities";
import { canEditAnyOrderDeliveryField } from "@/permissions/orderDeliveryCapabilities";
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
  statusLabels?: Partial<Record<OrderStatus, string>>;
  shippers: ShipperOption[];
  vehicleOptions: VehicleOption[];
  initialAddress?: string | null;
  initialVehicle?: string | null;
  initialShipperId?: number | null;
  initialDispatchNote?: string | null;
  photos?: OrderPhotoView[];
  actorId: number;
  deliveryCapabilities: OrderDeliveryCapabilities;
  paymentOperations?: React.ComponentProps<typeof PaymentOperations>["data"] | null;
  paymentCapabilities: { canUpdate: boolean; canApprove: boolean; canView: boolean };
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
  statusLabels,
  shippers,
  vehicleOptions,
  initialAddress,
  initialVehicle,
  initialShipperId,
  initialDispatchNote,
  photos,
  actorId,
  deliveryCapabilities,
  paymentOperations,
  paymentCapabilities,
}: ActionPanelProps) {
  const serverDeliverySnapshot: DeliverySnapshot = {
    deliveryAddress: initialAddress?.trim() || null,
    vehicleInfo: initialVehicle?.trim() || null,
    deliveryPersonId: initialShipperId ?? null,
    dispatchNote: initialDispatchNote?.trim() || null,
  };
  const showDelivery = canEditAnyOrderDeliveryField(deliveryCapabilities) &&
    currentStatus !== OrderStatus.DELIVERED &&
    currentStatus !== OrderStatus.CANCELLED;
  const showPayment = paymentCapabilities.canView || paymentCapabilities.canUpdate || paymentCapabilities.canApprove;
  const showStatus = allowedTransitions.length > 0;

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
    <OrderActionPanelProvider
      initialVersion={version}
      initialDeliverySnapshot={serverDeliverySnapshot}
    >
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
                canUpdate={paymentCapabilities.canUpdate}
                canApprove={paymentCapabilities.canApprove}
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
              statusLabels={statusLabels}
            />
          )}
        </div>
      </div>
    </OrderActionPanelProvider>
  );
}
