"use client";

// OrdersTable — cursor pagination with memoized rows and smooth non-blocking infinite scroll.

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition, useCallback } from "react";
import Link from "next/link";
import { StickyNote } from "lucide-react";
import styles from "./page.module.css";
import {
  STATUS_LABELS,
  STATUS_COLORS,
  PAYMENT_LABELS,
  ORDER_TYPE_LABELS,
  ORDER_DELIVERY_LABELS,
  PAYMENT_COLORS,
  getSlaIndicator,
} from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { PaymentStatus } from "@/modules/orders/types";
import type { OrderListItem as Order, SerializedOrderListItem } from "@/modules/orders/types";
import { deserializeOrderListItem, mergeOrderListUpdates } from "@/modules/orders/client/orderListUpdates";
import { useRealtimeRefresh } from "@/shared/hooks/useRealtimeRefresh";
import { useInfiniteScrollTrigger } from "@/shared/hooks/useInfiniteScrollTrigger";
import { InfiniteScrollFooter } from "@/shared/components/InfiniteScrollFooter";
import { ORDER_LIST_PAGE_SIZE } from "@/modules/orders/constants";
import {
  consumeRouteState,
  normalizeScrollKey,
  peekPendingRestore,
  saveRouteScroll,
  saveRouteState,
} from "@/shared/components/navigation/scrollMemory";

// ─── Types ───────────────────────────────────────────────────────────────────

interface OrdersTableProps {
  initialOrders: Order[];
  initialHasMore: boolean;
  initialNextCursor: string | null;
  filters: Record<string, string | undefined>;
  returnToUrl: string;
  viewSearch: boolean;
  viewOrderDelivery: boolean;
  viewOrderStatus: boolean;
  viewPaymentStatus: boolean;
  viewOrderType: boolean;
  viewOrderSLA: boolean;
  viewDispatchNote: boolean;
  viewSalesNote: boolean;
  viewCreateBy: boolean;
  viewDeliveryPerson: boolean;
  viewCreateAt: boolean;
}

interface OrderRowProps {
  order: Order;
  returnToUrl: string;
  onOpenOrder: (orderId: number) => void;
  viewSearch: boolean;
  viewOrderDelivery: boolean;
  viewOrderStatus: boolean;
  viewPaymentStatus: boolean;
  viewOrderType: boolean;
  viewOrderSLA: boolean;
  viewDispatchNote: boolean;
  viewSalesNote: boolean;
  viewCreateBy: boolean;
  viewDeliveryPerson: boolean;
  viewCreateAt: boolean;
}

type OrdersTableSnapshot = {
  orders: SerializedOrderListItem[];
  hasMore: boolean;
  nextCursor: string | null;
  focusedOrderId: number;
};

// ─── Constants ────────────────────────────────────────────────────────────────

const PAGE_LIMIT = ORDER_LIST_PAGE_SIZE;
const ORDERS_TABLE_STATE_NS = "orders-table";
const MAX_CACHED_ORDERS = 500;

// ─── Memoized Row Component ───────────────────────────────────────────────────

const OrderRow = React.memo(function OrderRow({
  order,
  returnToUrl,
  onOpenOrder,
  viewSearch,
  viewOrderDelivery,
  viewOrderStatus,
  viewPaymentStatus,
  viewOrderType,
  viewOrderSLA,
  viewCreateBy,
  viewDeliveryPerson,
  viewCreateAt,
  viewDispatchNote,
  viewSalesNote,
}: OrderRowProps) {
  const sla = order.slaDeadline
    ? getSlaIndicator(order.slaDeadline, order.orderStatus)
    : null;

  return (
    <tr
      style={
        order.orderStatus === "DELIVERED"
          ? { backgroundColor: STATUS_COLORS[order.orderStatus] }
          : undefined
      }
    >
      {/* Số chứng từ */}
      {viewSearch && (
        <td className={styles.colOrderCode}>
          <div className={styles.orderCodeCell}>
            <Link
              href={`/orders/${order.id}?returnTo=${returnToUrl}`}
              className={styles.orderLink}
              prefetch={false}
              onClick={() => onOpenOrder(order.id)}
            >
              {order.orderCode}
            </Link>
          </div>
        </td>
      )}

      {/* Khách hàng */}
      {viewSearch && (
        <td className={styles.colCustomer} style={{ wordBreak: "break-word" }}>
          <div className={styles.customerName}>{order.customerName}</div>
          <div className={styles.customerAddress}>
            {order.deliveryAddress ? `Đ/c: ${order.deliveryAddress}` : "Chưa có địa chỉ"}
          </div>
        </td>
      )}

      {/* Trạng thái đơn */}
      {viewOrderStatus && (
        <td className={styles.colStatus}>
          <span
            className={styles.badge}
            style={{
              backgroundColor: STATUS_COLORS[order.orderStatus],
              color: "var(--color-text)",
              border: `4px solid ${STATUS_COLORS[order.orderStatus]}`,
            }}
          >
            {STATUS_LABELS[order.orderStatus]}
          </span>
        </td>
      )}

      {/* Người giao */}
      {viewDeliveryPerson && (
        <td className={styles.colDeliveryPerson} style={{ fontSize: "0.85rem" }}>
          {order.deliveryPerson ? (
            <span style={{ color: "var(--color-text)" }}>
              {order.deliveryPerson.name}
            </span>
          ) : (
            <span
              style={{
                color: "var(--color-text)",
                fontStyle: "italic",
                opacity: 0.4,
              }}
            >
              chưa gán đơn
            </span>
          )}
        </td>
      )}

      {/* SLA Deadline */}
      {viewOrderSLA && (
        <td className={styles.colSla}>
          <div className={styles.slaContainer}>
            <span className={styles.slaTime}>
              {order.slaDeadline ? formatDateTime(order.slaDeadline) : "—"}
            </span>
            {sla && (
              <span
                className={styles.slaIndicator}
                style={{
                  color: sla.color,
                  fontWeight: sla.fontWeight,
                }}
              >
                {sla.text}
              </span>
            )}
          </div>
        </td>
      )}

      {/* ghi chú bán hàng */}
      {viewSalesNote && (
        <td className={styles.colSalesNote}>
          {order.salesNote ? (
            <div className={styles.dispatchNoteCard} title={order.salesNote}>
              <StickyNote size={13} className={styles.dispatchNoteIcon} aria-hidden="true" />
              <span className={styles.dispatchNoteText}>{order.salesNote}</span>
            </div>
          ) : (
            <span className={styles.emptyNote}>—</span>
          )}
        </td>
      )}

      {/* ghi chú điều phối */}
      {viewDispatchNote && (
        <td className={styles.colDispatchNote}>
          {order.dispatchNote ? (
            <div className={styles.dispatchNoteCard} title={order.dispatchNote}>
              <StickyNote size={13} className={styles.dispatchNoteIcon} aria-hidden="true" />
              <span className={styles.dispatchNoteText}>{order.dispatchNote}</span>
            </div>
          ) : (
            <span className={styles.emptyNote}>—</span>
          )}
        </td>
      )}

      {/* Loại đơn */}
      {viewOrderType && (
        <td className={styles.colType}>
          <span className={styles.badge}>
            {ORDER_TYPE_LABELS[order.orderType]}
          </span>
        </td>
      )}

      {/* Phương thức nhận hàng */}
      {viewOrderDelivery && (
        <td className={styles.colDelivery}>
          {ORDER_DELIVERY_LABELS[order.orderDelivery]}
        </td>
      )}

      {/* Thanh toán */}
      {viewPaymentStatus && (
        <td
          className={styles.colPayment}
          style={{
            color:
              order.paymentStatus === PaymentStatus.PAID ||
                order.paymentStatus === PaymentStatus.CASH
                ? "var(--color-text)"
                : PAYMENT_COLORS[order.paymentStatus],
          }}
        >
          {PAYMENT_LABELS[order.paymentStatus]}
        </td>
      )}

      {/* Người tạo */}
      {viewCreateBy && (
        <td className={styles.colCreator} style={{ fontSize: "0.85rem", color: "var(--color-text)" }}>
          {order.createdBy.name}
        </td>
      )}

      {/* Ngày tạo */}
      {viewCreateAt && (
        <td className={styles.colCreatedAt} style={{ fontSize: "0.85rem" }}>
          {formatDateTime(order.createdAt)}
        </td>
      )}
    </tr>
  );
});

// ─── Main Component ───────────────────────────────────────────────────────────

export default function OrdersTable({
  initialOrders,
  initialHasMore,
  initialNextCursor,
  filters,
  returnToUrl,
  viewSearch,
  viewOrderDelivery,
  viewOrderStatus,
  viewPaymentStatus,
  viewOrderType,
  viewOrderSLA,
  viewDispatchNote,
  viewSalesNote,
  viewCreateBy,
  viewDeliveryPerson,
  viewCreateAt,
}: OrdersTableProps) {
  const [isPendingTransition, startTransition] = useTransition();
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [sourceOrders, setSourceOrders] = useState(initialOrders);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);

  if (sourceOrders !== initialOrders) {
    setSourceOrders(initialOrders);
    setOrders(initialOrders);
    setNextCursor(initialNextCursor);
    setHasMore(initialHasMore);
  }

  // Serialize pagination and event reconciliation so older responses cannot resurrect rows.
  const requests = useRef<Promise<void>>(Promise.resolve());
  const enqueue = useCallback((task: () => Promise<void>) => {
    const next = requests.current.catch(() => undefined).then(task);
    requests.current = next;
    return next;
  }, []);

  // Tính tổng min-width dynamic cho desktop & mobile dựa trên các cột thực tế được cấp quyền hiển thị
  const tableMinWidthStyles = useMemo(() => {
    let desktopWidth = 0;
    let mobileWidth = 0;

    if (viewSearch) {
      desktopWidth += 95 + 200; // colOrderCode + colCustomer
      mobileWidth += 72 + 150;
    }
    if (viewOrderStatus) {
      desktopWidth += 135;
      mobileWidth += 95;
    }
    if (viewDeliveryPerson) {
      desktopWidth += 125;
      mobileWidth += 85;
    }
    if (viewOrderSLA) {
      desktopWidth += 140;
      mobileWidth += 100;
    }
    if (viewSalesNote) {
      desktopWidth += 160;
      mobileWidth += 120;
    }
    if (viewDispatchNote) {
      desktopWidth += 160;
      mobileWidth += 120;
    }
    if (viewOrderType) {
      desktopWidth += 105;
      mobileWidth += 75;
    }
    if (viewOrderDelivery) {
      desktopWidth += 115;
      mobileWidth += 80;
    }
    if (viewPaymentStatus) {
      desktopWidth += 125;
      mobileWidth += 90;
    }
    if (viewCreateBy) {
      desktopWidth += 120;
      mobileWidth += 75;
    }
    if (viewCreateAt) {
      desktopWidth += 140;
      mobileWidth += 95;
    }

    return {
      "--table-desktop-min-width": `${desktopWidth}px`,
      "--table-mobile-min-width": `${mobileWidth}px`,
    } as React.CSSProperties;
  }, [
    viewSearch,
    viewOrderStatus,
    viewDeliveryPerson,
    viewOrderSLA,
    viewOrderType,
    viewOrderDelivery,
    viewPaymentStatus,
    viewCreateBy,
    viewCreateAt,
    viewDispatchNote,
    viewSalesNote,
  ]);

  // Stable state ref để IntersectionObserver không bị hủy và tạo mới liên tục
  const stateRef = useRef({
    orders,
    hasMore,
    nextCursor,
    isLoadingMore,
    loadError,
    filters,
    initialOrders,
  });

  useEffect(() => {
    stateRef.current = {
      orders,
      hasMore,
      nextCursor,
      isLoadingMore,
      loadError,
      filters,
      initialOrders,
    };
  }, [orders, filters, hasMore, isLoadingMore, loadError, nextCursor, initialOrders]);

  const pendingRefreshOrderIdRef = useRef<number | null>(null);
  const restoredSnapshotRef = useRef<{
    orders: Order[];
    hasMore: boolean;
    nextCursor: string | null;
    focusedOrderId: number | null;
  } | null>(null);

  const handleOpenOrder = useCallback((orderId: number) => {
    const key = normalizeScrollKey(window.location.href);
    if (!key) return;
    saveRouteScroll(key, window.scrollY);
    const current = stateRef.current;
    if (current.orders.length === 0 || current.orders.length > MAX_CACHED_ORDERS) return;
    const serialized: SerializedOrderListItem[] = current.orders.map((item) => ({
      ...item,
      createdAt: item.createdAt instanceof Date ? item.createdAt.toISOString() : String(item.createdAt),
      slaDeadline: item.slaDeadline instanceof Date ? item.slaDeadline.toISOString() : String(item.slaDeadline),
    }));
    saveRouteState<OrdersTableSnapshot>(ORDERS_TABLE_STATE_NS, key, {
      orders: serialized,
      hasMore: current.hasMore,
      nextCursor: current.nextCursor,
      focusedOrderId: orderId,
    });
  }, []);

  // Khôi phục danh sách đã tải vô hạn khi quay lại bằng Back hoặc ReturnLink
  useLayoutEffect(() => {
    if (!restoredSnapshotRef.current) {
      const key = normalizeScrollKey(window.location.href);
      if (!key || !peekPendingRestore(key)) return;
      const saved = consumeRouteState<OrdersTableSnapshot>(ORDERS_TABLE_STATE_NS, key);
      if (!saved || !Array.isArray(saved.orders) || saved.orders.length === 0) return;
      try {
        restoredSnapshotRef.current = {
          orders: saved.orders.map(deserializeOrderListItem),
          hasMore: Boolean(saved.hasMore),
          nextCursor: typeof saved.nextCursor === "string" ? saved.nextCursor : null,
          focusedOrderId:
            Number.isSafeInteger(saved.focusedOrderId) && saved.focusedOrderId > 0
              ? saved.focusedOrderId
              : null,
        };
      } catch {
        // Nếu dữ liệu snapshot lỗi thì giữ nguyên initialOrders từ server.
        return;
      }
    }

    const snapshot = restoredSnapshotRef.current;
    if (!snapshot) return;
    stateRef.current = {
      ...stateRef.current,
      orders: snapshot.orders,
      hasMore: snapshot.hasMore,
      nextCursor: snapshot.nextCursor,
    };
    if (snapshot.focusedOrderId) {
      pendingRefreshOrderIdRef.current = snapshot.focusedOrderId;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setOrders(snapshot.orders);
      setHasMore(snapshot.hasMore);
      setNextCursor(snapshot.nextCursor);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshOrders = useCallback((ids: number[] | null) => enqueue(async () => {
    const source = initialOrders;
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value && !["cursor", "take", "limit", "skip", "ids"].includes(key)) params.set(key, value);
    });
    if (ids) params.set("ids", ids.join(","));
    else params.set("take", String(PAGE_LIMIT));
    const response = await fetch(`/api/orders?${params}`, { cache: "no-store" });
    const payload = await response.json() as {
      success: boolean;
      data?: { orders: SerializedOrderListItem[]; changedIds?: number[]; hasMore: boolean; nextCursor: string | null };
    };
    if (!response.ok || !payload.success || !payload.data) throw new Error("Order reconciliation failed");
    if (stateRef.current.initialOrders !== source) return;
    const data = payload.data;
    const updates = data.orders.map(deserializeOrderListItem);
    if (ids) {
      setOrders((current) => mergeOrderListUpdates(current, data.changedIds ?? ids, updates, stateRef.current.hasMore, filters.sort === "oldest"));
    } else {
      stateRef.current = { ...stateRef.current, hasMore: data.hasMore, nextCursor: data.nextCursor };
      setOrders(updates);
      setHasMore(data.hasMore);
      setNextCursor(data.nextCursor);
    }
  }), [enqueue, filters, initialOrders]);

  useRealtimeRefresh({
    debounceMs: 1_000, minIntervalMs: 5_000, onRefresh: refreshOrders,
  });

  // Sau khi khôi phục snapshot, âm thầm làm mới đúng đơn vừa mở để cập nhật thay đổi mới nhất
  useEffect(() => {
    const focusedOrderId = pendingRefreshOrderIdRef.current;
    if (!focusedOrderId) return;
    pendingRefreshOrderIdRef.current = null;
    void refreshOrders([focusedOrderId]).catch(() => undefined);
  }, [refreshOrders]);

  const loadMore = useCallback(async (retry = false) => {
    const state = stateRef.current;
    if (state.isLoadingMore || !state.hasMore || !state.nextCursor || (state.loadError && !retry)) {
      return;
    }

    state.isLoadingMore = true;
    setIsLoadingMore(true);
    setLoadError(false);

    try {
      await enqueue(async () => {
        if (stateRef.current.initialOrders !== state.initialOrders) return;
        const current = stateRef.current;
        if (!current.hasMore || !current.nextCursor) return;
        const params = new URLSearchParams();
        Object.entries(current.filters).forEach(([key, val]) => {
          if (val && !["limit", "skip", "cursor", "take", "ids"].includes(key)) params.set(key, val);
        });
        params.set("cursor", current.nextCursor);
        params.set("take", String(PAGE_LIMIT));
        const response = await fetch(`/api/orders?${params.toString()}`, { cache: "no-store" });
        const payload = (await response.json()) as
          | {
            success: true;
            message: string;
            data: {
              orders: SerializedOrderListItem[];
              hasMore: boolean;
              nextCursor: string | null;
            };
          }
          | { success: false; error: string };
        if (!response.ok || !payload.success) {
          setLoadError(true);
          return;
        }
        const page = payload.data;
        if (stateRef.current.initialOrders !== state.initialOrders) return;
        const normalized = page.orders.map(deserializeOrderListItem);

        stateRef.current = { ...stateRef.current, hasMore: page.hasMore, nextCursor: page.nextCursor };
        // Render các hàng mới trong background transition để tránh giật lag scroll
        startTransition(() => {
          setOrders((current) => {
            const ids = new Set(current.map((order) => order.id));
            return [...current, ...normalized.filter((order) => !ids.has(order.id))];
          });
          setHasMore(page.hasMore);
          setNextCursor(page.nextCursor);
        });
      });
    } catch {
      setLoadError(true);
    } finally {
      setIsLoadingMore(false);
      stateRef.current.isLoadingMore = false;
    }
  }, [enqueue]);

  // IntersectionObserver — theo dõi sentinel ở cuối bảng với buffer 800px mượt mà
  const showLoading = isLoadingMore || isPendingTransition;
  const sentinelRef = useInfiniteScrollTrigger({
    hasMore: hasMore && nextCursor !== null,
    isLoading: showLoading,
    hasError: loadError,
    onLoadMore: () => {
      void loadMore();
    },
    rootMargin: "0px 0px 800px 0px",
  });

  return (
    <>
      {orders.length === 0 && <p role="status">Không tìm thấy đơn hàng nào phù hợp bộ lọc.</p>}
      <div className={styles.tableContainer}>
        <table className={styles.table} style={tableMinWidthStyles}>
          <thead>
            <tr>
              {viewSearch && <th className={styles.colOrderCode}>Số BH</th>}
              {viewSearch && <th className={styles.colCustomer}>Khách hàng</th>}
              {viewOrderStatus && <th className={styles.colStatus}>Trạng thái</th>}
              {viewDeliveryPerson && <th className={styles.colDeliveryPerson}>Người giao</th>}
              {viewOrderSLA && <th className={styles.colSla}>Hạn SLA</th>}
              {viewSalesNote && <th className={styles.colSalesNote}>Ghi chú bán hàng</th>}
              {viewDispatchNote && <th className={styles.colDispatchNote}>Ghi chú điều phối</th>}
              {viewOrderType && <th className={styles.colType}>Loại đơn</th>}
              {viewOrderDelivery && <th className={styles.colDelivery}>Nhận hàng</th>}
              {viewPaymentStatus && <th className={styles.colPayment}>Thanh toán</th>}
              {viewCreateBy && <th className={styles.colCreator}>Người tạo</th>}
              {viewCreateAt && <th className={styles.colCreatedAt}>Ngày tạo</th>}
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <OrderRow
                key={order.id}
                order={order}
                returnToUrl={returnToUrl}
                onOpenOrder={handleOpenOrder}
                viewSearch={viewSearch}
                viewOrderDelivery={viewOrderDelivery}
                viewOrderStatus={viewOrderStatus}
                viewPaymentStatus={viewPaymentStatus}
                viewOrderType={viewOrderType}
                viewOrderSLA={viewOrderSLA}
                viewCreateBy={viewCreateBy}
                viewDeliveryPerson={viewDeliveryPerson}
                viewCreateAt={viewCreateAt}
                viewDispatchNote={viewDispatchNote}
                viewSalesNote={viewSalesNote}
              />
            ))}
          </tbody>
        </table>
      </div>

      <InfiniteScrollFooter
        sentinelRef={sentinelRef}
        isLoading={showLoading}
        hasMore={hasMore && nextCursor !== null}
        hasError={loadError}
        loadedCount={orders.length}
        loadingText="Đang tải thêm đơn hàng…"
        errorText="Không thể tải thêm đơn hàng."
        endText={`Đã hiển thị tất cả ${orders.length} đơn hàng`}
        onRetry={() => void loadMore(true)}
      />
    </>
  );
}
