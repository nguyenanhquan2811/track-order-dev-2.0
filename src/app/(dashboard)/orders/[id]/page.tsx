// ==============================================================
// =================== Page chi tiết đơn hàng ===================
// ==============================================================


import { auth } from "@/infrastructure/auth";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { getOrderById, getShippers } from "@/modules/orders/queries";
import { getAllowedTransitions } from "@/modules/orders/transitions";
import { PhotoType, OrderStatus, OrderDelivery } from "@prisma/client";
import { ArrowLeft } from "lucide-react";
import { hasPermission } from "@/permissions/guards";

import Link from "next/link";
import OrderActionPanel from "./OrderActionPanel";
import styles from "./detail.module.css";

// components
import DeliveryInfor from "@/shared/components/order/DeliveryInfor";
import OrderBasicInfor from "@/shared/components/order/OrderBasicInfor";
import OrderSlaCard from "@/shared/components/order/OrderSlaCard";
import OrderTimeline from "@/shared/components/order/OrderTimeline";
import NotFound from "@/shared/components/404Page";
import PhotoUploadSection from "@/app/(dashboard)/orders/[id]/UploadImage"
import { DeleteOrder } from "@/shared/components/order/DeleteOrder";
import { RefreshButton } from "@/shared/components/RefreshButton";

// 
export default async function OrderDetailPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
    const session = await auth();
    // 1. Double check permission xem chi tiết đơn hàng 
    requirePermission(session, PERMISSIONS.ORDER.VIEW_DETAIL);

    const resolvedParams = await params;
    const orderId = Number(resolvedParams.id);

    // 2. Lấy URL để quay lại (từ searchParams)
    const resolvedSearchParams = await searchParams;
    const returnTo = typeof resolvedSearchParams.returnTo === 'string' ? resolvedSearchParams.returnTo : '/orders';

    // 3. Lấy dữ liệu chi tiết đơn hàng và kiểm tra Data Isolation
    const order = await getOrderById(orderId, session);

    // nếu không có đơn hàng => 404 (do rls hoặc ko tồn tại)
    if (!order) {
        return (
            <NotFound href={returnTo} />
        );
    }

    // 4. Lấy danh sách trạng thái tiếp theo hợp lệ dựa trên State Machine
    const permissions = session!.user!.permissions;
    const allowedTransitions = getAllowedTransitions(order.orderStatus, order.orderDelivery, permissions);

    // 5. Lấy danh sách Shipper phục vụ khâu điều phối gán người giao
    const shippers = await getShippers();

    // 6. Xử lý dữ liệu photos để render ra UI - Hỗ trợ nhiều ảnh cùng 1 photoType
    const photosByType: Record<PhotoType, any[]> = {
        BEFORE_DELIVERY: order.photos.filter(p => p.photoType === PhotoType.BEFORE_DELIVERY),
        AFTER_DELIVERY: order.photos.filter(p => p.photoType === PhotoType.AFTER_DELIVERY),
        RECEIPT: order.photos.filter(p => p.photoType === PhotoType.RECEIPT),
        CONFIRM_RECEIPT_PAYMENT: order.photos.filter(p => p.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT),
    };

    // convert photos list => files list
    // const files = order.photos.map(photo => ({
    //     id: photo.id,
    //     url: `/api/photos/${photo.id}`,
    //     name: photo.photoType,
    // }));
    // const sla = getSlaIndicator(order.slaDeadline, order.orderStatus);

    return (
        <div style={{ padding: "1rem 0" }}>
            <RefreshButton
                enableAutoRefreshOnVisible={true}
            />

            {/* Link quay lại trang dẫn */}
            <div style={{ marginBottom: "1rem" }}>
                <Link href={returnTo} className={styles.backLink}>
                    <ArrowLeft size={16} /> Quay lại
                </Link>
            </div>

            {/* <RefreshButton
                url={`/orders/${orderId}?returnTo=${returnTo}`}
                label="Làm mới trang"
            /> */}

            {/* display permission of user */}
            {/* <div className={styles.container} style={{ gridTemplateColumns: `0.5fr 0.5fr 0.5fr 0.5fr 0.5fr`, width: "100%", fontSize: "0.75rem" }}>
                {session?.user?.permissions.map((permission) => (
                    <span style={{ width: "30px" }} key={permission}>{permission}</span>
                ))}
            </div> */}

            {/*  */}
            <div className={styles.container}>
                {/* main infor */}
                <div className={styles.mainCol}>

                    {/* basic infor */}
                    <div className={styles.card}>
                        <OrderBasicInfor
                            orderId={order.id}
                            orderStatus={order.orderStatus}
                            orderCode={order.orderCode}
                            createdAt={order.createdAt}
                            createdBy={order.createdBy}
                            customerName={order.customerName}
                            orderType={order.orderType}
                            orderDelivery={order.orderDelivery}
                            paymentStatus={order.paymentStatus}
                            salesNote={order.salesNote || null}
                            permissions={session?.user?.permissions ?? []}
                        />
                    </div>


                    {/* === Form xử lý hành động (Action Panel) === */}
                    {hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.UPDATE_STATUS) && (
                        <div className={styles.card}>
                            <OrderActionPanel
                                orderId={order.id}
                                currentStatus={order.orderStatus}
                                currentPaymentStatus={order.paymentStatus}
                                allowedTransitions={allowedTransitions}
                                shippers={shippers}
                                initialAddress={order.deliveryAddress}
                                initialVehicle={order.vehicleInfo}
                                initialShipperId={order.deliveryPersonId}
                                initialDispatchNote={order.dispatchNote}
                                photos={order.photos}
                                session={session}
                            />
                        </div>)}

                    {hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY)
                        && (order.orderStatus !== "DELIVERED")
                        && (order.deliveryPersonId === session?.user.id)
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
                            createById={session?.user?.id ?? 0}
                            deliveryAddress={order.deliveryAddress}
                            vehicleInfo={order.vehicleInfo}
                            deliveryPerson={order.deliveryPerson}
                            deliveryPersonId={order.deliveryPersonId}
                            dispatchNote={order.dispatchNote}
                            photos={order.photos}
                            userId={session?.user?.id ?? 0}
                            permissions={session?.user?.permissions ?? []}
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

                    {/* delete order */}
                    <DeleteOrder orderId={order.id} />
                </div>
            </div>
        </div >
    );
}

// ==============================================================================================================
// === Helper components and functions ==========================================================================
// change infor on order basic infor
