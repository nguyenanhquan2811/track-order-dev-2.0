import "server-only";

import {
  canMarkProductionNoStock,
  getProductionCapabilities,
  getProductionDetailForOrder,
  getProductionSuppliers,
  type ProductionDetail,
} from "@/modules/orders/productionQueries";

export type ProductionSearchParams = Record<string, string | string[] | undefined>;

type ProductionCapabilities = Awaited<ReturnType<typeof getProductionCapabilities>>;
type SupplierItems = Awaited<ReturnType<typeof getProductionSuppliers>>["items"];

export type SupplierCatalog = {
  state: "ready" | "denied" | "invalid" | "error";
  items: SupplierItems;
  canCreate: boolean;
  pathname: string;
  view?: string;
  task?: string;
  returnTo?: string;
  search: string;
  firstHref: string;
  nextHref: string | null;
  pageChanged: boolean;
};

// Only call this after the ordinary order view has passed its own scope check.
export async function loadOrderProduction(orderId: number, isCreated: boolean) {
  const [capabilities, canMarkNoStock] = await Promise.all([
    getProductionCapabilities(),
    isCreated ? canMarkProductionNoStock(orderId) : Promise.resolve(false),
  ]);
  const result = capabilities.canViewQueue ? await getProductionDetailForOrder(orderId) : null;
  if (!result) return { capabilities, canMarkNoStock, detail: null, productionEvents: [] };
  const { history, ...detail } = result;
  return { capabilities, canMarkNoStock, detail, productionEvents: history };
}

export async function loadProductionSupplierCatalog(
  detail: Omit<ProductionDetail, "history"> | null,
  capabilities: ProductionCapabilities,
  pathname: string,
  params: ProductionSearchParams,
): Promise<SupplierCatalog | undefined> {
  if (!detail?.allowedActions.includes("CONFIRM_SUPPLIER_ORDER")) return undefined;

  const { ncc, nccAfter, returnTo: rawReturnTo } = params;
  const search = typeof ncc === "string" ? ncc.trim() : "";
  const returnTo = typeof rawReturnTo === "string" && /^\/(?![/\\])[^\r\n\\]*$/.test(rawReturnTo) ? rawReturnTo : undefined;
  const view = params.view === "actions" ? "actions" : undefined;
  const task = view ? "supplier" : undefined;
  const href = (cursor?: string, includeSearch = true) => {
    const query = new URLSearchParams();
    if (view) query.set("view", view);
    if (task) query.set("task", task);
    if (returnTo) query.set("returnTo", returnTo);
    if (search && search.length <= 100 && includeSearch) query.set("ncc", search);
    if (cursor) query.set("nccAfter", cursor);
    return query.size ? `${pathname}?${query.toString()}` : pathname;
  };
  const base = {
    items: [], canCreate: capabilities.canCreateSupplier, pathname, ...(view ? { view } : {}), ...(task ? { task } : {}), returnTo,
    search, firstHref: href(), nextHref: null, pageChanged: nccAfter !== undefined,
  };
  if (!capabilities.canViewSuppliers) return { ...base, state: "denied" };
  if ((ncc !== undefined && typeof ncc !== "string") || search.length > 100 ||
    (nccAfter !== undefined && (typeof nccAfter !== "string" || !/^c[0-9a-z]{24,29}$/.test(nccAfter)))) {
    return { ...base, search: "", firstHref: href(undefined, false), state: "invalid" };
  }

  try {
    const result = await getProductionSuppliers({
      ...(search ? { search } : {}),
      ...(nccAfter ? { afterSupplierId: nccAfter } : {}),
    });
    return { ...base, state: "ready", items: result.items, nextHref: result.nextAfterSupplierId ? href(result.nextAfterSupplierId) : null };
  } catch {
    return { ...base, state: "error" };
  }
}
