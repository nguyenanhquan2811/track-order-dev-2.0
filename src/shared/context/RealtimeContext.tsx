'use client'
import { useEffect } from 'react';
import { getSupabaseBrowser } from '@/lib/supabaseBrowserClient';

interface RealtimeProps {
  userId: number;
  permissions: string[];
  hasViewPermission: boolean; // Quyền xem chung để kích hoạt refresh UI
  children: React.ReactNode;
}

/**
 * RealtimeBrokerProvider: component real-time để lắng nghe sự kiện order_realtime_update từ server broadcast
 * - global realtime: khi có thay đổi realtime tính năng refresh lại toàn bộ dữ liệu. phạm vi toàn cục. 
 * - personal notification channel: khi có thay đổi realtime tính năng thông báo. phạm vi cá nhân.
 */
export function RealtimeBrokerProvider({ userId, permissions, hasViewPermission, children }: RealtimeProps) {
  useEffect(() => {
    const supabase = getSupabaseBrowser();
    const activeChannels: any[] = [];

    // =========================================================================
    // 1. CẤU HÌNH KÊNH REFRESH DỮ LIỆU (Mở khi có quyền xem)
    // =========================================================================
    if (hasViewPermission) {
      const refreshChannel = supabase.channel('order_updates_realtime')
        .on('broadcast', { event: 'order_update' }, ({ payload }) => {
          // Bắn event chuyên biệt dành riêng cho việc REFRESH UI
          window.dispatchEvent(
            new CustomEvent('order_realtime_refresh', { detail: payload })
          );
        })
        .subscribe((status) => {
          console.log(`📡 Realtime [Refresh Global]:`, status);
        });

      activeChannels.push(refreshChannel);
    }

    // =========================================================================
    // 2. CẤU HÌNH KÊNH THÔNG BÁO CÁ NHÂN THEO USERID
    // =========================================================================
    const notiChannel = supabase.channel(`user_notifications_${userId}`)
      .on('broadcast', { event: 'order_update' }, ({ payload }) => {
        // Bắn event chuyên biệt dành riêng cho việc HIỂN THỊ THÔNG BÁO Pop-up
        window.dispatchEvent(
          new CustomEvent('order_realtime_notification', { detail: payload })
        );
      })
      .subscribe((status) => {
        console.log(`🔔 Realtime [Notification user_notifications_${userId}]:`, status);
      });

    activeChannels.push(notiChannel);

    // =========================================================================
    // 3. CLEANUP: Đóng toàn bộ các kết nối khi unmount hoặc đổi User/Quyền
    // =========================================================================
    return () => {
      activeChannels.forEach(ch => supabase.removeChannel(ch));
    };
  }, [userId, permissions, hasViewPermission]);
  return <>{children}</>;
}
