"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Upload } from "lucide-react";
import { getSupabaseBrowser } from "@/lib/supabaseBrowserClient";
import Loading from "@/shared/components/Loading";
import { useLoadingScope } from "@/shared/context/LoadingContext";
import styles from "./PublicPaymentCard.module.css";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const MAX_FILE_SIZE = 5 * 1024 * 1024;

function normalizedMime(file: File): string {
  if (ALLOWED_TYPES.has(file.type.toLowerCase())) return file.type.toLowerCase();
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";
  if (extension === "heic") return "image/heic";
  if (extension === "heif") return "image/heif";
  return file.type.toLowerCase();
}

async function responseError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null) as { error?: unknown } | null;
  return typeof body?.error === "string" ? body.error : fallback;
}

export function PublicPaymentEvidenceForm({
  trackingToken,
  availableAt,
  submitted,
  onCompleted,
}: {
  trackingToken: string;
  availableAt: string | null;
  submitted: boolean;
  onCompleted: () => Promise<unknown>;
}) {
  const [isAvailable, setIsAvailable] = useState(() => !availableAt || new Date(availableAt) <= new Date());
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  useLoadingScope(isSubmitting, "Đang gửi ảnh…");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const mutationIdRef = useRef<string | null>(null);
  const submissionInFlight = useRef(false);

  useEffect(() => {
    if (!availableAt || isAvailable) return;
    const remaining = new Date(availableAt).getTime() - Date.now();
    const timer = window.setTimeout(() => setIsAvailable(true), Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [availableAt, isAvailable]);

  function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (selected.length === 0) return;
    if (selected.length > 3) {
      setFeedback({ type: "error", text: "Bạn chỉ có thể gửi tối đa 3 ảnh." });
      return;
    }
    if (selected.some((file) => !ALLOWED_TYPES.has(normalizedMime(file)))) {
      setFeedback({ type: "error", text: "Chỉ chấp nhận ảnh JPEG, PNG, WebP, HEIC hoặc HEIF." });
      return;
    }
    if (selected.some((file) => file.size <= 0 || file.size > MAX_FILE_SIZE)) {
      setFeedback({ type: "error", text: "Mỗi ảnh phải có dung lượng từ 1 byte đến 5 MB." });
      return;
    }
    setFiles(selected);
    mutationIdRef.current = null;
    setFeedback(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionInFlight.current || submitted) return;
    if (files.length === 0) {
      setFeedback({ type: "error", text: "Vui lòng chọn ít nhất một ảnh xác nhận thanh toán." });
      return;
    }
    submissionInFlight.current = true;
    setIsSubmitting(true);
    setFeedback(null);
    try {
      mutationIdRef.current ??= crypto.randomUUID();
      const issueResponse = await fetch("/api/public/payments/evidence/upload-urls", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${trackingToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          files: files.map((file) => ({ mimeType: normalizedMime(file), sizeBytes: file.size })),
        }),
      });
      if (!issueResponse.ok) {
        setFeedback({
          type: "error",
          text: await responseError(issueResponse, "Chưa thể chuẩn bị tải ảnh."),
        });
        return;
      }
      const issued = await issueResponse.json() as {
        uploads: Array<{ ticketId: string; bucket: string; path: string; token: string }>;
      };
      if (issued.uploads.length !== files.length) {
        setFeedback({ type: "error", text: "Hệ thống chưa chuẩn bị đủ lượt tải ảnh. Vui lòng thử lại." });
        return;
      }

      const supabase = getSupabaseBrowser();
      for (let index = 0; index < issued.uploads.length; index += 1) {
        const upload = issued.uploads[index];
        const file = files[index];
        const { error } = await supabase.storage.from(upload.bucket).uploadToSignedUrl(
          upload.path,
          upload.token,
          file,
          { contentType: normalizedMime(file), upsert: false },
        );
        if (error) {
          setFeedback({ type: "error", text: `Không thể tải ảnh số ${index + 1}. Vui lòng thử lại.` });
          return;
        }
      }

      const finalizeResponse = await fetch("/api/public/payments/evidence/finalize", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${trackingToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mutationId: mutationIdRef.current,
          ticketIds: issued.uploads.map((upload) => upload.ticketId),
          note: note.trim() || null,
        }),
      });
      if (!finalizeResponse.ok) {
        setFeedback({
          type: "error",
          text: await responseError(finalizeResponse, "Chưa thể ghi nhận ảnh thanh toán."),
        });
        return;
      }
      setFiles([]);
      setNote("");
      mutationIdRef.current = null;
      setFeedback({ type: "success", text: "Đã gửi ảnh. Bộ phận kế toán sẽ kiểm tra thanh toán của bạn." });
      // The evidence was committed. A failed UI refresh must not report an
      // upload failure and invite the customer to submit the same proof again.
      await onCompleted().catch(() => undefined);
    } catch (error) {
      setFeedback({
        type: "error",
        text: error instanceof Error ? error.message : "Chưa thể gửi ảnh thanh toán. Vui lòng thử lại.",
      });
    } finally {
      submissionInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  if (submitted) {
    return <div className={styles.evidenceSuccess}>Đã gửi ảnh xác nhận. Thanh toán đang được kiểm tra.</div>;
  }
  if (!isAvailable) return null;

  return (
    <form className={styles.evidenceForm} onSubmit={submit}>
      <div>
        <strong>Đã chuyển khoản nhưng chưa được xác nhận?</strong>
        <p>Gửi tối đa 3 ảnh để bộ phận kế toán kiểm tra. Ảnh không tự động xác nhận thanh toán.</p>
      </div>
      <label className={styles.filePicker} title="Chọn ảnh xác nhận" aria-label="Chọn ảnh xác nhận">
        <Upload size={22} aria-hidden="true" />
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
          multiple
          disabled={isSubmitting}
          onChange={chooseFiles}
        />
      </label>
      {files.length > 0 && (
        <ul className={styles.fileList}>
          {files.map((file) => <li key={`${file.name}-${file.size}`}>{file.name}</li>)}
        </ul>
      )}
      <label>
        <span className={styles.label}>Ghi chú cho kế toán (không bắt buộc)</span>
        <textarea
          className={styles.note}
          value={note}
          maxLength={1000}
          disabled={isSubmitting}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Ví dụ: Tôi đã chuyển khoản lúc 14:30"
        />
      </label>
      <button className={styles.submitButton} disabled={isSubmitting}>
        {isSubmitting ? <Loading variant="inline" size="sm" label="Đang gửi ảnh..." /> : "Gửi ảnh để kiểm tra"}
      </button>
      {feedback && (
        <p className={feedback.type === "error" ? styles.error : styles.hint} role={feedback.type === "error" ? "alert" : "status"}>
          {feedback.text}
        </p>
      )}
    </form>
  );
}
