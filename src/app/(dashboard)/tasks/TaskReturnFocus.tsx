"use client";

import { useEffect } from "react";

export function taskFocusTarget(page: Document, hash: string, hasRows: boolean) {
  if (!hash || hash === "#") return null;
  let row: HTMLElement | null = null;
  try {
    const candidate = page.getElementById(decodeURIComponent(hash.slice(1)));
    if (candidate?.hasAttribute("data-task-row")) row = candidate;
  } catch {
    // A malformed fragment should still allow focus to land on the page.
  }
  return row ?? (hasRows ? page.getElementById("tasks-search") : null) ?? page.getElementById("tasks-title");
}

export function TaskReturnFocus({ workHref, hasRows = false }: { workHref: string; hasRows?: boolean }) {
  useEffect(() => {
    let frame = 0;
    const restore = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (window.location.pathname !== "/tasks") return;
        taskFocusTarget(document, window.location.hash, hasRows)?.focus();
      });
    };
    restore();
    window.addEventListener("hashchange", restore);
    return () => {
      window.removeEventListener("hashchange", restore);
      window.cancelAnimationFrame(frame);
    };
  }, [workHref, hasRows]);
  return null;
}
