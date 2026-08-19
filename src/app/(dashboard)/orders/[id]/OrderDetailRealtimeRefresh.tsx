'use client'
import { useDirtyFormsContext } from '@/shared/context/DirtyFormsContext';
import { useRealtimeRefresh } from '@/shared/hooks/useRealtimeRefresh';

// Component này lắng nghe sự kiện order_update từ server, khi có sự kiện thì refresh lại trang để cập nhật dữ liệu mới nhất
export default function OrderDetailRealtimeRefresh({ orderId }: { orderId: number }) {
  const dirtyForms = useDirtyFormsContext();
  useRealtimeRefresh({ orderId, isDirty: dirtyForms?.isAnyDirty ?? false });
  return null;
}
