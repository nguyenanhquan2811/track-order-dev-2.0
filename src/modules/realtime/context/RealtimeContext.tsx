'use client'
import { useEffect, useRef } from 'react';
import { getSupabaseBrowser } from '@/lib/supabaseBrowserClient';
import type { NotificationItem } from '@/modules/orders/types';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getRealtimeTokenRetryDelay } from './retryPolicy';
import { REALTIME_BROWSER_EVENTS } from '@/modules/realtime/browserEvents';
import {
  getRealtimeTokenRefreshDelay,
  REALTIME_TOKEN_REFRESH_MARGIN_MS,
} from '@/lib/realtimeTokenPolicy';
import { getRealtimeChannelSyncPlan } from './channelPolicy';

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
  const credentialsUpdateRef = useRef<((credentials: RealtimeTokenResponse) => void) | null>(null);

  useEffect(() => {
    const supabase = getSupabaseBrowser();
    let refreshChannel: RealtimeChannel | null = null;
    let notificationChannel: RealtimeChannel | null = null;
    let currentChannelToken: string | undefined;
    let currentGlobalChannelToken: string | undefined;
    let cancelled = false;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let refreshInFlight = false;
    let refreshPending = false;
    let retryAttempt = 0;
    let retryBlocked = false;
    let currentAccessTokenExpiresAt = 0;
    let globalChannelEverSubscribed = false;
    let isGlobalChannelSubscribed = false;
    let personalChannelEverSubscribed = false;
    let notificationSnapshotAppliedForNextSubscription = false;
    let credentialsUpdateQueue: Promise<void> = Promise.resolve();
    let requestTokenRetry = () => {
      refreshPending = true;
    };

    const dispatchNotification = (item: NotificationItem) => {
      window.dispatchEvent(
        new CustomEvent(REALTIME_BROWSER_EVENTS.NOTIFICATION, { detail: item })
      );
      if (!isGlobalChannelSubscribed) {
        window.dispatchEvent(
          new CustomEvent(REALTIME_BROWSER_EVENTS.ORDER_REFRESH, {
            detail:
              typeof item.orderId === 'number' && item.orderId > 0
                ? { orderId: item.orderId, typeNotification: item.typeNotification }
                : undefined,
          })
        );
      }
    };

    const removeActiveChannels = async () => {
      isGlobalChannelSubscribed = false;
      const channels = [refreshChannel, notificationChannel].filter(
        (channel): channel is RealtimeChannel => channel !== null,
      );
      refreshChannel = null;
      notificationChannel = null;
      await Promise.allSettled(
        channels.map(channel => supabase.removeChannel(channel))
      );
    };

    const createRefreshChannel = (globalToken: string) => {
      const channel = supabase
        .channel(`order_refresh_${globalToken}`, {
          config: { private: true },
        })
        .on('broadcast', { event: 'order_update' }, ({ payload }) => {
          window.dispatchEvent(
            new CustomEvent(REALTIME_BROWSER_EVENTS.ORDER_REFRESH, { detail: payload })
          );
        })
        .subscribe((status, error) => {
          console.log(`📡 Realtime [Refresh Global]:`, status);
          if (status === 'SUBSCRIBED') {
            isGlobalChannelSubscribed = true;
            if (globalChannelEverSubscribed) {
              // Sau reconnect thật, refresh một lần để bù event có thể đã mất.
              window.dispatchEvent(new CustomEvent(REALTIME_BROWSER_EVENTS.ORDER_REFRESH));
            }
            globalChannelEverSubscribed = true;
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            isGlobalChannelSubscribed = false;
            console.warn('[Realtime] Kênh refresh gặp lỗi:', status, error);
            requestTokenRetry();
          } else if (status === 'CLOSED' && refreshChannel === channel && !cancelled) {
            isGlobalChannelSubscribed = false;
            refreshChannel = null;
            requestTokenRetry();
          }
        });
      refreshChannel = channel;
    };

    const createNotificationChannel = (personalToken: string) => {
      const channel = supabase
        .channel(`user_notif_${personalToken}`, {
          config: { private: true },
        })
        .on('broadcast', { event: 'order_update' }, ({ payload }) => {
          dispatchNotification(payload as NotificationItem);
        })
        .subscribe((status, error) => {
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

            // Supabase tự reconnect thành công trước khi timer retry chạy: hủy retry dư.
            if (refreshPending) {
              if (refreshTimer) clearTimeout(refreshTimer);
              refreshTimer = undefined;
              refreshPending = false;
              retryAttempt = 0;
              scheduleTokenRefresh(currentAccessTokenExpiresAt);
            }
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            console.warn('[Realtime] Kênh notification gặp lỗi:', status, error);
            requestTokenRetry();
          } else if (status === 'CLOSED' && notificationChannel === channel && !cancelled) {
            notificationChannel = null;
            requestTokenRetry();
          }
        });
      notificationChannel = channel;
    };

    const applyRealtimeCredentials = async (credentials: RealtimeTokenResponse) => {
      const plan = getRealtimeChannelSyncPlan({
        personalToken: currentChannelToken,
        globalToken: currentGlobalChannelToken,
        hasPersonalChannel: notificationChannel !== null,
        hasGlobalChannel: refreshChannel !== null,
      }, {
        personalToken: credentials.channelToken,
        globalToken: credentials.globalChannelToken,
      });
      const channelsToRemove: RealtimeChannel[] = [];

      if (plan.removePersonalChannel && notificationChannel) {
        channelsToRemove.push(notificationChannel);
        notificationChannel = null;
      }
      if (plan.removeGlobalChannel && refreshChannel) {
        isGlobalChannelSubscribed = false;
        channelsToRemove.push(refreshChannel);
        refreshChannel = null;
      }

      if (channelsToRemove.length > 0) {
        await Promise.allSettled(
          channelsToRemove.map(channel => supabase.removeChannel(channel)),
        );
      }
      if (cancelled) return;

      // setAuth gửi access_token mới tới các channel đang mở và cập nhật lại RLS;
      // không cần leave/join nếu topic không đổi.
      await supabase.realtime.setAuth(credentials.accessToken);
      if (cancelled) return;

      if (credentials.notificationSnapshot) {
        notificationSnapshotAppliedForNextSubscription = plan.createPersonalChannel;
        window.dispatchEvent(new CustomEvent(
          REALTIME_BROWSER_EVENTS.NOTIFICATION_RECONCILE,
          { detail: credentials.notificationSnapshot },
        ));
      } else if (!plan.createPersonalChannel) {
        notificationSnapshotAppliedForNextSubscription = false;
      }

      if (plan.createGlobalChannel && credentials.globalChannelToken) {
        createRefreshChannel(credentials.globalChannelToken);
      }
      if (plan.createPersonalChannel) {
        createNotificationChannel(credentials.channelToken);
      }

      currentChannelToken = credentials.channelToken;
      currentGlobalChannelToken = credentials.globalChannelToken;
    };

    // Lên lịch làm mới token
    const scheduleTokenRefresh = (expiresAt: number) => {
      if (refreshTimer) clearTimeout(refreshTimer);

      const delay = getRealtimeTokenRefreshDelay(expiresAt);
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

        await enqueueCredentialsUpdate(credentials);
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

    const enqueueCredentialsUpdate = (credentials: RealtimeTokenResponse) => {
      const update = credentialsUpdateQueue.then(() => applyRealtimeCredentials(credentials));
      credentialsUpdateQueue = update.catch(() => undefined);
      return update;
    };

    const handleCredentialsUpdate = (credentials: RealtimeTokenResponse) => {
      void enqueueCredentialsUpdate(credentials).then(() => {
        if (cancelled) return;
        currentAccessTokenExpiresAt = credentials.accessTokenExpiresAt;
        retryAttempt = 0;
        retryBlocked = false;
        scheduleTokenRefresh(credentials.accessTokenExpiresAt);
      }).catch(error => {
        console.error('[Realtime] Không thể subscribe private channels:', error);
        scheduleTokenRetry();
      });
    };
    credentialsUpdateRef.current = handleCredentialsUpdate;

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
    window.addEventListener('pageshow', resumePendingRefresh);
    document.addEventListener('visibilitychange', resumePendingRefresh);

    // =========================================================================
    // 3. CLEANUP — đóng toàn bộ khi provider unmount
    // =========================================================================
    return () => {
      cancelled = true;
      if (credentialsUpdateRef.current === handleCredentialsUpdate) {
        credentialsUpdateRef.current = null;
      }
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener('online', resumePendingRefresh);
      window.removeEventListener('pageshow', resumePendingRefresh);
      document.removeEventListener('visibilitychange', resumePendingRefresh);
      void removeActiveChannels();
    };
  }, []);

  useEffect(() => {
    if (!realtimeAccessToken || !realtimeAccessTokenExpiresAt || !channelToken) {
      console.error(
        '[Realtime] Thiếu JWT/channel token. Kiểm tra SUPABASE_JWT_SECRET và đăng nhập lại.'
      );
      return;
    }

    credentialsUpdateRef.current?.({
      accessToken: realtimeAccessToken,
      accessTokenExpiresAt: realtimeAccessTokenExpiresAt,
      channelToken,
      globalChannelToken,
    });
  }, [channelToken, globalChannelToken, realtimeAccessToken, realtimeAccessTokenExpiresAt]);

  return <>{children}</>;
}
