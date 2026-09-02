import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, History } from "lucide-react";
import { getStorageCleanupRun } from "@/modules/storage-management/queries";
import {
  ITEM_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  RUN_STATUS_LABELS,
  TRIGGER_LABELS,
  formatBytes,
  formatHcmDateTime,
} from "@/modules/storage-management/presentation";
import styles from "../page.module.css";

export const dynamic = "force-dynamic";

export default async function StorageCleanupRunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  const run = await getStorageCleanupRun(runId);
  if (!run) notFound();

  return (
    <section className={styles.container}>
      <header className={styles.headerCard}>
        <div>
          <Link className={styles.backLink} href="/settings/storage"><ArrowLeft size={17} /> Quay lại dung lượng</Link>
          <h1><History size={25} /> Cleanup ngày {run.runDate}</h1>
          <p>{TRIGGER_LABELS[run.trigger]} · {RUN_STATUS_LABELS[run.status]}</p>
        </div>
      </header>

      <article className={styles.panel}>
        <dl className={styles.definitionGrid}>
          <div><dt>Bắt đầu</dt><dd>{formatHcmDateTime(run.startedAt)}</dd></div>
          <div><dt>Kết thúc</dt><dd>{formatHcmDateTime(run.finishedAt)}</dd></div>
          <div><dt>Database trước / sau</dt><dd>{formatBytes(run.databaseBytesBefore)} / {run.databaseBytesAfter ? formatBytes(run.databaseBytesAfter) : "Chưa đo"}</dd></div>
          <div><dt>Storage trước / sau</dt><dd>{formatBytes(run.storageBytesBefore)} / {run.storageBytesAfter ? formatBytes(run.storageBytesAfter) : "Chưa đo"}</dd></div>
          <div><dt>Đã xóa / bỏ qua / lỗi</dt><dd>{run.deletedCount} / {run.skippedCount} / {run.failedCount}</dd></div>
          <div><dt>Storage xác nhận giải phóng</dt><dd>{formatBytes(run.confirmedFreedBytes)}</dd></div>
        </dl>
        {run.lastError && <p className={styles.error}>Lỗi gần nhất: {run.lastError}</p>}
      </article>

      <article className={styles.panel}>
        <h2>Danh sách Order snapshot ({run.items.length})</h2>
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th>Order</th><th>Trạng thái gốc</th><th>Ngày tạo</th><th>Xử lý</th><th>Tệp / ảnh</th><th>Giải phóng</th><th>Retry</th></tr></thead>
            <tbody>{run.items.map((item) => (
              <tr key={item.id}>
                <td><strong>{item.orderCode}</strong><small>#{item.orderId}</small></td>
                <td>{ORDER_STATUS_LABELS[item.orderStatus]}</td><td>{formatHcmDateTime(item.orderCreatedAt)}</td>
                <td><span className={styles.badge}>{ITEM_STATUS_LABELS[item.status]}</span>{item.lastError && <small>{item.lastError}</small>}</td>
                <td>{item.fileCount} / {item.photoCount}</td><td>{formatBytes(item.confirmedFreedBytes)}</td><td>{item.attemptCount}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </article>
    </section>
  );
}
