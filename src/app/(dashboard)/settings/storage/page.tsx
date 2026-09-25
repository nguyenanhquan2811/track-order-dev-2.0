import Link from "next/link";
import { Database, HardDrive, Images, PackageOpen, ShieldCheck } from "lucide-react";
import { getStorageDashboard } from "@/modules/storage-management/queries";
import {
  ORDER_STATUS_LABELS,
  RUN_STATUS_LABELS,
  TRIGGER_LABELS,
  formatBytes,
  formatHcmDateTime,
} from "@/modules/storage-management/presentation";
import styles from "./page.module.css";
import {
DEFAULT_RETENTION_DAYS 
} from "@/modules/storage-management/constants";

export const metadata = { title: "Dung lượng dữ liệu | Thuận Phúc Track Order" };
export const dynamic = "force-dynamic";

function UsageCard({
  title,
  icon,
  usage,
}: {
  title: string;
  icon: React.ReactNode;
  usage: Awaited<ReturnType<typeof getStorageDashboard>>["database"];
}) {
  return (
    <article className={`${styles.card} ${styles[usage.level]}`}>
      <div className={styles.cardHeading}>{icon}<h2>{title}</h2></div>
      <strong className={styles.bigValue}>{usage.percent.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%</strong>
      <div className={styles.progress} aria-label={`${title}: ${usage.percent}%`}>
        <span style={{ width: `${Math.min(100, usage.percent)}%` }} />
      </div>
      <p>{formatBytes(usage.usedBytes)} / {formatBytes(usage.limitBytes)}</p>
      <small>{usage.level === "cleanup" ? "Đã chạm ngưỡng tự dọn dẹp" : usage.level === "warning" ? "Đang ở ngưỡng cảnh báo" : "Dung lượng bình thường"}</small>
    </article>
  );
}

export default async function StorageDashboardPage() {
  const data = await getStorageDashboard();
  return (
    <section className={styles.container}>
      <header className={styles.headerCard}>
        <div>
          <h1><HardDrive size={25} /> Quản lý dung lượng</h1>
          <p>Theo dõi Database, storage và lịch sử cleanup đơn hàng.</p>
        </div>
        <span className={data.autoCleanupEnabled ? styles.enabled : styles.disabled}>
          <ShieldCheck size={17} /> Auto cleanup: {data.autoCleanupEnabled ? "Đang bật" : "Đang tắt"}
        </span>
      </header>

      <div className={styles.usageGrid}>
        <UsageCard title="Database" icon={<Database size={21} />} usage={data.database} />
        <UsageCard title="Storage" icon={<HardDrive size={21} />} usage={data.storage} />
      </div>

      <div className={styles.statsGrid}>
        <article className={styles.stat}><PackageOpen /><div><span>Tổng đơn hàng</span><strong>{data.orderCount.toLocaleString("vi-VN")}</strong></div></article>
        <article className={styles.stat}><Images /><div><span>Ảnh giao hàng</span><strong>{data.photoCount.toLocaleString("vi-VN")}</strong><small>{formatBytes(data.photoBytes)}</small></div></article>
        <article className={styles.stat}><ShieldCheck /><div><span>Đủ điều kiện để dọn dẹp(Hơn {DEFAULT_RETENTION_DAYS} ngày)</span><strong>{data.eligibleOrderCount.toLocaleString("vi-VN")}</strong></div></article>
      </div>

      <article className={styles.panel}>
        <h2>Đơn hàng theo trạng thái</h2>
        <div className={styles.statusGrid}>
          {Object.entries(data.ordersByStatus).map(([status, count]) => (
            <div key={status}><span>{ORDER_STATUS_LABELS[status as keyof typeof ORDER_STATUS_LABELS]}</span><strong>{count.toLocaleString("vi-VN")}</strong></div>
          ))}
        </div>
      </article>

      <article className={styles.panel}>
        <h2>Tình trạng cleanup</h2>
        <dl className={styles.definitionGrid}>
          <div><dt>Kiểm tra gần nhất</dt><dd>{formatHcmDateTime(data.lastCheckedAt)}</dd></div>
          <div><dt>Thành công gần nhất</dt><dd>{formatHcmDateTime(data.lastSucceededAt)}</dd></div>
          <div><dt>Lỗi gần nhất</dt><dd>{data.lastError ?? "Không có"}</dd></div>
          <div><dt>Thời điểm lỗi</dt><dd>{formatHcmDateTime(data.lastFailedAt)}</dd></div>
        </dl>
        <p className={styles.note}>Database có thể chưa giảm ngay sau khi chạy cleanup. Nếu vẫn từ 90% trở lên, hệ thống sẽ tạo run mới vào ngày tiếp theo.</p>
      </article>

      <article className={styles.panel}>
        <h2>Lịch sử cleanup</h2>
        {data.runs.length === 0 ? (
          <p className={styles.empty}>Chưa có cleanup run.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Ngày</th>
                  <th>Kích hoạt</th>
                  <th>Trạng thái</th>
                  <th>Đã xóa dữ liệu / yêu cầu</th>
                  <th>Xác nhận cả dữ liệu và tệp</th>
                  <th>Storage giải phóng</th>
                  <th><span className={styles.visuallyHidden}>Thao tác</span></th>
                </tr>
              </thead>
              <tbody>
                {data.runs.map((run) => (
                  <tr key={run.id}>
                    <td data-label="Ngày">
                      <span className={styles.cellDate}>{run.runDate}</span>
                    </td>
                    <td data-label="Kích hoạt">
                      <span className={styles.triggerBadge}>{TRIGGER_LABELS[run.trigger]}</span>
                    </td>
                    <td data-label="Trạng thái">
                      <span
                        className={`${styles.badge} ${
                          run.status === "COMPLETED"
                            ? styles.badgeSuccess
                            : run.status === "FAILED"
                            ? styles.badgeDanger
                            : run.status === "PROCESSING" || run.status === "WAITING_STORAGE"
                            ? styles.badgeWarning
                            : ""
                        }`}
                      >
                        {RUN_STATUS_LABELS[run.status]}
                      </span>
                    </td>
                    <td data-label="Đã xóa dữ liệu / yêu cầu">
                      <span>{run.deletedCount} / {run.requestedCount}</span>
                    </td>
                    <td data-label="Xác nhận dữ liệu và tệp">
                      <span>{run.completedCount} / {run.requestedCount}</span>
                    </td>
                    <td data-label="Storage giải phóng">
                      <strong className={styles.cellFreed}>{formatBytes(run.confirmedFreedBytes)}</strong>
                    </td>
                    <td data-label="Thao tác" className={styles.cellAction}>
                      <Link href={`/settings/storage/${run.id}`} className={styles.detailLink}>
                        Xem chi tiết →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>
    </section>
  );
}
