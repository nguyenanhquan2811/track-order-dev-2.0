import "server-only";

import { PhotoType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { checkPhotoMutationAllowed } from "./photoAuthorization";
import { orderErrors, orderResult } from "../../../domain/types";
import { runOrderOperation } from "../../runOrderOperation";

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
    const order = await prisma.order.findUnique({ where: { id: data.orderId } });
    if (!order) return orderResult.failure(orderErrors.notFound());

  for (const upload of data.uploads) {
    const authorization = checkPhotoMutationAllowed(actor, order, upload.photoType);
    if (!authorization.success) return authorization;
    const expectedPrefix = `orders/${order.id}/${upload.photoType}/${actor.id}-`;
    if (!upload.path.startsWith(expectedPrefix) || upload.path.includes("..")) {
      return orderResult.failure(orderErrors.invalidUpload());
    }
  }

  const paths = data.uploads.map(({ path }) => path);
  const finalized = await prisma.deliveryPhoto.findMany({
    where: { filePath: { in: paths } },
    select: { filePath: true },
  });
  const finalizedPaths = new Set(finalized.map(({ filePath }) => filePath));
  const unfinalizedPaths = paths.filter((path) => !finalizedPaths.has(path));
    if (unfinalizedPaths.length === 0) {
      return orderResult.success({ removed: 0 }, "Không có ảnh tạm cần xóa.");
    }

  const { error } = await supabaseAdmin.storage.from("photos").remove(unfinalizedPaths);
    if (error) return orderResult.failure(orderErrors.uploadServiceUnavailable());
    return orderResult.success(
      { removed: unfinalizedPaths.length },
      "Đã xóa ảnh tải lên chưa hoàn tất.",
    );
  });
}
