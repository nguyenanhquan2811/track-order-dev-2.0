"use client";
import { useEffect, useCallback, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { REALTIME_BROWSER_EVENTS } from "@/modules/realtime/browserEvents";

/**
 * Subscribes to the realtime refresh event with optional orderId filter.
 * When orderId is provided, only refreshes when the event matches that order.
 * Supports dirty form guard to prevent clobbering unsaved data.
 * 
 * Fixes P1.2: Scoped refresh instead of global router.refresh() for all mutations
 * Fixes P1.8: Guard prevents clobbering form state
 */
export function useRealtimeRefresh({
  orderId,
  currentVersion,
  isDirty = false,
  debounceMs = 800,
  minIntervalMs = 5_000,
}: {
  orderId?: number;
  currentVersion?: number;
  isDirty?: boolean;
  debounceMs?: number;
  minIntervalMs?: number;
}) {
  const router = useRouter();
  const pendingRefreshRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastRefreshAtRef = useRef(0);
  const currentVersionRef = useRef(currentVersion);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    currentVersionRef.current = currentVersion;
  }, [currentVersion]);

  const doRefresh = useCallback(() => {
    timerRef.current = undefined;

    if (isDirty || document.visibilityState !== "visible") {
      pendingRefreshRef.current = true;
      return;
    }

    pendingRefreshRef.current = false;
    lastRefreshAtRef.current = Date.now();
    startTransition(() => router.refresh());
  }, [isDirty, router]);

  const scheduleRefresh = useCallback(() => {
    if (isDirty || document.visibilityState !== "visible") {
      pendingRefreshRef.current = true;
      return;
    }

    // Một timer đang chờ đã đủ để lấy trạng thái mới nhất của mọi event trong burst.
    if (timerRef.current) return;

    const elapsed = Date.now() - lastRefreshAtRef.current;
    const delay = Math.max(debounceMs, minIntervalMs - elapsed, 0);
    timerRef.current = setTimeout(doRefresh, delay);
  }, [debounceMs, doRefresh, isDirty, minIntervalMs]);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ orderId?: number; version?: number }>).detail;

      // If scoped to an orderId, only refresh when event matches
      if (orderId !== undefined && detail?.orderId !== undefined) {
        if (detail.orderId !== orderId) return;
      }
      if (
        detail?.version !== undefined &&
        currentVersionRef.current !== undefined &&
        detail.version <= currentVersionRef.current
      ) {
        return;
      }

      scheduleRefresh();
    };

    window.addEventListener(REALTIME_BROWSER_EVENTS.ORDER_REFRESH, handler);
    return () => {
      window.removeEventListener(REALTIME_BROWSER_EVENTS.ORDER_REFRESH, handler);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = undefined;
    };
  }, [orderId, scheduleRefresh]);

  useEffect(() => {
    if (!isDirty && pendingRefreshRef.current) {
      scheduleRefresh();
    }
  }, [isDirty, scheduleRefresh]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && pendingRefreshRef.current) {
        scheduleRefresh();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [scheduleRefresh]);

  return { isPending };
}
