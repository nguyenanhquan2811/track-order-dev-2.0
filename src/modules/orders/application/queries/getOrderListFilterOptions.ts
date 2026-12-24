import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import type { Actor } from "@/modules/authz/domain/actor";
import { buildOrderVisibilityWhere } from "@/modules/authz/policies/orderVisibility";
import { resolveOrderListColumns } from "@/lib/authorization/resolve-order-list-columns.server";
import type { OrderColumnKey } from "../../tableColumns";

export interface OrderListFilterOptions {
  suppliers: { id: string; name: string }[];
  deliveryPersons: { id: number; name: string }[];
  creators: { id: number; name: string }[];
}

/**
 * Tải tùy chọn cho bộ lọc nâng cao trên `/orders` theo đúng quyền cột và phạm vi đơn của actor.
 * Chỉ chạy query cho nhóm trường user được phép xem; trả về chỉ `{ id, name }`.
 */
export async function getOrderListFilterOptions(actor: Actor): Promise<OrderListFilterOptions> {
  const allowedSet = new Set<OrderColumnKey>(resolveOrderListColumns(actor).allowedColumns);
  const canFilterSupplier = allowedSet.has("supplier");
  const canFilterDeliveryPerson = allowedSet.has("deliveryPerson");
  const canFilterCreator = allowedSet.has("createdBy");

  if (!canFilterSupplier && !canFilterDeliveryPerson && !canFilterCreator) {
    return { suppliers: [], deliveryPersons: [], creators: [] };
  }

  const visibleOrderWhere = buildOrderVisibilityWhere(actor, "list") as Prisma.OrderWhereInput;

  const [suppliers, deliveryPersons, creators] = await Promise.all([
    canFilterSupplier
      ? prisma.productionSupplier.findMany({
          select: { id: true, name: true },
          orderBy: { name: "asc" },
          take: 300,
        })
      : Promise.resolve([]),
    canFilterDeliveryPerson
      ? prisma.user.findMany({
          where: { deliveryOrders: { some: visibleOrderWhere } },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
          take: 200,
        })
      : Promise.resolve([]),
    canFilterCreator
      ? prisma.user.findMany({
          where: { createdOrders: { some: visibleOrderWhere } },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
          take: 200,
        })
      : Promise.resolve([]),
  ]);

  return { suppliers, deliveryPersons, creators };
}
