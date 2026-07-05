-- AlterTable
ALTER TABLE "order_status_logs" ADD COLUMN     "newDeliveryAddress" TEXT,
ADD COLUMN     "newDeliveryPersonId" INTEGER,
ADD COLUMN     "newDispatchNote" TEXT,
ADD COLUMN     "newVehicleInfo" TEXT,
ADD COLUMN     "oldDeliveryAddress" TEXT,
ADD COLUMN     "oldDeliveryPersonId" INTEGER,
ADD COLUMN     "oldDispatchNote" TEXT,
ADD COLUMN     "oldVehicleInfo" TEXT;

-- AddForeignKey
ALTER TABLE "order_status_logs" ADD CONSTRAINT "order_status_logs_oldDeliveryPersonId_fkey" FOREIGN KEY ("oldDeliveryPersonId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_logs" ADD CONSTRAINT "order_status_logs_newDeliveryPersonId_fkey" FOREIGN KEY ("newDeliveryPersonId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
