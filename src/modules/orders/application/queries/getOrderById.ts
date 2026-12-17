import "server-only";

import type { Actor } from "@/modules/authz";
import { buildOrderVisibilityWhere } from "@/modules/authz";
import { prisma } from "@/infrastructure/db";
import { signPhotoPaths } from "../../server/photoUrls";
import { orderErrors, orderResult } from "../../domain/types";
import { runOrderOperation } from "../runOrderOperation";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { PERMISSIONS } from "@/permissions/registry";

export async function getOrderByIdScoped(actor: Actor, orderId: number) {
  return runOrderOperation("order.getById", async () => {
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return orderResult.failure(orderErrors.invalidInput());
    }
    const order = await prisma.order.findFirst({
    where: {
      AND: [
        { id: orderId },
        buildOrderVisibilityWhere(actor, "detail"),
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
      productionCases: {
        where: { closedAt: null },
        take: 1,
        select: { stage: true },
      },
    },
  });
    if (!order) return orderResult.failure(orderErrors.notFound());
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DETAIL_VIEW, order).allowed) {
      return orderResult.failure(orderErrors.notFound());
    }
    const photos = await signPhotoPaths(order.photos);
    if (!photos.success) return photos;
    const { productionCases, ...orderWithoutCases } = order;
    return orderResult.success(
      {
        ...orderWithoutCases,
        photos: photos.data,
        activeProductionStage: productionCases[0]?.stage ?? null,
      },
      "Tải chi tiết đơn hàng thành công.",
    );
  }, { orderId });
}

export async function getAssignableDrivers(actor: Actor) {
  return runOrderOperation("order.getAssignableDrivers", async () => {
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_ASSIGNEE_OPTIONS_VIEW, undefined).allowed) {
      return orderResult.failure(orderErrors.forbidden());
    }
    const drivers = await prisma.user.findMany({
      where: {
        isActive: true,
        role: {
          rolePermissions: {
            some: { permission: { code: PERMISSIONS.ORDER.UPDATE_DELIVERY } },
          },
        },
      },
      select: { id: true, name: true, phone_number: true },
      orderBy: { name: "asc" },
    });
    return orderResult.success(drivers, "Tải danh sách người giao hàng thành công.");
  });
}
