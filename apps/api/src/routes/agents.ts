/**
 * Admin agent control routes — ADMIN only.
 *
 *   POST /admin/agents/import/start  { directoryPath? }
 *   POST /admin/agents/index/start   { reindex? }
 *   POST /admin/agents/stop          { runId }
 *   GET  /admin/agents/status
 *   GET  /admin/agents/debug         (F: sanity check)
 */
import { Router } from "express";
import fs from "fs";
import { prisma } from "../db.js";
import { requireRole } from "../middleware/auth.js";
import { startBoss, getBoss, JOB_UMA_IMPORT, JOB_UMA_INDEX } from "../jobs/boss.js";

export const agentsRouter = Router();

// ── Start import agent ────────────────────────────────────────────────────────
agentsRouter.post("/admin/agents/import/start", requireRole(["ADMIN"]), async (req, res, next) => {
  try {
    const { directoryPath: rawPath } = req.body as { directoryPath?: string };

    // B) Resolve and validate path BEFORE creating AgentRun
    const resolvedPath = rawPath || process.env.UMA_SYLLABUS_DEFAULT_DIR;

    if (!resolvedPath) {
      const run = await prisma.agentRun.create({
        data: { kind: "UMA_IMPORT", status: "FAILED",
          lastError: "No directoryPath provided and UMA_SYLLABUS_DEFAULT_DIR is not set" },
      });
      res.status(400).json({ ok: false, error: "directoryPath required (or set UMA_SYLLABUS_DEFAULT_DIR)", runId: run.id });
      return;
    }

    let isDir = false;
    try { isDir = fs.statSync(resolvedPath).isDirectory(); } catch { /* not found */ }
    if (!isDir) {
      const run = await prisma.agentRun.create({
        data: { kind: "UMA_IMPORT", status: "FAILED",
          lastError: `Directory not found or not a directory: ${resolvedPath}` },
      });
      res.status(400).json({ ok: false, error: `Directory not found: ${resolvedPath}`, runId: run.id });
      return;
    }

    // Prevent double-start
    const existing = await prisma.agentRun.findFirst({
      where: { kind: "UMA_IMPORT", status: "RUNNING" },
    });
    if (existing) {
      res.status(409).json({ ok: false, error: "Import agent already running", runId: existing.id });
      return;
    }

    const run = await prisma.agentRun.create({
      data: { kind: "UMA_IMPORT", status: "RUNNING", meta: { directoryPath: resolvedPath } },
    });

    // C) Ensure boss ready then enqueue — return jobId
    const boss = await startBoss();
    const jobId = await boss.send(JOB_UMA_IMPORT, { runId: run.id, offset: 0, directoryPath: resolvedPath });

    if (!jobId) {
      await prisma.agentRun.update({ where: { id: run.id }, data: { status: "FAILED", lastError: "pg-boss returned null jobId (queue constraint)" } });
      res.status(500).json({ ok: false, error: "Failed to enqueue job", runId: run.id });
      return;
    }

    console.log(`[agents] enqueued UMA_IMPORT  runId=${run.id}  jobId=${jobId}  path=${resolvedPath}`);
    res.status(201).json({ ok: true, runId: run.id, jobId, directoryPath: resolvedPath });
  } catch (err) { next(err); }
});

// ── Start index agent ─────────────────────────────────────────────────────────
agentsRouter.post("/admin/agents/index/start", requireRole(["ADMIN"]), async (req, res, next) => {
  try {
    const { reindex = false } = req.body as { reindex?: boolean };

    const existing = await prisma.agentRun.findFirst({
      where: { kind: "UMA_INDEX", status: "RUNNING" },
    });
    if (existing) {
      res.status(409).json({ ok: false, error: "Index agent already running", runId: existing.id });
      return;
    }

    const run = await prisma.agentRun.create({ data: { kind: "UMA_INDEX", status: "RUNNING" } });
    const boss = await startBoss();
    const jobId = await boss.send(JOB_UMA_INDEX, { runId: run.id, reindex });

    if (!jobId) {
      await prisma.agentRun.update({ where: { id: run.id }, data: { status: "FAILED", lastError: "pg-boss returned null jobId" } });
      res.status(500).json({ ok: false, error: "Failed to enqueue job", runId: run.id });
      return;
    }

    console.log(`[agents] enqueued UMA_INDEX  runId=${run.id}  jobId=${jobId}`);
    res.status(201).json({ ok: true, runId: run.id, jobId });
  } catch (err) { next(err); }
});

// ── Stop agent ────────────────────────────────────────────────────────────────
agentsRouter.post("/admin/agents/stop", requireRole(["ADMIN"]), async (req, res, next) => {
  try {
    const { runId } = req.body as { runId: string };
    if (!runId) { res.status(400).json({ ok: false, error: "runId required" }); return; }
    const run = await prisma.agentRun.update({ where: { id: runId }, data: { status: "STOPPED" } });
    res.json({ ok: true, run });
  } catch (err) { next(err); }
});

// ── Status ────────────────────────────────────────────────────────────────────
agentsRouter.get("/admin/agents/status", requireRole(["ADMIN"]), async (_req, res, next) => {
  try {
    const [importRun, indexRun] = await Promise.all([
      prisma.agentRun.findFirst({ where: { kind: "UMA_IMPORT" }, orderBy: { startedAt: "desc" } }),
      prisma.agentRun.findFirst({ where: { kind: "UMA_INDEX" },  orderBy: { startedAt: "desc" } }),
    ]);

    const [total, indexed, chunks] = await Promise.all([
      prisma.umaSyllabus.count({ where: { extractedText: { not: "" } } }),
      prisma.umaSyllabus.count({ where: { extractedText: { not: "" }, embeddingChunks: { some: {} } } }),
      prisma.embeddingChunk.count(),
    ]);

    res.json({
      ok: true,
      runs: { import: importRun, index: indexRun },
      catalog: { total, indexed, pending: total - indexed, chunks },
    });
  } catch (err) { next(err); }
});

// ── Debug / sanity check (F) ──────────────────────────────────────────────────
agentsRouter.get("/admin/agents/debug", requireRole(["ADMIN"]), async (_req, res, next) => {
  try {
    const dir = process.env.UMA_SYLLABUS_DEFAULT_DIR;
    let dirExists = false, dirIsDir = false;
    if (dir) {
      try { const s = fs.statSync(dir); dirExists = true; dirIsDir = s.isDirectory(); } catch { /* not found */ }
    }

    // Count pending pg-boss jobs per queue
    let pendingJobs: Record<string, number> = {};
    try {
      const rows = await prisma.$queryRaw<Array<{ name: string; count: bigint }>>`
        SELECT name, COUNT(*) as count FROM pgboss.job WHERE state = 'created' GROUP BY name
      `;
      for (const r of rows) pendingJobs[r.name] = Number(r.count);
    } catch { pendingJobs = { error: -1 } as unknown as Record<string, number>; }

    const dbUrlMasked = process.env.DATABASE_URL
      ? process.env.DATABASE_URL.replace(/:([^:@]+)@/, ":***@")
      : "(not set)";

    res.json({
      ok: true,
      cwd: process.cwd(),
      env: {
        UMA_SYLLABUS_DEFAULT_DIR: dir ?? null,
        dirExists,
        dirIsDirectory: dirIsDir,
        DATABASE_URL: dbUrlMasked,
        OLLAMA_URL: process.env.OLLAMA_URL ?? "http://localhost:11434 (default)",
      },
      pgBossVersion: "12.18.2",
      pendingJobs,
    });
  } catch (err) { next(err); }
});
