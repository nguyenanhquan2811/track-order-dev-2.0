"use client";

import { useEffect } from "react";

/** An action may move the order out of this group before the user returns. */
export function DashboardReturnFocus() {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!/^order-[1-9]\d{0,9}$/.test(id)) return;
    const frame = window.requestAnimationFrame(() => {
      (document.getElementById(id) ?? document.getElementById("monitor-queue-title"))?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return null;
}
