import "server-only";

import {
  OrderDelivery,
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
import { ORDER_LIST_PAGE_SIZE } from "../../constants";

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
    filters.push({ paymentStatus: input.paymentStatus });
  } else if (input.taskStatus === "unpaid") {
    filters.push({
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
    filters.push({ paymentStatus: { in: [PaymentStatus.PAID, PaymentStatus.CASH] } });
  }

  if (input.orderType) filters.push({ orderType: input.orderType });
  if (input.orderDelivery) filters.push({ orderDelivery: input.orderDelivery });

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

const ORDER_LIST_SELECT = {
  id: true,
  version: true,
  orderCode: true,
  customerName: true,
  deliveryAddress: true,
  orderType: true,
  orderDelivery: true,
  orderStatus: true,
  paymentStatus: true,
  slaDeadline: true,
  createdAt: true,
  dispatchNote: true,
  salesNote: true,
  createdBy: { select: { name: true } },
  deliveryPerson: { select: { id: true, name: true } },
} satisfies Prisma.OrderSelect;

export async function getOrderList(actor: Actor, rawInput: unknown) {
  return runOrderOperation("order.list", async () => {
    const plan = buildOrderListWhere(actor, rawInput);
    if (!plan.success) return plan;
    const { where, input } = plan.data;
    const direction = input.sort === "oldest" ? "asc" : "desc";
    const rows = await prisma.order.findMany({
      where,
      take: input.take + 1,
      orderBy: [{ createdAt: direction }, { id: direction }],
      select: ORDER_LIST_SELECT,
    });

    const hasMore = rows.length > input.take;
    const orders = hasMore ? rows.slice(0, input.take) : rows;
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
    const orders = await prisma.order.findMany({
      where: { AND: [plan.data.where, { id: { in: changedIds } }] },
      select: ORDER_LIST_SELECT,
      orderBy: [{ createdAt: direction }, { id: direction }],
    });
    return orderResult.success({ orders, changedIds });
  });
}
