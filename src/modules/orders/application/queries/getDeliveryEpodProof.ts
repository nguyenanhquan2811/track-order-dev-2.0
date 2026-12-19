import "server-only";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { getOrderByIdScoped } from "@/modules/orders/queries";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

export async function getDeliveryEpodProofCommand(input: unknown) {
  if (!input || typeof input !== "object" || !Number.isSafeInteger((input as { orderId?: unknown }).orderId) || (input as { orderId: number }).orderId < 1) {
    return { success: false as const, error: { code: "INVALID_INPUT", message: "Thông tin yêu cầu không hợp lệ." } };
  }
  const orderId = (input as { orderId: number }).orderId;
  const actor = await requireActor();
  const order = await getOrderByIdScoped(actor, orderId);
  if (!order.success || !authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DETAIL_VIEW, { createdById: order.data.createdById, deliveryPersonId: order.data.deliveryPersonId }).allowed) {
    return { success: false as const, error: { code: "FORBIDDEN", message: "Bạn không có quyền xem bằng chứng giao hàng." } };
  }
  const proof = await prisma.deliveryEpod.findUnique({ where: { orderId }, select: { orderCode: true, recipientName: true, recipientType: true, deliveredItems: true, signaturePng: true, capturedAt: true, actor: { select: { name: true } } } });
  if (!proof) return { success: false as const, error: { code: "NOT_FOUND", message: "Không có chữ ký điện tử cho đơn này." } };
  return { success: true as const, data: { ...proof, signaturePng: Buffer.from(proof.signaturePng).toString("base64"), capturedAt: proof.capturedAt.toISOString() } };
}
