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

                // xử lý định dạng đầu ra nếu là ảnh png thì chuyển sang webp
                const outputType = file.type === "image/png" ? "image/webp" : file.type;


                // Xuất canvas thành file blob định dạng webp hoặc jpeg để giảm dung lượng tối đa
                canvas.toBlob(
                    (blob) => {
                        if (!blob) return reject(new Error("Không xuất được file sau khi nén."));
                        // Tạo lại thực thể File từ Blob đã nén
                        const compressedFile = new File([blob], file.name, {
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


    // 
    const photoIds = existingPhotos.map((photo: any) => Number(photo.id));

    return (
        <div style={{ marginBottom: "1.25rem", opacity: isUploading ? 0.6 : 1 }}>
            <div style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: "0.35rem" }}>{label}</div>


            {/* Hiển thị danh sách nhiều ảnh đã upload cho photoType này */}

            {/* {existingPhotos.map((photo: any) => { 
                // const deleteThisPhoto = deleteDeliveryPhotoAction.bind(null, photo.id);
                // return (
                //     <div key={photo.id} style={{
                //         marginBottom: "0.75rem",
                //         padding: "0.5rem",
                //         border: "1px solid #e5e7eb",
                //         borderRadius: "0.375rem",
                //         backgroundColor: "#f9fafb"
                //     }}>

                //         <div style={{ fontSize: "0.8rem", color: "#16a34a", marginBottom: "0.25rem" }}>
                //             ✓ {photo.filePath.split("/").pop()}
                //         </div>
                //         <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                //         </div>

                //     </div>
                // );
            // })}*/}


            <ViewImageMulti filePaths={existingPhotos.map((photo: any) => photo.filePath)} photoIds={photoIds} />

            {/* Form upload */}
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

    if (!filePaths || filePaths.length === 0) return null;

    const nextImage = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (currentIndex < filePaths.length - 1) {
            setCurrentIndex(currentIndex + 1);
        }
    };

    const prevImage = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (currentIndex > 0) {
            setCurrentIndex(currentIndex - 1);
        }
    };

    const handleDelete = async (e: React.MouseEvent) => {
        e.stopPropagation(); // KHẮC PHỤC: Ngăn đóng modal khi click xóa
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
                    {/* Nút Đóng (Close) */}
                    <button
                        onClick={() => setIsOpen(false)}
                        style={{
                            position: "absolute",
                            top: "20px",
                            right: "30px",
                            fontSize: "24px",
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
                            onClick={prevImage}
                            style={{
                                position: "absolute",
                                left: "20px",
                                top: "90%",
                                transform: "translateY(-50%)",
                                padding: "30px",
                                fontSize: "30px",
                                cursor: "pointer",
                                backgroundColor: 'rgba(255, 255, 255, 0.2)',
                                border: 'none',
                                borderRadius: '30%',
                                color: "white",
                                zIndex: 10001
                            }}
                        > ◀ </button>
                    )}

                    {/* Ảnh Fullscreen */}
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "20px" }}>
                        <ViewImage filePath={filePaths[currentIndex]} photoId={photoIds[currentIndex]} />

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
                                padding: "20px 30px",
                                borderRadius: "0.25rem",
                                cursor: isDeletingId === photoIds[currentIndex] ? "not-allowed" : "pointer",
                                fontSize: "1rem",
                                fontWeight: 800,
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                                opacity: isDeletingId === photoIds[currentIndex] ? 0.7 : 1,
                                zIndex: 10002,
                                position: "fixed",
                                bottom: "7%",
                            }}
                        >
                            <Trash2 size={18} />
                            {isDeletingId === photoIds[currentIndex] ? "Đang xóa..." : "Xóa ảnh này"}
                        </button>
                    </div>

                    {/* Nút Next */}
                    {currentIndex < filePaths.length - 1 && (
                        <button
                            onClick={nextImage}
                            style={{
                                position: "absolute",
                                right: "20px",
                                top: "90%",
                                transform: "translateY(-50%)",
                                padding: "35px",
                                fontSize: "30px",
                                cursor: "pointer",
                                backgroundColor: 'rgba(255, 255, 255, 0.2)',
                                border: 'none',
                                borderRadius: '30%',
                                color: "white",
                                zIndex: 10001
                            }}
                        > ▶ </button>
                    )}
                </div>
            )}
        </div>
    );
}
