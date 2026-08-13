'use client'
import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { NotificationItem, TypeNotification } from '@/modules/orders/types';
import { getInformationNotification } from '@/modules/realtime/context/notificationHelpers';
import styles from "./RealtimeToast.module.css";

// Toast entry bao gồm item + id để track timer riêng
interface ToastEntry {
  id: number;
  item: NotificationItem;
}

let toastIdCounter = 0;

export default function RealtimeToast() {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const router = useRouter();
  // FIX UX: Track timers bằng useRef để clear khi toast bị trim hoặc unmount
  const timerMapRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  // Dismiss một toast theo id và clear timer tương ứng
  const dismissToast = useCallback((id: number) => {
    setToasts(prev => prev.filter(t => t.id !== id));
    const timer = timerMapRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timerMapRef.current.delete(id);
    }
  }, []);

  // Cleanup tất cả timers khi unmount
  useEffect(() => {
    const timers = timerMapRef.current;
    return () => {
      timers.forEach(timer => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // Lắng nghe kênh order_realtime_notification phát từ RealtimeBrokerProvider
  useEffect(() => {
    const handleUpdate = (e: Event) => {
      const item = (e as CustomEvent).detail as NotificationItem;
      if (!item) return;

      const id = ++toastIdCounter;

      setToasts(prev => {
        const next = [{ id, item }, ...prev];
        // FIX UX: Khi vượt quá 5 toast, clear timers của toast bị loại
        if (next.length > 5) {
          const trimmed = next.slice(5);
          trimmed.forEach(t => {
            const timer = timerMapRef.current.get(t.id);
            if (timer) {
              clearTimeout(timer);
              timerMapRef.current.delete(t.id);
            }
          });
          return next.slice(0, 5);
        }
        return next;
      });

      // Timer riêng cho từng toast — auto dismiss sau 10s
      const timer = setTimeout(() => {
        dismissToast(id);
      }, 10000);
      timerMapRef.current.set(id, timer);
    };

    window.addEventListener('order_realtime_notification', handleUpdate);
    return () => window.removeEventListener('order_realtime_notification', handleUpdate);
  }, [dismissToast]);

  // Đánh dấu đã đọc khi click vào toast
  const handleItemClick = async (item: NotificationItem, toastId: number) => {
    dismissToast(toastId);

    if (item.isRead === false && item.notificationId) {
      try {
        const res = await fetch('/api/notifications', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ notificationId: item.notificationId })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        // Sync badge Navbar và trang notification
        window.dispatchEvent(new CustomEvent('notification_read_sync', {
          detail: { type: 'single', notificationId: item.notificationId }
        }));
      } catch (err) {
        console.error('[toast] Lỗi khi đánh dấu đã đọc:', err);
      }
    }

    // FIX UX: Toast xóa đơn điều hướng đến /orders (không phải /orders/{id} đã bị xóa)
    if (item.typeNotification === TypeNotification.DELETE_ORDER) {
      router.push('/orders');
    } else if (item.orderId) {
      router.push(`/orders/${item.orderId}?returnTo=/orders`);
    }
  };

  if (toasts.length === 0) return null;

  return (
    <div className={styles.wrapper}>
      {toasts.map(({ id, item }) => (
        <div
          key={id}
          className={styles.toast}
          onClick={() => handleItemClick(item, id)}
        >
          {/* nút dismiss thủ công */}
          <button
            className={styles.closeBtn}
            onClick={(e) => {
              e.stopPropagation();
              dismissToast(id);
            }}
            aria-label="Đóng thông báo"
          >
            ✕
          </button>

          {/* nội dung notification */}
          <div className={styles.content}>
            {getInformationNotification(item)}
          </div>
        </div>
      ))}
    </div>
  );
}
