import type { Job, PgBoss } from "pg-boss";
import { prisma } from "../db.js";
import { scoreCandidates, llmEnrichExtraction } from "../lib/convalidationScore.js";
import { JOB_CONVALIDATION_ANALYZE } from "./boss.js";

export interface ConvalidationAnalyzeData {
  requestId: string;
  docId: string;
}

export function registerConvalidationAnalyze(boss: PgBoss): void {
  boss.work<ConvalidationAnalyzeData>(JOB_CONVALIDATION_ANALYZE, { localConcurrency: 2 }, async (jobs: Job<ConvalidationAnalyzeData>[]) => {
    const job = jobs[0];
    if (!job) return;

    const { requestId, docId } = job.data;
    console.log(`[CONVALIDATION_ANALYZE] ▶ request=${requestId}  doc=${docId}`);

    try {
      const extraction = await prisma.documentExtraction.findUnique({ where: { documentId: docId } });
      if (!extraction) {
        console.warn(`[CONVALIDATION_ANALYZE] no extraction for doc=${docId}, skipping`);
        return;
      }

      const extJson = extraction.extractedJson as Record<string, unknown>;
      if (!extJson.courseName) {
        await llmEnrichExtraction(docId, extraction.extractedText).catch(() => {});
      }

      const scored = await scoreCandidates(docId, 10);

      for (const s of scored) {
        await prisma.convalidationSuggestion.upsert({
          where: {
            requestId_externalDocumentId_umaSyllabusId: {
              requestId, externalDocumentId: docId, umaSyllabusId: s.umaSyllabusId,
            },
          },
          update: { score: s.score, payloadJson: s as unknown as object, updatedAt: new Date() },
          create: {
            requestId, externalDocumentId: docId, umaSyllabusId: s.umaSyllabusId,
            score: s.score, payloadJson: s as unknown as object,
          },
        });
      }

      console.log(`[CONVALIDATION_ANALYZE] ✓ request=${requestId}  doc=${docId}  suggestions=${scored.length}`);
    } catch (e) {
      console.error(`[CONVALIDATION_ANALYZE] ✗ request=${requestId}  doc=${docId}:`, (e as Error).message);
      throw e;
    }
  });
}
