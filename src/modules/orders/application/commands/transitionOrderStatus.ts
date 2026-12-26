import "server-only";

import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { deriveOrderNotificationEvents } from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import {
  isOrderOperationFailure,
  orderErrors,
  orderResult,
  type OrderOperationFailure,
  type OrderOperationResult,
} from "../../domain/types";
import { isValidStatusTransition } from "../../domain/orderStateMachine";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { TRACKING_EXPIRY_DAYS } from "@/modules/tracking/constants";
import { compareAndSwapOrder, lockOrderForMutation, resolveOrderMutationVersion } from "./orderMutationConcurrency";
import {
  openProductionCase, planLegacyProductionTransition, productionRecord, ProductionRollbackError,
  readActiveProductionCase, recordOrderStatusChange, updateProductionCase,
} from "./production/lifecycle";
import {
  closeActivePaymentIntent,
  createPaymentIntent,
  PaymentConfigurationError,
} from "@/modules/payments/application/intentLifecycle";
import { publishCommittedPublicPaymentSignal, type PublicPaymentSignal } from "@/modules/payments/publicRealtime";
import { logger } from "@/infrastructure/logger";
import {
  getMissingPreparedRequirements,
  PREPARED_REQUIREMENT_LABELS,
} from "../../domain/preparedRequirements";
import { syncComplaintAutoResolveOnChildDelivery } from "@/modules/complaints/application/commands/complaintCommands";

const TransitionOrderStatusSchema = z.object({
  orderId: z.number().int().positive(),
  toStatus: z.nativeEnum(OrderStatus),
  version: z.number().int().nonnegative(),
  expectedOrderStatus: z.nativeEnum(OrderStatus).optional(),
  note: z.string().trim().max(1000).optional().nullable(),
  epod: z.object({
    recipientName: z.string().trim().min(1).max(120),
    recipientType: z.enum(["CUSTOMER", "REPRESENTATIVE"]),
    items: z.array(z.object({ name: z.string().trim().min(1).max(120), quantity: z.number().positive().max(100000).finite(), unit: z.string().trim().min(1).max(32) }).strict()).min(1).max(30).optional(),
    signatureDataUrl: z.string().max(400000),
  }).strict().optional(),
});


// Kiểm tra thông tin điều phối, ảnh trước và sau khi giao hàng
async function validateEvidence(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  order: Awaited<ReturnType<typeof prisma.order.findUnique>> & {},
  toStatus: OrderStatus,
  epodMode = false,
): Promise<OrderOperationFailure | null> {
  if (!order) return null;

  // Kiểm tra thông tin điều phối và ảnh trước khi giao
  if (toStatus === OrderStatus.DELIVERING) {
    // kiểm tra thông tin điều phối
    const [firstMissing] = getMissingPreparedRequirements(order.orderDelivery, order);
    if (firstMissing) {
      return orderErrors.invalidStatusTransition(
        `Thiếu ${PREPARED_REQUIREMENT_LABELS[firstMissing]}`,
      );
    }

    // kiểm tra ảnh trước khi giao
    const beforePhoto = await tx.deliveryPhoto.findFirst({
      where: { orderId: order.id, photoType: PhotoType.BEFORE_DELIVERY },
      select: { id: true },
    });
    if (!beforePhoto) {
      return orderErrors.invalidStatusTransition("Thiếu ảnh trước khi giao");
    }
  }

  // Kiểm tra ảnh và điều kiện điều phối sau khi giao hàng / khách lấy
  if (toStatus === OrderStatus.DELIVERED) {
    if (order.orderDelivery === OrderDelivery.SELF_PICKUP) {
      const [firstMissing] = getMissingPreparedRequirements(order.orderDelivery, order);
      if (firstMissing) {
        return orderErrors.invalidStatusTransition(
          `Thiếu ${PREPARED_REQUIREMENT_LABELS[firstMissing]}`,
        );
      }
    }
    const requiredTypes = order.orderDelivery === OrderDelivery.DELIVERY && !epodMode
      ? [PhotoType.AFTER_DELIVERY, PhotoType.RECEIPT]
      : [PhotoType.AFTER_DELIVERY];
    const photos = await tx.deliveryPhoto.findMany({
      where: { orderId: order.id, photoType: { in: requiredTypes } },
      select: { photoType: true },
    });
    const present = new Set(photos.map((photo) => photo.photoType));
    if (requiredTypes.some((type) => !present.has(type))) {
      return orderErrors.invalidStatusTransition("Thiếu hình ảnh giao hàng.");
    }
  }

  return null;
}

const TRANSITION_TX_OPTIONS = { maxWait: 5_000, timeout: 15_000 } as const;

// Giải mã & nén ảnh chữ ký ePOD ngoài DB transaction để không giữ lock DB trong lúc chạy sharp.
async function decodeAndCompressEpodSignature(signatureDataUrl: string): Promise<OrderOperationResult<Buffer>> {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(signatureDataUrl);
  if (!match || match[1].length > 350000) return orderResult.failure(orderErrors.invalidUpload());
  const raw = Buffer.from(match[1], "base64");
  if (raw.length < 100 || raw.length > 262144) return orderResult.failure(orderErrors.invalidUpload());
  try {
    const sharp = (await import("sharp")).default;
    const image = sharp(raw, { limitInputPixels: 1_000_000, animated: false });
    const metadata = await image.metadata();
    if (metadata.format !== "png" || !metadata.width || !metadata.height || metadata.width > 1600 || metadata.height > 1200) {
      return orderResult.failure(orderErrors.invalidUpload());
    }
    const decoded = await image.clone().flatten({ background: "white" }).toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
    let inkPixels = 0;
    for (let i = 0; i < decoded.data.length; i += decoded.info.channels) {
      if (decoded.data[i] < 180 && decoded.data[i + 1] < 180 && decoded.data[i + 2] < 180) inkPixels++;
    }
    if (inkPixels < 8) return orderResult.failure(orderErrors.invalidUpload());
    const compressed = await sharp(raw, { limitInputPixels: 1_000_000, animated: false }).png({ compressionLevel: 9, palette: true }).toBuffer();
    if (compressed.length < 100 || compressed.length > 262144) return orderResult.failure(orderErrors.invalidUpload());
    return orderResult.success(compressed);
  } catch {
    return orderResult.failure(orderErrors.invalidUpload());
  }
}

// Xử lý chuyển trạng thái đơn hàng
export async function transitionOrderStatusCommand(
  input: unknown,
): Promise<OrderOperationResult<{ version: number }>> {
  const parsed = TransitionOrderStatusSchema.safeParse(input);
  if (!parsed.success) {
    return orderResult.failure({
      code: "INVALID_INPUT",
      message: "Thông tin chuyển trạng thái chưa hợp lệ. Vui lòng tải lại trang và thử lại.",
    });
  }
  const data = parsed.data;
  let stage = "validate";

  try {
    const actor = await requireActor();
    let prevalidatedEpodBytes: Buffer | null = null;
    if (data.epod) {
      if (data.toStatus !== OrderStatus.DELIVERED) {
        return orderResult.failure(orderErrors.invalidStatusTransition());
      }
      // Chỉ giải mã khi delegate có sẵn (giữ nguyên hành vi fail-fast trong test thiếu delegate).
      const hasEpodDelegate = typeof prisma.deliveryEpod?.create === "function";
      if (hasEpodDelegate) {
        stage = "validate-signature";
        const signatureResult = await decodeAndCompressEpodSignature(data.epod.signatureDataUrl);
        if (!signatureResult.success) return signatureResult;
        prevalidatedEpodBytes = signatureResult.data;
      }
    }

    const committedResult = await prisma.$transaction(async (tx) => {
      const order = await lockOrderForMutation(tx, data.orderId);
      if (!order) return orderResult.failure(orderErrors.notFound());

      const marksNoStock = order.orderStatus === OrderStatus.CREATED && data.toStatus === OrderStatus.NO_STOCK;
      const entryCase = marksNoStock ? await readActiveProductionCase(tx, order.id) : null;
      const authorization = marksNoStock
        ? authorizeBusinessAction(actor, BUSINESS_ACTIONS.PRODUCTION.MARK_NO_STOCK, {
          kind: "record", record: productionRecord(order, entryCase),
        })
        : authorizeBusinessAction(actor,
          order.orderStatus === OrderStatus.CANCELLED && data.toStatus === OrderStatus.CREATED
            ? BUSINESS_ACTIONS.ORDER.STATUS_REOPEN : BUSINESS_ACTIONS.ORDER.STATUS_TRANSITION,
          { ...order, toStatus: data.toStatus });
      if (!authorization.allowed) {
        return orderResult.failure(orderErrors.forbidden());
      }

      const activeCase = marksNoStock ? entryCase : await readActiveProductionCase(tx, order.id);
      const productionPlan = planLegacyProductionTransition(order, activeCase, data.toStatus);

      // kiểm tra phiên bản hiện tại của đơn hàng với phiên bản client gửi lên
      const versionResult = resolveOrderMutationVersion({
        currentVersion: order.version,
        requestedVersion: data.version,
        semanticSnapshotMatches:
          !data.epod && !activeCase && order.orderStatus !== OrderStatus.NO_STOCK && data.toStatus !== OrderStatus.NO_STOCK &&
          data.expectedOrderStatus !== undefined &&
          order.orderStatus === data.expectedOrderStatus,
      });
      if (!versionResult.success) return versionResult;

      // kiểm tra trạng thái chuyển đổi có hợp lệ không
      if (productionPlan === "block" || !isValidStatusTransition(order.orderStatus, data.toStatus, order.orderDelivery)) {
        return orderResult.failure(orderErrors.invalidStatusTransition());
      }

      // Đơn con KN không được phép huỷ, mở lại hoặc chuyển sang Thiếu hàng (NO_STOCK) trực tiếp từ màn đơn hàng.
      if (order.parentOrderId != null) {
        if (data.toStatus === OrderStatus.CANCELLED) {
          return orderResult.failure(
            orderErrors.invalidStatusTransition("Không thể huỷ trực tiếp đơn bù/đổi (KN). Vui lòng huỷ từ phiếu khiếu nại tương ứng."),
          );
        }
        if (order.orderStatus === OrderStatus.CANCELLED && data.toStatus === OrderStatus.CREATED) {
          return orderResult.failure(
            orderErrors.invalidStatusTransition("Không thể mở lại trực tiếp đơn bù/đổi (KN)."),
          );
        }
        if (data.toStatus === OrderStatus.NO_STOCK) {
          return orderResult.failure(
            orderErrors.invalidStatusTransition("Đơn bù/đổi (KN) không áp dụng chuyển trạng thái Thiếu hàng."),
          );
        }
      }

      // kiểm tra tài xế có được giao hàng không
      if (
        (data.toStatus === OrderStatus.DELIVERING || data.toStatus === OrderStatus.DELIVERED) &&
        order.deliveryPersonId !== actor.id
      ) {
        return orderResult.failure(
          orderErrors.forbidden("⚠ Bạn không phải là tài xế được chỉ định để giao đơn này."),
        );
      }

      // kiểm tra ảnh giao hàng
      const evidenceFailure = await validateEvidence(tx, order, data.toStatus, Boolean(data.epod));
      if (evidenceFailure) return orderResult.failure(evidenceFailure);

      let epodBytes: Buffer | null = null;
      let epodAfterPhotoId: number | null = null;
      if (data.epod) {
        if (data.toStatus !== OrderStatus.DELIVERED || order.orderDelivery !== OrderDelivery.DELIVERY) {
          return orderResult.failure(orderErrors.invalidStatusTransition());
        }
        stage = "validate-signature";
        if (typeof tx.deliveryEpod?.create !== "function") {
          logger.error("Missing Prisma deliveryEpod delegate", { orderId: order.id });
          return orderResult.failure({ code: "ORDER_OPERATION_FAILED", message: "Máy chủ chưa sẵn sàng lưu chữ ký. Giữ màn hình này và báo quản trị viên." });
        }
        if (prevalidatedEpodBytes) {
          epodBytes = prevalidatedEpodBytes;
        } else {
          const signatureResult = await decodeAndCompressEpodSignature(data.epod.signatureDataUrl);
          if (!signatureResult.success) return signatureResult;
          epodBytes = signatureResult.data;
        }
        const afterPhoto = await tx.deliveryPhoto.findFirst({ where: { orderId: order.id, photoType: PhotoType.AFTER_DELIVERY }, select: { id: true } });
        if (!afterPhoto) return orderResult.failure(orderErrors.invalidStatusTransition("Thiếu ảnh sau khi giao."));
        epodAfterPhotoId = afterPhoto.id;
      }

      // kiểm tra trạng thái thanh toán
      const reactivatingTransferPayment =
        order.orderStatus === OrderStatus.CANCELLED
        && data.toStatus === OrderStatus.CREATED
        && order.paymentStatus !== PaymentStatus.CASH
        && order.paymentStatus !== PaymentStatus.PAID;

      // trạng thái thanh toán
      const nextPaymentStatus = reactivatingTransferPayment
        ? PaymentStatus.NOT_CONFIRMED
        : order.paymentStatus;
      // thời gian giao hàng
      const deliveredAt = data.toStatus === OrderStatus.DELIVERED
        ? (order.deliveredAt ?? new Date())
        : order.deliveredAt;

      // Đây là mutation đầu tiên. Mọi lỗi nghiệp vụ phía trên đều đã trả Result,
      // nên conflict có thể trả Result mà không để transaction commit dở dang.
      stage = "update-order";
      const updated = await compareAndSwapOrder(tx, order, {
        orderStatus: data.toStatus,
        paymentStatus: nextPaymentStatus,
        deliveredAt,
      });
      if (!updated) return orderResult.failure(orderErrors.versionConflict());

      if (data.epod && epodBytes && epodAfterPhotoId !== null) {
        stage = "save-signature";
        await tx.deliveryEpod.create({ data: {
          orderId: order.id, orderCode: order.orderCode, actorId: actor.id,
          afterPhotoId: epodAfterPhotoId, recipientName: data.epod.recipientName,
          recipientType: data.epod.recipientType, deliveredItems: data.epod.items ?? [],
          signaturePng: new Uint8Array(epodBytes), signatureSize: epodBytes.length,
        } });
      }

      stage = "record-transition";
      const transitionAt = new Date();
      if (productionPlan === "open") {
        await openProductionCase(tx, { orderId: order.id, stage: "AWAITING_CUT_ORDER" }, transitionAt);
      } else if (productionPlan === "close" && activeCase) {
        // Close the active case when handing off STOCK_READY -> PREPARING or cancelling/reopening.
        await updateProductionCase(tx, activeCase, { closedAt: transitionAt });
      }

      // xử lý thanh toán chuyển khoản đơn hàng sau khi hủy
      const publicPaymentSignals: PublicPaymentSignal[] = [];
      if (data.toStatus === OrderStatus.CANCELLED) {
        const closedIntent = await closeActivePaymentIntent(tx, {
          orderId: order.id,
          status: "CANCELLED",
          actor: { id: actor.id, name: actor.name },
          eventType: "INTENT_CANCELLED_ORDER",
        });
        const latestIntent = closedIntent ?? await tx.paymentIntent.findFirst({
          where: { orderId: order.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { publicId: true },
        });
        if (latestIntent) {
          publicPaymentSignals.push({
            publicPaymentId: latestIntent.publicId,
            publicStatus: "CANCELLED",
            updatedAt: new Date().toISOString(),
            evidenceSubmitted: false,
          });
        }
      }

      // xử lý kích hoạt lại thanh toán chuyển khoản đơn hàng sau khi hủy
      if (reactivatingTransferPayment && order.totalAmount !== null) {
        const previousIntent = await tx.paymentIntent.findFirst({
          where: { orderId: order.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { publicId: true },
        });
        const replacementIntent = await createPaymentIntent(tx, {
          orderId: order.id,
          orderCode: order.orderCode,
          amount: order.totalAmount,
          actor: { id: actor.id, name: actor.name },
          eventType: "INTENT_REACTIVATED",
        }, { allowUnavailableForOrderCreation: true });
        if (replacementIntent) {
          for (const publicPaymentId of new Set([
            previousIntent?.publicId,
            replacementIntent.publicId,
          ].filter((value): value is string => Boolean(value)))) {
            publicPaymentSignals.push({
              publicPaymentId,
              publicStatus: "NOT_CONFIRMED",
              updatedAt: new Date().toISOString(),
              evidenceSubmitted: false,
            });
          }
        }
      }

      // xử lý trường hợp đơn hàng hủy nhưng không thanh toán, giờ tạo lại thì phải thanh toán lại
      if (
        order.orderStatus === OrderStatus.CANCELLED
        && data.toStatus === OrderStatus.CREATED
        && (order.paymentStatus === PaymentStatus.CASH || order.paymentStatus === PaymentStatus.PAID)
      ) {
        const latestIntent = await tx.paymentIntent.findFirst({
          where: { orderId: order.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { publicId: true },
        });
        if (latestIntent) {
          publicPaymentSignals.push({
            publicPaymentId: latestIntent.publicId,
            publicStatus: order.paymentStatus,
            updatedAt: new Date().toISOString(),
            evidenceSubmitted: false,
          });
        }
      }

      // xử lý đơn hàng sau khi giao hàng thành công
      if (data.toStatus === OrderStatus.DELIVERED && deliveredAt) {
        await tx.trackingToken.updateMany({
          where: { orderId: order.id, expiresAt: null, revokedAt: null },
          data: {
            expiresAt: new Date(deliveredAt.getTime() + TRACKING_EXPIRY_DAYS * 24 * 60 * 60 * 1000),
          },
        });
      }

      // tạo log theo dõi đơn hàng
      const log = await recordOrderStatusChange(tx, order, data.toStatus, actor.id, nextPaymentStatus, data.note, transitionAt);

      // tạo event draft để gửi thông báo (nếu hủy đơn khi đang mở hồ sơ sản xuất thì đính kèm productionRecord để báo cho Thu mua / Kho)
      const preCloseProductionRecord =
        data.toStatus === OrderStatus.CANCELLED && activeCase
          ? productionRecord(order, activeCase)
          : undefined;
      const preloadedOrderSnapshot = {
        orderCode: order.orderCode,
        customerName: order.customerName,
        deliveryAddress: order.deliveryAddress,
        deliveryPersonName: order.deliveryPersonId === actor.id ? actor.name : null,
      };
      const eventDrafts = deriveOrderNotificationEvents({
        order,
        input: { orderId: order.id, toStatus: data.toStatus, toPayment: nextPaymentStatus, note: data.note },
        changes: {
          statusChanged: true,
          paymentChanged: nextPaymentStatus !== order.paymentStatus,
          deliveryInfoChanged: false,
          deliveryPersonChanged: false,
        },
        actor: { id: actor.id, name: actor.name },
        logId: log.id,
      }).map((draft) => ({
        ...draft,
        ...(preCloseProductionRecord ? { productionRecord: preCloseProductionRecord } : {}),
        ...(draft.orderId === order.id && (order.deliveryPersonId === null || order.deliveryPersonId === actor.id)
          ? { orderSnapshot: preloadedOrderSnapshot }
          : {}),
      }));

      // Nếu là đơn con KN giao thành công, tự động đóng phiếu khiếu nại liên kết trong cùng transaction.
      let autoResolvedComplaint: { complaintId: number | null; rootOrderId: number | null; eventDrafts: typeof eventDrafts } = {
        complaintId: null,
        rootOrderId: null,
        eventDrafts: [],
      };
      if (order.parentOrderId != null && data.toStatus === OrderStatus.DELIVERED && deliveredAt) {
        const rootOrder = await tx.order.findUnique({
          where: { id: order.parentOrderId },
          select: { id: true, orderCode: true, createdById: true, customerName: true, deliveryAddress: true },
        });
        if (rootOrder) {
          const synced = await syncComplaintAutoResolveOnChildDelivery(tx, {
            childOrderId: order.id,
            childOrderCode: order.orderCode,
            rootOrderId: rootOrder.id,
            rootOrderCode: rootOrder.orderCode,
            rootCustomerName: rootOrder.customerName,
            rootDeliveryAddress: rootOrder.deliveryAddress,
            orderCreatorId: rootOrder.createdById,
            deliveredAt,
            actor: { id: actor.id, name: actor.name },
          });
          autoResolvedComplaint = {
            complaintId: synced.complaintId,
            rootOrderId: rootOrder.id,
            eventDrafts: synced.eventDrafts,
          };
        }
      }

      // chuẩn bị thông báo
      const notificationBatch = await prepareOrderNotifications(tx, [
        ...eventDrafts,
        ...autoResolvedComplaint.eventDrafts,
      ]);

      // trả kết quả cho client
      return orderResult.success({
        mutation: {
          orderId: order.id,
          orderCode: order.orderCode,
          createdById: order.createdById,
          logId: log.id,
          typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
          recipients: notificationBatch.recipients,
          pushDeliveryIds: notificationBatch.pushDeliveryIds,
          version: order.version + 1,
        },
        autoResolvedComplaint: {
          complaintId: autoResolvedComplaint.complaintId,
          rootOrderId: autoResolvedComplaint.rootOrderId,
        },
        publicPaymentSignals,
      });
    }, TRANSITION_TX_OPTIONS);

    // public mutation
    if (!committedResult.success) return committedResult;
    const committed = committedResult.data;

    try {
      publishCommittedOrderMutation(actor, committed.mutation);
      committed.publicPaymentSignals.forEach((signal) => publishCommittedPublicPaymentSignal(signal));
      revalidatePath("/");
      revalidatePath("/orders");
      revalidatePath("/tasks");
      revalidatePath(`/orders/${data.orderId}`);
      revalidatePath(`/orders/${data.orderId}/edit`);
      if (committed.autoResolvedComplaint.rootOrderId && committed.autoResolvedComplaint.complaintId) {
        revalidatePath("/complaints");
        revalidatePath(`/orders/${committed.autoResolvedComplaint.rootOrderId}`);
        revalidatePath(
          `/orders/${committed.autoResolvedComplaint.rootOrderId}/complaints/${committed.autoResolvedComplaint.complaintId}`,
        );
      }
    } catch (error) {
      logger.error("Order status changed but post-commit publication failed", {
        actorId: actor.id,
        orderId: data.orderId,
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
    }

    // trả kết quả cho client
    return orderResult.success(
      { version: committed.mutation.version },
      "Cập nhật trạng thái đơn hàng thành công.",
    );
  } catch (error) {
    // xử lý lỗi phân quyền
    if (error instanceof AuthorizationError) {
      return orderResult.failure(
        error.code === "UNAUTHENTICATED" ? orderErrors.unauthenticated() : orderErrors.forbidden(),
      );
    }

    // xử lý lỗi cấu hình thanh toán
    if (error instanceof PaymentConfigurationError) {
      return orderResult.failure(orderErrors.defaultBankAccountRequired());
    }

    // xử lý lỗi nghiệp vụ
    if (error instanceof ProductionRollbackError) return orderResult.failure(error.failure);
    if (!(error instanceof Error) && isOrderOperationFailure(error)) return orderResult.failure(error);

    // xử lý lỗi không mong muốn
    logger.error("Unexpected order status transition failure", {
      orderId: data.orderId,
      stage,
      prismaCode: error instanceof Error && "code" in error && typeof error.code === "string" && /^P\d{4}$/.test(error.code) ? error.code : undefined,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });

    // trả kết quả cho client
    return orderResult.failure(orderErrors.operationFailed());
  }
}
