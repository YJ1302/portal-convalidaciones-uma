import { Router } from "express";
import path from "path";
import fs from "fs";
import { nanoid } from "nanoid";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { isSafeUrl } from "../lib/ssrf.js";
import { searchSyllabus, fetchSyllabusContent, decodeDdgUrl, isOfficialDomain, normDomain } from "../lib/syllabusSearch.js";
import { scheduleExtraction } from "../lib/runExtraction.js";
import { getBoss, startBoss, JOB_DOC_EXTRACT, JOB_EXT_SYLLABUS_COLLECT } from "../jobs/boss.js";

async function enqueueExtract(documentId: string, requestId: string, filePath: string, mimeType: string, docType?: string) {
  try {
    await getBoss().send(JOB_DOC_EXTRACT, { documentId, requestId, filePath, mimeType, docType });
  } catch {
    scheduleExtraction(documentId, requestId, filePath, mimeType, docType);
  }
}
import { publicTokenTrackingCode } from "../lib/requestAccess.js";
import { UPLOAD_ROOT } from "../middleware/upload.js";

export const syllabusRouter = Router();

// ── search (staff or authenticated public) ───────────────────────────────────
async function handleSearch(req: import("express").Request, res: import("express").Response, next: import("express").NextFunction) {
  try {
    const { universityName, courseName, program, year, officialDomain } = req.body as Record<string, string>;
    if (!universityName || !courseName) {
      res.status(400).json({ ok: false, error: "universityName and courseName required" }); return;
    }
    const results = await searchSyllabus({ universityName, courseName, program, year, officialDomain });
    res.json({ ok: true, results });
  } catch (err) { next(err); }
}

syllabusRouter.post("/syllabus/search", requireAuth, handleSearch);

syllabusRouter.post("/public/syllabus/search", async (req, res, next) => {
  const tc = publicTokenTrackingCode(req);
  if (!tc) { res.status(401).json({ ok: false, error: "Unauthorized" }); return; }
  return handleSearch(req as any, res, next);
});

// ── attach (staff) ───────────────────────────────────────────────────────────
syllabusRouter.post("/syllabus/attach", requireAuth, async (req, res, next) => {
  try {
    const { requestId, url, docType = "SILABOS", originalName, officialDomain } = req.body as {
      requestId: string; url: string; docType?: string; originalName?: string; officialDomain?: string;
    };
    if (!requestId || !url) { res.status(400).json({ ok: false, error: "requestId and url required" }); return; }

    const cleanUrl = decodeDdgUrl(url);
    const safe = isSafeUrl(cleanUrl);
    if (!safe.ok) { res.status(422).json({ ok: false, error: `SSRF blocked: ${safe.reason}` }); return; }

    const request = await prisma.convalidationRequest.findUnique({ where: { id: requestId } });
    if (!request) { res.status(404).json({ ok: false, error: "Request not found" }); return; }

    const { buffer, mimeType, filename, fetchFinalUrl } = await fetchSyllabusContent(cleanUrl);

    // Enforce officialDomain: reject if final URL is from a different domain
    if (officialDomain) {
      const fetchedDomain = normDomain(fetchFinalUrl);
      if (!isOfficialDomain(fetchedDomain, officialDomain)) {
        res.status(422).json({
          ok: false,
          error: `Domain mismatch: expected ${officialDomain} but document came from ${fetchedDomain}`,
        });
        return;
      }
    }

    // Compute quality metadata
    const fetchedDomain = (() => { try { return new URL(fetchFinalUrl).hostname.replace(/^www\./, ""); } catch { return ""; } })();
    const official = officialDomain ? isOfficialDomain(fetchedDomain, officialDomain) : false;
    const isPdf = mimeType.includes("pdf") || mimeType.includes("word");
    const qualityLabel = official && isPdf ? "OFFICIAL_PDF"
      : official ? "OFFICIAL_PAGE"
      : isPdf ? "UNOFFICIAL_PDF"
      : "UNOFFICIAL_PAGE";

    const dir = path.join(UPLOAD_ROOT, requestId);
    fs.mkdirSync(dir, { recursive: true });
    const savedName = `${nanoid(10)}${path.extname(filename)}`;
    const filePath = path.join(dir, savedName);
    fs.writeFileSync(filePath, buffer);

    const doc = await prisma.requestDocument.create({
      data: {
        requestId,
        docType,
        filePath,
        originalName: originalName ?? filename,
        mimeType,
        sizeBytes: buffer.length,
        uploadedByUserId: req.session.userId!,
        sourceUrl: cleanUrl,
        discoveredAt: new Date(),
        fetchFinalUrl,
        isOfficial: official,
        qualityLabel,
      },
    });

    enqueueExtract(doc.id, requestId, filePath, mimeType, docType).catch(() => {});
    res.status(201).json({ ok: true, document: doc });
  } catch (err) { next(err); }
});

// ── Auto-collect external syllabus (agent) ───────────────────────────────────
syllabusRouter.post("/requests/:id/external-syllabus/collect", requireAuth, async (req, res, next) => {
  try {
    const { universityName, officialDomain, courseName, program, year } = req.body as {
      universityName?: string; officialDomain?: string;
      courseName?: string; program?: string; year?: string;
    };
    if (!universityName) {
      res.status(400).json({ ok: false, error: "universityName required" }); return;
    }

    const request = await prisma.convalidationRequest.findUnique({ where: { id: req.params.id } });
    if (!request) { res.status(404).json({ ok: false, error: "Request not found" }); return; }

    const boss = await startBoss();
    const jobId = await boss.send(JOB_EXT_SYLLABUS_COLLECT, {
      requestId: req.params.id,
      universityName,
      officialDomain: officialDomain || undefined,
      courseName: courseName || undefined,
      program: program || undefined,
      year: year || undefined,
      userId: req.session.userId,
    });

    console.log(`[syllabus] enqueued EXT_SYLLABUS_COLLECT  requestId=${req.params.id}  jobId=${jobId}  univ="${universityName}"`);
    res.status(202).json({ ok: true, jobId, message: "Collection started in background — refresh to see new documents" });
  } catch (err) { next(err); }
});

// ── attach (public — SUBSANACION + SILABOS only) ─────────────────────────────
syllabusRouter.post("/public/syllabus/attach", async (req, res, next) => {
  try {
    const tc = publicTokenTrackingCode(req);
    if (!tc) { res.status(401).json({ ok: false, error: "Unauthorized" }); return; }

    const { requestId, url, originalName } = req.body as { requestId: string; url: string; originalName?: string };
    if (!requestId || !url) { res.status(400).json({ ok: false, error: "requestId and url required" }); return; }

    const cleanUrl = decodeDdgUrl(url);
    const safe = isSafeUrl(cleanUrl);
    if (!safe.ok) { res.status(422).json({ ok: false, error: `SSRF blocked: ${safe.reason}` }); return; }

    const request = await prisma.convalidationRequest.findUnique({ where: { id: requestId } });
    if (!request || request.trackingCode !== tc) { res.status(403).json({ ok: false, error: "Forbidden" }); return; }
    if (request.status !== "SUBSANACION") { res.status(422).json({ ok: false, error: "Only allowed during SUBSANACION" }); return; }
    if (!request.requestedDocTypes.includes("SILABOS")) { res.status(422).json({ ok: false, error: "SILABOS not requested" }); return; }

    const { buffer, mimeType, filename, fetchFinalUrl } = await fetchSyllabusContent(cleanUrl);

    const dir = path.join(UPLOAD_ROOT, requestId);
    fs.mkdirSync(dir, { recursive: true });
    const savedName = `${nanoid(10)}${path.extname(filename)}`;
    const filePath = path.join(dir, savedName);
    fs.writeFileSync(filePath, buffer);

    const doc = await prisma.requestDocument.create({
      data: {
        requestId,
        docType: "SILABOS",
        filePath,
        originalName: originalName ?? filename,
        mimeType,
        sizeBytes: buffer.length,
        uploadedByPublic: true,
        sourceUrl: cleanUrl,
        discoveredAt: new Date(),
        fetchFinalUrl,
        qualityLabel: (mimeType.includes("pdf") || mimeType.includes("word")) ? "UNOFFICIAL_PDF" : "UNOFFICIAL_PAGE",
      },
    });

    enqueueExtract(doc.id, requestId, filePath, mimeType, "SILABOS").catch(() => {});
    res.status(201).json({ ok: true, document: doc });
  } catch (err) { next(err); }
});
