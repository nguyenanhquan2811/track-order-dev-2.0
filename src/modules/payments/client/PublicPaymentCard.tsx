"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getSupabaseBrowser } from "@/lib/supabaseBrowserClient";
import { getRealtimeTokenRetryDelay } from "@/modules/realtime/context/retryPolicy";
import type { PublicPaymentSnapshot } from "../publicTypes";
import styles from "./PublicPaymentCard.module.css";
import { PublicPaymentEvidenceForm } from "./PublicPaymentEvidenceForm";

// Tạm dừng polling trong thời gian chưa triển khai thanh toán công khai.
// Chỉ bật lại khi triển khai và đã đánh giá tần suất tải snapshot.
const PUBLIC_PAYMENT_POLLING_ENABLED = false;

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
  const refreshRealtimeCredentialsRef = useRef<(() => void) | null>(null);
  const lastRealtimeSnapshotKeyRef = useRef(`${initialSnapshot.status}:${initialSnapshot.updatedAt}`);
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
    if (!PUBLIC_PAYMENT_POLLING_ENABLED || !snapshot.available || snapshot.updatesComplete) return;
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
    let currentTopicToken: string | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let connectInFlight = false;
    let connectPending = false;
    let retryAttempt = 0;
    let retryPending = false;
    let currentAccessTokenExpiresAt = 0;

    async function removeChannel() {
      if (!channel) return;
      const current = channel;
      channel = null;
      currentTopicToken = null;
      await supabase.removeChannel(current).catch(() => undefined);
    }

    function scheduleConnect(delay: number) {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        void connect();
      }, delay);
    }

    function scheduleRetry() {
      if (cancelled || document.visibilityState !== "visible" || !navigator.onLine) return;
      retryPending = true;
      scheduleConnect(getRealtimeTokenRetryDelay(retryAttempt));
      retryAttempt += 1;
    }

    function scheduleTokenRefresh(expiresAt: number) {
      currentAccessTokenExpiresAt = expiresAt;
      retryPending = false;
      scheduleConnect(Math.max(30_000, expiresAt - Date.now() - 60_000));
    }

    async function connect() {
      if (cancelled || document.visibilityState !== "visible" || !navigator.onLine) return;
      if (connectInFlight) {
        connectPending = true;
        return;
      }
      connectInFlight = true;
      try {
        const response = await fetch("/api/public/payments/realtime-token", {
          headers: { Authorization: `Bearer ${trackingToken}` },
          cache: "no-store",
        });
        if (!response.ok) {
          if (response.status !== 401 && response.status !== 403 && response.status !== 404) {
            scheduleRetry();
          } else {
            retryPending = false;
          }
          return;
        }
        const credentials = await response.json() as {
          accessToken: string;
          accessTokenExpiresAt: number;
          topicToken: string;
        };

        if (channel && currentTopicToken !== credentials.topicToken) {
          await removeChannel();
        }
        await supabase.realtime.setAuth(credentials.accessToken);
        if (cancelled) return;

        if (!channel) {
          const nextChannel = supabase
            .channel(`public_payment_${credentials.topicToken}`, { config: { private: true } })
            .on("broadcast", { event: "public_payment_update" }, () => {
              void refreshSnapshot();
            })
            .subscribe((status, error) => {
              if (status === "SUBSCRIBED") {
                retryAttempt = 0;
                if (retryPending) {
                  scheduleTokenRefresh(currentAccessTokenExpiresAt);
                }
                void refreshSnapshot();
              } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
                console.warn("Kênh cập nhật thanh toán trực tiếp gặp lỗi.", status, error);
                scheduleRetry();
              } else if (status === "CLOSED" && channel === nextChannel && !cancelled) {
                channel = null;
                currentTopicToken = null;
                scheduleRetry();
              }
            });
          channel = nextChannel;
          currentTopicToken = credentials.topicToken;
        }

        retryAttempt = 0;
        scheduleTokenRefresh(credentials.accessTokenExpiresAt);
      } catch (error) {
        console.warn(
          "Không thể kết nối cập nhật thanh toán trực tiếp; hệ thống sẽ thử kết nối lại.",
          error,
        );
        scheduleRetry();
      } finally {
        connectInFlight = false;
        if (connectPending && !cancelled) {
          connectPending = false;
          void connect();
        }
      }
    }

    const resume = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void connect();
    };
    const requestCredentialsRefresh = () => void connect();
    refreshRealtimeCredentialsRef.current = requestCredentialsRefresh;
    void connect();
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      cancelled = true;
      if (refreshRealtimeCredentialsRef.current === requestCredentialsRefresh) {
        refreshRealtimeCredentialsRef.current = null;
      }
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      void removeChannel();
    };
  }, [refreshSnapshot, snapshot.available, snapshot.updatesComplete, trackingToken]);

  useEffect(() => {
    const snapshotKey = `${snapshot.status}:${snapshot.updatedAt}`;
    if (lastRealtimeSnapshotKeyRef.current === snapshotKey) return;
    lastRealtimeSnapshotKeyRef.current = snapshotKey;
    refreshRealtimeCredentialsRef.current?.();
  }, [snapshot.status, snapshot.updatedAt]);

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
