import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS as A } from "@/lib/authorization/business-actions";
import { ProductionDashboardView } from "../ProductionDashboardView";

export default async function MonitoringPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireBusinessActionV1(A.PRODUCTION.DASHBOARD_VIEW, { kind: "queue" });
  return <ProductionDashboardView mode="monitoring" searchParams={await searchParams} />;
}
