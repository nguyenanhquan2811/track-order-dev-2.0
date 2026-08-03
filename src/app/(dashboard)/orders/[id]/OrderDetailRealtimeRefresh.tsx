'use client'
import { useEffect, useTransition } from 'react';
import { useRouter } from 'next/navigation';

// Component này lắng nghe sự kiện order_update từ server, khi có sự kiện thì refresh lại trang để cập nhật dữ liệu mới nhất
export default function OrderDetailRealtimeRefresh({ orderId }: { orderId: number }) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  useEffect(() => {
    const handler = (e: Event) => {
      const payload = (e as CustomEvent).detail;
      // Khi có sự kiện order_update từ server, nếu orderId của sự kiện trùng với orderId của trang thì refresh trang
      if (payload.orderId === orderId) {
        startTransition(() => router.refresh());
      }
    };

    // Lắng nghe sự kiện order_realtime_refresh từ server
    window.addEventListener('order_realtime_refresh', handler);

    // Xóa event listener khi component unmount
    return () => window.removeEventListener('order_realtime_refresh', handler);

  }, [orderId, router]);

  return null;
}
