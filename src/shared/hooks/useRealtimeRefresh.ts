"use client";
import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { REALTIME_BROWSER_EVENTS } from "@/modules/realtime/browserEvents";

/** null means reconnect/overflow: reconcile a complete snapshot. */
export type RealtimeRefresh = (orderIds: number[] | null) => Promise<void>;

export function useRealtimeRefresh({
  orderId, currentVersion, isDirty = false, debounceMs = 800, minIntervalMs = 5_000, onRefresh,
}: {
  orderId?: number;
  currentVersion?: number;
  isDirty?: boolean;
  debounceMs?: number;
  minIntervalMs?: number;
  onRefresh?: RealtimeRefresh;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const config = useRef({ currentVersion, isDirty, onRefresh });
  useEffect(() => { config.current = { currentVersion, isDirty, onRefresh }; }, [currentVersion, isDirty, onRefresh]);
  const resume = useRef<(() => void) | null>(null);
  useEffect(() => { if (!isDirty) resume.current?.(); }, [isDirty]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastRefreshAt = 0;
    let inFlight = false;
    let disposed = false;
    let pending = false;
    let fullSnapshot = false;
    const ids = new Set<number>();
    const available = () => !config.current.isDirty && document.visibilityState === "visible" && navigator.onLine;

    const schedule = () => {
      if (disposed || !pending || timer || inFlight || !available()) return;
      timer = setTimeout(run, Math.max(debounceMs, minIntervalMs - (Date.now() - lastRefreshAt), 0));
    };
    const run = () => {
      timer = undefined;
      if (!available() || disposed) return;
      const changedIds = fullSnapshot ? null : [...ids];
      ids.clear();
      fullSnapshot = false;
      pending = false;
      inFlight = true;
      lastRefreshAt = Date.now();
      startTransition(async () => {
        try {
          if (config.current.onRefresh) await config.current.onRefresh(changedIds);
          else router.refresh();
        } catch {
          // One full reconciliation on failure; no background polling loop.
          if (!disposed) router.refresh();
        } finally {
          inFlight = false;
          schedule();
        }
      });
    };
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ orderId?: number; version?: number; typeNotification?: string }>).detail;
      if (orderId !== undefined && detail?.orderId !== undefined && detail.orderId !== orderId) return;
      const version = config.current.currentVersion;
      if (
        detail?.typeNotification !== "COMPLAINT_ACTIVITY" &&
        detail?.version !== undefined &&
        version !== undefined &&
        detail.version <= version
      ) return;
      const changedId = detail?.orderId;
      if (typeof changedId === "number" && Number.isInteger(changedId) && changedId > 0) ids.add(changedId);
      else fullSnapshot = true;
      if (ids.size > 100) { fullSnapshot = true; ids.clear(); }
      pending = true;
      schedule();
    };
    const reconcileAfterGap = () => {
      fullSnapshot = true;
      pending = true;
      schedule();
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      // A page restored from the back/forward cache can have missed all events.
      if (event.persisted) reconcileAfterGap();
    };
    resume.current = schedule;
    window.addEventListener(REALTIME_BROWSER_EVENTS.ORDER_REFRESH, handler);
    window.addEventListener("online", reconcileAfterGap);
    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      resume.current = null;
      window.removeEventListener(REALTIME_BROWSER_EVENTS.ORDER_REFRESH, handler);
      window.removeEventListener("online", reconcileAfterGap);
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [orderId, debounceMs, minIntervalMs, router]);

  return { isPending };
}
