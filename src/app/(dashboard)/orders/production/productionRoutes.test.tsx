import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  canMarkProductionNoStock,
  getProductionCapabilities,
  getProductionCaseDetail,
  getProductionDetailForOrder,
  getProductionQueue,
  getProductionSuppliers,
  type ProductionDetail,
} from "@/modules/orders/productionQueries";
import ProductionCasePage from "./[caseId]/page";
import ProductionQueuePage from "./page";
import { queueReturn } from "./queueLocation";
import { loadOrderProduction, loadProductionSupplierCatalog, type ProductionSearchParams } from "./productionPageData";

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("PRODUCTION_NOT_FOUND"); },
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/modules/orders/productionQueries", () => ({
  canMarkProductionNoStock: vi.fn(),
  getProductionCapabilities: vi.fn(),
  getProductionCaseDetail: vi.fn(),
  getProductionDetailForOrder: vi.fn(),
  getProductionQueue: vi.fn(),
  getProductionSuppliers: vi.fn(),
}));
vi.mock("@/modules/orders/productionActions", () => ({ advanceProductionAction: vi.fn(), createProductionSupplierAction: vi.fn() }));
vi.mock("@/modules/orders/actions", () => ({ transitionOrderStatusCommand: vi.fn() }));
vi.mock("@/modules/orders/productionReceiptActions", () => ({
  confirmProductionReceiptAction: vi.fn(), discardProductionReceiptAction: vi.fn(), getProductionReceiptStatusAction: vi.fn(),
}));
vi.mock("@/modules/orders/client/uploadProductionReceipt", () => ({ uploadProductionReceipt: vi.fn() }));

const caseId = `c${"1".repeat(24)}`;
const supplierId = `c${"2".repeat(24)}`;
const nextSupplierId = `c${"3".repeat(24)}`;
const caps = { canViewQueue: true, canViewSuppliers: true, canCreateSupplier: true };
const order: ProductionDetail = {
  orderId: 42,
  orderCode: "FIXTURE-42",
  orderVersion: 3,
  stage: "CUT_ORDER_CREATED",
  case: { caseId, cycle: 2, caseVersion: 4 },
  allowedActions: ["CONFIRM_SUPPLIER_ORDER"],
  salesOrder: null,
  cutOrderText: "Quy cách fixture",
  requestedSlaText: null,
  supplier: null,
  history: [],
};
const route = `/orders/production/${caseId}`;
const queue = async (params: ProductionSearchParams = {}) => renderToStaticMarkup(await ProductionQueuePage({ searchParams: Promise.resolve(params) }));
const detail = async () => renderToStaticMarkup(await ProductionCasePage({ params: Promise.resolve({ caseId }), searchParams: Promise.resolve({}) }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getProductionCapabilities).mockResolvedValue(caps);
  vi.mocked(getProductionQueue).mockResolvedValue({ items: [], nextBeforeOrderId: null });
  vi.mocked(getProductionSuppliers).mockResolvedValue({ items: [{ id: supplierId, name: "Nhà cung cấp fixture" }], nextAfterSupplierId: null });
  vi.mocked(getProductionCaseDetail).mockResolvedValue(order);
  vi.mocked(getProductionDetailForOrder).mockResolvedValue(order);
  vi.mocked(canMarkProductionNoStock).mockResolvedValue(true);
});

describe("Production queue", () => {
  it("stops before reading the queue when the actor lacks production view", async () => {
    vi.mocked(getProductionCapabilities).mockResolvedValue({ ...caps, canViewQueue: false });
    expect(await queue()).toContain("Bạn không có quyền xem hàng chờ sản xuất");
    expect(getProductionQueue).not.toHaveBeenCalled();
  });

  it("uses the cursor and scoped case IDs with infinite scroll footer instead of next-page links", async () => {
    vi.mocked(getProductionQueue).mockResolvedValue({ items: [order], nextBeforeOrderId: 42 });
    const html = await queue({ beforeOrderId: "50" });
    expect(getProductionQueue).toHaveBeenCalledWith({ beforeOrderId: 50 });
    expect(html).toContain(`href="${route}?returnTo=${encodeURIComponent('/orders/production?beforeOrderId=50#order-42')}"`);
    expect(html).not.toContain('href="/orders/production?beforeOrderId=42"');
    expect(html).toContain("Đang tải thêm hàng chờ…");
    expect(html).toContain("Về trang đầu");
  });

  it("keeps search and cursor for legacy orders and distinguishes no matches", async () => {
    vi.mocked(getProductionQueue).mockResolvedValue({ items: [{ ...order, case: null }], nextBeforeOrderId: 42 });
    const html = await queue({ beforeOrderId: "50", q: "fixture" });
    expect(html).toContain(`/orders/42?returnTo=${encodeURIComponent('/orders/production?beforeOrderId=50&q=fixture#order-42')}`);
    expect(html).toContain('href="/orders/production?q=fixture"');
    expect(html).toContain("Đang tải thêm hàng chờ…");
    expect(await queue({ q: "absent" })).toContain("Không có mã đơn khớp");
  });

  it("only reconstructs local queue locations with the current row", () => {
    expect(queueReturn("/orders/production?beforeOrderId=80&q=BH&next=x#order-12", 42)).toBe("/orders/production?beforeOrderId=80&q=BH#order-42");
    expect(queueReturn("/monitoring?stage=PULLING&sla=due-soon&q=BH&cursor=50", 42)).toBe("/orders/production");
    expect(queueReturn("/monitoring?stage=private", 42)).toBe("/orders/production");
    expect(queueReturn("/?period=week&group=needs&stage=START&sla=overdue&q=BH&cursor=50&next=x", 42))
      .toBe("/?period=week&group=needs&q=BH&stage=START&sla=overdue&cursor=50#order-42");
    for (const target of ["//other", "/orders/production/../admin", "/orders/production?beforeOrderId=-1", ["/orders/production"]]) {
      expect(queueReturn(target, 42)).toBe("/orders/production");
    }
  });

  it("rejects a malformed cursor rather than falling back to page one", async () => {
    expect(await queue({ beforeOrderId: ["30", "40"] })).toContain("Trang không hợp lệ");
    expect(getProductionQueue).not.toHaveBeenCalled();
  });

  it("renders empty and unavailable states differently", async () => {
    const empty = await queue();
    expect(empty).toContain("Chưa có hàng chờ xử lý ở trang này");
    expect(empty).toMatch(/id="production-queue-title" tabindex="-1"/i);
    vi.mocked(getProductionQueue).mockRejectedValueOnce(new Error("unavailable fixture"));
    expect(await queue()).toContain("Không tải được hàng chờ sản xuất");
  });
});

describe("Scoped order and supplier catalog UI", () => {
  it("asks for the mark-no-stock capability independently of case view", async () => {
    vi.mocked(getProductionCapabilities).mockResolvedValue({ ...caps, canViewQueue: false });
    expect(await loadOrderProduction(42, true)).toMatchObject({ canMarkNoStock: true, detail: null });
    expect(canMarkProductionNoStock).toHaveBeenCalledWith(42);
    expect(getProductionDetailForOrder).not.toHaveBeenCalled();
  });

  it("does not ask to mark an order that is past the created stage", async () => {
    const data = await loadOrderProduction(42, false);
    expect(data).toMatchObject({ canMarkNoStock: false, detail: { orderId: 42 }, productionEvents: [] });
    expect(data.detail).not.toHaveProperty("history");
    expect(canMarkProductionNoStock).not.toHaveBeenCalled();
  });

  it("does not read the supplier catalog for actors without catalog read", async () => {
    expect(await loadProductionSupplierCatalog(order, { ...caps, canViewSuppliers: false }, route, {})).toMatchObject({ state: "denied", items: [] });
    expect(getProductionSuppliers).not.toHaveBeenCalled();
  });

  it("keeps supplier search across pages and separates create capability", async () => {
    vi.mocked(getProductionSuppliers).mockResolvedValue({ items: [{ id: supplierId, name: "Thép fixture" }], nextAfterSupplierId: nextSupplierId });
    const catalog = await loadProductionSupplierCatalog(order, { ...caps, canCreateSupplier: false }, route, { ncc: " Thép ", nccAfter: supplierId });
    expect(getProductionSuppliers).toHaveBeenCalledWith({ search: "Thép", afterSupplierId: supplierId });
    expect(catalog).toMatchObject({ state: "ready", canCreate: false, pageChanged: true });
    const params = new URLSearchParams(catalog?.nextHref?.split("?")[1]);
    expect(params.get("ncc")).toBe("Thép");
    expect(params.get("nccAfter")).toBe(nextSupplierId);
  });

  it("keeps the action view and task in supplier pagination", async () => {
    vi.mocked(getProductionSuppliers).mockResolvedValue({ items: [], nextAfterSupplierId: nextSupplierId });
    const catalog = await loadProductionSupplierCatalog(order, caps, "/orders/42", { view: "actions", returnTo: "/?group=needs" });
    expect(catalog).toMatchObject({ view: "actions", task: "supplier", returnTo: "/?group=needs" });
    const params = new URLSearchParams(catalog?.nextHref?.split("?")[1]);
    expect(params.get("view")).toBe("actions");
    expect(params.get("task")).toBe("supplier");
    expect(params.get("returnTo")).toBe("/?group=needs");
  });

  it("renders the supplier combobox and collapsed create card on scoped case detail", async () => {
    const html = await detail();
    expect(getProductionCaseDetail).toHaveBeenCalledWith(caseId);
    expect(html).toContain('role="combobox"');
    expect(html).toMatch(/<legend[^>]*><span[^>]*>Nhà cung cấp<\/span><button[^>]*aria-label="Thêm nhà cung cấp"[^>]*aria-expanded="false"/);
    expect(html).not.toContain("Tên nhà cung cấp mới");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Xác nhận đã đặt NCC<\/button>/);
  });

  it("renders persisted history on the scoped case page", async () => {
    vi.mocked(getProductionCaseDetail).mockResolvedValue({ ...order, history: [{
      id: "event-fixture", version: 4, cycle: 2, action: "CREATE_CUT_ORDER", fromStage: "AWAITING_CUT_ORDER",
      toStage: "CUT_ORDER_CREATED", createdAt: new Date("2026-12-09T01:00:00Z"), actorId: 8, actorName: "Sales fixture",
    }] });
    const html = await detail();
    expect(html).toContain("Lịch sử cập nhật (Timeline)");
    expect(html).toContain("Chưa có hàng ➜ Lệnh cắt");
    expect(html).toContain("Đợt 2 · Người cập nhật: <strong>Sales fixture</strong>");
  });

  it("renders no catalog or case data if scoped detail is not found", async () => {
    vi.mocked(getProductionCaseDetail).mockResolvedValue(null);
    await expect(detail()).rejects.toThrow("PRODUCTION_NOT_FOUND");
    expect(getProductionSuppliers).not.toHaveBeenCalled();
  });

  it("does not read case or timeline for a denied viewer", async () => {
    vi.mocked(getProductionCapabilities).mockResolvedValue({ ...caps, canViewQueue: false });
    expect(await detail()).toContain("Bạn không có quyền xem hồ sơ sản xuất");
    expect(getProductionCaseDetail).not.toHaveBeenCalled();
    expect(getProductionSuppliers).not.toHaveBeenCalled();
  });
});
