import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, Inbox, Scissors, ShieldAlert } from "lucide-react";
import { getProductionCapabilities, getProductionQueue, type ProductionQueueItem } from "@/modules/orders/productionQueries";
import type { ProductionSearchParams } from "./productionPageData";
import { productionStageLabel } from "./productionPresentation";
import styles from "./production.module.css";

const queuePath = "/orders/production";
const pageHref = (beforeOrderId: number) => `${queuePath}?beforeOrderId=${beforeOrderId}`;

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
        <h1 className={styles.title}>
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
  const { beforeOrderId: rawCursor } = await searchParams;
  let beforeOrderId: number | undefined;
  let result;
  try {
    const { canViewQueue } = await getProductionCapabilities();
    if (!canViewQueue) {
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
    result = await getProductionQueue(beforeOrderId === undefined ? {} : { beforeOrderId });
  } catch {
    return (
      <main className={styles.container}>
        <QueueHeader />
        <div className={styles.stateCard}>
          <div className={`${styles.stateIcon} ${styles.stateIconError}`} aria-hidden="true">
            <AlertCircle size={24} />
          </div>
          <p role="alert" className={styles.stateMessage}>Không tải được hàng chờ sản xuất.</p>
          <Link href={beforeOrderId === undefined ? queuePath : pageHref(beforeOrderId)} className={styles.primaryBtn}>
            Thử tải lại
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.container}>
      <QueueHeader />

      {result.items.length === 0 ? (
        <div className={styles.stateCard}>
          <div className={styles.stateIcon} aria-hidden="true">
            <Inbox size={24} />
          </div>
          <p className={styles.stateMessage}>Chưa có hàng chờ xử lý ở trang này.</p>
        </div>
      ) : (
        <section className={styles.card} aria-label="Danh sách hàng chờ sản xuất">
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Danh sách xử lý</h2>
            <span className={styles.countPill}>{result.items.length} đơn</span>
          </div>
          <ul className={styles.queueList}>
            {result.items.map((item) => {
              const stageClass = styles[`stage_${item.stage}` as keyof typeof styles] ?? "";
              const actionHint = nextActionHint(item.allowedActions);
              return (
                <li key={item.orderId} className={styles.queueItem}>
                  <Link
                    href={item.case ? `${queuePath}/${item.case.caseId}` : `/orders/${item.orderId}`}
                    prefetch={false}
                    className={styles.queueLink}
                  >
                    <div className={styles.queueMain}>
                      <span className={styles.orderCodeChip}>{item.orderCode}</span>
                      <div className={styles.queueMeta}>
                        <span className={`${styles.stagePill} ${stageClass}`}>
                          {productionStageLabel[item.stage]}
                        </span>
                        {item.case && <span className={styles.cycleBadge}>Lượt {item.case.cycle}</span>}
                        {actionHint ? (
                          <span className={styles.actionHintBadge}>{actionHint}</span>
                        ) : (
                          <span className={styles.waitingHintBadge}>Đang chờ bộ phận khác</span>
                        )}
                      </div>
                    </div>
                    <span className={styles.queueOpenCue}>
                      <span>Mở hồ sơ</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(beforeOrderId !== undefined || result.nextBeforeOrderId !== null) && (
        <nav aria-label="Phân trang hàng chờ" className={styles.pagination}>
          <div>
            {beforeOrderId !== undefined && (
              <Link href={queuePath} className={styles.secondaryBtn}>
                <ArrowLeft size={15} aria-hidden="true" />
                <span>Về trang đầu</span>
              </Link>
            )}
          </div>
          <div>
            {result.nextBeforeOrderId !== null && (
              <Link href={pageHref(result.nextBeforeOrderId)} className={styles.primaryBtn}>
                <span>Trang sau</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            )}
          </div>
        </nav>
      )}
    </main>
  );
}
