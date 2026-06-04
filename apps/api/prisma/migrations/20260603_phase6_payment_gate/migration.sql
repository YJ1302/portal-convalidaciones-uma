-- AlterTable: add paymentPendingAt to track when PAYMENT_PENDING state began
ALTER TABLE "ConvalidationRequest" ADD COLUMN "paymentPendingAt" TIMESTAMP(3);
