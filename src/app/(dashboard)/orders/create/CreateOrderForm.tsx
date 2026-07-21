"use client";

import { FormEvent, useState, useEffect, DragEvent, ClipboardEvent } from "react";
import { useRouter } from "next/navigation";
import { createOrderAction } from "@/modules/orders/actions";
import { createOrderSchema } from "@/modules/orders/schema";
import { OrderType, OrderDelivery, PaymentStatus } from "@prisma/client";
import { ORDER_DELIVERY_LABELS, ORDER_TYPE_DETAIL_LABELS, PAYMENT_LABELS } from "@/modules/orders/transitions";
import { Camera, Upload, Loader2 } from "lucide-react";
import Link from "next/link";
import styles from "./create.module.css";
import Loading from "@/shared/components/Loading";
import { compressImage } from "../[id]/UploadImage";

export default function CreateOrderForm() {
    const router = useRouter();
    const [orderCode, setOrderCode] = useState("");
    const [customerName, setCustomerName] = useState("");
    const [orderType, setOrderType] = useState<OrderType>("NORMAL4");
    const [orderDelivery, setOrderDelivery] = useState<OrderDelivery>("DELIVERY");
    const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("NOT_CONFIRMED");
    const [salesNote, setSalesNote] = useState("");
    const [files, setFiles] = useState<File[]>([]);

    const [error, setError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isOver, setIsOver] = useState(false);
    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => {
        setIsMobile(window.innerWidth < 768);
        const handleResize = () => setIsMobile(window.innerWidth < 768);
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, []);

    // Xử lý khi thêm ảnh vào form
    const handleAddFiles = async (newFiles: FileList | File[]) => {
        if (isSubmitting || !newFiles || newFiles.length === 0) return;

        // lọc các file không phải ảnh
        const fileArray = Array.from(newFiles).filter(file => {
            // ios vs Desktop trình duyệt 
            if (file.type.startsWith("image/")) return true;

            // android khi chọn ảnh
            const ext = file.name.split(".").pop()?.toLowerCase();
            return ["jpg", "jpeg", "png", "webp", "heic"].includes(ext || "");
        });

        setIsSubmitting(true);
        // nén ảnh
        const compressedFiles = await Promise.all(
            fileArray.map(async (file) => {
                // Only compress images to reduce upload size (especially HEIC/HEIF)
                return compressImage(file, 1280, 0.4);
            })
        );

        // Update danh sách ảnh
        if (compressedFiles.length > 0) {
            setFiles(prev => [...prev, ...compressedFiles]);
        }
        setIsSubmitting(false);
    };

    // Xử lý khi kéo thả ảnh
    const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        if (!isSubmitting) setIsOver(true);
    };

    // Xử lý khi kéo thả ảnh
    const handleDragLeave = () => {
        setIsOver(false);
    };

    // Xử lý khi kéo thả ảnh
    const handleDrop = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsOver(false);
        if (!isSubmitting && e.dataTransfer.files) {
            handleAddFiles(e.dataTransfer.files);
        }
    };

    // Xử lý khi paste ảnh vào form
    const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
        if (isSubmitting) return;
        const items = e.clipboardData.items;
        const filesToUpload: File[] = [];

        for (let i = 0; i < items.length; i++) {
            if (items[i].kind === "file") {
                const file = items[i].getAsFile();
                if (file && file.type.startsWith("image/")) {
                    filesToUpload.push(file);
                }
            }
        }

        if (filesToUpload.length > 0) {
            e.preventDefault();
            handleAddFiles(filesToUpload);
        }
    };

    // Xử lý khi xóa ảnh khỏi form
    const handleRemoveFile = (index: number) => {
        setFiles(prev => prev.filter((_, i) => i !== index));
    };

    // Xử lý khi submit form
    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError(null);

        // 1. Validate phía Client bằng Zod schema
        const code = orderCode.trim().toUpperCase().startsWith('BH') ?
            orderCode.trim().toUpperCase() :
            'BH' + orderCode.trim().toUpperCase();
        const name = customerName.trim().split(' ').map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ');

        const formDataForZod = {
            orderCode: code,
            customerName: name,
            orderType,
            orderDelivery,
            paymentStatus,
            salesNote: salesNote.trim() || undefined,
        };

        const validated = createOrderSchema.safeParse(formDataForZod);
        if (!validated.success) {
            setError(validated.error.issues[0].message);
            return;
        }

        // 2. Tạo FormData để gửi lên Server Action
        const submitData = new FormData();
        submitData.append("orderCode", code);
        submitData.append("customerName", name);
        submitData.append("orderType", orderType);
        submitData.append("orderDelivery", orderDelivery);
        submitData.append("paymentStatus", paymentStatus);
        if (salesNote.trim()) {
            submitData.append("salesNote", salesNote.trim());
        }

        if (paymentStatus === PaymentStatus.AWAIT_APPROVAL) {
            if (files.length === 0) {
                setError("Vui lòng chọn ảnh minh chứng thanh toán");
                return;
            }
            files.forEach(file => {
                submitData.append("files", file);
            });
        }

        // 3. Gọi Server Action để tạo đơn hàng
        setIsSubmitting(true);
        try {
            const result = await createOrderAction(submitData);
            if (!result.success) {
                setError(result.error || "Có lỗi xảy ra khi tạo đơn hàng.");
                return;
            }
            // if orderDelivery is SELF_PICKUP, auto set status order to self pickup

            // Tạo thành công: chuyển hướng đến đơn mới tạo
            router.push(`/orders`);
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
                    <option value="CASH">{PAYMENT_LABELS[PaymentStatus.CASH]}</option>
                    <option value={PaymentStatus.AWAIT_APPROVAL}>{PAYMENT_LABELS[PaymentStatus.AWAIT_APPROVAL]}</option>
                </select>
            </div>

            {/* Upload ảnh khi chọn PAID */}
            {(paymentStatus === PaymentStatus.AWAIT_APPROVAL) && (
                <div
                    className={styles.field}
                    style={{
                        outline: isOver ? "2px dashed #2775FF" : "none",
                        padding: "0.5rem",
                        borderRadius: "8px",
                        backgroundColor: isOver ? "rgba(39, 117, 255, 0.05)" : "transparent"
                    }}
                    tabIndex={isSubmitting ? -1 : 0}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    onPaste={handlePaste}
                >
                    <label className={styles.label} style={{ marginBottom: "0.5rem" }}>
                        Ảnh chứng từ thanh toán <span style={{ color: "var(--color-danger)" }}>*</span>
                    </label>

                    {/* Hiển thị ảnh đã chọn */}
                    {files.length > 0 && (
                        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "1rem" }}>
                            {files.map((file, index) => (
                                <div key={index} style={{ position: "relative" }}>
                                    <img
                                        src={URL.createObjectURL(file)}
                                        alt={`Thumbnail ${index}`}
                                        style={{
                                            width: "80px",
                                            height: "80px",
                                            objectFit: "cover",
                                            borderRadius: "0.375rem",
                                            border: "1px solid var(--color-border)"
                                        }}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => handleRemoveFile(index)}
                                        style={{
                                            position: "absolute",
                                            top: "-5px",
                                            right: "-5px",
                                            backgroundColor: "red",
                                            color: "white",
                                            border: "none",
                                            borderRadius: "50%",
                                            width: "20px",
                                            height: "20px",
                                            cursor: "pointer",
                                            fontSize: "12px",
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "center"
                                        }}
                                    >✕</button>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Form upload */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <input
                            type="file"
                            accept="image/*"
                            multiple
                            disabled={isSubmitting}
                            style={{ display: "none" }}
                            onChange={(e) => {
                                if (e.target.files) {
                                    handleAddFiles(e.target.files);
                                    e.target.value = "";
                                }
                            }}
                            id="upload-payment"
                            capture="environment"
                        />
                        <label
                            htmlFor="upload-payment"
                            style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: "0.5rem",
                                width: "100%",
                                height: "70px",
                                borderRadius: "8px",
                                color: "white",
                                fontWeight: "500",
                                fontSize: "0.95rem",
                                transition: "all 0.3s ease",
                                backgroundColor: isSubmitting
                                    ? "#6b7280"
                                    : isOver
                                        ? "var(--color-success)"
                                        : "var(--color-primary, #0070f3)",
                                cursor: isSubmitting ? "not-allowed" : "pointer",
                                opacity: isSubmitting ? 0.6 : 1,
                                pointerEvents: isSubmitting ? "none" : "auto",
                                boxShadow: isSubmitting ? "none" : "0 4px 6px -1px rgba(0, 0, 0, 0.5)",
                                transform: isOver ? "scale(1.02)" : "none"
                            }}
                        >
                            {isSubmitting ?
                                <>
                                    <Loader2 size={28} style={{ animation: "spin 1s linear infinite" }} />
                                    <span>Đang tải ảnh...</span>
                                </>
                                : isOver ?
                                    <>
                                        <Upload size={28} />
                                        <span>Thả ảnh vào đây ...</span>
                                    </> :
                                    <>
                                        <Camera size={28} />
                                        {isMobile ? (
                                            <span>Chọn/Chụp ảnh</span>
                                        ) : (
                                            <span>Chọn/ Chụp/ Kéo thả/Paste ảnh</span>
                                        )}
                                    </>}
                        </label>
                    </div>
                </div>
            )}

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

