"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CircleAlert, Clock3, Inbox } from "lucide-react";
import type {
  DashboardEffect,
  DashboardWorkGroup,
  DashboardWorkInput,
  DashboardWorkStage,
  IdentityLine,
  MyWorkComplaintTask,
  MyWorkItem,
  MyWorkResult,
  MyWorkTask,
} from "@/modules/orders/queries";
import { SLA_LABELS, STAGE_LABELS } from "../dashboardLocation";
import { isTaskFocus, taskComplaintHref, taskOrderHref } from "../taskLocation";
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

const departments: Record<DashboardWorkStage, string | null> = {
  CREATED: "Điều phối",
  PREPARING: "Điều phối",
  AWAITING_CUT_ORDER: "Sales",
  CUT_ORDER_CUTTING: "Điều phối",
  CUT_ORDER_PULLING: "Thu mua",
  CUTTING: "Điều phối",
  PULLING: "Kho",
  STOCK_READY: "Điều phối",
  DISPATCH: "Điều phối",
  START: "Giao nhận",
  FINISH: "Giao nhận",
  PICKUP: "Giao nhận",
  COORDINATION: null,
  COMPLAINT_CREATED: "Kho",
  COMPLAINT_INVESTIGATING: "Kho",
  COMPLAINT_INFORMED: "Sales",
};

const effects: Record<DashboardEffect, string> = {
  PREPARE: "Đã bắt đầu soạn hàng",
  PREPARED: "Đã hoàn tất soạn hàng",
  MARK_NO_STOCK: "Đã chuyển sang Chưa có hàng",
  CREATE_CUT_ORDER: "Đã lập lệnh cắt",
  START_CUTTING: "Đã bắt đầu cắt",
  FINISH_CUTTING: "Đã cắt xong (Đã có hàng)",
  START_PULLING: "Đã xác nhận đang kéo",
  CONFIRM_WAREHOUSE_RECEIPT: "Đã xác nhận nhập kho (Đã có hàng)",
  SWITCH_TRACK: "Đã đổi hướng xử lý",
  ASSIGNMENT: "Đã đổi người phụ trách",
  START: "Đã bắt đầu giao hàng",
  FINISH: "Đã hoàn tất giao hàng",
  PICKUP: "Đã bàn giao cho khách lấy",
  COMPLAINT_CREATE: "Đã tạo phiếu khiếu nại",
  COMPLAINT_ACCEPT: "Đã tiếp nhận kiểm tra khiếu nại",
  COMPLAINT_DECIDE: "Đã chốt hướng xử lý khiếu nại",
  COMPLAINT_RESOLVE: "Đã xác nhận hoàn tất khiếu nại",
  COMPLAINT_RETURN: "Đã chuyển lại Kho kiểm tra",
  COMPLAINT_UPDATE: "Đã cập nhật phiếu khiếu nại",
  COMPLAINT_CANCEL: "Đã huỷ phiếu khiếu nại",
};

const actionLabels: Record<MyWorkTask, string> = {
  check_stock: "Kiểm tra hàng",
  prepare: "Xử lý soạn",
  cut: "Lập lệnh cắt",
  start_cutting: "Bắt đầu cắt",
  finish_cutting: "Đã cắt xong",
  pulling: "Đang kéo",
  stock: "Xác nhận có hàng",
  dispatch: "Phân công",
  start: "Bắt đầu giao",
  finish: "Hoàn tất giao",
  pickup: "Bàn giao",
};

const complaintActionLabels: Record<MyWorkComplaintTask, string> = {
  accept: "Tiếp nhận",
  decide: "Chốt xử lý",
  resolve: "Phản hồi",
};

const identityLabels: Record<IdentityLine["kind"], string> = {
  customer: "Khách",
  address: "Địa chỉ",
  cutOrder: "Lệnh cắt",
  cycle: "Đợt",
  originalDeadline: "Hạn SLA gốc",
  requestedSla: "Hạn yêu cầu",
  orderInfo: "Thông tin đơn",
  dispatchNote: "Ghi chú điều phối",
  complaint: "Khiếu nại",
  complaintResult: "Kết luận Kho",
};

const vietnamTime = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Ho_Chi_Minh",
});
const vietnamDeadline = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});

const TASKS_STATE_NS = "tasks-list";
const MAX_CACHED_TASKS = 500;

type TasksSnapshot = {
  items: MyWorkItem[];
  nextCursor: number | null;
  matchedCount: number;
  hasLoadedMore: boolean;
};

function identityText(line: IdentityLine) {
  const date = line.kind === "originalDeadline" ? new Date(line.value) : null;
  return `${identityLabels[line.kind]}: ${
    date && !Number.isNaN(date.getTime()) ? vietnamDeadline.format(date) : line.value
  }`;
}

function mergePageOne(current: MyWorkItem[], incoming: MyWorkItem[]): MyWorkItem[] {
  const incomingByKey = new Map(incoming.map((item) => [item.key, item]));
  const existingKeys = new Set(current.map((item) => item.key));
  const prepended = incoming.filter((item) => !existingKeys.has(item.key));
  const updated = current.map((item) => incomingByKey.get(item.key) ?? item);
  return prepended.length > 0 ? [...prepended, ...updated] : updated;
}

const TaskRow = React.memo(function TaskRow({
  item,
  href,
  actionHref,
  onOpenTask,
}: {
  item: MyWorkItem;
  href: string;
  actionHref?: string;
  onOpenTask: () => void;
}) {
  const { group } = item;
  const stage = group === "done" ? null : item.stage;
  const department = stage && departments[stage];
  const sla = group === "done" ? null : item.sla;
  const { primary, secondary } = item.identity;
  const actionLabel =
    group === "needs"
      ? item.complaintTarget?.task
        ? complaintActionLabels[item.complaintTarget.task]
        : item.targetTask
          ? actionLabels[item.targetTask]
          : item.openDetail
            ? "Xem chi tiết"
            : null
      : null;
  const responsibility =
    group === "done"
      ? "Đã ghi nhận"
      : group === "waiting"
        ? department
          ? `Đang chờ ${department}`
          : "Đang chờ phối hợp"
        : item.responsibility === "personal"
          ? "Việc cá nhân"
          : "Việc bộ phận";
  const SlaIcon = sla === "overdue" ? CircleAlert : Clock3;
  const tone =
    sla === "overdue" ? styles.overdue : sla === "due-soon" ? styles.dueSoon : styles.neutral;

  return (
    <li id={item.key} data-task-row="" className={styles.row}>
      <a
        data-task-trigger="code"
        href={href}
        className={styles.code}
        onClick={onOpenTask}
      >
        {item.orderCode}
      </a>
      {group === "done" ? (
        <time className={`${styles.badge} ${styles.done}`} dateTime={item.performedAt}>
          <Clock3 size={14} aria-hidden="true" />
          {vietnamTime.format(new Date(item.performedAt))}
        </time>
      ) : item.complaintTarget ? (
        <span className={`${styles.badge} ${styles.neutral}`}>
          <CircleAlert size={14} aria-hidden="true" />
          Phiếu khiếu nại
        </span>
      ) : (
        <span className={`${styles.badge} ${tone}`}>
          <SlaIcon size={14} aria-hidden="true" />
          {SLA_LABELS[sla ?? "unavailable"]}
        </span>
      )}
      <div className={styles.identity}>
        {primary && <strong>{identityText(primary)}</strong>}
        {secondary && <small>{identityText(secondary)}</small>}
      </div>
      <div className={styles.workLabel}>
        <strong>
          {group === "done"
            ? effects[item.effect] ?? "Lượt xử lý"
            : stage
              ? STAGE_LABELS[stage]
              : "Công việc của đơn"}
        </strong>
        <small>{responsibility}</small>
      </div>
      {actionHref && actionLabel && (
        <a
          data-task-trigger="action"
          href={actionHref}
          className={`${styles.control} ${styles.open}`}
          aria-label={`${actionLabel} – đơn ${item.orderCode}`}
          onClick={onOpenTask}
        >
          {actionLabel} <ArrowRight size={16} aria-hidden="true" />
        </a>
      )}
    </li>
  );
});

interface TaskListProps {
  initialItems: MyWorkItem[];
  initialNextCursor: number | null;
  initialMatchedCount: number;
  group: DashboardWorkGroup;
  currentPage: DashboardWorkInput;
  firstPage: DashboardWorkInput;
  firstPageHref: string;
  dates: Record<string, string>;
  filtered: boolean;
  emptyWorkHref: string | null;
}

export function TaskList({
  initialItems,
  initialNextCursor,
  initialMatchedCount,
  group,
  currentPage,
  firstPage,
  firstPageHref,
  dates,
  filtered,
  emptyWorkHref,
}: TaskListProps) {
  const [isPendingTransition, startTransition] = useTransition();
  const [items, setItems] = useState<MyWorkItem[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<number | null>(initialNextCursor);
  const [matchedCount, setMatchedCount] = useState<number>(initialMatchedCount);
  const [sourceItems, setSourceItems] = useState(initialItems);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [cursorResetNotice, setCursorResetNotice] = useState(false);
  const [hasLoadedMore, setHasLoadedMore] = useState(false);

  const restoredSnapshotRef = useRef<TasksSnapshot | null>(null);
  const requestsRef = useRef<Promise<void>>(Promise.resolve());

  const enqueue = useCallback((task: () => Promise<void>) => {
    const next = requestsRef.current.catch(() => undefined).then(task);
    requestsRef.current = next;
    return next;
  }, []);

  // Reconcile server refreshes (e.g. DashboardRealtimeRefresh) without collapsing loaded pages.
  if (sourceItems !== initialItems) {
    setSourceItems(initialItems);
    setMatchedCount(initialMatchedCount);
    if (!hasLoadedMore) {
      setItems(initialItems);
      setNextCursor(initialNextCursor);
    } else {
      setItems((current) => mergePageOne(current, initialItems));
    }
  }

  const stateRef = useRef({
    items,
    nextCursor,
    matchedCount,
    hasLoadedMore,
    isLoadingMore,
    loadError,
    initialItems,
    firstPage,
  });

  useEffect(() => {
    stateRef.current = {
      items,
      nextCursor,
      matchedCount,
      hasLoadedMore,
      isLoadingMore,
      loadError,
      initialItems,
      firstPage,
    };
  }, [items, nextCursor, matchedCount, hasLoadedMore, isLoadingMore, loadError, initialItems, firstPage]);

  const handleOpenTask = useCallback(() => {
    const key = normalizeScrollKey(window.location.href);
    if (!key) return;
    saveRouteScroll(key, window.scrollY);
    const current = stateRef.current;
    if (
      !current.hasLoadedMore ||
      current.items.length === 0 ||
      current.items.length > MAX_CACHED_TASKS
    ) {
      return;
    }
    saveRouteState<TasksSnapshot>(TASKS_STATE_NS, key, {
      items: current.items,
      nextCursor: current.nextCursor,
      matchedCount: current.matchedCount,
      hasLoadedMore: true,
    });
  }, []);

  // Restore loaded pages when returning from an order detail link so TaskReturnFocus finds the row.
  useLayoutEffect(() => {
    if (!restoredSnapshotRef.current) {
      const key = normalizeScrollKey(window.location.href);
      if (!key) return;
      const hash = window.location.hash.slice(1);
      const back = window.history.state?.dashboardWorkReturn;
      const shouldRestore =
        peekPendingRestore(key) ||
        typeof back === "string" ||
        isTaskFocus(hash, group);
      if (!shouldRestore) return;
      const saved = consumeRouteState<TasksSnapshot>(TASKS_STATE_NS, key);
      if (!saved || !Array.isArray(saved.items) || saved.items.length === 0) return;
      restoredSnapshotRef.current = saved;
    }

    const snapshot = restoredSnapshotRef.current;
    if (!snapshot) return;
    stateRef.current = {
      ...stateRef.current,
      items: snapshot.items,
      nextCursor: snapshot.nextCursor,
      matchedCount: snapshot.matchedCount,
      hasLoadedMore: snapshot.hasLoadedMore,
    };
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setHasLoadedMore(snapshot.hasLoadedMore);
      setItems(snapshot.items);
      setNextCursor(snapshot.nextCursor);
      setMatchedCount(snapshot.matchedCount);
    });
    return () => {
      cancelled = true;
    };
  }, [group]);

  const loadMore = useCallback(
    async (retry = false) => {
      const state = stateRef.current;
      if (state.isLoadingMore || state.nextCursor === null || (state.loadError && !retry)) {
        return;
      }

      state.isLoadingMore = true;
      setIsLoadingMore(true);
      setLoadError(false);

      try {
        await enqueue(async () => {
          const current = stateRef.current;
          if (current.initialItems !== state.initialItems || current.nextCursor === null) return;

          const params = new URLSearchParams();
          if (current.firstPage.group && current.firstPage.group !== "needs") {
            params.set("group", current.firstPage.group);
          }
          if (current.firstPage.group !== "done" && current.firstPage.stage) {
            params.set("stage", current.firstPage.stage);
          }
          if (current.firstPage.group !== "done" && current.firstPage.sla) {
            params.set("sla", current.firstPage.sla);
          }
          if (current.firstPage.q) params.set("q", current.firstPage.q);
          if (current.firstPage.sort) params.set("sort", current.firstPage.sort);
          params.set("cursor", String(current.nextCursor));

          const response = await fetch(`/api/tasks?${params.toString()}`, { cache: "no-store" });
          const payload = (await response.json()) as
            | { success: true; data: MyWorkResult }
            | { success: false; error: string };

          if (!response.ok || !payload.success || !payload.data) {
            setLoadError(true);
            return;
          }
          if (stateRef.current.initialItems !== state.initialItems) return;

          const page = payload.data;
          if (page.cursorReset) {
            stateRef.current = {
              ...stateRef.current,
              items: page.items,
              nextCursor: page.nextCursor,
              matchedCount: page.matchedCount,
              hasLoadedMore: false,
            };
            startTransition(() => {
              setHasLoadedMore(false);
              setItems(page.items);
              setNextCursor(page.nextCursor);
              setMatchedCount(page.matchedCount);
              setCursorResetNotice(true);
            });
            return;
          }

          stateRef.current = {
            ...stateRef.current,
            nextCursor: page.nextCursor,
            matchedCount: page.matchedCount,
            hasLoadedMore: true,
          };
          startTransition(() => {
            setHasLoadedMore(true);
            setItems((prev) => {
              const seen = new Set(prev.map((entry) => entry.key));
              const appended = page.items.filter((entry) => !seen.has(entry.key));
              return appended.length > 0 ? [...prev, ...appended] : prev;
            });
            setNextCursor(page.nextCursor);
            setMatchedCount(page.matchedCount);
            setCursorResetNotice(false);
          });
        });
      } catch {
        setLoadError(true);
      } finally {
        setIsLoadingMore(false);
        stateRef.current.isLoadingMore = false;
      }
    },
    [enqueue],
  );

  const hasMore = nextCursor !== null;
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
      {cursorResetNotice && (
        <p className={styles.notice} role="status">
          <CircleAlert size={18} aria-hidden="true" />
          Danh sách vừa thay đổi. Đã cập nhật lại từ đầu theo bộ lọc hiện tại.
        </p>
      )}

      {items.length > 0 ? (
        <>
          <div className={styles.columns} aria-hidden="true">
            <span>Mã đơn</span>
            <span>{group === "done" ? "Thời điểm" : "Mức hạn"}</span>
            <span>Thông tin đơn hàng</span>
            <span>{group === "done" ? "Thao tác đã thực hiện" : "Công việc"}</span>
            {group === "needs" && <span className={styles.actionHeading}>Hành động</span>}
          </div>
          <ul className={styles.list} role="list">
            {items.map((item) => (
              <TaskRow
                key={item.key}
                item={item}
                href={
                  item.complaintTarget
                    ? taskComplaintHref(
                        item,
                        item.complaintTarget.complaintId,
                        currentPage,
                        dates,
                      )
                    : taskOrderHref(item, currentPage, dates)
                }
                actionHref={
                  item.group === "needs"
                    ? item.complaintTarget?.task
                      ? taskComplaintHref(
                          item,
                          item.complaintTarget.complaintId,
                          currentPage,
                          dates,
                          item.complaintTarget.task,
                        )
                      : item.targetTask
                        ? taskOrderHref(item, currentPage, dates, item.targetTask)
                        : item.openDetail
                          ? taskOrderHref(item, currentPage, dates)
                          : undefined
                    : undefined
                }
                onOpenTask={handleOpenTask}
              />
            ))}
          </ul>
          <InfiniteScrollFooter
            sentinelRef={sentinelRef}
            isLoading={isBusy}
            hasMore={hasMore}
            hasError={loadError}
            loadedCount={items.length}
            loadingText="Đang tải thêm công việc…"
            errorText="Không thể tải thêm công việc."
            endText={
              items.length > 0 ? `Đã hiển thị tất cả ${items.length} công việc` : undefined
            }
            onRetry={() => void loadMore(true)}
          />
        </>
      ) : (
        <div className={styles.blank}>
          <Inbox size={30} aria-hidden="true" />
          <h2>
            {filtered
              ? "Không tìm thấy kết quả phù hợp"
              : currentPage.cursor
                ? "Không có kết quả trên trang này"
                : "Chưa có việc trong nhóm này"}
          </h2>
          <p>
            {filtered
              ? "Thử mã đơn khác hoặc xóa bộ lọc."
              : currentPage.cursor
                ? "Về trang đầu để xem kết quả mới nhất."
                : "Bạn có thể xem các nhóm công việc khác."}
          </p>
          {emptyWorkHref && (
            <Link className={styles.control} href={emptyWorkHref}>
              {emptyWorkHref === "/orders" ? "Mở danh sách đơn" : "Tạo đơn hàng"}{" "}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </div>
      )}

      <footer className={styles.foot}>
        <p role="status">{matchedCount} đơn phù hợp</p>
        {currentPage.cursor ? (
          <nav className={styles.pager} aria-label="Điều hướng công việc">
            <Link className={styles.control} href={firstPageHref} prefetch={false}>
              <ArrowLeft size={16} aria-hidden="true" /> Trang đầu
            </Link>
          </nav>
        ) : null}
      </footer>
    </>
  );
}
