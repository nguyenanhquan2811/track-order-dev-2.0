import "server-only";

import { PhotoType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { checkPhotoMutationAllowed } from "./photoAuthorization";
import { orderErrors, orderResult } from "../../../domain/types";
import { runOrderOperation } from "../../runOrderOperation";
import { lockOrderForMutation } from "../orderMutationConcurrency";
import { lockPhotoUploadPaths } from "./photoUploadConcurrency";
import { photoThumbnailPath } from "../../../photoPolicy";

const DiscardUploadsSchema = z.object({
  orderId: z.number().int().positive(),
  uploads: z.array(z.object({
    path: z.string().min(1).max(500),
    photoType: z.nativeEnum(PhotoType),
  })).min(1).max(10),
});

// Xóa ảnh chưa được finalize khi tạo đơn hàng
export async function discardUploadsCommand(input: unknown) {
  return runOrderOperation("order.discardUploads", async () => {
    const parsed = DiscardUploadsSchema.safeParse(input);
    if (!parsed.success) return orderResult.failure(orderErrors.invalidUpload());
    const data = parsed.data;
    const actor = await requireActor();
  for (const upload of data.uploads) {
    const expectedPrefix = `orders/${data.orderId}/${upload.photoType}/${actor.id}-`;
    if (!upload.path.startsWith(expectedPrefix) || upload.path.includes("..") || upload.path.endsWith(".thumb")) {
      return orderResult.failure(orderErrors.invalidUpload());
    }
  }

    return prisma.$transaction(async (tx) => {
      const order = await lockOrderForMutation(tx, data.orderId);
      if (!order) return orderResult.failure(orderErrors.notFound());
      const paths = data.uploads.map(({ path }) => path);
      await lockPhotoUploadPaths(tx, paths);

      const needsActiveCase = data.uploads.some((upload) => upload.photoType === PhotoType.WAREHOUSE_RECEIPT);
      const activeCase = needsActiveCase
        ? await tx.orderProductionCase.findFirst({ where: { orderId: order.id, closedAt: null } })
        : null;
      for (const upload of data.uploads) {
        const authorization = checkPhotoMutationAllowed(actor, order, upload.photoType, activeCase);
        if (!authorization.success) return authorization;
      }

      const finalized = await tx.deliveryPhoto.findMany({
        where: { filePath: { in: paths } },
        select: { filePath: true, thumbnailPath: true },
      });
      const finalizedPaths = new Set(finalized.map(({ filePath }) => filePath));
      const unfinalizedPaths = paths.filter((path) => !finalizedPaths.has(path));
      const unusedThumbnails = finalized.filter((photo) => photo.thumbnailPath === null)
        .map((photo) => photoThumbnailPath(photo.filePath));
    if (unfinalizedPaths.length === 0 && unusedThumbnails.length === 0) {
      return orderResult.success({ removed: 0 }, "Không có ảnh tạm cần xóa.");
    }

      // Keep the path locks until storage deletion finishes. A finalize waiting
      // on the same paths will then re-check storage and fail closed.
      const { error } = await supabaseAdmin.storage.from("photos").remove(
        [...unfinalizedPaths.flatMap((path) => [path, photoThumbnailPath(path)]), ...unusedThumbnails],
      );
    if (error) return orderResult.failure(orderErrors.uploadServiceUnavailable());
    return orderResult.success(
      { removed: unfinalizedPaths.length },
      "Đã xóa ảnh tải lên chưa hoàn tất.",
    );
    }, { maxWait: 5_000, timeout: 15_000 });
  });
}
