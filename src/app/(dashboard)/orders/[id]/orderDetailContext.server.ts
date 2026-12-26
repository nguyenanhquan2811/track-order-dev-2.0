import "server-only";

import { OrderStatus, PhotoType } from "@prisma/client";
import { requireActor } from "@/modules/authz";
import { getAssignableDrivers, getOrderByIdScoped } from "@/modules/orders/queries";
import {
  canMarkProductionNoStock,
  getProductionCapabilities,
  getProductionDetailForOrder,
  type ProductionDetail,
} from "@/modules/orders/productionQueries";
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
import { loadProductionSupplierCatalog, type SupplierCatalog } from "../production/productionPageData";
import { dashboardReturn } from "../../dashboardLocation";
import { taskReturn } from "../../taskLocation";
import type { OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import type { ShipperOption } from "./DeliveryActions";
import type { VehicleOption } from "@/modules/vehicles/types";

export type OrderDetailSearchParams = Record<string, string | string[] | undefined>;

export function sanitizeInternalReturnTo(raw: unknown, fallback = "/orders"): string {
  if (typeof raw !== "string") return fallback;
  if (raw !== raw.trim() || !/^\/(?![/\\])[^\r\n\t\\]*$/.test(raw)) return fallback;
  const path = raw.split(/[?#]/, 1)[0];
  // Dedicated task links must pass taskReturn, never this legacy fallback.
  if (path.startsWith("/tasks") || path.includes("%") || path.split("/").some((part) => part === "." || part === "..")) {
    return fallback;
  }
  return raw;
}

async function loadOrderProduction(orderId: number, isCreated: boolean) {
  const [capabilities, canMarkNoStock] = await Promise.all([
    getProductionCapabilities(),
    isCreated ? canMarkProductionNoStock(orderId) : Promise.resolve(false),
  ]);
  const detail = capabilities.canViewQueue ? await getProductionDetailForOrder(orderId) : null;
  return { capabilities, canMarkNoStock, detail };
}

export type OrderDetailContextResult =
  | { found: false; returnTo: string }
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
      deliveryCapabilities: OrderDeliveryCapabilities;
      photoUploadCapabilities: ReturnType<typeof resolveDeliveryPhotoUploadCapabilities>;
      productionDetail: ProductionDetail | null;
      supplierCatalog: SupplierCatalog | undefined;
      canMarkNoStock: boolean;
      paymentCapabilities: {
        canView: boolean;
        canUpdate: boolean;
        canApprove: boolean;
      };
      canViewPaymentOperations: boolean;
      paymentOperations: Awaited<ReturnType<typeof getPaymentOperations>> | null;
      paymentLoadError: boolean;
      canCreateComplaint: boolean;
      canViewComplaints: boolean;
      shippers: ShipperOption[];
      vehicleOptions: VehicleOption[];
      tasks: OrderActionTask[];
      defaultTaskSelection: DefaultOrderTaskSelection;
    };

export async function loadOrderDetailContext(
  orderIdRaw: string,
  resolvedSearchParams: OrderDetailSearchParams,
  options: { includeActionData?: boolean; actionPathname?: string } = {},
): Promise<OrderDetailContextResult> {
  const actor = await requireActor();
  const orderId = Number(orderIdRaw);
  const taskTarget = Number.isSafeInteger(orderId) && orderId > 0
    ? taskReturn(resolvedSearchParams.returnTo, orderId) : null;
  const dashboardTarget = Number.isSafeInteger(orderId) && orderId > 0
    ? dashboardReturn(resolvedSearchParams.returnTo, orderId) : null;
  const fromDashboard = taskTarget !== null || dashboardTarget !== null;
  const returnTo = taskTarget ?? dashboardTarget ?? sanitizeInternalReturnTo(resolvedSearchParams.returnTo);

  if (!Number.isSafeInteger(orderId) || orderId <= 0) {
    return { found: false, returnTo };
  }

  const orderResult = await getOrderByIdScoped(actor, orderId);
  if (!orderResult.success) {
    return { found: false, returnTo };
  }

  const order = orderResult.data;
  const isComplaintChild = order.parentOrderId != null;
  const orderContext = { createdById: order.createdById, deliveryPersonId: order.deliveryPersonId };
  const legacyDetailAccess = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DETAIL_VIEW, orderContext).allowed;
  const deliveryReadOnly = !legacyDetailAccess && order.deliveryPersonId !== actor.id;
  const canClaimDelivery = order.deliveryPersonId === null &&
    order.orderStatus !== OrderStatus.DELIVERING && order.orderStatus !== OrderStatus.DELIVERED && order.orderStatus !== OrderStatus.CANCELLED &&
    authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_CLAIM, { ...orderContext, targetDeliveryPersonId: actor.id }).allowed;
  const canUnclaimDelivery = !deliveryReadOnly && order.deliveryPersonId === actor.id &&
    order.orderStatus !== OrderStatus.DELIVERING && order.orderStatus !== OrderStatus.DELIVERED && order.orderStatus !== OrderStatus.CANCELLED &&
    authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_UNCLAIM, { ...orderContext, targetDeliveryPersonId: null }).allowed;
  const canDeleteOrder = !deliveryReadOnly && !isComplaintChild && !order.hasAnyComplaintHistory && (order.complaints?.length ?? 0) === 0 && authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELETE, orderContext).allowed;
  const canEditBasic = !deliveryReadOnly && authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.BASIC_INFO_UPDATE, orderContext).allowed;
  const canManageTracking = !deliveryReadOnly && authorizeBusinessAction(actor, BUSINESS_ACTIONS.TRACKING.LINK_CREATE, orderContext).allowed;
  const isAssignedDriver = order.deliveryPersonId === actor.id;

  const { capabilities: productionCapabilities, detail: productionDetail, canMarkNoStock } = await loadOrderProduction(
    order.id,
    !isComplaintChild && order.orderStatus === OrderStatus.CREATED,
  );
  const productionAllowedActions = productionDetail?.allowedActions ?? [];
  const hasProductionAction = canMarkNoStock || productionAllowedActions.length > 0;

  const allowedTransitions = deliveryReadOnly ? [] : getPotentialTransitions(order.orderStatus, order.orderDelivery).filter((toStatus) => {
    // Chặn huỷ, reopen và thiếu hàng (NO_STOCK) trực tiếp trên đơn con KN — bắt thao tác qua phiếu khiếu nại.
    if (
      isComplaintChild &&
      (
        toStatus === OrderStatus.CANCELLED ||
        toStatus === OrderStatus.NO_STOCK ||
        (order.orderStatus === OrderStatus.CANCELLED && toStatus === OrderStatus.CREATED)
      )
    ) {
      return false;
    }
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
  const canViewPaymentOperations = !deliveryReadOnly && !isComplaintChild && [
    BUSINESS_ACTIONS.PAYMENT.OPERATIONS_VIEW,
    BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE,
    BUSINESS_ACTIONS.PAYMENT.TRANSACTION_RECONCILE,
    BUSINESS_ACTIONS.PAYMENT.PROVIDER_REQUEST_RETRY,
  ].some((action) => authorizeBusinessAction(actor, action, paymentContext).allowed);

  const paymentCapabilities = {
    canView: !deliveryReadOnly && !isComplaintChild && authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.OPERATIONS_VIEW, paymentContext).allowed,
    canUpdate: !deliveryReadOnly && !isComplaintChild && authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.STATUS_UPDATE, paymentContext).allowed,
    canApprove: !deliveryReadOnly && !isComplaintChild && authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE, paymentContext).allowed,
  };
  const showPaymentPanel =
    !isComplaintChild &&
    (paymentCapabilities.canView || paymentCapabilities.canUpdate || paymentCapabilities.canApprove);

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
    canDelete:
      (!deliveryReadOnly || (photo.photoType === PhotoType.WAREHOUSE_RECEIPT && hasProductionAction)) &&
      (photoDeleteCapabilities.get(photo.id) ?? false),
  }));
  const photosByType: Record<PhotoType, OrderPhotoView[]> = {
    BEFORE_DELIVERY: photosWithCapabilities.filter((p) => p.photoType === PhotoType.BEFORE_DELIVERY),
    AFTER_DELIVERY: photosWithCapabilities.filter((p) => p.photoType === PhotoType.AFTER_DELIVERY),
    RECEIPT: photosWithCapabilities.filter((p) => p.photoType === PhotoType.RECEIPT),
    CONFIRM_RECEIPT_PAYMENT: photosWithCapabilities.filter((p) => p.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT),
    WAREHOUSE_RECEIPT: photosWithCapabilities.filter((p) => p.photoType === PhotoType.WAREHOUSE_RECEIPT),
  };

  let shippers: ShipperOption[] = [];
  let vehicleOptions: VehicleOption[] = [];
  let paymentOperations: Awaited<ReturnType<typeof getPaymentOperations>> | null = null;
  let paymentLoadError = false;
  let supplierCatalog: SupplierCatalog | undefined;

  if (options.includeActionData && (!deliveryReadOnly || hasProductionAction)) {
    const canEditDeliveryNow =
      !deliveryReadOnly &&
      canEditAnyOrderDeliveryField(deliveryCapabilities) &&
      order.orderStatus !== OrderStatus.DELIVERED &&
      order.orderStatus !== OrderStatus.CANCELLED;

    const [shippersResult, vehiclesResult, paymentResult, supplierCatalogResult] = await Promise.all([
      canEditDeliveryNow && deliveryCapabilities.canAssignAnyDriver
        ? getAssignableDrivers(actor)
        : Promise.resolve(null),
      canEditDeliveryNow && deliveryCapabilities.canEditVehicle
        ? getActiveVehicleOptions(actor)
        : Promise.resolve([]),
      !deliveryReadOnly && canViewPaymentOperations && showPaymentPanel
        ? getPaymentOperations(orderId).then(
            (data) => ({ ok: true as const, data }),
            () => ({ ok: false as const }),
          )
        : Promise.resolve(null),
      loadProductionSupplierCatalog(productionDetail, productionCapabilities),
    ]);

    shippers = shippersResult?.success ? shippersResult.data : [];
    vehicleOptions = vehiclesResult;
    supplierCatalog = supplierCatalogResult;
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

  const productionNextTrack = productionDetail?.nextTrack ?? order.activeProductionNextTrack ?? null;
  const tasks = !deliveryReadOnly || hasProductionAction
    ? resolveOrderActionTasks({
        orderStatus: order.orderStatus,
        orderDelivery: order.orderDelivery,
        deliveryPersonId: order.deliveryPersonId,
        deliveryAddress: order.deliveryAddress,
        vehicleInfo: order.vehicleInfo,
        paymentStatus: order.paymentStatus,
        allowedTransitions,
        canMarkNoStock,
        productionAllowedActions,
        productionNextTrack,
        deliveryCapabilities,
        canDeleteOrder,
        paymentHasIntent: !deliveryReadOnly && Boolean(intent),
        paymentLoadError: !deliveryReadOnly && paymentLoadError,
        paymentCapabilities,
        paymentNeedsApproval: !deliveryReadOnly && paymentNeedsApproval,
        paymentHasRetryableQr: !deliveryReadOnly && paymentHasRetryableQr,
        paymentHasReconcilableTx: !deliveryReadOnly && paymentHasReconcilableTx,
        photoUploadCapabilities,
        savedPhotoTypes: [...new Set(order.photos.map((p) => p.photoType))],
      }).filter((task) => !dashboardTarget || task.id !== "dispatch" || (order.orderStatus === OrderStatus.PREPARED &&
        order.activeProductionStage === null))
    : [];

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

  const canCreateComplaint = !deliveryReadOnly && !isComplaintChild &&
    order.orderStatus === OrderStatus.DELIVERED &&
    authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.CREATE, orderContext).allowed;
  const canViewComplaints = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.LIST_VIEW, undefined).allowed;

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
    deliveryCapabilities,
    photoUploadCapabilities,
    productionDetail,
    supplierCatalog,
    canMarkNoStock,
    paymentCapabilities,
    canViewPaymentOperations,
    paymentOperations,
    paymentLoadError,
    canCreateComplaint,
    canViewComplaints,
    shippers,
    vehicleOptions,
    tasks,
    defaultTaskSelection,
  };
}
