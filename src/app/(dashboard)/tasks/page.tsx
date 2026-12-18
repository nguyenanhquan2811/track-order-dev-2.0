import { redirect } from "next/navigation";
import { dashboardLocation, type DashboardSearchParams } from "../dashboardLocation";
import { taskHref } from "../taskLocation";

export default async function LegacyTasksPage({ searchParams }: { searchParams: Promise<DashboardSearchParams> }) {
  const { dates, work } = dashboardLocation(await searchParams);
  // Leave the fragment out of Location so a browser can carry across a legacy bookmark's hash.
  redirect(taskHref(work, dates));
}
