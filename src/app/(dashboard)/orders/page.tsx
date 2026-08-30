// page danh sach don hang

import { hasPermission } from "@/permissions/guards";
import { PERMISSIONS } from "@/permissions/registry";
import { requirePermissionV2 } from "@/modules/authz";
import { getOrderList } from "@/modules/orders/queries";
import Link from "next/link";
import styles from "./page.module.css";
import { Search, Filter, RotateCcw, PlusCircle, Package, Inbox } from "lucide-react";
import { RefreshButton } from "@/shared/components/RefreshButton";
import { ScrollToTopButton } from "@/shared/components/ScrollToTopButton";
import OrdersTable from "./OrdersTable";
import {
  STATUS_LABELS,
  PAYMENT_LABELS,
  ORDER_TYPE_LABELS,
  TASK_STATUS_LABELS,
  SLA_STATUS_LABELS,
  ORDER_DELIVERY_LABELS,
} from "@/modules/orders/transitions";

// Helper build URL cho các Quick Filter Tabs
function buildFilterUrl(currentParams: Record<string, string | undefined>, key: string, value?: string) {
  const search = new URLSearchParams();
  Object.entries(currentParams).forEach(([k, v]) => {
    if (v && k !== key && !["skip", "limit", "cursor", "take"].includes(k)) {
      search.set(k, String(v));
    }
  });
  if (value) {
    search.set(key, value);
  }
  const q = search.toString();
  return q ? `/orders?${q}` : `/orders`;
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const actor = await requirePermissionV2(PERMISSIONS.ORDER.VIEW);

  const params = await searchParams;

  // Lấy thông tin filter từ URL query params
  const currentQueryString = new URLSearchParams(params as Record<string, string>).toString();
  const returnToUrl = encodeURIComponent(currentQueryString ? `/orders?${currentQueryString}` : "/orders");

  // 2. Gọi query lấy danh sách đơn hàng đã phân quyền dữ liệu
  const orderListResult = await getOrderList(actor, {
    ...params,
    take: 100,
  });
  const { orders, hasMore, nextCursor } = orderListResult.success
    ? orderListResult.data
    : { orders: [], hasMore: false, nextCursor: null };

  const hasViewEntir = hasPermission(actor.permissions, PERMISSIONS.ORDER.VIEW_ENTIRE);
  const hasCreate = hasPermission(actor.permissions, PERMISSIONS.ORDER.CREATE);
  const hasUpdateInfor = hasPermission(actor.permissions, PERMISSIONS.ORDER.UPDATE_INFOR);
  const hasUpdateStatus = hasPermission(actor.permissions, PERMISSIONS.ORDER.UPDATE_STATUS);
  const hasViewPayment = hasPermission(actor.permissions, PERMISSIONS.PAYMENT.VIEW);

  // Check permissions hiển thị các thông tin liên quan
  const viewSearch = true;
  const viewOrderDelivery = hasViewEntir || hasCreate;
  const viewOrderStatus = hasViewEntir || hasCreate || hasUpdateStatus;
  const viewPaymentStatus = hasViewEntir || hasViewPayment;
  const viewOrderType = true;
  const viewOrderSLA = true;
  const viewCreateBy = hasViewEntir;
  const viewDeliveryPerson = hasCreate || hasUpdateInfor || hasViewEntir;
  const viewCreateAt = hasViewEntir || hasCreate;

  // Text mô tả theo quyền sở hữu
  const ownByMe =
    params.ownByMe === "own"
      ? "của tôi"
      : params.ownByMe === "notassigned"
        ? "chưa phân công"
        : "toàn hệ thống";

  return (
    <section className={styles.container}>
      {!orderListResult.success && (
        <p role="alert" className={styles.description}>{orderListResult.error.message}</p>
      )}
      {/* Tải lại dữ liệu khi có thay đổi */}
      <RefreshButton />

      {/* Header Section */}
      <div className={styles.headerCard}>
        <div className={styles.headerTitleGroup}>
          <h1 className={styles.title}>
            <Package size={24} className={styles.titleIcon} />
            {params.taskStatus === "action_needed"
              ? `Đơn cần thao tác (${ownByMe})`
              : params.taskStatus === "completed"
                ? `Đơn đã hoàn thành (${ownByMe})`
                : params.taskStatus === "unpaid"
                  ? `Đơn chưa thanh toán (${ownByMe})`
                  : params.taskStatus === "paid"
                    ? `Đơn đã thanh toán (${ownByMe})`
                    : `Quản lý Đơn hàng (${ownByMe})`}
          </h1>
          <p className={styles.description}>
            Theo dõi danh sách đơn hàng, tiến độ xử lý, trạng thái thanh toán và hạn SLA.
          </p>
        </div>

        {hasCreate && (
          <Link href="/orders/create" className={styles.createBtn} prefetch={false}>
            <PlusCircle size={18} />
            Tạo đơn mới
          </Link>
        )}
      </div>

      {/* Filter Card */}
      <div id="orders-filter-card" className={styles.filterCard}>
        {/* Quick Filter Tabs (Sở hữu & Nhóm đơn) */}
        <div className={styles.quickTabsContainer}>
          {/* Tabs theo Sở hữu */}
          <div className={styles.tabGroupWrapper}>
            <span className={styles.tabLabel}>Sở hữu:</span>
            <div className={styles.tabsGroup}>
              <Link
                href={buildFilterUrl(params, "ownByMe", undefined)}
                className={`${styles.tabBtn} ${!params.ownByMe ? styles.activeTab : ""}`}
                prefetch={false}
              >
                Tất cả
              </Link>
              <Link
                href={buildFilterUrl(params, "ownByMe", "own")}
                className={`${styles.tabBtn} ${params.ownByMe === "own" ? styles.activeTab : ""}`}
                prefetch={false}
              >
                Của tôi
              </Link>
              <Link
                href={buildFilterUrl(params, "ownByMe", "notassigned")}
                className={`${styles.tabBtn} ${params.ownByMe === "notassigned" ? styles.activeTab : ""}`}
                prefetch={false}
              >
                Chưa phân công
              </Link>
            </div>
          </div>

          {/* Tabs theo Nhóm đơn */}
          <div className={styles.tabGroupWrapper}>
            <span className={styles.tabLabel}>Nhóm đơn:</span>
            <div className={styles.tabsGroup}>
              <Link
                href={buildFilterUrl(params, "taskStatus", undefined)}
                className={`${styles.tabBtn} ${!params.taskStatus ? styles.activeTab : ""}`}
                prefetch={false}
              >
                Tất cả đơn
              </Link>
              {Object.entries(TASK_STATUS_LABELS).map(([key, label]) => (
                <Link
                  key={key}
                  href={buildFilterUrl(params, "taskStatus", key)}
                  className={`${styles.tabBtn} ${params.taskStatus === key ? styles.activeTab : ""}`}
                  prefetch={false}
                >
                  {label}
                </Link>
              ))}
            </div>
          </div>
        </div>

        {/* Detailed Filters Form */}
        <form method="GET" action="/orders" className={styles.filterForm}>
          {/* Giữ lại ownByMe & taskStatus đã chọn từ Quick Tabs nếu có */}
          {params.ownByMe && <input type="hidden" name="ownByMe" value={params.ownByMe} />}
          {params.taskStatus && <input type="hidden" name="taskStatus" value={params.taskStatus} />}

          <div className={styles.filterGrid}>
            {/* Search Input */}
            {viewSearch && (
              <div className={`${styles.inputGroup} ${styles.searchGroup}`}>
                <label className={styles.inputLabel}>Tìm kiếm</label>
                <div className={styles.searchInputWrapper}>
                  <Search size={16} className={styles.searchIcon} />
                  <input
                    type="text"
                    name="search"
                    defaultValue={params.search}
                    placeholder="Mã đơn, tên khách..."
                    className={`${styles.input} ${styles.searchInput}`}
                    autoComplete="off"
                  />
                </div>
              </div>
            )}
          </div>

          <div className={styles.advancedFiltersContainer}>
            <input
              type="checkbox"
              id="toggle-advanced-filters"
              className={styles.toggleCheckbox}
              defaultChecked={Boolean(params.status || params.paymentStatus || params.sla || params.orderDelivery || params.orderType || params.startDate || params.endDate)}
            />
            <label htmlFor="toggle-advanced-filters" className={styles.toggleLabel}>
              <Filter size={16} />
              <span className={styles.showText}>Bộ lọc nâng cao</span>
              <span className={styles.hideText}>Ẩn bộ lọc</span>
            </label>

            <div className={styles.advancedFiltersContent}>
              <div className={styles.filterGrid}>
                {/* Trạng thái đơn */}
                {viewOrderStatus && (
                  <div className={styles.inputGroup}>
                    <label className={styles.inputLabel}>Trạng thái đơn</label>
                    <select
                      name="status"
                      defaultValue={params.status || ""}
                      className={styles.select}
                      autoComplete="off"
                    >
                      <option value="">Tất cả trạng thái</option>
                      {Object.entries(STATUS_LABELS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Thanh toán */}
                {viewPaymentStatus && (
                  <div className={styles.inputGroup}>
                    <label className={styles.inputLabel}>Thanh toán</label>
                    <select
                      name="paymentStatus"
                      defaultValue={params.paymentStatus || ""}
                      className={styles.select}
                      autoComplete="off"
                    >
                      <option value="">Tất cả thanh toán</option>
                      {Object.entries(PAYMENT_LABELS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* SLA */}
                <div className={styles.inputGroup}>
                  <label className={styles.inputLabel}>Tiến độ SLA</label>
                  <select
                    name="sla"
                    defaultValue={params.sla || ""}
                    className={styles.select}
                    autoComplete="off"
                  >
                    <option value="">Tất cả SLA</option>
                    {Object.entries(SLA_STATUS_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Cách giao hàng */}
                <div className={styles.inputGroup}>
                  <label className={styles.inputLabel}>Cách giao hàng</label>
                  <select
                    name="orderDelivery"
                    defaultValue={params.orderDelivery || ""}
                    className={styles.select}
                    autoComplete="off"
                  >
                    <option value="">Tất cả cách giao</option>
                    {Object.entries(ORDER_DELIVERY_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Loại đơn */}
                {viewOrderType && (
                  <div className={styles.inputGroup}>
                    <label className={styles.inputLabel}>Loại đơn hàng</label>
                    <select
                      name="orderType"
                      defaultValue={params.orderType || ""}
                      className={styles.select}
                      autoComplete="off"
                    >
                      <option value="">Tất cả loại đơn</option>
                      {Object.entries(ORDER_TYPE_LABELS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Từ ngày */}
                <div className={styles.inputGroup}>
                  <label className={styles.inputLabel}>Từ ngày</label>
                  <input
                    type="date"
                    name="startDate"
                    defaultValue={params.startDate || ""}
                    className={styles.input}
                    autoComplete="off"
                  />
                </div>

                {/* Đến ngày */}
                <div className={styles.inputGroup}>
                  <label className={styles.inputLabel}>Đến ngày</label>
                  <input
                    type="date"
                    name="endDate"
                    defaultValue={params.endDate || ""}
                    className={styles.input}
                    autoComplete="off"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className={styles.filterActions}>
            <button type="submit" className={styles.submitBtn}>
              <Filter size={16} />
              Lọc kết quả
            </button>

            <Link href="/orders" className={styles.resetBtn} prefetch={false}>
              <RotateCcw size={16} />
              Xóa bộ lọc
            </Link>
          </div>
        </form>
      </div>

      {/* Table Card */}
      <div className={styles.tableCard}>
        {orders.length === 0 ? (
          <div className={styles.emptyState}>
            <Inbox size={48} style={{ color: "var(--color-border)" }} />
            <h3 className={styles.emptyTitle}>Không tìm thấy đơn hàng nào</h3>
            <p>Vui lòng điều chỉnh lại bộ lọc hoặc từ khóa tìm kiếm.</p>
          </div>
        ) : (
          <OrdersTable
            key={JSON.stringify(params)}
            initialOrders={orders}
            initialHasMore={hasMore}
            initialNextCursor={nextCursor}
            filters={params as Record<string, string | undefined>}
            returnToUrl={returnToUrl}
            sessionUserId={actor.id}
            viewSearch={viewSearch}
            viewOrderDelivery={viewOrderDelivery}
            viewOrderStatus={viewOrderStatus}
            viewPaymentStatus={viewPaymentStatus}
            viewOrderType={viewOrderType}
            viewOrderSLA={viewOrderSLA}
            viewCreateBy={viewCreateBy}
            viewDeliveryPerson={viewDeliveryPerson}
            viewCreateAt={viewCreateAt}
            canReceiptOrder={hasPermission(actor.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY)}
          />
        )}
      </div>

      {/* Nút cuộn lên đầu trang khi lướt qua form filter */}
      <ScrollToTopButton targetId="orders-filter-card" />
    </section>
  );
}
