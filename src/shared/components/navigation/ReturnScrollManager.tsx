"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  clearPendingRestore,
  consumePendingRestore,
  hasActiveTaskReturnFocus,
  markPendingRestore,
  normalizeScrollKey,
  notifyScrollRestored,
  saveRouteScroll,
} from "./scrollMemory";

const RESTORE_TIMEOUT_MS = 1_200;
const SCROLL_SAVE_DEBOUNCE_MS = 150;

function isPrimaryClick(event: MouseEvent): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

export function ReturnScrollManager() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const currentKey = `${pathname}${search ? `?${search}` : ""}`;

  // Global listeners: save scroll position on link click, debounced scroll, pagehide,
  // and mark pending restore on browser Back/Forward (popstate).
  useEffect(() => {
    let scrollTimer: number | null = null;

    const saveCurrentScroll = () => {
      const key = normalizeScrollKey(window.location.href);
      if (key) saveRouteScroll(key, window.scrollY);
    };

    const cancelPendingScrollSave = () => {
      if (scrollTimer !== null) {
        window.clearTimeout(scrollTimer);
        scrollTimer = null;
      }
    };

    const onScroll = () => {
      const activeKey = normalizeScrollKey(window.location.href);
      if (!activeKey) return;
      cancelPendingScrollSave();
      scrollTimer = window.setTimeout(() => {
        scrollTimer = null;
        if (normalizeScrollKey(window.location.href) === activeKey) {
          saveRouteScroll(activeKey, window.scrollY);
        }
      }, SCROLL_SAVE_DEBOUNCE_MS);
    };

    const onClickCapture = (event: MouseEvent) => {
      if (!isPrimaryClick(event)) return;
      const anchor =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>("a[href]")
          : null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const targetKey = normalizeScrollKey(anchor.href);
      if (!targetKey) return;

      cancelPendingScrollSave();
      const fromKey = normalizeScrollKey(window.location.href);
      if (fromKey && targetKey !== fromKey) {
        saveRouteScroll(fromKey, window.scrollY);
      }

      if (anchor.dataset.restoreScroll === "true") {
        markPendingRestore(anchor.href);
      } else {
        // Normal forward / sidebar / filter navigation should not restore stale scroll.
        clearPendingRestore();
      }
    };

    const onPopState = () => {
      cancelPendingScrollSave();
      markPendingRestore(window.location.href, { fromPopState: true });
    };

    const onPageHide = () => {
      cancelPendingScrollSave();
      saveCurrentScroll();
    };

    document.addEventListener("click", onClickCapture, true);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("popstate", onPopState);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      if (scrollTimer !== null) window.clearTimeout(scrollTimer);
      document.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, []);

  // Restore scroll when arriving at a route with a pending restore intent.
  useEffect(() => {
    const pending = consumePendingRestore(currentKey);
    if (!pending || pending.y === null) return;

    // TaskReturnFocus already manages focus & exact scroll restoration on /?work=1#order-*
    if (pathname === "/" && hasActiveTaskReturnFocus()) return;

    const targetY = pending.y;
    const deadline = performance.now() + RESTORE_TIMEOUT_MS;
    let rafId = 0;
    let cancelled = false;

    const stop = () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("keydown", stop);
    };

    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("keydown", stop, { passive: true });

    const attempt = () => {
      if (cancelled) return;
      window.scrollTo({ top: targetY, behavior: "instant" });
      const reached = Math.abs(window.scrollY - targetY) <= 2;
      const canReach =
        document.documentElement.scrollHeight - window.innerHeight >= targetY - 2;
      if ((reached && canReach) || performance.now() >= deadline) {
        notifyScrollRestored();
        stop();
        return;
      }
      rafId = window.requestAnimationFrame(attempt);
    };

    rafId = window.requestAnimationFrame(attempt);
    return stop;
  }, [currentKey, pathname]);

  return null;
}
