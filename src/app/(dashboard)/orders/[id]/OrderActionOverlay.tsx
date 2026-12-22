"use client";

import { useEffect, useRef, type ReactNode, type FormEventHandler, type MouseEventHandler } from "react";
import { X } from "lucide-react";
import { Portal } from "@/shared/components/Portal";
import styles from "./orderDetailUx.module.css";

const focusable = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
let overlayEpoch = 0;
let historyEntry: { url: string; state: unknown; token: number } | null = null;

/** Shared overlay: keep body portals (confirmation/image viewers) interactive above it. */
export function OrderActionOverlay({
  title,
  subtitle,
  wide = false,
  onRequestClose,
  children,
  onSubmitCapture,
  onClickCapture,
  closeHref,
}: {
  title: string;
  subtitle?: string;
  wide?: boolean;
  onRequestClose: () => void;
  children: ReactNode;
  onSubmitCapture?: FormEventHandler<HTMLDivElement>;
  onClickCapture?: MouseEventHandler<HTMLDivElement>;
  closeHref?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onRequestClose);
  const destination = useRef(closeHref);
  useEffect(() => { close.current = onRequestClose; }, [onRequestClose]);
  useEffect(() => { destination.current = closeHref; }, [closeHref]);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    const background = Array.from(document.body.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement &&
        child !== element &&
        !child.hasAttribute("data-floating-action-group") &&
        !child.hasAttribute("data-loading-overlay"),
    );
    const inertStates = background.map((child) => child.inert);
    background.forEach((child) => { child.inert = true; });
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    const url = window.location.href;
    const epoch = ++overlayEpoch;
    let entry = historyEntry;
    if (!entry || entry.url !== url || window.history.state?.__orderActionOverlay !== entry.token) {
      entry = { url, state: window.history.state, token: epoch };
      historyEntry = entry;
      window.history.pushState({ ...window.history.state, __orderActionOverlay: entry.token }, "", url);
    }
    const ownedEntry = entry;
    const signatureDialog = () => element.querySelector<HTMLDialogElement>("dialog[data-epod][open]");
    const hasNestedDialog = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]'))
      .some((dialog) => dialog !== panel.current && !dialog.closest("[inert]") && dialog.getClientRects().length > 0);
    const onPop = (event: PopStateEvent) => {
      event.stopImmediatePropagation();
      window.history.pushState({ ...(ownedEntry.state as object), __orderActionOverlay: ownedEntry.token }, "", url);
      if (hasNestedDialog()) {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        return;
      }
      const epod = signatureDialog();
      if (epod) {
        epod.dispatchEvent(new Event("cancel", { cancelable: true }));
        return;
      }
      close.current();
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as Node | null;
      // Other Portal instances are added after the overlay and must handle their own keys.
      if (target && !element.contains(target) && target !== document.body) return;
      if (hasNestedDialog() || signatureDialog()) return;
      if (event.key === "Escape") {
        if (target instanceof HTMLElement && target.closest('[role="combobox"][aria-expanded="true"]')) return;
        event.preventDefault(); close.current(); return;
      }
      if (event.key !== "Tab" || !panel.current) return;
      const items = Array.from(panel.current.querySelectorAll<HTMLElement>(focusable)).filter((item) => item.getClientRects().length > 0);
      if (!items.length) { event.preventDefault(); panel.current.focus(); return; }
      const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("popstate", onPop, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("popstate", onPop, true);
      document.removeEventListener("keydown", onKey, true);
      background.forEach((child, index) => { child.inert = inertStates[index]; });
      document.body.style.overflow = overflow;
      previousFocus?.focus();
      // Defer so React StrictMode's setup/cleanup/setup can reuse the same entry.
      window.setTimeout(() => {
        if (epoch !== overlayEpoch) return;
        if (window.location.href === url && window.history.state?.__orderActionOverlay === ownedEntry.token) {
          // Back retains the current entry in Forward history. Remove the task URL
          // and our marker there too, not just on the detail entry we return to.
          const detailUrl = destination.current ?? url;
          window.history.replaceState(ownedEntry.state, "", detailUrl);
          const suppressSyntheticBack = (event: PopStateEvent) => {
            event.stopImmediatePropagation();
            if (destination.current) window.history.replaceState(window.history.state, "", detailUrl);
          };
          window.addEventListener("popstate", suppressSyntheticBack, { capture: true, once: true });
          window.history.back();
          window.setTimeout(() => window.removeEventListener("popstate", suppressSyntheticBack, true), 1000);
        }
        if (historyEntry === ownedEntry) historyEntry = null;
      }, 0);
    };
  }, []);
  const handleBackdropClick = () => {
    const element = root.current;
    if (!element) return;
    if (element.querySelector("dialog[data-epod][open]")) return;
    const hasNested = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]'))
      .some((dialog) => dialog !== panel.current && !dialog.closest("[inert]") && dialog.getClientRects().length > 0);
    if (hasNested) return;
    onRequestClose();
  };
  return <Portal><div ref={root} className={styles.v9Overlay}>
    <div className={styles.v9Backdrop} aria-hidden="true" onClick={handleBackdropClick} />
    <div ref={panel} className={`${styles.v9Dialog} ${wide ? styles.v9DialogWide : ""}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      <div className={styles.v9DialogHeader}>
        <div className={styles.v9DialogTitleGroup}>
          <strong>{title}</strong>
          {subtitle && <span className={styles.v9DialogSubtitle}>{subtitle}</span>}
        </div>
        <button type="button" className={styles.iconBtn} onClick={onRequestClose} aria-label="Đóng">
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.v9DialogBody} onSubmitCapture={onSubmitCapture} onClickCapture={onClickCapture}>{children}</div>
    </div>
  </div></Portal>;
}
