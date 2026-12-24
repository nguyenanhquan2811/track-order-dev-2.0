import "server-only";

import type { Actor } from "@/modules/authz";
import { buildOrderVisibilityWhere } from "@/modules/authz";
import { prisma } from "@/infrastructure/db";
import { signPhotoPaths } from "../../server/photoUrls";
import { orderErrors, orderResult } from "../../domain/types";
import type { ProductionStage, ProductionTrack } from "../../domain/productionStateMachine";
import { runOrderOperation } from "../runOrderOperation";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { PERMISSIONS } from "@/permissions/registry";

export async function getOrderByIdScoped(actor: Actor, orderId: number) {
  return runOrderOperation("order.getById", async () => {
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return orderResult.failure(orderErrors.invalidInput());
    }
    const detailScope = buildOrderVisibilityWhere(actor, "detail");
    const canReadAnyDetail = actor.id !== 0 && actor.isActive && actor.permissions.includes(PERMISSIONS.ORDER.VIEW_DETAIL);
    const canUseDeliveryDetail = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_DETAIL_VIEW, {
      createdById: actor.id,
      deliveryPersonId: actor.id,
    }).allowed;
    // Full detail scope compiles to {}. Prisma drops {} inside OR instead of
    // treating it as a match-all branch, which would narrow managers to the delivery queue.
    const visibleOrders = canReadAnyDetail
      ? {}
      : canUseDeliveryDetail && Object.keys(detailScope).length > 0 ? {
          OR: [
            detailScope,
            { deliveryPersonId: actor.id },
            { deliveryPersonId: null, orderStatus: { notIn: ["DELIVERED", "CANCELLED", "DELIVERING"] } },
          ],
        } : detailScope;
    const order = await prisma.order.findFirst({
    where: {
      AND: [{ id: orderId }, visibleOrders],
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
        orderBy: { cycle: "desc" },
        take: 1,
        select: {
          cycle: true,
          stage: true,
          nextTrack: true,
          cutOrderText: true,
          requestedSlaText: true,
          supplier: { select: { id: true, name: true } },
          createdAt: true,
          updatedAt: true,
          closedAt: true,
        },
      },
    },
  });
    if (!order) return orderResult.failure(orderErrors.notFound());
    const detailAccess = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DETAIL_VIEW, order).allowed;
    const deliveryReadAccess = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_DETAIL_VIEW, order).allowed &&
      (order.deliveryPersonId !== null || !["DELIVERED", "CANCELLED", "DELIVERING"].includes(order.orderStatus));
    if (!detailAccess && !deliveryReadAccess && !canReadAnyDetail) {
      return orderResult.failure(orderErrors.notFound());
    }
    const photos = await signPhotoPaths(order.photos);
    if (!photos.success) return photos;
    const { productionCases, ...orderWithoutCases } = order;
    const latestCase = productionCases[0] ?? null;
    const activeCase = latestCase && (latestCase.closedAt ?? null) === null ? latestCase : null;
    const canViewOrder = authorizeBusinessAction(actor, BUSINESS_ACTIONS.DASHBOARD.PAGE_VIEW, undefined).allowed;
    return orderResult.success(
      {
        ...orderWithoutCases,
        photos: photos.data,
        activeProductionStage: activeCase?.stage ?? null,
        activeProductionNextTrack: (activeCase?.nextTrack as ProductionTrack | null) ?? null,
        latestProductionCase: (detailAccess || canReadAnyDetail) && latestCase
          ? {
              cycle: latestCase.cycle,
              stage: latestCase.stage as ProductionStage,
              nextTrack: (latestCase.nextTrack as ProductionTrack | null) ?? null,
              cutOrderText: latestCase.cutOrderText ?? null,
              requestedSlaText: latestCase.requestedSlaText ?? null,
              supplier: canViewOrder && latestCase.supplier
                ? { id: latestCase.supplier.id, name: latestCase.supplier.name }
                : null,
              createdAt: latestCase.createdAt,
              updatedAt: latestCase.updatedAt,
              closedAt: latestCase.closedAt ?? null,
            }
          : null,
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
