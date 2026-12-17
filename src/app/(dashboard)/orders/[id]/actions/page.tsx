import NotFound from "@/shared/components/404Page";
import OrderDetailRealtimeRefresh from "../OrderDetailRealtimeRefresh";
import { loadOrderDetailContext } from "../orderDetailContext.server";
import { OrderActionsWorkspace } from "../OrderActionsWorkspace";

export default async function OrderActionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ id }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  const ctx = await loadOrderDetailContext(id, resolvedSearchParams, {
    includeActionData: true,
    actionPathname: `/orders/${id}/actions`,
  });

  if (!ctx.found) {
    return <NotFound href={ctx.returnTo} />;
  }

  return (
    <>
      <OrderDetailRealtimeRefresh orderId={ctx.order.id} version={ctx.order.version} />
      <OrderActionsWorkspace ctx={ctx} />
    </>
  );
}
