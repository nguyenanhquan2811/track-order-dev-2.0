import "server-only";

import { PushDeliveryStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/db";

const RETENTION_DAYS = 30;

export interface PushCleanupResult {
  deletedDeliveries: number;
  deletedSubscriptions: number;
}

export async function cleanupPushData(
  now = new Date(),
  db = prisma,
): Promise<PushCleanupResult> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1_000);
  const deliveries = await db.pushDelivery.deleteMany({
    where: {
      status: {
        in: [
          PushDeliveryStatus.SENT,
          PushDeliveryStatus.DEAD,
          PushDeliveryStatus.CANCELLED,
        ],
      },
      updatedAt: { lt: cutoff },
    },
  });
  const subscriptions = await db.pushSubscription.deleteMany({
    where: {
      active: false,
      updatedAt: { lt: cutoff },
      deliveries: { none: {} },
    },
  });
  return {
    deletedDeliveries: deliveries.count,
    deletedSubscriptions: subscriptions.count,
  };
}
