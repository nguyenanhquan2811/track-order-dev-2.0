-- CreateEnum
CREATE TYPE "TypeNotification" AS ENUM ('CREATE_ORDER', 'UPDATE_ORDER_BASIC_INFO', 'UPDATE_ORDER_STATUS', 'UPDATE_DELIVERY_PERSON', 'UPDATE_DELIVERY_INFO', 'UPDATE_PAYMENT_STATUS', 'DELETE_ORDER');

-- CreateTable
CREATE TABLE "user_notifications" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "logId" INTEGER NOT NULL,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_notifications_userId_isRead_idx" ON "user_notifications"("userId", "isRead");

-- CreateIndex
CREATE INDEX "user_notifications_userId_createdAt_idx" ON "user_notifications"("userId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "user_notifications_userId_logId_key" ON "user_notifications"("userId", "logId");

-- AddForeignKey
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_logId_fkey" FOREIGN KEY ("logId") REFERENCES "order_status_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
