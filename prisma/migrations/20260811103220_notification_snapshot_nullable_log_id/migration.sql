-- DropForeignKey
ALTER TABLE "user_notifications" DROP CONSTRAINT "user_notifications_logId_fkey";

-- AlterTable
ALTER TABLE "user_notifications" ADD COLUMN     "snapshotActorName" TEXT,
ADD COLUMN     "snapshotOrderCode" TEXT,
ADD COLUMN     "snapshotType" "TypeNotification",
ALTER COLUMN "logId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "user_notifications_userId_id_idx" ON "user_notifications"("userId", "id" DESC);

-- AddForeignKey
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_logId_fkey" FOREIGN KEY ("logId") REFERENCES "order_status_logs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
