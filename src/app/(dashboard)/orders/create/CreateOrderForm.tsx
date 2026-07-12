"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createOrderAction } from "@/modules/orders/actions";
import { createOrderSchema } from "@/modules/orders/schema";
import { OrderType, OrderDelivery, PaymentStatus } from "@prisma/client";
import { ORDER_DELIVERY_LABELS, ORDER_TYPE_DETAIL_LABELS, PAYMENT_LABELS } from "@/modules/orders/transitions";
import Link from "next/link";
import styles from "./create.module.css";
import Loading from "@/shared/components/Loading";
import PhotoUploadSection from "../[id]/UploadImage";

export default function CreateOrderForm() {
    const router = useRouter();
    const [orderCode, setOrderCode] = useState("");
    const [customerName, setCustomerName] = useState("");
    const [orderType, setOrderType] = useState<OrderType>("NORMAL4");
    const [orderDelivery, setOrderDelivery] = useState<OrderDelivery>("DELIVERY");
    const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("NOT_CONFIRMED");
    const [salesNote, setSalesNote] = useState("");

    const [error, setError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError(null);

        // 1. Validate phía Client bằng Zod schema
        const formData = {
            // Tự động hóa viết hoa mã đơn, thêm 'BH' ở đầu mã nếu mã chỉ có số.
            orderCode: orderCode.trim().toUpperCase().startsWith('BH') ?
                orderCode.trim().toUpperCase() :
                'BH' + orderCode.trim().toUpperCase(),
            // auto uppercase for customer name
            customerName: customerName.trim().split(' ').map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' '),
            orderType,
            orderDelivery,
            paymentStatus,
            salesNote: salesNote.trim() || undefined,
        };

        // 1.1 Zod sẽ check xem có lỗi hay không , nếu có lỗi thì sẽ return về ngay lập tức 
        // Điều này giúp tránh gọi API khi dữ liệu không hợp lệ
        // validated.success là true nếu không có lỗi, false nếu có lỗi
        const validated = createOrderSchema.safeParse(formData);
        if (!validated.success) {
            setError(validated.error.issues[0].message);
            return;
        }

        // 2. Gọi Server Action để tạo đơn hàng
        setIsSubmitting(true);
        try {
            const result = await createOrderAction(formData);
            if (!result.success) {
                setError(result.error || "Có lỗi xảy ra khi tạo đơn hàng.");
                return;
            }
            // if orderDelivery is SELF_PICKUP, auto set status order to self pickup

            // Tạo thành công: chuyển hướng đến đơn mới tạo
            router.push(`/orders/${result.orderId}`);
            router.refresh();
        } catch (err) {
            console.error("Lỗi submit form:", err);
            setError("Lỗi kết nối máy chủ. Vui lòng thử lại sau.");
        } finally {
            setIsSubmitting(false);
        }
    }

    return (
        <form className={styles.form} onSubmit={handleSubmit}>
            {/* Hiển thị lỗi */}
            {error && <div className={styles.error}>{error}</div>}

            {/* Hiển thị loading khi đang submit */}
            {isSubmitting && <Loading />}

            {/* Số chứng từ */}
            <div className={styles.field}>
                <label className={styles.label} htmlFor="orderCode">
                    Số chứng từ (Số BH) <span style={{ color: "var(--color-danger)" }}>*</span>
                </label>
                <input
                    type="text"
                    id="orderCode"
                    value={orderCode}
                    onChange={(e) => setOrderCode(e.target.value)}
                    placeholder="VD: BH86868"
                    className={styles.input}
                    required
                    disabled={isSubmitting}
                />
                <span style={{ fontSize: "0.75rem", color: "var(--color-muted)" }}>
                    Chỉ cần nhập số hóa đơn, hệ thống sẽ tự động thêm BH vào đầu.
                </span>
            </div>

            {/* Khách hàng */}
            <div className={styles.field}>
                <label className={styles.label} htmlFor="customerName">
                    Tên khách hàng <span style={{ color: "var(--color-danger)" }}>*</span>
                </label>
                <input
                    type="text"
                    id="customerName"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Nhập tên công ty hoặc cá nhân mua hàng"
                    className={styles.input}
                    required
                    disabled={isSubmitting}
                />
            </div>

            {/* Hàng ngang: Loại đơn & Nhận hàng */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                {/* Loại đơn */}
                <div className={styles.field}>
                    <label className={styles.label} htmlFor="orderType">
                        Loại đơn hàng
                    </label>
                    <select
                        id="orderType"
                        value={orderType}
                        onChange={(e) => setOrderType(e.target.value as OrderType)}
                        className={styles.select}
                        disabled={isSubmitting}
                    >
                        <option value="URGENT">{ORDER_TYPE_DETAIL_LABELS[OrderType.URGENT]}</option>
                        <option value="NORMAL4">{ORDER_TYPE_DETAIL_LABELS[OrderType.NORMAL4]}</option>
                        <option value="NORMAL6">{ORDER_TYPE_DETAIL_LABELS[OrderType.NORMAL6]}</option>
                        <option value="NORMAL8">{ORDER_TYPE_DETAIL_LABELS[OrderType.NORMAL8]}</option>
                    </select>
                </div>

                {/* Phương thức giao hàng */}
                <div className={styles.field}>
                    <label className={styles.label} htmlFor="orderDelivery">
                        Phương thức nhận hàng
                    </label>
                    <select
                        id="orderDelivery"
                        value={orderDelivery}
                        onChange={(e) => setOrderDelivery(e.target.value as OrderDelivery)}
                        className={styles.select}
                        disabled={isSubmitting}
                    >
                        <option value="DELIVERY">{ORDER_DELIVERY_LABELS[OrderDelivery.DELIVERY]}</option>
                        <option value="SELF_PICKUP">{ORDER_DELIVERY_LABELS[OrderDelivery.SELF_PICKUP]}</option>
                    </select>
                </div>
            </div>

            {/* Trạng thái thanh toán */}
            <div className={styles.field}>
                <label className={styles.label} htmlFor="paymentStatus">
                    Trạng thái thanh toán
                </label>
                <select
                    id="paymentStatus"
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                    className={styles.select}
                    disabled={isSubmitting}
                >
                    <option value="NOT_CONFIRMED">{PAYMENT_LABELS[PaymentStatus.NOT_CONFIRMED]}</option>
                    <option value="PAY_LATER">{PAYMENT_LABELS[PaymentStatus.PAY_LATER]}</option>
                    <option value="DEBT">{PAYMENT_LABELS[PaymentStatus.DEBT]}</option>
                    {/* <option value="PAID">{PAYMENT_LABELS[PaymentStatus.PAID]}</option> */}
                </select>
            </div>

            {/* Ghi chú của Sales */}
            <div className={styles.field}>
                <label className={styles.label} htmlFor="salesNote">
                    Ghi chú đơn hàng (Sales Note)
                </label>
                <textarea
                    id="salesNote"
                    value={salesNote}
                    onChange={(e) => setSalesNote(e.target.value)}
                    placeholder="Nhập ghi chú đóng gói, yêu cầu đặc biệt..."
                    className={styles.textarea}
                    disabled={isSubmitting}
                />
            </div>

            {/* Actions */}
            <div className={styles.actions}>
                <Link href="/orders" className={styles.cancelBtn}>
                    Hủy bỏ
                </Link>
                <button type="submit" className={styles.submitBtn} disabled={isSubmitting}>
                    {isSubmitting ? "Đang tạo đơn..." : "Tạo đơn hàng"}
                </button>
            </div>
        </form>
    );
}
