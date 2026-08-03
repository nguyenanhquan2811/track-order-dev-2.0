'use client'
import { useEffect, useTransition } from 'react';
import { useRouter } from 'next/navigation';

// Component để lắng nghe sự kiện order_realtime_update từ server broadcast và refresh page
export default function DashboardRealtimeRefresh() {
  const router = useRouter();
  const [, startTransition] = useTransition();

  // lắng nghe sự kiện order_realtime_update từ server broadcast
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handler = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => startTransition(() => router.refresh()), 1000);
    };
    window.addEventListener('order_realtime_refresh', handler);

    // khi component unmount thì remove event listener
    return () => {
      window.removeEventListener('order_realtime_refresh', handler);
      if (timer) clearTimeout(timer);
    };
  }, [router]);

  return null;
}
