"use client";

import { useEffect } from "react";
import { registerPushServiceWorker } from "@/modules/notifications/push/client";
import { useNotifications } from "@/shared/context/NotificationContext";

interface PushBridgeMessage {
  type?: string;
  notificationId?: unknown;
}

// thông báo push khi ở app
export function PushNotificationBridge() {
  const { markRead } = useNotifications();

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void registerPushServiceWorker().catch(() => undefined);

    const handleMessage = (event: MessageEvent<PushBridgeMessage>) => {
      if (
        event.data?.type === "PUSH_NOTIFICATION_CLICKED"
        && Number.isInteger(event.data.notificationId)
        && Number(event.data.notificationId) > 0
      ) {
        void markRead(Number(event.data.notificationId)).catch(() => undefined);
      }
    };
    navigator.serviceWorker.addEventListener("message", handleMessage);
    return () => navigator.serviceWorker.removeEventListener("message", handleMessage);
  }, [markRead]);

  return null;
}
