-- CreateEnum
CREATE TYPE "NotificationAudienceType" AS ENUM (
    'ALL_ACTIVE_USERS',
    'ORDER_CREATOR',
    'CURRENT_DELIVERY_PERSON',
    'OLD_DELIVERY_PERSON',
    'NEW_DELIVERY_PERSON'
);

-- CreateTable
CREATE TABLE "notification_events" (
    "id" SERIAL NOT NULL,
    "eventCode" TEXT NOT NULL,
    "typeNotification" "TypeNotification" NOT NULL,
    "orderId" INTEGER,
    "logId" INTEGER,
    "actorId" INTEGER,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_rules" (
    "id" SERIAL NOT NULL,
    "eventCode" TEXT NOT NULL,
    "audienceType" "NotificationAudienceType" NOT NULL,
    "requiredPermissionId" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "excludeActor" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_rules_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "user_notifications" ADD COLUMN "eventId" INTEGER;

-- CreateIndex
CREATE INDEX "notification_events_eventCode_createdAt_idx" ON "notification_events"("eventCode", "createdAt" DESC);
CREATE INDEX "notification_events_orderId_idx" ON "notification_events"("orderId");
CREATE INDEX "notification_events_logId_idx" ON "notification_events"("logId");
CREATE UNIQUE INDEX "notification_rules_eventCode_audienceType_key" ON "notification_rules"("eventCode", "audienceType");
CREATE INDEX "notification_rules_requiredPermissionId_idx" ON "notification_rules"("requiredPermissionId");
CREATE UNIQUE INDEX "user_notifications_userId_eventId_key" ON "user_notifications"("userId", "eventId");

-- AddForeignKey
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_logId_fkey" FOREIGN KEY ("logId") REFERENCES "order_status_logs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_requiredPermissionId_fkey" FOREIGN KEY ("requiredPermissionId") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "notification_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed default rules so deploy environments do not depend on running prisma db seed.
INSERT INTO "notification_rules" (
    "eventCode",
    "audienceType",
    "requiredPermissionId",
    "enabled",
    "excludeActor",
    "updatedAt"
)
SELECT
    defaults."eventCode",
    defaults."audienceType"::"NotificationAudienceType",
    permissions."id",
    defaults."enabled",
    true,
    CURRENT_TIMESTAMP
FROM (VALUES
    ('order.created', 'ALL_ACTIVE_USERS', 'order:update:infor', true),
    ('order.basic_info.updated', 'ALL_ACTIVE_USERS', 'order:view:detail', false),
    ('order.status.created', 'ALL_ACTIVE_USERS', 'order:view:detail', false),
    ('order.status.no_stock', 'ALL_ACTIVE_USERS', 'order:update:infor', true),
    ('order.status.preparing', 'ALL_ACTIVE_USERS', 'order:view:detail', false),
    ('order.status.prepared', 'ALL_ACTIVE_USERS', 'order:view:detail', false),
    ('order.status.delivering', 'ORDER_CREATOR', 'order:view:detail', false),
    ('order.status.delivered', 'ORDER_CREATOR', 'order:view:detail', true),
    ('order.status.cancelled', 'ORDER_CREATOR', 'order:view:detail', false),
    ('order.delivery_info.updated', 'CURRENT_DELIVERY_PERSON', 'order:view:detail', true),
    ('order.delivery_person.assigned', 'ALL_ACTIVE_USERS', 'order:update:infor', true),
    ('order.delivery_person.assigned', 'NEW_DELIVERY_PERSON', 'order:view:detail', true),
    ('order.delivery_person.unassigned', 'ALL_ACTIVE_USERS', 'order:update:infor', true),
    ('order.delivery_person.unassigned', 'OLD_DELIVERY_PERSON', 'order:view:detail', true),
    ('order.delivery_person.reassigned', 'ALL_ACTIVE_USERS', 'order:update:infor', true),
    ('order.delivery_person.reassigned', 'OLD_DELIVERY_PERSON', 'order:view:detail', true),
    ('order.delivery_person.reassigned', 'NEW_DELIVERY_PERSON', 'order:view:detail', true),
    ('order.payment.await_approval', 'ALL_ACTIVE_USERS', 'payment:approve', true),
    ('order.payment.paid', 'ALL_ACTIVE_USERS', 'payment:approve', true),
    ('order.payment.paid', 'ORDER_CREATOR', 'order:view:detail', true),
    ('order.payment.cash', 'ALL_ACTIVE_USERS', 'payment:approve', true),
    ('order.payment.pay_later', 'ALL_ACTIVE_USERS', 'payment:view', false),
    ('order.payment.not_confirmed', 'ALL_ACTIVE_USERS', 'payment:view', false),
    ('order.payment.debt', 'ALL_ACTIVE_USERS', 'payment:view', false),
    ('order.deleted', 'ALL_ACTIVE_USERS', 'order:update:infor', true)
) AS defaults("eventCode", "audienceType", "permissionCode", "enabled")
JOIN "permissions" AS permissions
    ON permissions."code" = defaults."permissionCode";
