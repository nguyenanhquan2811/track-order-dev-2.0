'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import {
  PackagePlus,
  Truck,
  CreditCard,
  UserCheck,
  MapPin,
  Edit3,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Package,
  Bell,
  X,
} from 'lucide-react';
import { NotificationItem, TypeNotification, OrderStatus, PaymentStatus } from '@/modules/orders/types';
import styles from './RealtimeToast.module.css';
import { useNotifications } from '@/shared/context/NotificationContext';
import { useLoading } from '@/shared/context/LoadingContext';
import { useIsMobile } from '@/shared/hooks/useIsMobile';

interface ToastEntry {
  id: number;
  item: NotificationItem;
}

let toastIdCounter = 0;
const MAX_DESKTOP_TOASTS = 5;
const MAX_MOBILE_TOASTS = 1;
const AUTO_DISMISS_MS = 10000;
const DRAG_DISMISS_THRESHOLD = -40; // Kéo lên ít nhất 40px để đóng

// Định dạng thời gian hiển thị gọn gàng
function formatTime(createdAt?: Date | string): string {
  if (!createdAt) return '';
  try {
    const date = typeof createdAt === 'string' ? new Date(createdAt) : createdAt;
    return date.toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

// Xác định icon và theme màu sắc theo biến chuẩn trong globals.css
function getNotificationTheme(item: NotificationItem): {
  icon: React.ReactNode;
  themeClass: string;
  barClass: string;
} {
  // Nhóm nguy hiểm / hủy / hết hàng / xóa đơn
  if (
    item.toStatus === OrderStatus.NO_STOCK ||
    item.toStatus === OrderStatus.CANCELLED ||
    item.typeNotification === TypeNotification.DELETE_ORDER ||
    item.eventCode === "complaint.cancelled"
  ) {
    return {
      icon: item.typeNotification === TypeNotification.DELETE_ORDER ? (
        <Trash2 size={18} />
      ) : (
        <AlertTriangle size={18} />
      ),
      themeClass: styles.themeDanger,
      barClass: styles.barDanger,
    };
  }

  // Nhóm giao hàng / cập nhật tài xế / địa chỉ
  if (
    item.toStatus === OrderStatus.DELIVERING ||
    item.typeNotification === TypeNotification.UPDATE_DELIVERY_PERSON ||
    item.typeNotification === TypeNotification.UPDATE_DELIVERY_INFO
  ) {
    const icon = item.typeNotification === TypeNotification.UPDATE_DELIVERY_PERSON ? (
      <UserCheck size={18} />
    ) : item.typeNotification === TypeNotification.UPDATE_DELIVERY_INFO ? (
      <MapPin size={18} />
    ) : (
      <Truck size={18} />
    );
    return {
      icon,
      themeClass: styles.themeDelivering,
      barClass: styles.barDelivering,
    };
  }

  // Đã soạn xong / Đã có hàng
  if (
    item.toStatus === OrderStatus.PREPARED ||
    item.toStatus === OrderStatus.STOCK_READY
  ) {
    return {
      icon: <Package size={18} />,
      themeClass: styles.themePrepared,
      barClass: styles.barPrepared,
    };
  }

  // Đang soạn / Lệnh cắt / Đang cắt / Đang kéo
  if (
    item.toStatus === OrderStatus.PREPARING ||
    item.toStatus === OrderStatus.CUT_ORDER_CREATED ||
    item.toStatus === OrderStatus.CUTTING ||
    item.toStatus === OrderStatus.PULLING ||
    item.eventCode === "order.production.cut_order_created" ||
    item.eventCode === "order.production.cut_order_cutting"
  ) {
    return {
      icon: item.toStatus === OrderStatus.PULLING ? <Truck size={18} /> : <Package size={18} />,
      themeClass: styles.themeWarning,
      barClass: styles.barWarning,
    };
  }

  // Đã giao / Đã thanh toán
  if (
    item.toStatus === OrderStatus.DELIVERED ||
    item.toPayment === PaymentStatus.PAID ||
    item.typeNotification === TypeNotification.UPDATE_PAYMENT_STATUS ||
    item.eventCode === "complaint.resolved"
  ) {
    return {
      icon: item.toPayment === PaymentStatus.PAID ? (
        <CreditCard size={18} />
      ) : (
        <CheckCircle2 size={18} />
      ),
      themeClass: styles.themeSuccess,
      barClass: styles.barSuccess,
    };
  }

  // Sửa thông tin cơ bản
  if (item.typeNotification === TypeNotification.UPDATE_ORDER_BASIC_INFO) {
    return {
      icon: <Edit3 size={18} />,
      themeClass: styles.themePrimary,
      barClass: styles.barPrimary,
    };
  }

  if (item.typeNotification === TypeNotification.COMPLAINT_ACTIVITY) {
    return {
      icon: <AlertTriangle size={18} />,
      themeClass: styles.themeWarning,
      barClass: styles.barWarning,
    };
  }

  // Tạo đơn hàng mới / Mặc định
  return {
    icon: item.typeNotification === TypeNotification.CREATE_ORDER ? (
      <PackagePlus size={18} />
    ) : (
      <Bell size={18} />
    ),
    themeClass: styles.themePrimary,
    barClass: styles.barPrimary,
  };
}

// Subcomponent riêng cho từng thẻ Toast để quản lý gesture vuốt lên và timer
function ToastCard({
  entry,
  onDismiss,
  onClickItem,
}: {
  entry: ToastEntry;
  onDismiss: (id: number) => void;
  onClickItem: (item: NotificationItem, id: number) => void;
}) {
  const { id, item } = entry;
  const [offsetY, setOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const dragStartYRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef<number | null>(null);
  const hasDraggedRef = useRef<boolean>(false);

  const remainingTimeRef = useRef(AUTO_DISMISS_MS);
  const lastStartRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  // Kích hoạt animation thoát mượt mà trước khi loại khỏi state
  const triggerExit = useCallback(() => {
    if (isExiting || exitTimerRef.current !== null) return;
    setIsExiting(true);
    exitTimerRef.current = setTimeout(() => {
      exitTimerRef.current = null;
      onDismiss(id);
    }, 200);
  }, [id, isExiting, onDismiss]);

  // Quản lý timer tự đóng 10s và tạm dừng khi hover/drag
  useEffect(() => {
    if (isHovered || isDragging || isExiting) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (lastStartRef.current !== null) {
        const elapsed = Date.now() - lastStartRef.current;
        remainingTimeRef.current = Math.max(0, remainingTimeRef.current - elapsed);
      }
    } else {
      lastStartRef.current = Date.now();
      timerRef.current = setTimeout(() => {
        triggerExit();
      }, remainingTimeRef.current);
    }

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [isHovered, isDragging, isExiting, triggerExit]);

  // Bắt đầu cử chỉ chạm / kéo
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a')) {
      return;
    }
    if (e.button !== 0) return;

    dragStartYRef.current = e.clientY;
    dragStartTimeRef.current = Date.now();
    hasDraggedRef.current = false;
    setIsDragging(true);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Bỏ qua nếu browser không hỗ trợ pointer capture
    }
  };

  // Di chuyển ngón tay / chuột
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || dragStartYRef.current === null) return;

    const deltaY = e.clientY - dragStartYRef.current;
    if (Math.abs(deltaY) > 5) {
      hasDraggedRef.current = true;
    }

    // Vuốt lên (deltaY < 0): chuyển động 1:1
    // Kéo xuống (deltaY > 0): giảm chấn mạnh để gợi ý chỉ vuốt lên
    if (deltaY < 0) {
      setOffsetY(deltaY);
    } else {
      setOffsetY(deltaY * 0.15);
    }
  };

  // Thả ngón tay / chuột
  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Bỏ qua
    }
    setIsDragging(false);

    const duration = Math.max(1, Date.now() - (dragStartTimeRef.current || 0));
    const velocity = offsetY / duration; // px per ms (âm khi hướng lên)

    // Nếu vuốt lên quá ngưỡng 40px HOẶC hất nhanh lên trên (velocity < -0.35 và đã kéo >= 15px)
    if (offsetY <= DRAG_DISMISS_THRESHOLD || (velocity < -0.35 && offsetY <= -15)) {
      triggerExit();
    } else {
      // Bật đàn hồi trở lại vị trí ban đầu
      setOffsetY(0);
    }
    dragStartYRef.current = null;
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Bỏ qua
    }
    setIsDragging(false);
    setOffsetY(0);
    dragStartYRef.current = null;
  };

  // Click mở chi tiết đơn hàng (chỉ kích hoạt nếu không phải đang vuốt)
  const handleClick = () => {
    if (hasDraggedRef.current) return;
    onClickItem(item, id);
  };

  const theme = getNotificationTheme(item);
  const formattedTime = formatTime(item.createdAt);
  const displayTitle = item.presentation?.title || item.orderCode || 'Thông báo';
  const displayLabel = item.presentation?.label;
  const displayDescription = item.presentation?.description;

  // Tính toán dynamic style khi đang kéo hoặc thoát (dùng translate3d để Safari tăng tốc phần cứng)
  const cardStyle: React.CSSProperties | undefined = isExiting
    ? {
        transform: 'translate3d(0, -60px, 0)',
        WebkitTransform: 'translate3d(0, -60px, 0)',
        opacity: 0,
        transition: 'transform 0.2s cubic-bezier(0.4, 0, 1, 1), opacity 0.2s cubic-bezier(0.4, 0, 1, 1)',
        WebkitTransition: '-webkit-transform 0.2s cubic-bezier(0.4, 0, 1, 1), opacity 0.2s cubic-bezier(0.4, 0, 1, 1)',
      }
    : isDragging || offsetY !== 0
    ? {
        transform: `translate3d(0, ${offsetY}px, 0)`,
        WebkitTransform: `translate3d(0, ${offsetY}px, 0)`,
        opacity: Math.max(0.15, 1 - Math.abs(offsetY) / 120),
        transition: isDragging ? 'none' : 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.25s',
        WebkitTransition: isDragging ? 'none' : '-webkit-transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.25s',
      }
    : undefined;

  return (
    <div
      className={clsx(
        styles.toast,
        isDragging && styles.toastDragging,
        isExiting && styles.toastExiting,
        (isHovered || isDragging) && styles.toastPaused
      )}
      style={cardStyle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={handleClick}
      role="alert"
      aria-live="polite"
    >
      {/* Thanh gạt gợi ý cử chỉ vuốt lên */}
      <div className={styles.dragHandle} title="Vuốt lên để đóng" />

      {/* Header: Icon + Metadata + Nút đóng */}
      <div className={styles.header}>
        <div className={clsx(styles.iconBox, theme.themeClass)}>
          {theme.icon}
        </div>

        <div className={styles.meta}>
          <div className={styles.topRow}>
            <span className={styles.title} title={displayTitle}>
              {displayTitle}
            </span>
            <span className={styles.time}>{formattedTime}</span>
          </div>
          {displayLabel && (
            <div className={styles.label}>{displayLabel}</div>
          )}
        </div>

        {/* Nút đóng thủ công */}
        <button
          type="button"
          className={styles.closeBtn}
          onClick={(e) => {
            e.stopPropagation();
            triggerExit();
          }}
          aria-label="Đóng thông báo"
          title="Đóng thông báo"
        >
          <X size={14} />
        </button>
      </div>

      {/* Body: Mô tả chi tiết nếu có */}
      {displayDescription && (
        <div className={styles.body}>
          <p className={styles.description}>{displayDescription}</p>
        </div>
      )}

      {/* Thanh đếm ngược thời gian tự đóng */}
      <div className={styles.progressTrack}>
        <div className={clsx(styles.progressBar, theme.barClass)} />
      </div>
    </div>
  );
}

export default function RealtimeToast() {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const isMobile = useIsMobile();
  const isMobileRef = useRef(isMobile);
  const router = useRouter();
  const { markRead } = useNotifications();
  const { startNavigation } = useLoading();

  useEffect(() => {
    isMobileRef.current = isMobile;
  }, [isMobile]);

  // Dismiss một toast theo id
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => {
      if (!prev.some((t) => t.id === id)) return prev;
      // Trên mobile chỉ hiển thị 1 toast nên khi đóng thì dọn luôn các toast cũ còn tồn khi thu nhỏ từ desktop
      if (isMobileRef.current) return [];
      return prev.filter((t) => t.id !== id);
    });
  }, []);

  // Lắng nghe kênh order_realtime_notification phát từ RealtimeBrokerProvider
  useEffect(() => {
    const handleUpdate = (e: Event) => {
      const item = (e as CustomEvent).detail as NotificationItem;
      if (!item) return;

      const id = ++toastIdCounter;
      const maxToasts = isMobileRef.current ? MAX_MOBILE_TOASTS : MAX_DESKTOP_TOASTS;

      setToasts((prev) => [{ id, item }, ...prev].slice(0, maxToasts));
    };

    window.addEventListener('order_realtime_notification', handleUpdate);
    return () => window.removeEventListener('order_realtime_notification', handleUpdate);
  }, []);

  // Đánh dấu đã đọc và điều hướng khi click vào toast
  const handleItemClick = async (item: NotificationItem, toastId: number) => {
    dismissToast(toastId);

    if (item.isRead === false && item.notificationId) {
      try {
        await markRead(item.notificationId);
      } catch (err) {
        console.error('[toast] Lỗi khi đánh dấu đã đọc:', err);
      }
    }

    startNavigation();
    router.push(item.targetUrl);
  };

  const visibleToasts = isMobile ? toasts.slice(0, MAX_MOBILE_TOASTS) : toasts;

  if (visibleToasts.length === 0) return null;

  return (
    <div className={styles.wrapper}>
      {visibleToasts.map((entry) => (
        <ToastCard
          key={entry.id}
          entry={entry}
          onDismiss={dismissToast}
          onClickItem={handleItemClick}
        />
      ))}
    </div>
  );
}
