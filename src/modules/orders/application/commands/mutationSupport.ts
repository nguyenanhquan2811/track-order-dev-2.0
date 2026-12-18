import "server-only";

import { invalidateDashboardCache } from "../../server/dashboardCache";
import { after } from "next/server";
import type { TypeNotification } from "@prisma/client";
import type { PreparedNotificationRecipient } from "@/modules/notifications/types";
import { drainPushOutbox } from "@/modules/notifications/push/drainPushOutbox";
import { broadcastOrderUpdate } from "@/modules/realtime/actions";
import { logger } from "@/infrastructure/logger";

export interface CommittedOrderMutation {
  orderId: number;
  orderCode: string;
  createdById: number;
  logId: number | undefined;
  typeNotification: TypeNotification;
  recipients: PreparedNotificationRecipient[];
  pushDeliveryIds: number[];
  version: number;
}

interface PublicationActor {
  id: number;
  name: string;
}

// publish order mutation sau khi transaction db thành công
export function publishCommittedOrderMutation(
  actor: PublicationActor,
  mutation: CommittedOrderMutation,
): void {
  invalidateDashboardCache();
  after(async () => {
    const tasks: Promise<unknown>[] = [
      broadcastOrderUpdate({
        orderId: mutation.orderId,
        orderCode: mutation.orderCode,
        version: mutation.version,
        creator: { id: actor.id, name: actor.name },
        createById: mutation.createdById,
        typeNotification: mutation.typeNotification,
        logId: mutation.logId,
      }, mutation.recipients),
    ];

    if (mutation.pushDeliveryIds.length > 0) {
      tasks.push(drainPushOutbox({
        source: "immediate",
        pushDeliveryIds: mutation.pushDeliveryIds,
        maxDeliveries: 24,
        concurrency: 8,
        timeBudgetMs: 8_000,
      }));
    }

    const results = await Promise.allSettled(tasks);
    results.forEach((result, index) => {
      if (result.status !== "rejected") return;
      logger.error("Post-commit order publication failed", {
        actorId: actor.id,
        orderId: mutation.orderId,
        channel: index === 0 ? "realtime" : "push",
        error: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
    });
  });
}
