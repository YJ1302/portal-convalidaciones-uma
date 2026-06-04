import type { Job, PgBoss } from "pg-boss";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { nanoid } from "nanoid";
import { prisma } from "../db.js";
import { extractDocument } from "../lib/extractor.js";
import { UPLOAD_ROOT } from "../middleware/upload.js";
import { getBoss, JOB_UMA_IMPORT, JOB_UMA_INDEX } from "./boss.js";

export interface UmaImportData {
  runId: string;
  offset: number;
  directoryPath?: string;
}

const BATCH = 50;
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

function parseMeta(filePath: string): { program: string | null; semester: string | null } {
  const parts = filePath.replace(/\\/g, "/").split("/");
  const semIdx = parts.findIndex((p) => /^\d{4}-\d/.test(p));
  const semester = semIdx !== -1 ? parts[semIdx] : null;
  const program = semIdx !== -1 && parts[semIdx + 1] ? parts[semIdx + 1] : null;
  return { program, semester };
}

export function registerUmaImport(boss: PgBoss): void {
  // pg-boss v12: handler receives Job<T>[] (array), localConcurrency replaces teamSize
  boss.work<UmaImportData>(JOB_UMA_IMPORT, { localConcurrency: 1 }, async (jobs: Job<UmaImportData>[]) => {
    const job = jobs[0];
    if (!job) return;

    const { runId, offset, directoryPath } = job.data;
    console.log(`[UMA_IMPORT] ▶ start  runId=${runId}  offset=${offset}  path=${directoryPath ?? "(from env)"}`);

    try {
      // Check for stop signal
      const run = await prisma.agentRun.findUnique({ where: { id: runId } });
      if (!run || run.status === "STOPPED") {
        console.log(`[UMA_IMPORT] ⏹ stopped  runId=${runId}`);
        return;
      }

      const dir = directoryPath ?? process.env.UMA_SYLLABUS_DEFAULT_DIR;
      if (!dir || !fs.existsSync(dir)) {
        const err = `Directory not found: ${dir ?? "(unset — set UMA_SYLLABUS_DEFAULT_DIR)"}`;
        console.error(`[UMA_IMPORT] ✗ ${err}`);
        await prisma.agentRun.update({ where: { id: runId }, data: { status: "FAILED", lastError: err } });
        return; // Don't throw — job is done, just marked failed
      }

      fs.mkdirSync(CATALOG_DIR, { recursive: true });

      const allFiles = [...walkSync(dir)];
      const totalFound = allFiles.length;
      const batch = allFiles.slice(offset, offset + BATCH);
      console.log(`[UMA_IMPORT]   totalFound=${totalFound}  batchLen=${batch.length}`);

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
              filePath: destPath, originalName, mimeType, sizeBytes: buf.length,
              extractedText: extractedText.slice(0, 200_000), extractedJson,
              hash, program, semester,
            },
          });
          importedCount++;
        } catch (e) {
          errors.push(`${path.basename(srcPath)}: ${(e as Error).message}`);
        }
      }

      const nextOffset = offset + BATCH;
      const hasMore = nextOffset < totalFound;

      await prisma.agentRun.update({
        where: { id: runId },
        data: {
          totalFound,
          processed: Math.min(nextOffset, totalFound),
          imported:  { increment: importedCount },
          skipped:   { increment: skippedCount },
          lastError: errors.length ? errors.slice(0, 3).join("; ") : null,
          status: hasMore ? "RUNNING" : "DONE",
        },
      });

      console.log(`[UMA_IMPORT] ✓ batch  runId=${runId}  +${importedCount} new  +${skippedCount} skip  hasMore=${hasMore}`);

      if (hasMore) {
        await getBoss().send(JOB_UMA_IMPORT, { runId, offset: nextOffset, directoryPath });
      } else {
        // Auto-trigger index agent
        const indexRun = await prisma.agentRun.create({ data: { kind: "UMA_INDEX", status: "RUNNING" } });
        await getBoss().send(JOB_UMA_INDEX, { runId: indexRun.id });
        console.log(`[UMA_IMPORT] ✓ done  runId=${runId}  — triggered UMA_INDEX runId=${indexRun.id}`);
      }

    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      console.error(`[UMA_IMPORT] ✗ UNHANDLED  runId=${runId}:`, (e as Error).stack ?? msg);
      try {
        await prisma.agentRun.update({
          where: { id: runId },
          data: { status: "FAILED", lastError: msg.slice(0, 500) },
        });
      } catch { /* best-effort */ }
      throw e; // re-throw so pg-boss marks job as failed
    }
  });
}
