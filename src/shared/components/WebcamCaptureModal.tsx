"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Camera, AlertCircle, RefreshCw } from "lucide-react";
import Loading from "@/shared/components/Loading";
import { Portal } from "@/shared/components/Portal";
import { canvasToBlob, getImageExtension } from "@/shared/utils/upload-photos-helper";
import styles from "./WebcamCaptureModal.module.css";

export interface WebcamCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
}

/**
 * Component WebRTC Camera Modal dùng chung cho việc chụp ảnh từ webcam máy tính.
 * Tự động giải phóng hardware camera tracks khi đóng hoặc unmount.
 */
export function WebcamCaptureModal({ isOpen, onClose, onCapture }: WebcamCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureGeneration = useRef(0);
  const captureInFlight = useRef(false);
  const callbacks = useRef({ onClose, onCapture });
  useEffect(() => { callbacks.current = { onClose, onCapture }; }, [onClose, onCapture]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [retryTrigger, setRetryTrigger] = useState(0);

  const handleClose = useCallback(() => {
    captureGeneration.current += 1;
    captureInFlight.current = false;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setError(null);
    setIsLoading(false);
    setIsCapturing(false);
    callbacks.current.onClose();
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    captureGeneration.current += 1;

    async function startCamera() {
      try {
        setError(null);
        setIsLoading(true);

        // 1. Kiểm tra hỗ trợ trình duyệt và Secure Context (HTTPS hoặc localhost)
        if (typeof navigator === "undefined" || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error("INSECURE_OR_UNSUPPORTED");
        }

        // 2. Thử mở webcam với fallback constraints
        // Trên máy tính/laptop, camera là webcam trước (facingMode: "user").
        // Dùng facingMode: { ideal: "user" } để trình duyệt ưu tiên webcam nhưng KHÔNG fail nếu không gắn nhãn
        let stream: MediaStream | null = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: "user" },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
          });
        } catch (constraintErr: unknown) {
          if (!isMounted) return;
          console.warn("Thử constraint lý tưởng không thành công, thử fallback { video: true }:", constraintErr);
          // Fallback cơ bản nhất - mọi webcam phần cứng đều đáp ứng được
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
        }

        if (!isMounted) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch (playErr) {
            console.warn("video.play() cảnh báo:", playErr);
          }
        }
      } catch (err: unknown) {
        if (!isMounted) return;
        console.error("Lỗi khi mở webcam camera:", err);
        const domErr = err as { name?: string; message?: string };
        const errName = domErr.name || "";
        const errMsg = domErr.message || "";

        if (errMsg === "INSECURE_OR_UNSUPPORTED") {
          setError(
            "Trình duyệt không hỗ trợ WebRTC Camera hoặc kết nối hiện tại không an toàn.\n" +
            "Vui lòng truy cập qua https:// hoặc http://localhost (trình duyệt chặn mở camera qua địa chỉ IP HTTP thông thường)."
          );
        } else if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
          setError(
            "Quyền truy cập Camera đã bị từ chối.\n\n" +
            "1. Nếu trình duyệt không hiện hộp thoại hỏi quyền: Nhấp vào biểu tượng Ổ khóa / Camera trên thanh địa chỉ URL và chọn 'Cho phép' (Allow).\n" +
            "2. Trên macOS: Mở Cài đặt hệ thống (System Settings) > Quyền riêng tư & Bảo mật (Privacy & Security) > Camera, và bật cấp quyền cho trình duyệt (Chrome/Safari/Brave/Edge)."
          );
        } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
          setError("Không tìm thấy thiết bị camera/webcam nào trên máy tính này.");
        } else if (errName === "NotReadableError" || errName === "TrackStartError") {
          setError("Không thể khởi động camera do đang bị ứng dụng khác sử dụng (Zoom, FaceTime, Photo Booth...) hoặc bị khóa phần cứng.");
        } else if (errName === "OverconstrainedError") {
          setError("Camera không hỗ trợ độ phân giải hoặc thông số kỹ thuật yêu cầu.");
        } else {
          setError(`Không thể truy cập camera: ${errMsg || errName || "Lỗi không xác định"}. Vui lòng kiểm tra quyền camera trong cài đặt trình duyệt.`);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void startCamera();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        handleClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      isMounted = false;
      captureGeneration.current += 1;
      captureInFlight.current = false;
      window.removeEventListener("keydown", handleKeyDown);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [isOpen, handleClose, retryTrigger]);

  const handleCapture = async () => {
    if (!videoRef.current || captureInFlight.current) return;

    const video = videoRef.current;
    if (!video.videoWidth || !video.videoHeight || video.readyState < 2) {
      setError("Camera chưa có hình ảnh. Vui lòng thử lại.");
      return;
    }
    const generation = captureGeneration.current;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      setError("Không thể xử lý ảnh từ camera. Vui lòng thử lại.");
      return;
    }

    try {
      captureInFlight.current = true;
      setIsCapturing(true);
      ctx.drawImage(video, 0, 0);
      const blob = await canvasToBlob(canvas, "image/jpeg", 0.9);
      if (generation !== captureGeneration.current) return;
      const mimeType = blob.type || "image/jpeg";
      const file = new File([blob], `webcam_${Date.now()}${getImageExtension(mimeType)}`, { type: mimeType });
      callbacks.current.onCapture(file);
      handleClose();
    } catch (captureError) {
      if (generation !== captureGeneration.current) return;
      console.error("Không thể xử lý ảnh từ camera:", captureError);
      setError("Không thể xử lý ảnh từ camera. Vui lòng thử lại.");
    } finally {
      canvas.width = 0;
      canvas.height = 0;
      if (generation === captureGeneration.current) {
        captureInFlight.current = false;
        setIsCapturing(false);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <Portal>
      <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Camera chụp ảnh">
        {(isLoading || isCapturing) && (
          <div className={styles.loadingBox}>
            <Loading
              variant="inline"
              size="sm"
              label={isCapturing ? "Đang xử lý ảnh..." : "Đang kết nối camera..."}
            />
          </div>
        )}

        {error && (
          <div className={styles.errorBox}>
            <div className={styles.errorHeader}>
              <AlertCircle size={18} />
              <span>Không thể mở Camera</span>
            </div>
            <div>{error}</div>
            <button
              type="button"
              onClick={() => setRetryTrigger((prev) => prev + 1)}
              className={styles.btnRetry}
            >
              <RefreshCw size={14} /> Thử lại
            </button>
          </div>
        )}

        <div className={styles.videoWrapper} style={{ display: error ? "none" : "flex" }}>
          <video ref={videoRef} autoPlay playsInline muted className={styles.video} />
        </div>

        <div className={styles.controls}>
          <button type="button" onClick={handleClose} className={styles.btnCancel}>
            {error ? "Đóng" : "Hủy"}
          </button>
          {!error && !isLoading && !isCapturing && (
            <button
              type="button"
              onClick={handleCapture}
              className={styles.btnCapture}
              title="Chụp ảnh"
              aria-label="Chụp ảnh"
            >
              <Camera size={20} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </Portal>
  );
}
