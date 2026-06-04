ALTER TABLE "ConvalidationRequest" ADD COLUMN "slaDueAt" TIMESTAMP(3);
ALTER TABLE "ConvalidationRequest" ADD COLUMN "slaStage" TEXT;
ALTER TABLE "ConvalidationRequest" ADD COLUMN "slaBreached" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RequestEvent" ADD COLUMN "fromStatus" TEXT;
ALTER TABLE "RequestEvent" ADD COLUMN "toStatus" TEXT;
