/*
  Warnings:

  - The values [NORMAL] on the enum `OrderType` will be removed. If these variants are still used in the database, this will fail.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "OrderType_new" AS ENUM ('NORMAL4', 'NORMAL6', 'NORMAL8', 'URGENT');
ALTER TABLE "public"."orders" ALTER COLUMN "orderType" DROP DEFAULT;
ALTER TABLE "orders" ALTER COLUMN "orderType" TYPE "OrderType_new" USING ("orderType"::text::"OrderType_new");
ALTER TYPE "OrderType" RENAME TO "OrderType_old";
ALTER TYPE "OrderType_new" RENAME TO "OrderType";
DROP TYPE "public"."OrderType_old";
ALTER TABLE "orders" ALTER COLUMN "orderType" SET DEFAULT 'NORMAL4';
COMMIT;

-- AlterTable
ALTER TABLE "orders" ALTER COLUMN "orderType" SET DEFAULT 'NORMAL4';
