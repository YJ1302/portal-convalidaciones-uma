import { Router } from "express";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { scoreCandidates, llmEnrichExtraction } from "../lib/convalidationScore.js";

export const convalidationRouter = Router();

// POST /requests/:id/convalidation/analyze  (EP / ADMIN)
convalidationRouter.post("/requests/:id/convalidation/analyze", requireAuth, async (req, res, next) => {
  try {
    const userRole = req.session.userRole;
    if (!["EP", "ADMIN"].includes(userRole!)) {
      res.status(403).json({ ok: false, error: "Only EP or ADMIN can run convalidation analysis" });
      return;
    }

    const request = await prisma.convalidationRequest.findUnique({
      where: { id: req.params.id },
      include: {
        documents: {
          // Hard filter: ONLY verified SILABOS — never analyze certs, IDs, payment proofs, etc.
          where: {
            docType: { in: ["SILABOS", "SILABO"] },
            verifiedForMatching: true,
          },
          include: { extractions: true },
        },
      },
    });
    if (!request) { res.status(404).json({ ok: false, error: "Not found" }); return; }

    if (!request.documents.length) {
      res.status(422).json({
        ok: false,
        error: "No verified SILABOS found. Verify at least one syllabus document before analyzing.",
      });
      return;
    }

    const silabosDocs = request.documents;
    const usingUnverified = false; // hard filter guarantees all docs are verified

    const allSuggestions = [];

    for (const doc of silabosDocs) {
      const ext = doc.extractions[0];
      if (!ext) {
        allSuggestions.push({ externalDocumentId: doc.id, error: "No extraction. Run /documents/:id/extract first." });
        continue;
      }

      // Enrich extraction if sparse
      const extJson = ext.extractedJson as Record<string, unknown>;
      if (!extJson.courseName) {
        await llmEnrichExtraction(doc.id, ext.extractedText);
      }

      const topK = Number(req.body.topK ?? 10);
      const scored = await scoreCandidates(doc.id, topK);

      // Upsert suggestions in DB
      for (const s of scored) {
        await prisma.convalidationSuggestion.upsert({
          where: {
            requestId_externalDocumentId_umaSyllabusId: {
              requestId: request.id,
              externalDocumentId: doc.id,
              umaSyllabusId: s.umaSyllabusId,
            },
          },
          update: { score: s.score, payloadJson: s as unknown as object, updatedAt: new Date() },
          create: {
            requestId: request.id,
            externalDocumentId: doc.id,
            umaSyllabusId: s.umaSyllabusId,
            score: s.score,
            payloadJson: s as unknown as object,
          },
        });
      }

      allSuggestions.push({
        externalDocumentId: doc.id,
        originalName: doc.originalName,
        externalCourseName: extJson.courseName,
        externalCredits: extJson.credits,
        externalHours: extJson.hours,
        suggestions: scored.map((s) => ({
          umaSyllabusId: s.umaSyllabusId,
          umaSyllabusName: s.umaSyllabusName,
          program: s.program,
          semester: s.semester,
          score: s.score,
          nameSimilarity: s.nameSimilarity,
          lowNameConfidence: s.lowNameConfidence,
          reasons: s.reasons,
          matchedTopics: s.matchedTopics,
          missingTopics: s.missingTopics,
          externalCredits: s.externalJson.credits,
          umaCredits: s.umaJson.credits,
        })),
      });
    }

    res.json({ ok: true, results: allSuggestions, usingUnverified });
  } catch (err) { next(err); }
});

// GET /requests/:id/convalidation/suggestions (get stored results)
convalidationRouter.get("/requests/:id/convalidation/suggestions", requireAuth, async (req, res, next) => {
  try {
    const suggestions = await prisma.convalidationSuggestion.findMany({
      where: { requestId: req.params.id },
      orderBy: [{ externalDocumentId: "asc" }, { score: "desc" }],
      include: {
        umaSyllabus: { select: { originalName: true, program: true, semester: true, extractedJson: true } },
        externalDocument: { select: { originalName: true, docType: true } },
      },
    });
    res.json({ ok: true, suggestions });
  } catch (err) { next(err); }
});
