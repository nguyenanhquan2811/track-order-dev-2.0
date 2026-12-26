import "server-only";
import { OrderDelivery, OrderStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { lockOrderForMutation } from "./orderMutationConcurrency";
import { orderErrors, orderResult, type OrderOperationResult } from "../../domain/types";
import { decodeAndCompressEpodSignature } from "./epodSignature";

const SaveDeliveryEpodSignatureSchema = z.object({
  orderId: z.number().int().positive(),
  recipientName: z.string().trim().min(1).max(120).optional(),
  recipientType: z.enum(["CUSTOMER", "REPRESENTATIVE"]),
  signatureDataUrl: z.string().max(400000),
});

export async function saveDeliveryEpodSignature(
  input: unknown,
): Promise<OrderOperationResult<{ saved: true; recipientName: string; capturedAt: string }>> {
  const parsed = SaveDeliveryEpodSignatureSchema.safeParse(input);
  if (!parsed.success) {
    return orderResult.failure({
      code: "INVALID_INPUT",
      message: "Thông tin chữ ký chưa hợp lệ. Vui lòng thử lại.",
    });
  }
  const data = parsed.data;

  try {
    const actor = await requireActor();
    const signatureResult = await decodeAndCompressEpodSignature(data.signatureDataUrl);
    if (!signatureResult.success) return signatureResult;
    const epodBytes = signatureResult.data;
    const now = new Date();

    return await prisma.$transaction(async (tx) => {
      const order = await lockOrderForMutation(tx, data.orderId);
      if (!order) return orderResult.failure(orderErrors.notFound());

      const authorization = authorizeBusinessAction(
        actor,
        BUSINESS_ACTIONS.ORDER.STATUS_TRANSITION,
        { ...order, toStatus: OrderStatus.DELIVERED },
      );
      if (!authorization.allowed) {
        return orderResult.failure(orderErrors.forbidden());
      }

      const isValidHandoverState =
        (order.orderDelivery === OrderDelivery.DELIVERY && order.orderStatus === OrderStatus.DELIVERING) ||
        (order.orderDelivery === OrderDelivery.SELF_PICKUP && order.orderStatus === OrderStatus.PREPARED);
      if (!isValidHandoverState) {
        return orderResult.failure(
          orderErrors.invalidStatusTransition("Chỉ có thể lưu chữ ký khi đơn đang sẵn sàng bàn giao."),
        );
      }

      if (order.deliveryPersonId !== actor.id) {
        return orderResult.failure(
          orderErrors.forbidden("⚠ Bạn không phải là tài xế được chỉ định để giao đơn này."),
        );
      }

      const recipientName = (data.recipientName?.trim() || order.customerName.trim() || "Khách hàng").slice(0, 120);

      await tx.deliveryEpod.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          orderCode: order.orderCode,
          actorId: actor.id,
          recipientName,
          recipientType: data.recipientType,
          deliveredItems: [],
          signaturePng: new Uint8Array(epodBytes),
          signatureSize: epodBytes.length,
          capturedAt: now,
        },
        update: {
          actorId: actor.id,
          recipientName,
          recipientType: data.recipientType,
          signaturePng: new Uint8Array(epodBytes),
          signatureSize: epodBytes.length,
          capturedAt: now,
        },
      });

      return orderResult.success(
        { saved: true as const, recipientName, capturedAt: now.toISOString() },
        "Đã lưu chữ ký khách hàng.",
      );
    }, { maxWait: 5_000, timeout: 15_000 });
  } catch (error) {
    logger.error("Failed to save ePOD signature", { orderId: data.orderId, error });
    return orderResult.failure({
      code: "ORDER_OPERATION_FAILED",
      message: "Không thể lưu chữ ký lên máy chủ. Vui lòng thử lại.",
    });
  }
}
