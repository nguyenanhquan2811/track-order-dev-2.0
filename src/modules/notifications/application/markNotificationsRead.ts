import "server-only";

import { z } from "zod";
import type { Actor } from "@/modules/authz";
import { prisma } from "@/infrastructure/db";

const MarkNotificationsReadSchema = z.object({
  notificationId: z.number().int().positive().optional(),
  markAll: z.literal(true).optional(),
}).refine((data) => Boolean(data.notificationId) !== Boolean(data.markAll), {
  message: "Provide exactly one of notificationId or markAll",
});

export async function markNotificationsRead(actor: Actor, input: unknown) {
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
