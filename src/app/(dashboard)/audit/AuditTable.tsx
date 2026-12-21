"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { formatDateTime } from "@/shared/utils/dateTime";
import { STATUS_LABELS, STATUS_COLORS, PAYMENT_LABELS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import { AUDIT_LOG_PAGE_SIZE } from "@/modules/audit/constants";
import type { SerializedAuditLog } from "@/modules/audit/queries";
import { useInfiniteScrollTrigger } from "@/shared/hooks/useInfiniteScrollTrigger";
import { InfiniteScrollFooter } from "@/shared/components/InfiniteScrollFooter";
import {
  consumeRouteState,
  normalizeScrollKey,
  peekPendingRestore,
  saveRouteScroll,
  saveRouteState,
} from "@/shared/components/navigation/scrollMemory";
import styles from "./page.module.css";

type AuditSnapshot = {
  logs: SerializedAuditLog[];
  hasMore: boolean;
  nextCursor: number | null;
};

const AUDIT_STATE_NS = "audit-table";
const MAX_CACHED_LOGS = 500;

const AuditRow = React.memo(function AuditRow({
  log,
  returnToUrl,
  onOpenOrder,
}: {
  log: SerializedAuditLog;
  returnToUrl: string;
  onOpenOrder: () => void;
}) {
  const hasShipperChange = log.oldDeliveryPerson?.id !== log.newDeliveryPerson?.id;
  const hasAddressChange = log.oldDeliveryAddress !== log.newDeliveryAddress;
  const hasVehicleChange = log.oldVehicleInfo !== log.newVehicleInfo;
  const hasDispatchChange = log.oldDispatchNote !== log.newDispatchNote;
  const hasPaymentChange = log.fromPayment !== log.toPayment && log.toPayment;
  const hasStatusChange = log.fromStatus !== log.toStatus;

  return (
    <tr>
      <td>
        {log.order ? (
          <>
            <Link
              href={`/orders/${log.order.id}?returnTo=${returnToUrl}`}
              className={styles.orderCodeLink}
              prefetch={false}
              onClick={onOpenOrder}
            >
              {log.order.orderCode}
            </Link>
            <div className={styles.customerName}>{log.order.customerName}</div>
          </>
        ) : (
          <span className={styles.customerName}>Đơn đã xóa</span>
        )}
      </td>

      <td>
        <div className={styles.actorName}>{log.changedBy?.name || "Hệ thống"}</div>
        <div className={styles.actorRole}>{log.changedBy?.role?.name || "Tự động"}</div>
      </td>

      <td>
        <div className={styles.statusTransition}>
          {log.fromStatus ? (
            <>
              {hasStatusChange && (
                <>
                  <span
                    className={styles.statusBadge}
                    style={{
                      background: `${STATUS_COLORS[log.toStatus]}`,
                      color: STATUS_TEXT_COLORS[log.toStatus],
                    }}
                  >
                    {STATUS_LABELS[log.toStatus]}
                  </span>
                  <span className={styles.arrow}> ↑ </span>
                </>
              )}
              <span
                className={styles.statusBadge}
                style={{
                  color: STATUS_TEXT_COLORS[log.fromStatus],
                }}
              >
                {STATUS_LABELS[log.fromStatus]}
              </span>
            </>
          ) : (
            <span
              className={styles.statusBadge}
              style={{
                background: `${STATUS_COLORS[log.toStatus]}`,
                color: STATUS_TEXT_COLORS[log.toStatus],
              }}
            >
              ✦ {STATUS_LABELS[log.toStatus]}
            </span>
          )}
        </div>
      </td>

      <td>
        {hasPaymentChange ? (
          <div className={styles.changesList}>
            <span className={styles.changeItem}>
              {PAYMENT_LABELS[log.fromPayment ?? "NOT_CONFIRMED"]} →{" "}
              <strong>{PAYMENT_LABELS[log.toPayment!]}</strong>
            </span>
          </div>
        ) : (
          <span style={{ color: "var(--color-muted)", fontSize: "0.8rem" }}>—</span>
        )}
      </td>

      <td>
        <div className={styles.changesList}>
          {hasShipperChange && (
            <div className={styles.changeItem}>
              <span className={styles.changeItemLabel}>Shipper: </span>
              {log.oldDeliveryPerson?.name || "—"} →{" "}
              {log.newDeliveryPerson?.name || "Đã hủy gán"}
            </div>
          )}
          {hasAddressChange && (
            <div className={styles.changeItem}>
              <span className={styles.changeItemLabel}>Địa chỉ: </span>
              {log.oldDeliveryAddress || "—"} → {log.newDeliveryAddress || "Đã xóa"}
            </div>
          )}
          {hasVehicleChange && (
            <div className={styles.changeItem}>
              <span className={styles.changeItemLabel}>Xe: </span>
              {log.oldVehicleInfo || "—"} → {log.newVehicleInfo || "Đã xóa"}
            </div>
          )}
          {hasDispatchChange && (
            <div className={styles.changeItem}>
              <span className={styles.changeItemLabel}>Ghi chú ĐP: </span>
              {log.oldDispatchNote || "—"} → {log.newDispatchNote || "Đã xóa"}
            </div>
          )}
          {!hasShipperChange && !hasAddressChange && !hasVehicleChange && !hasDispatchChange && (
            <span style={{ color: "var(--color-muted)", fontSize: "0.8rem" }}>—</span>
          )}
        </div>
      </td>

      <td>
        {log.note ? (
          <span className={styles.noteText}>{log.note}</span>
        ) : (
          <span style={{ color: "var(--color-muted)", fontSize: "0.8rem" }}>—</span>
        )}
      </td>

      <td>
        <span className={styles.timeText}>{formatDateTime(new Date(log.createdAt))}</span>
      </td>
    </tr>
  );
});

export function AuditTable({
  initialLogs,
  initialHasMore,
  initialNextCursor,
  search,
  returnToUrl,
}: {
  initialLogs: SerializedAuditLog[];
  initialHasMore: boolean;
  initialNextCursor: number | null;
  search?: string;
  returnToUrl: string;
}) {
  const [isPendingTransition, startTransition] = useTransition();
  const [logs, setLogs] = useState<SerializedAuditLog[]>(initialLogs);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [nextCursor, setNextCursor] = useState<number | null>(initialNextCursor);
  const [sourceLogs, setSourceLogs] = useState(initialLogs);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const restoredRef = useRef<AuditSnapshot | null>(null);

  if (sourceLogs !== initialLogs) {
    setSourceLogs(initialLogs);
    setLogs(initialLogs);
    setHasMore(initialHasMore);
    setNextCursor(initialNextCursor);
  }

  const stateRef = useRef({ logs, hasMore, nextCursor, isLoadingMore, loadError, search, initialLogs });
  useEffect(() => {
    stateRef.current = { logs, hasMore, nextCursor, isLoadingMore, loadError, search, initialLogs };
  }, [logs, hasMore, nextCursor, isLoadingMore, loadError, search, initialLogs]);

  const handleOpenOrder = useCallback(() => {
    const key = normalizeScrollKey(window.location.href);
    if (!key) return;
    saveRouteScroll(key, window.scrollY);
    const current = stateRef.current;
    if (current.logs.length === 0 || current.logs.length > MAX_CACHED_LOGS) return;
    saveRouteState<AuditSnapshot>(AUDIT_STATE_NS, key, {
      logs: current.logs,
      hasMore: current.hasMore,
      nextCursor: current.nextCursor,
    });
  }, []);

  useLayoutEffect(() => {
    if (!restoredRef.current) {
      const key = normalizeScrollKey(window.location.href);
      if (!key || !peekPendingRestore(key)) return;
      const saved = consumeRouteState<AuditSnapshot>(AUDIT_STATE_NS, key);
      if (!saved || !Array.isArray(saved.logs) || saved.logs.length === 0) return;
      restoredRef.current = saved;
    }

    const snapshot = restoredRef.current;
    if (!snapshot) return;
    stateRef.current = {
      ...stateRef.current,
      logs: snapshot.logs,
      hasMore: snapshot.hasMore,
      nextCursor: snapshot.nextCursor,
    };
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setLogs(snapshot.logs);
      setHasMore(snapshot.hasMore);
      setNextCursor(snapshot.nextCursor);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadMore = useCallback(async (retry = false) => {
    const state = stateRef.current;
    if (state.isLoadingMore || !state.hasMore || state.nextCursor === null || (state.loadError && !retry)) {
      return;
    }

    state.isLoadingMore = true;
    setIsLoadingMore(true);
    setLoadError(false);

    try {
      const params = new URLSearchParams({
        cursor: String(state.nextCursor),
        take: String(AUDIT_LOG_PAGE_SIZE),
      });
      if (state.search) params.set("search", state.search);

      const response = await fetch(`/api/audit?${params.toString()}`, { cache: "no-store" });
      const payload = (await response.json()) as
        | { success: true; data: { logs: SerializedAuditLog[]; hasMore: boolean; nextCursor: number | null } }
        | { success: false; error: string };

      if (!response.ok || !payload.success || !payload.data) {
        setLoadError(true);
        return;
      }
      if (stateRef.current.initialLogs !== state.initialLogs) return;

      const page = payload.data;
      stateRef.current = {
        ...stateRef.current,
        hasMore: page.hasMore,
        nextCursor: page.nextCursor,
      };
      startTransition(() => {
        setLogs((prev) => {
          const seen = new Set(prev.map((row) => row.id));
          const appended = page.logs.filter((row) => !seen.has(row.id));
          return appended.length > 0 ? [...prev, ...appended] : prev;
        });
        setHasMore(page.hasMore);
        setNextCursor(page.nextCursor);
      });
    } catch {
      setLoadError(true);
    } finally {
      setIsLoadingMore(false);
      stateRef.current.isLoadingMore = false;
    }
  }, []);

  const isBusy = isLoadingMore || isPendingTransition;
  const sentinelRef = useInfiniteScrollTrigger({
    hasMore,
    isLoading: isBusy,
    hasError: loadError,
    onLoadMore: () => {
      void loadMore();
    },
    rootMargin: "0px 0px 800px 0px",
  });

  return (
    <>
      <div className={styles.statsBar}>
        {search
          ? `Đang hiển thị ${logs.length} bản ghi khớp cho "${search}"`
          : `Đang hiển thị ${logs.length} bản ghi gần nhất`}
      </div>

      <div className={styles.tableCard}>
        {logs.length === 0 ? (
          <div className={styles.emptyState}>
            <h3 className={styles.emptyTitle}>Không tìm thấy lịch sử</h3>
            <p>Không có bản ghi nào khớp với mã đơn &quot;{search}&quot;.</p>
          </div>
        ) : (
          <>
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Mã đơn</th>
                    <th>Người thực hiện</th>
                    <th>Chuyển trạng thái</th>
                    <th>Thanh toán</th>
                    <th>Thay đổi chi tiết</th>
                    <th>Ghi chú</th>
                    <th>Thời điểm</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <AuditRow
                      key={log.id}
                      log={log}
                      returnToUrl={returnToUrl}
                      onOpenOrder={handleOpenOrder}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <InfiniteScrollFooter
              sentinelRef={sentinelRef}
              isLoading={isBusy}
              hasMore={hasMore}
              hasError={loadError}
              loadedCount={logs.length}
              loadingText="Đang tải thêm lịch sử…"
              errorText="Không thể tải thêm lịch sử thay đổi."
              endText={`Đã hiển thị tất cả ${logs.length} bản ghi`}
              onRetry={() => void loadMore(true)}
            />
          </>
        )}
      </div>
    </>
  );
}
