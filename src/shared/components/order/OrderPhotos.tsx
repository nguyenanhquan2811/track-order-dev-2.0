"use client";
/* 
    this component use to upload photos, delete photos, and view photos
*/

import { useState, useEffect, useRef, DragEvent, ClipboardEvent, ChangeEvent } from "react";
import NextImage from "next/image";
import { Upload, Trash2, Camera, Loader2, ChevronLeft, ChevronRight } from "lucide-react";
import styles from "@/shared/components/order/orderDetail.module.css"
import { deletePhotoCommand } from "@/modules/orders/actions";
import { uploadOrderPhotosDirect } from "@/modules/orders/client/uploadOrderPhotos";
import { PhotoType } from "@prisma/client";
import { useIsMobile } from "@/shared/hooks/useIsMobile";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { WebcamCaptureModal } from "@/shared/components/WebcamCaptureModal";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";




// UI upload photos component - Hỗ trợ nhiều ảnh cùng 1 photoType
export default function PhotoUploadSection({
    orderId,
    photoType,
    label,
    existingPhotos = [],
    disabled = false,
}: {
    orderId: number;
    photoType: PhotoType;
    label: string;
    existingPhotos?: OrderPhotoView[];
    disabled?: boolean;
}) {
    const [isUploading, setIsUploading] = useState(false);
    const [isOver, setIsOver] = useState(false);
    const { feedback, setFeedback, clearFeedback } = useFeedback();

    // Camera states cho máy tính
    const [showWebcam, setShowWebcam] = useState(false);
    const isMobile = useIsMobile();

    // HÀM CORE DÙNG CHUNG: Xử lý upload mảng các file ảnh nhận được
    const uploadFiles = async (files: FileList | File[]) => {
        if (disabled || !files || files.length === 0) return;

        // Lọc chỉ lấy các file là hình ảnh
        const fileArray = Array.from(files).filter(file => {
            // trên ios hoặc desktop
            if (file.type.startsWith("image/")) return true;

            // trên android camera
            const ext = file.name.split(".").pop()?.toLowerCase();
            return ["jpg", "jpeg", "png", "webp", "heic"].includes(ext || "");
        });
        if (fileArray.length === 0) {
            setFeedback({ type: "error", text: "Vui lòng chọn đúng tệp ảnh." });
            return;
        }

        setIsUploading(true);
        try {
            // Nén toàn bộ ảnh song song
            const compressedFiles = await Promise.all(
                fileArray.map((file) => compressImage(file, 1280, 0.4))
            );

            const result = await uploadOrderPhotosDirect({
                orderId,
                photoType,
                files: compressedFiles,
            });
            if (result.success) {
                setFeedback({ type: "success", text: "Tải ảnh thành công." });
            } else {
                setFeedback({ type: "error", text: result.error.message });
            }
        } catch {
            setFeedback({ type: "error", text: "Không thể tải ảnh. Vui lòng thử lại." });
        } finally {
            setIsUploading(false);
        }
    };

    // 1. Xử lý khi chọn file truyền thống qua nút bấm (input change)
    const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
        if (e.target.files) {
            await uploadFiles(e.target.files);
            // e.target.value = ""; // Reset input để có thể chọn lại cùng 1 file
        }
    };

    // 2. Xử lý KÉO THẢ (Drag & Drop)
    const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        if (!disabled) setIsOver(true);
    };

    // handle drag leave
    const handleDragLeave = () => {
        setIsOver(false);
    };

    // 
    const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsOver(false);
        if (!disabled && e.dataTransfer.files) {
            await uploadFiles(e.dataTransfer.files);
        }
    };

    // 3. Xử lý DÁN ẢNH (Ctrl + V / Paste)
    const handlePaste = async (e: ClipboardEvent<HTMLDivElement>) => {
        if (disabled) return;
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
            e.preventDefault(); // Chặn hành vi dán text mặc định nếu có ảnh
            await uploadFiles(filesToUpload);
        }
    };



    // xử lý mở camera trên mobile
    const handleOpenCamera = () => {
        if (disabled || isUploading) return;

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
                    uploadFiles(target.files);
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
            setShowWebcam(true);
        }
    };

    const photoIds = existingPhotos.map((photo) => Number(photo.id));

    return (
        <div style={{
            marginBottom: "1.25rem",
            opacity: isUploading ? 0.6 : 1,
            outline: isOver ? "2px dashed #2775FF" : "none"
        }}
            // Bắt buộc phải có thuộc tính này để thẻ div có thể "Focus", từ đó mới nhận được lệnh Paste
            tabIndex={disabled ? -1 : 0}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onPaste={handlePaste}
        >

            <ActionFeedback value={feedback} onClose={clearFeedback} />
            <div style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: "0.35rem" }}>{label}</div>

            {/* view ảnh đã chụp */}
            <ViewImageMulti
                filePaths={existingPhotos.map((photo) => photo.filePath)}
                photoIds={photoIds}
                deletePermission={true} // cho phép xóa ảnh vì user tự chụp có quyền xóa
            />

            {/* Form upload */}
            <div style={{ marginTop: "1rem", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {/* input để chọn file upload */}
                <input
                    type="file"
                    name="file"
                    accept="image/*"
                    multiple
                    disabled={disabled}
                    style={{ display: "none" }}
                    onChange={handleFileChange}
                    id={`upload-${photoType}`}
                />
                <label
                    className={styles.button_capture}
                    htmlFor={`upload-${photoType}`}
                    style={{
                        marginRight: "10px",
                        // BIẾN ĐỔI GIAO DIỆN KHI ĐANG UPLOADING HOẶC DISABLED
                        backgroundColor: disabled
                            ? "#6b7280"
                            : isOver
                                ? "var(--color-success)" // Màu xanh lá khi đang giữ ảnh đè lên vùng chọn
                                : "var(--color-primary)",

                        cursor: disabled ? "not-allowed" : "pointer",
                        opacity: disabled ? 0.6 : 1,
                        pointerEvents: disabled ? "none" : "auto",
                        boxShadow: disabled ? "none" : "0 4px 6px -1px rgba(0, 0, 0, 0.5)",
                        transform: isOver ? "scale(1.02)" : "none"
                    }}
                >
                    {isUploading ?
                        <>
                            <Loader2 size={28} className="animate-spin" />
                            <span>Đang nén & Upload ...</span>
                        </> :
                        isOver ?
                            <>
                                <Upload size={28} />
                                <span>Thả ảnh vào đây ...</span>
                            </> :
                            <>
                                <Upload size={28} />
                                {isMobile ? (
                                    <span>Chọn ảnh</span>
                                ) : (
                                    <span>Chọn/ Kéo thả<br /> Paste ảnh</span>
                                )}
                            </>}
                </label>

                {/* capture image */}
                <button
                    type="button"
                    className={styles.button_capture}
                    onClick={handleOpenCamera}
                    disabled={disabled || isUploading}
                    style={{
                        marginLeft: "10px",
                        backgroundColor: disabled
                            ? "#6b7280"
                            : "var(--color-primary)",
                        cursor: disabled ? "not-allowed" : "pointer",
                        opacity: disabled ? 0.6 : 1,
                        pointerEvents: disabled ? "none" : "auto",
                        border: "none",
                        boxShadow: disabled ? "none" : "0 4px 6px -1px rgba(0, 0, 0, 0.5)",
                    }}
                >
                    {isUploading ?
                        <>
                            <Loader2 size={28} className="animate-spin" />
                            <span>Đang nén & Upload ...</span>
                        </> :
                        <>
                            <Camera size={28} />
                            <span>Chụp ảnh</span>
                        </>}
                </button>
            </div>

            {/* đường kẻ ngang */}
            <div style={{ borderTop: "2px solid #00000040", marginTop: "1rem", width: "100%", height: "1px" }}></div>

            {/* Modal hiển thị Camera WebRTC dành cho máy tính */}
            <WebcamCaptureModal
                isOpen={showWebcam}
                onClose={() => setShowWebcam(false)}
                onCapture={(file) => uploadFiles([file])}
            />
        </div>
    );
}

// Hàm lấy ảnh đã giải mã, tương thích Android WebView
async function getDecodedImage(file: File | Blob): Promise<ImageBitmap | HTMLImageElement> {
    if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
        try {
            // Giải mã luồng ảnh trực tiếp bằng GPU để giải phóng bộ nhớ CPU
            return await window.createImageBitmap(file);
        } catch (error) {
            console.warn("createImageBitmap thất bại, chuyển hướng sang giải pháp dự phòng", error);
        }
    }

    // Phương pháp dự phòng sử dụng đối tượng hình ảnh truyền thống (loại bỏ FileReader dễ bị treo)
    return new Promise((resolve, reject) => {
        const img = new Image();
        const objectUrl = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error("Lỗi nạp tệp tin ảnh vào bộ nhớ"));
        };
        img.src = objectUrl;
    });
}

// Hàm hỗ trợ nén ảnh trực tiếp trên trình duyệt
export async function compressImage(file: File, maxWidth = 1280, quality = 0.8): Promise<File> {
    try {
        const fileType = file.type || "";
        const ext = file.name.split(".").pop()?.toLowerCase();

        // Chuyển đổi định dạng HEIC/HEIF sang JPEG trước khi nén bằng Canvas
        if (fileType === "image/heic" || fileType === "image/heif" || ext === "heic" || ext === "heif") {
            console.log("Detect HEIC file, converting to JPEG...");
            const heic2any = (await import("heic2any")).default;
            const convertedBlob = await heic2any({
                blob: file,
                toType: "image/jpeg",
                quality: quality
            });

            const blob = Array.isArray(convertedBlob) ? convertedBlob[0] : convertedBlob;

            // Gán lại biến file thành file JPEG vừa convert để nén kích thước bằng Canvas
            file = new File([blob], file.name.replace(/\.(heic|heif)$/i, ".jpg"), {
                type: "image/jpeg",
                lastModified: Date.now(),
            });
        }

        // 1. Giải mã hình ảnh gốc
        const decodedImage = await getDecodedImage(file);

        // 2. Nén hình ảnh bằng cơ chế Canvas lai an toàn cho WebView
        const canvas = document.createElement('canvas');
        let width = decodedImage.width;
        let height = decodedImage.height;

        // Tính toán lại tỷ lệ theo chiều rộng tối đa
        if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
            console.warn("Không thể khởi tạo ngữ cảnh Canvas 2D; sử dụng file gốc.");
            return file;
        }

        // Tiến hành vẽ ảnh lên Canvas với kích thước đã chuẩn hóa
        ctx.drawImage(decodedImage, 0, 0, width, height);

        // Xử lý định dạng đầu ra
        const outputType = file.type === "image/png" ? "image/webp" : (file.type || "image/jpeg");

        let compressedBlob: Blob;

        try {
            // Xuất chuỗi Base64 đồng bộ để bỏ qua luồng nén bất đồng bộ lỗi của WebView
            const base64Data = canvas.toDataURL(outputType, quality);

            // Sử dụng fetch cục bộ để chuyển đổi ngược chuỗi Base64 thành đối tượng Blob
            const response = await fetch(base64Data);
            compressedBlob = await response.blob();
        } catch (error) {
            console.warn("Cơ chế lai gặp lỗi, kích hoạt phương án dự phòng toBlob", error);
            const fallbackBlob = await new Promise<Blob | null>((resolve) => {
                canvas.toBlob((blob) => {
                    if (blob) resolve(blob);
                    else resolve(null);
                }, outputType, quality);
            });
            if (!fallbackBlob) return file;
            compressedBlob = fallbackBlob;
        }

        // 3. Đóng gói lại thành đối tượng File
        const finalType = compressedBlob.type || outputType;
        const originalName = file.name.replace(/\.[^.]+$/, "");
        const newExt = finalType === "image/webp" ? ".webp" : finalType === "image/jpeg" ? ".jpg" : ".jpg";
        const newName = originalName + newExt;

        return new File([compressedBlob], newName, {
            type: finalType,
            lastModified: Date.now(),
        });

    } catch (error) {
        console.error("Lỗi trong quá trình compressImage, trả về file gốc:", error);
        return file; // Trả về file gốc nếu có bất kỳ lỗi nào để không bị block upload
    }
}

// xem 1 ảnh full screen
export function ViewImage({ filePath, photoId }: { filePath: string; photoId: number }) {
    return (
        <NextImage
            src={filePath}
            alt={`Photo ${photoId}`}
            width={1280}
            height={960}
            unoptimized
            onClick={(e) => e.stopPropagation()} // Click vào ảnh không bị đóng modal
            style={{
                maxWidth: "80vw",
                maxHeight: "75vh", // Giảm một chút để nhường chỗ cho nút xóa ở dưới
                objectFit: "contain",
                borderRadius: "8px",
                boxShadow: "0 4px 15px rgba(0,0,0,0.5)"
            }}
        />
    );
}

type ViewImageMultiProps = {
    filePaths: string[];
    photoIds: number[];
    deletePermission?: boolean;
};

// xem nhiều ảnh 
export function ViewImageMulti({ filePaths, photoIds, deletePermission = false }: ViewImageMultiProps) {
    const [isDeletingId, setIsDeletingId] = useState<number | null>(null); // Đổi thành kiểu number để khớp với photoId
    const { feedback: deleteFeedback, setError: setDeleteError, clearFeedback: clearDeleteFeedback } = useFeedback();
    const [deleteConfirmIndex, setDeleteConfirmIndex] = useState<number | null>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [currentIndex, setCurrentIndex] = useState(0);

    const nextImage = () => {
        if (currentIndex < filePaths.length - 1) {
            setCurrentIndex(currentIndex + 1);
        }
    }

    const prevImage = () => {
        if (currentIndex > 0) {
            setCurrentIndex(currentIndex - 1);
        }
    }

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (!isOpen) return;
            if (e.key === "ArrowLeft") {
                setCurrentIndex((index) => Math.max(0, index - 1));
            } else if (e.key === "ArrowRight") {
                setCurrentIndex((index) => Math.min(filePaths.length - 1, index + 1));
            } else if (e.key === "Escape") {
                setIsOpen(false);
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, filePaths.length]);
    // Thêm dependencies để tránh bug stale closure khi ấn phím

    // Phải để ở đây để tránh lỗi infinite render khi chưa có filePaths
    if (!filePaths || filePaths.length === 0) return null;

    const handleDelete = (index: number) => {
        setDeleteConfirmIndex(index);
    };

    const confirmDelete = async () => {
        if (deleteConfirmIndex === null) return;
        const index = deleteConfirmIndex;
        const currentId = photoIds[index];
        if (!currentId || isDeletingId !== null) return;

        try {
            clearDeleteFeedback();
            setIsDeletingId(currentId);
            const result = await deletePhotoCommand({ photoId: currentId });
            if (!result.success) {
                setDeleteError(result.error.message);
                setIsDeletingId(null);
                setDeleteConfirmIndex(null);
                return;
            }

            setIsDeletingId(null);
            setDeleteConfirmIndex(null);

            // Xử lý UX sau khi xóa thành công: nếu ảnh cuối thì lùi lại, không thì giữ nguyên index của ảnh tiếp theo
            if (filePaths.length === 1) {
                setIsOpen(false);
            } else if (currentIndex === filePaths.length - 1) {
                setCurrentIndex(currentIndex - 1);
            }
        } catch (error) {
            console.error("Lỗi khi xóa ảnh:", error);
            setDeleteError("Không thể xóa ảnh. Vui lòng thử lại.");
            setIsDeletingId(null);
            setDeleteConfirmIndex(null);
        }
    };

    return (
        <div>
            <ActionFeedback value={deleteFeedback} onClose={clearDeleteFeedback} />
            {/* 1. Hiển thị danh sách ảnh thu nhỏ (Thumbnails) */}
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "10px" }}>
                {filePaths.map((path, index) => (
                    <div key={index} style={{ position: "relative" }}>
                        <NextImage
                            src={path}
                            alt={`Thumbnail ${index}`}
                            width={100}
                            height={100}
                            unoptimized
                            onClick={() => {
                                setCurrentIndex(index);
                                setIsOpen(true);
                            }}
                            onError={(e) => {
                                e.currentTarget.src = '/file.svg';
                            }}
                            style={{
                                width: "100px",
                                height: "100px",
                                objectFit: "cover",
                                borderRadius: "0.375rem",
                                cursor: "pointer",
                                border: "1px solid var(--color-border)"
                            }}
                        />

                        {deletePermission && (
                            <button
                                type="button"
                                onClick={() => handleDelete(index)}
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
                        )}
                    </div>
                ))}
            </div>

            {/* 2. Trạng thái Full (Modal) */}
            {isOpen && (
                <div
                    onClick={() => setIsOpen(false)}
                    style={{
                        position: "fixed",
                        top: 0,
                        left: 0,
                        width: "100vw",
                        height: "100vh",
                        backgroundColor: "rgba(0, 0, 0, 0.85)",
                        zIndex: 9999,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center"
                    }}
                >
                    {/* Khu vực nút xóa */}
                    {deletePermission && (
                        <button
                            type="button"
                            className={styles.uploadBtn}
                            disabled={isDeletingId === photoIds[currentIndex]}
                            onClick={() => handleDelete(currentIndex)}
                            style={{
                                backgroundColor: "rgba(255, 50, 50, 0.6)",
                                color: "white",
                                border: "none",
                                padding: "20px 10px",
                                borderRadius: "0.25rem",
                                cursor: isDeletingId === photoIds[currentIndex] ? "not-allowed" : "pointer",
                                fontSize: "1rem",
                                fontWeight: 800,
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                                opacity: isDeletingId === photoIds[currentIndex] ? 0.7 : 1,
                                zIndex: 10002,
                                position: "absolute",
                                top: "1%",
                                left: "5%",
                            }}
                        >
                            <Trash2 size={18} />
                            {isDeletingId === photoIds[currentIndex] ? "Đang xóa..." : "Xóa ảnh này"}
                        </button>
                    )}
                    {/* Nút Đóng (Close) */}
                    <button
                        onClick={() => setIsOpen(false)}
                        style={{
                            position: "absolute",
                            top: "1%",
                            right: "5%",
                            fontSize: "48px",
                            color: "white",
                            background: "transparent",
                            border: "none",
                            cursor: "pointer",
                            fontWeight: 1000,
                            zIndex: 10002
                        }}
                    > ✕ </button>

                    {/* Nút Previous */}
                    {currentIndex > 0 && (
                        <button
                            className={styles.buttonPrevNext}
                            style={{ left: "1%" }}
                            onClick={(e) => { e.stopPropagation(); prevImage(); }} // ngăn đóng modal vì onClick của div overlay
                        > <ChevronLeft size={18} /> </button>
                    )}

                    {/* Ảnh Fullscreen */}
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "20px" }}>
                        <ViewImage filePath={filePaths[currentIndex]} photoId={photoIds[currentIndex]} />
                    </div>

                    {/* Nút Next */}
                    {currentIndex < filePaths.length - 1 && (
                        <button
                            className={styles.buttonPrevNext}
                            style={{ right: "1%" }}
                            onClick={(e) => { e.stopPropagation(); nextImage(); }} // ngăn đóng modal vì onClick của div overlay
                        > <ChevronRight size={18} /> </button>
                    )}
                </div>
            )}

            {deleteConfirmIndex !== null && (
                <ConfirmDialog
                    isOpen={deleteConfirmIndex !== null}
                    title="Xác nhận xóa ảnh"
                    description="Bạn có chắc chắn muốn xóa ảnh này không? Hành động này không thể hoàn tác."
                    variant="danger"
                    confirmText={isDeletingId !== null ? "Đang xóa..." : "Xóa ảnh"}
                    cancelText="Hủy"
                    isSubmitting={isDeletingId !== null}
                    onConfirm={confirmDelete}
                    onCancel={() => setDeleteConfirmIndex(null)}
                />
            )}
        </div >
    );
}
export type OrderPhotoView = {
    id: number;
    filePath: string;
    photoType: PhotoType;
};
