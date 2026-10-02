"use client";

import { useState, type ReactNode } from "react";
import styles from "@/shared/components/order/orderDetail.module.css";

interface DeliveryPhotoSectionProps {
    isDelivered: boolean;
    children: ReactNode;
}

export default function DeliveryPhotoSection({
    isDelivered,
    children,
}: DeliveryPhotoSectionProps) {
    const [isEditing, setIsEditing] = useState(false);

    return (
        <div className={styles.card}>
            <div
                style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.75rem",
                    flexWrap: "wrap",
                    marginBottom: isDelivered && !isEditing ? 0 : "1rem",
                }}
            >
                <h3 style={{ fontSize: "1.1rem", fontWeight: 600, margin: 0 }}>Ảnh minh chứng</h3>
                {isDelivered && (
                    <button
                        type="button"
                        onClick={() => setIsEditing((prev) => !prev)}
                        className={isEditing ? "btn-edit-delivery-photo-hide" : "btn-edit-delivery-photo"}
                    >
                        {isEditing ? "Ẩn đi" : "Chỉnh sửa ảnh giao hàng"}
                    </button>
                )}
            </div>

            {(!isDelivered || isEditing) && children}
        </div>
    );
}
