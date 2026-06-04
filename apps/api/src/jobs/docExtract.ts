import type { Job, PgBoss } from "pg-boss";
import { prisma } from "../db.js";
import { extractDocument } from "../lib/extractor.js";
import { llmEnrichExtraction } from "../lib/convalidationScore.js";
import { JOB_DOC_EXTRACT } from "./boss.js";

export interface DocExtractData {
  documentId: string;
  requestId: string;
  filePath: string;
  mimeType: string;
  docType?: string;
}

export function registerDocExtract(boss: PgBoss): void {
  boss.work<DocExtractData>(JOB_DOC_EXTRACT, { localConcurrency: 5 }, async (jobs: Job<DocExtractData>[]) => {
    const job = jobs[0];
    if (!job) return;

    const { documentId, requestId, filePath, mimeType, docType } = job.data;
    console.log(`[DOC_EXTRACT] ▶ doc=${documentId}  type=${docType ?? "?"}`);

    try {
      const result = await extractDocument(filePath, mimeType);

      await prisma.documentExtraction.upsert({
        where: { documentId },
        update: { extractedText: result.extractedText, extractedJson: result.extractedJson },
        create: {
          documentId, requestId,
          extractedText: result.extractedText,
          extractedJson: result.extractedJson,
        },
      });

      const j = result.extractedJson as Record<string, unknown>;
      if (docType === "SILABOS" && result.extractedText.length > 500 && (j.credits == null || j.hours == null)) {
        await llmEnrichExtraction(documentId, result.extractedText).catch((e) =>
          console.error("[DOC_EXTRACT] ollama fallback failed for", documentId, e.message),
        );
      }

      console.log(`[DOC_EXTRACT] ✓ doc=${documentId}  credits=${j.credits ?? "?"}  hours=${j.hours ?? "?"}`);
    } catch (e) {
      console.error(`[DOC_EXTRACT] ✗ doc=${documentId}:`, (e as Error).message);
      throw e;
    }
  });
}
