import { describe, expect, it } from "vitest";
import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import {
  getMissingDeliveryPhotos,
  isTransitionAllowedByProduction,
  resolveDefaultOrderTask,
  resolveOrderActionTasks,
  type ResolveOrderActionTasksInput,
} from "./orderDetailActions";
import { getAllowedPaymentTransitions } from "./paymentStateMachine";
import { getOrderDetailSlaIndicator, getSlaIndicator } from "../transitions";

function baseInput(overrides: Partial<ResolveOrderActionTasksInput> = {}): ResolveOrderActionTasksInput {
  return {
    orderStatus: OrderStatus.PREPARED,
    orderDelivery: OrderDelivery.DELIVERY,
    deliveryPersonId: 7,
    deliveryAddress: "KCN Hoa Khanh",
    vehicleInfo: "43C-123.45",
    paymentStatus: PaymentStatus.NOT_CONFIRMED,
    allowedTransitions: [],
    canMarkNoStock: false,
    productionAllowedActions: [],
    deliveryCapabilities: {
      canEditAddress: false,
      canEditVehicle: false,
      canEditDispatchNote: false,
      canAssignAnyDriver: false,
    },
    canDeleteOrder: false,
    paymentHasIntent: false,
    paymentLoadError: false,
    paymentCapabilities: { canView: false, canUpdate: false, canApprove: false },
    photoUploadCapabilities: {
      canUploadAny: false,
      canUploadBefore: false,
      canUploadAfter: false,
      canUploadReceipt: false,
    },
    savedPhotoTypes: [],
    ...overrides,
  };
}

describe("orderDetailActions resolver (X1–X8, S01–S08, P01)", () => {
  it("X1: CREATED -> NO_STOCK only appears via F01 canMarkNoStock, never duplicated", () => {
    const withF01 = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.CREATED,
        allowedTransitions: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
        canMarkNoStock: true,
      }),
    );
    const missingTasks = withF01.filter((t) => t.id === "missing");
    expect(missingTasks).toHaveLength(1);
    expect(missingTasks[0].missingSource).toBe("production_mark_no_stock");

    const withoutF01 = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.CREATED,
        allowedTransitions: [OrderStatus.PREPARING],
        canMarkNoStock: false,
      }),
    );
    expect(withoutF01.some((t) => t.id === "missing")).toBe(false);
    expect(withoutF01.some((t) => t.id === "check_stock")).toBe(true);
    expect(resolveDefaultOrderTask(withoutF01, "check_stock")).toEqual({ kind: "selected", taskId: "check_stock" });
    expect(withF01.some((t) => t.id === "check_stock")).toBe(true);
    expect(resolveDefaultOrderTask(withF01, "check_stock")).toEqual({ kind: "selected", taskId: "check_stock" });
  });

  it("lets the driver complete delivery details before starting delivery", () => {
    const input = baseInput({
      deliveryAddress: null,
      vehicleInfo: null,
      allowedTransitions: [OrderStatus.DELIVERING],
      savedPhotoTypes: [PhotoType.BEFORE_DELIVERY],
      deliveryCapabilities: {
        canEditAddress: true,
        canEditVehicle: true,
        canEditDispatchNote: false,
        canAssignAnyDriver: false,
      },
    });
    const tasks = resolveOrderActionTasks(input);
    expect(tasks.find((task) => task.id === "dispatch")).toMatchObject({ blocked: false });
    expect(tasks.find((task) => task.id === "start")).toMatchObject({
      blocked: true,
      remediationTaskId: "dispatch",
    });

    const readyTasks = resolveOrderActionTasks({
      ...input,
      deliveryAddress: "KCN Hoa Khanh",
      vehicleInfo: "43C-123.45",
    });
    expect(readyTasks.find((task) => task.id === "start")).toMatchObject({ blocked: false });
  });

  it("X3: locks dispatch task when DELIVERING and actor can only assign driver", () => {
    const tasks = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.DELIVERING,
        deliveryCapabilities: {
          canEditAddress: false,
          canEditVehicle: false,
          canEditDispatchNote: false,
          canAssignAnyDriver: true,
        },
      }),
    );
    const dispatch = tasks.find((t) => t.id === "dispatch");
    expect(dispatch).toBeDefined();
    expect(dispatch?.blocked).toBe(true);
    expect(dispatch?.blockedReasons[0]).toContain("Đang giao");
  });

  it("X3: keeps dispatch editable when DELIVERING and actor can also edit vehicle", () => {
    const tasks = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.DELIVERING,
        deliveryCapabilities: {
          canEditAddress: false,
          canEditVehicle: true,
          canEditDispatchNote: false,
          canAssignAnyDriver: true,
        },
      }),
    );
    expect(tasks.find((t) => t.id === "dispatch")?.blocked).toBe(false);
  });

  it("X5: requires after-delivery photo for ePOD/pickup and keeps pickup independent of receipt", () => {
    const startMissing = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.PREPARED,
        orderDelivery: OrderDelivery.DELIVERY,
        allowedTransitions: [OrderStatus.DELIVERING],
        savedPhotoTypes: [],
      }),
    );
    expect(startMissing.find((t) => t.id === "start")?.blocked).toBe(true);

    const startReady = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.PREPARED,
        orderDelivery: OrderDelivery.DELIVERY,
        allowedTransitions: [OrderStatus.DELIVERING],
        savedPhotoTypes: [PhotoType.BEFORE_DELIVERY],
      }),
    );
    expect(startReady.find((t) => t.id === "start")?.blocked).toBe(false);

    const pickupReady = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.PREPARED,
        orderDelivery: OrderDelivery.SELF_PICKUP,
        deliveryAddress: null,
        vehicleInfo: null,
        allowedTransitions: [OrderStatus.DELIVERED],
        savedPhotoTypes: [PhotoType.AFTER_DELIVERY],
      }),
    );
    expect(pickupReady.find((t) => t.id === "pickup")?.blocked).toBe(false);
    expect(getMissingDeliveryPhotos("pickup", OrderDelivery.SELF_PICKUP, [PhotoType.AFTER_DELIVERY])).toEqual([]);

    const finishMissingReceipt = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.DELIVERING,
        orderDelivery: OrderDelivery.DELIVERY,
        allowedTransitions: [OrderStatus.DELIVERED],
        savedPhotoTypes: [PhotoType.AFTER_DELIVERY],
      }),
    );
    expect(finishMissingReceipt.find((t) => t.id === "finish")?.blocked).toBe(false);
    expect(getMissingDeliveryPhotos("finish", OrderDelivery.DELIVERY, [PhotoType.AFTER_DELIVERY])).toEqual([]);
  });

  it("S06: labels delivery rollback consistently as Huỷ giao hàng", () => {
    const normalRollback = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.DELIVERING,
        allowedTransitions: [OrderStatus.PREPARED],
      }),
    );
    expect(normalRollback.find((t) => t.id === "rollback")?.label).toBe("Huỷ giao hàng");
  });

  it("P01: uses payment_ops when intent exists or load failed, never falling back to legacy", () => {
    const loadFailed = resolveOrderActionTasks(
      baseInput({
        paymentHasIntent: false,
        paymentLoadError: true,
        paymentCapabilities: { canView: true, canUpdate: true, canApprove: false },
      }),
    );
    expect(loadFailed.map((t) => t.id)).toContain("payment_ops");
    expect(loadFailed.map((t) => t.id)).not.toContain("legacy_payment");
  });

  it("X7: keeps showPayment closed when view/update/approve are all false", () => {
    const hidden = resolveOrderActionTasks(
      baseInput({
        paymentHasIntent: true,
        paymentHasReconcilableTx: true,
        paymentCapabilities: { canView: false, canUpdate: false, canApprove: false },
      }),
    );
    expect(hidden.some((t) => t.id === "payment_ops" || t.id === "legacy_payment")).toBe(false);
  });

  it("default task never preselects risky actions and rejects invalid ?task", () => {
    const riskyOnly = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.CANCELLED,
        allowedTransitions: [OrderStatus.CREATED],
        canDeleteOrder: true,
      }),
    );
    expect(resolveDefaultOrderTask(riskyOnly)).toEqual({ kind: "choose_risky" });
    expect(resolveDefaultOrderTask(riskyOnly, "dispatch")).toEqual({
      kind: "unavailable",
      requestedTask: "dispatch",
    });
    expect(resolveDefaultOrderTask(riskyOnly, "check_stock")).toEqual({
      kind: "unavailable",
      requestedTask: "check_stock",
    });
    expect(resolveDefaultOrderTask(riskyOnly, "reopen")).toEqual({
      kind: "selected",
      taskId: "reopen",
    });
  });

  it("X8: detail SLA stops tracking for CANCELLED without modifying list getSlaIndicator", () => {
    const deadline = new Date("2026-12-15T10:00:00Z");
    const cancelledDetail = getOrderDetailSlaIndicator(deadline, OrderStatus.CANCELLED);
    expect(cancelledDetail.text).toBe("Đã hủy · dừng theo dõi hạn");
    expect(cancelledDetail.variant).toBe("cancelled");

    const deliveredDetail = getOrderDetailSlaIndicator(deadline, OrderStatus.DELIVERED);
    expect(deliveredDetail.text).toBe("✅ Đã hoàn thành");
    expect(deliveredDetail.variant).toBe("done");

    // List SLA helper is now consistent with the detail view for cancelled orders
    expect(getSlaIndicator(deadline, OrderStatus.CANCELLED).text).toBe("Đã hủy · dừng theo dõi hạn");
  });

  it("X1 & X2: production transition filter blocks CREATED->NO_STOCK and NO_STOCK->PREPARING even when uncased/hidden", () => {
    expect(
      isTransitionAllowedByProduction({
        orderStatus: OrderStatus.CREATED,
        toStatus: OrderStatus.NO_STOCK,
        activeProductionStage: null,
      }),
    ).toBe(false);

    expect(
      isTransitionAllowedByProduction({
        orderStatus: OrderStatus.NO_STOCK,
        toStatus: OrderStatus.PREPARING,
        activeProductionStage: null,
      }),
    ).toBe(false);

    expect(
      isTransitionAllowedByProduction({
        orderStatus: OrderStatus.CUTTING,
        toStatus: OrderStatus.PREPARING,
        activeProductionStage: "CUTTING",
      }),
    ).toBe(false);

    expect(
      isTransitionAllowedByProduction({
        orderStatus: OrderStatus.PULLING,
        toStatus: OrderStatus.PREPARING,
        activeProductionStage: "PULLING",
      }),
    ).toBe(false);

    expect(
      isTransitionAllowedByProduction({
        orderStatus: OrderStatus.STOCK_READY,
        toStatus: OrderStatus.PREPARING,
        activeProductionStage: "STOCK_READY",
      }),
    ).toBe(true);
  });

  it("X6: payment state machine never allows direct PAID from NOT_CONFIRMED or editing from PAID", () => {
    expect(getAllowedPaymentTransitions(PaymentStatus.NOT_CONFIRMED)).not.toContain(PaymentStatus.PAID);
    expect(getAllowedPaymentTransitions(PaymentStatus.CASH)).toEqual([
      PaymentStatus.NOT_CONFIRMED,
      PaymentStatus.PAY_LATER,
      PaymentStatus.DEBT,
    ]);
    expect(getAllowedPaymentTransitions(PaymentStatus.AWAIT_APPROVAL)).toEqual([
      PaymentStatus.PAID,
      PaymentStatus.NOT_CONFIRMED,
    ]);
    expect(getAllowedPaymentTransitions(PaymentStatus.PAID)).toEqual([]);
  });

  it("X7 & E01: opens payment_ops for VIEW actor with intent, and exposes photos task for coordinator without handover", () => {
    const viewWithIntent = resolveOrderActionTasks(
      baseInput({
        paymentHasIntent: true,
        paymentCapabilities: { canView: true, canUpdate: false, canApprove: false },
      }),
    );
    expect(viewWithIntent.some((t) => t.id === "payment_ops")).toBe(true);

    const coordinatorPhotos = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.DELIVERING,
        allowedTransitions: [],
        photoUploadCapabilities: {
          canUploadAny: true,
          canUploadBefore: true,
          canUploadAfter: false,
          canUploadReceipt: false,
        },
      }),
    );
    expect(coordinatorPhotos.some((t) => t.id === "photos")).toBe(true);
  });

  it("exposes create_complaint action only when canCreateComplaint is true", () => {
    const deliveredWithComplaintPerm = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.DELIVERED,
        canCreateComplaint: true,
      }),
    );
    expect(deliveredWithComplaintPerm.find((t) => t.id === "create_complaint")).toMatchObject({
      id: "create_complaint",
      label: "Tạo phiếu khiếu nại",
      riskLevel: "normal",
      blocked: false,
    });
    expect(
      resolveDefaultOrderTask(deliveredWithComplaintPerm, "create_complaint"),
    ).toEqual({ kind: "selected", taskId: "create_complaint" });

    const withoutComplaintPerm = resolveOrderActionTasks(
      baseInput({
        orderStatus: OrderStatus.DELIVERED,
        canCreateComplaint: false,
      }),
    );
    expect(withoutComplaintPerm.some((t) => t.id === "create_complaint")).toBe(false);
  });
});
