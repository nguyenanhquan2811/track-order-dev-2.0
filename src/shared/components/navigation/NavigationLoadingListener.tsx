"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useLoading } from "@/shared/context/LoadingContext";

/**
 * Starts the layout-level Loading overlay on internal link navigations and clears it
 * as soon as the destination route commits (or on bfcache restore).
 *
 * Mount inside <Suspense fallback={null}> in RootLayout (Next.js useSearchParams requirement).
 * Components can opt out on individual links via `data-no-loading`.
 */
export function NavigationLoadingListener() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { startNavigation, clearNavigation } = useLoading();
  const searchString = searchParams.toString();

  // Clear pending navigation overlays whenever the route changes.
  useEffect(() => {
    clearNavigation();
  }, [pathname, searchString, clearNavigation]);

  useEffect(() => {
    const handlePageShow = () => {
      clearNavigation();
    };

    const handleClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.hasAttribute("download") || anchor.hasAttribute("data-no-loading")) return;
      if (anchor.target && anchor.target !== "_self") return;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:") || rawHref.startsWith("javascript:")) {
        return;
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (nextUrl.origin !== window.location.origin) return;

      const isSameLocation =
        nextUrl.pathname === window.location.pathname &&
        nextUrl.search === window.location.search;
      if (isSameLocation) return;

      startNavigation();
    };

    document.addEventListener("click", handleClick);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      document.removeEventListener("click", handleClick);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [startNavigation, clearNavigation]);

  return null;
}
