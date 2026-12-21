"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Search } from "lucide-react";
import type { ProductionQueueItem } from "@/modules/orders/productionQueries";
import { nextProductionActionHint, productionStageLabel } from "./productionPresentation";
import { queueHref, queuePath } from "./queueLocation";
import {
  consumeRouteState,
  normalizeScrollKey,
  peekPendingRestore,
  readRouteScroll,
  saveRouteScroll,
  saveRouteState,
} from "@/shared/components/navigation/scrollMemory";
import { useInfiniteScrollTrigger } from "@/shared/hooks/useInfiniteScrollTrigger";
import { useRealtimeRefresh } from "@/shared/hooks/useRealtimeRefresh";
import { InfiniteScrollFooter } from "@/shared/components/InfiniteScrollFooter";
import styles from "./production.module.css";

type Row = Pick<ProductionQueueItem, "orderId" | "orderCode" | "stage"> & {
  case: { caseId: string; cycle: number } | null;
  hint: string | null;
};

type QueueSnapshot = {
  items: Row[];
  next: number | null;
  hasLoadedMore: boolean;
};

const QUEUE_STATE_NS = "production-queue";
const MAX_CACHED_ROWS = 500;

const QueueRow = React.memo(function QueueRow({
  item,
  cursor,
  search,
  onOpenRow,
}: {
  item: Row;
  cursor?: number;
  search: string;
  onOpenRow: (orderId: number) => void;
}) {
  const stageClass = styles[`stage_${item.stage}` as keyof typeof styles] ?? "";
  const actionHint = item.hint;
  const returnTo = queueHref(cursor, search, item.orderId);

  return (
    <li className={styles.queueItem}>
      <Link
        id={`order-${item.orderId}`}
        onClick={() => onOpenRow(item.orderId)}
        href={`${item.case ? `${queuePath}/${item.case.caseId}` : `/orders/${item.orderId}`}?returnTo=${encodeURIComponent(returnTo)}`}
        prefetch={false}
        className={styles.queueLink}
      >
        <div className={styles.queueMain}>
          <span className={styles.orderCodeChip}>{item.orderCode}</span>
          <div className={styles.queueMeta}>
            <span className={`${styles.stagePill} ${stageClass}`}>
              {productionStageLabel[item.stage]}
            </span>
            {item.case && <span className={styles.cycleBadge}>Đợt {item.case.cycle}</span>}
            {actionHint ? (
              <span className={styles.actionHintBadge}>{actionHint}</span>
            ) : (
              <span className={styles.waitingHintBadge}>Chỉ xem tiến độ</span>
            )}
          </div>
        </div>
        <span className={styles.queueOpenCue}>
          <span>{item.case ? "Mở hồ sơ" : "Mở đơn"}</span>
          <ArrowRight size={15} aria-hidden="true" />
        </span>
      </Link>
    </li>
  );
});

export function ProductionQueue({ items: initialItems, initialSearch, cursor, next: initialNext }: {
  items: Row[]; initialSearch: string; cursor?: number; next: number | null;
}) {
  const [isPendingTransition, startTransition] = useTransition();
  useRealtimeRefresh({ debounceMs: 1_000, minIntervalMs: 5_000 });
  const [search, setSearch] = useState(initialSearch);
  const [items, setItems] = useState<Row[]>(initialItems);
  const [next, setNext] = useState<number | null>(initialNext);
  const [sourceItems, setSourceItems] = useState(initialItems);
  const [hasLoadedMore, setHasLoadedMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const restoredRef = useRef<QueueSnapshot | null>(null);

  if (sourceItems !== initialItems) {
    setSourceItems(initialItems);
    if (!hasLoadedMore) {
      setItems(initialItems);
      setNext(initialNext);
    } else {
      setItems((current) => {
        const incomingById = new Map(initialItems.map((item) => [item.orderId, item]));
        const existingIds = new Set(current.map((item) => item.orderId));
        const prepended = initialItems.filter((item) => !existingIds.has(item.orderId));
        const updated = current.map((item) => incomingById.get(item.orderId) ?? item);
        return prepended.length > 0 ? [...prepended, ...updated] : updated;
      });
    }
  }

  const stateRef = useRef({
    items,
    next,
    hasLoadedMore,
    isLoadingMore,
    loadError,
    initialItems,
  });

  useEffect(() => {
    stateRef.current = { items, next, hasLoadedMore, isLoadingMore, loadError, initialItems };
  }, [items, next, hasLoadedMore, isLoadingMore, loadError, initialItems]);

  const handleOpenRow = useCallback((orderId: number) => {
    history.replaceState(null, "", queueHref(cursor, search, orderId));
    const key = normalizeScrollKey(window.location.href);
    if (!key) return;
    saveRouteScroll(key, window.scrollY);
    const current = stateRef.current;
    if (!current.hasLoadedMore || current.items.length === 0 || current.items.length > MAX_CACHED_ROWS) return;
    saveRouteState<QueueSnapshot>(QUEUE_STATE_NS, key, {
      items: current.items,
      next: current.next,
      hasLoadedMore: true,
    });
  }, [cursor, search]);

  useLayoutEffect(() => {
    if (!restoredRef.current) {
      const key = normalizeScrollKey(window.location.href);
      if (!key) return;
      const hash = window.location.hash.slice(1);
      if (!peekPendingRestore(key) && !/^order-\d+$/.test(hash)) return;
      const saved = consumeRouteState<QueueSnapshot>(QUEUE_STATE_NS, key);
      if (!saved || !Array.isArray(saved.items) || saved.items.length === 0) return;
      restoredRef.current = saved;
    }

    const snapshot = restoredRef.current;
    if (!snapshot) return;
    stateRef.current = {
      ...stateRef.current,
      items: snapshot.items,
      next: snapshot.next,
      hasLoadedMore: snapshot.hasLoadedMore,
    };
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setHasLoadedMore(snapshot.hasLoadedMore);
      setItems(snapshot.items);
      setNext(snapshot.next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query ? items.filter((item) => item.orderCode.toLowerCase().includes(query)) : items;
  }, [items, search]);

  const tasks = useMemo(() => visible.filter((item) => item.hint).length, [visible]);

  useEffect(() => {
    const focusRow = () => {
      const hash = location.hash.slice(1);
      if (!/^order-\d+$/.test(hash)) return;
      const target = document.getElementById(hash) ?? input.current ?? document.getElementById("production-queue-title");
      target?.focus({ preventScroll: true });
      if (!target) return;
      const savedY = readRouteScroll(`${location.pathname}${location.search}`);
      const rect = target.getBoundingClientRect();
      if (savedY === null || rect.top < 72 || rect.bottom > window.innerHeight) {
        target.scrollIntoView({ block: "nearest" });
      }
    };
    const frame = requestAnimationFrame(focusRow);
    window.addEventListener("hashchange", focusRow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", focusRow);
    };
  }, [cursor, initialSearch, items.length]);

  const loadMore = useCallback(async (retry = false) => {
    const state = stateRef.current;
    if (state.isLoadingMore || state.next === null || (state.loadError && !retry)) return;

    state.isLoadingMore = true;
    setIsLoadingMore(true);
    setLoadError(false);

    try {
      const params = new URLSearchParams({ beforeOrderId: String(state.next) });
      const response = await fetch(`/api/production/queue?${params.toString()}`, { cache: "no-store" });
      const payload = (await response.json()) as
        | { success: true; data: { items: ProductionQueueItem[]; nextBeforeOrderId: number | null } }
        | { success: false; error: string };

      if (!response.ok || !payload.success || !payload.data) {
        setLoadError(true);
        return;
      }
      if (stateRef.current.initialItems !== state.initialItems) return;

      const appended: Row[] = payload.data.items.map((item) => ({
        orderId: item.orderId,
        orderCode: item.orderCode,
        stage: item.stage,
        case: item.case ? { caseId: item.case.caseId, cycle: item.case.cycle } : null,
        hint: nextProductionActionHint(item.allowedActions),
      }));

      stateRef.current = {
        ...stateRef.current,
        next: payload.data.nextBeforeOrderId,
        hasLoadedMore: true,
      };
      startTransition(() => {
        setHasLoadedMore(true);
        setItems((prev) => {
          const seen = new Set(prev.map((row) => row.orderId));
          const fresh = appended.filter((row) => !seen.has(row.orderId));
          return fresh.length > 0 ? [...prev, ...fresh] : prev;
        });
        setNext(payload.data.nextBeforeOrderId);
      });
    } catch {
      setLoadError(true);
    } finally {
      setIsLoadingMore(false);
      stateRef.current.isLoadingMore = false;
    }
  }, []);

  const hasMore = next !== null;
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

  function filter(value: string) {
    setSearch(value);
    history.replaceState(null, "", queueHref(cursor, value));
  }

  return <>
    {items.length > 0 && (
      <section className={styles.card} aria-label="Danh sách hàng chờ sản xuất">
        <div className={styles.cardHeader}>
          <h2 className={styles.cardTitle}>Danh sách xử lý</h2>
          <span className={styles.countPill} role="status">{visible.length}/{items.length} đơn · {tasks} cần xử lý</span>
        </div>
        <div className={styles.queueSearch}>
          <Search size={18} aria-hidden="true" />
          <input type="search" ref={input} value={search} maxLength={64} onChange={event => filter(event.target.value)}
            aria-label="Tìm mã đơn đã tải" placeholder="Tìm mã trong danh sách đã tải" />
        </div>
        {!visible.length && <div className={styles.stateCard}>
          <p role="status">Không có mã đơn khớp trong danh sách đã tải.</p>
          <button type="button" className={styles.secondaryBtn} onClick={() => { filter(""); input.current?.focus(); }}>Xóa tìm kiếm</button>
        </div>}
        <ul className={styles.queueList}>
          {visible.map((item) => (
            <QueueRow
              key={item.orderId}
              item={item}
              cursor={cursor}
              search={search}
              onOpenRow={handleOpenRow}
            />
          ))}
        </ul>
        <InfiniteScrollFooter
          sentinelRef={sentinelRef}
          isLoading={isBusy}
          hasMore={hasMore}
          hasError={loadError}
          loadedCount={items.length}
          loadingText="Đang tải thêm hàng chờ…"
          errorText="Không thể tải thêm hàng chờ sản xuất."
          endText={items.length > 0 ? `Đã hiển thị tất cả ${items.length} đơn trong hàng chờ` : undefined}
          onRetry={() => void loadMore(true)}
        />
      </section>
    )}
    {cursor !== undefined && (
      <nav aria-label="Điều hướng hàng chờ" className={styles.pagination}>
        <div>
          <Link href={queueHref(undefined, search)} className={styles.secondaryBtn}>
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Về trang đầu</span>
          </Link>
        </div>
      </nav>
    )}
  </>;
}
