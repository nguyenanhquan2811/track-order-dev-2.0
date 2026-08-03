'use client'
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { NotificationItem } from '@/modules/orders/types';
import { getInformationNotification } from '@/app/(dashboard)/notifications/page';
import styles from "./RealtimeToast.module.css";

// Toast entry bao gồm item + id để track timer riêng
interface ToastEntry {
  id: number;         // unique id để key & dismiss
  item: NotificationItem;
}

let toastIdCounter = 0;

export default function RealtimeToast() {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const router = useRouter();

  // Dismiss một toast theo id
  const dismissToast = useCallback((id: number) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  // Lắng nghe kênh order_realtime_notification phát từ RealtimeBrokerProvider
  useEffect(() => {
    const handleUpdate = (e: Event) => {
      const item = (e as CustomEvent).detail as NotificationItem;
      if (!item) return;

      const id = ++toastIdCounter;

      // Thêm vào stack, giới hạn tối đa 5 toast
      setToasts(prev => [{ id, item }, ...prev].slice(0, 5));

      // Timer riêng cho từng toast — auto dismiss sau 10s
      setTimeout(() => {
        dismissToast(id);
      }, 10000);
    };

    window.addEventListener('order_realtime_notification', handleUpdate);
    return () => window.removeEventListener('order_realtime_notification', handleUpdate);
  }, [dismissToast]);

  // đánh dấu đã đọc khi click vào toast
  const handleItemClick = async (item: NotificationItem) => {
    if (item.isRead === false) {
      // gọi api chuyển isRead thành true
      await fetch('/api/notifications', { method: 'PATCH', body: JSON.stringify({ notificationId: item.notificationId }) });
    }
  };

  if (toasts.length === 0) return null;

  return (
    <div className={styles.wrapper}>
      {toasts.map(({ id, item }) => (
        <div
          key={id}
          className={styles.toast}
          onClick={() => {
            handleItemClick(item);
            router.push(`/orders/${item.orderId}?returnTo=/orders`);
            dismissToast(id);
          }}
        >
          {/* nút dismiss thủ công */}
          <button
            className={styles.closeBtn}
            onClick={(e) => {
              e.stopPropagation(); // không trigger onClick của toast
              dismissToast(id);
            }}
            aria-label="Đóng thông báo"
          >
            ✕
          </button>

          {/* nội dung notification — dùng lại getInformationNotification từ Navbar */}
          <div className={styles.content}>
            {getInformationNotification(item)}
          </div>
        </div>
      ))}
    </div>
  );
}
