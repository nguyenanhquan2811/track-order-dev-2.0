import { requireActor } from "@/modules/authz";
import { getComplaintDetail } from "@/modules/complaints/queries";
import NotFound from "@/shared/components/404Page";
import { ComplaintDetailClient } from "../ComplaintDetailClient";

export default async function ComplaintDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; complaintId: string }>;
  searchParams: Promise<{ uploadError?: string | string[] }>;
}) {
  const [{ id, complaintId }, resolvedSearchParams, actor] = await Promise.all([
    params,
    searchParams,
    requireActor(),
  ]);
  const parsedOrderId = Number(id);
  const parsedComplaintId = Number(complaintId);

  if (!Number.isSafeInteger(parsedOrderId) || parsedOrderId <= 0 || !Number.isSafeInteger(parsedComplaintId) || parsedComplaintId <= 0) {
    return <NotFound href="/complaints" />;
  }

  const result = await getComplaintDetail(actor, parsedComplaintId);
  if (!result.success || result.data.complaint.orderId !== parsedOrderId) {
    return <NotFound href={`/orders/${parsedOrderId}`} />;
  }

  const uploadError = typeof resolvedSearchParams.uploadError === "string"
    ? resolvedSearchParams.uploadError.slice(0, 300)
    : null;

  return (
    <ComplaintDetailClient
      complaint={result.data.complaint}
      capabilities={result.data.capabilities}
      initialUploadError={uploadError}
    />
  );
}
