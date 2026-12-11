// ==============================================================
// =================== Page chi tiết đơn hàng ===================
// ==============================================================


import { requireActor, hasPermission } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";
import { getAssignableDrivers, getOrderByIdScoped } from "@/modules/orders/queries";
import { getOrderProductionHistory } from "@/modules/orders/productionQueries";
import { getPotentialTransitions } from "@/modules/orders/transitions";
import { PhotoType, OrderStatus, OrderDelivery } from "@prisma/client";
import { ArrowLeft } from "lucide-react";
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
import DeliveryPhotoSection from "./DeliveryPhotoSection";
import { DeleteOrder } from "@/shared/components/order/DeleteOrder";
import OrderDetailRealtimeRefresh from "./OrderDetailRealtimeRefresh";
import { DirtyFormsProvider } from "@/shared/context/DirtyFormsContext";
import type { OrderDeliveryCapabilities } from "@/permissions/orderDeliveryCapabilities";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { resolveCapabilitiesBatch } from "@/lib/authorization/resolve-capabilities.server";
import { loadOrderProduction, loadProductionSupplierCatalog } from "../production/productionPageData";
import { ProductionPanel } from "../production/ProductionPanel";
import { getProductionOrderPresentation, productionStageLabel } from "../production/productionPresentation";

// 
export default async function OrderDetailPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
    const actor = await requireActor();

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
    const orderContext = { createdById: order.createdById, deliveryPersonId: order.deliveryPersonId };
    const canDeleteOrder = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELETE, orderContext).allowed;
    const canEditBasic = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.BASIC_INFO_UPDATE, orderContext).allowed;
    const canManageTracking = authorizeBusinessAction(actor, BUSINESS_ACTIONS.TRACKING.LINK_CREATE, orderContext).allowed;

    const [{ detail: productionDetail, capabilities: productionCapabilities, canMarkNoStock, productionEvents }, productionHistory] = await Promise.all([
        loadOrderProduction(order.id, order.orderStatus === OrderStatus.CREATED),
        getOrderProductionHistory(order.id),
    ]);
    const supplierCatalog = await loadProductionSupplierCatalog(productionDetail, productionCapabilities, `/orders/${order.id}`, resolvedSearchParams);
    const productionPresentation = getProductionOrderPresentation(order, productionDetail, order.statusLogs);
    const canReturnToCut = productionPresentation.cutStage === "CUT" && order.orderStatus === OrderStatus.DELIVERING;

    // 4. Lấy danh sách trạng thái tiếp theo hợp lệ dựa trên State Machine
    const allowedTransitions = getPotentialTransitions(order.orderStatus, order.orderDelivery).filter((toStatus) => {
        if (canMarkNoStock && toStatus === OrderStatus.NO_STOCK) return false;
        if (productionDetail?.case && (toStatus === OrderStatus.PREPARING || (toStatus === OrderStatus.PREPARED && !canReturnToCut))) return false;
        const action = order.orderStatus === OrderStatus.CANCELLED && toStatus === OrderStatus.CREATED
            ? BUSINESS_ACTIONS.ORDER.STATUS_REOPEN
            : BUSINESS_ACTIONS.ORDER.STATUS_TRANSITION;
        return authorizeBusinessAction(actor, action, {
            createdById: order.createdById,
            deliveryPersonId: order.deliveryPersonId,
            orderStatus: order.orderStatus,
            paymentStatus: order.paymentStatus,
            toStatus,
        }).allowed;
    });
    const deliveryCapabilities: OrderDeliveryCapabilities = {
        canEditAddress: authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_ADDRESS_UPDATE, orderContext).allowed,
        canEditVehicle: authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_VEHICLE_UPDATE, orderContext).allowed,
        canEditDispatchNote: authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_DISPATCH_NOTE_UPDATE, orderContext).allowed,
        canAssignAnyDriver: authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_ASSIGN, { ...orderContext, targetDeliveryPersonId: actor.id + 1 }).allowed,
    };

    // 5. Lấy danh sách Shipper phục vụ khâu điều phối gán người giao
    const [shippersResult, vehicleOptions] = await Promise.all([
        deliveryCapabilities.canAssignAnyDriver ? getAssignableDrivers(actor) : null,
        deliveryCapabilities.canEditVehicle ? getActiveVehicleOptions(actor) : [],
    ]);
    const shippers = shippersResult?.success ? shippersResult.data : [];
    const paymentContext = { createdById: order.createdById, deliveryPersonId: order.deliveryPersonId };
    const canViewPaymentOperations = [
        BUSINESS_ACTIONS.PAYMENT.OPERATIONS_VIEW,
        BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE,
        BUSINESS_ACTIONS.PAYMENT.TRANSACTION_RECONCILE,
        BUSINESS_ACTIONS.PAYMENT.PROVIDER_REQUEST_RETRY,
    ].some((action) => authorizeBusinessAction(actor, action, paymentContext).allowed);
    const paymentCapabilities = {
        canView: authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.OPERATIONS_VIEW, paymentContext).allowed,
        canUpdate: authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.STATUS_UPDATE, paymentContext).allowed,
        canApprove: authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE, paymentContext).allowed,
    };
    const paymentOperations = canViewPaymentOperations
        ? await getPaymentOperations(orderId)
        : null;

    // 6. Xử lý dữ liệu photos để render ra UI - Hỗ trợ nhiều ảnh cùng 1 photoType
    const paymentEvidenceCount = order.photos.filter((photo) => photo.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT).length;
    const photoDeleteCapabilities = resolveCapabilitiesBatch(
        actor,
        BUSINESS_ACTIONS.ORDER.PHOTO_DELETE,
        order.photos.map((photo) => ({
            id: photo.id,
            context: {
                createdById: order.createdById,
                deliveryPersonId: order.deliveryPersonId,
                orderStatus: order.orderStatus,
                paymentStatus: order.paymentStatus,
                uploadedById: photo.uploadedById,
                photoKind: photo.photoType,
                paymentEvidenceCount,
            },
        })),
    );
    const photosWithCapabilities = order.photos.map((photo) => ({
        ...photo,
        canDelete: photoDeleteCapabilities.get(photo.id) ?? false,
    }));
    const photosByType: Record<PhotoType, typeof photosWithCapabilities> = {
        BEFORE_DELIVERY: photosWithCapabilities.filter(p => p.photoType === PhotoType.BEFORE_DELIVERY),
        AFTER_DELIVERY: photosWithCapabilities.filter(p => p.photoType === PhotoType.AFTER_DELIVERY),
        RECEIPT: photosWithCapabilities.filter(p => p.photoType === PhotoType.RECEIPT),
        CONFIRM_RECEIPT_PAYMENT: photosWithCapabilities.filter(p => p.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT),
    };

    return (
        <DirtyFormsProvider>
            <div style={{ padding: "1rem 0" }}>
                <OrderDetailRealtimeRefresh orderId={orderId} version={order.version} />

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
                    {canDeleteOrder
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
                                statusLabel={productionPresentation.statusLabel}
                                orderCode={order.orderCode}
                                createdAt={order.createdAt}
                                createdBy={order.createdBy}
                                customerName={order.customerName}
                                orderType={order.orderType}
                                orderDelivery={order.orderDelivery}
                                paymentStatus={order.paymentStatus}
                                salesNote={order.salesNote || null}
                                totalAmount={order.totalAmount?.toString() ?? null}
                                canEdit={canEditBasic}
                                canManageTracking={canManageTracking}
                            />
                        </div>

                        {/* production panel */}
                        {(productionDetail || canMarkNoStock) && (
                            <div className={styles.card}>
                                <ProductionPanel
                                    detail={productionDetail}
                                    canMarkNoStock={canMarkNoStock}
                                    orderId={order.id}
                                    orderVersion={order.version}
                                    supplierCatalog={supplierCatalog}
                                />
                            </div>
                        )}

                        {/* === Form xử lý hành động (Action Panel) === */}
                        {(Object.values(deliveryCapabilities).some(Boolean)
                            || allowedTransitions.length > 0
                            || canViewPaymentOperations
                            || paymentCapabilities.canUpdate
                            || paymentCapabilities.canApprove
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
                                        statusLabels={canReturnToCut ? { PREPARED: productionStageLabel.CUT } : undefined}
                                        shippers={shippers}
                                        vehicleOptions={vehicleOptions}
                                        initialAddress={order.deliveryAddress}
                                        initialVehicle={order.vehicleInfo}
                                        initialShipperId={order.deliveryPersonId}
                                        initialDispatchNote={order.dispatchNote}
                                        photos={photosWithCapabilities}
                                        actorId={actor.id}
                                        deliveryCapabilities={deliveryCapabilities}
                                        paymentOperations={paymentOperations}
                                        paymentCapabilities={paymentCapabilities}
                                    />
                                </div>
                            )}

                        {authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_PHOTO_UPLOAD, { ...orderContext, orderStatus: order.orderStatus, paymentStatus: order.paymentStatus, photoKind: PhotoType.BEFORE_DELIVERY }).allowed
                            && (
                                hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR)
                                    ? (order.orderStatus === OrderStatus.PREPARED || order.orderStatus === OrderStatus.DELIVERING || order.orderStatus === OrderStatus.DELIVERED)
                                    : (order.orderStatus === OrderStatus.PREPARED || order.orderStatus === OrderStatus.DELIVERING) && (order.deliveryPersonId === actor.id)
                            )
                            && (
                                <DeliveryPhotoSection isDelivered={order.orderStatus === OrderStatus.DELIVERED}>
                                    {/* BEFORE_DELIVERY: Hiện khi đơn chuẩn bị chuyển sang ĐANG GIAO (loại trừ SELF_PICKUP) */}
                                    {(allowedTransitions.includes(OrderStatus.DELIVERING) || (hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR) && (order.orderStatus === OrderStatus.DELIVERING || order.orderStatus === OrderStatus.DELIVERED))) && (
                                        <PhotoUploadSection
                                            orderId={order.id}
                                            photoType={PhotoType.BEFORE_DELIVERY}
                                            label="Ảnh trước khi giao (bắt buộc trước ĐANG GIAO)"
                                            existingPhotos={photosByType[PhotoType.BEFORE_DELIVERY]}
                                        />
                                    )}

                                    {/* AFTER_DELIVERY & RECEIPT: Hiện khi đơn chuẩn bị hoàn thành hoặc đã hoàn thành (cả DELIVERY lẫn SELF_PICKUP) */}
                                    {(allowedTransitions.includes(OrderStatus.DELIVERED) || (hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR) && order.orderStatus === OrderStatus.DELIVERED)) && (
                                        <>
                                            <PhotoUploadSection
                                                orderId={order.id}
                                                photoType={PhotoType.AFTER_DELIVERY}
                                                label="Ảnh sau khi giao (bắt buộc trước ĐÃ GIAO)"
                                                existingPhotos={photosByType[PhotoType.AFTER_DELIVERY]}
                                            />

                                            {order.orderDelivery !== OrderDelivery.SELF_PICKUP && (
                                                <PhotoUploadSection
                                                    orderId={order.id}
                                                    photoType={PhotoType.RECEIPT}
                                                    label="Ảnh phiếu giao hàng + chữ ký (bắt buộc trước ĐÃ GIAO)"
                                                    existingPhotos={photosByType[PhotoType.RECEIPT]}
                                                />
                                            )}
                                        </>
                                    )}
                                </DeliveryPhotoSection>
                            )}

                        {/* Thông tin điều phối vận chuyển */}
                        <div className={styles.card}>
                            <DeliveryInfor
                                deliveryAddress={order.deliveryAddress}
                                vehicleInfo={order.vehicleInfo}
                                deliveryPerson={order.deliveryPerson}
                                dispatchNote={order.dispatchNote}
                                photos={photosWithCapabilities}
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
                            <OrderTimeline statusLogs={order.statusLogs} statusLabels={productionPresentation.logLabels}
                                productionEvents={productionHistory ?? productionEvents} />
                        </div>


                    </div>

                </div>
            </div >
        </DirtyFormsProvider>
    );
}
