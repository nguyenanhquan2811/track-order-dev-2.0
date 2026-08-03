// page danh sach don hang

import { auth } from "@/infrastructure/auth";
import { requirePermission } from "@/permissions/server";
import { hasPermission } from "@/permissions/guards";
import { PERMISSIONS } from "@/permissions/registry";
import { getOrders } from "@/modules/orders/queries";
import Link from "next/link";
import styles from "./page.module.css";
import { Search } from "lucide-react";
import { OrderFilterParams } from "@/modules/orders/types";
import { RefreshButton } from "@/shared/components/RefreshButton";
import OrdersTable from "./OrdersTable";
import { formatDateTime } from "@/shared/utils/sla";
import { STATUS_LABELS, PAYMENT_LABELS, ORDER_TYPE_LABELS, TASK_STATUS_LABELS, OWN_BY_ME_LABELS, SLA_STATUS_LABELS, ORDER_DELIVERY_LABELS } from "@/modules/orders/transitions";


export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<OrderFilterParams>;
}) {
  const session = await auth();
  // 1. Double check permission phía Server
  requirePermission(session, PERMISSIONS.ORDER.VIEW);
  // requirePermission(session, PERMISSIONS.ORDER.CREATE);

  const params = await searchParams;

  // Lấy thông tin filter từ URL query params
  // Tạo URL để quay lại
  const currentQueryString = new URLSearchParams(params as Record<string, string>).toString();
  const returnToUrl = encodeURIComponent(currentQueryString ? `/orders?${currentQueryString}` : "/orders");

  // 2. Gọi query lấy danh sách đơn hàng đã phân quyền dữ liệu
  const { orders, hasMore } = await getOrders(whereParams(params), session);

  // check permission để hiểm thị các cột phù hợp 
  // (sau này sẽ bổ sung bảng Setting để lưu cấu hình tuỳ chỉnh)
  const viewSearch = true;
  const viewOrderDelivery = (hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC));
  const viewOrderStatus = (
    hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC)
    || hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.UPDATE_INFOR));
  const viewPaymentStatus = (hasPermission(session?.user?.permissions, PERMISSIONS.PAYMENT.VIEW));
  const viewOrderType = true;
  const viewOrderSLA = true;
  const viewCreateBy = (hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC));
  const viewDeliveryPerson = (hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY)
    || hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC));
  const viewCreateAt = (hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC));


  // header hiển thị tùy theo sở hữu
  const ownByMe = params.ownByMe === "own" ? "của tôi" : params.ownByMe === "notassigned" ? "của mọi người" : "của Hệ thống";

  // Kiểm tra quyền tạo đơn để hiển thị nút "Tạo đơn hàng"
  const canCreateOrder = hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.CREATE);

  return (
    <section className={styles.container}>
      {/* nút refresh */}
      <RefreshButton enableAutoRefreshOnVisible={true} />

      {/* Tiêu đề & Nút Tạo đơn */}
      <div className={styles.header}>
        <div style={{ display: "flex", justifyContent: "space-between", flex: 1 }}>
          <div>
            {/* nhóm đơn là cần thao tác */}
            {params.taskStatus === "action_needed" && (
              <div>
                <h2 className={styles.title}>Đơn cần hoàn thành {ownByMe}</h2>
                <p className={styles.description}>Theo dõi tiến độ, thanh toán và SLA deadline của các đơn hàng cần thao tác {ownByMe}.</p>
              </div>
            )}
            {/* nhóm đơn là đã hoàn thành */}
            {params.taskStatus === "completed" && (
              <div>
                <h2 className={styles.title}>Đơn đã hoàn thành {ownByMe}</h2>
                <p className={styles.description}>Theo dõi tiến độ, thanh toán và SLA deadline của các đơn hàng đã hoàn thành {ownByMe}.</p>
              </div>
            )}
            {/* nhóm đơn là tất cả */}
            {(params.taskStatus === undefined || !params.taskStatus) && (
              <div>
                <h2 className={styles.title}>Danh sách Đơn hàng {ownByMe}</h2>
                <p className={styles.description}>Theo dõi tiến độ, thanh toán và SLA deadline của các đơn hàng {ownByMe}.</p>
              </div>
            )}
            {/* nhóm đơn là chưa thanh toán */}
            {params.taskStatus === "unpaid" && (
              <div>
                <h2 className={styles.title}>Danh sách Đơn hàng chưa thanh toán {ownByMe}</h2>
                <p className={styles.description}>Theo dõi tiến độ, thanh toán và SLA deadline của các đơn hàng chưa thanh toán {ownByMe}.</p>
              </div>
            )}
            {/* nhóm đơn là đã thanh toán */}
            {params.taskStatus === "paid" && (
              <div>
                <h2 className={styles.title}>Danh sách Đơn hàng đã thu {ownByMe}</h2>
                <p className={styles.description}>Theo dõi tiến độ, thanh toán và SLA deadline của các đơn hàng đã thanh toán {ownByMe}.</p>
              </div>
            )}
          </div>

          {/* link tạo đơn hàng */}
          {canCreateOrder && (
            <Link href="/orders/create" style={buttonPrimaryStyle} prefetch={false}>
              + Tạo đơn mới
            </Link>
          )}
        </div>
      </div>

      {/* Bộ lọc (Filters) */}
      <div className={styles.filterCard}>
        <form method="GET" action="/orders" className={styles.filterForm}>
          {/* Tìm kiếm */}
          {viewSearch && (
            <div className={styles.inputGroup}>
              <span>Tìm kiếm</span>
              <div style={{ position: "relative" }}>
                <input
                  type="text"
                  name="search"
                  defaultValue={params.search}
                  placeholder="Mã đơn, tên khách..."
                  className={styles.input}
                  style={{ paddingLeft: "2.25rem" }}
                  autoComplete="off"
                />
                <Search size={16} style={searchIconStyle} />
              </div>
            </div>
          )}

          {/* lọc theo sở hữu */}
          <div className={styles.inputGroup}>
            <span>Sở hữu</span>
            <select name="ownByMe"
              defaultValue={params.ownByMe || ""}
              className={styles.select}
              autoComplete="off"
            >
              <option value="">Tất cả</option>
              {Object.entries(OWN_BY_ME_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {/* Lọc theo nhóm công việc, hiển thị mặc định theo URL */}
          <div className={styles.inputGroup}>
            <span>Nhóm đơn</span>
            <select name="taskStatus"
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

          {/* Lọc trạng thái */}
          {viewOrderStatus && (
            <div className={styles.inputGroup}>
              <span>Trạng thái đơn</span>
              <select name="status"
                defaultValue={params.status || ""}
                className={styles.select}
                autoComplete="off"
              >
                <option value="">Tất cả</option>
                {Object.entries(STATUS_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Lọc thanh toán */}
          {viewPaymentStatus && (
            <div className={styles.inputGroup}>
              <span>Thanh toán</span>
              <select name="paymentStatus"
                defaultValue={params.paymentStatus || ""}
                className={styles.select}
                autoComplete="off"
              >
                <option value="">Tất cả</option>
                {Object.entries(PAYMENT_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Lọc loại đơn */}
          {viewOrderType && (
            <div className={styles.inputGroup}>
              <span>Loại đơn</span>
              <select name="orderType"
                defaultValue={params.orderType || ""}
                className={styles.select}
                autoComplete="off"
              >
                <option value="">Tất cả</option>
                {Object.entries(ORDER_TYPE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* lọc theo hình thức giao hàng */}
          <div className={styles.inputGroup}>
            <span>Cách giao hàng</span>
            <select name="orderDelivery"
              defaultValue={params.orderDelivery || ""}
              className={styles.select}
              autoComplete="off"
            >
              <option value="">Tất cả</option>
              {Object.entries(ORDER_DELIVERY_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {/* lọc theo SLA */}
          <div className={styles.inputGroup}>
            <span>SLA</span>
            <select name="sla"
              defaultValue={params.sla || ""}
              className={styles.select}
              autoComplete="off"
            >
              <option value="">Tất cả</option>
              {Object.entries(SLA_STATUS_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {/* Lọc ngày từ */}
          <div className={styles.inputGroup}>
            <span>Từ ngày</span>
            <input
              type="date"
              name="startDate"
              defaultValue={params.startDate || formatDateTime(new Date())}
              className={styles.input}
              style={dateInputStyle}
              autoComplete="off"
            />
          </div>

          {/* Lọc ngày đến */}
          <div className={styles.inputGroup}>
            <span>Đến ngày</span>
            <input
              type="date"
              name="endDate"
              defaultValue={params.endDate || ""}
              className={styles.input}
              style={dateInputStyle}
              autoComplete="off"
            />
          </div>

          {/* Nút lọc & reset */}
          <div className={styles.filterActions}>
            {/* nút lọc */}
            <button type="submit" className={styles.submitBtn}>Lọc</button>

            {/* link reset bộ lọc */}
            {/* dùng thẻ a thay Link để xoá cache và params để reset filter */}
            <a
              href="/orders"
              className={styles.resetBtn}
              rel="noopener noreferrer"
            >
              {/* <RotateCcw size={16} /> */}
              Xóa bộ lọc
            </a>
          </div>
        </form>
      </div>

      {/* Bảng đơn hàng */}
      <div className={styles.tableCard}>
        {orders.length === 0 ? (
          <div className={styles.emptyState}>
            <h3 className={styles.emptyTitle}>Không tìm thấy đơn hàng nào</h3>
            <p>Vui lòng điều chỉnh lại bộ lọc hoặc từ khóa tìm kiếm.</p>
          </div>
        ) : (
          <OrdersTable
            initialOrders={orders as any}
            initialHasMore={hasMore}
            filters={params as Record<string, string | undefined>}
            returnToUrl={returnToUrl}
            sessionUserId={Number(session?.user?.id)}
            // sessionPermissions={session?.user?.permissions}
            viewSearch={viewSearch}
            viewOrderDelivery={viewOrderDelivery}
            viewOrderStatus={viewOrderStatus}
            viewPaymentStatus={viewPaymentStatus}
            viewOrderType={viewOrderType}
            viewOrderSLA={viewOrderSLA}
            viewCreateBy={viewCreateBy}
            viewDeliveryPerson={viewDeliveryPerson}
            viewCreateAt={viewCreateAt}
            canReceiptOrder={hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY)}
          />
        )}
      </div>
    </section>
  );
}

// Convert string query params to strong types safely
function whereParams(p: any) {
  const res: any = { ...p };
  if (!res.search) delete res.search;
  if (!res.status) delete res.status;
  if (!res.paymentStatus) delete res.paymentStatus;
  if (!res.orderType) delete res.orderType;
  if (!res.startDate) delete res.startDate;
  if (!res.endDate) delete res.endDate;
  if (!res.taskStatus || res.taskStatus === "all") delete res.taskStatus;
  return res;
}

// Inline styles

const buttonPrimaryStyle: React.CSSProperties = {
  padding: "0.625rem 1.25rem",
  backgroundColor: "var(--color-primary)",
  color: "var(--color-surface)",
  borderRadius: "0.375rem",
  fontWeight: "600",
  fontSize: "0.9rem",
  textDecoration: "none",
  display: "inline-flex",
  alignItems: "center",
};

const searchIconStyle: React.CSSProperties = {
  position: "absolute",
  left: "0.75rem",
  top: "50%",
  transform: "translateY(-50%)",
  color: "var(--color-muted)",
  pointerEvents: "none",
};

const dateInputStyle: React.CSSProperties = {
  padding: "0.45rem 0.5rem",
};
