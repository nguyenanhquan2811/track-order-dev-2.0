import "server-only";

import { OrderComplaintStatus, PhotoType, Prisma } from "@prisma/client";
import type { Actor } from "@/modules/authz";
import { prisma } from "@/infrastructure/db";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { PERMISSIONS } from "@/permissions/registry";
import { signPhotoPaths } from "@/modules/orders/server/photoUrls";
import { canCancelComplaint, canUpdateComplaintContent } from "../../domain/complaintStateMachine";
import { complaintErrors, complaintListFilterSchema, type ComplaintOperationResult } from "../../schema";

function resolveComplaintActorVisibility(actor: Actor) {
  const hasListPermission = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.LIST_VIEW, undefined).allowed;
  const canViewAll =
    authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.REVIEW, undefined).allowed ||
    actor.permissions.includes(PERMISSIONS.ORDER.VIEW_ENTIRE) ||
    actor.permissions.includes(PERMISSIONS.ORDER.UPDATE_INFOR);
  const canViewOwnCreatedOrders =
    actor.permissions.includes(PERMISSIONS.ORDER.CREATE) ||
    actor.permissions.includes(PERMISSIONS.COMPLAINT.CREATE) ||
    actor.permissions.includes(PERMISSIONS.COMPLAINT.CLOSE);
  const canViewDriverOrders = actor.permissions.includes(PERMISSIONS.ORDER.UPDATE_DELIVERY);
  return { hasListPermission, canViewAll, canViewOwnCreatedOrders, canViewDriverOrders };
}

function buildComplaintListWhere(actor: Actor, filters: ReturnType<typeof complaintListFilterSchema.parse>): Prisma.OrderComplaintWhereInput | null {
  const visibility = resolveComplaintActorVisibility(actor);
  if (!visibility.hasListPermission) return null;

  const clauses: Prisma.OrderComplaintWhereInput[] = [];
  if (!visibility.canViewAll) {
    const scopeOr: Prisma.OrderComplaintWhereInput[] = [];
    if (visibility.canViewOwnCreatedOrders) {
      scopeOr.push({ order: { createdById: actor.id } });
    }
    if (visibility.canViewDriverOrders) {
      scopeOr.push({ replacementOrder: { deliveryPersonId: actor.id } });
      scopeOr.push({
        replacementOrder: {
          deliveryPersonId: null,
          orderStatus: { notIn: ["DELIVERED", "CANCELLED", "DELIVERING"] },
        },
      });
    }
    if (scopeOr.length === 0) return null;
    clauses.push({ OR: scopeOr });
  }

  if (filters.status) clauses.push({ status: filters.status });
  if (filters.verdict) clauses.push({ verdict: filters.verdict });
  if (filters.resolution) clauses.push({ resolution: filters.resolution });

  if (filters.mine) {
    const canReview = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.REVIEW, undefined).allowed;
    const canClose = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.CLOSE, {
      createdById: actor.id,
      deliveryPersonId: null,
    }).allowed;
    const mineOr: Prisma.OrderComplaintWhereInput[] = [];
    if (canReview) {
      mineOr.push({ status: { in: [OrderComplaintStatus.CREATED, OrderComplaintStatus.INVESTIGATING] } });
    }
    if (canClose) {
      mineOr.push({ status: OrderComplaintStatus.INFORMED, order: { createdById: actor.id } });
    }
    if (mineOr.length === 0) {
      mineOr.push({ status: { in: [OrderComplaintStatus.CREATED, OrderComplaintStatus.INVESTIGATING, OrderComplaintStatus.INFORMED, OrderComplaintStatus.PROCESSING] } });
    }
    clauses.push({ OR: mineOr });
  }

  if (filters.search) {
    const q = filters.search;
    clauses.push({
      OR: [
        { code: { contains: q, mode: "insensitive" } },
        { note: { contains: q, mode: "insensitive" } },
        { order: { orderCode: { contains: q, mode: "insensitive" } } },
        { order: { customerName: { contains: q, mode: "insensitive" } } },
        { replacementOrder: { orderCode: { contains: q, mode: "insensitive" } } },
      ],
    });
  }

  return clauses.length > 0 ? { AND: clauses } : {};
}

export async function getComplaintList(actor: Actor, rawFilters: unknown) {
  const parsed = complaintListFilterSchema.safeParse(rawFilters);
  if (!parsed.success) return complaintErrors.invalidInput();
  const filters = parsed.data;
  const where = buildComplaintListWhere(actor, filters);
  if (where === null) return complaintErrors.forbidden();

  const rows = await prisma.orderComplaint.findMany({
    where,
    take: filters.take + 1,
    ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      code: true,
      sequence: true,
      status: true,
      verdict: true,
      issueType: true,
      resolution: true,
      note: true,
      cancellationReason: true,
      createdAt: true,
      updatedAt: true,
      order: {
        select: { id: true, orderCode: true, customerName: true, createdBy: { select: { name: true } } },
      },
      replacementOrder: {
        select: { id: true, orderCode: true, orderStatus: true },
      },
      _count: { select: { photos: true, logs: true } },
    },
  });

  const hasMore = rows.length > filters.take;
  const items = hasMore ? rows.slice(0, filters.take) : rows;
  return {
    success: true as const,
    data: {
      items,
      hasMore,
      nextCursor: hasMore ? items.at(-1)?.id ?? null : null,
    },
  };
}

export async function getComplaintsForOrder(actor: Actor, orderId: number) {
  if (!Number.isInteger(orderId) || orderId <= 0) return complaintErrors.invalidInput();
  if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.LIST_VIEW, undefined).allowed) {
    return complaintErrors.forbidden();
  }
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, parentOrderId: true, createdById: true, deliveryPersonId: true, orderStatus: true },
  });
  if (!order) return complaintErrors.notFound("Không tìm thấy đơn hàng.");
  const rootOrderId = order.parentOrderId ?? order.id;
  const rootOrder = rootOrderId === order.id
    ? order
    : await prisma.order.findUnique({
        where: { id: rootOrderId },
        select: { id: true, createdById: true, deliveryPersonId: true, orderStatus: true },
      });
  if (!rootOrder) return complaintErrors.notFound("Không tìm thấy đơn hàng gốc.");

  const accessDecision = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.VIEW_DETAIL, {
    createdById: rootOrder.createdById,
    deliveryPersonId: order.deliveryPersonId,
  });
  if (!accessDecision.allowed) return complaintErrors.forbidden();

  const restrictedToDriver =
    accessDecision.scope.kind === "order" && rootOrder.createdById !== actor.id;

  const items = await prisma.orderComplaint.findMany({
    where: {
      orderId: rootOrderId,
      ...(restrictedToDriver
        ? {
            replacementOrder: {
              OR: [
                { deliveryPersonId: actor.id },
                { deliveryPersonId: null, orderStatus: { notIn: ["DELIVERED", "CANCELLED", "DELIVERING"] } },
              ],
            },
          }
        : {}),
    },
    orderBy: [{ sequence: "desc" }],
    select: {
      id: true,
      orderId: true,
      sequence: true,
      code: true,
      status: true,
      verdict: true,
      issueType: true,
      resolution: true,
      note: true,
      resolutionNote: true,
      cancellationReason: true,
      createdAt: true,
      updatedAt: true,
      replacementOrder: {
        select: { id: true, orderCode: true, orderStatus: true, deliveryPersonId: true },
      },
      _count: { select: { photos: true } },
    },
  });

  return { success: true as const, data: items };
}

export async function getComplaintDetail(actor: Actor, complaintId: number): Promise<ComplaintOperationResult<{
  complaint: {
    id: number;
    orderId: number;
    sequence: number;
    code: string;
    status: OrderComplaintStatus;
    verdict: NonNullable<Awaited<ReturnType<typeof prisma.orderComplaint.findUnique>>>["verdict"];
    issueType: NonNullable<Awaited<ReturnType<typeof prisma.orderComplaint.findUnique>>>["issueType"];
    resolution: NonNullable<Awaited<ReturnType<typeof prisma.orderComplaint.findUnique>>>["resolution"];
    note: string;
    resolutionNote: string | null;
    cancellationReason: string | null;
    cancelledAt: Date | null;
    resolvedAt: Date | null;
    closedAt: Date | null;
    version: number;
    createdAt: Date;
    updatedAt: Date;
    createdBy: { id: number; name: string };
    cancelledBy: { id: number; name: string } | null;
    rootOrder: {
      id: number;
      orderCode: string;
      customerName: string;
      orderType: NonNullable<Awaited<ReturnType<typeof prisma.order.findUnique>>>["orderType"];
      orderDelivery: NonNullable<Awaited<ReturnType<typeof prisma.order.findUnique>>>["orderDelivery"];
      orderStatus: NonNullable<Awaited<ReturnType<typeof prisma.order.findUnique>>>["orderStatus"];
      deliveryAddress: string | null;
      deliveredAt: Date | null;
      createdById: number;
      createdByName: string;
      deliveryPersonName: string | null;
      epod: { recipientName: string; recipientType: string; capturedAt: Date } | null;
    };
    replacementOrder: {
      id: number;
      orderCode: string;
      orderStatus: NonNullable<Awaited<ReturnType<typeof prisma.order.findUnique>>>["orderStatus"];
      deliveryPersonName: string | null;
      slaDeadline: Date;
    } | null;
    photos: Array<{ id: number; filePath: string; thumbnailPath: string | null; createdAt: Date; uploadedByName: string | null }>;
    rootDeliveryPhotos: Array<{ id: number; photoType: PhotoType; filePath: string; thumbnailPath: string | null }>;
    logs: Array<{
      id: number;
      action: NonNullable<Awaited<ReturnType<typeof prisma.orderComplaintLog.findFirst>>>["action"];
      fromStatus: OrderComplaintStatus | null;
      toStatus: OrderComplaintStatus | null;
      fromResolution: NonNullable<Awaited<ReturnType<typeof prisma.orderComplaint.findUnique>>>["resolution"];
      toResolution: NonNullable<Awaited<ReturnType<typeof prisma.orderComplaint.findUnique>>>["resolution"];
      note: string | null;
      createdAt: Date;
      actorName: string;
      actorRoleName: string | null;
    }>;
  };
  capabilities: {
    canUpdateContent: boolean;
    canReview: boolean;
    canClose: boolean;
    canCancel: boolean;
    cancelBlockedReason: string | null;
  };
}>> {
  if (!Number.isInteger(complaintId) || complaintId <= 0) return complaintErrors.invalidInput();

  const row = await prisma.orderComplaint.findUnique({
    where: { id: complaintId },
    include: {
      createdBy: { select: { id: true, name: true } },
      cancelledBy: { select: { id: true, name: true } },
      order: {
        select: {
          id: true,
          orderCode: true,
          customerName: true,
          orderType: true,
          orderDelivery: true,
          orderStatus: true,
          deliveryAddress: true,
          deliveredAt: true,
          createdById: true,
          createdBy: { select: { name: true } },
          deliveryPerson: { select: { name: true } },
          epodSnapshot: { select: { recipientName: true, recipientType: true, capturedAt: true } },
          photos: {
            where: { photoType: { in: [PhotoType.BEFORE_DELIVERY, PhotoType.AFTER_DELIVERY, PhotoType.RECEIPT] } },
            orderBy: { createdAt: "asc" },
            select: { id: true, photoType: true, filePath: true, thumbnailPath: true, fileSize: true, thumbnailSize: true, mimeType: true, latitude: true, longitude: true, locationNote: true, uploadedById: true, orderId: true, createdAt: true },
          },
        },
      },
      replacementOrder: {
        select: {
          id: true,
          orderCode: true,
          orderStatus: true,
          deliveryPersonId: true,
          deliveryPerson: { select: { name: true } },
          slaDeadline: true,
        },
      },
      photos: {
        orderBy: { createdAt: "asc" },
        include: { uploadedBy: { select: { name: true } } },
      },
      logs: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: {
          actor: {
            select: {
              name: true,
              role: { select: { name: true } },
            },
          },
        },
      },
    },
  });

  if (!row) return complaintErrors.notFound();

  const visibility = resolveComplaintActorVisibility(actor);
  const isRootCreator = visibility.canViewOwnCreatedOrders && row.order.createdById === actor.id;
  const isAssignedDriverOnChild =
    row.replacementOrder !== null && row.replacementOrder.deliveryPersonId === actor.id;
  const isUnassignedActiveChild =
    row.replacementOrder !== null
    && row.replacementOrder.deliveryPersonId === null
    && !["DELIVERED", "CANCELLED", "DELIVERING"].includes(row.replacementOrder.orderStatus);

  if (
    !visibility.hasListPermission
    || (
      !visibility.canViewAll
      && !isRootCreator
      && !(visibility.canViewDriverOrders && (isAssignedDriverOnChild || isUnassignedActiveChild))
    )
  ) {
    return complaintErrors.forbidden();
  }

  const [signedComplaintPhotos, signedRootPhotos] = await Promise.all([
    signPhotoPaths(row.photos.map((p) => ({
      id: p.id,
      orderId: row.orderId,
      photoType: PhotoType.AFTER_DELIVERY,
      filePath: p.filePath,
      fileSize: p.fileSize,
      thumbnailPath: p.thumbnailPath,
      thumbnailSize: p.thumbnailSize,
      mimeType: p.mimeType,
      latitude: null,
      longitude: null,
      locationNote: null,
      uploadedById: p.uploadedById,
      createdAt: p.createdAt,
    }))),
    signPhotoPaths(row.order.photos),
  ]);

  const complaintPhotoUrlMap = new Map(
    signedComplaintPhotos.success ? signedComplaintPhotos.data.map((p) => [p.id, p]) : [],
  );
  const rootPhotoList = signedRootPhotos.success ? signedRootPhotos.data : [];

  const rootContext = { createdById: row.order.createdById, deliveryPersonId: null };
  const cancelCheck = canCancelComplaint(row.status, row.replacementOrder?.orderStatus ?? null);
  const hasCancelPermission = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.CANCEL, rootContext).allowed;

  return {
    success: true,
    data: {
      complaint: {
        id: row.id,
        orderId: row.orderId,
        sequence: row.sequence,
        code: row.code,
        status: row.status,
        verdict: row.verdict,
        issueType: row.issueType,
        resolution: row.resolution,
        note: row.note,
        resolutionNote: row.resolutionNote,
        cancellationReason: row.cancellationReason,
        cancelledAt: row.cancelledAt,
        resolvedAt: row.resolvedAt,
        closedAt: row.closedAt,
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        createdBy: row.createdBy,
        cancelledBy: row.cancelledBy,
        rootOrder: {
          id: row.order.id,
          orderCode: row.order.orderCode,
          customerName: row.order.customerName,
          orderType: row.order.orderType,
          orderDelivery: row.order.orderDelivery,
          orderStatus: row.order.orderStatus,
          deliveryAddress: row.order.deliveryAddress,
          deliveredAt: row.order.deliveredAt,
          createdById: row.order.createdById,
          createdByName: row.order.createdBy.name,
          deliveryPersonName: row.order.deliveryPerson?.name ?? null,
          epod: row.order.epodSnapshot,
        },
        replacementOrder: row.replacementOrder
          ? {
              id: row.replacementOrder.id,
              orderCode: row.replacementOrder.orderCode,
              orderStatus: row.replacementOrder.orderStatus,
              deliveryPersonName: row.replacementOrder.deliveryPerson?.name ?? null,
              slaDeadline: row.replacementOrder.slaDeadline,
            }
          : null,
        photos: row.photos.map((p) => ({
          id: p.id,
          filePath: complaintPhotoUrlMap.get(p.id)?.filePath ?? p.filePath,
          thumbnailPath: complaintPhotoUrlMap.get(p.id)?.thumbnailPath ?? p.thumbnailPath,
          createdAt: p.createdAt,
          uploadedByName: p.uploadedBy?.name ?? null,
        })),
        rootDeliveryPhotos: rootPhotoList.map((p) => ({
          id: p.id,
          photoType: p.photoType,
          filePath: p.filePath,
          thumbnailPath: p.thumbnailPath,
        })),
        logs: row.logs.map((l) => ({
          id: l.id,
          action: l.action,
          fromStatus: l.fromStatus,
          toStatus: l.toStatus,
          fromResolution: l.fromResolution,
          toResolution: l.toResolution,
          note: l.note,
          createdAt: l.createdAt,
          actorName: l.actor?.name ?? "Hệ thống",
          actorRoleName: l.actor?.role?.name ?? null,
        })),
      },
      capabilities: {
        canUpdateContent: canUpdateComplaintContent(row.status)
          && authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.UPDATE, rootContext).allowed,
        canReview: authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.REVIEW, undefined).allowed,
        canClose: authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.CLOSE, rootContext).allowed,
        canCancel: hasCancelPermission && cancelCheck.allowed,
        cancelBlockedReason: hasCancelPermission && !cancelCheck.allowed ? cancelCheck.reason : null,
      },
    },
  };
}

export async function getPendingComplaintCount(actor: Actor): Promise<number> {
  if (!actor.isActive || !authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.LIST_VIEW, undefined).allowed) {
    return 0;
  }
  const canReview = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.REVIEW, undefined).allowed;
  const canClose = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.CLOSE, {
    createdById: actor.id,
    deliveryPersonId: null,
  }).allowed;

  const orClauses: Prisma.OrderComplaintWhereInput[] = [];
  if (canReview) {
    orClauses.push({ status: { in: [OrderComplaintStatus.CREATED, OrderComplaintStatus.INVESTIGATING] } });
  }
  if (canClose) {
    orClauses.push({ status: OrderComplaintStatus.INFORMED, order: { createdById: actor.id } });
  }
  if (orClauses.length === 0) return 0;

  return prisma.orderComplaint.count({ where: { OR: orClauses } });
}
