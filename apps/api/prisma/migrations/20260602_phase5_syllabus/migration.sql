ALTER TABLE "RequestDocument" ADD COLUMN "sourceUrl" TEXT;
ALTER TABLE "RequestDocument" ADD COLUMN "discoveredAt" TIMESTAMP(3);
CREATE TABLE "DocumentExtraction" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "requestId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "extractedText" TEXT NOT NULL,
  "extractedJson" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentExtraction_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "RequestDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);