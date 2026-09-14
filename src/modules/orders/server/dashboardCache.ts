import "server-only";
import { revalidateTag } from "next/cache";
import { logger } from "@/infrastructure/logger";

export const ORDER_DASHBOARD_CACHE_TAG = "order-dashboard";

export function invalidateDashboardCache() {
  // Expire immediately after commit, before publishing a realtime refresh.
  try {
    revalidateTag(ORDER_DASHBOARD_CACHE_TAG, { expire: 0 });
  } catch (error) {
    // A cache failure must not report an already committed order mutation as failed.
    logger.error("Dashboard cache invalidation failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
  }
}
