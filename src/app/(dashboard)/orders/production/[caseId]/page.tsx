import Link from "next/link";
import { notFound } from "next/navigation";
import { getProductionCapabilities, getProductionCaseDetail } from "@/modules/orders/productionQueries";
import OrderTimeline from "@/shared/components/order/OrderTimeline";
import { ProductionPanel } from "../ProductionPanel";
import { loadProductionSupplierCatalog, type ProductionSearchParams } from "../productionPageData";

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
    return <main><h1>Hồ sơ sản xuất</h1><p role="alert">Không thể tải hồ sơ sản xuất.</p><Link href="/orders/production">Quay lại hàng chờ</Link></main>;
  }
  const { detail, capabilities } = data;
  if (!capabilities.canViewQueue) return <main><h1>Hồ sơ sản xuất</h1><p role="alert">Bạn không có quyền xem hồ sơ sản xuất.</p><Link href="/orders/production">Quay lại hàng chờ</Link></main>;
  if (!detail) notFound();
  const { history, ...workDetail } = detail;
  const supplierCatalog = await loadProductionSupplierCatalog(workDetail, capabilities, `/orders/production/${caseId}`, query);
  return (
    <main>
      <h1>Hồ sơ sản xuất · {detail.orderCode}</h1>
      <Link href="/orders/production">← Hàng chờ sản xuất</Link>
      <ProductionPanel detail={workDetail} orderId={detail.orderId} orderVersion={detail.orderVersion} supplierCatalog={supplierCatalog} />
      {history.length > 0 && <OrderTimeline statusLogs={[]} productionEvents={history} />}
    </main>
  );
}
