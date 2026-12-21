import { notFound } from "next/navigation";
import { AlertCircle, Scissors, ShieldAlert } from "lucide-react";
import { ReturnLink } from "@/shared/components/navigation/ReturnLink";
import type { ProductionStage } from "@/modules/orders/domain/productionStateMachine";
import { getProductionCapabilities, getProductionCaseDetail } from "@/modules/orders/productionQueries";
import OrderTimeline from "@/shared/components/order/OrderTimeline";
import OrderDetailRealtimeRefresh from "../../[id]/OrderDetailRealtimeRefresh";
import { ProductionPanel } from "../ProductionPanel";
import { queueReturn } from "../queueLocation";
import { dashboardReturn } from "../../../dashboardLocation";
import { loadProductionSupplierCatalog, type ProductionSearchParams } from "../productionPageData";
import { productionStageLabel } from "../productionPresentation";
import styles from "../production.module.css";

const STAGE_ORDER: readonly ProductionStage[] = [
  "AWAITING_CUT_ORDER",
  "CUT_ORDER_CREATED",
  "SUPPLIER_ORDERED",
  "PULLING",
  "WAREHOUSE_RECEIVED",
  "STOCK_READY",
];

function CaseErrorView({ message, denied = false }: { message: string; denied?: boolean }) {
  return (
    <main className={styles.caseContainer}>
      <header className={styles.headerCard}>
        <div className={styles.headerTitleGroup}>
          <h1 className={styles.title}>
            <Scissors size={22} className={styles.titleIcon} aria-hidden="true" />
            <span>Hồ sơ sản xuất</span>
          </h1>
        </div>
      </header>
      <div className={styles.stateCard}>
        <div className={`${styles.stateIcon} ${styles.stateIconError}`} aria-hidden="true">
          {denied ? <ShieldAlert size={24} /> : <AlertCircle size={24} />}
        </div>
        <p role="alert" className={styles.stateMessage}>{message}</p>
        <ReturnLink href="/orders/production" className={styles.primaryBtn}>Quay lại hàng chờ</ReturnLink>
      </div>
    </main>
  );
}

export default async function ProductionCasePage({ params, searchParams }: {
  params: Promise<{ caseId: string }>;
  searchParams: Promise<ProductionSearchParams>;
}) {
  const [{ caseId }, query] = await Promise.all([params, searchParams]);
  let data;
  try {
    const capabilities = await getProductionCapabilities();
    const detail = capabilities.canViewQueue ? await getProductionCaseDetail(caseId) : null;
    data = { detail, capabilities };
  } catch {
    return <CaseErrorView message="Không thể tải hồ sơ sản xuất." />;
  }
  const { detail, capabilities } = data;
  if (!capabilities.canViewQueue) {
    return <CaseErrorView message="Bạn không có quyền xem hồ sơ sản xuất." denied />;
  }
  if (!detail) notFound();
  const { history, ...workDetail } = detail;
  const supplierCatalog = await loadProductionSupplierCatalog(workDetail, capabilities, `/orders/production/${caseId}`, query);
  const currentStageIdx = STAGE_ORDER.indexOf(detail.stage);
  const stageClass = styles[`stage_${detail.stage}` as keyof typeof styles] ?? "";
  const dashboardTarget = dashboardReturn(query.returnTo, detail.orderId);

  return (
    <main className={styles.caseContainer}>
      <OrderDetailRealtimeRefresh orderId={detail.orderId} version={detail.orderVersion} />
      <nav className={styles.crumb} aria-label="Điều hướng hồ sơ sản xuất">
        <ReturnLink href={dashboardTarget ?? queueReturn(query.returnTo, detail.orderId)} className={styles.backLink} prefetch={false}>
          ← {dashboardTarget ? "Giám sát vận hành" : "Hàng chờ sản xuất"}
        </ReturnLink>
      </nav>

      <header className={styles.headerCard}>
        <div className={styles.headerTitleGroup}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>
              <Scissors size={22} className={styles.titleIcon} aria-hidden="true" />
              <span>Hồ sơ sản xuất · {detail.orderCode}</span>
            </h1>
            <span className={`${styles.stagePill} ${stageClass}`}>
              {productionStageLabel[detail.stage]}
            </span>
            {detail.case && <span className={styles.cycleBadge}>Đợt {detail.case.cycle}</span>}
          </div>
          <p className={styles.description}>
            Cập nhật lệnh cắt, nhà cung cấp, chứng từ nhập kho và xác nhận đã có hàng cho đơn thiếu hàng.
          </p>
        </div>
      </header>

      <section className={styles.stepperCard} aria-label="Tiến trình sản xuất">
        <ol className={styles.stepperList}>
          {STAGE_ORDER.map((stage, index) => {
            const isDone = currentStageIdx > index;
            const isCurrent = currentStageIdx === index;
            const stepClass = isDone
              ? `${styles.stepItem} ${styles.stepDone}`
              : isCurrent
                ? `${styles.stepItem} ${styles.stepCurrent}`
                : styles.stepItem;
            return (
              <li key={stage} className={stepClass} aria-current={isCurrent ? "step" : undefined}>
                <span className={styles.stepNum}>{index + 1}</span>
                <span className={styles.stepLabel}>{productionStageLabel[stage]}</span>
              </li>
            );
          })}
        </ol>
      </section>

      <div className={styles.caseGrid}>
        <section className={styles.card}>
          <div className={styles.cardBody}>
            <ProductionPanel
              detail={workDetail}
              orderId={detail.orderId}
              orderVersion={detail.orderVersion}
              supplierCatalog={supplierCatalog}
              requireReadbackOnUnknown={dashboardTarget !== null}
            />
          </div>
        </section>

        {history.length > 0 && (
          <aside className={styles.card}>
            <div className={styles.cardBody}>
              <OrderTimeline statusLogs={[]} productionEvents={history} />
            </div>
          </aside>
        )}
      </div>
    </main>
  );
}
