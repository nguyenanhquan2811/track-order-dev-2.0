"use client";

import { createContext, useCallback, useContext, useEffect, useReducer, useState, type ReactNode } from "react";
import type { NotificationItem } from "@/modules/orders/types";

interface State {
  items: NotificationItem[];
  unreadCount: number;
  nextCursor: number | null;
}

type Action =
  | { type: "ADD"; item: NotificationItem }
  | { type: "APPEND"; items: NotificationItem[]; nextCursor: number | null }
  | { type: "MARK_READ"; id: number }
  | { type: "MARK_ALL_READ" };

function reducer(state: State, action: Action): State {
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
  state: State;
  isLoadingMore: boolean;
  markRead: (id: number) => Promise<void>;
  markAllRead: () => Promise<void>;
  loadMore: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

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

  useEffect(() => {
    const handler = (event: Event) => {
      const item = (event as CustomEvent<NotificationItem>).detail;
      if (item) dispatch({ type: "ADD", item });
    };
    window.addEventListener("order_realtime_notification", handler);
    return () => window.removeEventListener("order_realtime_notification", handler);
  }, []);

  const markRead = useCallback(async (id: number) => {
    const response = await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId: id }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    dispatch({ type: "MARK_READ", id });
  }, []);

  const markAllRead = useCallback(async () => {
    const response = await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    dispatch({ type: "MARK_ALL_READ" });
  }, []);

  const loadMore = useCallback(async () => {
    if (!state.nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const response = await fetch(`/api/notifications?limit=30&cursor=${state.nextCursor}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = await response.json() as { data?: NotificationItem[]; nextCursor?: number | null };
      dispatch({ type: "APPEND", items: result.data ?? [], nextCursor: result.nextCursor ?? null });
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
  const context = useContext(NotificationContext);
  if (!context) throw new Error("useNotifications must be used within NotificationProvider");
  return context;
}
