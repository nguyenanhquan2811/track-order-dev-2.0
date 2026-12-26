import "server-only";

import {
  OrderDelivery,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderStatus,
  OrderType,
  PaymentStatus,
  Prisma,
} from "@prisma/client";
import { z } from "zod";
import type { Actor } from "@/modules/authz/domain/actor";
import { buildOrderVisibilityWhere } from "@/modules/authz/policies/orderVisibility";
import { orderErrors, orderResult } from "../../domain/types";
import { prisma } from "@/infrastructure/db";
import { isValidVietnamDate, startOfVietnamDate } from "@/shared/utils/timezone";
import { runOrderOperation } from "../runOrderOperation";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { resolveOrderListColumns } from "@/lib/authorization/resolve-order-list-columns.server";
import { ORDER_LIST_PAGE_SIZE } from "../../constants";
import type { OrderColumnKey } from "../../tableColumns";

const DateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isValidVietnamDate, "Ngày không hợp lệ");

const emptyStringToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalQueryFilter = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(emptyStringToUndefined, schema.optional());

const OrderListSchema = z.object({
  search: optionalQueryFilter(z.string().trim().max(255)),
  ownByMe: optionalQueryFilter(z.enum(["own", "notassigned"])),
  taskStatus: optionalQueryFilter(z.enum(["action_needed", "completed", "unpaid", "paid"])),
  status: optionalQueryFilter(z.nativeEnum(OrderStatus)),
  paymentStatus: optionalQueryFilter(z.nativeEnum(PaymentStatus)),
  orderType: optionalQueryFilter(z.nativeEnum(OrderType)),
  orderDelivery: optionalQueryFilter(z.nativeEnum(OrderDelivery)),
  orderKind: optionalQueryFilter(z.enum(["all", "standard", "complaint"])),
  supplierId: optionalQueryFilter(
    z.union([z.literal("none"), z.string().regex(/^c[0-9a-z]{24,29}$/)]),
  ),
  deliveryPersonId: optionalQueryFilter(
    z.union([z.literal("unassigned"), z.coerce.number().int().positive()]),
  ),
  createdById: optionalQueryFilter(z.coerce.number().int().positive()),
  cutOrder: optionalQueryFilter(z.string().trim().max(255)),
  note: optionalQueryFilter(z.string().trim().max(255)),
  startDate: optionalQueryFilter(DateOnlySchema),
  endDate: optionalQueryFilter(DateOnlySchema),
  sla: optionalQueryFilter(z.enum(["late", "on_time"])),
  sort: optionalQueryFilter(z.enum(["newest", "oldest"])),
  cursor: optionalQueryFilter(z.string().max(200)),
  take: z.preprocess(
    emptyStringToUndefined,
    z.coerce.number().int().min(1).max(100).default(ORDER_LIST_PAGE_SIZE),
  ),
}).superRefine((value, context) => {
  if (value.startDate && value.endDate && value.startDate > value.endDate) {
    context.addIssue({ code: "custom", path: ["endDate"], message: "Ngày kết thúc phải từ ngày bắt đầu trở đi" });
  }
});

export type OrderListInput = z.input<typeof OrderListSchema>;

interface OrderCursor {
  createdAt: string;
  id: number;
}


export function encodeOrderCursor(order: { createdAt: Date; id: number }): string {
  return Buffer.from(JSON.stringify({
    createdAt: order.createdAt.toISOString(),
    id: order.id,
  } satisfies OrderCursor)).toString("base64url");
}

export function decodeOrderCursor(value?: string): OrderCursor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as OrderCursor;
    const date = new Date(parsed.createdAt);
    if (!Number.isInteger(parsed.id) || parsed.id <= 0 || Number.isNaN(date.getTime())) return null;
    return { createdAt: date.toISOString(), id: parsed.id };
  } catch {
    return null;
  }
}

// Lấy danh sách đơn hàng
export function buildOrderListWhere(
  actor: Actor,
  rawInput: unknown,
  now = new Date(),
){
  if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.LIST_VIEW, undefined).allowed) {
    return orderResult.failure(orderErrors.forbidden());
  }
  const parsed = OrderListSchema.safeParse(rawInput);
  if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
  const input = parsed.data;
  const filters: Prisma.OrderWhereInput[] = [
    buildOrderVisibilityWhere(actor, 'list') as Prisma.OrderWhereInput,
  ];

  if (input.search) {
    filters.push({
      OR: [
        { orderCode: { contains: input.search, mode: "insensitive" } },
        { customerName: { contains: input.search, mode: "insensitive" } },
      ],
    });
  }

  if (input.ownByMe === "own") {
    filters.push({ OR: [{ createdById: actor.id }, { deliveryPersonId: actor.id }] });
  } else if (input.ownByMe === "notassigned") {
    filters.push({ deliveryPersonId: null });
  }

  if (input.status) {
    filters.push({ orderStatus: input.status });
  } else if (input.taskStatus === "completed") {
    filters.push({ orderStatus: { in: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] } });
  } else if (input.taskStatus === "action_needed") {
    filters.push({ orderStatus: { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] } });
  }

  if (input.paymentStatus) {
    filters.push({ paymentStatus: input.paymentStatus, parentOrderId: null });
  } else if (input.taskStatus === "unpaid") {
    filters.push({
      parentOrderId: null,
      paymentStatus: {
        in: [
          PaymentStatus.NOT_CONFIRMED,
          PaymentStatus.PAY_LATER,
          PaymentStatus.DEBT,
          PaymentStatus.AWAIT_APPROVAL,
        ],
      },
    });
  } else if (input.taskStatus === "paid") {
    filters.push({
      parentOrderId: null,
      paymentStatus: { in: [PaymentStatus.PAID, PaymentStatus.CASH] },
    });
  }

  if (input.orderKind === "standard") {
    filters.push({ parentOrderId: null });
  } else if (input.orderKind === "complaint") {
    filters.push({ parentOrderId: { not: null } });
  }

  if (input.orderType) filters.push({ orderType: input.orderType });
  if (input.orderDelivery) filters.push({ orderDelivery: input.orderDelivery });

  const needsFieldPermission = Boolean(
    input.supplierId || input.deliveryPersonId || input.createdById || input.cutOrder,
  );
  if (needsFieldPermission) {
    const allowedSet = new Set<OrderColumnKey>(resolveOrderListColumns(actor).allowedColumns);

    if (input.supplierId && allowedSet.has("supplier")) {
      if (input.supplierId === "none") {
        filters.push({
          productionCases: {
            some: {},
            every: { supplierId: null },
          },
        });
      } else {
        filters.push({
          productionCases: {
            some: { supplierId: input.supplierId },
          },
        });
      }
    }

    if (input.deliveryPersonId && allowedSet.has("deliveryPerson")) {
      filters.push({
        deliveryPersonId: input.deliveryPersonId === "unassigned" ? null : input.deliveryPersonId,
      });
    }

    if (input.createdById && allowedSet.has("createdBy")) {
      filters.push({ createdById: input.createdById });
    }

    if (
      input.cutOrder &&
      (allowedSet.has("cutOrderText") || allowedSet.has("requestedSlaText"))
    ) {
      const cutOrderConditions: Prisma.OrderProductionCaseWhereInput[] = [];
      if (allowedSet.has("cutOrderText")) {
        cutOrderConditions.push({ cutOrderText: { contains: input.cutOrder, mode: "insensitive" } });
      }
      if (allowedSet.has("requestedSlaText")) {
        cutOrderConditions.push({ requestedSlaText: { contains: input.cutOrder, mode: "insensitive" } });
      }
      filters.push({
        productionCases: {
          some:
            cutOrderConditions.length === 1
              ? cutOrderConditions[0]!
              : { OR: cutOrderConditions },
        },
      });
    }
  }

  if (input.note) {
    filters.push({
      OR: [
        { salesNote: { contains: input.note, mode: "insensitive" } },
        { dispatchNote: { contains: input.note, mode: "insensitive" } },
        { procurementNote: { contains: input.note, mode: "insensitive" } },
      ],
    });
  }

  if (input.startDate || input.endDate) {
    const createdAt: Prisma.DateTimeFilter = {};
    if (input.startDate) createdAt.gte = startOfVietnamDate(input.startDate);
    if (input.endDate) {
      createdAt.lt = new Date(startOfVietnamDate(input.endDate).getTime() + 24 * 60 * 60 * 1000);
    }
    filters.push({ createdAt });
  }

  if (input.sla === "late") {
    filters.push({
      slaDeadline: { lt: now },
      orderStatus: { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] },
    });
  } else if (input.sla === "on_time") {
    filters.push({
      slaDeadline: { gte: now },
      orderStatus: { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] },
    });
  }

  const cursor = decodeOrderCursor(input.cursor);
  if (input.cursor && !cursor) return orderResult.failure(orderErrors.invalidCursor());
  if (cursor) {
    const comparison = input.sort === "oldest" ? "gt" : "lt";
    const cursorDate = new Date(cursor.createdAt);
    filters.push({
      OR: [
        { createdAt: { [comparison]: cursorDate } },
        { createdAt: cursorDate, id: { [comparison]: cursor.id } },
      ],
    });
  }

  return orderResult.success(
    { where: { AND: filters }, input },
    "Bộ lọc danh sách đơn hàng hợp lệ.",
  );
}

export interface OrderListProductionSummary {
  cycle: number;
  closedAt: Date | null;
  cutOrderText: string | null;
  requestedSlaText: string | null;
  supplierName: string | null;
}

export interface OrderListItem {
  id: number;
  version: number;
  orderCode: string;
  customerName: string;
  deliveryAddress: string | null;
  orderType: OrderType;
  orderDelivery: OrderDelivery | null;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus | null;
  slaDeadline: Date;
  createdAt: Date;
  dispatchNote: string | null;
  salesNote: string | null;
  procurementNote: string | null;
  createdBy: { name: string } | null;
  deliveryPerson: { id: number; name: string } | null;
  latestProductionCase: OrderListProductionSummary | null;
  parentOrderId: number | null;
  parentOrderCode: string | null;
  sourceComplaint: {
    id: number;
    code: string;
    resolution: OrderComplaintResolution | null;
    status: OrderComplaintStatus;
  } | null;
}

interface RawOrderListRow {
  id: number;
  version: number;
  orderCode: string;
  customerName: string;
  deliveryAddress?: string | null;
  orderType: OrderType;
  orderDelivery?: OrderDelivery | null;
  orderStatus: OrderStatus;
  paymentStatus?: PaymentStatus | null;
  slaDeadline: Date;
  createdAt: Date;
  dispatchNote?: string | null;
  salesNote?: string | null;
  procurementNote?: string | null;
  createdBy?: { name: string } | null;
  deliveryPerson?: { id: number; name: string } | null;
  parentOrderId?: number | null;
  parentOrder?: { orderCode: string } | null;
  sourceComplaint?: {
    id: number;
    code: string;
    resolution: OrderComplaintResolution | null;
    status: OrderComplaintStatus;
  } | null;
  productionCases?: Array<{
    cycle: number;
    closedAt: Date | null;
    cutOrderText?: string | null;
    requestedSlaText?: string | null;
    supplier?: { name: string } | null;
  }>;
}

function buildOrderListQueryConfig(actor: Actor) {
  const { allowedColumns, canViewDeliveryAddress } = resolveOrderListColumns(actor);
  const allowedSet = new Set<OrderColumnKey>(allowedColumns);
  const canViewSupplier = allowedSet.has("supplier");
  const canViewCutOrderText = allowedSet.has("cutOrderText");
  const canViewRequestedSlaText = allowedSet.has("requestedSlaText");
  const needsProductionCases = canViewSupplier || canViewCutOrderText || canViewRequestedSlaText;

  // Always select `createdAt` internally because composite cursor pagination and
  // realtime ordering rely on `(createdAt, id)`. The column itself stays gated by UI/projection.
  const select: Prisma.OrderSelect = {
    id: true,
    version: true,
    orderCode: true,
    customerName: true,
    orderType: true,
    orderStatus: true,
    slaDeadline: true,
    createdAt: true,
    parentOrderId: true,
    parentOrder: { select: { orderCode: true } },
    sourceComplaint: { select: { id: true, code: true, resolution: true, status: true } },
    ...(canViewDeliveryAddress ? { deliveryAddress: true } : {}),
    ...(allowedSet.has("orderDelivery") ? { orderDelivery: true } : {}),
    ...(allowedSet.has("paymentStatus") ? { paymentStatus: true } : {}),
    ...(allowedSet.has("dispatchNote") ? { dispatchNote: true } : {}),
    ...(allowedSet.has("salesNote") ? { salesNote: true } : {}),
    ...(allowedSet.has("procurementNote") ? { procurementNote: true } : {}),
    ...(allowedSet.has("createdBy") ? { createdBy: { select: { name: true } } } : {}),
    ...(allowedSet.has("deliveryPerson") ? { deliveryPerson: { select: { id: true, name: true } } } : {}),
    ...(needsProductionCases
      ? {
          productionCases: {
            orderBy: { cycle: "desc" as const },
            take: 1,
            select: {
              cycle: true,
              closedAt: true,
              ...(canViewCutOrderText ? { cutOrderText: true } : {}),
              ...(canViewRequestedSlaText ? { requestedSlaText: true } : {}),
              ...(canViewSupplier ? { supplier: { select: { name: true } } } : {}),
            },
          },
        }
      : {}),
  };

  return {
    select,
    allowedSet,
    canViewDeliveryAddress,
    canViewSupplier,
    canViewCutOrderText,
    canViewRequestedSlaText,
    needsProductionCases,
  };
}

function projectOrderListRow(
  row: RawOrderListRow,
  config: ReturnType<typeof buildOrderListQueryConfig>,
): OrderListItem {
  const latestCase = config.needsProductionCases ? (row.productionCases?.[0] ?? null) : null;
  return {
    id: row.id,
    version: row.version,
    orderCode: row.orderCode,
    customerName: row.customerName,
    deliveryAddress: config.canViewDeliveryAddress ? (row.deliveryAddress ?? null) : null,
    orderType: row.orderType,
    orderDelivery: config.allowedSet.has("orderDelivery") ? (row.orderDelivery ?? null) : null,
    orderStatus: row.orderStatus,
    paymentStatus: config.allowedSet.has("paymentStatus") ? (row.paymentStatus ?? null) : null,
    slaDeadline: row.slaDeadline,
    createdAt: row.createdAt,
    dispatchNote: config.allowedSet.has("dispatchNote") ? (row.dispatchNote ?? null) : null,
    salesNote: config.allowedSet.has("salesNote") ? (row.salesNote ?? null) : null,
    procurementNote: config.allowedSet.has("procurementNote") ? (row.procurementNote ?? null) : null,
    createdBy: config.allowedSet.has("createdBy") ? (row.createdBy ?? null) : null,
    deliveryPerson: config.allowedSet.has("deliveryPerson") ? (row.deliveryPerson ?? null) : null,
    parentOrderId: row.parentOrderId ?? null,
    parentOrderCode: row.parentOrder?.orderCode ?? null,
    sourceComplaint: row.sourceComplaint ?? null,
    latestProductionCase: latestCase
      ? {
          cycle: latestCase.cycle,
          closedAt: latestCase.closedAt ?? null,
          cutOrderText: config.canViewCutOrderText ? (latestCase.cutOrderText ?? null) : null,
          requestedSlaText: config.canViewRequestedSlaText ? (latestCase.requestedSlaText ?? null) : null,
          supplierName: config.canViewSupplier ? (latestCase.supplier?.name ?? null) : null,
        }
      : null,
  };
}

export async function getOrderList(actor: Actor, rawInput: unknown) {
  return runOrderOperation("order.list", async () => {
    const plan = buildOrderListWhere(actor, rawInput);
    if (!plan.success) return plan;
    const { where, input } = plan.data;
    const direction = input.sort === "oldest" ? "asc" : "desc";
    const queryConfig = buildOrderListQueryConfig(actor);
    const rows = await prisma.order.findMany({
      where,
      take: input.take + 1,
      orderBy: [{ createdAt: direction }, { id: direction }],
      select: queryConfig.select,
    }) as unknown as RawOrderListRow[];

    const hasMore = rows.length > input.take;
    const orders = (hasMore ? rows.slice(0, input.take) : rows).map((row) =>
      projectOrderListRow(row, queryConfig),
    );
    const last = orders.at(-1);

    return orderResult.success({
      orders,
      hasMore,
      nextCursor: hasMore && last ? encodeOrderCursor(last) : null,
    }, "Tải danh sách đơn hàng thành công.");
  }, { inputType: typeof rawInput });
}

/** Recheck visibility AND current filters; missing IDs tell the client to remove rows. */
export async function getOrderListUpdates(actor: Actor, rawInput: unknown, rawIds: unknown) {
  return runOrderOperation("order.listUpdates", async () => {
    const ids = z.array(z.coerce.number().int().positive()).min(1).max(100).safeParse(rawIds);
    const filters = OrderListSchema.safeParse(rawInput);
    if (!ids.success || !filters.success) return orderResult.failure(orderErrors.invalidInput());
    const plan = buildOrderListWhere(actor, { ...filters.data, cursor: undefined });
    if (!plan.success) return plan;
    const direction = plan.data.input.sort === "oldest" ? "asc" : "desc";
    const changedIds = [...new Set(ids.data)];
    const queryConfig = buildOrderListQueryConfig(actor);
    const rows = await prisma.order.findMany({
      where: { AND: [plan.data.where, { id: { in: changedIds } }] },
      select: queryConfig.select,
      orderBy: [{ createdAt: direction }, { id: direction }],
    }) as unknown as RawOrderListRow[];
    const orders = rows.map((row) => projectOrderListRow(row, queryConfig));
    return orderResult.success({ orders, changedIds });
  });
}
