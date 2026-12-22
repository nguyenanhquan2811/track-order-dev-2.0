"use client";

import type { RefObject } from "react";
import Loading from "@/shared/components/Loading";
import styles from "./InfiniteScrollFooter.module.css";

interface InfiniteScrollFooterProps {
  sentinelRef: RefObject<HTMLDivElement | null>;
  isLoading: boolean;
  hasMore: boolean;
  hasError: boolean;
  loadedCount: number;
  loadingText: string;
  errorText: string;
  endText?: string;
  onRetry: () => void;
  /** Optional manual fallback button rendered when more items exist and not loading/erroring. */
  showManualButton?: boolean;
  manualButtonText?: string;
  onManualLoadMore?: () => void;
}

/**
 * Shared layout-shift-free footer for infinite scrolling lists and tables.
 * Reserves a fixed height for the loading indicator so rows never jump.
 */
export function InfiniteScrollFooter({
  sentinelRef,
  isLoading,
  hasMore,
  hasError,
  loadedCount,
  loadingText,
  errorText,
  endText,
  onRetry,
  showManualButton = false,
  manualButtonText = "Tải thêm",
  onManualLoadMore,
}: InfiniteScrollFooterProps) {
  return (
    <>
      <div ref={sentinelRef} className={styles.sentinel} aria-hidden="true" />

      {hasError ? (
        <div role="alert" className={styles.errorRow}>
          <p>{errorText}</p>
          <button type="button" className={styles.retryBtn} onClick={onRetry}>
            Thử lại
          </button>
        </div>
      ) : hasMore ? (
        <div
          className={`${styles.statusRow} ${isLoading ? styles.statusVisible : ""}`}
          aria-live="polite"
        >
          {isLoading ? (
            <Loading variant="inline" size="sm" label={loadingText} />
          ) : showManualButton && onManualLoadMore ? (
            <button
              type="button"
              className={styles.retryBtn}
              style={{ pointerEvents: "auto" }}
              onClick={onManualLoadMore}
            >
              {manualButtonText}
            </button>
          ) : (
            <span>{loadingText}</span>
          )}
        </div>
      ) : loadedCount > 0 && endText ? (
        <div className={styles.endRow}>{endText}</div>
      ) : null}
    </>
  );
}
