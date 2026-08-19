"use client";
import { useEffect, useCallback, useRef } from "react";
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
  isDirty = false,
  debounceMs = 800,
}: {
  orderId?: number;
  isDirty?: boolean;
  debounceMs?: number;
}) {
  const router = useRouter();
  const pendingRefreshRef = useRef(false);

  const doRefresh = useCallback(() => {
    router.refresh();
  }, [router]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ orderId?: number }>).detail;

      // If scoped to an orderId, only refresh when event matches
      if (orderId !== undefined && detail?.orderId !== undefined) {
        if (detail.orderId !== orderId) return;
      }

      if (isDirty) {
        pendingRefreshRef.current = true;
        return;
      }

      // Debounce to prevent rapid successive refreshes
      clearTimeout(timer);
      timer = setTimeout(doRefresh, debounceMs);
    };

    window.addEventListener(REALTIME_BROWSER_EVENTS.ORDER_REFRESH, handler);
    return () => {
      window.removeEventListener(REALTIME_BROWSER_EVENTS.ORDER_REFRESH, handler);
      clearTimeout(timer);
    };
  }, [orderId, isDirty, debounceMs, doRefresh]);

  useEffect(() => {
    if (!isDirty && pendingRefreshRef.current) {
      pendingRefreshRef.current = false;
      doRefresh();
    }
  }, [doRefresh, isDirty]);
}
