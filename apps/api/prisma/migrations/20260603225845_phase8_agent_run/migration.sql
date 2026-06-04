-- DropForeignKey
ALTER TABLE "EmbeddingChunk" DROP CONSTRAINT "EmbeddingChunk_umaSyllabusId_fkey";

-- DropIndex
DROP INDEX "EmbeddingChunk_embedding_idx";

-- AlterTable
ALTER TABLE "ConvalidationSuggestion" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AddForeignKey
ALTER TABLE "EmbeddingChunk" ADD CONSTRAINT "EmbeddingChunk_umaSyllabusId_fkey" FOREIGN KEY ("umaSyllabusId") REFERENCES "UmaSyllabus"("id") ON DELETE CASCADE ON UPDATE CASCADE;
