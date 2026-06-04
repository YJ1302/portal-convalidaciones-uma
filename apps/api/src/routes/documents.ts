import { Router } from "express";
import path from "path";
import fs from "fs";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { upload, UPLOAD_ROOT } from "../middleware/upload.js";
import { getMissingDocs } from "../lib/docRules.js";
import { isStaffAuthed, publicTokenTrackingCode } from "../lib/requestAccess.js";
import { scheduleExtraction } from "../lib/runExtraction.js";
import { getBoss, JOB_DOC_EXTRACT, JOB_CONVALIDATION_ANALYZE } from "../jobs/boss.js";
import type { RequestType } from "@prisma/client";

/** Enqueue DOC_EXTRACT via pg-boss; fall back to fire-and-forget if boss unavailable */
async function enqueueExtract(documentId: string, requestId: string, filePath: string, mimeType: string, docType?: string) {
  try {
    await getBoss().send(JOB_DOC_EXTRACT, { documentId, requestId, filePath, mimeType, docType });
  } catch {
    scheduleExtraction(documentId, requestId, filePath, mimeType, docType);
  }
}

export const documentsRouter = Router();

// Staff upload
documentsRouter.post(
  "/requests/:id/documents",
  requireAuth,
  upload.single("file"),
  async (req, res, next) => {
    try {
      const { docType } = req.body as { docType?: string };
      if (!docType || !req.file) {
        res.status(400).json({ ok: false, error: "docType and file required" });
        return;
      }
      const request = await prisma.convalidationRequest.findUnique({ where: { id: req.params.id } });
      if (!request) { res.status(404).json({ ok: false, error: "Not found" }); return; }

      const doc = await prisma.requestDocument.create({
        data: {
          requestId: request.id,
          docType,
          filePath: req.file.path,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          uploadedByUserId: req.session.userId!,
        },
      });
      enqueueExtract(doc.id, request.id, req.file.path, req.file.mimetype, docType).catch(() => {});
      res.status(201).json({ ok: true, document: doc });
    } catch (err) { next(err); }
  },
);

// Staff list documents for a request (includes extractions)
documentsRouter.get("/requests/:id/documents", requireAuth, async (req, res, next) => {
  try {
    const request = await prisma.convalidationRequest.findUnique({
      where: { id: req.params.id },
      include: {
        documents: {
          orderBy: { createdAt: "asc" },
          include: { extractions: { select: { id: true, extractedText: true, extractedJson: true, createdAt: true } } },
        },
      },
    });
    if (!request) { res.status(404).json({ ok: false, error: "Not found" }); return; }

    const uploadedDocTypes = request.documents.map((d) => d.docType);
    const missing = getMissingDocs(request.requestType as RequestType, request.status, uploadedDocTypes);

    res.json({
      ok: true,
      documents: request.documents,
      missingRequired: missing.map((m) => ({ docType: m.docType, label: m.label })),
    });
  } catch (err) { next(err); }
});

// Manual re-extract (staff)
documentsRouter.post("/documents/:docId/extract", requireAuth, async (req, res, next) => {
  try {
    const doc = await prisma.requestDocument.findUnique({ where: { id: req.params.docId } });
    if (!doc) { res.status(404).json({ ok: false, error: "Not found" }); return; }
    enqueueExtract(doc.id, doc.requestId, doc.filePath, doc.mimeType, doc.docType).catch(() => {});
    res.json({ ok: true, message: "Extraction queued" });
  } catch (err) { next(err); }
});

// Mark document as verified for convalidation matching (staff only)
// → also triggers automatic CONVALIDATION_ANALYZE job
documentsRouter.post("/documents/:docId/verify", requireAuth, async (req, res, next) => {
  try {
    const doc = await prisma.requestDocument.update({
      where: { id: req.params.docId },
      data: { verifiedForMatching: true },
      select: { id: true, requestId: true, verifiedForMatching: true },
    });

    // Auto-trigger analysis in the background
    getBoss()
      .send(JOB_CONVALIDATION_ANALYZE, { requestId: doc.requestId, docId: doc.id })
      .catch((e) => console.error("[verify] failed to enqueue analyze:", e.message));

    res.json({ ok: true, document: doc });
  } catch (err) { next(err); }
});

// Download — staff or valid public token for that request
documentsRouter.get("/documents/:docId/download", async (req, res, next) => {
  try {
    const doc = await prisma.requestDocument.findUnique({ where: { id: req.params.docId } });
    if (!doc) { res.status(404).json({ ok: false, error: "Not found" }); return; }

    // Auth check
    const staff = isStaffAuthed(req);
    const pubTc = publicTokenTrackingCode(req);
    if (!staff && !pubTc) { res.status(401).json({ ok: false, error: "Unauthorized" }); return; }

    if (pubTc) {
      const request = await prisma.convalidationRequest.findUnique({ where: { id: doc.requestId } });
      if (!request || request.trackingCode !== pubTc) {
        res.status(403).json({ ok: false, error: "Forbidden" }); return;
      }
    }

    if (!fs.existsSync(doc.filePath)) { res.status(404).json({ ok: false, error: "File missing on disk" }); return; }

    res.setHeader("Content-Type", doc.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(doc.originalName)}"`);
    fs.createReadStream(doc.filePath).pipe(res);
  } catch (err) { next(err); }
});
