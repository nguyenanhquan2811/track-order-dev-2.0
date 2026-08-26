'use client'
import { useEffect } from 'react';
import { getSupabaseBrowser } from '@/lib/supabaseBrowserClient';
import type { NotificationItem } from '@/modules/orders/types';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getRealtimeTokenRetryDelay } from './retryPolicy';
import { REALTIME_BROWSER_EVENTS } from '@/modules/realtime/browserEvents';
import { REALTIME_TOKEN_REFRESH_MARGIN_MS } from '@/lib/realtimeTokenPolicy';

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
  notificationSnapshot?: {
    data: NotificationItem[];
    totalUnread: number;
    nextCursor: number | null;
  };
}

class RealtimeTokenRequestError extends Error {
  constructor(public readonly status: number) {
    super(`Realtime token request failed with status ${status}`);
  }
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
    let refreshPending = false;
    let retryAttempt = 0;
    let retryBlocked = false;
    let currentAccessTokenExpiresAt = realtimeAccessTokenExpiresAt ?? 0;
    let globalChannelEverSubscribed = false;
    let personalChannelEverSubscribed = false;
    let notificationSnapshotAppliedForNextSubscription = false;
    let requestTokenRetry = () => {
      refreshPending = true;
    };

    const dispatchNotification = (item: NotificationItem) => {
      window.dispatchEvent(
        new CustomEvent(REALTIME_BROWSER_EVENTS.NOTIFICATION, { detail: item })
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
              new CustomEvent(REALTIME_BROWSER_EVENTS.ORDER_REFRESH, { detail: payload })
            );
          })
          .subscribe((status) => {
            console.log(`📡 Realtime [Refresh Global]:`, status);
            if (status === 'SUBSCRIBED') {
              if (globalChannelEverSubscribed) {
                // Sau reconnect/token rotation, refresh một lần để bù event có thể đã mất.
                window.dispatchEvent(new CustomEvent(REALTIME_BROWSER_EVENTS.ORDER_REFRESH));
              }
              globalChannelEverSubscribed = true;
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              requestTokenRetry();
            }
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
          if (status === 'SUBSCRIBED') {
            if (personalChannelEverSubscribed) {
              // Inbox trong DB là nguồn bền vững; reconcile sau reconnect để bù broadcast bị lỡ.
              if (!notificationSnapshotAppliedForNextSubscription) {
                window.dispatchEvent(new CustomEvent(REALTIME_BROWSER_EVENTS.NOTIFICATION_RECONCILE));
              }
            }
            notificationSnapshotAppliedForNextSubscription = false;
            personalChannelEverSubscribed = true;

            // Supabase tự reconnect thành công trước khi timer retry chạy: hủy request token dư.
            if (refreshPending && currentAccessTokenExpiresAt > Date.now() + REALTIME_TOKEN_REFRESH_MARGIN_MS) {
              if (refreshTimer) clearTimeout(refreshTimer);
              refreshTimer = undefined;
              refreshPending = false;
              retryAttempt = 0;
              scheduleTokenRefresh(currentAccessTokenExpiresAt);
            }
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            requestTokenRetry();
          }
        });

      activeChannels.push(notiChannel);
    };

    // Lên lịch làm mới token
    const scheduleTokenRefresh = (expiresAt: number) => {
      if (refreshTimer) clearTimeout(refreshTimer);

      // Xin token mới trước khi hết hạn theo margin dùng chung. Tối thiểu chờ 1 giây để
      // tránh vòng lặp nếu clock client bị lệch.
      const delay = Math.max(1_000, expiresAt - Date.now() - REALTIME_TOKEN_REFRESH_MARGIN_MS);
      refreshTimer = setTimeout(() => void refreshAccessToken(), delay);
    };

    const scheduleTokenRetry = () => {
      if (cancelled || retryBlocked) return;

      // Hai channel dùng chung socket thường báo lỗi cùng lúc; chỉ cần một retry.
      if (refreshPending && refreshTimer) return;
      refreshPending = true;

      // Tab nền và thiết bị offline chỉ retry khi hoạt động trở lại.
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;

      if (refreshTimer) clearTimeout(refreshTimer);
      const delay = getRealtimeTokenRetryDelay(retryAttempt);
      retryAttempt += 1;
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        refreshPending = false;
        void refreshAccessToken();
      }, delay);
    };
    requestTokenRetry = scheduleTokenRetry;

    const refreshAccessToken = async () => {
      if (cancelled || refreshInFlight || retryBlocked) return;
      if (document.visibilityState !== 'visible' || !navigator.onLine) {
        refreshPending = true;
        return;
      }

      refreshPending = false;
      refreshInFlight = true;

      try {
        const response = await fetch('/api/realtime/token', {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (!response.ok) {
          throw new RealtimeTokenRequestError(response.status);
        }

        const credentials = await response.json() as RealtimeTokenResponse;
        if (cancelled) return;

        if (credentials.notificationSnapshot) {
          notificationSnapshotAppliedForNextSubscription = true;
          window.dispatchEvent(new CustomEvent(
            REALTIME_BROWSER_EVENTS.NOTIFICATION_RECONCILE,
            { detail: credentials.notificationSnapshot },
          ));
        }

        // Rejoin để Supabase chạy lại RLS với claims/permissions mới.
        await subscribePrivateChannels(credentials);
        currentAccessTokenExpiresAt = credentials.accessTokenExpiresAt;
        retryAttempt = 0;
        scheduleTokenRefresh(credentials.accessTokenExpiresAt);
      } catch (error) {
        console.error('[Realtime] Không thể gia hạn access token:', error);
        if (error instanceof RealtimeTokenRequestError && (error.status === 401 || error.status === 403)) {
          // Session không còn hợp lệ: không tạo vòng lặp request vô hạn.
          retryBlocked = true;
        } else {
          scheduleTokenRetry();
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
        scheduleTokenRetry();
      });

    const resumePendingRefresh = () => {
      if (
        (refreshPending || currentAccessTokenExpiresAt <= Date.now() + REALTIME_TOKEN_REFRESH_MARGIN_MS)
        && !retryBlocked
        && document.visibilityState === 'visible'
        && navigator.onLine
      ) {
        if (refreshTimer) clearTimeout(refreshTimer);
        refreshTimer = undefined;
        void refreshAccessToken();
      }
    };

    window.addEventListener('online', resumePendingRefresh);
    document.addEventListener('visibilitychange', resumePendingRefresh);

    // =========================================================================
    // 3. CLEANUP — đóng toàn bộ khi unmount hoặc dependency thay đổi
    // =========================================================================
    return () => {
      cancelled = true;
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener('online', resumePendingRefresh);
      document.removeEventListener('visibilitychange', resumePendingRefresh);
      void removeActiveChannels();
    };
  }, [channelToken, globalChannelToken, realtimeAccessToken, realtimeAccessTokenExpiresAt]);

  return <>{children}</>;
}
