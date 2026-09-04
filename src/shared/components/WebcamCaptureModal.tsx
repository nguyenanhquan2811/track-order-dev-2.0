"use client";

import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Portal } from "@/shared/components/Portal";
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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;

    async function startCamera() {
      try {
        setError(null);
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
        });

        if (!isMounted) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch (err) {
        console.error("Lỗi khi mở camera:", err);
        setError("Không thể truy cập camera. Vui lòng cấp quyền sử dụng camera trong cài đặt trình duyệt.");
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
      window.removeEventListener("keydown", handleKeyDown);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [isOpen]);

  const handleClose = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    onClose();
  };

  const handleCapture = () => {
    if (!videoRef.current) return;

    const video = videoRef.current;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext("2d");

    if (ctx) {
      ctx.drawImage(video, 0, 0);
      canvas.toBlob(
        (blob) => {
          if (blob) {
            const file = new File([blob], `webcam_${Date.now()}.jpg`, { type: "image/jpeg" });
            onCapture(file);
          }
          handleClose();
        },
        "image/jpeg",
        0.9
      );
    }
  };

  if (!isOpen) return null;

  return (
    <Portal>
      <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Camera chụp ảnh">
        {error && <div className={styles.errorBox}>{error}</div>}
        <div className={styles.videoWrapper}>
          <video ref={videoRef} autoPlay playsInline muted className={styles.video} />
        </div>
        <div className={styles.controls}>
          <button type="button" onClick={handleClose} className={styles.btnCancel}>
            Hủy
          </button>
          {!error && (
            <button type="button" onClick={handleCapture} className={styles.btnCapture}>
              <Camera size={18} /> Chụp ảnh
            </button>
          )}
        </div>
      </div>
    </Portal>
  );
}
