// page danh sach don hang

import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import {
  resolveOrderListColumns,
  resolveOrderListScopeKind,
  type OrderListScopeKind,
} from "@/lib/authorization/resolve-order-list-columns.server";
import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { getOrderList, getOrderListFilterOptions, getOrdersTablePreference } from "@/modules/orders/queries";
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

const SCOPE_DESCRIPTIONS: Readonly<Record<OrderListScopeKind, string>> = {
  all: "Hiển thị toàn bộ đơn hàng trên hệ thống.",
  production_queue: "Hiển thị đơn của bạn và đơn sản xuất thuộc bước bạn phụ trách.",
  delivery_queue: "Hiển thị đơn liên quan và đơn chưa phân công giao hàng.",
  own: "Hiển thị đơn do bạn tạo hoặc được phân công.",
};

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

  // 2. Gọi query lấy danh sách đơn hàng, cấu hình cột và tùy chọn bộ lọc song song
  const [orderListResult, initialPreference, filterOptions] = await Promise.all([
    getOrderList(actor, {
      ...params,
      take: ORDER_LIST_PAGE_SIZE,
    }),
    getOrdersTablePreference(actor),
    getOrderListFilterOptions(actor),
  ]);
  const { orders, hasMore, nextCursor } = orderListResult.success
    ? orderListResult.data
    : { orders: [], hasMore: false, nextCursor: null };

  // Resolve danh sách cột được phép xem từ Single Source of Truth
  const { allowedColumns, canViewDeliveryAddress } = resolveOrderListColumns(actor);
  const allowedColumnSet = new Set(allowedColumns);
  const viewSearch = true;
  const viewOrderDelivery = allowedColumnSet.has("orderDelivery");
  const viewOrderStatus = allowedColumnSet.has("orderStatus");
  const viewPaymentStatus = allowedColumnSet.has("paymentStatus");
  const viewOrderType = allowedColumnSet.has("orderType");
  const viewSupplier = allowedColumnSet.has("supplier");
  const viewDeliveryPerson = allowedColumnSet.has("deliveryPerson");
  const viewCreator = allowedColumnSet.has("createdBy");
  const viewCutOrder =
    allowedColumnSet.has("cutOrderText") || allowedColumnSet.has("requestedSlaText");
  const canCreate = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.CREATE_PAGE_VIEW, undefined).allowed;
  const scopeKind = resolveOrderListScopeKind(actor);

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
              ? "Đơn cần thao tác"
              : params.taskStatus === "completed"
                ? "Đơn đã hoàn thành"
                : params.taskStatus === "unpaid"
                  ? "Đơn chưa thanh toán"
                  : params.taskStatus === "paid"
                    ? "Đơn đã thanh toán"
                    : "Danh sách đơn hàng"}
          </h1>
          <p className={styles.description}>
            {SCOPE_DESCRIPTIONS[scopeKind]}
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
        {/* Detailed Filters Form */}
        <form method="GET" action="/orders" className={styles.filterForm}>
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
                params.ownByMe ||
                params.taskStatus ||
                params.status ||
                params.paymentStatus ||
                params.sla ||
                params.orderDelivery ||
                params.orderType ||
                params.supplierId ||
                params.deliveryPersonId ||
                params.createdById ||
                params.cutOrder ||
                params.note ||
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

                {/* Sở hữu */}
                <div className={styles.inputGroup}>
                  <label htmlFor="orders-filter-own" className={styles.inputLabel}>Sở hữu</label>
                  <select
                    id="orders-filter-own"
                    name="ownByMe"
                    defaultValue={params.ownByMe || ""}
                    className={styles.select}
                    autoComplete="off"
                  >
                    <option value="">Tất cả trong phạm vi</option>
                    <option value="own">Của tôi</option>
                    <option value="notassigned">Chưa phân công</option>
                  </select>
                </div>

                {/* Loại hồ sơ đơn (Đơn gốc / Đơn bù đổi KN) */}
                <div className={styles.inputGroup}>
                  <label htmlFor="orders-filter-order-kind" className={styles.inputLabel}>Loại hồ sơ</label>
                  <select
                    id="orders-filter-order-kind"
                    name="orderKind"
                    defaultValue={params.orderKind || ""}
                    className={styles.select}
                    autoComplete="off"
                  >
                    <option value="">Tất cả đơn</option>
                    <option value="standard">Đơn gốc</option>
                    <option value="complaint">Đơn bù/đổi (KN)</option>
                  </select>
                </div>

                {/* Nhóm đơn */}
                <div className={styles.inputGroup}>
                  <label htmlFor="orders-filter-task-status" className={styles.inputLabel}>Nhóm đơn</label>
                  <select
                    id="orders-filter-task-status"
                    name="taskStatus"
                    defaultValue={params.taskStatus || ""}
                    className={styles.select}
                    autoComplete="off"
                  >
                    <option value="">Tất cả đơn</option>
                    {Object.entries(TASK_STATUS_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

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
                {viewOrderDelivery && (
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
                )}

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

                {/* Nhà cung cấp */}
                {viewSupplier && (
                  <div className={styles.inputGroup}>
                    <label htmlFor="orders-filter-supplier" className={styles.inputLabel}>Nhà cung cấp</label>
                    <select
                      id="orders-filter-supplier"
                      name="supplierId"
                      defaultValue={params.supplierId || ""}
                      className={styles.select}
                      autoComplete="off"
                    >
                      <option value="">Tất cả NCC</option>
                      <option value="none">Đơn SX chưa gán NCC</option>
                      {filterOptions.suppliers.map((supplier) => (
                        <option key={supplier.id} value={supplier.id}>
                          {supplier.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Người giao */}
                {viewDeliveryPerson && (
                  <div className={styles.inputGroup}>
                    <label htmlFor="orders-filter-delivery-person" className={styles.inputLabel}>Người giao</label>
                    <select
                      id="orders-filter-delivery-person"
                      name="deliveryPersonId"
                      defaultValue={params.deliveryPersonId || ""}
                      className={styles.select}
                      autoComplete="off"
                    >
                      <option value="">Tất cả người giao</option>
                      <option value="unassigned">Chưa phân công</option>
                      {filterOptions.deliveryPersons.map((person) => (
                        <option key={person.id} value={String(person.id)}>
                          {person.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Người tạo */}
                {viewCreator && (
                  <div className={styles.inputGroup}>
                    <label htmlFor="orders-filter-creator" className={styles.inputLabel}>Người tạo</label>
                    <select
                      id="orders-filter-creator"
                      name="createdById"
                      defaultValue={params.createdById || ""}
                      className={styles.select}
                      autoComplete="off"
                    >
                      <option value="">Tất cả người tạo</option>
                      {filterOptions.creators.map((creator) => (
                        <option key={creator.id} value={String(creator.id)}>
                          {creator.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Nội dung / YC hạn lệnh cắt */}
                {viewCutOrder && (
                  <div className={styles.inputGroup}>
                    <label htmlFor="orders-filter-cut-order" className={styles.inputLabel}>Lệnh cắt / YC hạn</label>
                    <input
                      id="orders-filter-cut-order"
                      type="text"
                      name="cutOrder"
                      defaultValue={params.cutOrder || ""}
                      placeholder="VD: C150, trước 9h..."
                      className={styles.input}
                      autoComplete="off"
                    />
                  </div>
                )}

                {/* Ghi chú (BH / ĐP / TM) */}
                <div className={styles.inputGroup}>
                  <label htmlFor="orders-filter-note" className={styles.inputLabel}>Ghi chú (BH/ĐP/TM)</label>
                  <input
                    id="orders-filter-note"
                    type="text"
                    name="note"
                    defaultValue={params.note || ""}
                    placeholder="Tìm nội dung ghi chú..."
                    className={styles.input}
                    autoComplete="off"
                  />
                </div>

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
          allowedColumns={allowedColumns}
          canViewDeliveryAddress={canViewDeliveryAddress}
          initialPreference={initialPreference}
        />
      </div>

    </section>
  );
}
