import "server-only";

import type { Actor } from "@/modules/authz";
import { buildOrderVisibilityWhere } from "@/modules/authz";
import { prisma } from "@/infrastructure/db";
import { signPhotoPaths } from "../../server/photoUrls";
import { orderErrors, orderResult } from "../../domain/types";
import { runOrderOperation } from "../runOrderOperation";
import { getOrderDeliveryCapabilities } from "@/permissions/orderDeliveryCapabilities";

export async function getOrderByIdScoped(actor: Actor, orderId: number) {
  return runOrderOperation("order.getById", async () => {
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return orderResult.failure(orderErrors.invalidInput());
    }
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
    if (!order) return orderResult.failure(orderErrors.notFound());
    const photos = await signPhotoPaths(order.photos);
    if (!photos.success) return photos;
    return orderResult.success(
      { ...order, photos: photos.data },
      "Tải chi tiết đơn hàng thành công.",
    );
  }, { orderId });
}

export async function getAssignableDrivers(actor: Actor) {
  return runOrderOperation("order.getAssignableDrivers", async () => {
    const capabilities = getOrderDeliveryCapabilities(actor.permissions);
    if (!capabilities.canAssignAnyDriver) {
      return orderResult.failure(orderErrors.forbidden());
    }
    const drivers = await prisma.user.findMany({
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
    return orderResult.success(drivers, "Tải danh sách người giao hàng thành công.");
  });
}
