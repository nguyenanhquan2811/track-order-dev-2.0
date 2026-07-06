"use client";

import { useState, useEffect } from "react";
import { updateOrderBasicInforAction } from "@/modules/orders/actions";
import { OrderDelivery, OrderType } from "@prisma/client";
import styles from "./detail.module.css";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";

type orderProps = {
    orderId: number;
    orderCode: string;
    customerName: string;
    orderType: string;
    orderDelivery: string;
    salesNote: string | null;
    permissions: string[];
};

export default function OrderBasicInforEdit({
    orderId,
    orderCode,
    customerName,
    orderType,
    orderDelivery,
    salesNote,
    permissions,
}: orderProps) {
    const [isEditing, setIsEditing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);

    // Đổi tên state cho rõ ràng và dễ bảo trì hơn
    const [localOrderCode, setLocalOrderCode] = useState(orderCode);
    const [localCustomerName, setLocalCustomerName] = useState(customerName);
    const [localOrderType, setLocalOrderType] = useState<OrderType>(orderType as OrderType);
    const [localOrderDelivery, setLocalOrderDelivery] = useState<OrderDelivery>(orderDelivery as OrderDelivery);
    const [localSalesNote, setLocalSalesNote] = useState(salesNote || "");

    // Đồng bộ lại state nếu dữ liệu mới được fetch từ server gán vào props
    useEffect(() => {
        setLocalOrderCode(orderCode);
        setLocalCustomerName(customerName);
        setLocalOrderType(orderType as OrderType);
        setLocalOrderDelivery(orderDelivery as OrderDelivery);
        setLocalSalesNote(salesNote || "");
    }, [orderId, orderCode, customerName, orderType, orderDelivery, salesNote]);

    // Kiểm tra quyền chỉnh sửa đơn hàng
    if (!hasPermission(permissions, PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC)) {
        return null;
    }

    async function handleUpdate() {
        setError(null);
        setIsLoading(true);

        const formData = {
            orderId,
            orderCode: localOrderCode.trim(),
            customerName: localCustomerName.trim(),
            orderType: localOrderType,
            orderDelivery: localOrderDelivery,
            salesNote: localSalesNote.trim() || undefined,
        };

        const result = await updateOrderBasicInforAction(formData);
        setIsLoading(false);

        if (result.success) {
            setIsEditing(false);
            window.location.reload(); // Hoặc dùng router.refresh() của Next.js nếu tối ưu hơn
        } else {
            setError(result.error || "Có lỗi xảy ra khi cập nhật đơn hàng.");
        }
    }

    return (
        <div style={{ position: "relative", zIndex: 1 }}>
            {isEditing ? (
                <div className={styles.editableInfor}>
                    {error && <div className={styles.error}>{error}</div>}

                    <div className={styles.editableField}>
                        <label>Số chứng từ</label>
                        <input
                            type="text"
                            value={localOrderCode} // SỬA: Dùng State thay vì Props
                            onChange={(e) => setLocalOrderCode(e.target.value)}
                            disabled
                            className={styles.disabledInput}
                        />
                    </div>

                    <div className={styles.editableField}>
                        <label>Tên khách hàng</label>
                        <input
                            type="text"
                            value={localCustomerName} // SỬA: Dùng State thay vì Props
                            onChange={(e) => setLocalCustomerName(e.target.value)}
                            placeholder="Nhập tên khách hàng"
                            required
                        />
                    </div>

                    <div className={styles.editableField}>
                        <label>Loại đơn hàng</label>
                        <select
                            value={localOrderType} // SỬA: Dùng State thay vì Props
                            onChange={(e) => setLocalOrderType(e.target.value as OrderType)}
                        >
                            <option value="NORMAL">Bình thường</option>
                            <option value="URGENT">Gấp</option>
                        </select>
                    </div>

                    <div className={styles.editableField}>
                        <label>Phương thức nhận hàng</label>
                        <select
                            value={localOrderDelivery} // SỬA: Dùng State thay vì Props
                            onChange={(e) => setLocalOrderDelivery(e.target.value as OrderDelivery)}
                        >
                            <option value="DELIVERY">Nhà máy vận chuyển</option>
                            <option value="SELF_PICKUP">Khách tự đến lấy</option>
                        </select>
                    </div>

                    <div className={styles.editableField}>
                        <label>Ghi chú bán hàng</label>
                        <textarea
                            value={localSalesNote}
                            onChange={(e) => setLocalSalesNote(e.target.value)}
                            placeholder="Ghi chú của Sales"
                            rows={3}
                        />
                    </div>

                    <div className={styles.buttonGroup}>
                        <button
                            className={styles.saveButton}
                            onClick={handleUpdate}
                            disabled={isLoading} // Chặn bấm liên tục khi đang lưu
                        >
                            {isLoading ? "Đang lưu..." : "Lưu thay đổi"}
                        </button>
                        <button
                            className={styles.cancelButton}
                            onClick={() => setIsEditing(false)}
                            disabled={isLoading}
                        >
                            Hủy
                        </button>
                    </div>
                </div>
            ) : (
                <button className={styles.editButton} onClick={() => setIsEditing(true)}>
                    ✏️ Chỉnh sửa thông tin
                </button>
            )}
        </div>
    );
}
