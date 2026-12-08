import Link from "next/link";
import { getProductionCapabilities, getProductionQueue } from "@/modules/orders/productionQueries";
import type { ProductionSearchParams } from "./productionPageData";
import { productionStageLabel } from "./productionPresentation";

const queuePath = "/orders/production";
const pageHref = (beforeOrderId: number) => `${queuePath}?beforeOrderId=${beforeOrderId}`;

export default async function ProductionQueuePage({ searchParams }: { searchParams: Promise<ProductionSearchParams> }) {
  const { beforeOrderId: rawCursor } = await searchParams;
  let beforeOrderId: number | undefined;
  let result;
  try {
    const { canViewQueue } = await getProductionCapabilities();
    if (!canViewQueue) return <main><h1>Hàng chờ sản xuất</h1><p role="alert">Bạn không có quyền xem hàng chờ sản xuất.</p><Link href="/">Về trang chính</Link></main>;
    if (rawCursor !== undefined) {
      if (typeof rawCursor !== "string" || !/^[1-9]\d{0,9}$/.test(rawCursor) || Number(rawCursor) > 2_147_483_647) {
        return <main><h1>Hàng chờ sản xuất</h1><p role="alert">Trang không hợp lệ.</p><Link href={queuePath}>Về trang đầu</Link></main>;
      }
      beforeOrderId = Number(rawCursor);
    }
    result = await getProductionQueue(beforeOrderId === undefined ? {} : { beforeOrderId });
  } catch {
    return <main><h1>Hàng chờ sản xuất</h1><p role="alert">Không tải được hàng chờ sản xuất.</p><Link href={beforeOrderId === undefined ? queuePath : pageHref(beforeOrderId)}>Thử tải lại</Link></main>;
  }

  return (
    <main>
      <h1>Hàng chờ sản xuất</h1>
      {result.items.length === 0 ? <p>Chưa có hàng chờ xử lý ở trang này.</p> : (
        <ul>{result.items.map((item) => (
          <li key={item.orderId}>
            <Link href={item.case ? `${queuePath}/${item.case.caseId}` : `/orders/${item.orderId}`} prefetch={false}>
              {item.orderCode} · {productionStageLabel[item.stage]}{item.case ? ` · Lượt ${item.case.cycle}` : ""}
            </Link>
          </li>
        ))}</ul>
      )}
      {(beforeOrderId !== undefined || result.nextBeforeOrderId !== null) && (
        <nav aria-label="Phân trang hàng chờ">
          {beforeOrderId !== undefined && <Link href={queuePath}>Về trang đầu</Link>}{" "}
          {result.nextBeforeOrderId !== null && <Link href={pageHref(result.nextBeforeOrderId)}>Trang sau</Link>}
        </nav>
      )}
    </main>
  );
}
