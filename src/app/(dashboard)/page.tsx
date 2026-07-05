import styles from "./page.module.css";
import { prisma } from "@/infrastructure/db";
import { formatDateTime } from "@/shared/utils/data";
import Link from "next/link";
import { Package, Truck, CheckCircle, Clock } from "lucide-react";
import { OrderStatus, PaymentStatus } from "@prisma/client";
import { auth } from "@/infrastructure/auth";

export default async function DashboardHomePage() {
  const session = await auth();

  // Thống kê đơn hàng (tổng quan)
  const totalOrders = await prisma.order.count();

  const deliveringOrders = await prisma.order.count({
    where: { orderStatus: OrderStatus.DELIVERING }
  });

  const deliveredOrders = await prisma.order.count({
    where: { orderStatus: OrderStatus.DELIVERED }
  });

  const pendingOrders = await prisma.order.count({
    where: {
      orderStatus: {
        in: [OrderStatus.CREATED, OrderStatus.PREPARING, OrderStatus.PREPARED]
      }
    }
  });

  // Lấy 5 đơn hàng mới nhất
  const recentOrders = await prisma.order.findMany({
    take: 5,
    orderBy: { createdAt: "desc" },
    include: {
      deliveryPerson: { select: { name: true } }
    }
  });

  // Hàm chuyển đổi tiếng Việt cho trạng thái
  const formatOrderStatus = (status: OrderStatus) => {
    switch (status) {
      case 'CREATED': return 'Mới tạo';
      case 'NO_STOCK': return 'Hết hàng';
      case 'PREPARING': return 'Đang chuẩn bị';
      case 'PREPARED': return 'Đã soạn xong';
      case 'DELIVERING': return 'Đang giao';
      case 'DELIVERED': return 'Đã giao';
      case 'SELF_PICKUP': return 'Khách tự lấy';
      case 'CANCELLED': return 'Đã hủy';
      default: return status;
    }
  };

  const getStatusColor = (status: OrderStatus) => {
    switch (status) {
      case 'CREATED': return '#3b82f6';
      case 'DELIVERING': return '#eab308';
      case 'DELIVERED': return '#22c55e';
      case 'CANCELLED': return '#ef4444';
      default: return '#6b7280';
    }
  };

  return (
    <section className={styles.page}>
      <div className={styles.hero}>
        <h2 className={styles.title}>Tổng quan hệ thống</h2>
        <p className={styles.description}>
          Xin chào <strong>{session?.user?.name}</strong>, dưới đây là tình hình hoạt động của các đơn hàng trong hệ thống hôm nay.
        </p>
      </div>

      {/* Thống kê nhanh */}
      <div className={styles.cards}>
        <article className={styles.card}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
            <Package size={20} color="#3b82f6" />
            <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Tổng đơn hàng</h3>
          </div>
          <p style={{ fontSize: "2rem", fontWeight: "700", color: "var(--color-text)", margin: 0 }}>{totalOrders}</p>
        </article>

        <article className={styles.card}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
            <Clock size={20} color="#8b5cf6" />
            <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Đang chờ xử lý</h3>
          </div>
          <p style={{ fontSize: "2rem", fontWeight: "700", color: "var(--color-text)", margin: 0 }}>{pendingOrders}</p>
        </article>

        <article className={styles.card}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
            <Truck size={20} color="#eab308" />
            <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Đang vận chuyển</h3>
          </div>
          <p style={{ fontSize: "2rem", fontWeight: "700", color: "var(--color-text)", margin: 0 }}>{deliveringOrders}</p>
        </article>

        <article className={styles.card}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
            <CheckCircle size={20} color="#22c55e" />
            <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--color-muted)" }}>Đã hoàn thành</h3>
          </div>
          <p style={{ fontSize: "2rem", fontWeight: "700", color: "var(--color-text)", margin: 0 }}>{deliveredOrders}</p>
        </article>
      </div>

      {/* Đơn hàng gần đây */}
      <div className={styles.recentOrdersSection} style={{ marginTop: "1rem", background: "var(--color-surface)", border: "1px solid var(--color-border)", padding: "1.5rem", borderRadius: "1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
          <h3 style={{ fontSize: "1.25rem", margin: 0 }}>Đơn hàng mới nhất</h3>
          <Link href="/orders" style={{ fontSize: "0.875rem", color: "var(--color-primary)", fontWeight: "600", textDecoration: "none" }}>
            Xem tất cả &rarr;
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <p style={{ color: "var(--color-muted)", fontSize: "0.9rem" }}>Chưa có đơn hàng nào trong hệ thống.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--color-border)", color: "var(--color-muted)", fontSize: "0.85rem" }}>
                  <th style={{ padding: "0.75rem 0", fontWeight: "600" }}>Mã đơn</th>
                  <th style={{ padding: "0.75rem 0", fontWeight: "600" }}>Khách hàng</th>
                  <th style={{ padding: "0.75rem 0", fontWeight: "600" }}>Trạng thái</th>
                  <th style={{ padding: "0.75rem 0", fontWeight: "600" }}>Người giao</th>
                  <th style={{ padding: "0.75rem 0", fontWeight: "600" }}>Ngày tạo</th>
                </tr>
              </thead>
              <tbody>
                {recentOrders.map(order => (
                  <tr key={order.id} style={{ borderBottom: "1px solid var(--color-bg)" }}>
                    <td style={{ padding: "0.75rem 0" }}>
                      <Link href={`/orders/${order.id}`} style={{ fontWeight: "600", color: "var(--color-text)", textDecoration: "none" }}>
                        {order.orderCode}
                      </Link>
                    </td>
                    <td style={{ padding: "0.75rem 0", fontSize: "0.9rem" }}>{order.customerName}</td>
                    <td style={{ padding: "0.75rem 0" }}>
                      <span style={{
                        fontSize: "0.75rem",
                        fontWeight: "600",
                        padding: "0.2rem 0.5rem",
                        borderRadius: "999px",
                        background: `${getStatusColor(order.orderStatus)}15`,
                        color: getStatusColor(order.orderStatus)
                      }}>
                        {formatOrderStatus(order.orderStatus)}
                      </span>
                    </td>
                    <td style={{ padding: "0.75rem 0", fontSize: "0.85rem", color: "var(--color-muted)" }}>
                      {order.deliveryPerson?.name || "—"}
                    </td>
                    <td style={{ padding: "0.75rem 0", fontSize: "0.85rem", color: "var(--color-muted)" }}>
                      {formatDateTime(order.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
