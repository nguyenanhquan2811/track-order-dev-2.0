'use client'
import { useRealtimeRefresh } from '@/shared/hooks/useRealtimeRefresh';

// Component này lắng nghe sự kiện order_update từ server, khi có sự kiện thì refresh lại trang để cập nhật dữ liệu mới nhất
export default function OrderDetailRealtimeRefresh({ orderId, version }: { orderId: number; version: number }) {
  // Detail page vẫn refresh Server Component khi form dirty. Client editor có
  // stable identity và tự merge/prompt theo scope nên draft không bị clobber.
  useRealtimeRefresh({ orderId, currentVersion: version, isDirty: false });
  return null;
}
