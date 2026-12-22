import "server-only";

import { OrderStatus, PhotoType } from "@prisma/client";
import { requireActor } from "@/modules/authz";
import { getAssignableDrivers, getOrderByIdScoped } from "@/modules/orders/queries";
import {
  getOrderProductionHistory,
  getOrderWarehouseReceipts,
  getProductionCapabilities,
  getProductionDetailForOrder,
  type ProductionDetail,
  type WarehouseReceiptPhotoView,
} from "@/modules/orders/productionQueries";
import { logger } from "@/infrastructure/logger";
import { getPotentialTransitions } from "@/modules/orders/transitions";
import { getPaymentOperations } from "@/modules/payments/queries";
import { getActiveVehicleOptions } from "@/modules/vehicles/queries";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { resolveCapabilitiesBatch } from "@/lib/authorization/resolve-capabilities.server";
import { resolveDeliveryPhotoUploadCapabilities } from "@/lib/authorization/order-photo-capabilities.server";
import type { OrderDeliveryCapabilities } from "@/permissions/orderDeliveryCapabilities";
import { canEditAnyOrderDeliveryField } from "@/permissions/orderDeliveryCapabilities";
import { getMissingPreparedRequirements } from "@/modules/orders/domain/preparedRequirements";
import {
  isTransitionAllowedByProduction,
  resolveDefaultOrderTask,
  resolveOrderActionTasks,
  type DefaultOrderTaskSelection,
  type OrderActionTask,
} from "@/modules/orders/domain/orderDetailActions";
import { loadOrderProduction, loadProductionSupplierCatalog, type ProductionSearchParams, type SupplierCatalog } from "../production/productionPageData";
import { getProductionOrderPresentation } from "../production/productionPresentation";
import { dashboardReturn } from "../../dashboardLocation";
import { taskReturn } from "../../taskLocation";
import type { OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import type { ShipperOption } from "./DeliveryActions";
import type { VehicleOption } from "@/modules/vehicles/types";

type ProductionTaskAction = "CREATE_CUT_ORDER" | "CONFIRM_SUPPLIER_ORDER" | "START_PULLING"
  | "RECEIPT_AND_CONFIRM" | "CONFIRM_STOCK_READY";
type ProductionTaskSelection =
  | { kind: "selected"; action: ProductionTaskAction }
  | { kind: "unavailable"; requestedTask: string };

export function sanitizeInternalReturnTo(raw: unknown, fallback = "/orders"): string {
  if (typeof raw !== "string") return fallback;
  if (raw !== raw.trim() || !/^\/(?![/\\])[^\r\n\t\\]*$/.test(raw)) return fallback;
  const path = raw.split(/[?#]/, 1)[0];
  // Dedicated task links must pass taskReturn, never this legacy fallback.
  if (path.startsWith("/tasks") || path.includes("%") || path.split("/").some(part => part === "." || part === "..")) return fallback;
  return raw;
}

function resolveProductionTaskSelection(raw: unknown, detail: Omit<ProductionDetail, "history">): ProductionTaskSelection | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") return { kind: "unavailable", requestedTask: "" };
  const tasks: Record<string, { action: ProductionTaskAction; allowed: readonly string[] }> = {
    cut: { action: "CREATE_CUT_ORDER", allowed: ["CREATE_CUT_ORDER"] },
    supplier: { action: "CONFIRM_SUPPLIER_ORDER", allowed: ["CONFIRM_SUPPLIER_ORDER"] },
    pulling: { action: "START_PULLING", allowed: ["START_PULLING"] },
    stock: { action: "RECEIPT_AND_CONFIRM", allowed: ["UPLOAD_RECEIPT", "CONFIRM_WAREHOUSE_RECEIPT"] },
    stock_ready: { action: "CONFIRM_STOCK_READY", allowed: ["CONFIRM_STOCK_READY"] },
  };
  const requested = Object.hasOwn(tasks, raw) ? tasks[raw] : undefined;
  if (!requested || !requested.allowed.some((action) => detail.allowedActions.includes(action as never))) {
    return { kind: "unavailable", requestedTask: raw };
  }
  return { kind: "selected", action: requested.action };
}

export type OrderDetailContextResult =
  | { found: false; returnTo: string }
  | {
      found: true;
      access: "production-only";
      returnTo: string;
      fromDashboard: boolean;
      actionTaskSelection?: ProductionTaskSelection;
      order: { id: number; version: number; orderCode: string };
      productionDetail: Omit<ProductionDetail, "history">;
      supplierCatalog: SupplierCatalog | undefined;
      warehouseReceipts?: WarehouseReceiptPhotoView[];
    }
  | {
      found: true;
      access: "full";
      actorId: number;
      returnTo: string;
      fromDashboard: boolean;
      order: Extract<Awaited<ReturnType<typeof getOrderByIdScoped>>, { success: true }>["data"];
      photosWithCapabilities: OrderPhotoView[];
      photosByType: Record<PhotoType, OrderPhotoView[]>;
      canDeleteOrder: boolean;
      canEditBasic: boolean;
      canManageTracking: boolean;
      isAssignedDriver: boolean;
      deliveryReadOnly: boolean;
      canClaimDelivery: boolean;
      canUnclaimDelivery: boolean;
      allowedTransitions: OrderStatus[];
      statusLabels: Partial<Record<OrderStatus, string>> | undefined;
      deliveryCapabilities: OrderDeliveryCapabilities;
      photoUploadCapabilities: ReturnType<typeof resolveDeliveryPhotoUploadCapabilities>;
      productionDetail: Awaited<ReturnType<typeof loadOrderProduction>>["detail"];
      canMarkNoStock: boolean;
      productionEvents: Awaited<ReturnType<typeof loadOrderProduction>>["productionEvents"];
      productionHistory: Awaited<ReturnType<typeof getOrderProductionHistory>>;
      warehouseReceipts?: WarehouseReceiptPhotoView[];
      productionPresentation: ReturnType<typeof getProductionOrderPresentation>;
      paymentCapabilities: {
        canView: boolean;
        canUpdate: boolean;
        canApprove: boolean;
      };
      canViewPaymentOperations: boolean;
      paymentOperations: Awaited<ReturnType<typeof getPaymentOperations>> | null;
      paymentLoadError: boolean;
      shippers: ShipperOption[];
      vehicleOptions: VehicleOption[];
      supplierCatalog: SupplierCatalog | undefined;
      tasks: OrderActionTask[];
      defaultTaskSelection: DefaultOrderTaskSelection;
    };

async function loadWarehouseReceiptsSafe(orderId: number): Promise<WarehouseReceiptPhotoView[]> {
  try {
    return await getOrderWarehouseReceipts(orderId);
  } catch (error) {
    logger.warn("Failed to load warehouse receipt photos", {
      orderId,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return [];
  }
}

export async function loadOrderDetailContext(
  orderIdRaw: string,
  resolvedSearchParams: ProductionSearchParams,
  options: { includeActionData?: boolean; actionPathname?: string; includeWarehouseReceipts?: boolean } = {},
): Promise<OrderDetailContextResult> {
  const actor = await requireActor();
  const orderId = Number(orderIdRaw);
  const taskTarget = Number.isSafeInteger(orderId) && orderId > 0
    ? taskReturn(resolvedSearchParams.returnTo, orderId) : null;
  const dashboardTarget = Number.isSafeInteger(orderId) && orderId > 0
    ? dashboardReturn(resolvedSearchParams.returnTo, orderId) : null;
  const fromDashboard = taskTarget !== null || dashboardTarget !== null;
  const returnTo = taskTarget ?? dashboardTarget ?? sanitizeInternalReturnTo(resolvedSearchParams.returnTo);

  const orderResult = await getOrderByIdScoped(actor, orderId);
  if (!orderResult.success) {
    if (!Number.isSafeInteger(orderId) || orderId <= 0) return { found: false, returnTo };

    const productionResult = await getProductionDetailForOrder(orderId).catch(() => null);
    if (!productionResult) return { found: false, returnTo };

    const { history, salesOrder, ...safeProductionData } = productionResult;
    void history;
    void salesOrder;
    const productionDetail: Omit<ProductionDetail, "history"> = {
      ...safeProductionData,
      salesOrder: null,
    };
    const actionTaskSelection = options.includeActionData
      ? resolveProductionTaskSelection(resolvedSearchParams.task, productionDetail)
      : undefined;
    let supplierCatalog: SupplierCatalog | undefined;
    if (options.includeActionData && actionTaskSelection?.kind !== "unavailable" &&
      (!actionTaskSelection || actionTaskSelection.action === "CONFIRM_SUPPLIER_ORDER") &&
      productionDetail.allowedActions.includes("CONFIRM_SUPPLIER_ORDER")) {
      const capabilities = await getProductionCapabilities();
      const supplierParams: ProductionSearchParams = {
        view: resolvedSearchParams.view,
        ncc: resolvedSearchParams.ncc,
        nccAfter: resolvedSearchParams.nccAfter,
        returnTo,
      };
      supplierCatalog = await loadProductionSupplierCatalog(
        productionDetail,
        capabilities,
        options.actionPathname ?? `/orders/${orderId}`,
        supplierParams,
      );
    }

    const shouldLoadWarehouseReceipts =
      Boolean(options.includeWarehouseReceipts) &&
      productionDetail.case !== null &&
      (productionDetail.stage === "WAREHOUSE_RECEIVED" || productionDetail.stage === "STOCK_READY");
    const warehouseReceipts = shouldLoadWarehouseReceipts
      ? await loadWarehouseReceiptsSafe(productionDetail.orderId)
      : [];

    return {
      found: true,
      access: "production-only",
      returnTo,
      fromDashboard,
      actionTaskSelection,
      order: {
        id: productionDetail.orderId,
        version: productionDetail.orderVersion,
        orderCode: productionDetail.orderCode,
      },
      productionDetail,
      supplierCatalog,
      warehouseReceipts,
    };
  }

  const order = orderResult.data;
  const orderContext = { createdById: order.createdById, deliveryPersonId: order.deliveryPersonId };
  const legacyDetailAccess = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DETAIL_VIEW, orderContext).allowed;
  const deliveryReadOnly = !legacyDetailAccess && order.deliveryPersonId !== actor.id;
  const canClaimDelivery = order.deliveryPersonId === null &&
    order.orderStatus !== OrderStatus.DELIVERING && order.orderStatus !== OrderStatus.DELIVERED && order.orderStatus !== OrderStatus.CANCELLED &&
    authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_CLAIM, { ...orderContext, targetDeliveryPersonId: actor.id }).allowed;
  const canUnclaimDelivery = !deliveryReadOnly && order.deliveryPersonId === actor.id &&
    order.orderStatus !== OrderStatus.DELIVERING && order.orderStatus !== OrderStatus.DELIVERED && order.orderStatus !== OrderStatus.CANCELLED &&
    authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_UNCLAIM, { ...orderContext, targetDeliveryPersonId: null }).allowed;
  const canDeleteOrder = !deliveryReadOnly && authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELETE, orderContext).allowed;
  const canEditBasic = !deliveryReadOnly && authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.BASIC_INFO_UPDATE, orderContext).allowed;
  const canManageTracking = !deliveryReadOnly && authorizeBusinessAction(actor, BUSINESS_ACTIONS.TRACKING.LINK_CREATE, orderContext).allowed;
  const isAssignedDriver = order.deliveryPersonId === actor.id;

  const [{ detail: productionDetail, capabilities: productionCapabilities, canMarkNoStock, productionEvents }, productionHistory] =
    await Promise.all([
      loadOrderProduction(order.id, order.orderStatus === OrderStatus.CREATED),
      getOrderProductionHistory(order.id),
    ]);
  const shouldLoadWarehouseReceipts =
    Boolean(options.includeWarehouseReceipts) &&
    !deliveryReadOnly &&
    Boolean(productionHistory?.some((event) => event.action === "CONFIRM_WAREHOUSE_RECEIPT"));
  const warehouseReceipts = shouldLoadWarehouseReceipts
    ? await loadWarehouseReceiptsSafe(order.id)
    : [];

  const productionPresentation = getProductionOrderPresentation(order, productionDetail, order.statusLogs);

  // X2: Server checks actual open case independently of actor's production read permission.
  const allowedTransitions = deliveryReadOnly ? [] : getPotentialTransitions(order.orderStatus, order.orderDelivery).filter((toStatus) => {
    if (
      !isTransitionAllowedByProduction({
        orderStatus: order.orderStatus,
        toStatus,
        activeProductionStage: order.activeProductionStage,
      })
    ) {
      return false;
    }

    const action =
      order.orderStatus === OrderStatus.CANCELLED && toStatus === OrderStatus.CREATED
        ? BUSINESS_ACTIONS.ORDER.STATUS_REOPEN
        : BUSINESS_ACTIONS.ORDER.STATUS_TRANSITION;
    return authorizeBusinessAction(actor, action, {
      createdById: order.createdById,
      deliveryPersonId: order.deliveryPersonId,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      toStatus,
    }).allowed;
  });

  const statusLabels = undefined;

  const deliveryCapabilities: OrderDeliveryCapabilities = {
    canEditAddress: !deliveryReadOnly && authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_ADDRESS_UPDATE, order).allowed,
    canEditVehicle: !deliveryReadOnly && authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_VEHICLE_UPDATE, orderContext).allowed,
    canEditDispatchNote: !deliveryReadOnly && authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_DISPATCH_NOTE_UPDATE, orderContext).allowed,
    canAssignAnyDriver: !deliveryReadOnly && authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_ASSIGN, {
      ...orderContext,
      targetDeliveryPersonId: actor.id + 1,
    }).allowed,
  };

  const photoUploadCapabilities = deliveryReadOnly
    ? { canUploadAny: false, canUploadBefore: false, canUploadAfter: false, canUploadReceipt: false }
    : resolveDeliveryPhotoUploadCapabilities(actor, order, allowedTransitions);

  const paymentContext = { createdById: order.createdById, deliveryPersonId: order.deliveryPersonId };
  const canViewPaymentOperations = [
    BUSINESS_ACTIONS.PAYMENT.OPERATIONS_VIEW,
    BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE,
    BUSINESS_ACTIONS.PAYMENT.TRANSACTION_RECONCILE,
    BUSINESS_ACTIONS.PAYMENT.PROVIDER_REQUEST_RETRY,
  ].some((action) => authorizeBusinessAction(actor, action, paymentContext).allowed);

  const paymentCapabilities = {
    canView: authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.OPERATIONS_VIEW, paymentContext).allowed,
    canUpdate: authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.STATUS_UPDATE, paymentContext).allowed,
    canApprove: authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE, paymentContext).allowed,
  };
  const showPaymentPanel =
    paymentCapabilities.canView || paymentCapabilities.canUpdate || paymentCapabilities.canApprove;

  const paymentEvidenceCount = order.photos.filter(
    (photo) => photo.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT,
  ).length;
  const photoDeleteCapabilities = resolveCapabilitiesBatch(
    actor,
    BUSINESS_ACTIONS.ORDER.PHOTO_DELETE,
    order.photos.map((photo) => ({
      id: photo.id,
      context: {
        createdById: order.createdById,
        deliveryPersonId: order.deliveryPersonId,
        orderStatus: order.orderStatus,
        paymentStatus: order.paymentStatus,
        uploadedById: photo.uploadedById,
        photoKind: photo.photoType,
        paymentEvidenceCount,
      },
    })),
  );
  const photosWithCapabilities: OrderPhotoView[] = order.photos.map((photo) => ({
    id: photo.id,
    filePath: photo.filePath,
    thumbnailPath: photo.thumbnailPath,
    photoType: photo.photoType,
    canDelete: !deliveryReadOnly && (photoDeleteCapabilities.get(photo.id) ?? false),
  }));
  const photosByType: Record<PhotoType, OrderPhotoView[]> = {
    BEFORE_DELIVERY: photosWithCapabilities.filter((p) => p.photoType === PhotoType.BEFORE_DELIVERY),
    AFTER_DELIVERY: photosWithCapabilities.filter((p) => p.photoType === PhotoType.AFTER_DELIVERY),
    RECEIPT: photosWithCapabilities.filter((p) => p.photoType === PhotoType.RECEIPT),
    CONFIRM_RECEIPT_PAYMENT: photosWithCapabilities.filter((p) => p.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT),
  };

  let shippers: ShipperOption[] = [];
  let vehicleOptions: VehicleOption[] = [];
  let supplierCatalog: SupplierCatalog | undefined;
  let paymentOperations: Awaited<ReturnType<typeof getPaymentOperations>> | null = null;
  let paymentLoadError = false;

  if (options.includeActionData && !deliveryReadOnly) {
    const canEditDeliveryNow =
      canEditAnyOrderDeliveryField(deliveryCapabilities) &&
      order.orderStatus !== OrderStatus.DELIVERED &&
      order.orderStatus !== OrderStatus.CANCELLED;

    const [shippersResult, vehiclesResult, supplierResult, paymentResult] = await Promise.all([
      canEditDeliveryNow && deliveryCapabilities.canAssignAnyDriver
        ? getAssignableDrivers(actor)
        : Promise.resolve(null),
      canEditDeliveryNow && deliveryCapabilities.canEditVehicle
        ? getActiveVehicleOptions(actor)
        : Promise.resolve([]),
      loadProductionSupplierCatalog(
        productionDetail,
        productionCapabilities,
        options.actionPathname ?? `/orders/${order.id}`,
        {
          view: resolvedSearchParams.view,
          ncc: resolvedSearchParams.ncc,
          nccAfter: resolvedSearchParams.nccAfter,
          returnTo,
        },
      ),
      canViewPaymentOperations && showPaymentPanel
        ? getPaymentOperations(orderId).then(
            (data) => ({ ok: true as const, data }),
            () => ({ ok: false as const }),
          )
        : Promise.resolve(null),
    ]);

    shippers = shippersResult?.success ? shippersResult.data : [];
    vehicleOptions = vehiclesResult;
    supplierCatalog = supplierResult;
    if (paymentResult) {
      if (paymentResult.ok) paymentOperations = paymentResult.data;
      else paymentLoadError = true;
    }
  }

  const intent = paymentOperations?.intent ?? null;
  const paymentNeedsApproval =
    paymentCapabilities.canApprove && order.paymentStatus === "AWAIT_APPROVAL";
  const paymentHasRetryableQr = Boolean(
    paymentOperations?.permissions.canRetryProviderRequest &&
      intent?.providerRequest?.status === "FAILED" &&
      !intent.providerRequest.providerPaymentId,
  );
  const paymentHasReconcilableTx = Boolean(
    paymentOperations?.permissions.canReconcile &&
      intent?.transactions.some((tx) => tx.allocated),
  );

  const tasks = deliveryReadOnly ? [] : resolveOrderActionTasks({
    orderStatus: order.orderStatus,
    orderDelivery: order.orderDelivery,
    deliveryPersonId: order.deliveryPersonId,
    deliveryAddress: order.deliveryAddress,
    vehicleInfo: order.vehicleInfo,
    paymentStatus: order.paymentStatus,
    allowedTransitions,
    canMarkNoStock,
    productionAllowedActions: productionDetail?.allowedActions ?? [],
    deliveryCapabilities,
    canDeleteOrder,
    paymentHasIntent: Boolean(intent),
    paymentLoadError,
    paymentCapabilities,
    paymentNeedsApproval,
    paymentHasRetryableQr,
    paymentHasReconcilableTx,
    photoUploadCapabilities,
    savedPhotoTypes: [...new Set(order.photos.map((p) => p.photoType))],
  }).filter((task) => !dashboardTarget || task.id !== "dispatch" || (order.orderStatus === OrderStatus.PREPARED &&
    order.activeProductionStage === null));

  const requestedTask =
    typeof resolvedSearchParams.task === "string" ? resolvedSearchParams.task : undefined;
  const deliveryMissingRequired =
    getMissingPreparedRequirements(order.orderDelivery, {
      deliveryAddress: order.deliveryAddress,
      vehicleInfo: order.vehicleInfo,
      deliveryPersonId: order.deliveryPersonId,
    }).length > 0;
  const paymentActionPending = Boolean(
    paymentNeedsApproval || paymentHasRetryableQr || paymentHasReconcilableTx,
  );
  const defaultTaskSelection = resolveDefaultOrderTask(tasks, requestedTask, {
    deliveryMissingRequired,
    paymentActionPending,
  });
  return {
    found: true,
    access: "full",
    actorId: actor.id,
    returnTo,
    fromDashboard,
    order,
    photosWithCapabilities,
    photosByType,
    canDeleteOrder,
    canEditBasic,
    canManageTracking,
    isAssignedDriver,
    deliveryReadOnly,
    canClaimDelivery,
    canUnclaimDelivery,
    allowedTransitions,
    statusLabels,
    deliveryCapabilities,
    photoUploadCapabilities,
    productionDetail,
    canMarkNoStock,
    productionEvents,
    productionHistory,
    warehouseReceipts,
    productionPresentation,
    paymentCapabilities,
    canViewPaymentOperations,
    paymentOperations,
    paymentLoadError,
    shippers,
    vehicleOptions,
    supplierCatalog,
    tasks,
    defaultTaskSelection,
  };
}
