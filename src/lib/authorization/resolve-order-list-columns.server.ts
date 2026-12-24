import "server-only";
import { ORDER_TABLE_COLUMNS, type OrderColumnKey } from "@/modules/orders/tableColumns";
import { authorizeBusinessAction } from "./authorize-business-action.server";
import { BUSINESS_ACTIONS as A, type BusinessAction } from "./business-actions";
import { resolveOrderScope } from "./scopes/order-scope.server";
import type { AuthorizationSubject } from "./subject";

type OrderListFieldAction = Extract<BusinessAction, `order.list.field.${string}`>;

/**
 * Mapping duy nhất giữa `OrderColumnKey` và `BUSINESS_ACTIONS.ORDER.FIELD_*_VIEW`.
 * Giá trị `null` là cột cốt lõi luôn hiển thị cho mọi actor vượt qua `ORDER.LIST_VIEW`.
 */
const COLUMN_FIELD_ACTION: Readonly<Record<OrderColumnKey, OrderListFieldAction | null>> = {
  orderCode: null,
  customer: null,
  orderType: null,
  slaDeadline: null,
  orderStatus: A.ORDER.FIELD_STATUS_VIEW,
  deliveryPerson: A.ORDER.FIELD_DELIVERY_PERSON_VIEW,
  cutOrderText: A.ORDER.FIELD_CUT_ORDER_TEXT_VIEW,
  requestedSlaText: A.ORDER.FIELD_REQUESTED_SLA_TEXT_VIEW,
  supplier: A.ORDER.FIELD_SUPPLIER_VIEW,
  salesNote: A.ORDER.FIELD_SALES_NOTE_VIEW,
  dispatchNote: A.ORDER.FIELD_DISPATCH_NOTE_VIEW,
  procurementNote: A.ORDER.FIELD_PROCUREMENT_NOTE_VIEW,
  orderDelivery: A.ORDER.FIELD_DELIVERY_INFO_VIEW,
  paymentStatus: A.ORDER.FIELD_PAYMENT_STATUS_VIEW,
  createdBy: A.ORDER.FIELD_CREATOR_VIEW,
  createdAt: A.ORDER.FIELD_CREATED_AT_VIEW,
};

export interface OrderListColumnAccess {
  allowedColumns: OrderColumnKey[];
  canViewDeliveryAddress: boolean;
}

/**
 * Trả về danh sách cột được phép xem trên `/orders` (theo đúng thứ tự mặc định của catalog).
 * Mọi permission check đều đi qua `BUSINESS_POLICY_REGISTRY`.
 */
export function resolveOrderListColumns(subject: AuthorizationSubject): OrderListColumnAccess {
  if (!authorizeBusinessAction(subject, A.ORDER.LIST_VIEW, undefined).allowed) {
    return { allowedColumns: [], canViewDeliveryAddress: false };
  }

  const allowedColumns = ORDER_TABLE_COLUMNS
    .filter(({ key }) => {
      const action = COLUMN_FIELD_ACTION[key];
      return action === null || authorizeBusinessAction(subject, action, undefined).allowed;
    })
    .map((column) => column.key);

  const canViewDeliveryAddress = authorizeBusinessAction(
    subject,
    A.ORDER.FIELD_DELIVERY_INFO_VIEW,
    undefined,
  ).allowed;

  return { allowedColumns, canViewDeliveryAddress };
}

export type OrderListScopeKind = "all" | "production_queue" | "delivery_queue" | "own";

/** Phân loại phạm vi đơn hàng hiển thị trên `/orders` để đồng bộ mô tả header với row-scope thực tế. */
export function resolveOrderListScopeKind(subject: AuthorizationSubject): OrderListScopeKind {
  const scope = resolveOrderScope(
    subject,
    ["ALL", "CREATED_BY_ACTOR", "ASSIGNED_TO_ACTOR", "UNASSIGNED"],
    A.ORDER.LIST_VIEW,
  );
  if (scope.kind === "all") return "all";
  if (scope.kind === "order") {
    const productionDecision = authorizeBusinessAction(subject, A.PRODUCTION.VIEW_QUEUE, {
      kind: "queue",
    });
    if (
      productionDecision.allowed &&
      productionDecision.scope.kind === "production" &&
      productionDecision.scope.activeStages?.length
    ) {
      return "production_queue";
    }
    if (scope.grants.includes("UNASSIGNED")) return "delivery_queue";
  }
  return "own";
}
