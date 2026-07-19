"use client";

import { useState, useEffect } from "react";
import { updateOrderBasicInforAction } from "@/modules/orders/actions";
import { OrderDelivery, OrderType } from "@prisma/client";
import { ORDER_TYPE_DETAIL_LABELS, ORDER_DELIVERY_LABELS } from "@/modules/orders/transitions";
// import styles from "./detail.module.css";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
import { bg } from "zod/v4/locales";
import { wrap } from "module";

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

    // 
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
        <div>
            {isEditing ? (
                <div style={editableInfor}>
                    {error && <div style={errorDisplay}>{error}</div>}

                    {/* Số chứng từ  */}
                    <div style={editableField}>
                        <label>Số chứng từ</label> <br />
                        <input
                            type="text"
                            value={localOrderCode} // SỬA: Dùng State thay vì Props
                            onChange={(e) => setLocalOrderCode(e.target.value)}
                            disabled
                        // style={disabledInput}
                        />
                    </div>

                    {/* Tên khách hàng */}
                    <div style={editableField}>
                        <label>Tên khách hàng</label> <br />
                        <input
                            type="text"
                            value={localCustomerName} // SỬA: Dùng State thay vì Props
                            onChange={(e) => setLocalCustomerName(e.target.value)}
                            placeholder="Nhập tên khách hàng"
                            required
                        />
                    </div>

                    {/* Loại đơn hàng */}
                    <div style={editableField}>
                        <label>Loại đơn hàng</label> <br />
                        <select
                            value={localOrderType} // SỬA: Dùng State thay vì Props
                            onChange={(e) => setLocalOrderType(e.target.value as OrderType)}
                        >
                            <option value="NORMAL4">{ORDER_TYPE_DETAIL_LABELS.NORMAL4}</option>
                            <option value="NORMAL6">{ORDER_TYPE_DETAIL_LABELS.NORMAL6}</option>
                            <option value="NORMAL8">{ORDER_TYPE_DETAIL_LABELS.NORMAL8}</option>
                            <option value="URGENT">{ORDER_TYPE_DETAIL_LABELS.URGENT}</option>
                        </select>
                    </div>

                    {/* Phương thức nhận hàng */}
                    <div style={editableField}>
                        <label>Phương thức nhận hàng</label> <br />
                        <select
                            value={localOrderDelivery} // SỬA: Dùng State thay vì Props
                            onChange={(e) => setLocalOrderDelivery(e.target.value as OrderDelivery)}
                        >
                            <option value="DELIVERY">🚚 Nhà máy vận chuyển</option>
                            <option value="SELF_PICKUP">🏠 Khách tự đến lấy</option>
                        </select>
                    </div>

                    {/* Ghi chú bán hàng */}
                    <div style={editableField}>
                        <label>Ghi chú bán hàng</label> <br />
                        <textarea
                            value={localSalesNote}
                            onChange={(e) => setLocalSalesNote(e.target.value)}
                            placeholder="Ghi chú của Sales"
                            rows={3}
                        />
                    </div>

                    {/* Nút lưu và hủy */}
                    <div style={buttonGroup}>
                        <button
                            style={saveButton}
                            onClick={handleUpdate}
                            disabled={isLoading} // Chặn bấm liên tục khi đang lưu
                        >
                            {isLoading ? "Đang lưu..." : "Lưu thay đổi"}
                        </button>
                        <button
                            style={cancelButton}
                            onClick={() => setIsEditing(false)}
                            disabled={isLoading}
                        >
                            Hủy
                        </button>
                    </div>
                </div>
            ) : (
                <button style={editButton} onClick={() => setIsEditing(true)}>
                    ✏️ Chỉnh sửa
                </button>
            )}
        </div>
    );
}

/* New styles for OrderBasicInforEdit */
/* css tại đây để đóng gói dễ quản lý component*/
const editableInfor: React.CSSProperties = {
    position: "fixed", zIndex: "100",
    top: "80px",
    transform: "translateX(-50%)",
    left: "50%",
    minWidth: "20rem",

    background: "rgba(255, 255, 255, 0.2)",
    backdropFilter: "blur(12px)",
    borderRadius: "0.75rem",
    padding: "1.5rem",
    boxShadow: "0 8px 32px rgba(0, 0, 0, 0.1)",
    display: "flex",
    flexDirection: "column",
    gap: "1rem",
};

const errorDisplay: React.CSSProperties = {
    color: "var(--color - danger)",
    background: "rgba(255, 0, 0, 0.08)",
    padding: "0.5rem",
    borderRadius: "0.4rem",
    fontWeight: "600",
};

const editableField: React.CSSProperties = {
    fontWeight: "600",
    marginBottom: "0.3rem",
    display: "block",
};

const disabledInput: React.CSSProperties = {
    background: "var(--color - bg)",
    color: "var(--color - muted)",
    cursor: "not-allowed",
}


// chung
const cancelButtonVssaveButton: React.CSSProperties = {
    padding: "0.75rem 1.5rem",
    borderRadius: "0.4rem",
    border: "none",
    fontWeight: "600",
    cursor: "pointer",
    transition: "transform 0.2s, background-color 0.2s",
    color: "#fff",

};

// button save
const saveButton: React.CSSProperties = {
    ...cancelButtonVssaveButton,
    background: "var(--color-primary)",
};
// hover
const saveButtonHover: React.CSSProperties = {
    ...saveButton,
    background: "var(--color-primary-dark)",
    transform: "translateY(-2px)",
};

// button cancel
const cancelButton: React.CSSProperties = {
    ...cancelButtonVssaveButton,
    background: "var(--color-danger)",
}
// hover
const cancelButtonHover: React.CSSProperties = {
    ...cancelButtonVssaveButton,
    background: "var(--color-danger-dark)",
    transform: "translateY(-2px)",
};

// button edit
const editButton: React.CSSProperties = {
    background: "var(--color-primary)",
    color: "var(--color-surface)",
    border: "1px solid var(--color-primary)",
    borderRadius: "0.5rem",
    padding: "0.5rem 1rem",
    cursor: "pointer",
    transition: "background 0.2s, color 0.2s",
    zIndex: 999,
}
// hover
const editButtonHover: React.CSSProperties = {
    ...editButton,
    background: "var(--color-primary)",
    color: "#fff",
}

const buttonGroup: React.CSSProperties = {
    display: "flex",
    flexWrap: "nowrap",
    gap: "0.5rem",
}
