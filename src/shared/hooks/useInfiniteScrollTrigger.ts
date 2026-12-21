"use client";

import { useEffect, useRef } from "react";

interface UseInfiniteScrollTriggerOptions {
  /** Whether more items remain on the server. */
  hasMore: boolean;
  /** Whether a load-more request or transition is currently running. */
  isLoading: boolean;
  /** Pause automatic loading after an error until the user retries. */
  hasError: boolean;
  /** Trigger called when the sentinel enters the prefetch margin. */
  onLoadMore: () => void;
  /** Prefetch distance below the viewport for smooth, stall-free scrolling. */
  rootMargin?: string;
}

/**
 * Attaches a single stable IntersectionObserver to a bottom sentinel element.
 * Uses a ref for the latest options/callback so scrolling never tears down and
 * recreates the observer on every render.
 */
export function useInfiniteScrollTrigger({
  hasMore,
  isLoading,
  hasError,
  onLoadMore,
  rootMargin = "0px 0px 800px 0px",
}: UseInfiniteScrollTriggerOptions) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const latestRef = useRef({ hasMore, isLoading, hasError, onLoadMore });

  useEffect(() => {
    latestRef.current = { hasMore, isLoading, hasError, onLoadMore };
  }, [hasMore, isLoading, hasError, onLoadMore]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || hasError) return;
    if (typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        const current = latestRef.current;
        if (current.hasMore && !current.isLoading && !current.hasError) {
          current.onLoadMore();
        }
      },
      {
        rootMargin,
        threshold: 0,
      },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, hasError, rootMargin]);

  return sentinelRef;
}
