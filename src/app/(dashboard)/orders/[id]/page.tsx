// ==============================================================
// =================== Page chi tiết đơn hàng ===================
// ==============================================================


import { PERMISSIONS } from "@/permissions/registry";
import { requirePermissionV2 } from "@/modules/authz";
import { getAssignableDrivers, getOrderByIdScoped } from "@/modules/orders/queries";
import { getAllowedTransitions } from "@/modules/orders/transitions";
import { PhotoType, OrderStatus, OrderDelivery } from "@prisma/client";
import { ArrowLeft } from "lucide-react";
import { hasPermission } from "@/permissions/guards";
import { getPaymentOperations } from "@/modules/payments/queries";
import { getActiveVehicleOptions } from "@/modules/vehicles/queries";

import Link from "next/link";
import OrderActionPanel from "./OrderActionPanel";
import styles from "@/shared/components/order/orderDetail.module.css";

// components
import DeliveryInfor from "@/shared/components/order/DeliveryInfor";
import OrderBasicInfor from "@/shared/components/order/OrderBasicInfor";
import OrderSlaCard from "@/shared/components/order/OrderSlaCard";
import OrderTimeline from "@/shared/components/order/OrderTimeline";
import NotFound from "@/shared/components/404Page";
import PhotoUploadSection from "@/shared/components/order/OrderPhotos"
import { DeleteOrder } from "@/shared/components/order/DeleteOrder";
import { RefreshButton } from "@/shared/components/RefreshButton";
import OrderDetailRealtimeRefresh from "./OrderDetailRealtimeRefresh";
import { DirtyFormsProvider } from "@/shared/context/DirtyFormsContext";
import { getOrderDeliveryCapabilities } from "@/permissions/orderDeliveryCapabilities";

// 
export default async function OrderDetailPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
    const actor = await requirePermissionV2(PERMISSIONS.ORDER.VIEW_DETAIL);

    const resolvedParams = await params;
    const orderId = Number(resolvedParams.id);

    // 2. Lấy URL để quay lại (từ searchParams)
    const resolvedSearchParams = await searchParams;
    const returnTo = typeof resolvedSearchParams.returnTo === 'string' ? resolvedSearchParams.returnTo : '/orders';

    // 3. Lấy dữ liệu chi tiết đơn hàng và kiểm tra Data Isolation
    const orderResult = await getOrderByIdScoped(actor, orderId);

    // nếu không có đơn hàng => 404 (do rls hoặc ko tồn tại)
    if (!orderResult.success) {
        return (
            <NotFound href={returnTo} />
        );
    }
    const order = orderResult.data;

    // 4. Lấy danh sách trạng thái tiếp theo hợp lệ dựa trên State Machine
    const permissions = actor.permissions;
    const allowedTransitions = getAllowedTransitions(order.orderStatus, order.orderDelivery, permissions);
    const deliveryCapabilities = getOrderDeliveryCapabilities(permissions);

    // 5. Lấy danh sách Shipper phục vụ khâu điều phối gán người giao
    const [shippersResult, vehicleOptions] = await Promise.all([
        deliveryCapabilities.canAssignAnyDriver ? getAssignableDrivers(actor) : null,
        deliveryCapabilities.canEditVehicle ? getActiveVehicleOptions() : [],
    ]);
    const shippers = shippersResult?.success ? shippersResult.data : [];
    const canViewPaymentOperations = hasPermission(permissions, PERMISSIONS.PAYMENT.VIEW)
        || hasPermission(permissions, PERMISSIONS.PAYMENT.TRANSACTION_VIEW);
    const paymentOperations = canViewPaymentOperations
        ? await getPaymentOperations(orderId)
        : null;

    // 6. Xử lý dữ liệu photos để render ra UI - Hỗ trợ nhiều ảnh cùng 1 photoType
    const photosByType: Record<PhotoType, typeof order.photos> = {
        BEFORE_DELIVERY: order.photos.filter(p => p.photoType === PhotoType.BEFORE_DELIVERY),
        AFTER_DELIVERY: order.photos.filter(p => p.photoType === PhotoType.AFTER_DELIVERY),
        RECEIPT: order.photos.filter(p => p.photoType === PhotoType.RECEIPT),
        CONFIRM_RECEIPT_PAYMENT: order.photos.filter(p => p.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT),
    };

    return (
        <DirtyFormsProvider>
            <div style={{ padding: "1rem 0" }}>
                <OrderDetailRealtimeRefresh orderId={orderId} version={order.version} />
                <RefreshButton enableAutoRefreshOnVisible={true} />

                {/* Link quay lại trang dẫn */}
                <div style={{
                    marginBottom: "1rem",
                    justifyContent: "space-between",
                    display: "grid",
                    gridTemplateColumns: "auto auto",
                }}>
                    <Link href={returnTo} className={styles.backLink} prefetch={false}>
                        <ArrowLeft size={16} /> Quay lại
                    </Link>
                    {/* delete order */}
                    {hasPermission(permissions, PERMISSIONS.ORDER.DELETE)
                        && (
                            <div style={{
                                display: "flex",
                                justifyContent: "flex-end",
                            }}>
                                <DeleteOrder orderId={order.id} version={order.version} />
                            </div>
                        )
                    }
                </div>

                {/* chi tiết đơn hàng */}
                <div className={styles.container}>
                    {/* cột chính */}
                    <div className={styles.mainCol}>

                        {/* thông tin cơ bản */}
                        <div className={styles.card}>
                            <OrderBasicInfor
                                orderId={order.id}
                                version={order.version}
                                orderStatus={order.orderStatus}
                                orderCode={order.orderCode}
                                createdAt={order.createdAt}
                                createdBy={order.createdBy}
                                customerName={order.customerName}
                                orderType={order.orderType}
                                orderDelivery={order.orderDelivery}
                                paymentStatus={order.paymentStatus}
                                salesNote={order.salesNote || null}
                                totalAmount={order.totalAmount?.toString() ?? null}
                                permissions={permissions}
                            />
                        </div>


                        {/* === Form xử lý hành động (Action Panel) === */}
                        {(
                            hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_STATUS) ||
                            hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_INFOR) ||
                            hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY) ||
                            hasPermission(permissions, PERMISSIONS.PAYMENT.UPDATE) ||
                            hasPermission(permissions, PERMISSIONS.PAYMENT.APPROVE) ||
                            canViewPaymentOperations
                        ) && (
                                <div className={styles.card}>
                                    <OrderActionPanel
                                        key={order.id}
                                        orderId={order.id}
                                        orderCode={order.orderCode}
                                        version={order.version}
                                        createById={order.createdById}
                                        currentStatus={order.orderStatus}
                                        orderDelivery={order.orderDelivery}
                                        currentPaymentStatus={order.paymentStatus}
                                        allowedTransitions={allowedTransitions}
                                        shippers={shippers}
                                        vehicleOptions={vehicleOptions}
                                        initialAddress={order.deliveryAddress}
                                        initialVehicle={order.vehicleInfo}
                                        initialShipperId={order.deliveryPersonId}
                                        initialDispatchNote={order.dispatchNote}
                                        photos={order.photos}
                                        actorId={actor.id}
                                        permissions={permissions}
                                        deliveryCapabilities={deliveryCapabilities}
                                        paymentOperations={paymentOperations}
                                    />
                                </div>
                            )}

                        {hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY)
                            && (order.orderStatus !== OrderStatus.DELIVERED)
                            && (order.deliveryPersonId === actor.id)
                            && (
                                <div className={styles.card}>
                                    <h3 style={{ fontSize: "1.1rem", fontWeight: 600, marginBottom: "1rem" }}>Ảnh minh chứng</h3>

                                    {/* BEFORE_DELIVERY */}
                                    <PhotoUploadSection
                                        orderId={order.id}
                                        photoType={PhotoType.BEFORE_DELIVERY}
                                        label="Ảnh trước khi giao (bắt buộc trước ĐANG GIAO)"
                                        existingPhotos={photosByType[PhotoType.BEFORE_DELIVERY]}
                                        disabled={
                                            !(allowedTransitions.includes(OrderStatus.DELIVERING)) &&
                                            !(order.orderDelivery === OrderDelivery.SELF_PICKUP && allowedTransitions.includes(OrderStatus.DELIVERED))
                                        }
                                    />

                                    {/* AFTER_DELIVERY */}
                                    <PhotoUploadSection
                                        orderId={order.id}
                                        photoType={PhotoType.AFTER_DELIVERY}
                                        label="Ảnh sau khi giao (bắt buộc trước ĐÃ GIAO)"
                                        existingPhotos={photosByType[PhotoType.AFTER_DELIVERY]}
                                        disabled={!allowedTransitions.includes(OrderStatus.DELIVERED)}
                                    />

                                    {/* RECEIPT */}
                                    <PhotoUploadSection
                                        orderId={order.id}
                                        photoType={PhotoType.RECEIPT}
                                        label="Ảnh phiếu giao hàng + chữ ký (bắt buộc trước ĐÃ GIAO)"
                                        existingPhotos={photosByType[PhotoType.RECEIPT]}
                                        disabled={!allowedTransitions.includes(OrderStatus.DELIVERED)}
                                    />
                                </div>)}

                        {/* Thông tin điều phối vận chuyển */}
                        <div className={styles.card}>
                            <DeliveryInfor
                                createById={order.createdBy.id}
                                deliveryAddress={order.deliveryAddress}
                                vehicleInfo={order.vehicleInfo}
                                deliveryPerson={order.deliveryPerson}
                                deliveryPersonId={order.deliveryPersonId}
                                dispatchNote={order.dispatchNote}
                                photos={order.photos}
                                userId={actor.id}
                                permissions={permissions}
                            />
                        </div>
                    </div>

                    {/* Cột phụ: Xử lý trạng thái, SLA và Timeline Log */}
                    <div className={styles.sideCol}>
                        {/* Hạn SLA */}
                        <div className={styles.card}>
                            <OrderSlaCard
                                slaDeadline={order.slaDeadline}
                                orderStatus={order.orderStatus}
                            />
                        </div>


                        {/* Timeline */}
                        <div className={styles.card}>
                            <OrderTimeline statusLogs={order.statusLogs} />
                        </div>


                    </div>

                </div>
            </div >
        </DirtyFormsProvider>
    );
}
