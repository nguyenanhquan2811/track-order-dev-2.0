"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { Clock, AlertCircle, CheckCircle, Loader2, ArrowLeft, Image as ImageIcon } from "lucide-react";
import styles from "./page.module.css";
import { STATUS_LABELS, STATUS_COLORS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/data";
// import { ViewImage } from "@/app/(dashboard)/orders/[id]/UploadImage"

interface PublicOrder {
    orderCode: string;
    orderStatus: string;
    customerName: string;
    deliveryPerson?: { name: string } | null;
    deliveryAddress?: string | null;
    deadline: string;
    photos: { filePath: string }[];
}

interface ErrorState {
    message: string;
    status: number;
}

export default function PublicTrackingPage() {
    const params = useParams();
    const token = params.token as string;

    const [order, setOrder] = useState<PublicOrder | null>(null);
    const [error, setError] = useState<ErrorState | null>(null);
    const [loading, setLoading] = useState(true);
    const [selectedImage, setSelectedImage] = useState<string | null>(null);

    // check link 
    useEffect(() => {
        if (!token) {
            setError({ message: "Token không hợp lệ.", status: 400 });
            setLoading(false);
            return;
        }

        const fetchOrder = async () => {
            try {
                const encodedToken = encodeURIComponent(token);
                const res = await fetch(`/api/public/orders/${encodedToken}`);

                if (!res.ok) {
                    let message = "Không thể tải thông tin đơn hàng.";
                    if (res.status === 410) {
                        message = "Link đã hết hạn. Đơn hàng đã được giao thành công hơn 7 ngày.";
                    } else if (res.status === 400) {
                        message = "Link không hợp lệ hoặc đã bị thay đổi.";
                    } else if (res.status === 404) {
                        message = "Không tìm thấy đơn hàng.";
                    }
                    setError({ message, status: res.status });
                    return;
                }

                const data: PublicOrder = await res.json();
                setOrder(data);
            } catch (err) {
                console.error("Fetch error:", err);
                setError({
                    message: "Có lỗi xảy ra khi kết nối. Vui lòng thử lại sau.",
                    status: 500
                });
            } finally {
                setLoading(false);
            }
        };

        fetchOrder();
    }, [token]);

    const getStatusBannerClass = (status: string) => {
        if (status === "DELIVERED") return styles.statusBannerDelivered;
        if (status === "DELIVERING") return styles.statusBannerDelivering;
        return styles.statusBannerDefault;
    };

    const getStatusColorClass = (status: string) => {
        if (status === "DELIVERED") return styles.statusDelivered;
        if (status === "DELIVERING") return styles.statusDelivering;
        return styles.statusDefault;
    };

    const getImageUrl = (filePath: string) => {
        if (filePath.startsWith("http")) return filePath;
        return `/api/uploads/${filePath}`;
    };

    if (loading) {
        return (
            <div className={styles.page}>
                <div className={styles.loading}>
                    <div className={styles.spinner} />
                    <p>Đang tải thông tin đơn hàng...</p>
                </div>
            </div>
        );
    }

    if (error) {
        return (
            <div className={styles.page}>
                <div className={styles.card} style={{ maxWidth: "480px", textAlign: "center", padding: "2rem" }}>
                    <div style={{ marginBottom: "1.5rem", color: "var(--color-danger)" }}>
                        <AlertCircle size={48} strokeWidth={1.5} />
                    </div>
                    <h2 className={styles.title}>Không thể truy cập</h2>
                    <p style={{ color: "var(--color-muted)", marginBottom: "1.5rem", lineHeight: 1.6 }}>
                        {error.message}
                    </p>
                    {/* <Link
                        href="/"
                        className={styles.btnGenerate}
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.5rem",
                            textDecoration: "none",
                            padding: "0.75rem 1.5rem"
                        }}
                    >
                        <ArrowLeft size={18} />
                        Về trang chủ
                    </Link> */}
                </div>
            </div>
        );
    }

    if (!order) return null;

    const deadlineDate = new Date(order.deadline);
    const statusLabel = STATUS_LABELS[order.orderStatus as keyof typeof STATUS_LABELS] || order.orderStatus;
    const statusColor = STATUS_COLORS[order.orderStatus as keyof typeof STATUS_COLORS] || "#6b7280";

    return (
        <div className={styles.page}>
            {/* Header */}
            <div className={styles.header}>
                <div className={styles.brand}>TRACKING • PUBLIC</div>
                <h1 className={styles.title}>Theo dõi đơn hàng</h1>
                <p style={{ color: "var(--color-muted)", maxWidth: "420px", margin: "0.5rem auto 0" }}>
                    Thông tin được cung cấp công khai. Link tự động hết hạn sau 7 ngày kể từ khi giao hàng thành công.
                </p>
            </div>

            {/* Main Card */}
            <div className={styles.card}>
                {/* Status Banner */}
                <div className={`${styles.statusBanner} ${getStatusBannerClass(order.orderStatus)}`}>
                    <div>
                        <div className={styles.statusLabel}>TRẠNG THÁI HIỆN TẠI</div>
                        <div className={`${styles.statusValue} ${getStatusColorClass(order.orderStatus)}`}>
                            {statusLabel}
                        </div>
                    </div>

                    <div className={styles.orderCode}>
                        {order.orderCode}
                    </div>
                </div>

                {/* Details */}
                <div className={styles.details}>
                    <div className={styles.detailItem}>
                        <div className={styles.detailLabel}>Khách hàng</div>
                        <div className={styles.detailValue}>{order.customerName}</div>
                    </div>

                    {order.deliveryPerson && (
                        <div className={styles.detailItem}>
                            <div className={styles.detailLabel}>Người giao hàng</div>
                            <div className={styles.detailValue}>{order.deliveryPerson.name}</div>
                        </div>
                    )}

                    <div className={styles.detailItem}>
                        <div className={styles.detailLabel}>Hạn SLA</div>
                        <div className={styles.detailValue} style={{ color: statusColor }}>
                            {formatDateTime(deadlineDate)}
                        </div>
                    </div>

                    {order.deliveryAddress && (
                        <div className={`${styles.detailItem} ${styles.detailItemFull}`}>
                            <div className={styles.detailLabel}>Địa chỉ giao hàng</div>
                            <div className={styles.detailValue}>{order.deliveryAddress}</div>
                        </div>
                    )}
                </div>

                {/* Photos Section */}
                <div className={styles.photosSection}>
                    <div className={styles.photosTitle}>
                        <ImageIcon size={16} style={{ marginRight: "0.5rem" }} />
                        HÌNH ẢNH MINH CHỨNG ({order.photos.length})
                    </div>

                    {order.photos.length > 0 ? (
                        <div className={styles.photosGrid}>
                            {order.photos.map((photo, index) => {
                                const imgUrl = getImageUrl(photo.filePath);
                                return (
                                    <div
                                        key={index}
                                        className={styles.photo}
                                        onClick={() => setSelectedImage(imgUrl)}
                                        style={{ cursor: "pointer" }}
                                    >
                                        <img
                                            src={imgUrl}
                                            alt={`Minh chứng ${index + 1}`}
                                            onError={(e) => {
                                                (e.target as HTMLImageElement).src = '/file.svg';
                                            }}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className={styles.noPhotos}>
                            Chưa có hình ảnh minh chứng cho đơn hàng này.
                        </div>
                    )}
                </div>
            </div>

            {/* Footer note */}
            <div style={{
                marginTop: "2rem",
                textAlign: "center",
                color: "var(--color-muted)",
                fontSize: "0.8rem",
                maxWidth: "420px"
            }}>
                Link này được tạo bằng mã hóa AES-256. Vui lòng không chia sẻ nếu không cần thiết.
            </div>

            {/* Image Modal */}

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
                // <ViewImage  />
            )}
        </div>
    );
}
