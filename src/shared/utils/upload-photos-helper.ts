import type { SupabaseClient } from "@supabase/supabase-js";

const CANVAS_BLOB_TIMEOUT_MS = 8_000;
const BASE64_CHUNK_SIZE = 32_768;

export type CanvasImageEncoder = {
  toBlob?: HTMLCanvasElement["toBlob"];
  toDataURL: HTMLCanvasElement["toDataURL"];
};

function tryCanvasToBlob(
  canvas: CanvasImageEncoder,
  outputType: string,
  quality: number,
  timeoutMs: number,
): Promise<Blob | null> {
  const toBlob = canvas.toBlob;
  if (typeof toBlob !== "function") return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      resolve(blob);
    };
    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("Trình duyệt mất quá lâu để xử lý ảnh."));
    }, timeoutMs);

    try {
      toBlob.call(canvas, finish, outputType, quality);
    } catch {
      finish(null);
    }
  });
}

/**
 * Chuyển Data URL do canvas tạo thành Blob hoàn toàn trong bộ nhớ.
 * Giải mã theo từng phần để không giữ thêm một binary string lớn trên mobile.
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const separatorIndex = dataUrl.indexOf(",");
  if (!dataUrl.startsWith("data:") || separatorIndex < 0) {
    throw new Error("Canvas trả về Data URL không hợp lệ.");
  }

  const metadata = dataUrl.slice(5, separatorIndex).split(";");
  const mimeType = metadata[0] || "application/octet-stream";
  const isBase64 = metadata.some((part) => part.toLowerCase() === "base64");
  if (!isBase64) {
    throw new Error("Canvas trả về Data URL không dùng Base64.");
  }

  const base64Data = dataUrl.slice(separatorIndex + 1);
  const byteChunks: ArrayBuffer[] = [];

  for (let offset = 0; offset < base64Data.length; offset += BASE64_CHUNK_SIZE) {
    const binaryChunk = atob(base64Data.slice(offset, offset + BASE64_CHUNK_SIZE));
    const buffer = new ArrayBuffer(binaryChunk.length);
    const bytes = new Uint8Array(buffer);
    for (let index = 0; index < binaryChunk.length; index += 1) {
      bytes[index] = binaryChunk.charCodeAt(index);
    }
    byteChunks.push(buffer);
  }

  return new Blob(byteChunks, { type: mimeType });
}

/**
 * Ưu tiên API Blob bất đồng bộ. Một số WebView cũ không gọi callback của
 * toBlob(). Timeout không hủy native encoder, nên không khởi chạy thêm một
 * lượt Base64 encode khi lượt đầu vẫn có thể đang chiếm bộ nhớ.
 */
export async function canvasToBlob(
  canvas: CanvasImageEncoder,
  outputType: string,
  quality: number,
  timeoutMs = CANVAS_BLOB_TIMEOUT_MS,
): Promise<Blob> {
  const blob = await tryCanvasToBlob(canvas, outputType, quality, timeoutMs);
  if (blob) return blob;

  return dataUrlToBlob(canvas.toDataURL(outputType, quality));
}

async function getDecodedImage(file: File | Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof window !== "undefined" && "createImageBitmap" in window) {
    try {
      return await window.createImageBitmap(file);
    } catch (error) {
      console.warn("createImageBitmap thất bại, chuyển sang bộ giải mã ảnh dự phòng", error);
    }
  }

  return new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);

    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Không thể giải mã tệp ảnh."));
    };
    image.src = objectUrl;
  });
}

function releaseDecodedImage(image: ImageBitmap | HTMLImageElement): void {
  const close = (image as ImageBitmap).close;
  if (typeof close === "function") close.call(image);
}

function getOutputType(file: File): "image/jpeg" | "image/webp" {
  const fileType = file.type.toLowerCase();
  const extension = file.name.split(".").pop()?.toLowerCase();
  return fileType === "image/png" || fileType === "image/webp" || extension === "png" || extension === "webp"
    ? "image/webp"
    : "image/jpeg";
}

export function getImageExtension(mimeType: string): ".jpg" | ".png" | ".webp" {
  if (mimeType.toLowerCase() === "image/png") return ".png";
  if (mimeType.toLowerCase() === "image/webp") return ".webp";
  return ".jpg";
}

/** Nén một ảnh; nếu browser không xử lý được thì giữ file gốc để upload không bị treo. */
export async function compressImage(file: File, maxWidth = 1280, quality = 0.8): Promise<File> {
  try {
    const fileType = file.type.toLowerCase();
    const extension = file.name.split(".").pop()?.toLowerCase();

    if (["image/heic", "image/heif"].includes(fileType) || ["heic", "heif"].includes(extension || "")) {
      const heic2any = (await import("heic2any")).default;
      const converted = await heic2any({
        blob: file,
        toType: "image/jpeg",
        quality,
      });
      const blob = Array.isArray(converted) ? converted[0] : converted;

      file = new File([blob], file.name.replace(/\.(heic|heif)$/i, ".jpg"), {
        type: "image/jpeg",
        lastModified: Date.now(),
      });
    }

    const decodedImage = await getDecodedImage(file);
    let canvas: HTMLCanvasElement | undefined;
    try {
      canvas = document.createElement("canvas");
      let width = decodedImage.width;
      let height = decodedImage.height;

      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }

      canvas.width = width;
      canvas.height = height;

      const context = canvas.getContext("2d");
      if (!context) return file;

      context.drawImage(decodedImage, 0, 0, width, height);

      const outputType = getOutputType(file);
      const compressedBlob = await canvasToBlob(canvas, outputType, quality);
      const finalType = compressedBlob.type || outputType;
      const originalName = file.name.replace(/\.[^.]+$/, "");

      return new File([compressedBlob], originalName + getImageExtension(finalType), {
        type: finalType,
        lastModified: Date.now(),
      });
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      releaseDecodedImage(decodedImage);
    }
  } catch (error) {
    console.error("Không thể nén ảnh; tiếp tục sử dụng file gốc.", error);
    return file;
  }
}

/** Nén tuần tự để tránh nhiều canvas/bitmap độ phân giải cao cùng chiếm RAM trên mobile. */
export async function compressImages(files: File[], maxWidth = 1280, quality = 0.8): Promise<File[]> {
  const compressedFiles: File[] = [];
  for (const file of files) {
    compressedFiles.push(await compressImage(file, maxWidth, quality));
  }
  return compressedFiles;
}

/** Gửi một file bằng lượt tải đã được server cấp; không tự nén hoặc thử lại. */
export function uploadSignedFile(
  storage: SupabaseClient["storage"],
  { bucket, path, token }: { bucket: string; path: string; token: string },
  file: File,
  cacheControl: string,
) {
  return storage.from(bucket).uploadToSignedUrl(path, token, file, {
    contentType: file.type,
    cacheControl,
    upsert: false,
  });
}
