import NotFound from "@/shared/components/404Page";
import OrderDetailRealtimeRefresh from "./OrderDetailRealtimeRefresh";
import { loadOrderDetailContext } from "./orderDetailContext.server";
import { OrderDetailFrame } from "./OrderDetailFrame";

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ id }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  const showActions = resolvedSearchParams.view === "actions";
  const ctx = await loadOrderDetailContext(id, resolvedSearchParams, {
    includeActionData: showActions,
    actionPathname: `/orders/${id}`,
  });

  if (!ctx.found) {
    return <NotFound href={ctx.returnTo} />;
  }

  return (
    <>
      <OrderDetailRealtimeRefresh orderId={ctx.order.id} version={ctx.order.version} />
      <OrderDetailFrame key={ctx.order.id} ctx={ctx} showActions={showActions && (!ctx.deliveryReadOnly || ctx.tasks.length > 0)} />
    </>
  );
}
