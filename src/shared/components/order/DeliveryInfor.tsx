"use client";

import styles from "@/shared/components/order/detail.module.css";
import { useState, useEffect } from "react";
import { ImageIcon, Image as ImageUpload } from "lucide-react";

type Props = {
    deliveryAddress: string | null;
    vehicleInfo: string | null;
    deliveryPerson: {
        name: string;
        phone_number: string;
    } | null;
    dispatchNote: string | null;
    filePaths: string[];
};

export default function DeliveryInfo({
    deliveryAddress,
    vehicleInfo,
    deliveryPerson,
    dispatchNote,
    filePaths
}: Props) {

    const [selectedImage, setSelectedImage] = useState<string | null>(null);


    // xử lý phóng to ảnh
    const handleViewImage = (filePath: string) => {
        if (filePath.startsWith("http")) return setSelectedImage(filePath);
        return setSelectedImage(`/api/uploads/${filePath}`);
    };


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
                    <span className={styles.value} style={{ fontStyle: "italic" }}>
                        {dispatchNote || "(Không có)"}
                    </span>
                </div>
            </div>

            {/* hình ảnh đính kèm */}
            <div className={styles.infoGroup} style={{ marginTop: "1rem" }}>
                <span className={styles.label}>File đính kèm</span>
                <div className={styles.fileContainer}>
                </div>

                <div className={styles.label}>
                    <ImageIcon size={16} style={{ marginRight: "0.5rem" }} />
                    HÌNH ẢNH({filePaths?.length})
                </div>

                {filePaths.filter(Boolean).length > 0 ? (
                    <div style={{
                        display: "flex",
                        gap: "12px",
                        flexWrap: "wrap",
                        marginTop: "0.75rem",
                    }}>
                        {filePaths.filter(Boolean).map((filePath, index) => {
                            const fileUrl = filePath.startsWith("http") ? filePath : `/api/uploads/${filePath}`;
                            return (
                                <div
                                    key={index}
                                    className={styles.photo}
                                    onClick={() => handleViewImage(filePath)}
                                    style={{ cursor: "pointer" }}
                                >
                                    <img
                                        src={fileUrl}
                                        alt="Hình ảnh minh chứng"
                                        style={{
                                            width: "120px",
                                            height: "120px",
                                            objectFit: "cover",
                                            borderRadius: "0.5rem",
                                            border: "1px solid var(--color-border)",
                                            transition: "transform 0.2s, box-shadow 0.2s"
                                        }}
                                        onError={(e) => {
                                            (e.target as HTMLImageElement).src = '/file.svg';
                                        }}
                                    />
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <div className={styles.noPhotos} style={{ color: "var(--color-muted)", fontSize: "0.9rem", marginTop: "0.5rem" }}>
                        Chưa có hình ảnh minh chứng cho đơn hàng này.
                    </div>
                )}
            </div>

            {/* hiển thị modal ảnh */}
            {selectedImage && (
                <div
                    style={{
                        position: "fixed",
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        backgroundColor: "rgba(0, 0, 0, 0.95)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        zIndex: 10000,
                        padding: "1rem",
                    }}
                    onClick={() => setSelectedImage(null)}
                >
                    <div
                        style={{
                            position: "relative",
                            maxWidth: "100%",
                            maxHeight: "100vh",
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center"
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            onClick={() => setSelectedImage(null)}
                            style={{
                                position: "absolute",
                                top: "-50px",
                                right: "10px",
                                background: "rgba(255,255,255,0.1)",
                                color: "white",
                                border: "none",
                                padding: "8px 16px",
                                borderRadius: "9999px",
                                cursor: "pointer",
                                fontSize: "0.9rem",
                                display: "flex",
                                alignItems: "center",
                                gap: "6px",
                                zIndex: 10,
                            }}
                        >
                            ✕ Đóng
                        </button>

                        <img
                            src={selectedImage}
                            alt="Preview"
                            style={{
                                maxWidth: "100%",
                                maxHeight: "85vh",
                                borderRadius: "12px",
                                boxShadow: "0 25px 50px -12px rgb(0 0 0 / 0.4)",
                                objectFit: "contain",
                            }}
                            onError={(e) => {
                                (e.target as HTMLImageElement).style.display = 'none';
                            }}
                        />

                        <div style={{
                            color: "#aaa",
                            fontSize: "0.8rem",
                            marginTop: "1rem",
                            textAlign: "center"
                        }}>
                            Nhấn ngoài để đóng • Ảnh có thể được tải về bằng cách click chuột phải
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
}