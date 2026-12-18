"use client";

import { useEffect } from "react";
import { isTaskFocus } from "../taskLocation";
import type { DashboardWorkGroup } from "@/modules/orders/queries";

type SavedFocus = { trigger: "action" | "code"; y: number };
const pendingKey = "dashboard-work:return";

export function taskFocusTarget(page: Document, hash: string, group: DashboardWorkGroup, trigger: SavedFocus["trigger"] = "code") {
  if (!hash || hash === "#") return null;
  const key = hash.slice(1);
  const heading = page.getElementById("tasks-title");
  if (key === "tasks-title") return heading;
  const row = isTaskFocus(key, group) ? page.getElementById(key) : null;
  const allowedRow = row?.hasAttribute("data-task-row") && row.closest("#my-work") ? row : null;
  return allowedRow?.querySelector<HTMLElement>(`[data-task-trigger="${trigger}"]`)
    ?? allowedRow?.querySelector<HTMLElement>('[data-task-trigger="code"]')
    ?? page.getElementById("tasks-search") ?? heading;
}

function readSaved(callback: string): SavedFocus | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(pendingKey) ?? "null");
    if (saved?.callback !== callback || !Number.isFinite(saved.y) || saved.y < 0) return;
    if (saved.trigger !== "action" && saved.trigger !== "code") return;
    sessionStorage.removeItem(pendingKey);
    return { trigger: saved.trigger, y: saved.y };
  } catch {
    // Storage may be blocked. The callback can still restore the code link.
  }
}

export function TaskReturnFocus({ workHref, group }: { workHref: string; group: DashboardWorkGroup }) {
  useEffect(() => {
    let frame = 0;
    const restore = (allowBackMarker = false) => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (window.location.pathname !== "/") return;
        const back = allowBackMarker ? window.history.state?.dashboardWorkReturn : undefined;
        const explicitHash = window.location.hash;
        const hash = typeof back === "string" ? back.slice(back.indexOf("#")) : explicitHash;
        if (!hash) return;
        if (typeof back === "string") {
          window.history.replaceState({ ...window.history.state, dashboardWorkReturn: undefined }, "");
        }
        const saved = readSaved(typeof back === "string" ? back : `${workHref}${hash}`);
        const target = taskFocusTarget(document, hash, group, saved?.trigger);
        if (!target || target.closest("[hidden]")) return;
        target.focus({ preventScroll: true });
        if (saved && target.hasAttribute("data-task-trigger")) {
          window.scrollTo({ top: saved.y, behavior: "instant" });
        }
        const rect = target.getBoundingClientRect();
        if (!saved || rect.top < 72 || rect.bottom > window.innerHeight) {
          target.scrollIntoView({ block: "nearest", behavior: "instant" });
        }
      });
    };
    const remember = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-task-trigger]") : null;
      if (!link?.closest("#my-work")) return;
      const callback = new URL(link.href).searchParams.get("returnTo");
      if (!callback?.startsWith("/?work=1") || !callback.includes("#")) return;
      window.history.replaceState({ ...window.history.state, dashboardWorkReturn: callback }, "");
      try {
        sessionStorage.setItem(pendingKey, JSON.stringify({ callback, y: window.scrollY, trigger: link.dataset.taskTrigger }));
      } catch {
        // Native navigation still works with storage disabled.
      }
    };
    const onHashChange = () => restore();
    const onPageShow = (event: PageTransitionEvent) => {
      // Native detail links let normal Back re-read the page. A BFCache hit is
      // the exception: reload that document before resolving the stored target.
      if (event.persisted) window.location.reload();
    };
    restore(true);
    document.addEventListener("click", remember);
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("click", remember);
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener("pageshow", onPageShow);
      window.cancelAnimationFrame(frame);
    };
  }, [workHref, group]);
  return null;
}
