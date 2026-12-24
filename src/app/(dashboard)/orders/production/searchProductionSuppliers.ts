"use server";

import { getProductionSuppliers } from "@/modules/orders/productionQueries";

export async function searchProductionSuppliers(search: string, afterSupplierId?: string) {
  return getProductionSuppliers({ search, ...(afterSupplierId ? { afterSupplierId } : {}) });
}
