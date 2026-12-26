"use client";

// OrdersTable — cursor pagination, dynamic role-based columns, saved column prefs, and sticky order code.

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import Link from "next/link";
import { Building2, Clock, Scissors, StickyNote } from "lucide-react";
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
import { COMPLAINT_RESOLUTION_SHORT_LABELS } from "@/modules/complaints/domain/labels";
import type { OrderListItem as Order, SerializedOrderListItem } from "@/modules/orders/types";
import {
  deserializeOrderListItem,
  mergeOrderListUpdates,
} from "@/modules/orders/client/orderListUpdates";
import { saveOrdersTablePreferenceAction } from "@/modules/orders/actions";
import {
  areOrderTablePreferencesEqual,
  getOrderColumnDef,
  isDefaultOrderTablePreference,
  resolveVisibleOrderColumns,
  type OrderColumnKey,
  type OrderTablePreferenceValue,
} from "@/modules/orders/tableColumns";
import { useRealtimeRefresh } from "@/shared/hooks/useRealtimeRefresh";
import { useInfiniteScrollTrigger } from "@/shared/hooks/useInfiniteScrollTrigger";
import { InfiniteScrollFooter } from "@/shared/components/InfiniteScrollFooter";
import { ActionFeedback, type ActionFeedbackValue } from "@/shared/components/ActionFeedback";
import { ORDER_LIST_PAGE_SIZE } from "@/modules/orders/constants";
import {
  consumeRouteState,
  normalizeScrollKey,
  peekPendingRestore,
  saveRouteScroll,
  saveRouteState,
} from "@/shared/components/navigation/scrollMemory";
import { OrderColumnsPanel } from "./OrderColumnsPanel";

// ─── Types ───────────────────────────────────────────────────────────────────

interface OrdersTableProps {
  initialOrders: Order[];
  initialHasMore: boolean;
  initialNextCursor: string | null;
  filters: Record<string, string | undefined>;
  returnToUrl: string;
  allowedColumns: readonly OrderColumnKey[];
  canViewDeliveryAddress: boolean;
  initialPreference: OrderTablePreferenceValue;
}

interface OrderRowProps {
  order: Order;
  returnToUrl: string;
  onOpenOrder: (orderId: number) => void;
  visibleColumns: readonly OrderColumnKey[];
  canViewDeliveryAddress: boolean;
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

const COLUMN_CLASS_BY_KEY: Readonly<Record<OrderColumnKey, string>> = {
  orderCode: styles.colOrderCode,
  customer: styles.colCustomer,
  orderStatus: styles.colStatus,
  deliveryPerson: styles.colDeliveryPerson,
  slaDeadline: styles.colSla,
  cutOrderText: styles.colCutOrderText,
  requestedSlaText: styles.colRequestedSla,
  supplier: styles.colSupplier,
  salesNote: styles.colSalesNote,
  dispatchNote: styles.colDispatchNote,
  procurementNote: styles.colProcurementNote,
  orderType: styles.colType,
  orderDelivery: styles.colDelivery,
  paymentStatus: styles.colPayment,
  createdBy: styles.colCreator,
  createdAt: styles.colCreatedAt,
};

// ─── Cell Renderer ────────────────────────────────────────────────────────────

function renderOrderCell(
  columnKey: OrderColumnKey,
  order: Order,
  returnToUrl: string,
  onOpenOrder: (orderId: number) => void,
  canViewDeliveryAddress: boolean,
): React.ReactNode {
  const production = order.latestProductionCase;
  const isClosedProduction = Boolean(production?.closedAt);

  switch (columnKey) {
    case "orderCode":
      return (
        <td key={columnKey} className={`${styles.colOrderCode} ${styles.stickyOrderCodeCell}`}>
          <div className={styles.orderCodeCell}>
            <Link
              href={`/orders/${order.id}?returnTo=${returnToUrl}`}
              className={styles.orderLink}
              prefetch={false}
              onClick={() => onOpenOrder(order.id)}
            >
              {order.orderCode}
            </Link>
            {order.parentOrderId != null && order.sourceComplaint && (
              <span
                style={{
                  marginLeft: 6,
                  padding: "1px 6px",
                  borderRadius: 999,
                  background: "#fef3c7",
                  color: "#92400e",
                  border: "1px solid #fde68a",
                  fontSize: "0.7rem",
                  fontWeight: 700,
                }}
              >
                {order.sourceComplaint.resolution
                  ? COMPLAINT_RESOLUTION_SHORT_LABELS[order.sourceComplaint.resolution]
                  : "KN"} · {order.sourceComplaint.code}
              </span>
            )}
          </div>
        </td>
      );

    case "customer":
      return (
        <td key={columnKey} className={styles.colCustomer} style={{ wordBreak: "break-word" }}>
          <div className={styles.customerName}>{order.customerName}</div>
          {canViewDeliveryAddress && (
            <div className={styles.customerAddress}>
              {order.deliveryAddress ? `Đ/c: ${order.deliveryAddress}` : "Chưa có địa chỉ"}
            </div>
          )}
        </td>
      );

    case "orderStatus":
      return (
        <td key={columnKey} className={styles.colStatus}>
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
      );

    case "deliveryPerson":
      return (
        <td key={columnKey} className={styles.colDeliveryPerson} style={{ fontSize: "0.85rem" }}>
          {order.deliveryPerson ? (
            <span style={{ color: "var(--color-text)" }}>{order.deliveryPerson.name}</span>
          ) : (
            <span className={styles.emptyNote}>chưa gán đơn</span>
          )}
        </td>
      );

    case "slaDeadline": {
      const sla = order.slaDeadline
        ? getSlaIndicator(order.slaDeadline, order.orderStatus)
        : null;
      return (
        <td key={columnKey} className={styles.colSla}>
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
      );
    }

    case "cutOrderText":
      return (
        <td key={columnKey} className={styles.colCutOrderText}>
          {production?.cutOrderText ? (
            <div
              className={`${styles.productionCellStack} ${
                isClosedProduction ? styles.productionClosed : ""
              }`}
            >
              <div className={styles.cutOrderCard} title={production.cutOrderText}>
                <Scissors size={13} className={styles.cutOrderIcon} aria-hidden="true" />
                <span className={styles.dispatchNoteText}>{production.cutOrderText}</span>
              </div>
              {isClosedProduction && <span className={styles.closedCycleHint}>Đợt cũ (đã đóng)</span>}
            </div>
          ) : (
            <span className={styles.emptyNote}>—</span>
          )}
        </td>
      );

    case "requestedSlaText":
      return (
        <td key={columnKey} className={styles.colRequestedSla}>
          {production?.requestedSlaText ? (
            <div
              className={`${styles.productionCellStack} ${
                isClosedProduction ? styles.productionClosed : ""
              }`}
            >
              <div className={styles.requestedSlaWrap} title={production.requestedSlaText}>
                <Clock size={12} className={styles.requestedSlaIcon} aria-hidden="true" />
                <span className={styles.dispatchNoteText}>{production.requestedSlaText}</span>
              </div>
              {isClosedProduction && <span className={styles.closedCycleHint}>Đợt cũ (đã đóng)</span>}
            </div>
          ) : (
            <span className={styles.emptyNote}>—</span>
          )}
        </td>
      );

    case "supplier":
      return (
        <td key={columnKey} className={styles.colSupplier}>
          {production?.supplierName ? (
            <div
              className={`${styles.productionCellStack} ${
                isClosedProduction ? styles.productionClosed : ""
              }`}
            >
              <div className={styles.supplierChip} title={production.supplierName}>
                <Building2 size={12} className={styles.supplierIcon} aria-hidden="true" />
                <span className={styles.supplierText}>{production.supplierName}</span>
              </div>
              {isClosedProduction && <span className={styles.closedCycleHint}>Đợt cũ (đã đóng)</span>}
            </div>
          ) : (
            <span className={styles.emptyNote}>—</span>
          )}
        </td>
      );

    case "salesNote":
      return (
        <td key={columnKey} className={styles.colSalesNote}>
          {order.salesNote ? (
            <div className={`${styles.dispatchNoteCard} ${styles.salesNoteCard}`} title={order.salesNote}>
              <StickyNote size={13} className={styles.salesNoteIcon} aria-hidden="true" />
              <span className={styles.dispatchNoteText}>{order.salesNote}</span>
            </div>
          ) : (
            <span className={styles.emptyNote}>—</span>
          )}
        </td>
      );

    case "dispatchNote":
      return (
        <td key={columnKey} className={styles.colDispatchNote}>
          {order.dispatchNote ? (
            <div
              className={`${styles.dispatchNoteCard} ${styles.dispatchNoteVariant}`}
              title={order.dispatchNote}
            >
              <StickyNote size={13} className={styles.dispatchNoteAccentIcon} aria-hidden="true" />
              <span className={styles.dispatchNoteText}>{order.dispatchNote}</span>
            </div>
          ) : (
            <span className={styles.emptyNote}>—</span>
          )}
        </td>
      );

    case "procurementNote":
      return (
        <td key={columnKey} className={styles.colProcurementNote}>
          {order.procurementNote ? (
            <div
              className={`${styles.dispatchNoteCard} ${styles.procurementNoteCard}`}
              title={order.procurementNote}
            >
              <StickyNote size={13} className={styles.procurementNoteIcon} aria-hidden="true" />
              <span className={styles.dispatchNoteText}>{order.procurementNote}</span>
            </div>
          ) : (
            <span className={styles.emptyNote}>—</span>
          )}
        </td>
      );

    case "orderType":
      return (
        <td key={columnKey} className={styles.colType}>
          <span className={styles.badge}>{ORDER_TYPE_LABELS[order.orderType]}</span>
        </td>
      );

    case "orderDelivery":
      return (
        <td key={columnKey} className={styles.colDelivery}>
          {order.orderDelivery ? (
            ORDER_DELIVERY_LABELS[order.orderDelivery]
          ) : (
            <span className={styles.emptyNote}>—</span>
          )}
        </td>
      );

    case "paymentStatus":
      if (order.parentOrderId != null) {
        return (
          <td key={columnKey} className={styles.colPayment}>
            <span className={styles.emptyNote}>—</span>
          </td>
        );
      }
      return (
        <td
          key={columnKey}
          className={styles.colPayment}
          style={
            order.paymentStatus
              ? {
                  color:
                    order.paymentStatus === PaymentStatus.PAID ||
                    order.paymentStatus === PaymentStatus.CASH
                      ? "var(--color-text)"
                      : PAYMENT_COLORS[order.paymentStatus],
                }
              : undefined
          }
        >
          {order.paymentStatus ? (
            PAYMENT_LABELS[order.paymentStatus]
          ) : (
            <span className={styles.emptyNote}>—</span>
          )}
        </td>
      );

    case "createdBy":
      return (
        <td key={columnKey} className={styles.colCreator} style={{ fontSize: "0.85rem", color: "var(--color-text)" }}>
          {order.createdBy ? order.createdBy.name : <span className={styles.emptyNote}>—</span>}
        </td>
      );

    case "createdAt":
      return (
        <td key={columnKey} className={styles.colCreatedAt} style={{ fontSize: "0.85rem" }}>
          {formatDateTime(order.createdAt)}
        </td>
      );
  }
}

// ─── Memoized Row Component ───────────────────────────────────────────────────

const OrderRow = React.memo(function OrderRow({
  order,
  returnToUrl,
  onOpenOrder,
  visibleColumns,
  canViewDeliveryAddress,
}: OrderRowProps) {
  const isDelivered = order.orderStatus === "DELIVERED";
  return (
    <tr className={isDelivered ? styles.deliveredRow : undefined}>
      {visibleColumns.map((columnKey) =>
        renderOrderCell(columnKey, order, returnToUrl, onOpenOrder, canViewDeliveryAddress),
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
  allowedColumns,
  canViewDeliveryAddress,
  initialPreference,
}: OrdersTableProps) {
  const [isPendingTransition, startTransition] = useTransition();
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [sourceOrders, setSourceOrders] = useState(initialOrders);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);

  // Column customization state: preview draft trực tiếp, commit chỉ khi bấm "Lưu"
  const [savedPreference, setSavedPreference] = useState<OrderTablePreferenceValue>(initialPreference);
  const [draftPreference, setDraftPreference] = useState<OrderTablePreferenceValue>(initialPreference);
  const [isColumnsPanelOpen, setIsColumnsPanelOpen] = useState(false);
  const [isSavingColumns, setIsSavingColumns] = useState(false);
  const [saveColumnsError, setSaveColumnsError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedbackValue>(null);

  if (sourceOrders !== initialOrders) {
    setSourceOrders(initialOrders);
    setOrders(initialOrders);
    setNextCursor(initialNextCursor);
    setHasMore(initialHasMore);
  }

  const activePreference = isColumnsPanelOpen ? draftPreference : savedPreference;
  const isDraftDirty = useMemo(
    () => !areOrderTablePreferencesEqual(allowedColumns, draftPreference, savedPreference),
    [allowedColumns, draftPreference, savedPreference],
  );
  const isSavedCustomized = useMemo(
    () => !isDefaultOrderTablePreference(allowedColumns, savedPreference),
    [allowedColumns, savedPreference],
  );
  const visibleColumns = useMemo(
    () => resolveVisibleOrderColumns(allowedColumns, activePreference),
    [activePreference, allowedColumns],
  );

  const handleOpenColumnsPanel = useCallback(() => {
    setDraftPreference(savedPreference);
    setSaveColumnsError(null);
    setIsColumnsPanelOpen(true);
  }, [savedPreference]);

  const handleCancelColumnsPanel = useCallback(() => {
    setDraftPreference(savedPreference);
    setSaveColumnsError(null);
    setIsColumnsPanelOpen(false);
  }, [savedPreference]);

  const handleSaveColumns = useCallback(async () => {
    if (isSavingColumns || !isDraftDirty) return;
    setIsSavingColumns(true);
    setSaveColumnsError(null);
    try {
      const result = await saveOrdersTablePreferenceAction({
        hiddenColumns: draftPreference.hiddenColumns,
        columnOrder: draftPreference.columnOrder,
      });
      if (!result.success) {
        setSaveColumnsError(result.error.message);
        return;
      }
      setSavedPreference(result.data);
      setDraftPreference(result.data);
      setIsColumnsPanelOpen(false);
      setFeedback({ type: "success", text: result.message });
    } catch {
      setSaveColumnsError("Không thể lưu cài đặt cột. Vui lòng thử lại.");
    } finally {
      setIsSavingColumns(false);
    }
  }, [draftPreference, isDraftDirty, isSavingColumns]);

  // Serialize pagination and event reconciliation so older responses cannot resurrect rows.
  const requests = useRef<Promise<void>>(Promise.resolve());
  const enqueue = useCallback((task: () => Promise<void>) => {
    const next = requests.current.catch(() => undefined).then(task);
    requests.current = next;
    return next;
  }, []);

  // Tính tổng min-width động từ danh sách cột đang hiển thị
  const tableMinWidthStyles = useMemo(() => {
    let desktopWidth = 0;
    let mobileWidth = 0;
    for (const key of visibleColumns) {
      const def = getOrderColumnDef(key);
      desktopWidth += def.desktopWidth;
      mobileWidth += def.mobileWidth;
    }
    return {
      "--table-desktop-min-width": `${desktopWidth}px`,
      "--table-mobile-min-width": `${mobileWidth}px`,
    } as React.CSSProperties;
  }, [visibleColumns]);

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
      slaDeadline:
        item.slaDeadline instanceof Date ? item.slaDeadline.toISOString() : String(item.slaDeadline),
      latestProductionCase: item.latestProductionCase
        ? {
            ...item.latestProductionCase,
            closedAt: item.latestProductionCase.closedAt
              ? item.latestProductionCase.closedAt instanceof Date
                ? item.latestProductionCase.closedAt.toISOString()
                : String(item.latestProductionCase.closedAt)
              : null,
          }
        : null,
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

  const refreshOrders = useCallback(
    (ids: number[] | null) =>
      enqueue(async () => {
        const source = initialOrders;
        const params = new URLSearchParams();
        Object.entries(filters).forEach(([key, value]) => {
          if (value && !["cursor", "take", "limit", "skip", "ids"].includes(key)) {
            params.set(key, value);
          }
        });
        if (ids) params.set("ids", ids.join(","));
        else params.set("take", String(PAGE_LIMIT));
        const response = await fetch(`/api/orders?${params}`, { cache: "no-store" });
        const payload = (await response.json()) as {
          success: boolean;
          data?: {
            orders: SerializedOrderListItem[];
            changedIds?: number[];
            hasMore: boolean;
            nextCursor: string | null;
          };
        };
        if (!response.ok || !payload.success || !payload.data) {
          throw new Error("Order reconciliation failed");
        }
        if (stateRef.current.initialOrders !== source) return;
        const data = payload.data;
        const updates = data.orders.map(deserializeOrderListItem);
        if (ids) {
          setOrders((current) =>
            mergeOrderListUpdates(
              current,
              data.changedIds ?? ids,
              updates,
              stateRef.current.hasMore,
              filters.sort === "oldest",
            ),
          );
        } else {
          stateRef.current = {
            ...stateRef.current,
            hasMore: data.hasMore,
            nextCursor: data.nextCursor,
          };
          setOrders(updates);
          setHasMore(data.hasMore);
          setNextCursor(data.nextCursor);
        }
      }),
    [enqueue, filters, initialOrders],
  );

  useRealtimeRefresh({
    debounceMs: 1_000,
    minIntervalMs: 5_000,
    onRefresh: refreshOrders,
  });

  // Sau khi khôi phục snapshot, âm thầm làm mới đúng đơn vừa mở để cập nhật thay đổi mới nhất
  useEffect(() => {
    const focusedOrderId = pendingRefreshOrderIdRef.current;
    if (!focusedOrderId) return;
    pendingRefreshOrderIdRef.current = null;
    void refreshOrders([focusedOrderId]).catch(() => undefined);
  }, [refreshOrders]);

  const loadMore = useCallback(
    async (retry = false) => {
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
            if (val && !["limit", "skip", "cursor", "take", "ids"].includes(key)) {
              params.set(key, val);
            }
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

          stateRef.current = {
            ...stateRef.current,
            hasMore: page.hasMore,
            nextCursor: page.nextCursor,
          };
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
    },
    [enqueue],
  );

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
      <div className={styles.tableToolbar}>
        <div className={styles.tableToolbarSummary}>
          <span className={styles.columnCountText}>
            Đang hiện <strong>{visibleColumns.length}</strong>/{allowedColumns.length} cột
          </span>
          {isColumnsPanelOpen && isDraftDirty ? (
            <span className={styles.previewBadge}>Đang xem trước · Chưa lưu</span>
          ) : isSavedCustomized ? (
            <span className={styles.customizedBadge}>Đã tùy chỉnh</span>
          ) : null}
        </div>

        <OrderColumnsPanel
          open={isColumnsPanelOpen}
          allowedColumns={allowedColumns}
          savedPreference={savedPreference}
          draftPreference={draftPreference}
          isDirty={isDraftDirty}
          isSaving={isSavingColumns}
          saveError={saveColumnsError}
          onOpen={handleOpenColumnsPanel}
          onCancel={handleCancelColumnsPanel}
          onDraftChange={setDraftPreference}
          onSave={() => void handleSaveColumns()}
        />
      </div>

      {orders.length === 0 && (
        <p role="status" className={styles.emptyTableStatus}>
          Không tìm thấy đơn hàng nào phù hợp bộ lọc.
        </p>
      )}
      <div className={styles.tableContainer}>
        <table className={styles.table} style={tableMinWidthStyles}>
          <thead>
            <tr>
              {visibleColumns.map((columnKey) => {
                const def = getOrderColumnDef(columnKey);
                const isOrderCode = columnKey === "orderCode";
                return (
                  <th
                    key={columnKey}
                    className={`${COLUMN_CLASS_BY_KEY[columnKey]} ${
                      isOrderCode ? styles.stickyOrderCodeHeader : ""
                    }`}
                  >
                    {def.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <OrderRow
                key={order.id}
                order={order}
                returnToUrl={returnToUrl}
                onOpenOrder={handleOpenOrder}
                visibleColumns={visibleColumns}
                canViewDeliveryAddress={canViewDeliveryAddress}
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

      <ActionFeedback value={feedback} onClose={() => setFeedback(null)} />
    </>
  );
}
