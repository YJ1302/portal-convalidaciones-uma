import { Router } from "express";
import { prisma } from "../db.js";
import { upload } from "../middleware/upload.js";
import { publicTokenTrackingCode } from "../lib/requestAccess.js";
import { scheduleExtraction } from "../lib/runExtraction.js";

export const publicDocumentsRouter = Router();

// Public upload — only allowed during SUBSANACION
publicDocumentsRouter.post(
  "/public/requests/:id/documents",
  upload.single("file"),
  async (req, res, next) => {
    try {
      const tc = publicTokenTrackingCode(req);
      if (!tc) { res.status(401).json({ ok: false, error: "Unauthorized" }); return; }

      const request = await prisma.convalidationRequest.findUnique({ where: { id: req.params.id } });
      if (!request || request.trackingCode !== tc) {
        res.status(403).json({ ok: false, error: "Forbidden" }); return;
      }
      if (request.status !== "SUBSANACION") {
        res.status(422).json({ ok: false, error: "Uploads only allowed during SUBSANACION" }); return;
      }

      const { docType } = req.body as { docType?: string };
      if (!docType || !req.file) {
        res.status(400).json({ ok: false, error: "docType and file required" }); return;
      }
      if (!request.requestedDocTypes.includes(docType)) {
        res.status(422).json({ ok: false, error: `${docType} was not requested by EP` }); return;
      }

      const doc = await prisma.requestDocument.create({
        data: {
          requestId: request.id,
          docType,
          filePath: req.file.path,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          uploadedByPublic: true,
        },
      });
      scheduleExtraction(doc.id, request.id, req.file.path, req.file.mimetype);
      res.status(201).json({ ok: true, document: doc });
    } catch (err) { next(err); }
  },
);

// Public document list (limited)
publicDocumentsRouter.get("/public/requests/:id/documents", async (req, res, next) => {
  try {
    const tc = publicTokenTrackingCode(req);
    if (!tc) { res.status(401).json({ ok: false, error: "Unauthorized" }); return; }

    const request = await prisma.convalidationRequest.findUnique({
      where: { id: req.params.id },
      include: { documents: { orderBy: { createdAt: "asc" } } },
    });
    if (!request || request.trackingCode !== tc) {
      res.status(403).json({ ok: false, error: "Forbidden" }); return;
    }

    res.json({
      ok: true,
      requestedDocTypes: request.requestedDocTypes,
      subsanacionNote: request.subsanacionNote,
      documents: request.documents.map((d) => ({
        id: d.id,
        docType: d.docType,
        originalName: d.originalName,
        sizeBytes: d.sizeBytes,
        createdAt: d.createdAt,
      })),
    });
  } catch (err) { next(err); }
});
