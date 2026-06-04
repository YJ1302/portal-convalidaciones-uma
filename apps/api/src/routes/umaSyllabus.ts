import { Router } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { nanoid } from "nanoid";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { requireRole } from "../middleware/auth.js";
import { extractDocument } from "../lib/extractor.js";
import { syllabusScore } from "../lib/tfidf.js";
import { UPLOAD_ROOT } from "../middleware/upload.js";

export const umaSyllabusRouter = Router();

const CATALOG_DIR = path.join(UPLOAD_ROOT, "uma_syllabus");
const ALLOWED_EXT = new Set([".pdf", ".doc", ".docx"]);
const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function fileHash(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function* walkSync(dir: string): Generator<string> {
  let entries: string[];
  try { entries = fs.readdirSync(dir); } catch { return; }
  for (const name of entries) {
    const full = path.join(dir, name);
    let stat: fs.Stats;
    try { stat = fs.statSync(full); } catch { continue; }
    if (stat.isDirectory()) yield* walkSync(full);
    else if (ALLOWED_EXT.has(path.extname(name).toLowerCase())) yield full;
  }
}

/** Extract program/semester from path structure:
 *  …/<person> - SILABUS…/<semester>/<PROGRAM>/<cycle>/file.pdf
 */
function parseMeta(filePath: string): { program: string | null; semester: string | null } {
  const parts = filePath.replace(/\\/g, "/").split("/");
  // find the index of the semester part (matches YYYY-N or YYYY-NN pattern)
  const semIdx = parts.findIndex((p) => /^\d{4}-\d/.test(p));
  const semester = semIdx !== -1 ? parts[semIdx] : null;
  const program = semIdx !== -1 && parts[semIdx + 1] ? parts[semIdx + 1] : null;
  return { program, semester };
}

// ── POST /admin/uma-syllabus/import ───────────────────────────────────────────
umaSyllabusRouter.post("/admin/uma-syllabus/import", requireRole(["ADMIN"]), async (req, res, next) => {
  try {
    const { directoryPath, limit = 100, offset = 0 } = req.body as {
      directoryPath?: string; limit?: number; offset?: number;
    };
    const dir = directoryPath ?? process.env.UMA_SYLLABUS_DEFAULT_DIR;
    if (!dir) { res.status(400).json({ ok: false, error: "directoryPath required (or set UMA_SYLLABUS_DEFAULT_DIR)" }); return; }
    if (!fs.existsSync(dir)) { res.status(400).json({ ok: false, error: `Directory not found: ${dir}` }); return; }

    fs.mkdirSync(CATALOG_DIR, { recursive: true });

    // Collect file list then page
    const allFiles = [...walkSync(dir)];
    const totalFound = allFiles.length;
    const batch = allFiles.slice(offset, offset + limit);

    let importedCount = 0, skippedCount = 0;
    const errors: string[] = [];

    for (const srcPath of batch) {
      try {
        const buf = fs.readFileSync(srcPath);
        const hash = fileHash(buf);

        const exists = await prisma.umaSyllabus.findUnique({ where: { hash } });
        if (exists) { skippedCount++; continue; }

        const ext = path.extname(srcPath).toLowerCase();
        const mimeType = MIME[ext] ?? "application/octet-stream";
        const originalName = path.basename(srcPath);
        const savedName = `${nanoid(10)}${ext}`;
        const destPath = path.join(CATALOG_DIR, savedName);
        fs.writeFileSync(destPath, buf);

        const { extractedText, extractedJson } = await extractDocument(destPath, mimeType);
        const { program, semester } = parseMeta(srcPath);

        await prisma.umaSyllabus.create({
          data: {
            filePath: destPath,
            originalName,
            mimeType,
            sizeBytes: buf.length,
            extractedText: extractedText.slice(0, 200_000),
            extractedJson,
            hash,
            program,
            semester,
          },
        });
        importedCount++;
      } catch (e) {
        errors.push(`${path.basename(srcPath)}: ${(e as Error).message}`);
      }
    }

    res.json({
      ok: true,
      importedCount,
      skippedCount,
      totalFound,
      hasMore: offset + limit < totalFound,
      nextOffset: offset + limit,
      errors: errors.slice(0, 20),
    });
  } catch (err) { next(err); }
});

// ── GET /admin/uma-syllabus ───────────────────────────────────────────────────
umaSyllabusRouter.get("/admin/uma-syllabus", requireRole(["ADMIN", "EP"]), async (req, res, next) => {
  try {
    const page = Number(req.query.page ?? 1);
    const pageSize = Number(req.query.pageSize ?? 50);
    const q = req.query.q as string | undefined;

    const where = q ? {
      OR: [
        { originalName: { contains: q, mode: "insensitive" as const } },
        { program: { contains: q, mode: "insensitive" as const } },
      ],
    } : {};

    const [total, rows] = await Promise.all([
      prisma.umaSyllabus.count({ where }),
      prisma.umaSyllabus.findMany({
        where, skip: (page - 1) * pageSize, take: pageSize,
        orderBy: { importedAt: "desc" },
        select: { id: true, originalName: true, program: true, semester: true, sizeBytes: true, importedAt: true, extractedJson: true },
      }),
    ]);
    res.json({ ok: true, total, page, pageSize, rows });
  } catch (err) { next(err); }
});

// ── DELETE /admin/uma-syllabus/:id ────────────────────────────────────────────
umaSyllabusRouter.delete("/admin/uma-syllabus/:id", requireRole(["ADMIN"]), async (req, res, next) => {
  try {
    const syl = await prisma.umaSyllabus.findUnique({ where: { id: req.params.id } });
    if (!syl) { res.status(404).json({ ok: false, error: "Not found" }); return; }
    if (fs.existsSync(syl.filePath)) fs.unlinkSync(syl.filePath);
    await prisma.requestEquivalency.deleteMany({ where: { umaSyllabusId: req.params.id } });
    await prisma.umaSyllabus.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── POST /requests/:requestId/match/uma-syllabus ──────────────────────────────
umaSyllabusRouter.post("/requests/:requestId/match/uma-syllabus", requireAuth, async (req, res, next) => {
  try {
    const { documentId } = req.body as { documentId?: string };
    if (!documentId) { res.status(400).json({ ok: false, error: "documentId required" }); return; }

    // Load external document extraction
    const extraction = await prisma.documentExtraction.findUnique({ where: { documentId } });
    if (!extraction) {
      res.status(422).json({ ok: false, error: "No extraction found for this document. Try POST /documents/:id/extract first." });
      return;
    }

    const queryText = extraction.extractedText;
    const queryJson = extraction.extractedJson as Record<string, unknown>;

    // Load UMA catalog (paginated to avoid OOM on 6K+ records)
    // Score in JS then sort — for large catalogs a DB full-text index is better
    const BATCH = 500;
    let offset = 0;
    const scored: Array<{ id: string; score: number; extractedJson: Record<string, unknown> }> = [];

    while (true) {
      const rows = await prisma.umaSyllabus.findMany({
        skip: offset, take: BATCH,
        select: { id: true, extractedText: true, extractedJson: true },
        where: { extractedText: { not: "" } },
      });
      if (rows.length === 0) break;
      for (const row of rows) {
        const score = syllabusScore(queryText, queryJson, row.extractedText, row.extractedJson as Record<string, unknown>);
        if (score > 0.01) scored.push({ id: row.id, score, extractedJson: row.extractedJson as Record<string, unknown> });
      }
      offset += BATCH;
      if (rows.length < BATCH) break;
    }

    scored.sort((a, b) => b.score - a.score);
    const top10 = scored.slice(0, 10);

    // Fetch full metadata for top 10
    const ids = top10.map((r) => r.id);
    const details = await prisma.umaSyllabus.findMany({
      where: { id: { in: ids } },
      select: { id: true, originalName: true, program: true, semester: true, sizeBytes: true, extractedJson: true },
    });
    const detailMap = new Map(details.map((d) => [d.id, d]));

    const results = top10.map((r) => {
      const d = detailMap.get(r.id);
      const ej = (d?.extractedJson ?? {}) as Record<string, unknown>;
      return {
        umaSyllabusId: r.id,
        score: Math.round(r.score * 1000) / 1000,
        originalName: d?.originalName,
        program: d?.program,
        semester: d?.semester,
        courseName: ej.courseName,
        courseCode: ej.courseCode,
        credits: ej.credits,
        hours: ej.hours,
      };
    });

    res.json({ ok: true, results });
  } catch (err) { next(err); }
});

// ── POST /requests/:requestId/equivalency ─────────────────────────────────────
umaSyllabusRouter.post("/requests/:requestId/equivalency", requireAuth, async (req, res, next) => {
  try {
    const { externalDocumentId, umaSyllabusId, score } = req.body as {
      externalDocumentId: string; umaSyllabusId: string; score: number;
    };
    if (!externalDocumentId || !umaSyllabusId) {
      res.status(400).json({ ok: false, error: "externalDocumentId and umaSyllabusId required" }); return;
    }
    const eq = await prisma.requestEquivalency.create({
      data: {
        requestId: req.params.requestId,
        externalDocumentId,
        umaSyllabusId,
        score: score ?? 0,
        chosenByUserId: req.session.userId!,
      },
      include: { umaSyllabus: { select: { originalName: true, program: true, extractedJson: true } } },
    });
    res.status(201).json({ ok: true, equivalency: eq });
  } catch (err) { next(err); }
});

// ── GET /requests/:requestId/equivalency ──────────────────────────────────────
umaSyllabusRouter.get("/requests/:requestId/equivalency", requireAuth, async (req, res, next) => {
  try {
    const eqs = await prisma.requestEquivalency.findMany({
      where: { requestId: req.params.requestId },
      include: {
        umaSyllabus: { select: { originalName: true, program: true, semester: true, extractedJson: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json({ ok: true, equivalencies: eqs });
  } catch (err) { next(err); }
});
