import "server-only";

import type { Actor } from "@/modules/authz";
import { buildOrderVisibilityWhere } from "@/modules/authz";
import { prisma } from "@/infrastructure/db";
import { signPhotoPaths } from "../../server/photoUrls";

export async function getOrderByIdScoped(actor: Actor, orderId: number) {
  const order = await prisma.order.findFirst({
    where: {
      AND: [
        { id: orderId },
        buildOrderVisibilityWhere(actor),
      ],
    },

    include: {
      createdBy: { select: { id: true, name: true, phone_number: true } },
      deliveryPerson: { select: { id: true, name: true, phone_number: true } },
      statusLogs: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: {
          changedBy: {
            select: {
              id: true,
              name: true,
              phone_number: true,
              role: { select: { name: true } },
            },
          },
          oldDeliveryPerson: { select: { id: true, name: true } },
          newDeliveryPerson: { select: { id: true, name: true } },
        },
      },
      photos: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!order) return null;
  return { ...order, photos: await signPhotoPaths(order.photos) };
}

export async function getAssignableDrivers() {
  return prisma.user.findMany({
    where: {
      isActive: true,
      role: {
        rolePermissions: {
          some: { permission: { code: "order:update:delivery" } },
        },
      },
    },
    select: { id: true, name: true, phone_number: true },
    orderBy: { name: "asc" },
  });
}
