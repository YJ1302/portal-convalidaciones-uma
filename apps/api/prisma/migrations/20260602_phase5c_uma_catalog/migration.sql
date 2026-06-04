CREATE TABLE "UmaSyllabus" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "filePath" TEXT NOT NULL,
  "originalName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'LOCAL_FOLDER',
  "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "extractedText" TEXT NOT NULL DEFAULT '',
  "extractedJson" JSONB NOT NULL DEFAULT '{}',
  "hash" TEXT NOT NULL UNIQUE,
  "program" TEXT,
  "semester" TEXT
);
CREATE TABLE "RequestEquivalency" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "requestId" TEXT NOT NULL,
  "externalDocumentId" TEXT NOT NULL,
  "umaSyllabusId" TEXT NOT NULL,
  "score" DOUBLE PRECISION NOT NULL,
  "chosenByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RequestEquivalency_umaSyllabusId_fkey" FOREIGN KEY ("umaSyllabusId") REFERENCES "UmaSyllabus"("id"),
  CONSTRAINT "RequestEquivalency_chosenByUserId_fkey" FOREIGN KEY ("chosenByUserId") REFERENCES "User"("id"),
  CONSTRAINT "RequestEquivalency_externalDocumentId_fkey" FOREIGN KEY ("externalDocumentId") REFERENCES "RequestDocument"("id")
);