-- AlterTable: document quality & verification metadata
ALTER TABLE "RequestDocument"
  ADD COLUMN "fetchFinalUrl"       TEXT,
  ADD COLUMN "isOfficial"          BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "qualityLabel"        TEXT,
  ADD COLUMN "verifiedForMatching" BOOLEAN NOT NULL DEFAULT false;
