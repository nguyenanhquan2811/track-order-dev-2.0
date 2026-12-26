import "server-only";
import { randomUUID } from "node:crypto";
import { PhotoType } from "@prisma/client";
import { requireActor } from "@/modules/authz/server/guards";
import { validateUploadMeta, sanitizeFileName } from "./validateUpload";
import { prisma } from "@/infrastructure/db";
import { checkPhotoMutationAllowed } from "./photoAuthorization";
import { orderErrors, orderResult } from "@/modules/orders/domain/types";
import { runOrderOperation } from "../../runOrderOperation";
import { photoThumbnailPath } from "../../../photoPolicy";

/**
 * Server Action: Issue a signed Supabase Storage upload URL.
 * 
 * Fixes P0.2: All validation happens server-side before issuing URL.
 * Client cannot bypass by calling Supabase directly.
 * 
 * Flow:
 * 1. Authenticate actor & Check upload permission
 * 2. Validate upload metadata (type, size, orderId) — SERVER SIDE
 * 3. Verify order exists and actor has access
 * 4. Return signed upload URL
 */
export async function issueUploadUrlCommand(input: unknown) {
  return runOrderOperation("order.issueUploadUrl", async () => {
    const actor = await requireActor();

  // 2. Validate upload metadata server-side
    const metaResult = validateUploadMeta(input);
    if (!metaResult.success) return metaResult;
    const meta = metaResult.data;

  // 3. Verify order exists and actor has access
  const order = await prisma.order.findFirst({
    where: { id: meta.orderId },
    select: {
      id: true,
      createdById: true,
      deliveryPersonId: true,
      orderStatus: true,
      orderDelivery: true,
      paymentStatus: true,
      parentOrderId: true,
    },
  });
    if (!order) return orderResult.failure(orderErrors.notFound());
    const activeCase = meta.photoType === PhotoType.WAREHOUSE_RECEIPT
      ? await prisma.orderProductionCase.findFirst({ where: { orderId: order.id, closedAt: null } })
      : null;
    const authorization = checkPhotoMutationAllowed(actor, order, meta.photoType as PhotoType, activeCase);
    if (!authorization.success) return authorization;

  // 4. Build safe storage path
  const safeName = sanitizeFileName(meta.fileName);
  const extension = safeName.split('.').pop()?.toLowerCase();
  const ext = extension && ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(extension) ? extension : 'jpg';
  const storagePath = `orders/${meta.orderId}/${meta.photoType}/${actor.id}-${randomUUID()}.${ext}`;

  // 5. Issue signed upload URL from Supabase
  const { supabaseAdmin } = await import('@/lib/supabaseServer');
  const { data, error } = await supabaseAdmin.storage
    .from('photos')
    .createSignedUploadUrl(storagePath);

  if (error || !data) {
    return orderResult.failure(orderErrors.uploadServiceUnavailable());
  }

    let thumbnail: { path: string; token: string } | undefined;
    if (meta.thumbnail) {
      const path = photoThumbnailPath(storagePath);
      try {
        const result = await supabaseAdmin.storage.from("photos").createSignedUploadUrl(path);
        if (!result.error && result.data) thumbnail = { path, token: result.data.token };
      } catch {
        // The original ticket remains usable when the optional preview cannot be issued.
      }
    }

    return orderResult.success(
      { uploadUrl: data.signedUrl, token: data.token, path: storagePath, thumbnail },
      "Đã chuẩn bị lượt tải ảnh.",
    );
  });
}
