import Link from "next/link";
import { AlertCircle, ArrowLeft, Inbox, Scissors, ShieldAlert } from "lucide-react";
import { getProductionCapabilities, getProductionQueue, type ProductionQueueItem } from "@/modules/orders/productionQueries";
import type { ProductionSearchParams } from "./productionPageData";
import { ProductionQueue } from "./ProductionQueue";
import { queueHref, queuePath } from "./queueLocation";
import styles from "./production.module.css";


function nextActionHint(actions: ProductionQueueItem["allowedActions"]): string | null {
  if (actions.includes("CREATE_CUT_ORDER")) return "Cần lập lệnh cắt";
  if (actions.includes("CONFIRM_SUPPLIER_ORDER")) return "Cần đặt NCC";
  if (actions.includes("START_PULLING")) return "Cần kéo hàng";
  if (actions.includes("CONFIRM_WAREHOUSE_RECEIPT") || actions.includes("UPLOAD_RECEIPT")) {
    return "Cần chứng từ & nhập kho";
  }
  if (actions.includes("START_CUTTING")) return "Cần bắt đầu cắt";
  if (actions.includes("FINISH_CUTTING")) return "Cần xác nhận đã cắt";
  return null;
}

function QueueHeader() {
  return (
    <header className={styles.headerCard}>
      <div className={styles.headerTitleGroup}>
        <h1 className={styles.title} id="production-queue-title" tabIndex={-1}>
          <Scissors size={22} className={styles.titleIcon} aria-hidden="true" />
          <span>Hàng chờ sản xuất</span>
        </h1>
        <p className={styles.description}>
          Theo dõi các đơn thiếu hàng cần lập lệnh cắt, đặt nhà cung cấp, nhập kho và gia công cắt.
        </p>
      </div>
      <div className={styles.headerActions}>
        <Link href="/orders" className={styles.secondaryBtn} prefetch={false}>
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Danh sách đơn hàng</span>
        </Link>
      </div>
    </header>
  );
}

export default async function ProductionQueuePage({ searchParams }: { searchParams: Promise<ProductionSearchParams> }) {
  const { beforeOrderId: rawCursor, q } = await searchParams;
  const search = typeof q === "string" ? q.trim().slice(0, 64) : "";
  let beforeOrderId: number | undefined;
  const caps = await getProductionCapabilities().catch(() => null);
  if (caps && !caps.canViewQueue) {
      return (
        <main className={styles.container}>
          <QueueHeader />
          <div className={styles.stateCard}>
            <div className={`${styles.stateIcon} ${styles.stateIconError}`} aria-hidden="true">
              <ShieldAlert size={24} />
            </div>
            <p role="alert" className={styles.stateMessage}>Bạn không có quyền xem hàng chờ sản xuất.</p>
            <Link href="/" className={styles.primaryBtn}>Về trang chính</Link>
          </div>
        </main>
      );
    }
    if (rawCursor !== undefined) {
      if (typeof rawCursor !== "string" || !/^[1-9]\d{0,9}$/.test(rawCursor) || Number(rawCursor) > 2_147_483_647) {
        return (
          <main className={styles.container}>
            <QueueHeader />
            <div className={styles.stateCard}>
              <div className={`${styles.stateIcon} ${styles.stateIconError}`} aria-hidden="true">
                <AlertCircle size={24} />
              </div>
              <p role="alert" className={styles.stateMessage}>Trang không hợp lệ.</p>
              <Link href={queuePath} className={styles.primaryBtn}>Về trang đầu</Link>
            </div>
          </main>
        );
      }
      beforeOrderId = Number(rawCursor);
    }
  const result = caps ? await getProductionQueue(beforeOrderId === undefined ? {} : { beforeOrderId }).catch(() => null) : null;
  if (!result) {
    return (
      <main className={styles.container}>
        <QueueHeader />
        <div className={styles.stateCard}>
          <div className={`${styles.stateIcon} ${styles.stateIconError}`} aria-hidden="true">
            <AlertCircle size={24} />
          </div>
          <p role="alert" className={styles.stateMessage}>Không tải được hàng chờ sản xuất.</p>
          <Link href={queueHref(beforeOrderId, search)} className={styles.primaryBtn}>
            Thử tải lại
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.container}>
      <QueueHeader />

      {result.items.length === 0 && (
        <div className={styles.stateCard}>
          <div className={styles.stateIcon} aria-hidden="true">
            <Inbox size={24} />
          </div>
          <p className={styles.stateMessage}>Chưa có hàng chờ xử lý ở trang này.</p>
        </div>
      )}
      <ProductionQueue key={beforeOrderId ?? 0} cursor={beforeOrderId} initialSearch={search}
        next={result.nextBeforeOrderId} items={result.items.map(item => ({
          orderId: item.orderId, orderCode: item.orderCode, stage: item.stage,
          case: item.case && { caseId: item.case.caseId, cycle: item.case.cycle },
          hint: nextActionHint(item.allowedActions),
        }))} />
    </main>
  );
}
