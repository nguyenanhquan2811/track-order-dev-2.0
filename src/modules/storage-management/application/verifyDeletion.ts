import "server-only";

import { prisma } from "@/infrastructure/db";

/** Query committed data instead of treating databaseDeletedAt as deletion proof. */
export async function verifyOrderDatabaseDeleted(orderId: number): Promise<void> {
  const rows = await prisma.$queryRaw<Array<{ remains: boolean }>>`
    SELECT (
      EXISTS (SELECT 1 FROM orders WHERE id = ${orderId} OR "parentOrderId" = ${orderId}) OR
      EXISTS (SELECT 1 FROM order_complaints WHERE "orderId" = ${orderId}) OR
      EXISTS (SELECT 1 FROM delivery_photos WHERE "orderId" = ${orderId}) OR
      EXISTS (SELECT 1 FROM order_status_logs WHERE "orderId" = ${orderId}) OR
      EXISTS (SELECT 1 FROM tracking_tokens WHERE "orderId" = ${orderId}) OR
      EXISTS (SELECT 1 FROM payment_intents WHERE "orderId" = ${orderId}) OR
      EXISTS (SELECT 1 FROM payment_review_cases WHERE "orderId" = ${orderId}) OR
      EXISTS (SELECT 1 FROM notification_events WHERE "orderId" = ${orderId})
    ) AS remains
  `;
  if (rows.length !== 1 || rows[0].remains !== false) throw new Error("DATABASE_DELETE_NOT_CONFIRMED");
}
