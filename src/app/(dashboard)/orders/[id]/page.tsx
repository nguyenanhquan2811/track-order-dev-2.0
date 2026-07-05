// ==============================================================
// =================== Page chi tiết đơn hàng ===================
// ==============================================================


import { auth } from "@/infrastructure/auth";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { getOrderById, getShippersList } from "@/modules/orders/queries";
import { getAllowedTransitions } from "@/modules/orders/transitions";
import { PhotoType, OrderStatus } from "@prisma/client";
import { ArrowLeft, Upload, Trash2 } from "lucide-react";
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
import { DeleteOrder } from "@/shared/components/order/DeleteOrder";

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
            // order.console.error(" dsadf ");
            
        );
    }

    // 4. Lấy danh sách trạng thái tiếp theo hợp lệ dựa trên State Machine
    const roleSlug = session!.user!.roleSlug;
    const allowedTransitions = getAllowedTransitions(order.orderStatus, roleSlug);

    // 5. Lấy danh sách Shipper phục vụ khâu điều phối gán người giao
    const shippers = await getShippersList();

    // 6. Xử lý dữ liệu photos để render ra UI
    const photosByType: Record<PhotoType, any> = {
        BEFORE_DELIVERY: order.photos.find(p => p.photoType === PhotoType.BEFORE_DELIVERY),
        AFTER_DELIVERY: order.photos.find(p => p.photoType === PhotoType.AFTER_DELIVERY),
        RECEIPT: order.photos.find(p => p.photoType === PhotoType.RECEIPT),

    } as any;

    // convert photos list => files list
    // const files = order.photos.map(photo => ({
    //     id: photo.id,
    //     url: `/api/photos/${photo.id}`,
    //     name: photo.photoType,
    // }));
    // const sla = getSlaIndicator(order.slaDeadline, order.orderStatus);

    return (
        <div style={{ padding: "1rem 0" }}>
            {/* Link quay lại trang dẫn */}
            <div style={{ marginBottom: "1rem" }}>
                <Link href={returnTo} className={styles.backLink}>
                    <ArrowLeft size={16} /> Quay lại
                </Link>
            </div>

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

                    {hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY) && (order.orderStatus !== "DELIVERED") && (
                        <div className={styles.card}>
                            <h3 style={{ fontSize: "1.1rem", fontWeight: 600, marginBottom: "1rem" }}>Ảnh minh chứng</h3>

                            {/* BEFORE_DELIVERY */}
                            <PhotoUploadSection
                                orderId={order.id}
                                photoType={PhotoType.BEFORE_DELIVERY}
                                label="Ảnh trước khi giao (bắt buộc trước DELIVERING)"
                                existingPhoto={photosByType[PhotoType.BEFORE_DELIVERY]}
                                disabled={order.orderStatus !== OrderStatus.PREPARED}
                            />

                            {/* AFTER_DELIVERY */}
                            <PhotoUploadSection
                                orderId={order.id}
                                photoType={PhotoType.AFTER_DELIVERY}
                                label="Ảnh sau khi giao (bắt buộc trước DELIVERED)"
                                existingPhoto={photosByType[PhotoType.AFTER_DELIVERY]}
                                disabled={order.orderStatus !== OrderStatus.DELIVERING}
                            />

                            {/* RECEIPT */}
                            <PhotoUploadSection
                                orderId={order.id}
                                photoType={PhotoType.RECEIPT}
                                label="Ảnh phiếu giao hàng + chữ ký (bắt buộc trước DELIVERED)"
                                existingPhoto={photosByType[PhotoType.RECEIPT]}
                                disabled={order.orderStatus !== OrderStatus.DELIVERING}
                            />
                        </div>)}

                    {/* Thông tin điều phối vận chuyển */}
                    <div className={styles.card}>
                        <DeliveryInfor
                            deliveryAddress={order.deliveryAddress}
                            vehicleInfo={order.vehicleInfo}
                            deliveryPerson={order.deliveryPerson}
                            dispatchNote={order.dispatchNote}
                            filePaths={[
                                photosByType[PhotoType.BEFORE_DELIVERY]?.filePath,
                                photosByType[PhotoType.AFTER_DELIVERY]?.filePath,
                                photosByType[PhotoType.RECEIPT]?.filePath,
                            ]}
                        />
                    </div>
                    {/* )} */}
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
function PhotoUploadSection({ orderId, photoType, label, existingPhoto, disabled, permissions }: any) {
    const deleteThisPhoto = existingPhoto ? deletePhotoAction.bind(null, existingPhoto.id) : null;
    return (
        <div style={{ marginBottom: "1.25rem", opacity: disabled ? 0.6 : 1 }}>
            <div style={{ fontSize: "0.85rem", fontWeight: 500, marginBottom: "0.35rem" }}>{label}</div>
            {existingPhoto ? (
                <div style={{ fontSize: "0.8rem", color: "#16a34a" }}>
                    ✓ Đã upload: {existingPhoto.filePath.split("/").pop()}
                    <div style={{ fontSize: "0.8rem", color: "#16a34a", marginBottom: "0.35rem" }}>
                        <ViewImage filePath={existingPhoto.filePath || "#"} />
                        {
                            <form action={deleteThisPhoto!}>
                                <button
                                    type="submit"
                                    className={styles.uploadBtn}
                                >
                                    <Trash2 size={14} />
                                    Delete
                                </button>
                            </form>
                        }
                    </div>
                </div>
            ) : ( //  nếu chưa có ảnh thì hiện form cho shipper upload
                <form action={uploadPhotoAction} >
                    {/* {hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_STATUS) && (<div> */}
                    <input type="hidden" name="orderId" value={orderId} />
                    <input type="hidden" name="photoType" value={photoType} />
                    <input type="file" name="file" accept="image/jpeg,image/png,image/webp" required disabled={disabled} capture="environment" />
                    <button type="submit" className={styles.uploadBtn} disabled={disabled}>
                        <Upload size={14} /> Upload
                    </button>
                    {/* </div>)} */}
                </form>
            )}
        </div>
    );
}

// Server Actions (inline for simplicity in this page)
async function uploadPhotoAction(formData: FormData) {
    "use server";
    const { uploadDeliveryPhotoAction } = await import("@/modules/deliveries/actions");
    await uploadDeliveryPhotoAction(formData);
}

// view image uploaded, param filePath is string file path (e.g "uploads/image.jpg") or url (e.g "http://localhost:3000/uploads/image.jpg")
export function ViewImage({ filePath }: { filePath: string }) {
    const fileUrl = filePath.startsWith('http') ? filePath : `/api/uploads/${filePath}`;
    return (
        <Link href={`/orders/viewImage?filePath=${encodeURIComponent(filePath)}`}>
            <img src={fileUrl} alt="Uploaded" style={{ maxWidth: "300px", maxHeight: "180px", borderRadius: "0.375rem", marginTop: "0.35rem" }} />
        </Link>
    );
}

// delete image uploaded
async function deletePhotoAction(photoId: number) {
    "use server";
    const { deleteDeliveryPhotoAction } = await import("@/modules/deliveries/actions");
    await deleteDeliveryPhotoAction(photoId);
}
