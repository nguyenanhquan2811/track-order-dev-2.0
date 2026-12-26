import Link from "next/link";
import { requireActor } from "@/modules/authz";
import { getComplaintList } from "@/modules/complaints/queries";
import {
  COMPLAINT_STATUS_LABELS,
  summarizeComplaintDecision,
} from "@/modules/complaints/domain/labels";
import { STATUS_LABELS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { AlertTriangle, ArrowRight, Search } from "lucide-react";
import styles from "../orders/[id]/complaints/complaints.module.css";

const QUICK_TABS = [
  { key: "mine", label: "Cần tôi xử lý", href: "/complaints?mine=1" },
  { key: "all", label: "Tất cả", href: "/complaints" },
  { key: "CREATED", label: "Đã tạo", href: "/complaints?status=CREATED" },
  { key: "INVESTIGATING", label: "Đang kiểm tra", href: "/complaints?status=INVESTIGATING" },
  { key: "INFORMED", label: "Đã thông tin", href: "/complaints?status=INFORMED" },
  { key: "PROCESSING", label: "Đang xử lý", href: "/complaints?status=PROCESSING" },
  { key: "RESOLVED", label: "Đã xử lý", href: "/complaints?status=RESOLVED" },
  { key: "CANCELLED", label: "Đã huỷ", href: "/complaints?status=CANCELLED" },
] as const;

export default async function ComplaintsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const actor = await requireActor();
  const params = await searchParams;
  const activeTab = params.mine === "1" ? "mine" : (params.status || "all");
  const result = await getComplaintList(actor, {
    search: params.search,
    status: params.status,
    mine: params.mine,
    cursor: params.cursor,
    take: 30,
  });

  if (!result.success) {
    return (
      <section className={styles.wrapper}>
        <div className={`${styles.feedback} ${styles.feedbackError}`} role="alert">
          {result.error.message}
        </div>
      </section>
    );
  }

  const { items, hasMore, nextCursor } = result.data;
  const nextQuery = new URLSearchParams();
  if (params.search) nextQuery.set("search", params.search);
  if (params.status) nextQuery.set("status", params.status);
  if (params.mine) nextQuery.set("mine", params.mine);
  if (nextCursor) nextQuery.set("cursor", String(nextCursor));

  return (
    <section className={styles.wrapper}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle size={22} aria-hidden="true" />
            Danh sách khiếu nại
          </h1>
          <p className={styles.muted} style={{ margin: "4px 0 0" }}>
            Theo dõi toàn bộ phiếu khiếu nại (KN) và đơn giao bù/đổi liên kết.
          </p>
        </div>
      </div>

      <div className={styles.tabs} role="navigation" aria-label="Lọc trạng thái khiếu nại">
        {QUICK_TABS.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            className={`${styles.tabLink} ${activeTab === tab.key ? styles.tabLinkActive : ""}`}
            prefetch={false}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      <form action="/complaints" className={styles.btnRow} role="search">
        {params.status && <input type="hidden" name="status" value={params.status} />}
        {params.mine && <input type="hidden" name="mine" value={params.mine} />}
        <input
          type="search"
          name="search"
          defaultValue={params.search ?? ""}
          placeholder="Tìm theo mã BH, mã KN, tên khách hoặc ghi chú..."
          className={styles.input}
          style={{ maxWidth: 420 }}
        />
        <button type="submit" className={styles.btnPrimary}>
          <Search size={15} aria-hidden="true" />
          Tìm
        </button>
        {(params.search || params.status || params.mine) && (
          <Link href="/complaints" className={styles.btnSecondary} prefetch={false}>
            Xoá lọc
          </Link>
        )}
      </form>

      <div className={styles.card}>
        {items.length === 0 ? (
          <div className={styles.emptyState}>Không có phiếu khiếu nại nào khớp bộ lọc.</div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Phiếu / Đơn gốc</th>
                  <th>Khách hàng</th>
                  <th>Trạng thái</th>
                  <th>Kết luận</th>
                  <th>Đơn bù/đổi</th>
                  <th>Cập nhật</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const summary = summarizeComplaintDecision(item);
                  const tone = styles[`status_${item.status.toLowerCase()}` as keyof typeof styles] ?? "";
                  return (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.code}</strong>
                        <div className={styles.muted}>
                          <Link href={`/orders/${item.order.id}`} prefetch={false}>
                            {item.order.orderCode}
                          </Link>
                        </div>
                      </td>
                      <td>
                        <div>{item.order.customerName}</div>
                        <small className={styles.muted}>Sale: {item.order.createdBy.name}</small>
                      </td>
                      <td>
                        <span className={`${styles.statusBadge} ${tone}`}>
                          {COMPLAINT_STATUS_LABELS[item.status]}
                        </span>
                      </td>
                      <td>
                        {summary ? (
                          <span>{summary}</span>
                        ) : (
                          <span className={styles.muted}>Chưa chốt</span>
                        )}
                        <div className={styles.muted} style={{ maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {item.note}
                        </div>
                      </td>
                      <td>
                        {item.replacementOrder ? (
                          <Link href={`/orders/${item.replacementOrder.id}`} prefetch={false}>
                            {item.replacementOrder.orderCode}
                            <div className={styles.muted}>
                              {STATUS_LABELS[item.replacementOrder.orderStatus]}
                            </div>
                          </Link>
                        ) : (
                          <span className={styles.muted}>—</span>
                        )}
                      </td>
                      <td className={styles.muted}>{formatDateTime(item.updatedAt)}</td>
                      <td>
                        <Link
                          href={`/orders/${item.order.id}/complaints/${item.id}`}
                          className={styles.btnSecondary}
                          prefetch={false}
                        >
                          Mở
                          <ArrowRight size={14} aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {hasMore && nextCursor && (
        <div className={styles.btnRow} style={{ justifyContent: "center" }}>
          <Link href={`/complaints?${nextQuery.toString()}`} className={styles.btnSecondary} prefetch={false}>
            Xem thêm
          </Link>
        </div>
      )}
    </section>
  );
}
