CREATE TABLE "EmbeddingChunk" (
  "id"            TEXT        NOT NULL PRIMARY KEY,
  "umaSyllabusId" TEXT        NOT NULL,
  "chunkIndex"    INTEGER     NOT NULL,
  "chunkText"     TEXT        NOT NULL,
  "embedding"     vector(768),
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmbeddingChunk_umaSyllabusId_fkey"
    FOREIGN KEY ("umaSyllabusId") REFERENCES "UmaSyllabus"("id") ON DELETE CASCADE
);
CREATE INDEX ON "EmbeddingChunk" ("umaSyllabusId");
CREATE INDEX ON "EmbeddingChunk" USING ivfflat (embedding vector_cosine_ops) WITH (lists = 50);