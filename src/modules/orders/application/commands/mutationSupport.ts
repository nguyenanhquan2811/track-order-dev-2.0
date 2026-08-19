import "server-only";

import type { TypeNotification } from "@prisma/client";
import type { Actor } from "@/modules/authz";
import type { PreparedNotificationRecipient } from "@/modules/notifications/types";
import { broadcastOrderUpdate } from "@/modules/realtime/actions";
import { logger } from "@/infrastructure/logger";

export interface CommittedOrderMutation {
  orderId: number;
  orderCode: string;
  createdById: number;
  logId: number;
  typeNotification: TypeNotification;
  recipients: PreparedNotificationRecipient[];
  version: number;
}

export function publishCommittedOrderMutation(
  actor: Actor,
  mutation: CommittedOrderMutation,
): void {
  void broadcastOrderUpdate({
    orderId: mutation.orderId,
    orderCode: mutation.orderCode,
    creator: { id: actor.id, name: actor.name },
    createById: mutation.createdById,
    typeNotification: mutation.typeNotification,
    logId: mutation.logId,
  }, mutation.recipients).catch((error) => {
    logger.error("Realtime publish failed after committed order mutation", {
      actorId: actor.id,
      orderId: mutation.orderId,
      error: error instanceof Error ? error.message : String(error),
    });
  });
}

