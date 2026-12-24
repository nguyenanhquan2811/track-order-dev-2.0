import "server-only";

import {
  getProductionSuppliers,
  type ProductionDetail,
  type getProductionCapabilities,
} from "@/modules/orders/productionQueries";

type ProductionCapabilities = Awaited<ReturnType<typeof getProductionCapabilities>>;
type SupplierItems = Awaited<ReturnType<typeof getProductionSuppliers>>["items"];

export type SupplierCatalog = {
  state: "ready" | "denied" | "error";
  items: SupplierItems;
  nextAfterSupplierId: string | null;
  canCreate: boolean;
};

export async function loadProductionSupplierCatalog(
  detail: ProductionDetail | null,
  capabilities: Pick<ProductionCapabilities, "canViewSuppliers" | "canCreateSupplier">,
): Promise<SupplierCatalog | undefined> {
  if (!detail?.allowedActions.includes("START_PULLING")) return undefined;

  const base = {
    items: [] as SupplierItems,
    nextAfterSupplierId: null,
    canCreate: capabilities.canCreateSupplier,
  };
  if (!capabilities.canViewSuppliers) {
    return { ...base, state: "denied" };
  }

  try {
    const result = await getProductionSuppliers();
    return {
      ...base,
      state: "ready",
      items: result.items,
      nextAfterSupplierId: result.nextAfterSupplierId,
    };
  } catch {
    return { ...base, state: "error" };
  }
}
