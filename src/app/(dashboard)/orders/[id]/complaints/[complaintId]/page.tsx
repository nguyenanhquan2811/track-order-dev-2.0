import { requireActor } from "@/modules/authz";
import { getComplaintDetail } from "@/modules/complaints/queries";
import NotFound from "@/shared/components/404Page";
import { taskComplaintReturn } from "../../../../taskLocation";
import { sanitizeInternalReturnTo } from "../../orderDetailContext.server";
import { ComplaintDetailClient } from "../ComplaintDetailClient";

export default async function ComplaintDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; complaintId: string }>;
  searchParams: Promise<{
    uploadError?: string | string[];
    returnTo?: string | string[];
    task?: string | string[];
  }>;
}) {
  const [{ id, complaintId }, resolvedSearchParams, actor] = await Promise.all([
    params,
    searchParams,
    requireActor(),
  ]);
  const parsedOrderId = Number(id);
  const parsedComplaintId = Number(complaintId);

  if (
    !Number.isSafeInteger(parsedOrderId) ||
    parsedOrderId <= 0 ||
    !Number.isSafeInteger(parsedComplaintId) ||
    parsedComplaintId <= 0
  ) {
    return <NotFound href="/complaints" />;
  }

  const defaultReturnTo = `/orders/${parsedOrderId}`;
  const returnTo =
    taskComplaintReturn(resolvedSearchParams.returnTo, parsedComplaintId) ??
    sanitizeInternalReturnTo(resolvedSearchParams.returnTo, defaultReturnTo);

  const result = await getComplaintDetail(actor, parsedComplaintId);
  if (!result.success || result.data.complaint.orderId !== parsedOrderId) {
    return <NotFound href={returnTo} />;
  }

  const uploadError =
    typeof resolvedSearchParams.uploadError === "string"
      ? resolvedSearchParams.uploadError.slice(0, 300)
      : null;

  const requestedTask =
    typeof resolvedSearchParams.task === "string" ? resolvedSearchParams.task : null;

  return (
    <ComplaintDetailClient
      complaint={result.data.complaint}
      capabilities={result.data.capabilities}
      returnTo={returnTo}
      initialTask={requestedTask}
      initialUploadError={uploadError}
    />
  );
}
