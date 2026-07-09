// page danh sach don hang

import { auth } from "@/infrastructure/auth";
import { requirePermission } from "@/permissions/server";
import { hasPermission } from "@/permissions/guards";
import { PERMISSIONS } from "@/permissions/registry";
import { getOrders } from "@/modules/orders/queries";
import { STATUS_LABELS, STATUS_COLORS, PAYMENT_LABELS, ORDER_TYPE_LABELS, ORDER_DELIVERY_LABELS, PAYMENT_COLORS, getSlaIndicator } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/data";
import { OrderStatus, PaymentStatus, OrderType } from "@prisma/client";
import Link from "next/link";
import styles from "./page.module.css";
import { Search, Plus, RotateCcw, Clock, AlertTriangle, CheckCircle, Ban } from "lucide-react";


export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{
    search?: string;
    status?: string;
    paymentStatus?: string;
    orderType?: string;
    startDate?: string;
    endDate?: string;
    taskStatus?: string;
  }>;
}) {
  const session = await auth();
  // 1. Double check permission phía Server
  requirePermission(session, PERMISSIONS.ORDER.VIEW);
  // requirePermission(session, PERMISSIONS.ORDER.CREATE);

  const params = await searchParams;

  // Lấy thông tin filter từ URL query params
  const filterParams = {
    search: params.search || "",
    status: params.status as OrderStatus || undefined,
    paymentStatus: params.paymentStatus as PaymentStatus || undefined,
    orderType: params.orderType as OrderType || undefined,
    startDate: params.startDate || undefined,
    endDate: params.endDate || undefined,
    taskStatus: (params.taskStatus as "all" | "action_needed" | "completed") || undefined,
  };

  // Tạo URL để quay lại
  const currentQueryString = new URLSearchParams(params as Record<string, string>).toString();
  const returnToUrl = encodeURIComponent(currentQueryString ? `/orders?${currentQueryString}` : "/orders");

  // 2. Gọi query lấy danh sách đơn hàng đã phân quyền dữ liệu
  const orders = await getOrders(whereParams(filterParams), session);

  // Kiểm tra quyền tạo đơn để hiển thị nút "Tạo đơn hàng"
  const canCreateOrder = hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.CREATE);

  return (
    <section className={styles.container}>
      {/* Tiêu đề & Nút Tạo đơn */}
      <div className={styles.header}>
        <div style={{ display: "flex", justifyContent: "space-between", flex: 1 }}>
          <div>
            {/* nếu nhóm đơn là cần thao tác thì hiển thị header theo nhóm đơn là cần thao tác */}
            {filterParams.taskStatus === "action_needed" && (
              <div>
                <h2 className={styles.title}>Đơn cần hoàn thành</h2>
                <p className={styles.description}>Theo dõi tiến độ, thanh toán và SLA deadline của các đơn hàng cần thao tác của bạn.</p>
              </div>
            )}
            {/* nếu nhóm đơn là đã hoàn thành thì hiển thị header theo nhóm đơn là đã hoàn thành */}
            {filterParams.taskStatus === "completed" && (
              <div>
                <h2 className={styles.title}>Đơn đã hoàn thành</h2>
                <p className={styles.description}>Theo dõi tiến độ, thanh toán và SLA deadline của các đơn hàng đã hoàn thành.</p>
              </div>
            )}
            {/* nếu nhóm đơn là tất cả thì hiển thị header theo nhóm đơn là tất cả */}
            {(filterParams.taskStatus === "all" || !filterParams.taskStatus) && (
              <div>
                <h2 className={styles.title}>Danh sách Đơn hàng</h2>
                <p className={styles.description}>Theo dõi tiến độ, thanh toán và SLA deadline của các đơn hàng.</p>
              </div>
            )}
            {/* {filterParams.taskStatus} */}
          </div>

          {/* link tạo đơn hàng */}
          {canCreateOrder && (
            <Link href="/orders/create" style={buttonPrimaryStyle}>
              + Tạo đơn mới
            </Link>
          )}
        </div>
      </div>

      {/* Bộ lọc (Filters) */}
      <div className={styles.filterCard}>

        <form method="GET" action="/orders" className={styles.filterForm}>
          {/* Tìm kiếm */}
          <div className={styles.inputGroup}>
            <span>Tìm kiếm</span>
            <div style={{ position: "relative" }}>
              <input
                type="text"
                name="search"
                defaultValue={filterParams.search}
                placeholder="Mã đơn, tên khách..."
                className={styles.input}
                style={{ paddingLeft: "2.25rem" }}
              />
              <Search size={16} style={searchIconStyle} />
            </div>
          </div>

          {/* Lọc theo nhóm công việc, hiển thị mặc định theo URL */}
          <div className={styles.inputGroup}>
            <span>Nhóm đơn</span>
            <select name="taskStatus"
              defaultValue={filterParams.taskStatus || "all"}
              className={styles.select}
            >
              <option value="all">Tất cả đơn</option>
              <option value="action_needed">Cần thao tác</option>
              <option value="completed">Đã hoàn thành</option>
            </select>
          </div>

          {/* Lọc trạng thái */}
          <div className={styles.inputGroup}>
            <span>Trạng thái đơn</span>
            <select name="status" defaultValue={filterParams.status || ""} className={styles.select}>
              <option value="">Tất cả trạng thái</option>
              {Object.entries(STATUS_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {/* Lọc thanh toán */}
          <div className={styles.inputGroup}>
            <span>Thanh toán</span>
            <select name="paymentStatus" defaultValue={filterParams.paymentStatus || ""} className={styles.select}>
              <option value="">Tất cả</option>
              {Object.entries(PAYMENT_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {/* Lọc loại đơn */}
          <div className={styles.inputGroup}>
            <span>Loại đơn</span>
            <select name="orderType" defaultValue={filterParams.orderType || ""} className={styles.select}>
              <option value="">Tất cả</option>
              {Object.entries(ORDER_TYPE_LABELS).map(([key, label]) => (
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
              defaultValue={params.startDate || ""}
              className={styles.input}
              style={dateInputStyle}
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
            />
          </div>

          {/* Nút lọc & reset */}
          <div className={styles.filterActions}>
            {/* nút lọc */}
            <button type="submit" className={styles.submitBtn}>Lọc</button>
            {/* link reset bộ lọc */}
            <Link href="/orders" className={styles.resetBtn}>
              {/* <RotateCcw size={16} /> */}
              Xóa bộ lọc
            </Link>
          </div>
        </form>

      </div>

      {/* Bảng đơn hàng */}
      < div className={styles.tableCard} >
        {
          orders.length === 0 ? (
            <div className={styles.emptyState}>
              <h3 className={styles.emptyTitle}>Không tìm thấy đơn hàng nào</h3>
              <p>Vui lòng điều chỉnh lại bộ lọc hoặc từ khóa tìm kiếm.</p>
            </div>
          ) : (
            <div className={styles.tableContainer}>
              <table className={styles.table}>
                <thead>
                  {/* thêm đủ các cột của bảng đơn hàng  */}
                  <tr>
                    <th>Số BH</th>
                    <th>Khách hàng</th>
                    <th>Loại đơn</th>
                    <th>Nhận hàng</th>
                    <th>Trạng thái đơn</th>
                    <th>Thanh toán</th>
                    <th>Hạn SLA</th>
                    <th>Người tạo</th>
                    <th>Người giao</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => {
                    const sla = getSlaIndicator(order.slaDeadline, order.orderStatus);
                    return (
                      <tr key={order.id} style={order.orderStatus === "DELIVERED" ? { backgroundColor: "#006e00ff" } : {}}>
                        {/* Số chứng từ */}
                        <td>
                          <Link href={`/orders/${order.id}?returnTo=${returnToUrl}`} className={styles.orderLink} >
                            {order.orderCode}
                          </Link>
                        </td>

                        {/* Khách hàng */}
                        <td style={{ fontWeight: "500" }}>{order.customerName}</td>

                        {/* Loại đơn */}
                        <td>
                          <span className={styles.badge} style={{}}>
                            {ORDER_TYPE_LABELS[order.orderType]}
                          </span>
                        </td>

                        {/* Phương thức nhận hàng */}
                        <td>
                          {ORDER_DELIVERY_LABELS[order.orderDelivery]}
                        </td>

                        {/* Trạng thái đơn */}
                        <td>
                          <span
                            className={styles.badge}
                            style={{
                              backgroundColor: STATUS_COLORS[order.orderStatus],
                              color: "#fff",
                              border: `6px solid ${STATUS_COLORS[order.orderStatus]}`,
                            }}
                          >
                            {STATUS_LABELS[order.orderStatus]}
                          </span>
                        </td>

                        {/* Thanh toán */}
                        <td style={{
                          color: order.paymentStatus !== "PAID" ? "#006e00ff" : "#fff",
                          backgroundColor: order.paymentStatus !== "PAID" ? "#fff200ff" : "#006e00ff",
                          border: `1px solid ${order.paymentStatus !== "PAID" ? "#fff200ff" : "#006e00ff"}`,
                          fontSize: "1rem",
                        }}>
                          {PAYMENT_LABELS[order.paymentStatus]}
                        </td>

                        {/* SLA Deadline */}
                        <td>
                          <div style={{ display: "flex", flexDirection: "column", gap: "0.15rem" }}>
                            <span style={{ fontSize: "0.85rem" }}>
                              {formatDateTime(order.slaDeadline)}
                            </span>
                            <span style={{ fontSize: "0.75rem", color: sla.color, fontWeight: sla.fontWeight }}>
                              {sla.text}
                            </span>
                          </div>
                        </td>

                        {/* Người tạo */}
                        <td style={{ fontSize: "0.85rem", color: "var(--color-text)" }}>{order.createdBy.name}</td>

                        {/* Người giao */}
                        <td style={{ fontSize: "0.85rem" }}>
                          {order.deliveryPerson ? (
                            <span style={{ color: "var(--color-text)" }}>{order.deliveryPerson.name}</span>
                          ) : (
                            <span style={{ color: "var(--color-muted)", fontStyle: "italic" }}>Chưa gán</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        }
      </div >
    </section >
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
  color: "#ffffff",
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
