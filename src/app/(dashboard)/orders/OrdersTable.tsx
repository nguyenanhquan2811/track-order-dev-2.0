"use client";

// OrdersTable — cursor pagination with memoized rows and smooth non-blocking infinite scroll.

import React, { useEffect, useMemo, useRef, useState, useTransition, useCallback } from "react";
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
import ReceiptOrder, { UnReciptOrder } from "./receipt_order";
import { OrderStatus, PaymentStatus } from "@/modules/orders/types";
import type { OrderListItem as Order, SerializedOrderListItem } from "@/modules/orders/types";
import { deserializeOrderListItem, mergeOrderListUpdates } from "@/modules/orders/client/orderListUpdates";
import { useRealtimeRefresh } from "@/shared/hooks/useRealtimeRefresh";
import { ORDER_LIST_PAGE_SIZE } from "@/modules/orders/constants";

// ─── Types ───────────────────────────────────────────────────────────────────

interface OrdersTableProps {
  initialOrders: Order[];
  initialHasMore: boolean;
  initialNextCursor: string | null;
  filters: Record<string, string | undefined>;
  returnToUrl: string;
  sessionUserId: number;
  viewSearch: boolean;
  viewOrderDelivery: boolean;
  viewOrderStatus: boolean;
  viewPaymentStatus: boolean;
  viewOrderType: boolean;
  viewOrderSLA: boolean;
  viewDispatchNote: boolean;
  viewCreateBy: boolean;
  viewDeliveryPerson: boolean;
  viewCreateAt: boolean;
  canReceiptOrder: boolean;
}

interface OrderRowProps {
  order: Order;
  returnToUrl: string;
  sessionUserId: number;
  viewSearch: boolean;
  viewOrderDelivery: boolean;
  viewOrderStatus: boolean;
  viewPaymentStatus: boolean;
  viewOrderType: boolean;
  viewOrderSLA: boolean;
  viewDispatchNote: boolean;
  viewCreateBy: boolean;
  viewDeliveryPerson: boolean;
  viewCreateAt: boolean;
  canReceiptOrder: boolean;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PAGE_LIMIT = ORDER_LIST_PAGE_SIZE;

// ─── Memoized Row Component ───────────────────────────────────────────────────

const OrderRow = React.memo(function OrderRow({
  order,
  returnToUrl,
  sessionUserId,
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
  canReceiptOrder,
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
            >
              {order.orderCode}
            </Link>
            {/* hiển thị nút nhận khi đơn hàng chưa có tài xế và đơn chưa được giao */}
            {canReceiptOrder && order.orderStatus !== OrderStatus.CANCELLED && order.orderStatus !== OrderStatus.DELIVERED ? (
              !order.deliveryPerson ? (
                <ReceiptOrder
                  orderId={order.id}
                  userId={sessionUserId}
                  version={order.version}
                />
              ) : order.deliveryPerson?.id === sessionUserId ? (
                <UnReciptOrder orderId={order.id} version={order.version} />
              ) : null
            ) : null}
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
  sessionUserId,
  viewSearch,
  viewOrderDelivery,
  viewOrderStatus,
  viewPaymentStatus,
  viewOrderType,
  viewOrderSLA,
  viewDispatchNote,
  viewCreateBy,
  viewDeliveryPerson,
  viewCreateAt,
  canReceiptOrder,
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
  ]);

  // Stable state ref để IntersectionObserver không bị hủy và tạo mới liên tục
  const stateRef = useRef({
    hasMore,
    nextCursor,
    isLoadingMore,
    loadError,
    filters,
    initialOrders,
  });

  useEffect(() => {
    stateRef.current = {
      hasMore,
      nextCursor,
      isLoadingMore,
      loadError,
      filters,
      initialOrders,
    };
  }, [filters, hasMore, isLoadingMore, loadError, nextCursor, initialOrders]);

  const sentinelRef = useRef<HTMLDivElement>(null);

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
      setOrders((current) => mergeOrderListUpdates(current, data.changedIds ?? ids, updates, stateRef.current.hasMore));
    } else {
      stateRef.current = { ...stateRef.current, hasMore: data.hasMore, nextCursor: data.nextCursor };
      setOrders(updates);
      setHasMore(data.hasMore);
      setNextCursor(data.nextCursor);
    }
  }), [enqueue, filters, initialOrders]);

  const { isPending } = useRealtimeRefresh({
    debounceMs: 1_000, minIntervalMs: 5_000, onRefresh: refreshOrders,
  });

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
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          void loadMore();
        }
      },
      {
        rootMargin: "0px 0px 800px 0px",
        threshold: 0,
      }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMore, hasMore, nextCursor, orders.length]);

  const showLoading = isPending || isLoadingMore || isPendingTransition;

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
                sessionUserId={sessionUserId}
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
                canReceiptOrder={canReceiptOrder}
              />
            ))}
          </tbody>
        </table>
      </div>

      {/* Sentinel — theo dõi điểm cuối danh sách */}
      <div ref={sentinelRef} style={{ height: "1px" }} aria-hidden="true" />

      {/* Loading indicator với kích thước ổn định, tránh giật Layout Shift */}
      <div
        style={{
          textAlign: "center",
          padding: "0.5rem",
          fontSize: "0.85rem",
          color: "var(--color-muted)",
          minHeight: "32px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          opacity: showLoading ? 1 : 0,
          transition: "opacity 0.2s ease",
          pointerEvents: "none",
        }}
      >
        <span>Đang tải thêm đơn hàng…</span>
      </div>

      {loadError && (
        <div
          role="alert"
          style={{ textAlign: "center", padding: "1rem", color: "var(--color-danger)" }}
        >
          <p>Không thể tải thêm đơn hàng.</p>
          <button
            type="button"
            className={styles.loadRetryBtn}
            onClick={() => void loadMore(true)}
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Thông báo hết dữ liệu */}
      {!hasMore && orders.length > 0 && (
        <div
          style={{
            textAlign: "center",
            padding: "1rem",
            color: "var(--color-muted)",
            fontSize: "0.85rem",
            opacity: 0.6,
          }}
        >
          Đã hiển thị tất cả {orders.length} đơn hàng
        </div>
      )}
    </>
  );
}
