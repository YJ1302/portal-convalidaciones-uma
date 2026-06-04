import type { Job, PgBoss } from "pg-boss";
import { nanoid } from "nanoid";
import { prisma } from "../db.js";
import { embedBatch } from "../lib/ollama.js";
import { chunkText } from "../lib/chunker.js";
import { getBoss, JOB_UMA_INDEX } from "./boss.js";

export interface UmaIndexData {
  runId: string;
  reindex?: boolean;
}

const EMBED_BATCH    = 10; // max chunks per embedBatch call (E: rate limit ≤ 10)
const SYLLABUS_BATCH = 10; // syllabi per job execution

export function registerUmaIndex(boss: PgBoss): void {
  boss.work<UmaIndexData>(JOB_UMA_INDEX, { localConcurrency: 1 }, async (jobs: Job<UmaIndexData>[]) => {
    const job = jobs[0];
    if (!job) return;

    const { runId, reindex = false } = job.data;
    console.log(`[UMA_INDEX] ▶ start  runId=${runId}  reindex=${reindex}`);

    try {
      const run = await prisma.agentRun.findUnique({ where: { id: runId } });
      if (!run || run.status === "STOPPED") {
        console.log(`[UMA_INDEX] ⏹ stopped  runId=${runId}`);
        return;
      }

      const syllabi = await prisma.umaSyllabus.findMany({
        take: SYLLABUS_BATCH,
        where: {
          extractedText: { not: "" },
          ...(reindex ? {} : { embeddingChunks: { none: {} } }),
        },
        select: { id: true, extractedText: true, originalName: true },
        orderBy: { importedAt: "asc" },
      });

      console.log(`[UMA_INDEX]   syllabi to embed: ${syllabi.length}`);

      let indexed = 0, chunksCreated = 0;
      const errors: string[] = [];

      for (const syl of syllabi) {
        try {
          const chunks = chunkText(syl.extractedText);
          if (!chunks.length) { indexed++; continue; }

          if (reindex) {
            await prisma.embeddingChunk.deleteMany({ where: { umaSyllabusId: syl.id } });
          }

          for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
            const batch = chunks.slice(i, i + EMBED_BATCH);
            const vecs = await embedBatch(batch);
            for (let j = 0; j < batch.length; j++) {
              const vec = `[${vecs[j].join(",")}]`;
              await prisma.$executeRaw`
                INSERT INTO "EmbeddingChunk" (id, "umaSyllabusId", "chunkIndex", "chunkText", embedding, "createdAt")
                VALUES (${nanoid()}, ${syl.id}, ${i + j}, ${batch[j]}, ${vec}::vector, NOW())
              `;
              chunksCreated++;
            }
          }
          indexed++;
        } catch (e) {
          errors.push(`${syl.originalName}: ${(e as Error).message}`);
        }
      }

      const totalPending = await prisma.umaSyllabus.count({
        where: { extractedText: { not: "" }, embeddingChunks: { none: {} } },
      });
      const hasMore = totalPending > 0;

      await prisma.agentRun.update({
        where: { id: runId },
        data: {
          processed:    { increment: indexed },
          chunksCreated: { increment: chunksCreated },
          lastError: errors.length ? errors.slice(0, 3).join("; ") : null,
          status: hasMore ? "RUNNING" : "DONE",
        },
      });

      console.log(`[UMA_INDEX] ✓ batch  runId=${runId}  +${indexed} syllabi  +${chunksCreated} chunks  pending=${totalPending}`);

      if (hasMore) {
        await getBoss().send(JOB_UMA_INDEX, { runId, reindex });
      }

    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      console.error(`[UMA_INDEX] ✗ UNHANDLED  runId=${runId}:`, (e as Error).stack ?? msg);
      try {
        await prisma.agentRun.update({ where: { id: runId }, data: { status: "FAILED", lastError: msg.slice(0, 500) } });
      } catch { /* best-effort */ }
      throw e;
    }
  });
}
