"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getSupabaseBrowser } from "@/lib/supabaseBrowserClient";
import type { PublicPaymentSnapshot } from "../publicTypes";
import styles from "./PublicPaymentCard.module.css";
import { PublicPaymentEvidenceForm } from "./PublicPaymentEvidenceForm";

function formatAmount(value: string | null): string {
  if (!value) return "—";
  return `${new Intl.NumberFormat("vi-VN").format(Number(value))} ₫`;
}

async function readErrorMessage(response: Response): Promise<string> {
  const body = await response.json().catch(() => null) as { error?: unknown } | null;
  return typeof body?.error === "string"
    ? body.error
    : "Chưa thể cập nhật trạng thái thanh toán. Vui lòng thử lại sau.";
}

export function PublicPaymentCard({
  trackingToken,
  initialSnapshot,
}: {
  trackingToken: string;
  initialSnapshot: PublicPaymentSnapshot;
}) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [failedQrUrl, setFailedQrUrl] = useState<string | null>(null);
  const qrLoadFailed = snapshot.qrUrl !== null && failedQrUrl === snapshot.qrUrl;

  const refreshSnapshot = useCallback(async () => {
    if (document.visibilityState !== "visible") {
      return { success: true as const, message: "Trang hiện không hoạt động." };
    }
    try {
      const response = await fetch("/api/public/payments/snapshot", {
        headers: { Authorization: `Bearer ${trackingToken}` },
        cache: "no-store",
      });
      if (!response.ok) {
        return { success: false as const, error: await readErrorMessage(response) };
      }
      const next = await response.json() as PublicPaymentSnapshot;
      setSnapshot(next);
      setFeedback(null);
      return { success: true as const, message: "Cập nhật trạng thái thanh toán thành công." };
    } catch {
      return {
        success: false as const,
        error: "Chưa thể cập nhật trạng thái thanh toán. Vui lòng thử lại sau.",
      };
    }
  }, [trackingToken]);

  useEffect(() => {
    if (!snapshot.available || snapshot.updatesComplete) return;
    let cancelled = false;

    async function refreshSafely() {
      const result = await refreshSnapshot();
      if (!cancelled && !result.success) {
        setFeedback(result.error);
      }
    }

    const interval = window.setInterval(() => void refreshSafely(), 15_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refreshSafely();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshSnapshot, snapshot.available, snapshot.updatesComplete]);

  useEffect(() => {
    if (!snapshot.available || snapshot.updatesComplete) return;
    const supabase = getSupabaseBrowser();
    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;

    async function removeChannel() {
      if (!channel) return;
      const current = channel;
      channel = null;
      await supabase.removeChannel(current).catch(() => undefined);
    }

    async function connect() {
      if (cancelled || document.visibilityState !== "visible" || !navigator.onLine) return;
      try {
        const response = await fetch("/api/public/payments/realtime-token", {
          headers: { Authorization: `Bearer ${trackingToken}` },
          cache: "no-store",
        });
        if (!response.ok) return;
        const credentials = await response.json() as {
          accessToken: string;
          accessTokenExpiresAt: number;
          topicToken: string;
        };
        await removeChannel();
        await supabase.realtime.setAuth(credentials.accessToken);
        if (cancelled) return;
        channel = supabase
          .channel(`public_payment_${credentials.topicToken}`, { config: { private: true } })
          .on("broadcast", { event: "public_payment_update" }, () => {
            void refreshSnapshot();
          })
          .subscribe((status) => {
            if (status === "SUBSCRIBED") {
              void refreshSnapshot();
            }
          });
        const delay = Math.max(30_000, credentials.accessTokenExpiresAt - Date.now() - 60_000);
        refreshTimer = setTimeout(() => void connect(), delay);
      } catch (error) {
        console.warn(
          "Không thể kết nối cập nhật thanh toán trực tiếp; hệ thống sẽ tiếp tục kiểm tra định kỳ.",
          error,
        );
      }
    }

    const resume = () => {
      if (document.visibilityState === "visible" && navigator.onLine && !channel) void connect();
    };
    void connect();
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      cancelled = true;
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      void removeChannel();
    };
  }, [refreshSnapshot, snapshot.available, snapshot.status, snapshot.updatedAt, snapshot.updatesComplete, trackingToken]);

  async function copyValue(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(`Đã sao chép ${label}.`);
    } catch {
      setFeedback(`Không thể sao chép ${label}. Vui lòng chọn và sao chép thủ công.`);
    }
  }

  if (!snapshot.available) return null;

  const isPaid = snapshot.status === "PAID";
  const isUnavailableForTransfer = snapshot.status === "CASH" || snapshot.status === "CANCELLED";

  return (
    <section className={styles.card} aria-labelledby="public-payment-title">
      <div className={styles.header}>
        <div>
          <h2 id="public-payment-title" className={styles.title}>Thanh toán chuyển khoản</h2>
          <div className={styles.status} data-status={snapshot.status}>{snapshot.statusLabel}</div>
        </div>
        <div className={styles.amount}>{formatAmount(snapshot.amount)}</div>
      </div>

      {isPaid ? (
        <div className={styles.success} role="status">
          Thanh toán đã được xác nhận thành công. Bạn không cần chuyển khoản thêm.
        </div>
      ) : isUnavailableForTransfer ? (
        <div className={styles.notice} role="status">
          {snapshot.status === "CANCELLED"
            ? "Đơn hàng đã hủy. Vui lòng không thực hiện chuyển khoản."
            : "Đơn hàng được ghi nhận thanh toán bằng tiền mặt."}
        </div>
      ) : snapshot.bank && snapshot.qrUrl ? (
        <>
          <div className={styles.paymentBody}>
            {qrLoadFailed ? (
              <div className={styles.notice} role="alert">
                Chưa thể tải mã QR. Bạn vẫn có thể sao chép thông tin bên cạnh để chuyển khoản.
              </div>
            ) : (
              <Image
                className={styles.qr}
                src={snapshot.qrUrl}
                alt="Mã QR thanh toán chuyển khoản"
                width={420}
                height={420}
                priority
                onError={() => setFailedQrUrl(snapshot.qrUrl)}
              />
            )}
            <div className={styles.details}>
              <CopyRow label="Ngân hàng" value={snapshot.bank.bankName} onCopy={copyValue} />
              <CopyRow label="Số tài khoản" value={snapshot.bank.accountNumber} onCopy={copyValue} />
              <CopyRow label="Chủ tài khoản" value={snapshot.bank.accountName} onCopy={copyValue} />
              <CopyRow label="Số tiền" value={snapshot.amount ?? ""} displayValue={formatAmount(snapshot.amount)} onCopy={copyValue} />
              <CopyRow label="Nội dung chuyển khoản" value={snapshot.bank.paymentCode} onCopy={copyValue} />
            </div>
          </div>
          <p className={styles.hint}>
            Vui lòng chuyển đúng số tiền và nội dung. Hệ thống sẽ tự cập nhật sau khi ngân hàng ghi nhận giao dịch.
          </p>
        </>
      ) : (
        <div className={styles.notice} role="status">
          {snapshot.status === "PREPARING_QR"
            ? "Mã thanh toán đang được chuẩn bị. Trang sẽ tự cập nhật trong ít phút."
            : snapshot.status === "QR_ERROR"
              ? "Mã thanh toán tạm thời chưa sẵn sàng. Vui lòng thử lại sau hoặc liên hệ người bán."
              : "Chưa thể hiển thị thông tin chuyển khoản. Vui lòng liên hệ người bán để được hỗ trợ."}
        </div>
      )}

      {feedback && <p className={feedback.startsWith("Đã sao chép") ? styles.hint : styles.error} role="status">{feedback}</p>}
      {snapshot.evidence.enabled && !isPaid && !isUnavailableForTransfer && (
        <PublicPaymentEvidenceForm
          trackingToken={trackingToken}
          availableAt={snapshot.evidence.availableAt}
          submitted={snapshot.evidence.submitted}
          onCompleted={refreshSnapshot}
        />
      )}
    </section>
  );
}

function CopyRow({
  label,
  value,
  displayValue = value,
  onCopy,
}: {
  label: string;
  value: string;
  displayValue?: string;
  onCopy: (value: string, label: string) => Promise<void>;
}) {
  return (
    <div className={styles.row}>
      <div>
        <span className={styles.label}>{label}</span>
        <span className={styles.value}>{displayValue}</span>
      </div>
      <button className={styles.copyButton} type="button" onClick={() => void onCopy(value, label.toLowerCase())}>
        Sao chép
      </button>
    </div>
  );
}
