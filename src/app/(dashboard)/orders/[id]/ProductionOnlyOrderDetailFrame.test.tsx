import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import { ProductionOnlyOrderDetailFrame } from "./ProductionOnlyOrderDetailFrame";
import type { ReactNode } from "react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/shared/components/order/OrderPhotos", () => ({ ViewImageMulti: () => <div data-testid="receipt-gallery" /> }));
vi.mock("@/shared/components/Portal", () => ({ Portal: ({ children }: { children: ReactNode }) => <>{children}</> }));

vi.mock("../production/ProductionFeedback", () => ({ ProductionFeedback: () => null }));
vi.mock("./orderDetailActions", () => ({ loadProductionOnlyActionContext: vi.fn() }));
vi.mock("./ProductionOnlyActions", () => ({
  ProductionOnlyActions: ({ detailHref, returnHref, onlyAction }: { detailHref: string; returnHref: string; onlyAction?: string }) => (
    <div>Action detail: {detailHref} · return: {returnHref} · action: {onlyAction}</div>
  ),
}));

const ctx = {
  found: true,
  access: "production-only",
  returnTo: "/?work=1&group=waiting&q=BH42#order-42",
  fromDashboard: true,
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
    expect(html).toContain("Đợt 2");
    expect(html).toContain("NCC được phép");
    expect(html).toContain("/orders/42?view=actions&amp;task=supplier&amp;returnTo=");
    expect(html).toContain("Xác nhận đặt NCC");
    expect(html).not.toContain("Khách hàng");
    expect(html).not.toContain("Số điện thoại");
    expect(html).not.toContain("caseId");
  });

  it("keeps return context when entering and leaving the action view", () => {
    const html = renderToStaticMarkup(<ProductionOnlyOrderDetailFrame
      ctx={{ ...ctx, actionTaskSelection: { kind: "selected", action: "CONFIRM_SUPPLIER_ORDER" } }}
      showActions
    />);

    expect(html).toContain("Action detail: /orders/42?returnTo=%2F%3Fwork%3D1%26group%3Dwaiting%26q%3DBH42%23order-42");
    expect(html).toContain("return: /?work=1&amp;group=waiting&amp;q=BH42#order-42");
    expect(html).toContain("action: CONFIRM_SUPPLIER_ORDER");
    expect(html).toContain('role="dialog"');
    expect(html).toContain("Thông tin sản xuất được phép xem");
  });

  it("does not substitute another limited form for an invalid or stale task hint", () => {
    const html = renderToStaticMarkup(<ProductionOnlyOrderDetailFrame
      ctx={{ ...ctx, actionTaskSelection: { kind: "unavailable", requestedTask: "pulling" } }}
      showActions
    />);

    expect(html).toContain("Thao tác không còn khả dụng");
    expect(html).toContain("Không có biểu mẫu thay thế nào được mở");
    expect(html).toContain("Công việc của tôi");
    expect(html).not.toContain("Action detail:");
  });

  it("shows warehouse receipt photos in production-only detail without exposing customer info or caseId", () => {
    const html = renderToStaticMarkup(
      <ProductionOnlyOrderDetailFrame
        ctx={{
          ...ctx,
          warehouseReceipts: [
            {
              evidenceId: "11111111-1111-4111-8111-111111111111",
              kind: "DELIVERY_NOTE",
              cycle: 2,
              consumedAt: "2026-12-20T08:30:00.000Z",
              viewUrl: "https://signed.example/note",
            },
          ],
        }}
        showActions={false}
      />,
    );

    expect(html).toContain("Ảnh nhập kho");
    expect(html).toContain("Hàng hóa: 0 · Phiếu giao: 1");
    expect(html).toContain("Ảnh phiếu giao hàng");
    expect(html).not.toContain("Khách hàng");
    expect(html).not.toContain("Số điện thoại");
    expect(html).not.toContain("caseId");
  });
});
