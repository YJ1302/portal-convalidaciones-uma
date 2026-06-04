import { prisma } from "../db.js";
import { extractDocument } from "./extractor.js";

/**
 * Fire-and-forget extraction after a document is created.
 * When docType === "SILABOS" and regex extraction is sparse (missing credits or hours),
 * a single Ollama pass fills in the gaps — keeping token usage minimal.
 */
export function scheduleExtraction(
  documentId: string,
  requestId: string,
  filePath: string,
  mimeType: string,
  docType?: string,
) {
  extractDocument(filePath, mimeType)
    .then(async (result) => {
      await prisma.documentExtraction.upsert({
        where: { documentId },
        update: { extractedText: result.extractedText, extractedJson: result.extractedJson },
        create: { documentId, requestId, extractedText: result.extractedText, extractedJson: result.extractedJson },
      });
      // Ollama fallback: only for SILABOS when regex missed credits or hours AND text is substantial
      const j = result.extractedJson as Record<string, unknown>;
      if (
        docType === "SILABOS" &&
        result.extractedText.length > 500 &&
        (j.credits == null || j.hours == null)
      ) {
        const { llmEnrichExtraction } = await import("./convalidationScore.js");
        llmEnrichExtraction(documentId, result.extractedText).catch((e) =>
          console.error("[extraction] ollama fallback failed for", documentId, e.message),
        );
      }
    })
    .catch((e) => console.error("[extraction] failed for", documentId, e.message));
}
