"use client";
/* 
    this component use to upload photos, delete photos, and view photos
*/

import { useState, useEffect, useRef, useId, DragEvent, ClipboardEvent, ChangeEvent, type ComponentProps, type ReactNode } from "react";
import NextImage from "next/image";
import { useRouter } from "next/navigation";
import { Upload, Trash2, Camera, Loader2, ChevronLeft, ChevronRight } from "lucide-react";
import styles from "@/shared/components/order/orderDetail.module.css"
import { orderErrors, orderResult, type OrderOperationResult } from "@/modules/orders/domain/types";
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

export function OrderPhotoInput({ accept = "image/*", ...props }: Omit<ComponentProps<"input">, "type">) {
    return <input {...props} type="file" accept={accept} />;
}



// UI upload photos component - Hỗ trợ nhiều ảnh cùng 1 photoType
export default function PhotoUploadSection({
    orderId,
    photoType,
    label,
    existingPhotos = [],
    disabled = false,
    onUploadingChange,
    onSavedChange,
}: {
    orderId: number;
    photoType: PhotoType;
    label: string;
    existingPhotos?: OrderPhotoView[];
    disabled?: boolean;
    onUploadingChange?: (uploading: boolean, inputId: string) => void;
    onSavedChange?: () => void;
}) {
    const router = useRouter();
    const [isUploading, setIsUploading] = useState(false);
    const uploadInFlight = useRef(false);
    const inputId = useId();
    const dirtyForms = useDirtyFormsContext();
    const setFormDirty = dirtyForms?.setFormDirty;
    useEffect(() => {
        setFormDirty?.(inputId, isUploading);
        onUploadingChange?.(isUploading, inputId);
        return () => {
            setFormDirty?.(inputId, false);
            onUploadingChange?.(false, inputId);
        };
    }, [inputId, isUploading, onUploadingChange, setFormDirty]);
    const { feedback, setFeedback, clearFeedback } = useFeedback();

    // HÀM CORE DÙNG CHUNG: Xử lý upload mảng các file ảnh nhận được
    const uploadFiles = async (files: File[]) => {
        if (disabled || uploadInFlight.current || files.length === 0) return;

        // Lọc chỉ lấy các file là hình ảnh
        const fileArray = files.filter(file => {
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
                onSavedChange?.();
                router.refresh();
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

    return (
        <OrderPhotoPicker
            label={label}
            multiple
            disabled={disabled}
            isUploading={isUploading}
            uploadingLabel="Đang nén & Upload ..."
            onFilesSelected={uploadFiles}
        >
            <ActionFeedback value={feedback} onClose={clearFeedback} />
            <ViewImageMulti
                filePaths={existingPhotos.map((photo) => photo.filePath)}
                thumbnailPaths={existingPhotos.map((photo) => photo.thumbnailPath)}
                photoIds={existingPhotos.map((photo) => Number(photo.id))}
                deletePermissions={existingPhotos.map((photo) => photo.canDelete ?? false)}
                onDeleted={() => {
                    onSavedChange?.();
                    router.refresh();
                }}
            />
        </OrderPhotoPicker>
    );
}

export function OrderPhotoPicker({
    label,
    accept = "image/*",
    multiple = false,
    disabled = false,
    isUploading = false,
    uploadingLabel = "Đang tải ảnh...",
    onFilesSelected,
    children,
}: {
    label: string;
    accept?: string;
    multiple?: boolean;
    disabled?: boolean;
    isUploading?: boolean;
    uploadingLabel?: string;
    onFilesSelected: (files: File[]) => void;
    children?: ReactNode;
}) {
    const inputId = useId();
    const fileInput = useRef<HTMLInputElement>(null);
    const cameraInput = useRef<HTMLInputElement>(null);
    const [isOver, setIsOver] = useState(false);
    const [showWebcam, setShowWebcam] = useState(false);
    const isMobile = useIsMobile();
    const unavailable = disabled || isUploading;

    const selectFiles = (files: File[]) => {
        if (!unavailable && files.length > 0) onFilesSelected(files);
    };

    const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        selectFiles(files);
    };

    const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        if (!unavailable) setIsOver(true);
    };

    const handleDrop = (event: DragEvent<HTMLDivElement>) => {
        if (event.dataTransfer.files.length === 0) return;
        event.preventDefault();
        setIsOver(false);
        selectFiles(Array.from(event.dataTransfer.files));
    };

    const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
        if (unavailable) return;
        const files: File[] = [];
        for (const item of Array.from(event.clipboardData.items)) {
            const file = item.kind === "file" ? item.getAsFile() : null;
            if (file?.type.startsWith("image/")) files.push(file);
        }
        if (files.length === 0) return;
        event.preventDefault();
        selectFiles(files);
    };

    const handleOpenCamera = () => {
        if (isMobileCaptureDevice(navigator)) {
            cameraInput.current?.click();
        } else {
            setShowWebcam(true);
        }
    };

    return (
        <div style={{
            marginBottom: "1.25rem",
            opacity: isUploading ? 0.6 : 1,
            outline: isOver ? "2px dashed #2775FF" : "none"
        }}
            // Bắt buộc phải có thuộc tính này để thẻ div có thể "Focus", từ đó mới nhận được lệnh Paste
            role="group"
            aria-labelledby={inputId}
            tabIndex={unavailable ? -1 : 0}
            onDragOver={handleDragOver}
            onDragLeave={() => setIsOver(false)}
            onDrop={handleDrop}
            onPaste={handlePaste}
        >

            <div id={inputId} style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: "0.35rem" }}>{label}</div>
            {children}

            {/* Form upload */}
            <div style={{ marginTop: "1rem", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {/* input để chọn file upload */}
                <OrderPhotoInput
                    ref={fileInput}
                    accept={accept}
                    multiple={multiple}
                    disabled={unavailable}
                    style={{ display: "none" }}
                    onChange={handleFileChange}
                />
                <OrderPhotoInput ref={cameraInput} accept={accept} capture="environment"
                    disabled={unavailable} onChange={handleFileChange} tabIndex={-1}
                    aria-hidden="true" style={{ position: "fixed", top: -9999, left: -9999, opacity: 0, pointerEvents: "none" }} />
                <button
                    type="button"
                    className={styles.button_capture}
                    disabled={unavailable}
                    onClick={() => fileInput.current?.click()}
                    style={{
                        marginRight: "10px",
                        border: "none",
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
                            <span>{uploadingLabel}</span>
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
                </button>

                {/* capture image */}
                <button
                    type="button"
                    className={styles.button_capture}
                    onClick={handleOpenCamera}
                    disabled={unavailable}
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
                            <span>{uploadingLabel}</span>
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
                onCapture={(file) => selectFiles([file])}
            />
        </div>
    );
}

// xem 1 ảnh full screen
export function ViewImage({ filePath, photoId, onReload }: {
    filePath: string;
    photoId: string | number;
    onReload?: () => void;
}) {
    const router = useRouter();
    const [failed, setFailed] = useState(false);
    if (failed) return (
        <button type="button" onClick={(event) => {
            event.stopPropagation();
            setFailed(false);
            if (onReload) onReload();
            else router.refresh();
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

type ViewImageMultiProps<Id extends string | number> = {
    filePaths: string[];
    thumbnailPaths?: readonly (string | null | undefined)[];
    photoIds: Id[];
    deletePermission?: boolean;
    deletePermissions?: readonly boolean[];
    onDeleted?: () => void;
    onDeletePhoto?: (id: Id) => Promise<OrderOperationResult<unknown>>;
    onReload?: () => void;
};

function ThumbnailImage(props: ComponentProps<typeof NextImage>) {
    const [failedSrc, setFailedSrc] = useState<ComponentProps<typeof NextImage>["src"] | null>(null);
    return <NextImage {...props} src={failedSrc === props.src ? "/file.svg" : props.src}
        onError={() => setFailedSrc(props.src)} />;
}

// xem nhiều ảnh 
export function ViewImageMulti<Id extends string | number>({
    filePaths, thumbnailPaths, photoIds, deletePermission = false, deletePermissions, onDeleted, onDeletePhoto, onReload,
}: ViewImageMultiProps<Id>) {
    const [isDeletingId, setIsDeletingId] = useState<Id | null>(null);
    const deletionInFlight = useRef(false);
    const { feedback: deleteFeedback, setError: setDeleteError, clearFeedback: clearDeleteFeedback } = useFeedback();
    const [deleteConfirmId, setDeleteConfirmId] = useState<Id | null>(null);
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
            const result = onDeletePhoto
                ? await onDeletePhoto(currentId)
                : typeof currentId === "number"
                    ? await deletePhotoCommand({ photoId: currentId })
                    : orderResult.failure(orderErrors.invalidInput());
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
            onDeleted?.();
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
                    </div>
                ))}
            </div>

            {/* 2. Trạng thái Full (Modal) */}
            {isOpen && filePaths[currentIndex] && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Xem ảnh minh chứng"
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
                            onClick={(e) => {
                                e.stopPropagation();
                                handleDelete(currentIndex);
                            }}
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
                        <ViewImage key={filePaths[currentIndex]} filePath={filePaths[currentIndex]} photoId={photoIds[currentIndex]} onReload={onReload} />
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
