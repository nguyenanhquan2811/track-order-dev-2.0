import styles from "./page.module.css";
import { prisma } from "@/infrastructure/db";
import { formatDateTime } from "@/shared/utils/sla";
import Link from "next/link";
import { Package, Truck, CheckCircle, Clock, AlertTriangle, CreditCard, ShoppingBag } from "lucide-react";
import { OrderStatus, PaymentStatus } from "@prisma/client";
import { auth } from "@/infrastructure/auth";
import DashboardDateFilter from "./DashboardDateFilter";
import { STATUS_LABELS, STATUS_COLORS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import RecentOrdersSentinel from "./RecentOrdersSentinel";
import DashboardRealtimeRefresh from "./DashboardRealtimeRefresh";

export default async function DashboardHomePage({
  searchParams,
}: {
  searchParams: Promise<{ startDate?: string; endDate?: string; limit?: string }>;
}) {
  const session = await auth();
  const params = await searchParams;

  // Lấy ngày tạo từ query params hoặc mặc định là ngày hôm nay (tránh timezone shift)
  const localDate = new Date();
  const offset = localDate.getTimezoneOffset();
  const localToday = new Date(localDate.getTime() - (offset * 60 * 1000));
  const defaultDateStr = localToday.toISOString().split('T')[0];
  const startDateStr = params.startDate || defaultDateStr;
  const endDateStr = params.endDate || defaultDateStr;

  const [year, month, day] = startDateStr.split('-').map(Number);
  const startOfDay = new Date(year, month - 1, day, 0, 0, 0, 0);
  const [endYear, endMonth, endDay] = endDateStr.split('-').map(Number);
  const endOfDay = new Date(endYear, endMonth - 1, endDay, 23, 59, 59, 999);

  // Thống kê đơn hàng (tổng quan của ngày được lọc)
  // tổng đơn
  const totalOrders = await prisma.order.count({
    where: {
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
    },
  });

  // đang giao
  const deliveringOrders = await prisma.order.count({
    where: {
      orderStatus: OrderStatus.DELIVERING,
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
    },
  });

  // đã hoàn thành
  const deliveredOrders = await prisma.order.count({
    where: {
      orderStatus: OrderStatus.DELIVERED,
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
    },
  });

  // chờ xử lý
  const pendingOrders = await prisma.order.count({
    where: {
      orderStatus: {
        in: [OrderStatus.CREATED, OrderStatus.PREPARING, OrderStatus.PREPARED]
      },
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
    },
  });

  // Thống kê chi tiết khác
  // 1. Trễ SLA (chưa hoàn thành và quá hạn)
  const now = new Date();
  const slaViolatedOrders = await prisma.order.count({
    where: {
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
      slaDeadline: {
        lt: now,
      },
      orderStatus: {
        notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED]
      }
    }
  });

  // 2. chưa có hàng
  const notHaveStockOrders = await prisma.order.count({
    where: {
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
      orderStatus: OrderStatus.NO_STOCK
    }
  })

  // 3. Tình trạng thanh toán
  const paidOrders = await prisma.order.count({
    where: {
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
      paymentStatus: { in: [PaymentStatus.PAID, PaymentStatus.CASH] }
    }
  });

  const awaitApprovalPaymentOrders = await prisma.order.count({
    where: {
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
      paymentStatus: PaymentStatus.AWAIT_APPROVAL
    }
  });

  const unpaidOrders = await prisma.order.count({
    where: {
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
      paymentStatus: {
        in: [PaymentStatus.NOT_CONFIRMED, PaymentStatus.PAY_LATER, PaymentStatus.DEBT, PaymentStatus.AWAIT_APPROVAL]
      }
    }
  });

  // 4. Phương thức vận chuyển
  const deliveryOrdersCount = await prisma.order.count({
    where: {
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
      orderDelivery: "DELIVERY"
    }
  });

  const selfPickupOrdersCount = await prisma.order.count({
    where: {
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
      orderDelivery: "SELF_PICKUP"
    }
  });

  // thống kê tất cả đơn tồn đọng chưa kịp xử lý trong hệ thống
  const allPendingOrders = await prisma.order.count({
    where: {
      orderStatus: {
        notIn: [OrderStatus.CANCELLED, OrderStatus.DELIVERED]
      }
    }
  });

  // thống kê tất cả đơn chưa thanh toán thành công, bao gồm chờ duyệt.
  const allUnpaidOrders = await prisma.order.count({
    where: {
      paymentStatus: {
        in: [PaymentStatus.NOT_CONFIRMED, PaymentStatus.PAY_LATER, PaymentStatus.DEBT, PaymentStatus.AWAIT_APPROVAL]
      }
    }
  });

  // giới hạn số lượng đơn hiển thị trên dashboard
  const limit = parseInt(params.limit || "100", 10);

  // Lấy all đơn của ngày lọc
  const recentOrders = await prisma.order.findMany({
    where: {
      createdAt: {
        gte: startOfDay,
        lte: endOfDay,
      },
    },
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      deliveryPerson: { select: { name: true } }
    }
  });

  // kiểm tra còn đơn nào không
  const hasMore = totalOrders > recentOrders.length;

  // format lại ngày tháng năm để hiển thị, + 1 vào tháng vì getMonth() trả về 0-11
  const startDate = (startOfDay).getDate() + "/" + ((startOfDay).getMonth() + 1) + "/" + (startOfDay).getFullYear(); // 
  const endDate = (endOfDay).getDate() + "/" + ((endOfDay).getMonth() + 1) + "/" + (endOfDay).getFullYear();

  return (
    <section className={styles.page} >
      <DashboardRealtimeRefresh />
      <div className={styles.hero} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <h2 className={styles.title} style={{ margin: 0, fontSize: "1.75rem" }}>Tổng quan hệ thống</h2>
          <p className={styles.description} style={{ margin: "0.5rem 0 0 0" }}>
            Xin chào <strong>{session?.user?.name}</strong>, dưới đây là tình hình hoạt động của các đơn hàng trong hệ thống.
          </p>
        </div>
        <DashboardDateFilter defaultStartDate={startDateStr} defaultEndDate={endDateStr} />
      </div>

      {/* Thống kê nhanh */}
      <div className={styles.cards} >
        <Link href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}`} style={{ textDecoration: "none" }} prefetch={false}>
          <article className={styles.card}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
              <Package size={20} color="var(--color-primary)" />
              <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Tổng đơn hàng</h3>
            </div>
            <p style={{ fontSize: "2rem", fontWeight: "700", color: "var(--color-text)", margin: 0 }}>{totalOrders}</p>
          </article>
        </Link>

        {/* đơn đang chờ xử lý */}
        <Link href={`/orders?startDate=${startDateStr}&taskStatus=action_needed`} style={{ textDecoration: "none" }} prefetch={false}>
          <article className={styles.card}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
              <Clock size={20} color="var(--color-purple)" />
              <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Đang chờ xử lý</h3>
            </div>
            <p style={{ fontSize: "2rem", fontWeight: "700", color: "var(--color-text)", margin: 0 }}>{pendingOrders}</p>
          </article>
        </Link >

        {/* đơn đang vận chuyển */}
        < Link href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&status=DELIVERING`} style={{ textDecoration: "none" }} prefetch={false}>
          <article className={styles.card}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
              <Truck size={20} color="var(--color-warning)" />
              <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Đang vận chuyển</h3>
            </div>
            <p style={{ fontSize: "2rem", fontWeight: "700", color: "var(--color-text)", margin: 0 }}>{deliveringOrders}</p>
          </article>
        </Link >

        {/* đơn đã hoàn thành */}
        < Link href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&status=DELIVERED`} style={{ textDecoration: "none" }} prefetch={false}>
          <article className={styles.card}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
              <CheckCircle size={20} color="var(--color-success)" />
              <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Đã hoàn thành</h3>
            </div>
            <p style={{ fontSize: "2rem", fontWeight: "700", color: "var(--color-text)", margin: 0 }}>{deliveredOrders}</p>
          </article>
        </Link >
      </div >

      {/* Thống kê chi tiết */}
      < div className={styles.cards} style={{ marginTop: "0.25rem" }}>

        {/* đơn trễ hạn SLA */}
        < Link href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&sla=late`} style={{ textDecoration: "none" }} prefetch={false}>
          <article className={styles.card} style={{ borderColor: slaViolatedOrders > 0 ? "var(--color-danger)" : "var(--color-border)", display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
              <AlertTriangle size={20} color="var(--color-danger)" />
              <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Trễ hạn SLA</h3>
            </div>
            <p style={{ fontSize: "2rem", fontWeight: "700", color: slaViolatedOrders > 0 ? "var(--color-danger)" : "var(--color-text)", margin: 0 }}>{slaViolatedOrders}</p>
          </article>
        </Link >

        {/* đơn chưa có hàng */}
        < Link href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&status=NO_STOCK`} style={{ textDecoration: "none" }} prefetch={false}>
          <article className={styles.card} style={{ borderColor: notHaveStockOrders > 0 ? "var(--color-danger)" : "var(--color-border)", display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
              <AlertTriangle size={20} color="var(--color-danger)" />
              <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Chưa có hàng</h3>
            </div>
            <p style={{ fontSize: "2rem", fontWeight: "700", color: notHaveStockOrders > 0 ? "var(--color-danger)" : "var(--color-text)", margin: 0 }}>{notHaveStockOrders}</p>
          </article>
        </Link >

        {/* thống kê thanh toán, tình trạng thanh toán */}
        <article style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "1.25rem",
          border: "1px solid var(--color-border)",
          borderRadius: "0.875rem",
          background: "var(--color-surface)",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
            <CreditCard size={20} color="var(--color-info)" />
            <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Thanh toán</h3>
          </div>

          {/* link đến trang đơn hàng với filter đã chọn */}
          <div style={{ display: "flex", flexDirection: "row", gap: "0.25rem", justifyContent: "space-between" }}>
            {/* chưa thu */}
            <Link
              href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&taskStatus=unpaid`}
              style={{ textDecoration: "none" }}
              prefetch={false}
            >
              <div className={styles.paymentStatus}
                style={{
                  backgroundColor: "var(--color-unpaid-bg)",
                  color: "var(--color-unpaid-text)"
                }}>
                <span>Chưa thu:</span>
                <strong>{unpaidOrders} đơn</strong>
              </div>
            </Link>

            {/* chờ duyệt thanh toán */}
            <Link
              href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&paymentStatus=AWAIT_APPROVAL`}
              style={{ textDecoration: "none" }}
              prefetch={false}
            >
              <div className={styles.paymentStatus}
                style={{
                  backgroundColor: "var(--color-await-bg)",
                  color: "var(--color-await-text)"
                }}>
                <span>Chờ duyệt:</span>
                <strong>{awaitApprovalPaymentOrders} đơn</strong>
              </div>
            </Link>
            {/* đã thu */}
            <Link
              href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&taskStatus=paid`}
              style={{ textDecoration: "none" }}
              prefetch={false}
            >
              <div className={styles.paymentStatus}
                style={{
                  backgroundColor: "var(--color-paid-bg)",
                  color: "var(--color-paid-text)"
                }}>
                <span>Đã thu:</span>
                <strong>{paidOrders} đơn</strong>
              </div>
            </Link>
          </div>
        </article >

        {/* thống kê hình thức nhận hàng, tình trạng giao hàng. */}
        <article style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "1.25rem",
          border: "1px solid var(--color-border)",
          borderRadius: "0.875rem",
          background: "var(--color-surface)",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
            <ShoppingBag size={20} color="var(--color-rose)" />
            <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Hình thức nhận</h3>
          </div>

          <div style={{ display: "flex", flexDirection: "row", gap: "0.25rem", justifyContent: "space-between" }}>
            {/* hình thức giao hàng */}
            <Link
              href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&orderDelivery=DELIVERY`}
              style={{ textDecoration: "none" }}
              prefetch={false}
            >
              <div className={styles.paymentStatus}
                style={{
                  backgroundColor: "var(--color-status-delivering-bg)",
                  color: "var(--color-status-delivering-text)"
                }}>
                <span>Giao hàng:</span>
                <strong>{deliveryOrdersCount} đơn</strong>
              </div>
            </Link>

            {/* hình thức tự lấy */}
            <Link
              href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&orderDelivery=SELF_PICKUP`}
              style={{ textDecoration: "none" }}
              prefetch={false}
            >
              <div className={styles.paymentStatus}
                style={{
                  backgroundColor: "var(--color-status-preparing-bg)",
                  color: "var(--color-status-preparing-text)"
                }}>
                <span>Khách tự lấy:</span>
                <strong>{selfPickupOrdersCount} đơn</strong>
              </div>
            </Link>
          </div>
        </article >
      </div >

      {/* header thong ke tong */}
      < h3 style={{ fontSize: "1.25rem", fontWeight: "700", color: "var(--color-text)" }
      }> Thống kê tổng tất cả đơn</h3 >

      {/* thống kê tất cả đơn tồn đọng chưa kịp xử lý trong hệ thống, k filter theo ngày. */}
      < div className={styles.cards} style={{ marginTop: "0.25rem" }}>
        <Link
          href={`/orders?taskStatus=action_needed`}
          style={{
            fontSize: "0.875rem",
            color: "var(--color-primary)",
            fontWeight: "600",
            textDecoration: "none"
          }}
          prefetch={false}
        >
          <article className={styles.card} style={{ display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
              <AlertTriangle size={20} color="var(--color-danger)" />
              <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Tất cả đơn tồn đọng trong hệ thống</h3>
            </div>
            <p style={{ fontSize: "2rem", fontWeight: "700", color: "var(--color-danger)", margin: 0 }}>{allPendingOrders}</p>
          </article>
        </Link>

        {/* tất cả đơn chưa thanh toán thành công, bao gồm chờ duyệt. */}
        <Link
          href={`/orders?taskStatus=unpaid`}
          style={{
            fontSize: "0.875rem",
            color: "var(--color-primary)",
            fontWeight: "600",
            textDecoration: "none"
          }}
          prefetch={false}
        >
          <article className={styles.card} style={{ display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
              <AlertTriangle size={20} color="var(--color-danger)" />
              <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Tất cả đơn chưa thanh toán thành công</h3>
            </div>
            <p style={{ fontSize: "2rem", fontWeight: "700", color: "var(--color-danger)", margin: 0 }}>{allUnpaidOrders}</p>
          </article>
        </Link>
      </div >


      {/* Đơn hàng gần đây */}
      < div className={styles.recentOrdersSection} style={{ marginTop: "1rem", background: "var(--color-surface)", border: "1px solid var(--color-border)", padding: "1.5rem", borderRadius: "1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
          <h3 style={{ fontSize: "1.25rem", margin: 0 }}>
            {startDateStr !== endDateStr ? `Đơn hàng trong khoảng thời gian ${startDate} đến ${endDate}`
              : `Đơn hàng hôm nay ${startDate}`}
            &nbsp;({recentOrders.length})
          </h3>
          <Link
            href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}`}
            style={{
              fontSize: "0.875rem",
              color: "var(--color-primary)",
              fontWeight: "600",
              textDecoration: "none"
            }}
            prefetch={false}
          >
            Xem tất cả &rarr;
          </Link>
        </div>

        {
          recentOrders.length === 0 ? (
            <p style={{ color: "var(--color-muted)", fontSize: "0.9rem" }}>Chưa có đơn hàng nào trong hệ thống.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Mã đơn</th>
                    <th>Khách hàng</th>
                    <th>Trạng thái</th>
                    <th>Người giao</th>
                    <th>Ngày tạo</th>
                  </tr>
                </thead>
                <tbody>
                  {/* hiển thị 30 đơn hàng đầu tiên */}
                  {recentOrders.map(order => (
                    <tr key={order.id}>
                      {/* order code */}
                      <td>
                        <Link
                          href={`/orders/${order.id}`}
                          style={{ fontWeight: "600", color: "var(--color-text)", textDecoration: "none" }}
                          prefetch={false}
                        >
                          {order.orderCode}
                        </Link>
                      </td>

                      {/* customer name */}
                      <td>{order.customerName}</td>

                      {/* status */}
                      <td>
                        <span style={{
                          fontSize: "0.75rem",
                          fontWeight: "600",
                          padding: "0.2rem 0.5rem",
                          borderRadius: "999px",
                          background: `${STATUS_COLORS[order.orderStatus]}`,
                          color: STATUS_TEXT_COLORS[order.orderStatus]
                        }}>
                          {STATUS_LABELS[order.orderStatus]}
                        </span>
                      </td>

                      {/* delivery person name */}
                      <td style={{ fontSize: "0.85rem", color: "var(--color-muted)" }}>
                        {order.deliveryPerson?.name || "—"}
                      </td>

                      {/* created at */}
                      <td style={{ fontSize: "0.85rem", color: "var(--color-muted)" }}>
                        {formatDateTime(order.createdAt)}
                      </td>
                    </tr>
                  ))}

                  {/* hiển thị nút load thêm khi còn đơn hàng */}
                  <RecentOrdersSentinel hasMore={hasMore} currentLimit={limit} />
                </tbody>
              </table>
            </div>
          )
        }
      </div >
    </section >
  );
}
