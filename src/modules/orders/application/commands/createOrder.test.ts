import { OrderDelivery, OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import type { Actor } from "@/modules/authz/domain/actor";
import { NOTIFICATION_EVENT_CODES } from "@/modules/notifications/catalog";
import { createOrderSchema } from "@/modules/orders/schema";
import { createOrderCommand } from "./createOrder";

const mock = vi.hoisted(() => ({
  requireBusinessActionV1: vi.fn(),
  transaction: vi.fn(),
  findIdempotency: vi.fn(),
  deleteManyIdempotency: vi.fn(),
  prepareNotifications: vi.fn(),
  publishMutation: vi.fn(),
  revalidatePath: vi.fn(),
  calculateSlaDeadline: vi.fn(),
  createPaymentIntent: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/infrastructure/db", () => ({
  prisma: {
    $transaction: mock.transaction,
    mutationIdempotency: {
      findUnique: mock.findIdempotency,
      deleteMany: mock.deleteManyIdempotency,
    },
  },
}));
vi.mock("@/infrastructure/logger", () => ({ logger: { error: mock.logError, info: vi.fn() } }));
vi.mock("@/modules/authz", () => ({
  requireBusinessActionV1: mock.requireBusinessActionV1,
  AuthorizationError: class extends Error {},
}));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({
  prepareOrderNotifications: mock.prepareNotifications,
}));
vi.mock("./mutationSupport", () => ({ publishCommittedOrderMutation: mock.publishMutation }));
vi.mock("next/cache", () => ({ revalidatePath: mock.revalidatePath }));
vi.mock("@/shared/utils/sla", () => ({ calculateSlaDeadline: mock.calculateSlaDeadline }));
vi.mock("@/modules/payments/application/intentLifecycle", () => ({
  createPaymentIntent: mock.createPaymentIntent,
  PaymentConfigurationError: class extends Error {},
}));

const salesWithCut = {
  id: 12,
  name: "Sales Cut",
  roleId: 2,
  roleSlug: "sales",
  phone: "0900000012",
  isActive: true,
  permissions: [PERMISSIONS.ORDER.CREATE, PERMISSIONS.PRODUCTION.CREATE_CUT_ORDER],
} satisfies Actor;

const salesWithoutCut = {
  ...salesWithCut,
  id: 13,
  name: "Sales Basic",
  permissions: [PERMISSIONS.ORDER.CREATE],
} satisfies Actor;

const baseInput = {
  mutationId: "11111111-1111-4111-8111-111111111111",
  orderCode: "BH12345",
  customerName: "Cong Ty A",
  orderType: "NORMAL4",
  orderDelivery: OrderDelivery.DELIVERY,
  paymentStatus: PaymentStatus.NOT_CONFIRMED,
  salesNote: "Ghi chu don",
};

const cutOrderInput = {
  cutOrderText: "  C150-65x86 - 2R\n",
  requestedSlaText: "  Truoc 8h sang mai ",
  nextTrack: "PULLING" as const,
};

function makeTxMock() {
  const createdOrders: unknown[] = [];
  const createdCases: unknown[] = [];
  const createdLogs: unknown[] = [];
  const createdIdempotency: unknown[] = [];

  const tx = {
    order: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        createdOrders.push(data);
        return {
          id: 99,
          version: 0,
          ...data,
        };
      }),
    },
    orderProductionCase: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: "c000000000000000000000099",
          closedAt: null,
          updatedAt: data.createdAt,
          ...data,
        };
        createdCases.push(row);
        return row;
      }),
    },
    orderStatusLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        createdLogs.push(data);
        return { id: 501 };
      }),
    },
    mutationIdempotency: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        createdIdempotency.push(data);
        return data;
      }),
    },
  };

  return { tx, createdOrders, createdCases, createdLogs, createdIdempotency };
}

describe("createOrderCommand with optional cut order", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.findIdempotency.mockResolvedValue(null);
    mock.calculateSlaDeadline.mockResolvedValue(new Date("2026-12-22T08:00:00.000Z"));
    mock.prepareNotifications.mockResolvedValue({
      recipients: [{ notificationId: 1, userId: 20 }],
      pushDeliveryIds: [77],
    });
  });

  it("validates cutOrder fields and requires nextTrack and non-whitespace text", () => {
    expect(createOrderSchema.safeParse({ ...baseInput, cutOrder: cutOrderInput }).success).toBe(true);
    expect(createOrderSchema.safeParse({ ...baseInput, cutOrder: { ...cutOrderInput, nextTrack: "CUTTING" } }).success).toBe(true);
    expect(createOrderSchema.safeParse({
      ...baseInput,
      cutOrder: { cutOrderText: "C150", requestedSlaText: "Mai" },
    }).success).toBe(false);
    expect(createOrderSchema.safeParse({
      ...baseInput,
      cutOrder: { ...cutOrderInput, cutOrderText: "   " },
    }).success).toBe(false);
    expect(createOrderSchema.safeParse({
      ...baseInput,
      cutOrder: { ...cutOrderInput, requestedSlaText: "\n\t" },
    }).success).toBe(false);
  });

  it("creates a normal CREATED order without opening a production case", async () => {
    mock.requireBusinessActionV1.mockResolvedValue(salesWithoutCut);
    const state = makeTxMock();
    mock.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => callback(state.tx));

    const result = await createOrderCommand(baseInput);

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data).toEqual({
      orderId: 99,
      orderCode: "BH12345",
      version: 0,
      needsPaymentProof: false,
    });
    expect(state.createdOrders).toHaveLength(1);
    expect((state.createdOrders[0] as { orderStatus: OrderStatus }).orderStatus).toBe(OrderStatus.CREATED);
    expect(state.createdCases).toHaveLength(0);
    expect(state.createdLogs).toHaveLength(1);
    expect((state.createdLogs[0] as { fromStatus: OrderStatus | null; toStatus: OrderStatus; note: string | null })).toMatchObject({
      fromStatus: null,
      toStatus: OrderStatus.CREATED,
      note: "Khởi tạo đơn hàng từ hệ thống",
    });

    const events = mock.prepareNotifications.mock.calls[0]?.[1] as Array<{ eventCode: string; toStatus: OrderStatus | null }>;
    expect(events).toHaveLength(1);
    expect(events[0]?.eventCode).toBe(NOTIFICATION_EVENT_CODES.ORDER_CREATED);
    expect(events[0]?.toStatus).toBe(OrderStatus.CREATED);
    expect(mock.publishMutation).toHaveBeenCalledTimes(1);
    expect(mock.revalidatePath).not.toHaveBeenCalledWith("/orders/production");
  });

  it("rejects cutOrder when actor lacks production:create_cut_order", async () => {
    mock.requireBusinessActionV1.mockResolvedValue(salesWithoutCut);

    const result = await createOrderCommand({ ...baseInput, cutOrder: cutOrderInput });

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.code).toBe("FORBIDDEN");
    expect(mock.transaction).not.toHaveBeenCalled();
    expect(mock.publishMutation).not.toHaveBeenCalled();
  });

  it("atomically creates CUT_ORDER_CREATED order, cycle 1 case, single log, and both notifications", async () => {
    mock.requireBusinessActionV1.mockResolvedValue(salesWithCut);
    const state = makeTxMock();
    mock.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => callback(state.tx));

    const result = await createOrderCommand({ ...baseInput, cutOrder: cutOrderInput });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data).toEqual({
      orderId: 99,
      orderCode: "BH12345",
      version: 0,
      needsPaymentProof: false,
      cutOrderCreated: true,
      productionCaseId: "c000000000000000000000099",
    });

    const orderData = state.createdOrders[0] as { orderStatus: OrderStatus; createdAt: Date };
    const caseData = state.createdCases[0] as {
      cycle: number;
      stage: string;
      cutOrderText: string;
      requestedSlaText: string;
      createdAt: Date;
    };
    const logData = state.createdLogs[0] as {
      fromStatus: OrderStatus | null;
      toStatus: OrderStatus;
      typeNotification: TypeNotification;
      note: string | null;
      createdAt: Date;
    };

    expect(orderData.orderStatus).toBe(OrderStatus.CUT_ORDER_CREATED);
    expect(caseData).toMatchObject({
      cycle: 1,
      stage: "CUT_ORDER_CREATED",
      nextTrack: "PULLING",
      cutOrderText: cutOrderInput.cutOrderText,
      requestedSlaText: cutOrderInput.requestedSlaText,
    });
    expect(logData).toMatchObject({
      fromStatus: null,
      toStatus: OrderStatus.CUT_ORDER_CREATED,
      typeNotification: TypeNotification.CREATE_ORDER,
      note: "Hướng tiếp theo: Đang kéo",
    });
    // Shared timestamp keeps the initial case and status log aligned for timeline/work history.
    expect(caseData.createdAt.getTime()).toBe(orderData.createdAt.getTime());
    expect(logData.createdAt.getTime()).toBe(orderData.createdAt.getTime());

    const events = mock.prepareNotifications.mock.calls[0]?.[1] as Array<{
      eventCode: string;
      toStatus: OrderStatus | null;
      productionRecord?: { activeCase?: { stage: string; nextTrack?: string | null } | null };
    }>;
    expect(events.map((event) => event.eventCode)).toEqual([
      NOTIFICATION_EVENT_CODES.ORDER_CREATED,
      NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED,
    ]);
    expect(events[0]?.toStatus).toBe(OrderStatus.CUT_ORDER_CREATED);
    expect(events[1]?.productionRecord?.activeCase?.stage).toBe("CUT_ORDER_CREATED");
    expect(events[1]?.productionRecord?.activeCase?.nextTrack).toBe("PULLING");

    expect(mock.publishMutation).toHaveBeenCalledTimes(1);
    expect(mock.revalidatePath).toHaveBeenCalledWith("/");
    expect(mock.revalidatePath).toHaveBeenCalledWith("/orders");
    expect(mock.revalidatePath).toHaveBeenCalledWith("/tasks");
    expect(mock.revalidatePath).not.toHaveBeenCalledWith("/orders/production");
  });

  it("emits order.production.cut_order_cutting when nextTrack is CUTTING", async () => {
    mock.requireBusinessActionV1.mockResolvedValue(salesWithCut);
    const state = makeTxMock();
    mock.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => callback(state.tx));

    const result = await createOrderCommand({
      ...baseInput,
      cutOrder: { ...cutOrderInput, nextTrack: "CUTTING" },
    });

    expect(result.success).toBe(true);
    const events = mock.prepareNotifications.mock.calls[0]?.[1] as Array<{
      eventCode: string;
      productionRecord?: { activeCase?: { nextTrack?: string | null } | null };
    }>;
    expect(events.map((event) => event.eventCode)).toEqual([
      NOTIFICATION_EVENT_CODES.ORDER_CREATED,
      NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CUTTING,
    ]);
    expect(events[1]?.productionRecord?.activeCase?.nextTrack).toBe("CUTTING");
  });

  it("supports cutOrder combined with AWAIT_APPROVAL payment proof flow", async () => {
    mock.requireBusinessActionV1.mockResolvedValue(salesWithCut);
    const state = makeTxMock();
    mock.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => callback(state.tx));

    const result = await createOrderCommand({
      ...baseInput,
      paymentStatus: PaymentStatus.AWAIT_APPROVAL,
      cutOrder: cutOrderInput,
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.needsPaymentProof).toBe(true);
    expect(result.data.cutOrderCreated).toBe(true);
    expect((state.createdLogs[0] as { note: string | null }).note).toContain("Chờ tải chứng từ thanh toán");
  });
});
