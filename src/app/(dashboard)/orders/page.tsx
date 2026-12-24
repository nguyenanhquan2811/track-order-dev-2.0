// page danh sach don hang

import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { getOrderList } from "@/modules/orders/queries";
import { ORDER_LIST_PAGE_SIZE } from "@/modules/orders/constants";
import Link from "next/link";
import styles from "./page.module.css";
import { Search, Filter, RotateCcw, PlusCircle, Package } from "lucide-react";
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
    if (!v || k === key || ["skip", "limit", "cursor", "take"].includes(k)) return;
    // Chuyển tab Nhóm đơn (taskStatus) sẽ xóa bộ lọc trạng thái đơn cụ thể để tab phản ánh đúng kết quả.
    if (key === "taskStatus" && k === "status") return;
    search.set(k, String(v));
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
  const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.ORDER.LIST_VIEW, undefined);

  const params = await searchParams;

  // Lấy thông tin filter từ URL query params
  const currentQueryString = new URLSearchParams(params as Record<string, string>).toString();
  const returnToUrl = encodeURIComponent(currentQueryString ? `/orders?${currentQueryString}` : "/orders");

  // 2. Gọi query lấy danh sách đơn hàng đã phân quyền dữ liệu
  const orderListResult = await getOrderList(actor, {
    ...params,
    take: ORDER_LIST_PAGE_SIZE,
  });
  const { orders, hasMore, nextCursor } = orderListResult.success
    ? orderListResult.data
    : { orders: [], hasMore: false, nextCursor: null };

  // Check permissions hiển thị các thông tin liên quan
  const viewSearch = true;
  const viewOrderDelivery = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.FIELD_DELIVERY_INFO_VIEW, undefined).allowed;
  const viewOrderStatus = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.FIELD_STATUS_VIEW, undefined).allowed;
  const viewPaymentStatus = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.FIELD_PAYMENT_STATUS_VIEW, undefined).allowed;
  const viewOrderType = true;
  const viewOrderSLA = true;
  const viewDispatchNote = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.FIELD_DISPATCH_NOTE_VIEW, undefined).allowed;
  const viewSalesNote = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.FIELD_SALES_NOTE_VIEW, undefined).allowed;
  const viewCreateBy = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.FIELD_CREATOR_VIEW, undefined).allowed;
  const viewDeliveryPerson = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.FIELD_DELIVERY_PERSON_VIEW, undefined).allowed;
  const viewCreateAt = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.FIELD_CREATED_AT_VIEW, undefined).allowed;
  const canCreate = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.CREATE_PAGE_VIEW, undefined).allowed;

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

        {canCreate && (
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
                className={`${styles.tabBtn} ${!params.taskStatus || (Boolean(params.status) && (params.taskStatus === "action_needed" || params.taskStatus === "completed")) ? styles.activeTab : ""}`}
                prefetch={false}
              >
                Tất cả đơn
              </Link>
              {Object.entries(TASK_STATUS_LABELS).map(([key, label]) => {
                const isStatusOverridden = Boolean(params.status) && (key === "action_needed" || key === "completed");
                const isActive = params.taskStatus === key && !isStatusOverridden;
                return (
                  <Link
                    key={key}
                    href={buildFilterUrl(params, "taskStatus", key)}
                    className={`${styles.tabBtn} ${isActive ? styles.activeTab : ""}`}
                    prefetch={false}
                  >
                    {label}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>

        {/* Detailed Filters Form */}
        <form method="GET" action="/orders" className={styles.filterForm}>
          {/* Giữ lại ownByMe & taskStatus thanh toán (unpaid/paid); không ép giữ action_needed/completed khi người dùng lọc theo trạng thái đơn cụ thể */}
          {params.ownByMe && <input type="hidden" name="ownByMe" value={params.ownByMe} />}
          {params.taskStatus && (params.taskStatus === "unpaid" || params.taskStatus === "paid") && (
            <input type="hidden" name="taskStatus" value={params.taskStatus} />
          )}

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
              defaultChecked={Boolean(
                params.status ||
                params.paymentStatus ||
                params.sla ||
                params.orderDelivery ||
                params.orderType ||
                params.startDate ||
                params.endDate ||
                params.sort === "oldest",
              )}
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

                {/* sắp xếp theo ngày tạo */}
                <div className={styles.inputGroup}>
                  <label htmlFor="orders-sort" className={styles.inputLabel}>Sắp xếp theo ngày tạo</label>
                  <select id="orders-sort" name="sort" defaultValue={params.sort === "oldest" ? "oldest" : "newest"} className={styles.select}>
                    <option value="newest">Mới nhất</option>
                    <option value="oldest">Cũ nhất</option>
                  </select>
                </div>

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
        <OrdersTable
          key={JSON.stringify(params)}
          initialOrders={orders}
          initialHasMore={hasMore}
          initialNextCursor={nextCursor}
          filters={params as Record<string, string | undefined>}
          returnToUrl={returnToUrl}
          viewSearch={viewSearch}
          viewOrderDelivery={viewOrderDelivery}
          viewOrderStatus={viewOrderStatus}
          viewPaymentStatus={viewPaymentStatus}
          viewOrderType={viewOrderType}
          viewOrderSLA={viewOrderSLA}
          viewDispatchNote={viewDispatchNote}
          viewSalesNote={viewSalesNote}
          viewCreateBy={viewCreateBy}
          viewDeliveryPerson={viewDeliveryPerson}
          viewCreateAt={viewCreateAt}
        />
      </div>

    </section>
  );
}
