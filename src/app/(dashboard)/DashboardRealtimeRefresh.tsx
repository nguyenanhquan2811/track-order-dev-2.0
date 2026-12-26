'use client'
import { useRealtimeRefresh } from '@/shared/hooks/useRealtimeRefresh';

// Component để lắng nghe sự kiện order_realtime_update từ server broadcast và refresh page
export default function DashboardRealtimeRefresh() {
  useRealtimeRefresh({ debounceMs: 800, minIntervalMs: 2_500 });
  return null;
}
