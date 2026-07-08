"use client";
/*
    this component use to upload photos, delete photos, and view photos
*/

import { useState } from "react";
import { Upload, Trash2, Camera } from "lucide-react";
import Link from "next/link";
import styles from "@/app/(dashboard)/orders/[id]/detail.module.css"
import { uploadDeliveryPhotoAction, deleteDeliveryPhotoAction } from "@/modules/deliveries/actions";
import { is } from "zod/v4/locales";


// Hàm hỗ trợ nén ảnh trực tiếp trên trình duyệt
// function compressImage(file: File, maxWidth = 1280, quality = 0.8): Promise<File> {
//     return new Promise((resolve, reject) => {
//         const reader = new FileReader();
//         reader.readAsDataURL(file);
//         reader.onload = (event) => {
//             const img = new Image();
//             img.src = event.target?.result as string;
//             img.onload = () => {
//                 const canvas = document.createElement("canvas");
//                 let width = img.width;
//                 let height = img.height;

//                 // Tính toán lại tỷ lệ theo chiều rộng tối đa (HD/Full HD)
//                 if (width > maxWidth) {
//                     height = Math.round((height * maxWidth) / width);
//                     width = maxWidth;
//                 }

//                 canvas.width = width;
//                 canvas.height = height;

//                 const ctx = canvas.getContext("2d");
//                 if (!ctx) return reject(new Error("Không có ảnh để nén."));
//                 ctx.drawImage(img, 0, 0, width, height);

//                 // Xuất canvas thành file blob định dạng webp hoặc jpeg để giảm dung lượng tối đa
//                 canvas.toBlob(
//                     (blob) => {
//                         if (!blob) return reject(new Error("Không xuất được file sau khi nén."));
//                         // Tạo lại thực thể File từ Blob đã nén
//                         const compressedFile = new File([blob], file.name, {
//                             type: file.type || "image/jpeg",
//                             lastModified: Date.now(),
//                         });
//                         resolve(compressedFile);
//                     },
//                     file.type || "image/jpeg",
//                     quality
//                 );
//             };
//         };
//         reader.onerror = (error) => reject(error);
//     });
// }

function compressImage(file: File, maxWidth = 1280, maxHeight = 1280, quality = 0.8): Promise<File> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target?.result as string;
            img.onload = () => {
                const canvas = document.createElement("canvas");
                let width = img.width;
                let height = img.height;

                // 1. Tính toán lại tỷ lệ theo cả chiều rộng VÀ chiều cao tối đa
                if (width > maxWidth || height > maxHeight) {
                    const ratio = Math.min(maxWidth / width, maxHeight / height);
                    width = Math.round(width * ratio);
                    height = Math.round(height * ratio);
                }

                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext("2d");
                if (!ctx) return reject(new Error("Không có ảnh để nén."));

                // Mẹo nhỏ cho ảnh PNG trong suốt: Vẽ nền trắng để khi chuyển sang JPEG không bị lỗi nền đen
                ctx.fillStyle = "#FFFFFF";
                ctx.fillRect(0, 0, width, height);

                ctx.drawImage(img, 0, 0, width, height);

                // 2. Ép định dạng đầu ra luôn là image/jpeg để kích hoạt tham số quality
                const outputType = "image/jpeg";

                // Đổi đuôi mở rộng của file thành .jpg để đồng bộ dữ liệu
                const originalName = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
                const newFileName = `${originalName}.jpg`;

                canvas.toBlob(
                    (blob) => {
                        if (!blob) return reject(new Error("Không xuất được file sau khi nén."));

                        const compressedFile = new File([blob], newFileName, {
                            type: outputType,
                            lastModified: Date.now(),
                        });
                        resolve(compressedFile);
                    },
                    outputType,
                    quality
                );
            };
        };
        reader.onerror = (error) => reject(error);
    });
}


// UI upload photos component - Hỗ trợ nhiều ảnh cùng 1 photoType
export default function PhotoUploadSection({
    orderId,
    photoType,
    label,
    existingPhotos = [],
    disabled = false,
}: {
    orderId: number;
    photoType: string;
    label: string;
    existingPhotos?: any[];
    disabled?: boolean;
}) {
    const [isUploading, setIsUploading] = useState(false);
    const [isDeletingId, setIsDeletingId] = useState<number | null>(null);

    // Xử lý upload nhiều ảnh cùng lúc (multiple files)
    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (!files || files.length === 0) return;
        setIsUploading(true);
        // Chuyển FileList thành Array để xử lý
        const fileArray = Array.from(files);

        // nén ảnh 
        const compressedFiles = await Promise.all(
            fileArray.map((file) => compressImage(file, 1280, 0.4))
        );

        // Tạo FormData để gửi lên Server
        const formData = new FormData();
        formData.append("orderId", orderId.toString());
        formData.append("photoType", photoType);

        // Đưa toàn bộ các file đã chọn vào FormData
        compressedFiles.forEach((file) => {
            formData.append("file", file);
        });

        try {
            await uploadDeliveryPhotoAction(formData);
        } catch (error: any) {
            alert("Lỗi tải ảnh: " + (error.message || error));
        } finally {
            setIsUploading(false);
            e.target.value = ""; // Reset input
        }
    };

    return (
        <div style={{ marginBottom: "1.25rem", opacity: isUploading ? 0.6 : 1 }}>
            <div style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: "0.35rem" }}>{label}</div>

            {/* Hiển thị danh sách nhiều ảnh đã upload cho photoType này */}

            {existingPhotos.map((photo: any) => {
                const deleteThisPhoto = deleteDeliveryPhotoAction.bind(null, photo.id);
                return (
                    <div key={photo.id} style={{
                        marginBottom: "0.75rem",
                        padding: "0.5rem",
                        border: "1px solid #e5e7eb",
                        borderRadius: "0.375rem",
                        backgroundColor: "#f9fafb"
                    }}>

                        <div style={{ fontSize: "0.8rem", color: "#16a34a", marginBottom: "0.25rem" }}>
                            ✓ {photo.filePath.split("/").pop()}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                            <ViewImage filePath={photo.filePath || "#"} />

                            <button
                                type="button"
                                className={styles.uploadBtn}
                                disabled={isDeletingId === photo.id}
                                // onClick={() => deleteThisPhoto()}
                                onClick={async () => {
                                    try {
                                        setIsDeletingId(photo.id);
                                        await deleteThisPhoto();
                                        setIsDeletingId(null);
                                    } catch (error) {
                                        console.error("Lỗi khi xóa ảnh:", error);
                                        setIsDeletingId(null);
                                    }
                                }}

                                style={{
                                    backgroundColor: "#ef4444",
                                    color: "white",
                                    border: "none",
                                    padding: "0.6rem 1rem",
                                    borderRadius: "0.25rem",
                                    cursor: "pointer",
                                    fontSize: "1rem",
                                    fontWeight: 800,
                                }}
                            >
                                <Trash2 size={18} style={{
                                    margin: "0 0 -2px 0"
                                }} />
                                {isDeletingId === photo.id ? (
                                    "Đang xóa..."
                                ) : (
                                    "Xóa"
                                )}
                            </button>
                        </div>

                    </div>
                );
            })}
            {/* Form upload nhiều ảnh cùng lúc cho cùng photoType */}
            <div style={{ marginTop: "1rem", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <input
                    type="file"
                    name="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple // chọn nhiều ảnh một lúc trong thư viện
                    disabled={disabled}
                    style={{ display: "none" }}
                    onChange={handleFileChange}
                    id={`upload-${photoType}`}
                />
                <label
                    htmlFor={`upload-${photoType}`}
                    style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "0.5rem",
                        width: "70%",
                        height: "70px",
                        borderRadius: "8px",
                        color: "white",
                        fontWeight: "500",
                        fontSize: "0.95rem",
                        transition: "all 0.3s ease",

                        // BIẾN ĐỔI GIAO DIỆN KHI ĐANG UPLOADING HOẶC DISABLED
                        backgroundColor: disabled
                            ? "#6b7280"
                            : "var(--color-primary, #0070f3)",

                        cursor: disabled ? "not-allowed" : "pointer",
                        opacity: disabled ? 0.6 : 1,
                        pointerEvents: disabled ? "none" : "auto",
                        boxShadow: disabled ? "none" : "0 4px 6px -1px rgba(0, 0, 0, 0.5)"
                    }}
                >
                    <Camera size={28} />
                    <span>{isUploading ? "Đang nén & Upload ..." : "Chọn hoặc chụp ảnh"}</span>
                </label>
            </div>
            <div style={{ borderTop: "2px solid #00000040", marginTop: "1rem", width: "100%", height: "1px" }}></div>
        </div>
    );
}

// this function view image uploaded 
export function ViewImage({ filePath }: { filePath: string }) {
    if (!filePath || filePath === "#") return null;

    // Tương thích ngược: Nếu bắt đầu bằng http thì lấy thẳng (Supabase), ngược lại đi qua API local cũ
    const fileUrl = filePath.startsWith("http") ? filePath : `/api/uploads/${filePath}`;

    return (
        <Link href={`/orders/viewImage?filePath=${encodeURIComponent(filePath)}`}>
            <img
                src={fileUrl}
                alt="Uploaded Thumbnail"
                style={{
                    maxWidth: "300px",
                    maxHeight: "180px",
                    borderRadius: "0.375rem",
                    marginTop: "0.35rem",
                    display: "block",
                    objectFit: "cover"
                }}
            />
        </Link>
    );
}




// const handleFormSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
//     e.preventDefault();
//     setIsUploading(true);

//     try {
//         const formElement = e.currentTarget;
//         const originalFormData = new FormData(formElement);
//         const files = originalFormData.getAll("file") as File[];

//         if (!files || files.length === 0) {
//             alert("Vui lòng chọn ảnh hợp lệ.");
//             setIsUploading(false);
//             return;
//         }

//         for (const file of files) {
//             if (file.size === 0) continue;

//             // Nén từng ảnh trước khi upload
//             const compressedFile = await compressImage(file, 1280, 0.8);

//             const finalFormData = new FormData();
//             finalFormData.append("orderId", orderId.toString());
//             finalFormData.append("photoType", photoType);
//             finalFormData.append("file", compressedFile);

//             await uploadDeliveryPhotoAction(finalFormData);
//         }

//         formElement.reset(); // Reset form sau khi upload xong

//     } catch (error: any) {
//         alert("Lỗi tải ảnh: " + (error.message || error));
//     } finally {
//         setIsUploading(false);
//     }
// }; 