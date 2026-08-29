"use client";

import { FormEvent, useState, useEffect, DragEvent, ClipboardEvent, useRef } from "react";
import { useRouter } from "next/navigation";
import { createOrderCommand } from "@/modules/orders/actions";
import { uploadOrderPhotosDirect } from "@/modules/orders/client/uploadOrderPhotos";
import { createOrderSchema } from "@/modules/orders/schema";
import { OrderType, OrderDelivery, PaymentStatus, PhotoType } from "@prisma/client";
import { ORDER_DELIVERY_LABELS, ORDER_TYPE_DETAIL_LABELS, PAYMENT_LABELS } from "@/modules/orders/transitions";
import { Camera, Upload, Loader2 } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import styles from "./create.module.css";
import Loading from "@/shared/components/Loading";
import { compressImage } from "@/shared/components/order/OrderPhotos";
import { useIsMobile } from "@/shared/hooks/useIsMobile";

function LocalImagePreview({ file, index }: { file: File; index: number }) {
    const [previewUrl, setPreviewUrl] = useState("");
    useEffect(() => {
        const url = URL.createObjectURL(file);
        const frame = requestAnimationFrame(() => setPreviewUrl(url));
        return () => {
            cancelAnimationFrame(frame);
            URL.revokeObjectURL(url);
        };
    }, [file]);

    if (!previewUrl) return null;
    return (
        <Image
            src={previewUrl}
            alt={`Thumbnail ${index}`}
            width={80}
            height={80}
            unoptimized
            style={{
                width: "80px",
                height: "80px",
                objectFit: "cover",
                borderRadius: "var(--radius-md)",
                border: "1px solid var(--color-border)",
            }}
        />
    );
}

export default function CreateOrderForm({
    hasDefaultBankAccount,
    allowOrderCreationWithoutPaymentAccount,
}: {
    hasDefaultBankAccount: boolean;
    allowOrderCreationWithoutPaymentAccount: boolean;
}) {
    const router = useRouter();
    const [orderCode, setOrderCode] = useState("");
    const [customerName, setCustomerName] = useState("");
    const [orderType, setOrderType] = useState<OrderType>("NORMAL4");
    const [orderDelivery, setOrderDelivery] = useState<OrderDelivery>("DELIVERY");
    const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("NOT_CONFIRMED");
    const [totalAmount, setTotalAmount] = useState("");
    const [salesNote, setSalesNote] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const mutationIdRef = useRef<string | null>(null);

    const [error, setError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isOver, setIsOver] = useState(false);
    const isMobile = useIsMobile();

    // Camera states cho máy tính
    const [showWebcam, setShowWebcam] = useState(false);
    const videoRef = useRef<HTMLVideoElement>(null);
    const streamRef = useRef<MediaStream | null>(null);

    useEffect(() => {
        if (showWebcam && videoRef.current && streamRef.current) {
            videoRef.current.srcObject = streamRef.current;
        }
    }, [showWebcam]);

    // xử lý mở máy ảnh
    const startWebcam = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
            streamRef.current = stream;
            setShowWebcam(true);
        } catch {
            try {
                // Thử lại với camera mặc định (ví dụ camera trước hoặc webcam PC)
                const stream = await navigator.mediaDevices.getUserMedia({ video: true });
                streamRef.current = stream;
                setShowWebcam(true);
            } catch {
                setError("Không mở được camera. Hãy cấp quyền máy ảnh cho trình duyệt.");
            }
        }
    };

    // chụp ảnh từ camera
    const captureWebcam = () => {
        if (videoRef.current) {
            const canvas = document.createElement("canvas");
            canvas.width = videoRef.current.videoWidth;
            canvas.height = videoRef.current.videoHeight;
            const ctx = canvas.getContext("2d");
            if (ctx) {
                ctx.drawImage(videoRef.current, 0, 0);
                canvas.toBlob((blob) => {
                    if (blob) {
                        const file = new File([blob], `webcam_${Date.now()}.jpg`, { type: "image/jpeg" });
                        handleAddFiles([file]);
                    }
                    closeWebcam();
                }, "image/jpeg", 0.9);
            }
        }
    };

    // đóng camera
    const closeWebcam = () => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(track => track.stop());
            streamRef.current = null;
        }
        setShowWebcam(false);
    };

    // xử lý mở camera trên mobile
    const handleOpenCamera = () => {
        if (isSubmitting) return;

        // Phát hiện thiết bị di động
        const isMobileDevice = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

        if (isMobileDevice) {
            // Trên Mobile: Mở Native Camera App bằng thẻ input ảo
            const input = document.createElement("input");
            input.type = "file";
            input.accept = "image/*";
            input.capture = "environment";

            // BẮT BUỘC: append vào DOM để tránh bị garbage collect trên Android
            input.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none;";
            document.body.appendChild(input);

            const handleChange = (e: Event) => {
                const target = e.target as HTMLInputElement;
                if (target.files && target.files.length > 0) {
                    handleAddFiles(target.files);
                }
                // Cleanup sau khi xử lý xong
                input.removeEventListener("change", handleChange);
                if (document.body.contains(input)) {
                    document.body.removeChild(input);
                }
            };

            const handleCancel = () => {
                // Cleanup nếu user hủy không chọn file
                setTimeout(() => {
                    input.removeEventListener("change", handleChange);
                    input.removeEventListener("cancel", handleCancel);
                    if (document.body.contains(input)) {
                        document.body.removeChild(input);
                    }
                }, 300);
            };

            input.addEventListener("change", handleChange);
            input.addEventListener("cancel", handleCancel);

            input.click();
        } else {
            // Trên Desktop/Laptop: Mở WebRTC Modal
            startWebcam();
        }
    };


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
        try {
            const compressedFiles = await Promise.all(
                fileArray.map((file) => compressImage(file, 1280, 0.4))
            );
            if (compressedFiles.length > 0) {
                setFiles(prev => [...prev, ...compressedFiles]);
            }
        } catch {
            setError("Không thể xử lý ảnh đã chọn. Vui lòng chọn ảnh khác.");
        } finally {
            setIsSubmitting(false);
        }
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
            totalAmount: totalAmount || null,
            salesNote: salesNote.trim() || undefined,
        };

        const validated = createOrderSchema.safeParse(formDataForZod);
        if (!validated.success) {
            setError(validated.error.issues[0].message);
            return;
        }

        if (
            paymentStatus !== PaymentStatus.CASH &&
            totalAmount &&
            !hasDefaultBankAccount &&
            !allowOrderCreationWithoutPaymentAccount
        ) {
            setError("Chưa có tài khoản ngân hàng mặc định đang hoạt động. Vui lòng liên hệ quản trị viên.");
            return;
        }

        if (paymentStatus === PaymentStatus.AWAIT_APPROVAL) {
            if (files.length === 0) {
                setError("Vui lòng chọn ảnh minh chứng thanh toán");
                return;
            }
        }

        // Tạo draft trước; chỉ chuyển AWAIT_APPROVAL sau khi storage xác nhận có chứng từ.
        setIsSubmitting(true);
        try {
            // Tạo mutationId để tránh lặp lại khi user submit nhiều lần
            mutationIdRef.current ??= crypto.randomUUID();
            const result = await createOrderCommand({
                ...validated.data,
                mutationId: mutationIdRef.current,
            });
            if (!result.success) {
                setError(result.error.message);
                return;
            }
            const createdOrder = result.data;

            // Upload chứng từ thanh toán nếu cần
            if (createdOrder.needsPaymentProof) {
                try {
                    const uploadResult = await uploadOrderPhotosDirect({
                        orderId: createdOrder.orderId,
                        photoType: PhotoType.CONFIRM_RECEIPT_PAYMENT,
                        files,
                        submitPaymentForApproval: true,
                        version: createdOrder.version,
                    });
                    if (!uploadResult.success) {
                        setError(`Đơn ${createdOrder.orderCode} đã lưu. ${uploadResult.error.message}`);
                        return;
                    }
                } catch {
                    setError(`Đơn ${createdOrder.orderCode} đã lưu. Vui lòng mở đơn và tải lại chứng từ.`);
                    return;
                }
            }
            // Reset mutationIdRef
            mutationIdRef.current = null;
            // Chuyển sang trang danh sách đơn
            router.push(`/orders`);
        } catch (err: unknown) {
            // Hiển thị lỗi
            console.error("Lỗi submit form:", err);
            setError(err instanceof Error ? err.message : "Không thể tạo đơn. Vui lòng thử lại.");
        } finally {
            // Dừng loading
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

            <div className={styles.field}>
                <label className={styles.label} htmlFor="totalAmount">
                    Số tiền cần thanh toán (VND) — Không bắt buộc
                </label>
                <input
                    id="totalAmount"
                    value={totalAmount}
                    onChange={(event) => setTotalAmount(event.target.value.replace(/\D/g, "").slice(0, 13))}
                    inputMode="numeric"
                    placeholder="Ví dụ: 50000000"
                    className={styles.input}
                    disabled={isSubmitting}
                />
                <span style={{ fontSize: "0.75rem", color: "var(--color-muted)" }}>
                    {totalAmount
                        ? `${new Intl.NumberFormat("vi-VN").format(Number(totalAmount))} ₫`
                        : "Có thể để trống và bổ sung số tiền sau."}
                </span>
                {paymentStatus !== PaymentStatus.CASH && totalAmount && !hasDefaultBankAccount && (
                    <span style={{
                        fontSize: "0.8rem",
                        color: allowOrderCreationWithoutPaymentAccount
                            ? "var(--color-muted)"
                            : "var(--color-danger)",
                    }}>
                        {allowOrderCreationWithoutPaymentAccount
                            ? "Chưa có tài khoản ngân hàng mặc định; đơn vẫn được tạo nhưng chưa có mã QR hoặc yêu cầu thanh toán tự động."
                            : "Chưa có tài khoản ngân hàng mặc định; chưa thể tạo đơn chuyển khoản."}
                    </span>
                )}
            </div>

            {/* Upload ảnh khi chọn  */}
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
                                    <LocalImagePreview file={file} index={index} />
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
                        // capture="environment"
                        />
                        <label
                            htmlFor="upload-payment"
                            style={{
                                flex: 1,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: "0.5rem",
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
                                        <Upload size={28} />
                                        {isMobile ? (
                                            <span>Chọn ảnh</span>
                                        ) : (
                                            <span>Chọn/Kéo thả/Paste</span>
                                        )}
                                    </>}
                        </label>

                        {/* nút chụp ảnh */}
                        <button
                            type="button"
                            onClick={handleOpenCamera}
                            disabled={isSubmitting}
                            style={{
                                marginLeft: "10px",
                                flex: 1,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: "0.5rem",
                                height: "70px",
                                borderRadius: "8px",
                                color: "white",
                                fontWeight: "500",
                                fontSize: "0.95rem",
                                transition: "all 0.3s ease",
                                backgroundColor: isSubmitting
                                    ? "#6b7280"
                                    : "var(--color-primary, #0070f3)",
                                cursor: isSubmitting ? "not-allowed" : "pointer",
                                opacity: isSubmitting ? 0.6 : 1,
                                pointerEvents: isSubmitting ? "none" : "auto",
                                border: "none",
                                boxShadow: isSubmitting ? "none" : "0 4px 6px -1px rgba(0, 0, 0, 0.5)",
                            }}
                        >
                            {isSubmitting ?
                                <>
                                    <Loader2 size={28} style={{ animation: "spin 1s linear infinite" }} />
                                    <span>Đang xử lý...</span>
                                </> :
                                <>
                                    <Camera size={28} />
                                    <span>Chụp ảnh</span>
                                </>
                            }
                        </button>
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
                <Link href="/orders" className={styles.cancelBtn} prefetch={false}>
                    Hủy bỏ
                </Link>
                <button type="submit" className={styles.submitBtn} disabled={isSubmitting}>
                    {isSubmitting ? "Đang tạo đơn..." : "Tạo đơn hàng"}
                </button>
            </div>

            {/* Modal hiển thị Camera WebRTC dành cho máy tính */}
            {showWebcam && (
                <div style={{
                    position: "fixed",
                    top: 0, left: 0, width: "100vw", height: "100vh",
                    backgroundColor: "black", zIndex: 99999,
                    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center"
                }}>
                    <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        style={{ width: "100%", maxHeight: "80vh", objectFit: "contain" }}
                    />
                    <div style={{ display: "flex", gap: "20px", marginTop: "20px" }}>
                        <button
                            type="button"
                            onClick={closeWebcam}
                            style={{ padding: "12px 24px", borderRadius: "8px", backgroundColor: "var(--color-danger)", color: "white", border: "none", fontWeight: "bold", cursor: "pointer", fontSize: "16px" }}
                        >Hủy</button>
                        <button
                            type="button"
                            onClick={captureWebcam}
                            style={{ padding: "12px 24px", borderRadius: "8px", backgroundColor: "var(--color-success)", color: "white", border: "none", fontWeight: "bold", cursor: "pointer", fontSize: "16px" }}
                        >📸 Chụp ảnh</button>
                    </div>
                </div>
            )}
        </form>
    );
}
