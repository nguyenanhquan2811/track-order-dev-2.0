"use client";

// OrdersTable — cursor pagination. Each load reads exactly one page and appends.

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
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
import { OrderStatus, PaymentStatus, OrderType, OrderDelivery } from "@/modules/orders/types";

// ─── Types ───────────────────────────────────────────────────────────────────

type Order = {
  id: number;
  version: number;
  orderCode: string;
  customerName: string;
  deliveryAddress: string | null;
  orderType: OrderType;
  orderDelivery: OrderDelivery;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  slaDeadline: Date | null;
  createdAt: Date;
  createdBy: { id: number; name: string; phone_number: string };
  deliveryPerson: { id: number; name: string; phone_number: string } | null;
};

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
  viewCreateBy: boolean;
  viewDeliveryPerson: boolean;
  viewCreateAt: boolean;
  canReceiptOrder: boolean;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PAGE_LIMIT = 50;

// ─── Component ────────────────────────────────────────────────────────────────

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
  viewCreateBy,
  viewDeliveryPerson,
  viewCreateAt,
  canReceiptOrder,
}: OrdersTableProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [additionalOrders, setAdditionalOrders] = useState<Order[]>([]);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const orders = useMemo(() => {
    const firstPageIds = new Set(initialOrders.map((order) => order.id));
    return [...initialOrders, ...additionalOrders.filter((order) => !firstPageIds.has(order.id))];
  }, [additionalOrders, initialOrders]);

  // Debounce 1000ms để tránh refresh liên tục khi nhận nhiều event realtime
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const handler = () => {
      clearTimeout(timer);
      timer = setTimeout(() => startTransition(() => router.refresh()), 1000);
    };
    window.addEventListener('order_realtime_refresh', handler);
    return () => {
      window.removeEventListener('order_realtime_refresh', handler);
      clearTimeout(timer);
    };
  }, [router]);

  // Sentinel element cho IntersectionObserver
  const sentinelRef = useRef<HTMLDivElement>(null);

  async function loadMore() {
    if (isLoadingMore || !hasMore || !nextCursor) return;
    setIsLoadingMore(true);
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, val]) => {
      if (val && !["limit", "skip", "cursor", "take"].includes(key)) params.set(key, val);
    });
    params.set("cursor", nextCursor);
    params.set("take", String(PAGE_LIMIT));

    try {
      const response = await fetch(`/api/orders?${params.toString()}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const page = await response.json() as {
        orders: Array<Order & { createdAt: string; slaDeadline: string | null }>;
        hasMore: boolean;
        nextCursor: string | null;
      };
      const normalized = page.orders.map((order) => ({
        ...order,
        createdAt: new Date(order.createdAt),
        slaDeadline: order.slaDeadline ? new Date(order.slaDeadline) : null,
      }));
      setAdditionalOrders((current) => {
        const ids = new Set(current.map((order) => order.id));
        return [...current, ...normalized.filter((order) => !ids.has(order.id))];
      });
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor);
    } finally {
      setIsLoadingMore(false);
    }
  }

  // IntersectionObserver — theo dõi sentinel ở cuối bảng
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          loadMore();
        }
      },
      {
        rootMargin: "0px 0px 200px 0px",
        threshold: 0,
      }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, isLoadingMore, nextCursor]);

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <>
      {/* Overlay mờ khi đang load thêm — không block UI */}
      {(isPending || isLoadingMore) && (
        <div
          style={{
            position: "sticky",
            top: 0,
            zIndex: 10,
            textAlign: "center",
            padding: "0.4rem",
            fontSize: "0.8rem",
            color: "var(--color-muted)",
            background: "var(--color-bg, var(--color-surface))",
            opacity: 0.85,
          }}
        >
          Đang tải thêm đơn hàng…
        </div>
      )}

      <div className={styles.tableContainer} style={isPending || isLoadingMore ? { opacity: 0.7 } : {}}>
        <table className={styles.table}>
          <thead>
            <tr>
              {viewSearch && <th>Số BH</th>}
              {viewSearch && <th>Khách hàng</th>}
              {viewOrderStatus && <th>Trạng thái đơn</th>}
              {viewDeliveryPerson && <th>Người giao</th>}
              {viewOrderSLA && <th>Hạn SLA</th>}

              {viewOrderType && <th>Loại đơn</th>}
              {viewOrderDelivery && <th>Nhận hàng</th>}
              {viewPaymentStatus && <th>Thanh toán</th>}
              {viewCreateBy && <th>Người tạo</th>}
              {viewCreateAt && <th>Ngày tạo</th>}

            </tr>
          </thead>
          <tbody>
            {orders.map((order) => {
              const sla = order.slaDeadline
                ? getSlaIndicator(order.slaDeadline, order.orderStatus)
                : null;
              return (
                <tr
                  key={order.id}
                  style={order.orderStatus === "DELIVERED" ? { backgroundColor: STATUS_COLORS[order.orderStatus] } : {}}
                >
                  {/* Số chứng từ */}
                  {viewSearch && (
                    <td>
                      <div className={styles.orderCodeCell}>
                        <Link
                          href={`/orders/${order.id}?returnTo=${returnToUrl}`}
                          className={styles.orderLink}
                          prefetch={false}
                        >
                          {order.orderCode}
                        </Link>
                        {/* hiển thị nút nhận khi đơn hàng chưa có tài xế */}
                        {canReceiptOrder
                          ? (!order.deliveryPerson
                            ? (<ReceiptOrder
                              orderId={order.id}
                              userId={sessionUserId}
                              version={order.version}
                            />)
                            : order.deliveryPerson?.id === sessionUserId && order.orderStatus !== OrderStatus.DELIVERED &&
                            (<UnReciptOrder
                              orderId={order.id}
                              version={order.version}
                            />)
                          )
                          : null}
                      </div>
                    </td>
                  )}

                  {/* Khách hàng */}
                  {viewSearch && (
                    <td style={{ fontWeight: "400", width: "34%" }}>
                      {order.customerName}
                      <br />
                      Địa chỉ: {order.deliveryAddress ?? "chưa có"}
                    </td>
                  )}

                  {/* Trạng thái đơn */}
                  {viewOrderStatus && (
                    <td>
                      <span
                        className={styles.badge}
                        style={{
                          backgroundColor: STATUS_COLORS[order.orderStatus],
                          color: "var(--color-text)",
                          // color: STATUS_TEXT_COLORS[order.orderStatus],
                          border: `6px solid ${STATUS_COLORS[order.orderStatus]}`,
                        }}
                      >
                        {STATUS_LABELS[order.orderStatus]}
                      </span>
                    </td>
                  )}

                  {/* Người giao */}
                  {viewDeliveryPerson && (
                    <td style={{ fontSize: "0.85rem" }}>
                      {order.deliveryPerson ? (
                        <span style={{ color: "var(--color-text)" }}>
                          {order.deliveryPerson?.name}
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
                    <td>
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.15rem" }}>
                        <span style={{ fontSize: "0.85rem" }}>
                          {order.slaDeadline ? formatDateTime(order.slaDeadline) : "—"}
                        </span>
                        <span
                          style={{
                            fontSize: "0.75rem",
                            color: sla?.color,
                            fontWeight: sla?.fontWeight,
                          }}
                        >
                          {sla?.text}
                        </span>
                      </div>
                    </td>
                  )}

                  {/* Loại đơn */}
                  {viewOrderType && (
                    <td>
                      <span className={styles.badge}>
                        {ORDER_TYPE_LABELS[order.orderType]}
                      </span>
                    </td>
                  )}

                  {/* Phương thức nhận hàng */}
                  {viewOrderDelivery && (
                    <td>{ORDER_DELIVERY_LABELS[order.orderDelivery]}</td>
                  )}

                  {/* Thanh toán */}
                  {viewPaymentStatus && (
                    <td
                      style={{
                        color: order.paymentStatus === PaymentStatus.PAID || order.paymentStatus === PaymentStatus.CASH
                          ? "var(--color-text)"
                          : PAYMENT_COLORS[order.paymentStatus],
                        // backgroundColor: order.paymentStatus === PaymentStatus.PAID || order.paymentStatus === PaymentStatus.CASH
                        //   ? PAYMENT_COLORS[order.paymentStatus]
                        //   : "#efff43ff",
                      }}
                    >
                      {PAYMENT_LABELS[order.paymentStatus]}
                    </td>
                  )}

                  {/* Người tạo */}
                  {viewCreateBy && (
                    <td style={{ fontSize: "0.85rem", color: "var(--color-text)" }}>
                      {order.createdBy.name}
                    </td>
                  )}

                  {/* Ngày tạo */}
                  {viewCreateAt && (
                    <td style={{ fontSize: "0.85rem" }}>
                      {formatDateTime(order.createdAt)}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Sentinel — IntersectionObserver theo dõi element này để trigger loadMore */}
      <div ref={sentinelRef} style={{ height: "1px" }} aria-hidden="true" />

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
