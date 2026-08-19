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
import { orderErrors } from "../../domain/types";
import { prisma } from "@/infrastructure/db";
import { isValidVietnamDate, startOfVietnamDate } from "@/shared/utils/timezone";

const DateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isValidVietnamDate, "Ngày không hợp lệ");

const OrderListSchema = z.object({
  search: z.string().trim().max(255).optional(),
  ownByMe: z.enum(["own", "notassigned"]).optional(),
  taskStatus: z.enum(["action_needed", "completed", "unpaid", "paid"]).optional(),
  status: z.nativeEnum(OrderStatus).optional(),
  paymentStatus: z.nativeEnum(PaymentStatus).optional(),
  orderType: z.nativeEnum(OrderType).optional(),
  orderDelivery: z.nativeEnum(OrderDelivery).optional(),
  startDate: DateOnlySchema.optional(),
  endDate: DateOnlySchema.optional(),
  sla: z.enum(["late", "on_time"]).optional(),
  cursor: z.string().max(200).optional(),
  take: z.coerce.number().int().min(1).max(100).default(50),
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
): { where: Prisma.OrderWhereInput; input: z.output<typeof OrderListSchema> } {
  const input = OrderListSchema.parse(rawInput);
  const filters: Prisma.OrderWhereInput[] = [
    {
      OR: [
        buildOrderVisibilityWhere(actor, 'list') as Prisma.OrderWhereInput,
      ]
    },
    { deletedAt: null },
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
  if (input.cursor && !cursor) throw orderErrors.invalidCursor();
  if (cursor) {
    const cursorDate = new Date(cursor.createdAt);
    filters.push({
      OR: [
        { createdAt: { lt: cursorDate } },
        { createdAt: cursorDate, id: { lt: cursor.id } },
      ],
    });
  }

  return { where: { AND: filters }, input };
}

export async function getOrderList(actor: Actor, rawInput: unknown) {
  const { where, input } = buildOrderListWhere(actor, rawInput);
  const rows = await prisma.order.findMany({
    where,
    take: input.take + 1,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: {
      createdBy: { select: { id: true, name: true, phone_number: true } },
      deliveryPerson: { select: { id: true, name: true, phone_number: true } },
    },
  });

  const hasMore = rows.length > input.take;
  const orders = hasMore ? rows.slice(0, input.take) : rows;
  const last = orders.at(-1);

  return {
    orders,
    hasMore,
    nextCursor: hasMore && last ? encodeOrderCursor(last) : null,
  };
}
