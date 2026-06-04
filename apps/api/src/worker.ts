/**
 * Worker process — run separately from the API server.
 *
 *   pnpm --filter @uma/api worker
 */

// ── Load .env from apps/api/.env regardless of cwd ───────────────────────────
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// src/worker.ts lives in apps/api/src/  → ".." resolves to apps/api/
dotenv.config({ path: resolve(__dirname, "../.env") });

// ── Startup env diagnostics ───────────────────────────────────────────────────
function maskDbUrl(url: string | undefined): string {
  if (!url) return "(not set)";
  try {
    const u = new URL(url);
    if (u.password) u.password = "***";
    return u.toString();
  } catch { return url.slice(0, 40) + "…"; }
}

console.log("[worker] ── env check ────────────────────────────────");
console.log("  cwd                    =", process.cwd());
console.log("  __dirname              =", __dirname);
console.log("  UMA_SYLLABUS_DEFAULT_DIR =", process.env.UMA_SYLLABUS_DEFAULT_DIR ?? "(not set ⚠)");
console.log("  DATABASE_URL           =", maskDbUrl(process.env.DATABASE_URL));
console.log("  OLLAMA_URL             =", process.env.OLLAMA_URL ?? "(not set — defaults to localhost:11434)");
console.log("[worker] ─────────────────────────────────────────────");

// ── Imports that need env loaded first ────────────────────────────────────────
import { getBoss, startBoss } from "./jobs/boss.js";
import { registerUmaImport } from "./jobs/umaImport.js";
import { registerUmaIndex } from "./jobs/umaIndex.js";
import { registerDocExtract } from "./jobs/docExtract.js";
import { registerConvalidationAnalyze } from "./jobs/convalidationAnalyze.js";
import { registerExtSyllabusCollect } from "./jobs/extSyllabusCollect.js";

const boss = getBoss();

async function main() {
  // startBoss(): boss.start() + createQueue() for all queues (pg-boss v12 requirement)
  await startBoss();

  console.log("[worker] registering job handlers…");
  registerUmaImport(boss);       console.log("[worker] registered UMA_IMPORT");
  registerUmaIndex(boss);        console.log("[worker] registered UMA_INDEX");
  registerDocExtract(boss);      console.log("[worker] registered DOC_EXTRACT");
  registerConvalidationAnalyze(boss); console.log("[worker] registered CONVALIDATION_ANALYZE");
  registerExtSyllabusCollect(boss);   console.log("[worker] registered EXT_SYLLABUS_COLLECT");
  console.log("[worker] ready — listening for jobs");
}

async function shutdown() {
  console.log("[worker] shutting down…");
  try { await boss.stop({ graceful: true }); } catch { /* ignore */ }
  process.exit(0);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT",  shutdown);

main().catch((e) => {
  console.error("[worker] fatal:", (e as Error).stack ?? (e as Error).message);
  process.exit(1);
});
