import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { requireBusinessActionV1 } from "@/modules/authz";
import GenerateLinkTrackingClient from "./GenerateLinkTrackingClient";

export default async function GenerateLinkTrackingPage() {
  await requireBusinessActionV1(BUSINESS_ACTIONS.TRACKING.MANAGE_PAGE_VIEW, undefined);
  return <GenerateLinkTrackingClient />;
}
