-- Create ConvalidationSuggestion with Prisma-standard constraint/index names
-- (avoids the rename that was in 20260603222201_pnpm_prisma_seed)
CREATE TABLE "ConvalidationSuggestion" (
  "id"                 TEXT            NOT NULL,
  "requestId"          TEXT            NOT NULL,
  "externalDocumentId" TEXT            NOT NULL,
  "umaSyllabusId"      TEXT            NOT NULL,
  "score"              DOUBLE PRECISION NOT NULL,
  "payloadJson"        JSONB           NOT NULL,
  "createdAt"          TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ConvalidationSuggestion_pkey"
    PRIMARY KEY ("id"),
  CONSTRAINT "ConvalidationSuggestion_umaSyllabusId_fkey"
    FOREIGN KEY ("umaSyllabusId") REFERENCES "UmaSyllabus"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConvalidationSuggestion_externalDocumentId_fkey"
    FOREIGN KEY ("externalDocumentId") REFERENCES "RequestDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Prisma-standard unique index name (matches @@unique in schema.prisma)
CREATE UNIQUE INDEX "ConvalidationSuggestion_requestId_externalDocumentId_umaSyl_key"
  ON "ConvalidationSuggestion"("requestId", "externalDocumentId", "umaSyllabusId");
