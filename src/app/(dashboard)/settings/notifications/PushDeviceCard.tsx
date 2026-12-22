"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Loading from "@/shared/components/Loading";
import {
  getCurrentPushSubscription,
  isIosDevice,
  isStandaloneDisplayMode,
  reconcileCurrentPushSubscription,
  resolvePushDeviceState,
  subscribeCurrentDevice,
  supportsWebPush,
  unsubscribeCurrentDevice,
  type PushDeviceState,
} from "@/modules/notifications/push/client";
import styles from "./page.module.css";

const STATE_COPY: Record<PushDeviceState, string> = {
  unsupported: "Trình duyệt này không hỗ trợ thông báo đẩy.",
  "ios-not-installed": "Hãy thêm ứng dụng vào Màn hình chính để nhận thông báo.",
  default: "Nhận cập nhật đơn hàng ngay cả khi ứng dụng đang đóng hoặc màn hình bị khóa.",
  denied: "Quyền thông báo đã bị chặn. Hãy bật lại trong cài đặt trình duyệt hoặc hệ điều hành.",
  subscribed: "Thiết bị này đang nhận thông báo đẩy.",
  error: "Không thể cập nhật thông báo đẩy. Vui lòng thử lại.",
};

export function PushDeviceCard() {
  const [state, setState] = useState<PushDeviceState>("default");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const supported = supportsWebPush();
    if (!supported) {
      setState("unsupported");
      setBusy(false);
      return;
    }

    const ios = isIosDevice();
    const standalone = isStandaloneDisplayMode();
    if (ios && !standalone) {
      setState("ios-not-installed");
      setBusy(false);
      return;
    }

    try {
      const currentResult = await getCurrentPushSubscription();
      if (!currentResult.success) {
        setError(currentResult.error);
        setState("error");
        return;
      }
      const current = currentResult.data;
      setState(resolvePushDeviceState({
        supported,
        ios,
        standalone,
        permission: Notification.permission,
        subscribed: Boolean(current),
      }));
      if (current && Notification.permission === "granted") {
        const reconciled = await reconcileCurrentPushSubscription();
        if (!reconciled.success) setError(reconciled.error);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : STATE_COPY.error);
      setState("error");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  async function handleEnable() {
    setBusy(true);
    setError("");
    try {
      const result = await subscribeCurrentDevice();
      if (!result.success) {
        if (Notification.permission === "denied") setState("denied");
        else {
          setError(result.error);
          setState("error");
        }
        return;
      }
      setState("subscribed");
    } catch (cause) {
      if (Notification.permission === "denied") setState("denied");
      else {
        setError(cause instanceof Error ? cause.message : STATE_COPY.error);
        setState("error");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable() {
    setBusy(true);
    setError("");
    try {
      const result = await unsubscribeCurrentDevice();
      if (!result.success) {
        setError(result.error);
        setState("error");
        return;
      }
      setState("default");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : STATE_COPY.error);
      setState("error");
    } finally {
      setBusy(false);
    }
  }

  const actionable = state === "default" || state === "error" || state === "subscribed";
  return (
    <section className={styles.pushCard} aria-live="polite">
      <div className={styles.pushCardContent}>
        <h2 className={styles.pushCardTitle}>Thông báo đẩy trên thiết bị này</h2>
        <p className={state === "error" ? styles.errorMessage : styles.eventDescription}>
          {error || STATE_COPY[state]}
        </p>
        <Link
          className={styles.pushGuideLink}
          href={state === "ios-not-installed"
            ? "/settings/notifications/install-guide#iphone-ipad"
            : "/settings/notifications/install-guide"}
          prefetch={false}
        >
          {state === "ios-not-installed"
            ? "Cài app trên iPhone/iPad"
            : "Hướng dẫn cài app trên điện thoại hoặc máy tính"}
        </Link>
      </div>
      {actionable && (
        <button
          type="button"
          className={state === "subscribed" ? styles.pushDisableButton : styles.pushEnableButton}
          onClick={state === "subscribed" ? handleDisable : handleEnable}
          disabled={busy}
        >
          {busy ? <Loading variant="inline" size="sm" label="Đang xử lý..." /> : state === "subscribed" ? "Tắt trên thiết bị này" : "Bật thông báo"}
        </button>
      )}
      {busy && !actionable && (
        <div className={styles.eventDescription}>
          <Loading variant="inline" size="sm" label="Đang kiểm tra thiết bị..." />
        </div>
      )}
    </section>
  );
}
