"use client";
/*
    this component use to upload photos, delete photos, and view photos
*/

import { useState } from "react";
import { Upload, Trash2 } from "lucide-react";
import Link from "next/link";
import styles from "@/app/(dashboard)/orders/[id]/detail.module.css"

// use this function to upload photos
async function uploadPhotoAction(formData: FormData) {

    const { uploadDeliveryPhotoAction } = await import("@/modules/deliveries/actions");
    await uploadDeliveryPhotoAction(formData);
}

// this function use to delete photos
async function deletePhotoAction(photoId: number) {
    const { deleteDeliveryPhotoAction } = await import("@/modules/deliveries/actions");
    await deleteDeliveryPhotoAction(photoId);
}

// Hàm hỗ trợ nén ảnh trực tiếp trên trình duyệt
function compressImage(file: File, maxWidth = 1280, quality = 0.8): Promise<File> {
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

                // Tính toán lại tỷ lệ theo chiều rộng tối đa (HD/Full HD)
                if (width > maxWidth) {
                    height = Math.round((height * maxWidth) / width);
                    width = maxWidth;
                }

                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext("2d");
                if (!ctx) return reject(new Error("Không có ảnh để nén."));
                ctx.drawImage(img, 0, 0, width, height);

                // Xuất canvas thành file blob định dạng webp hoặc jpeg để giảm dung lượng tối đa
                canvas.toBlob(
                    (blob) => {
                        if (!blob) return reject(new Error("Không xuất được file sau khi nén."));
                        // Tạo lại thực thể File từ Blob đã nén
                        const compressedFile = new File([blob], file.name, {
                            type: file.type || "image/jpeg",
                            lastModified: Date.now(),
                        });
                        resolve(compressedFile);
                    },
                    file.type || "image/jpeg",
                    quality
                );
            };
        };
        reader.onerror = (error) => reject(error);
    });
}


// UI upload photos component
export default function PhotoUploadSection({ orderId, photoType, label, existingPhoto, disabled }: any) {
    const [isUploading, setIsUploading] = useState(false);
    const deleteThisPhoto = existingPhoto ? deletePhotoAction.bind(null, existingPhoto.id) : null;

    // Xử lý nén ảnh trước khi đẩy qua Server Action
    const handleFormSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setIsUploading(true);

        try {
            const formElement = e.currentTarget;
            const originalFormData = new FormData(formElement);
            const file = originalFormData.get("file") as File;

            if (!file || file.size === 0) {
                alert("Vui lòng chọn ảnh hợp lệ.");
                setIsUploading(false);
                return;
            }

            // Gọi hàm nén ảnh xuống chuẩn HD (Rộng 1280px, chất lượng 80%)
            const compressedFile = await compressImage(file, 1280, 0.8);

            // Tạo FormData mới để gửi lên Server Action
            const finalFormData = new FormData();
            finalFormData.append("orderId", orderId);
            finalFormData.append("photoType", photoType);
            finalFormData.append("file", compressedFile); // Đưa file đã nén vào đây

            // Thực thi trực tiếp Server Action
            await uploadPhotoAction(finalFormData);
            formElement.reset(); // Xóa trạng thái input file sau khi xong
        } catch (error: any) {
            alert("Lỗi tải ảnh: " + (error.message || error));
        } finally {
            setIsUploading(false);
        }
    };

    return (
        <div style={{ marginBottom: "1.25rem", opacity: (disabled || isUploading) ? 0.6 : 1 }}>
            <div style={{ fontSize: "0.85rem", fontWeight: 500, marginBottom: "0.35rem" }}>{label}</div>

            {existingPhoto ? (
                <div style={{ fontSize: "0.8rem", color: "#16a34a" }}>
                    ✓ Đã upload: {existingPhoto.filePath.split("/").pop()}
                    <div style={{ fontSize: "0.8rem", color: "#16a34a", marginBottom: "0.35rem" }}>
                        <ViewImage filePath={existingPhoto.filePath || "#"} />
                        <form action={deleteThisPhoto!}>
                            <button
                                type="submit"
                                className={styles.uploadBtn}
                                disabled={disabled}
                            >
                                <Trash2 size={14} /> Delete
                            </button>
                        </form>
                    </div>
                </div>
            ) : (
                // Thay đổi sự kiện onSubmit của form
                <form onSubmit={handleFormSubmit}>
                    <input type="hidden" name="orderId" value={orderId} />
                    <input type="hidden" name="photoType" value={photoType} />
                    <input
                        type="file"
                        name="file"
                        accept="image/jpeg,image/png,image/webp"
                        required
                        disabled={disabled || isUploading}
                        capture="environment"
                    />
                    <button
                        type="submit"
                        className={styles.uploadBtn}
                        disabled={disabled || isUploading}
                    >
                        <Upload size={14} />
                        {isUploading ? " Đang nén & Upload..." : " Upload"}
                    </button>
                </form>
            )}
        </div>
    );
}


// view image uploaded
// export function ViewImage({ filePath }: { filePath: string }) {
//     const fileUrl = filePath.startsWith('http') ? filePath : undefined;
//     return (
//         <Link href={`/orders/viewImage?filePath=${encodeURIComponent(filePath)}`}>
//             <img src={fileUrl} alt="Uploaded" style={{ maxWidth: "300px", maxHeight: "180px", borderRadius: "0.375rem", marginTop: "0.35rem" }} />
//         </Link>
//     );
// }
// app/orders/viewImage/page.tsx (hoặc đường dẫn tương đương trong dự án của bạn)

// interface ViewImageProps {
//     searchParams: Promise<{ filePath?: string }>;
// }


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



