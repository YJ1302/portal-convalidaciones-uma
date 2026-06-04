-- DropForeignKey
ALTER TABLE "RequestEquivalency" DROP CONSTRAINT "RequestEquivalency_chosenByUserId_fkey";

-- DropForeignKey
ALTER TABLE "RequestEquivalency" DROP CONSTRAINT "RequestEquivalency_externalDocumentId_fkey";

-- DropForeignKey
ALTER TABLE "RequestEquivalency" DROP CONSTRAINT "RequestEquivalency_umaSyllabusId_fkey";

-- AlterTable
ALTER TABLE "ConvalidationRequest" ALTER COLUMN "status" SET DEFAULT 'CREATED';

-- AlterTable
ALTER TABLE "RequestDocument" ALTER COLUMN "originalName" DROP DEFAULT,
ALTER COLUMN "mimeType" DROP DEFAULT,
ALTER COLUMN "sizeBytes" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Template" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AddForeignKey
ALTER TABLE "RequestEquivalency" ADD CONSTRAINT "RequestEquivalency_umaSyllabusId_fkey" FOREIGN KEY ("umaSyllabusId") REFERENCES "UmaSyllabus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestEquivalency" ADD CONSTRAINT "RequestEquivalency_chosenByUserId_fkey" FOREIGN KEY ("chosenByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestEquivalency" ADD CONSTRAINT "RequestEquivalency_externalDocumentId_fkey" FOREIGN KEY ("externalDocumentId") REFERENCES "RequestDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
