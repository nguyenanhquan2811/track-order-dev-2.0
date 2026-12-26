import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Filter,
  Inbox,
  RotateCcw,
  Search,
  StickyNote,
} from "lucide-react";
import { requireActor } from "@/modules/authz";
import { getComplaintList } from "@/modules/complaints/queries";
import {
  COMPLAINT_RESOLUTION_LABELS,
  COMPLAINT_STATUS_LABELS,
  summarizeComplaintDecision,
} from "@/modules/complaints/domain/labels";
import {
  STATUS_COLORS,
  STATUS_LABELS,
  STATUS_TEXT_COLORS,
} from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import DashboardRealtimeRefresh from "../DashboardRealtimeRefresh";
import styles from "./page.module.css";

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
  const activeTab = params.mine === "1" ? "mine" : params.status || "all";

  const result = await getComplaintList(actor, {
    search: params.search,
    status: params.status,
    resolution: params.resolution,
    mine: params.mine,
    cursor: params.cursor,
    take: 30,
  });

  if (!result.success) {
    return (
      <section className={styles.container}>
        <div className={styles.errorBox} role="alert">
          {result.error.message}
        </div>
      </section>
    );
  }

  const { items, hasMore, nextCursor } = result.data;

  const currentQuery = new URLSearchParams();
  if (params.search) currentQuery.set("search", params.search);
  if (params.status) currentQuery.set("status", params.status);
  if (params.resolution) currentQuery.set("resolution", params.resolution);
  if (params.mine) currentQuery.set("mine", params.mine);
  const returnToPath = currentQuery.size ? `/complaints?${currentQuery.toString()}` : "/complaints";
  const returnToEncoded = encodeURIComponent(returnToPath);

  const nextQuery = new URLSearchParams(currentQuery);
  if (nextCursor) nextQuery.set("cursor", String(nextCursor));

  const hasActiveFilters = Boolean(
    params.search || params.status || params.resolution || params.mine,
  );

  return (
    <section className={styles.container}>
      <DashboardRealtimeRefresh />

      {/* Header Card */}
      <div className={styles.headerCard}>
        <div className={styles.headerTitleGroup}>
          <h1 className={styles.title}>
            <AlertTriangle size={24} className={styles.titleIcon} aria-hidden="true" />
            {params.mine === "1"
              ? "Phiếu khiếu nại cần xử lý"
              : "Danh sách phiếu khiếu nại"}
          </h1>
          <p className={styles.description}>
            Theo dõi tiến độ xử lý phiếu khiếu nại (KN) và đơn giao bù/đổi liên kết theo phạm vi phân quyền.
          </p>
        </div>
      </div>

      {/* Filter Card */}
      <div className={styles.filterCard}>
        <div className={styles.quickTabsContainer}>
          <nav className={styles.tabsGroup} aria-label="Lọc nhanh trạng thái khiếu nại">
            {QUICK_TABS.map((tab) => (
              <Link
                key={tab.key}
                href={tab.href}
                className={`${styles.tabBtn} ${activeTab === tab.key ? styles.activeTab : ""}`}
                prefetch={false}
              >
                {tab.label}
              </Link>
            ))}
          </nav>
        </div>

        <form method="GET" action="/complaints" className={styles.filterForm} role="search">
          <div className={styles.filterGrid}>
            <div className={styles.inputGroup}>
              <label htmlFor="complaints-search" className={styles.inputLabel}>
                Tìm kiếm
              </label>
              <div className={styles.searchInputWrapper}>
                <Search size={16} className={styles.searchIcon} aria-hidden="true" />
                <input
                  id="complaints-search"
                  type="text"
                  name="search"
                  defaultValue={params.search ?? ""}
                  placeholder="Mã KN, mã BH, tên khách, nội dung..."
                  className={`${styles.input} ${styles.searchInput}`}
                  autoComplete="off"
                />
              </div>
            </div>

            <div className={styles.inputGroup}>
              <label htmlFor="complaints-mine" className={styles.inputLabel}>
                Phạm vi việc
              </label>
              <select
                id="complaints-mine"
                name="mine"
                defaultValue={params.mine ?? ""}
                className={styles.select}
              >
                <option value="">Tất cả trong phạm vi</option>
                <option value="1">Cần tôi xử lý</option>
              </select>
            </div>

            <div className={styles.inputGroup}>
              <label htmlFor="complaints-status" className={styles.inputLabel}>
                Trạng thái phiếu
              </label>
              <select
                id="complaints-status"
                name="status"
                defaultValue={params.status ?? ""}
                className={styles.select}
              >
                <option value="">Tất cả trạng thái</option>
                {Object.entries(COMPLAINT_STATUS_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.inputGroup}>
              <label htmlFor="complaints-resolution" className={styles.inputLabel}>
                Hướng xử lý
              </label>
              <select
                id="complaints-resolution"
                name="resolution"
                defaultValue={params.resolution ?? ""}
                className={styles.select}
              >
                <option value="">Tất cả hướng xử lý</option>
                {Object.entries(COMPLAINT_RESOLUTION_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={styles.filterActions}>
            <button type="submit" className={styles.submitBtn}>
              <Filter size={16} aria-hidden="true" />
              Lọc kết quả
            </button>

            <Link href="/complaints" className={styles.resetBtn} prefetch={false}>
              <RotateCcw size={16} aria-hidden="true" />
              Xóa bộ lọc
            </Link>
          </div>
        </form>
      </div>

      {/* Table Card */}
      <div className={styles.tableCard}>
        <div className={styles.tableToolbar}>
          <span className={styles.toolbarCount}>
            Đang hiển thị <strong>{items.length}</strong> phiếu khiếu nại
          </span>
          {hasActiveFilters && (
            <span className={styles.activeFilterPill}>Đang áp dụng bộ lọc</span>
          )}
        </div>

        {items.length === 0 ? (
          <div className={styles.emptyState}>
            <Inbox size={32} aria-hidden="true" />
            <h2 className={styles.emptyTitle}>Không có phiếu khiếu nại phù hợp</h2>
            <p style={{ margin: 0 }}>
              {hasActiveFilters
                ? "Thử từ khóa khác hoặc bấm Xóa bộ lọc để xem toàn bộ phiếu."
                : "Chưa phát sinh phiếu khiếu nại nào trong phạm vi của bạn."}
            </p>
          </div>
        ) : (
          <>
            <div className={styles.tableContainer}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th className={styles.stickyCodeHeader}>Mã KN</th>
                    <th>Đơn gốc</th>
                    <th>Khách hàng</th>
                    <th>Trạng thái</th>
                    <th>Luồng xử lý &amp; Nội dung</th>
                    <th>Đơn bù/đổi</th>
                    <th>Cập nhật</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const summary = summarizeComplaintDecision(item);
                    const tone =
                      styles[`status_${item.status.toLowerCase()}` as keyof typeof styles] ?? "";
                    const isResolved = item.status === "RESOLVED";
                    const complaintHref = `/orders/${item.order.id}/complaints/${item.id}?returnTo=${returnToEncoded}`;

                    return (
                      <tr key={item.id} className={isResolved ? styles.resolvedRow : undefined}>
                        <td className={styles.stickyCodeCell}>
                          <Link
                            href={complaintHref}
                            className={styles.knCodeLink}
                            prefetch={false}
                          >
                            {item.code}
                          </Link>
                        </td>

                        <td>
                          <Link
                            href={`/orders/${item.order.id}?returnTo=${returnToEncoded}`}
                            className={styles.orderLink}
                            prefetch={false}
                          >
                            {item.order.orderCode}
                          </Link>
                        </td>

                        <td>
                          <div className={styles.customerName}>{item.order.customerName}</div>
                          <div className={styles.subMeta}>
                            Sales: {item.order.createdBy.name}
                          </div>
                        </td>

                        <td>
                          <span className={`${styles.statusPill} ${tone}`}>
                            {COMPLAINT_STATUS_LABELS[item.status]}
                          </span>
                        </td>

                        <td>
                          <div className={styles.flowCell}>
                            {summary ? (
                              <span className={styles.flowDecision}>{summary}</span>
                            ) : (
                              <span className={styles.emptyNote}>Chưa chốt kết luận</span>
                            )}
                            <div className={styles.noteCard} title={item.note}>
                              <StickyNote
                                size={13}
                                style={{ flexShrink: 0, marginTop: 1 }}
                                aria-hidden="true"
                              />
                              <span className={styles.noteText}>{item.note}</span>
                            </div>
                          </div>
                        </td>

                        <td>
                          {item.replacementOrder ? (
                            <div className={styles.childOrderStack}>
                              <Link
                                href={`/orders/${item.replacementOrder.id}?returnTo=${returnToEncoded}`}
                                className={styles.orderLink}
                                prefetch={false}
                              >
                                {item.replacementOrder.orderCode}
                              </Link>
                              <span
                                className={styles.orderStatusMini}
                                style={{
                                  backgroundColor:
                                    STATUS_COLORS[item.replacementOrder.orderStatus],
                                  color:
                                    STATUS_TEXT_COLORS[item.replacementOrder.orderStatus],
                                }}
                              >
                                {STATUS_LABELS[item.replacementOrder.orderStatus]}
                              </span>
                            </div>
                          ) : (
                            <span className={styles.emptyNote}>—</span>
                          )}
                        </td>

                        <td className={styles.timeCell}>
                          <div>{formatDateTime(item.updatedAt)}</div>
                          <div className={styles.subMeta}>{item._count.photos} ảnh</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {(params.cursor || (hasMore && nextCursor)) && (
              <div className={styles.paginationFooter}>
                <span>
                  {params.cursor
                    ? "Đang xem trang tiếp theo"
                    : `Hiển thị ${items.length} phiếu mới nhất`}
                </span>
                <div className={styles.filterActions}>
                  {params.cursor && (
                    <Link href={returnToPath} className={styles.resetBtn} prefetch={false}>
                      Trang đầu
                    </Link>
                  )}
                  {hasMore && nextCursor && (
                    <Link
                      href={`/complaints?${nextQuery.toString()}`}
                      className={styles.submitBtn}
                      prefetch={false}
                    >
                      Xem thêm
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
