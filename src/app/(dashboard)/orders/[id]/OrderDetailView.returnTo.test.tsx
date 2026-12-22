import { renderToStaticMarkup } from "react-dom/server";
import { OrderDelivery, OrderStatus, OrderType, PaymentStatus } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import { OrderDetailView } from "./OrderDetailView";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/modules/orders/actions", () => ({ getDeliveryEpodProofAction: vi.fn() }));
vi.mock("@/shared/components/order/OrderPhotos", () => ({ ViewImageMulti: () => null }));

const ctx = {
  found: true,
  access: "full",
  actorId: 11,
  returnTo: "/tasks?group=needs&q=BH42#order-42",
  fromDashboard: false,
  order: {
    id: 42,
    version: 7,
    orderCode: "BH00042",
    orderStatus: OrderStatus.CREATED,
    orderDelivery: OrderDelivery.DELIVERY,
    orderType: OrderType.NORMAL4,
    paymentStatus: PaymentStatus.NOT_CONFIRMED,
    customerName: "Khách kiểm thử",
    totalAmount: null,
    slaDeadline: new Date("2026-12-20T00:00:00.000Z"),
    createdAt: new Date("2026-12-18T00:00:00.000Z"),
    createdBy: { id: 11, name: "Sales fixture" },
    deliveryAddress: null,
    deliveryPersonId: null,
    deliveryPerson: null,
    vehicleInfo: null,
    dispatchNote: null,
    salesNote: null,
    photos: [],
    statusLogs: [],
  },
  photosByType: {
    BEFORE_DELIVERY: [],
    AFTER_DELIVERY: [],
    RECEIPT: [],
    CONFIRM_RECEIPT_PAYMENT: [],
  },
  canEditBasic: true,
  isAssignedDriver: false,
  tasks: [],
  productionDetail: null,
  productionPresentation: { logLabels: {} },
} as unknown as Extract<OrderDetailContextResult, { found: true; access: "full" }>;

describe("OrderDetailView task return context", () => {
  it("keeps the canonical task URL when opening order edit", () => {
    const html = renderToStaticMarkup(<OrderDetailView ctx={ctx} />);

    expect(html).toContain("href=\"/orders/42/edit?returnTo=%2Ftasks%3Fgroup%3Dneeds%26q%3DBH42%23order-42\"");
  });
  it.each(["dispatch", "vehicle"] as const)("preserves the %s edit shortcut", (id) => {
    const withTask = { ...ctx, tasks: [{ id }] } as unknown as typeof ctx;
    const html = renderToStaticMarkup(<OrderDetailView ctx={withTask} />);
    expect(html).toContain(`task=${id}`);
    expect(html).toContain("returnTo=%2Ftasks%3Fgroup%3Dneeds%26q%3DBH42%23order-42");
  });
  it("places the next responsibility immediately after the customer and hides it for terminal orders", () => {
    const html = renderToStaticMarkup(<OrderDetailView ctx={ctx} />);
    expect(html.indexOf("Khách kiểm thử")).toBeLessThan(html.indexOf('aria-label="Phụ trách bước tiếp theo"'));
    expect(html.indexOf('aria-label="Phụ trách bước tiếp theo"')).toBeLessThan(html.indexOf("Loại đơn"));
    expect(html).toContain("Điều phối");
    const done = { ...ctx, order: { ...ctx.order, orderStatus: OrderStatus.DELIVERED } };
    expect(renderToStaticMarkup(<OrderDetailView ctx={done} />)).not.toContain('aria-label="Phụ trách bước tiếp theo"');
  });

  it.each([
    OrderStatus.CREATED,
    OrderStatus.PREPARING,
    OrderStatus.WAREHOUSE_RECEIVED,
    OrderStatus.STOCK_READY,
  ])("shows the assigned driver instead of Điều phối for %s", (status) => {
    const withDriver = {
      ...ctx,
      order: {
        ...ctx.order,
        orderStatus: status,
        deliveryPersonId: 9,
        deliveryPerson: { id: 9, name: "Nguyễn Văn Giao", phone_number: "0900000009" },
      },
    } as unknown as typeof ctx;
    const html = renderToStaticMarkup(<OrderDetailView ctx={withDriver} />);
    const responsibleBlock = html.slice(html.indexOf('aria-label="Phụ trách bước tiếp theo"'), html.indexOf("Loại đơn"));
    expect(responsibleBlock).toContain("Nguyễn Văn Giao");
    expect(responsibleBlock).toContain("Người giao hàng");
    expect(responsibleBlock).toContain(">VG<");
    expect(responsibleBlock).not.toContain("Điều phối");
  });

  it.each([
    { status: OrderStatus.WAREHOUSE_RECEIVED, deliveryPerson: null },
    { status: OrderStatus.STOCK_READY, deliveryPerson: null },
    { status: OrderStatus.STOCK_READY, deliveryPerson: { id: 9, name: "   ", phone_number: "0900000009" } },
  ])("falls back to Điều phối when unassigned or blank driver for $status", ({ status, deliveryPerson }) => {
    const unassigned = {
      ...ctx,
      order: {
        ...ctx.order,
        orderStatus: status,
        deliveryPersonId: deliveryPerson ? deliveryPerson.id : null,
        deliveryPerson,
      },
    } as unknown as typeof ctx;
    const html = renderToStaticMarkup(<OrderDetailView ctx={unassigned} />);
    const responsibleBlock = html.slice(html.indexOf('aria-label="Phụ trách bước tiếp theo"'), html.indexOf("Loại đơn"));
    expect(responsibleBlock).toContain("Điều phối");
    expect(responsibleBlock).not.toContain("Người giao hàng");
  });

  it("keeps non-coordinator production roles when a driver is already assigned", () => {
    const withDriverAndStage = (status: OrderStatus, stage: string, expected: string) => {
      const target = {
        ...ctx,
        order: {
          ...ctx.order,
          orderStatus: status,
          deliveryPersonId: 9,
          deliveryPerson: { id: 9, name: "Nguyễn Văn Giao", phone_number: "0900000009" },
        },
        productionDetail: { stage, case: null },
      } as unknown as typeof ctx;
      const html = renderToStaticMarkup(<OrderDetailView ctx={target} />);
      const responsibleBlock = html.slice(html.indexOf('aria-label="Phụ trách bước tiếp theo"'), html.indexOf("Loại đơn"));
      expect(responsibleBlock).toContain(expected);
      expect(responsibleBlock).not.toContain("Nguyễn Văn Giao");
      expect(responsibleBlock).not.toContain("Người giao hàng");
    };

    withDriverAndStage(OrderStatus.CUT_ORDER_CREATED, "CUT_ORDER_CREATED", "Thu mua");
    withDriverAndStage(OrderStatus.PULLING, "PULLING", "Kho");
    withDriverAndStage(OrderStatus.NO_STOCK, "AWAITING_CUT_ORDER", "Sales fixture");
  });

  it("shows warehouse receipt photos inside order detail only when available", () => {
    expect(renderToStaticMarkup(<OrderDetailView ctx={ctx} />)).not.toContain("Ảnh nhập kho");

    const withReceipts = {
      ...ctx,
      warehouseReceipts: [
        {
          evidenceId: "11111111-1111-4111-8111-111111111111",
          kind: "GOODS",
          cycle: 1,
          consumedAt: "2026-12-20T08:30:00.000Z",
          viewUrl: "https://signed.example/goods",
        },
      ],
    } as typeof ctx;
    const html = renderToStaticMarkup(<OrderDetailView ctx={withReceipts} />);
    expect(html).toContain("Ảnh nhập kho");
    expect(html).toContain("Hàng hóa: 1 · Phiếu giao: 0");
    expect(html).toContain("Ảnh hàng hóa");
  });
});
