"use client";

import styles from "@/shared/components/order/detail.module.css";
import { useState } from "react";
import { ImageIcon } from "lucide-react";
import { ViewImageMulti } from "@/app/(dashboard)/orders/[id]/UploadImage";
import { PhotoType } from "@prisma/client";

type Props = {
    deliveryAddress: string | null;
    vehicleInfo: string | null;
    deliveryPerson: {
        name: string;
        phone_number: string;
    } | null;
    dispatchNote: string | null;
    photos: any[];
};

export default function DeliveryInfo({
    deliveryAddress,
    vehicleInfo,
    deliveryPerson,
    dispatchNote,
    photos = []
}: Props) {

    return (
        <div className={styles.card}>
            <h3 className={styles.cardTitle}>Thông tin Vận chuyển & Giao hàng</h3>
            <div className={styles.gridInfo}>
                {/* địa chỉ giao hàng */}
                <div className={styles.infoGroup}>
                    <span className={styles.label}>Địa chỉ giao nhận hàng</span>
                    <span className={styles.value}>{deliveryAddress || "(Chưa gán địa chỉ)"}</span>
                </div>

                {/* thông tin xe giao hàng */}
                <div className={styles.infoGroup}>
                    <span className={styles.label}>Thông tin xe giao</span>
                    <span className={styles.value}>{vehicleInfo || "(Chưa gán thông tin xe)"}</span>
                </div>

                {/* nhân viên giao hàng */}
                <div className={styles.infoGroup}>
                    <span className={styles.label}>Nhân viên giao nhận (Shipper)</span>
                    <span className={styles.value}>
                        {deliveryPerson
                            ? `${deliveryPerson.name} (${deliveryPerson.phone_number})`
                            : "(Chưa gán shipper)"}
                    </span>
                </div>

                {/* ghi chú điều phối */}
                <div className={styles.infoGroup}>
                    <span className={styles.label}>Ghi chú điều phối</span>
                    <span className={styles.value} style={{ fontStyle: "italic", fontWeight: "800", backgroundColor: "#FDE68A", color: "#001f75ff" }}>
                        {dispatchNote || "(Không có)"}
                    </span>
                </div>
            </div>
            <DisplayPhotos photos={photos} />
        </div>
    );
}

export function DisplayPhotos({ photos }: {
    photos: any[],
}) {
    const deliveryPhotos = photos.filter((photo) =>
        photo.photoType === PhotoType.BEFORE_DELIVERY ||
        photo.photoType === PhotoType.AFTER_DELIVERY ||
        photo.photoType === PhotoType.RECEIPT
    );
    const deliveryPhotoIds = deliveryPhotos.map((photo: any) => photo.id);

    const paymentPhotos = photos.filter((photo) =>
        photo.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT
    );
    const paymentPhotoIds = paymentPhotos.map((photo: any) => photo.id);

    const [selectedImage, setSelectedImage] = useState<string | null>(null);

    // xử lý phóng to ảnh (hỗ trợ cả string và object photo)
    const handleViewImage = (filePathOrPhoto: string | any) => {
        let filePath: string;
        if (typeof filePathOrPhoto === 'string') {
            filePath = filePathOrPhoto;
        } else {
            filePath = filePathOrPhoto.filePath;
        }

        if (!filePath) return;

        if (filePath.startsWith("http")) {
            setSelectedImage(filePath);
        } else {
            setSelectedImage(`/api/uploads/${filePath}`);
        }
    };

    return (
        <div className={styles.card}>
            {/* hình ảnh đính kèm */}
            <div className={styles.infoGroup} style={{ marginTop: "1rem" }}>
                <span className={styles.label}>File đính kèm</span>
                <div className={styles.fileContainer}>
                </div>

                <div className={styles.label}>
                    <ImageIcon size={16} style={{ marginRight: "0.5rem" }} />
                    HÌNH ẢNH GIAO HÀNG({deliveryPhotos?.length || 0})
                </div>

                {deliveryPhotos?.length > 0 ? (
                    <ViewImageMulti filePaths={deliveryPhotos?.map((photo: any) => photo.filePath)} photoIds={deliveryPhotoIds} />
                ) : (
                    <div className={styles.noPhotos} style={{ color: "var(--color-muted)", fontSize: "0.9rem", marginTop: "0.5rem" }}>
                        Chưa có hình ảnh minh chứng cho đơn hàng này.
                    </div>
                )}
                <div className={styles.label}>
                    <ImageIcon size={16} style={{ marginRight: "0.5rem" }} />
                    HÌNH ẢNH THANH TOÁN({paymentPhotos?.length || 0})
                </div>
                {paymentPhotos?.length > 0 ? (
                    <ViewImageMulti filePaths={paymentPhotos?.map((photo: any) => photo.filePath)} photoIds={paymentPhotoIds} />
                ) : (
                    <div className={styles.noPhotos} style={{ color: "var(--color-muted)", fontSize: "0.9rem", marginTop: "0.5rem" }}>
                        Chưa có hình ảnh thanh toán cho đơn hàng này.
                    </div>
                )}
            </div>

            {/* hiển thị modal ảnh */}

        </div>
    );
}
