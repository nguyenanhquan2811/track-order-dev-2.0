"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, X } from "lucide-react";
import { createComplaint } from "@/modules/complaints/actions";
import { uploadComplaintPhotosDirect } from "@/modules/complaints/client/uploadComplaintPhotos";
import { OrderPhotoPicker } from "@/shared/components/order/OrderPhotos";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";
import { useLoading, useLoadingScope } from "@/shared/context/LoadingContext";
import { compressImages } from "@/shared/utils/upload-photos-helper";
import uxStyles from "../orderDetailUx.module.css";
import styles from "./complaints.module.css";

interface CreateComplaintTaskPanelProps {
  orderId: number;
  orderCode: string;
  returnTo: string;
  onDirtyChange: (dirty: boolean) => void;
  onUploadStateChange: (uploading: boolean, inputId: string) => void;
}

export function CreateComplaintTaskPanel({
  orderId,
  orderCode,
  returnTo,
  onDirtyChange,
  onUploadStateChange,
}: CreateComplaintTaskPanelProps) {
  const router = useRouter();
  const inputId = useId();
  const { startNavigation } = useLoading();
  const { feedback, setFeedback, clearFeedback } = useFeedback();

  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);

  useLoadingScope(submitting, "Đang tạo phiếu khiếu nại…");

  const isDirty = note.trim().length > 0 || files.length > 0;

  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    onUploadStateChange(uploadingPhotos, inputId);
    return () => onUploadStateChange(false, inputId);
  }, [inputId, onUploadStateChange, uploadingPhotos]);

  const handleFilesSelected = (incoming: File[]) => {
    const valid = incoming.filter((file) => {
      if (file.type.startsWith("image/")) return true;
      const ext = file.name.split(".").pop()?.toLowerCase();
      return ["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(ext ?? "");
    });
    if (valid.length === 0) {
      setFeedback({ type: "error", text: "Vui lòng chọn đúng tệp hình ảnh." });
      return;
    }
    setFiles((current) => [...current, ...valid].slice(0, 10));
  };

  const removeFile = (index: number) => {
    setFiles((current) => current.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || note.trim().length < 3) return;
    clearFeedback();
    setSubmitting(true);
    try {
      const res = await createComplaint({ orderId, note: note.trim() });
      if (!res.success) {
        setFeedback({ type: "error", text: res.error.message });
        return;
      }

      let uploadErr: string | null = null;
      if (files.length > 0) {
        setUploadingPhotos(true);
        try {
          const compressed = await compressImages(files, 1280, 0.45);
          const finalized = await uploadComplaintPhotosDirect(res.data.complaintId, compressed);
          if (!finalized.success) {
            uploadErr = finalized.error.message;
          }
        } catch {
          uploadErr = "Không thể tải ảnh khiếu nại lên hệ thống.";
        } finally {
          setUploadingPhotos(false);
        }
      }

      onDirtyChange(false);
      setNote("");
      setFiles([]);

      const orderDetailReturn = returnTo && returnTo !== "/orders"
        ? `/orders/${orderId}?returnTo=${encodeURIComponent(returnTo)}`
        : `/orders/${orderId}`;
      const query = new URLSearchParams({ returnTo: orderDetailReturn });
      if (uploadErr) {
        query.set("uploadError", uploadErr);
      }
      startNavigation();
      router.push(`/orders/${res.data.rootOrderId}/complaints/${res.data.complaintId}?${query.toString()}`);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className={uxStyles.stack}>
      <ActionFeedback value={feedback} onDismiss={clearFeedback} />

      <div className={uxStyles.flag}>
        Phiếu khiếu nại mới của đơn <strong>{orderCode}</strong> sẽ được gửi thông báo ngay cho bộ phận Kho tiếp nhận kiểm tra.
      </div>

      <label htmlFor="complaint-create-note" className={uxStyles.fieldLabel}>
        <span>Nội dung / ghi chú khiếu nại *</span>
        <textarea
          id="complaint-create-note"
          className={uxStyles.fieldTextarea}
          rows={4}
          required
          minLength={3}
          maxLength={2000}
          disabled={submitting}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Mô tả chi tiết phản ánh của khách (thiếu số lượng, lỗi chất lượng, mã hàng, quy cách...)"
        />
      </label>

      <div className={uxStyles.proofBox}>
        <OrderPhotoPicker
          label={`Ảnh minh chứng khiếu nại (${files.length}/10 · không bắt buộc)`}
          multiple
          disabled={submitting || files.length >= 10}
          isUploading={uploadingPhotos}
          uploadingLabel="Đang nén & tải ảnh khiếu nại..."
          onFilesSelected={handleFilesSelected}
        >
          {files.length > 0 && (
            <ul className={styles.stagedFileList} aria-label="Danh sách ảnh đã chọn">
              {files.map((file, index) => (
                <li key={`${file.name}-${file.size}-${index}`} className={styles.stagedFileChip}>
                  <span className={styles.stagedFileName}>{file.name}</span>
                  <button
                    type="button"
                    className={styles.stagedFileRemove}
                    disabled={submitting}
                    onClick={() => removeFile(index)}
                    aria-label={`Bỏ chọn ${file.name}`}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </OrderPhotoPicker>
      </div>

      <button
        type="submit"
        className={uxStyles.primaryBtn}
        style={{ width: "100%" }}
        disabled={submitting || uploadingPhotos || note.trim().length < 3}
      >
        <AlertTriangle size={17} aria-hidden="true" />
        {submitting ? "Đang tạo phiếu..." : "Tạo phiếu khiếu nại"}
      </button>
    </form>
  );
}
