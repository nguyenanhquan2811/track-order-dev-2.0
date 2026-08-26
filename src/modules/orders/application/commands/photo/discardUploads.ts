import "server-only";

import { PhotoType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { assertPhotoMutationAllowed } from "./photoAuthorization";
import { orderErrors } from "../../../domain/types";

const DiscardUploadsSchema = z.object({
  orderId: z.number().int().positive(),
  uploads: z.array(z.object({
    path: z.string().min(1).max(500),
    photoType: z.nativeEnum(PhotoType),
  })).min(1).max(10),
});

// Xóa ảnh chưa được finalize khi tạo đơn hàng
export async function discardUploadsCommand(input: unknown) {
  const data = DiscardUploadsSchema.parse(input);
  const actor = await requireActor();
  const order = await prisma.order.findUnique({ where: { id: data.orderId } });
  if (!order) throw orderErrors.notFound();

  for (const upload of data.uploads) {
    assertPhotoMutationAllowed(actor, order, upload.photoType);
    const expectedPrefix = `orders/${order.id}/${upload.photoType}/${actor.id}-`;
    if (!upload.path.startsWith(expectedPrefix) || upload.path.includes("..")) {
      throw orderErrors.invalidUpload();
    }
  }

  const paths = data.uploads.map(({ path }) => path);
  const finalized = await prisma.deliveryPhoto.findMany({
    where: { filePath: { in: paths } },
    select: { filePath: true },
  });
  const finalizedPaths = new Set(finalized.map(({ filePath }) => filePath));
  const unfinalizedPaths = paths.filter((path) => !finalizedPaths.has(path));
  if (unfinalizedPaths.length === 0) return { success: true as const, removed: 0 };

  const { error } = await supabaseAdmin.storage.from("photos").remove(unfinalizedPaths);
  if (error) throw orderErrors.uploadServiceUnavailable();
  return { success: true as const, removed: unfinalizedPaths.length };
}
