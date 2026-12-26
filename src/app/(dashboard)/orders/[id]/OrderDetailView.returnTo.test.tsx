import { renderToStaticMarkup } from "react-dom/server";
import { OrderDelivery, OrderStatus, OrderType, PaymentStatus } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import { OrderDetailView } from "./OrderDetailView";

const reactMocks = vi.hoisted(() => ({ forceCutOrderOpen: false }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) =>
      reactMocks.forceCutOrderOpen && initial === false
        ? [true, vi.fn()]
        : actual.useState(initial),
  };
});

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/modules/orders/actions", () => ({ getDeliveryEpodProofAction: vi.fn() }));
vi.mock("@/modules/complaints/actions", () => ({
  createComplaint: vi.fn(),
}));
vi.mock("@/modules/complaints/client/uploadComplaintPhotos", () => ({
  uploadComplaintPhotosDirect: vi.fn(),
}));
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
    procurementNote: null,
    salesNote: null,
    photos: [],
    statusLogs: [],
  },
  photosByType: {
    BEFORE_DELIVERY: [],
    AFTER_DELIVERY: [],
    RECEIPT: [],
    CONFIRM_RECEIPT_PAYMENT: [],
    WAREHOUSE_RECEIPT: [],
  },
  canEditBasic: true,
  isAssignedDriver: false,
  tasks: [],
  productionDetail: null,
} as unknown as Extract<OrderDetailContextResult, { found: true; access: "full" }>;

describe("OrderDetailView task return context", () => {
  it("keeps the canonical task URL when opening order edit", () => {
    const html = renderToStaticMarkup(<OrderDetailView ctx={ctx} />);

    expect(html).toContain("href=\"/orders/42/edit?returnTo=%2Ftasks%3Fgroup%3Dneeds%26q%3DBH42%23order-42\"");
  });
  it("renders procurementNote above dispatchNote in the delivery section", () => {
    const withNotes = {
      ...ctx,
      order: {
        ...ctx.order,
        procurementNote: "NCC giao chiều nay",
        dispatchNote: "Gọi trước khi giao",
      },
    };
    const html = renderToStaticMarkup(<OrderDetailView ctx={withNotes} />);

    const procIdx = html.indexOf("Ghi chú Thu Mua");
    const dispIdx = html.indexOf("Ghi chú điều phối");
    expect(procIdx).toBeGreaterThan(-1);
    expect(dispIdx).toBeGreaterThan(procIdx);
    expect(html).toContain("NCC giao chiều nay");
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
    const withDriverAndStage = (status: OrderStatus, stage: string, expected: string, nextTrack?: "CUTTING" | "PULLING") => {
      const target = {
        ...ctx,
        order: {
          ...ctx.order,
          orderStatus: status,
          deliveryPersonId: 9,
          deliveryPerson: { id: 9, name: "Nguyễn Văn Giao", phone_number: "0900000009" },
        },
        productionDetail: { stage, nextTrack: nextTrack ?? null, case: null },
      } as unknown as typeof ctx;
      const html = renderToStaticMarkup(<OrderDetailView ctx={target} />);
      const responsibleBlock = html.slice(html.indexOf('aria-label="Phụ trách bước tiếp theo"'), html.indexOf("Loại đơn"));
      expect(responsibleBlock).toContain(expected);
      expect(responsibleBlock).not.toContain("Nguyễn Văn Giao");
      expect(responsibleBlock).not.toContain("Người giao hàng");
    };

    withDriverAndStage(OrderStatus.CUT_ORDER_CREATED, "CUT_ORDER_CREATED", "Thu mua", "PULLING");
    withDriverAndStage(OrderStatus.CUT_ORDER_CREATED, "CUT_ORDER_CREATED", "Điều phối", "CUTTING");
    withDriverAndStage(OrderStatus.CUTTING, "CUTTING", "Điều phối");
    withDriverAndStage(OrderStatus.PULLING, "PULLING", "Kho");
    withDriverAndStage(OrderStatus.NO_STOCK, "AWAITING_CUT_ORDER", "Sales fixture");
  });

  it("places created timestamp right under customer and before next responsibility", () => {
    const html = renderToStaticMarkup(<OrderDetailView ctx={ctx} />);
    const customerIdx = html.indexOf("Khách kiểm thử");
    const createdIdx = html.indexOf("Tạo lúc ");
    const responsibleIdx = html.indexOf('aria-label="Phụ trách bước tiếp theo"');
    const orderTypeIdx = html.indexOf("Loại đơn");

    expect(customerIdx).toBeGreaterThan(-1);
    expect(createdIdx).toBeGreaterThan(customerIdx);
    expect(responsibleIdx).toBeGreaterThan(createdIdx);
    expect(orderTypeIdx).toBeGreaterThan(responsibleIdx);
    expect(html).toContain("bởi Sales fixture");
  });

  it("shows full closed cutting order info and warehouse receipt photos after leaving production", () => {
    const createdAt = new Date("2026-12-23T00:34:00.000Z");
    const pullingAt = new Date("2026-12-23T00:50:00.000Z");
    const stockReadyAt = new Date("2026-12-23T01:20:00.000Z");
    const closedAt = new Date("2026-12-23T01:30:00.000Z");
    const oldCycleLogAt = new Date("2026-12-22T20:00:00.000Z");

    const passedCutBranch = {
      ...ctx,
      deliveryReadOnly: false,
      productionDetail: null,
      order: {
        ...ctx.order,
        orderStatus: OrderStatus.PREPARED,
        latestProductionCase: {
          cycle: 2,
          stage: "STOCK_READY",
          nextTrack: "PULLING",
          cutOrderText: "C150-65x86\nSố lượng: 2 cuộn",
          requestedSlaText: "Trước 9h sáng",
          createdAt,
          updatedAt: closedAt,
          closedAt,
        },
        statusLogs: [
          {
            id: 4,
            fromStatus: OrderStatus.PULLING,
            toStatus: OrderStatus.STOCK_READY,
            createdAt: stockReadyAt,
            changedBy: { id: 15, name: "Warehouse Demo" },
          },
          {
            id: 3,
            fromStatus: OrderStatus.CUT_ORDER_CREATED,
            toStatus: OrderStatus.PULLING,
            createdAt: pullingAt,
            changedBy: { id: 14, name: "Procurement Demo" },
          },
          {
            id: 2,
            fromStatus: OrderStatus.NO_STOCK,
            toStatus: OrderStatus.CUT_ORDER_CREATED,
            createdAt,
            changedBy: { id: 11, name: "Sales Demo" },
          },
          {
            id: 1,
            fromStatus: OrderStatus.NO_STOCK,
            toStatus: OrderStatus.CUT_ORDER_CREATED,
            createdAt: oldCycleLogAt,
            changedBy: { id: 99, name: "Old Cycle User" },
          },
        ],
      },
      photosByType: {
        ...ctx.photosByType,
        WAREHOUSE_RECEIPT: [
          {
            id: 91,
            filePath: "orders/42/WAREHOUSE_RECEIPT/1.jpg",
            thumbnailPath: "orders/42/WAREHOUSE_RECEIPT/1.jpg.thumb",
            canDelete: false,
          },
        ],
      },
    } as unknown as typeof ctx;

    const collapsedHtml = renderToStaticMarkup(<OrderDetailView ctx={passedCutBranch} />);
    expect(collapsedHtml).toContain('aria-label="Thông tin lệnh cắt"');
    expect(collapsedHtml).toContain('aria-expanded="false"');
    expect(collapsedHtml).toContain("Đã hoàn tất");
    expect(collapsedHtml).not.toContain('id="cut-order-body-42"');
    expect(collapsedHtml).not.toContain("C150-65x86");
    // Next responsibility must reflect PREPARED, not the closed production case.
    const responsibleBlock = collapsedHtml.slice(
      collapsedHtml.indexOf('aria-label="Phụ trách bước tiếp theo"'),
      collapsedHtml.indexOf("Loại đơn"),
    );
    expect(responsibleBlock).toContain("Bàn giao hoặc giao hàng");
    expect(responsibleBlock).not.toContain("Bắt đầu soạn");

    reactMocks.forceCutOrderOpen = true;
    let html = "";
    try {
      html = renderToStaticMarkup(<OrderDetailView ctx={passedCutBranch} />);
    } finally {
      reactMocks.forceCutOrderOpen = false;
    }
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-controls="cut-order-body-42"');
    expect(html).toContain("Đã hoàn tất");
    expect(html).toContain("C150-65x86\nSố lượng: 2 cuộn");
    expect(html).toContain("Trước 9h sáng");
    expect(html).toContain("Không thay hạn giao gốc");
    expect(html).toContain("Đang kéo");
    expect(html).toContain("Đợt 2");
    expect(html).toContain("Sales Demo");
    expect(html).toContain("Procurement Demo");
    expect(html).toContain("Warehouse Demo");
    expect(html).not.toContain("Old Cycle User");
    expect(html).toContain("Ảnh nhập kho");
    expect(html).toContain("1 ảnh");
    // Warehouse receipt photos should appear once, inside the cutting order section.
    expect(html.match(/Ảnh nhập kho/g)).toHaveLength(1);
    expect(html.indexOf("Thông tin lệnh cắt")).toBeLessThan(html.indexOf("Ảnh nhập kho"));
  });

  it("renders server-supplied latestProductionCase and hides ePOD when deliveryReadOnly is true", () => {
    const readOnly = {
      ...ctx,
      deliveryReadOnly: true,
      order: {
        ...ctx.order,
        orderDelivery: OrderDelivery.DELIVERY,
        orderStatus: OrderStatus.DELIVERED,
        latestProductionCase: {
          cycle: 1,
          stage: "STOCK_READY",
          nextTrack: "CUTTING",
          cutOrderText: "READ ONLY CUT ORDER",
          requestedSlaText: "Trước 9h",
          supplier: { id: "c000000000000000000000050", name: "NCC Hoà Phát" },
          createdAt: new Date("2026-12-23T00:34:00.000Z"),
          updatedAt: new Date("2026-12-23T01:30:00.000Z"),
          closedAt: new Date("2026-12-23T01:30:00.000Z"),
        },
      },
    } as unknown as typeof ctx;

    reactMocks.forceCutOrderOpen = true;
    let html = "";
    try {
      html = renderToStaticMarkup(<OrderDetailView ctx={readOnly} />);
    } finally {
      reactMocks.forceCutOrderOpen = false;
    }
    expect(html).toContain("Thông tin lệnh cắt");
    expect(html).toContain("READ ONLY CUT ORDER");
    expect(html).toContain("Nhà cung cấp");
    expect(html).toContain("NCC Hoà Phát");
    expect(html).not.toContain("Bằng chứng ký nhận");

    const withheld = {
      ...readOnly,
      order: { ...readOnly.order, latestProductionCase: null },
    } as unknown as typeof ctx;
    const withheldHtml = renderToStaticMarkup(<OrderDetailView ctx={withheld} />);
    expect(withheldHtml).not.toContain("Thông tin lệnh cắt");
  });

  it("shows unified WAREHOUSE_RECEIPT photos inside order detail only when available", () => {
    expect(renderToStaticMarkup(<OrderDetailView ctx={ctx} />)).not.toContain("Ảnh nhập kho");

    const withReceipts = {
      ...ctx,
      photosByType: {
        ...ctx.photosByType,
        WAREHOUSE_RECEIPT: [
          {
            id: 91,
            filePath: "orders/42/WAREHOUSE_RECEIPT/1.jpg",
            thumbnailPath: "orders/42/WAREHOUSE_RECEIPT/1.jpg.thumb",
            canDelete: true,
          },
        ],
      },
    } as typeof ctx;
    const html = renderToStaticMarkup(<OrderDetailView ctx={withReceipts} />);
    expect(html).toContain("Ảnh nhập kho");
    expect(html).toContain("1 ảnh");
  });
});
