import "server-only";

import { z } from "zod";
import type { Actor } from "@/modules/authz";
import { prisma } from "@/infrastructure/db";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

const MarkNotificationsReadSchema = z.object({
  notificationId: z.number().int().positive().optional(),
  markAll: z.literal(true).optional(),
}).refine((data) => Boolean(data.notificationId) !== Boolean(data.markAll), {
  message: "Yêu cầu đánh dấu thông báo không hợp lệ.",
});

export async function markNotificationsRead(actor: Actor, input: unknown) {
  if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.NOTIFICATION.INBOX_MARK_READ, undefined).allowed) {
    throw new Error("Bạn không có quyền cập nhật thông báo.");
  }
  const command = MarkNotificationsReadSchema.parse(input);
  const result = command.markAll
    ? await prisma.userNotification.updateMany({
        where: { userId: actor.id, isRead: false },
        data: { isRead: true, readAt: new Date() },
      })
    : await prisma.userNotification.updateMany({
        where: { id: command.notificationId, userId: actor.id, isRead: false },
        data: { isRead: true, readAt: new Date() },
      });

  return { success: true as const, updated: result.count };
}
