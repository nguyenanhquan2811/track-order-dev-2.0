import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import { ProductionOnlyOrderDetailFrame } from "./ProductionOnlyOrderDetailFrame";

vi.mock("../production/ProductionFeedback", () => ({ ProductionFeedback: () => null }));
vi.mock("./ProductionOnlyActions", () => ({
  ProductionOnlyActions: ({ detailHref }: { detailHref: string }) => <div>Action detail: {detailHref}</div>,
}));

const ctx = {
  found: true,
  access: "production-only",
  returnTo: "/tasks?group=waiting&q=BH42#order-42",
  order: { id: 42, version: 7, orderCode: "BH00042" },
  productionDetail: {
    orderId: 42,
    orderCode: "BH00042",
    orderVersion: 7,
    case: { caseId: "c0000000000000000000000001", cycle: 2, caseVersion: 3 },
    stage: "CUT_ORDER_CREATED",
    allowedActions: ["CONFIRM_SUPPLIER_ORDER"],
    cutOrderText: "Ván gỗ · 4 tấm",
    requestedSlaText: "Giao trong tuần",
    salesOrder: null,
    supplier: { id: "supplier-1", name: "NCC được phép" },
  },
  supplierCatalog: undefined,
} as unknown as Extract<OrderDetailContextResult, { found: true; access: "production-only" }>;

describe("ProductionOnlyOrderDetailFrame", () => {
  it("shows a narrow preview, task return label, and action link without personal data", () => {
    const html = renderToStaticMarkup(<ProductionOnlyOrderDetailFrame ctx={ctx} showActions={false} />);

    expect(html).toContain("Công việc của tôi");
    expect(html).toContain("BH00042");
    expect(html).toContain("Lượt 2");
    expect(html).toContain("NCC được phép");
    expect(html).toContain("/orders/42?view=actions&amp;returnTo=");
    expect(html).not.toContain("Khách hàng");
    expect(html).not.toContain("Số điện thoại");
    expect(html).not.toContain("caseId");
  });

  it("keeps return context when entering and leaving the action view", () => {
    const html = renderToStaticMarkup(<ProductionOnlyOrderDetailFrame ctx={ctx} showActions />);

    expect(html).toContain("Action detail: /orders/42?returnTo=%2Ftasks%3Fgroup%3Dwaiting%26q%3DBH42%23order-42");
    expect(html).not.toContain("Xử lý sản xuất");
  });
});
