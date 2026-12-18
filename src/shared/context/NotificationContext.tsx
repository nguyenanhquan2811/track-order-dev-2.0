"use client";

import { createContext, useCallback, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import type { NotificationItem } from "@/modules/orders/types";
import { REALTIME_BROWSER_EVENTS } from "@/modules/realtime/browserEvents";

export interface NotificationState {
  items: NotificationItem[];
  unreadCount: number;
  nextCursor: number | null;
}

type Action =
  | { type: "ADD"; item: NotificationItem }
  | { type: "SYNC"; items: NotificationItem[]; unreadCount: number; nextCursor: number | null }
  | { type: "APPEND"; items: NotificationItem[]; nextCursor: number | null }
  | { type: "MARK_READ"; id: number }
  | { type: "MARK_ALL_READ" };

export function reconcileNotificationState(
  state: NotificationState,
  action: Extract<Action, { type: "SYNC" }>,
): NotificationState {
  const syncedIds = new Set(action.items.map((item) => item.notificationId));
  const newestSyncedId = action.items[0]?.notificationId ?? 0;
  const currentOnlyItems = state.items.filter((item) => !syncedIds.has(item.notificationId));
  const liveItemsMissingFromSnapshot = currentOnlyItems.filter(
    (item) => item.notificationId > newestSyncedId,
  );
  const items = [...action.items, ...currentOnlyItems]
    .sort((a, b) => b.notificationId - a.notificationId);
  return {
    items,
    unreadCount: action.unreadCount + liveItemsMissingFromSnapshot.filter((item) => !item.isRead).length,
    nextCursor: action.nextCursor,
  };
}

function reducer(state: NotificationState, action: Action): NotificationState {
  if (action.type === "ADD") {
    if (state.items.some((item) => item.notificationId === action.item.notificationId)) return state;
    return {
      ...state,
      items: [action.item, ...state.items],
      unreadCount: state.unreadCount + (action.item.isRead ? 0 : 1),
    };
  }
  if (action.type === "APPEND") {
    const ids = new Set(state.items.map((item) => item.notificationId));
    return {
      ...state,
      items: [...state.items, ...action.items.filter((item) => !ids.has(item.notificationId))],
      nextCursor: action.nextCursor,
    };
  }
  if (action.type === "SYNC") {
    return reconcileNotificationState(state, action);
  }
  if (action.type === "MARK_READ") {
    const target = state.items.find((item) => item.notificationId === action.id);
    return {
      ...state,
      items: state.items.map((item) => item.notificationId === action.id ? { ...item, isRead: true } : item),
      unreadCount: target && !target.isRead ? Math.max(0, state.unreadCount - 1) : state.unreadCount,
    };
  }
  return {
    ...state,
    items: state.items.map((item) => ({ ...item, isRead: true })),
    unreadCount: 0,
  };
}

interface NotificationContextValue {
  state: NotificationState;
  isLoadingMore: boolean;
  markRead: (id: number) => Promise<ClientNotificationResult>;
  markAllRead: () => Promise<ClientNotificationResult>;
  loadMore: () => Promise<ClientNotificationResult>;
}

type ClientNotificationResult =
  | { success: true; message: string }
  | { success: false; error: string };

const unavailableResult = async (): Promise<ClientNotificationResult> => ({
  success: false,
  error: "Ngữ cảnh thông báo chưa sẵn sàng.",
});

const NotificationContext = createContext<NotificationContextValue>({
  state: { items: [], unreadCount: 0, nextCursor: null },
  isLoadingMore: false,
  markRead: unavailableResult,
  markAllRead: unavailableResult,
  loadMore: unavailableResult,
});

export function NotificationProvider({
  children,
  initialItems = [],
  initialUnreadCount = 0,
  initialNextCursor = null,
}: {
  children: ReactNode;
  initialItems?: NotificationItem[];
  initialUnreadCount?: number;
  initialNextCursor?: number | null;
}) {
  const [state, dispatch] = useReducer(reducer, {
    items: initialItems,
    unreadCount: initialUnreadCount,
    nextCursor: initialNextCursor,
  });
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const reconcileInFlightRef = useRef(false);

  const syncNotifications = useCallback(async () => {
    if (reconcileInFlightRef.current) return;
    reconcileInFlightRef.current = true;
    try {
      const response = await fetch("/api/notifications?limit=30", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!response.ok) return;
      const result = await response.json() as {
        data?: NotificationItem[];
        totalUnread?: number;
        nextCursor?: number | null;
      };
      dispatch({
        type: "SYNC",
        items: result.data ?? [],
        unreadCount: result.totalUnread ?? 0,
        nextCursor: result.nextCursor ?? null,
      });
    } finally {
      reconcileInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    const handler = (event: Event) => {
      const item = (event as CustomEvent<NotificationItem>).detail;
      if (item) dispatch({ type: "ADD", item });
    };
    const reconcile = (event: Event) => {
      const snapshot = (event as CustomEvent<{
        data?: NotificationItem[];
        totalUnread?: number;
        nextCursor?: number | null;
      }>).detail;
      if (snapshot) {
        dispatch({
          type: "SYNC",
          items: snapshot.data ?? [],
          unreadCount: snapshot.totalUnread ?? 0,
          nextCursor: snapshot.nextCursor ?? null,
        });
        return;
      }
      void syncNotifications();
    };
    window.addEventListener(REALTIME_BROWSER_EVENTS.NOTIFICATION, handler);
    window.addEventListener(REALTIME_BROWSER_EVENTS.NOTIFICATION_RECONCILE, reconcile);
    return () => {
      window.removeEventListener(REALTIME_BROWSER_EVENTS.NOTIFICATION, handler);
      window.removeEventListener(REALTIME_BROWSER_EVENTS.NOTIFICATION_RECONCILE, reconcile);
    };
  }, [syncNotifications]);

  // router.refresh()/Server Action có thể gửi snapshot mới qua props mà không remount Provider.
  useEffect(() => {
    dispatch({
      type: "SYNC",
      items: initialItems,
      unreadCount: initialUnreadCount,
      nextCursor: initialNextCursor,
    });
  }, [initialItems, initialNextCursor, initialUnreadCount]);

  const markRead = useCallback(async (id: number) => {
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: id }),
        keepalive: true,
      });
      if (!response.ok) {
        return { success: false as const, error: "Không thể đánh dấu thông báo. Vui lòng thử lại." };
      }
      dispatch({ type: "MARK_READ", id });
      return { success: true as const, message: "Đã đánh dấu thông báo là đã đọc." };
    } catch {
      return { success: false as const, error: "Không thể đánh dấu thông báo. Vui lòng thử lại." };
    }
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
      if (!response.ok) {
        return { success: false as const, error: "Không thể đánh dấu thông báo. Vui lòng thử lại." };
      }
      dispatch({ type: "MARK_ALL_READ" });
      return { success: true as const, message: "Đã đánh dấu tất cả thông báo là đã đọc." };
    } catch {
      return { success: false as const, error: "Không thể đánh dấu thông báo. Vui lòng thử lại." };
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!state.nextCursor || isLoadingMore) {
      return { success: true as const, message: "Không còn thông báo cần tải." };
    }
    setIsLoadingMore(true);
    try {
      const response = await fetch(`/api/notifications?limit=30&cursor=${state.nextCursor}`);
      if (!response.ok) {
        return { success: false as const, error: "Không thể tải thêm thông báo. Vui lòng thử lại." };
      }
      const result = await response.json() as { data?: NotificationItem[]; nextCursor?: number | null };
      dispatch({ type: "APPEND", items: result.data ?? [], nextCursor: result.nextCursor ?? null });
      return { success: true as const, message: "Tải thêm thông báo thành công." };
    } catch {
      return { success: false as const, error: "Không thể tải thêm thông báo. Vui lòng thử lại." };
    } finally {
      setIsLoadingMore(false);
    }
  }, [isLoadingMore, state.nextCursor]);

  return (
    <NotificationContext.Provider value={{ state, isLoadingMore, markRead, markAllRead, loadMore }}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  return useContext(NotificationContext);
}
