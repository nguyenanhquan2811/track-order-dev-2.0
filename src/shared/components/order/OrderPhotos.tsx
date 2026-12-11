"use client";
/* 
    this component use to upload photos, delete photos, and view photos
*/

import { useState, useEffect, useRef, useId, DragEvent, ClipboardEvent, ChangeEvent, type ComponentProps } from "react";
import NextImage from "next/image";
import { useRouter } from "next/navigation";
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
import { compressImages } from "@/shared/utils/upload-photos-helper";
import { isMobileCaptureDevice } from "@/shared/utils/device";
import { useDirtyFormsContext } from "@/shared/context/DirtyFormsContext";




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
    const uploadInFlight = useRef(false);
    const cameraInput = useRef<HTMLInputElement>(null);
    const inputId = useId();
    const dirtyForms = useDirtyFormsContext();
    const setFormDirty = dirtyForms?.setFormDirty;
    useEffect(() => {
        setFormDirty?.(inputId, isUploading);
        return () => setFormDirty?.(inputId, false);
    }, [inputId, isUploading, setFormDirty]);
    const [isOver, setIsOver] = useState(false);
    const { feedback, setFeedback, clearFeedback } = useFeedback();

    // Camera states cho máy tính
    const [showWebcam, setShowWebcam] = useState(false);
    const isMobile = useIsMobile();

    // HÀM CORE DÙNG CHUNG: Xử lý upload mảng các file ảnh nhận được
    const uploadFiles = async (files: FileList | File[]) => {
        if (disabled || uploadInFlight.current || !files || files.length === 0) return;

        // Lọc chỉ lấy các file là hình ảnh
        const fileArray = Array.from(files).filter(file => {
            // trên ios hoặc desktop
            if (file.type.startsWith("image/")) return true;

            // trên android camera
            const ext = file.name.split(".").pop()?.toLowerCase();
            return ["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(ext || "");
        });
        if (fileArray.length === 0) {
            setFeedback({ type: "error", text: "Vui lòng chọn đúng tệp ảnh." });
            return;
        }
        if (fileArray.length > 10) {
            setFeedback({ type: "error", text: "Mỗi lần chỉ có thể tải tối đa 10 ảnh." });
            return;
        }

        uploadInFlight.current = true;
        setIsUploading(true);
        try {
            const compressedFiles = await compressImages(fileArray, 1280, 0.4);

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
            uploadInFlight.current = false;
            setIsUploading(false);
        }
    };

    // 1. Xử lý khi chọn file truyền thống qua nút bấm (input change)
    const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.currentTarget.files ?? []);
        e.currentTarget.value = "";
        await uploadFiles(files);
    };

    // 2. Xử lý KÉO THẢ (Drag & Drop)
    const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        if (!disabled && !uploadInFlight.current) setIsOver(true);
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
        const isMobileDevice = isMobileCaptureDevice(navigator);

        if (isMobileDevice) {
            // Keep the native input mounted; cancel support varies across mobile browsers.
            cameraInput.current?.click();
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
                thumbnailPaths={existingPhotos.map((photo) => photo.thumbnailPath)}
                photoIds={photoIds}
                deletePermissions={existingPhotos.map((photo) => photo.canDelete ?? false)}
            />

            {/* Form upload */}
            <div style={{ marginTop: "1rem", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {/* input để chọn file upload */}
                <input
                    type="file"
                    name="file"
                    accept="image/*"
                    multiple
                    disabled={disabled || isUploading}
                    style={{ display: "none" }}
                    onChange={handleFileChange}
                    id={inputId}
                />
                <input ref={cameraInput} type="file" accept="image/*" capture="environment"
                    disabled={disabled || isUploading} onChange={handleFileChange} tabIndex={-1}
                    aria-hidden="true" style={{ position: "fixed", top: -9999, left: -9999, opacity: 0, pointerEvents: "none" }} />
                <label
                    className={styles.button_capture}
                    htmlFor={inputId}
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
                        pointerEvents: disabled || isUploading ? "none" : "auto",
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

// xem 1 ảnh full screen
export function ViewImage({ filePath, photoId }: { filePath: string; photoId: number }) {
    const router = useRouter();
    const [failed, setFailed] = useState(false);
    if (failed) return (
        <button type="button" onClick={(event) => {
            event.stopPropagation();
            setFailed(false);
            router.refresh();
        }}>
            Không tải được ảnh. Tải lại
        </button>
    );
    return (
        <NextImage
            src={filePath}
            alt={`Photo ${photoId}`}
            onError={() => setFailed(true)}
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
    thumbnailPaths?: readonly (string | null | undefined)[];
    photoIds: number[];
    deletePermission?: boolean;
    deletePermissions?: readonly boolean[];
};

function ThumbnailImage(props: ComponentProps<typeof NextImage>) {
    const [failedSrc, setFailedSrc] = useState<ComponentProps<typeof NextImage>["src"] | null>(null);
    return <NextImage {...props} src={failedSrc === props.src ? "/file.svg" : props.src}
        onError={() => setFailedSrc(props.src)} />;
}

// xem nhiều ảnh 
export function ViewImageMulti({ filePaths, thumbnailPaths, photoIds, deletePermission = false, deletePermissions }: ViewImageMultiProps) {
    const [isDeletingId, setIsDeletingId] = useState<number | null>(null); // Đổi thành kiểu number để khớp với photoId
    const deletionInFlight = useRef(false);
    const { feedback: deleteFeedback, setError: setDeleteError, clearFeedback: clearDeleteFeedback } = useFeedback();
    const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [requestedIndex, setCurrentIndex] = useState(0);
    const currentIndex = Math.max(0, Math.min(requestedIndex, filePaths.length - 1));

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
        setDeleteConfirmId(photoIds[index]);
    };

    const confirmDelete = async () => {
        if (deleteConfirmId === null) return;
        const currentId = deleteConfirmId;
        if (!photoIds.includes(currentId)) {
            setDeleteConfirmId(null);
            setDeleteError("Ảnh này không còn trong danh sách. Vui lòng kiểm tra lại.");
            return;
        }
        if (!currentId || deletionInFlight.current) return;

        try {
            deletionInFlight.current = true;
            clearDeleteFeedback();
            setIsDeletingId(currentId);
            const result = await deletePhotoCommand({ photoId: currentId });
            if (!result.success) {
                setDeleteError(result.error.message);
                setIsDeletingId(null);
                setDeleteConfirmId(null);
                return;
            }

            setIsDeletingId(null);
            setDeleteConfirmId(null);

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
            setDeleteConfirmId(null);
        } finally {
            deletionInFlight.current = false;
        }
    };

    return (
        <div>
            <ActionFeedback value={deleteFeedback} onClose={clearDeleteFeedback} />
            {/* 1. Hiển thị danh sách ảnh thu nhỏ (Thumbnails) */}
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "10px" }}>
                {filePaths.map((_, index) => (
                    <div key={photoIds[index]} style={{ position: "relative" }}>
                        <ThumbnailImage
                            src={thumbnailPaths?.[index] || "/file.svg"}
                            alt={thumbnailPaths?.[index] ? `Ảnh thu nhỏ ${index + 1}` : `Mở ảnh ${index + 1}`}
                            loading="lazy"
                            width={100}
                            height={100}
                            unoptimized
                            role="button"
                            tabIndex={0}
                            onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    setCurrentIndex(index);
                                    setIsOpen(true);
                                }
                            }}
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

                        {(deletePermissions?.[index] ?? deletePermission) && (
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
            {isOpen && filePaths[currentIndex] && (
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
                    {(deletePermissions?.[currentIndex] ?? deletePermission) && (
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
                        <ViewImage key={filePaths[currentIndex]} filePath={filePaths[currentIndex]} photoId={photoIds[currentIndex]} />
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

            {deleteConfirmId !== null && (
                <ConfirmDialog
                    isOpen={deleteConfirmId !== null}
                    title="Xác nhận xóa ảnh"
                    description="Bạn có chắc chắn muốn xóa ảnh này không? Hành động này không thể hoàn tác."
                    variant="danger"
                    confirmText={isDeletingId !== null ? "Đang xóa..." : "Xóa ảnh"}
                    cancelText="Hủy"
                    isSubmitting={isDeletingId !== null}
                    onConfirm={confirmDelete}
                    onCancel={() => setDeleteConfirmId(null)}
                />
            )}
        </div >
    );
}
export type OrderPhotoView = {
    id: number;
    filePath: string;
    thumbnailPath?: string | null;
    photoType: PhotoType;
    canDelete?: boolean;
};
