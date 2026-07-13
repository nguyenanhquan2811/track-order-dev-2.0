"use client";
/* 
    this component use to upload photos, delete photos, and view photos
*/

import { useState, useEffect, DragEvent, ClipboardEvent, ChangeEvent, CSSProperties } from "react";
import { Upload, Trash2, Camera, Loader2, ChevronLeft, ChevronRight } from "lucide-react";
import styles from "@/app/(dashboard)/orders/[id]/detail.module.css"
import { uploadDeliveryPhotoAction, deleteDeliveryPhotoAction } from "@/modules/deliveries/actions";


// Hàm hỗ trợ nén ảnh trực tiếp trên trình duyệt
function compressImage(file: File, maxWidth = 1280, quality = 0.8): Promise<File> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target?.result as string;

            // FIX ANDROID: img.onerror xảy ra khi trình duyệt không decode được ảnh
            // (ví dụ: HEIC trên Android Chrome). Thay vì treo Promise, resolve luôn file gốc.
            img.onerror = () => {
                console.warn("[compressImage] Không decode được ảnh, gửi file gốc:", file.name);
                resolve(file);
            };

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

                // xử lý định dạng đầu ra:
                // - png → webp
                // - jpeg/webp → giữ nguyên
                // - rỗng (Android camera) → fallback về image/jpeg
                const outputType = file.type === "image/png"
                    ? "image/webp"
                    : (file.type || "image/jpeg");

                // Xuất canvas thành file blob
                canvas.toBlob(
                    (blob) => {
                        if (!blob) {
                            // Nếu toBlob fail (hiếm), resolve file gốc thay vì throw
                            console.warn("[compressImage] toBlob thất bại, gửi file gốc");
                            return resolve(file);
                        }

                        // blob.type luôn được set bởi trình duyệt sau toBlob
                        const finalType = blob.type || outputType;

                        // Tạo lại thực thể File từ Blob đã nén
                        // Đổi extension tên file cho khớp nếu convert sang webp
                        const originalName = file.name.replace(/\.[^.]+$/, "");
                        const newExt = finalType === "image/webp" ? ".webp" : finalType === "image/jpeg" ? ".jpg" : ".jpg";
                        const newName = originalName + newExt;

                        const compressedFile = new File([blob], newName, {
                            type: finalType,
                            lastModified: Date.now(),
                        });
                        resolve(compressedFile);
                    },
                    outputType,
                    quality
                );
            };
        };
        reader.onerror = () => {
            // Nếu FileReader lỗi (quyền truy cập, file bị xóa,...) → resolve file gốc
            console.warn("[compressImage] FileReader lỗi, gửi file gốc:", file.name);
            resolve(file);
        };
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
    const [isOver, setIsOver] = useState(false);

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
            alert("Hệ thống chỉ nhận file ảnh thôi bạn ơi!");
            return;
        }

        setIsUploading(true);
        try {
            // Nén toàn bộ ảnh song song
            const compressedFiles = await Promise.all(
                fileArray.map((file) => compressImage(file, 1280, 0.4))
            );

            // Tạo FormData gửi lên Server Action
            const formData = new FormData();
            formData.append("orderId", orderId.toString());
            formData.append("photoType", photoType);

            compressedFiles.forEach((file) => {
                formData.append("file", file);
            });

            const result = await uploadDeliveryPhotoAction(formData);
            if (result?.success) {
                alert("Đã tải ảnh lên thành công!🎉");
            } else {
                alert("Đã có lỗi xảy ra! ❌\n Vui lòng thử lại sau! 🙏\n " + (result?.error || "Không rõ nguyên nhân"));
            }
        } catch (error: any) {
            alert("Lỗi tải ảnh: \n" + (error.message || error || "Không rõ nguyên nhân"));
        } finally {
            setIsUploading(false);
        }
    };

    // 1. Xử lý khi chọn file truyền thống qua nút bấm (input change)
    const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
        if (e.target.files) {
            await uploadFiles(e.target.files);
            e.target.value = ""; // Reset input để có thể chọn lại cùng 1 file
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
    const photoIds = existingPhotos.map((photo: any) => Number(photo.id));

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
            <div style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: "0.35rem" }}>{label}</div>

            <ViewImageMulti
                filePaths={existingPhotos.map((photo: any) => photo.filePath)}
                photoIds={photoIds}
            />

            {/* Form upload */}
            <div style={{ marginTop: "1rem", display: "flex", alignItems: "center", justifyContent: "center" }}>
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
                            : isOver
                                ? "#10b981" // Màu xanh lá khi đang giữ ảnh đè lên vùng chọn
                                : "var(--color-primary, #0070f3)",

                        cursor: disabled ? "not-allowed" : "pointer",
                        opacity: disabled ? 0.6 : 1,
                        pointerEvents: disabled ? "none" : "auto",
                        boxShadow: disabled ? "none" : "0 4px 6px -1px rgba(0, 0, 0, 0.5)",
                        transform: isOver ? "scale(1.02)" : "none"
                    }}
                >

                    {isUploading ?
                        <>
                            <Loader2 size={28} />
                            <span>Đang nén & Upload ...</span>
                        </> :
                        isOver ?
                            <>
                                <Upload size={28} />
                                <span>Thả ảnh vào đây ...</span>
                            </> :
                            <>
                                <Camera size={28} />
                                <span>Chọn/ Chụp/ Kéo thả/Paste ảnh</span>
                            </>}
                </label>
            </div>
            <div style={{ borderTop: "2px solid #00000040", marginTop: "1rem", width: "100%", height: "1px" }}></div>
        </div>
    );
}

// xem 1 ảnh full screen
// export function ViewImage({
//     filePath,
//     photoId
// }: {
//     filePath: string;
//     photoId: number;
// }) {
//     const [isDeletingId, setIsDeletingId] = useState<number | null>(null);
//     const [isOpen, setIsOpen] = useState(true);

//     if (!filePath || filePath === "#") return null;
//     return (
//         <div style={{
//             backgroundColor: "rgba(0, 0, 0, 0.95)",
//             display: "flex",
//             alignItems: "center",
//             justifyContent: "center",
//             zIndex: 10000,
//             padding: "1rem",
//         }}
//             onClick={() => setIsOpen(false)}
//         >
//             <Link href="#">
//                 <img
//                     src={filePath}
//                     alt="Uploaded Thumbnail"
//                     style={{
//                         width: "100vw",
//                         height: "100vh",
//                         objectFit: "contain",
//                         borderRadius: "0.375rem"
//                     }}
//                 />
//             </Link>

//         </div>

//     );
// }

// xem nhiều ảnh cùng lúc
// export function ViewImageMulti(
//     { filePaths, photoIds }: { filePaths: string[], photoIds: number[] }
// ) {
//     const [isDeletingId, setIsDeletingId] = useState<string | null>(null);

//     const [isOpen, setIsOpen] = useState(false);
//     const [currentIndex, setCurrentIndex] = useState(0);
//     const [currentPhotoId, setCurrentPhotoId] = useState<number>(0);

//     if (!filePaths || filePaths.length === 0) return null;

//     // Các hàm xử lý

//     const nextImage = (e: React.MouseEvent) => {
//         e.stopPropagation(); // Ngăn chặn sự kiện click lan ra ngoài gây đóng modal
//         if (currentIndex < filePaths.length - 1) {
//             setCurrentIndex(currentIndex + 1);
//         }
//     };

//     const prevImage = (e: React.MouseEvent) => {
//         e.stopPropagation();
//         if (currentIndex > 0) {
//             setCurrentIndex(currentIndex - 1);
//         }
//     };

//     return (
//         <div>
//             {/* 1. Hiển thị danh sách ảnh thu nhỏ (Thumbnails) */}
//             <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "10px" }}>
//                 {filePaths.map((path, index) => (<>
//                     <img
//                         key={index}
//                         src={path}
//                         alt={`Thumbnail ${index}`}
//                         onClick={() => {
//                             setCurrentIndex(index);
//                             setIsOpen(true);
//                             setCurrentPhotoId(photoIds[index]);
//                         }}
//                         style={{
//                             width: "100px",
//                             height: "100px",
//                             objectFit: "cover",
//                             borderRadius: "0.375rem",
//                             cursor: "pointer",
//                             border: "1px solid #ccc"
//                         }}
//                     />
//                     {/* <img
//                         src={path}
//                         alt="Hình ảnh minh chứng"
//                         style={{
//                             width: "100px",
//                             height: "100px",
//                             objectFit: "cover",
//                             borderRadius: "0.5rem",
//                             border: "1px solid var(--color-border)",
//                             transition: "transform 0.2s, box-shadow 0.2s"
//                         }}
//                         onError={(e) => {
//                             (e.target as HTMLImageElement).src = '/file.svg';
//                         }}
//                     /> */}
//                 </>))}
//             </div>


//             {/* 2. Trạng thái Full (Modal) */}
//             {isOpen && (
//                 <div
//                     onClick={() => setIsOpen(false)} // Click ra ngoài nền đen sẽ đóng ảnh
//                     style={{
//                         position: "fixed",
//                         top: 0,
//                         left: 0,
//                         width: "100vw",
//                         height: "100vh",
//                         backgroundColor: "rgba(0, 0, 0, 0.85)",
//                         zIndex: 9999, // Đảm bảo nổi lên trên tất cả thành phần khác
//                         display: "flex",
//                         alignItems: "center",
//                         justifyContent: "center"
//                     }}
//                 >
//                     {/* Nút Đóng (Close) */}
//                     <button
//                         onClick={() => setIsOpen(false)}
//                         style={{
//                             position: "absolute",
//                             top: "20px",
//                             right: "30px",
//                             fontSize: "24px",
//                             color: "white",
//                             background: "transparent",
//                             border: "none",
//                             cursor: "pointer",
//                             fontWeight: 1000,
//                             zIndex: 10000
//                         }}
//                     > ✕ </button>

//                     {/* Nút Previous */}
//                     {currentIndex > 0 && (
//                         <button
//                             onClick={prevImage}
//                             style={{
//                                 position: "absolute",
//                                 left: "0",
//                                 padding: "90vh 10%",
//                                 fontSize: "16px",
//                                 cursor: "pointer",
//                                 backgroundColor: 'rgba(0, 0, 0, 0.2)',
//                                 border: 'none',
//                                 borderRadius: '4px',
//                                 transition: 'background-color 0.2s',
//                                 color: "white"
//                             }}
//                         > ◀ </button>
//                     )}

//                     {/* Ảnh Fullscreen */}
//                     {/* <img
//                         src={filePaths[currentIndex]}
//                         alt={`Full screen ${currentIndex}`}
//                         onClick={(e) => e.stopPropagation()} // Click vào ảnh không bị đóng modal
//                         style={{
//                             maxWidth: "80vw",
//                             maxHeight: "85vh",
//                             objectFit: "contain", // Giữ nguyên tỷ lệ gốc của ảnh
//                             borderRadius: "8px",
//                             boxShadow: "0 4px 15px rgba(0,0,0,0.5)"
//                         }}
//                     /> */}

//                     <ViewImage filePath={filePaths[currentIndex]} photoId={photoIds[currentIndex] as number} />

//                     <Trash2 size={18} style={{
//                         position: "fixed",
//                         bottom: "10px",

//                         margin: "0 0 -2px 0"
//                     }} />

//                     <button
//                         type="button"
//                         className={styles.uploadBtn}
//                         // disabled={isDeletingId === photoIds[currentIndex]}
//                         // onClick={() => deleteThisPhoto()}
//                         onClick={async () => {
//                             try {
//                                 setIsDeletingId(photoIds[currentIndex]);
//                                 await deleteDeliveryPhotoAction.bind(null, photoIds[currentIndex])();

//                                 setIsDeletingId(null);
//                             } catch (error) {
//                                 console.error("Lỗi khi xóa ảnh:", error);
//                                 setIsDeletingId(null);
//                             }
//                         }}

//                         style={{
//                             backgroundColor: "#ef4444",
//                             color: "white",
//                             border: "none",
//                             padding: "0.8rem 2rem",
//                             borderRadius: "0.25rem",
//                             cursor: "pointer",
//                             fontSize: "1rem",
//                             fontWeight: 800,
//                             position: "fixed",
//                             bottom: "10px",
//                             left: "50%",
//                             transform: "translateX(-50%)",
//                             zIndex: 10000
//                         }}
//                     >
//                         {/*  */}
//                         {photoIds[currentIndex] ? (
//                             "Đang xóa..."
//                         ) : (
//                             "Xóa"
//                         )}
//                     </button>

//                     {/* Nút Next */}
//                     {currentIndex < filePaths.length - 1 && (
//                         <button
//                             onClick={nextImage}
//                             style={{
//                                 position: "absolute",
//                                 right: "0",
//                                 padding: "90vh 10%",
//                                 fontSize: "16px",
//                                 cursor: "pointer",
//                                 backgroundColor: 'rgba(0, 0, 0, 0.2)',
//                                 border: 'none',
//                                 borderRadius: '4px',
//                                 transition: 'background-color 0.2s',
//                                 color: "white"
//                             }}
//                         >
//                             ▶
//                         </button>
//                     )}

//                 </div>
//             )}
//         </div>
//     );
// }

// Giả sử đây là component ViewImage của bạn, bỏ thẻ <Link> nếu không muốn bị chuyển trang khi đang xem full nhé!
export function ViewImage({ filePath, photoId }: { filePath: string; photoId: number }) {
    return (
        <img
            src={filePath}
            alt={`Photo ${photoId}`}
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

export function ViewImageMulti(
    { filePaths, photoIds }: { filePaths: string[], photoIds: number[] }
) {
    const [isDeletingId, setIsDeletingId] = useState<number | null>(null); // Đổi thành kiểu number để khớp với photoId

    const [isOpen, setIsOpen] = useState(false);
    const [currentIndex, setCurrentIndex] = useState(0);


    // bắt khi click và nhấn phím mũi tên phải để qua ảnh tiếp theo
    // const nextImage = (e: React.MouseEvent) => {
    //     e.stopPropagation();
    //     if (currentIndex < filePaths.length - 1) {
    //         setCurrentIndex(currentIndex + 1);
    //     }
    // };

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

    // bắt khi click và nhấn phím mũi tên trái để quay lại ảnh
    // const prevImage = (e: React.MouseEvent) => {
    //     e.stopPropagation();
    //     if (currentIndex > 0) {
    //         setCurrentIndex(currentIndex - 1);
    //     }
    // };

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "ArrowLeft") { prevImage(); }
            else if (e.key === "ArrowRight") { nextImage(); }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, currentIndex, filePaths.length]);
    // Thêm dependencies để tránh bug stale closure khi ấn phím

    // Phải để ở đây để tránh lỗi infinite render khi chưa có filePaths
    if (!filePaths || filePaths.length === 0) return null;

    const handleDelete = async (e: React.MouseEvent) => {
        e.stopPropagation(); // Ngăn đóng modal khi click xóa
        // check confirm
        if (!window.confirm("Bạn có chắc chắn muốn xóa ảnh này?")) {
            return;
        }

        const currentId = photoIds[currentIndex];
        if (!currentId || isDeletingId !== null) return;

        try {
            setIsDeletingId(currentId);
            // Gọi hàm xóa từ server action hoặc api
            await deleteDeliveryPhotoAction(currentId);

            setIsDeletingId(null);

            // Xử lý UX sau khi xóa thành công: nếu ảnh cuối thì lùi lại, không thì giữ nguyên index của ảnh tiếp theo
            if (filePaths.length === 1) {
                setIsOpen(false);
            } else if (currentIndex === filePaths.length - 1) {
                setCurrentIndex(currentIndex - 1);
            }
        } catch (error) {
            console.error("Lỗi khi xóa ảnh:", error);
            setIsDeletingId(null);
        }
    };

    return (
        <div>
            {/* 1. Hiển thị danh sách ảnh thu nhỏ (Thumbnails) */}
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginTop: "10px" }}>
                {filePaths.map((path, index) => (
                    <img
                        key={index}
                        src={path}
                        alt={`Thumbnail ${index}`}
                        onClick={() => {
                            setCurrentIndex(index);
                            setIsOpen(true);
                        }}
                        onError={(e) => {
                            (e.target as HTMLImageElement).src = '/file.svg';
                        }}
                        style={{
                            width: "100px",
                            height: "100px",
                            objectFit: "cover",
                            borderRadius: "0.375rem",
                            cursor: "pointer",
                            border: "1px solid #ccc"
                        }}
                    />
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
                    <button
                        type="button"
                        className={styles.uploadBtn}
                        disabled={isDeletingId === photoIds[currentIndex]}
                        onClick={handleDelete}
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
            )
            }
        </div >
    );
}

