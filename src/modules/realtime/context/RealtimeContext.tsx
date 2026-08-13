'use client'
import { useEffect } from 'react';
import { getSupabaseBrowser } from '@/lib/supabaseBrowserClient';
import type { NotificationItem } from '@/modules/orders/types';
import type { RealtimeChannel } from '@supabase/supabase-js';

interface RealtimeProps {
  channelToken?: string;
  globalChannelToken?: string;
  realtimeAccessToken?: string;
  realtimeAccessTokenExpiresAt?: number;
  children: React.ReactNode;
}

interface RealtimeTokenResponse {
  accessToken: string;
  accessTokenExpiresAt: number;
  channelToken: string;
  globalChannelToken?: string;
}

/**
 * RealtimeBrokerProvider: lắng nghe private Supabase Realtime channels khi có
 * JWT authorization.
 *
 * 1. Kênh GLOBAL `order_refresh_<globalChannelToken>`:
 *    - Private channel + RLS yêu cầu quyền order:view trong JWT
 *    - Dùng để trigger reload danh sách đơn hàng
 *
 * 2. Kênh CÁ NHÂN `user_notif_<channelToken>`:
 *    - Private channel + RLS so khớp token riêng trong JWT
 *    - Dùng để nhận notification cá nhân (badge, toast)
 */
export function RealtimeBrokerProvider({
  channelToken,
  globalChannelToken,
  realtimeAccessToken,
  realtimeAccessTokenExpiresAt,
  children,
}: RealtimeProps) {
  useEffect(() => {
    const supabase = getSupabaseBrowser();
    let activeChannels: RealtimeChannel[] = [];
    let cancelled = false;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let refreshInFlight = false;

    const dispatchNotification = (item: NotificationItem) => {
      window.dispatchEvent(
        new CustomEvent('order_realtime_notification', { detail: item })
      );
    };

    const removeActiveChannels = async () => {
      const channels = activeChannels;
      activeChannels = [];
      await Promise.allSettled(
        channels.map(channel => supabase.removeChannel(channel))
      );
    };

    const subscribePrivateChannels = async (credentials: RealtimeTokenResponse) => {
      await removeActiveChannels();
      await supabase.realtime.setAuth(credentials.accessToken);
      if (cancelled) return;

      // =========================================================================
      // 1. KÊNH GLOBAL — refresh danh sách đơn hàng
      // =========================================================================
      if (credentials.globalChannelToken) {
        const refreshChannel = supabase
          .channel(`order_refresh_${credentials.globalChannelToken}`, {
            config: { private: true },
          })
          .on('broadcast', { event: 'order_update' }, ({ payload }) => {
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
      // 2. KÊNH CÁ NHÂN — notification badge + toast
      //    Tên: user_notif_<channelToken>  (HMAC riêng từng user)
      // =========================================================================
      const notiChannel = supabase
        .channel(`user_notif_${credentials.channelToken}`, {
          config: { private: true },
        })
        .on('broadcast', { event: 'order_update' }, ({ payload }) => {
          dispatchNotification(payload as NotificationItem);
        })
        .subscribe((status) => {
          console.log('🔔 Realtime [Personal Notification]:', status);
        });

      activeChannels.push(notiChannel);
    };

    // Lên lịch làm mới token
    const scheduleTokenRefresh = (expiresAt: number) => {
      if (refreshTimer) clearTimeout(refreshTimer);

      // Xin token mới trước khi hết hạn 5 phút. Tối thiểu chờ 1 giây để
      // tránh vòng lặp nếu clock client bị lệch.
      const delay = Math.max(1_000, expiresAt - Date.now() - 5 * 60 * 1000);
      refreshTimer = setTimeout(() => void refreshAccessToken(), delay);
    };

    const refreshAccessToken = async () => {
      if (cancelled || refreshInFlight) return;
      refreshInFlight = true;

      try {
        const response = await fetch('/api/realtime/token', {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const credentials = await response.json() as RealtimeTokenResponse;
        if (cancelled) return;

        // Rejoin để Supabase chạy lại RLS với claims/permissions mới.
        await subscribePrivateChannels(credentials);
        scheduleTokenRefresh(credentials.accessTokenExpiresAt);
      } catch (error) {
        console.error('[Realtime] Không thể gia hạn access token:', error);
        // Đây chỉ là retry cấp JWT, không truy vấn notification.
        if (!cancelled) {
          refreshTimer = setTimeout(() => void refreshAccessToken(), 30_000);
        }
      } finally {
        refreshInFlight = false;
      }
    };

    // Check điều kiện tiên quyết để subscribe channel
    if (
      !realtimeAccessToken ||
      !realtimeAccessTokenExpiresAt ||
      !channelToken
    ) {
      console.error(
        '[Realtime] Thiếu JWT/channel token. Kiểm tra SUPABASE_JWT_SECRET và đăng nhập lại.'
      );
      return;
    }

    const initialCredentials: RealtimeTokenResponse = {
      accessToken: realtimeAccessToken,
      accessTokenExpiresAt: realtimeAccessTokenExpiresAt,
      channelToken,
      globalChannelToken,
    };

    //subscribe channel
    void subscribePrivateChannels(initialCredentials)
      .then(() => {
        if (!cancelled) {
          scheduleTokenRefresh(initialCredentials.accessTokenExpiresAt);
        }
      })
      .catch(error => {
        console.error('[Realtime] Không thể subscribe private channels:', error);
        if (!cancelled) {
          refreshTimer = setTimeout(() => void refreshAccessToken(), 30_000);
        }
      });

    // =========================================================================
    // 3. CLEANUP — đóng toàn bộ khi unmount hoặc dependency thay đổi
    // =========================================================================
    return () => {
      cancelled = true;
      if (refreshTimer) clearTimeout(refreshTimer);
      void removeActiveChannels();
    };
  }, [channelToken, globalChannelToken, realtimeAccessToken, realtimeAccessTokenExpiresAt]);

  return <>{children}</>;
}
