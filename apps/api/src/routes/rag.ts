import { Router } from "express";
import { nanoid } from "nanoid";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { requireRole } from "../middleware/auth.js";
import { embed, embedBatch, chat } from "../lib/ollama.js";
import { chunkText } from "../lib/chunker.js";

export const ragRouter = Router();

// ── POST /admin/uma-syllabus/index ────────────────────────────────────────────
ragRouter.post("/admin/uma-syllabus/index", requireRole(["ADMIN"]), async (req, res, next) => {
  try {
    const { limit = 20, offset = 0, reindex = false } = req.body as {
      limit?: number; offset?: number; reindex?: boolean;
    };

    // Find syllabi that have text and (optionally) haven't been indexed yet
    const syllabi = await prisma.umaSyllabus.findMany({
      skip: offset,
      take: limit,
      where: {
        extractedText: { not: "" },
        ...(reindex ? {} : { embeddingChunks: { none: {} } }),
      },
      select: { id: true, extractedText: true, originalName: true },
      orderBy: { importedAt: "asc" },
    });

    let indexed = 0, chunksCreated = 0;
    const errors: string[] = [];

    for (const syl of syllabi) {
      try {
        const chunks = chunkText(syl.extractedText);
        if (!chunks.length) continue;

        if (reindex) {
          await prisma.embeddingChunk.deleteMany({ where: { umaSyllabusId: syl.id } });
        }

        // Embed in sub-batches of 8
        for (let i = 0; i < chunks.length; i += 8) {
          const batch = chunks.slice(i, i + 8);
          const vecs = await embedBatch(batch);

          // Insert via raw SQL (Prisma can't write vector type)
          for (let j = 0; j < batch.length; j++) {
            const vec = `[${vecs[j].join(",")}]`;
            await prisma.$executeRaw`
              INSERT INTO "EmbeddingChunk" (id, "umaSyllabusId", "chunkIndex", "chunkText", embedding, "createdAt")
              VALUES (
                ${nanoid()},
                ${syl.id},
                ${i + j},
                ${batch[j]},
                ${vec}::vector,
                NOW()
              )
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

    res.json({
      ok: true,
      indexed,
      chunksCreated,
      totalPending,
      hasMore: totalPending > 0,
      errors: errors.slice(0, 10),
    });
  } catch (err) { next(err); }
});

// ── GET /admin/uma-syllabus/index/status ─────────────────────────────────────
ragRouter.get("/admin/uma-syllabus/index/status", requireRole(["ADMIN", "EP"]), async (_req, res, next) => {
  try {
    const [total, indexed, chunks] = await Promise.all([
      prisma.umaSyllabus.count({ where: { extractedText: { not: "" } } }),
      prisma.umaSyllabus.count({ where: { extractedText: { not: "" }, embeddingChunks: { some: {} } } }),
      prisma.embeddingChunk.count(),
    ]);
    res.json({ ok: true, total, indexed, pending: total - indexed, chunks });
  } catch (err) { next(err); }
});

// ── POST /rag/answer ──────────────────────────────────────────────────────────
ragRouter.post("/rag/answer", requireAuth, async (req, res, next) => {
  try {
    const { question, topK = 5 } = req.body as { question?: string; topK?: number };
    if (!question?.trim()) {
      res.status(400).json({ ok: false, error: "question required" }); return;
    }

    // 1. Embed query
    const queryVec = await embed(question);
    const vecLiteral = `[${queryVec.join(",")}]`;

    // 2. Vector similarity search
    const rows = await prisma.$queryRaw<Array<{
      id: string; chunkText: string; umaSyllabusId: string;
      originalName: string; program: string | null; score: number;
    }>>`
      SELECT
        ec.id,
        ec."chunkText",
        ec."umaSyllabusId",
        us."originalName",
        us."program",
        1 - (ec.embedding <=> ${vecLiteral}::vector) AS score
      FROM "EmbeddingChunk" ec
      JOIN "UmaSyllabus" us ON us.id = ec."umaSyllabusId"
      WHERE ec.embedding IS NOT NULL
      ORDER BY ec.embedding <=> ${vecLiteral}::vector
      LIMIT ${topK}
    `;

    if (!rows.length) {
      res.json({ ok: true, answer: "No indexed syllabi found. Please run the indexing step first.", sources: [] });
      return;
    }

    // 3. Build context
    const context = rows.map((r, i) =>
      `[${i + 1}] ${r.originalName}${r.program ? ` (${r.program})` : ""}:\n${r.chunkText}`
    ).join("\n\n");

    const systemPrompt = `Eres un asistente académico de la Universidad María Auxiliadora.
Responde preguntas sobre sílabos y asignaturas basándote SOLO en el contexto proporcionado.
Si la información no está en el contexto, dilo claramente. Responde en español.`;

    const userPrompt = `Contexto de sílabos UMA:\n${context}\n\nPregunta: ${question}`;

    // 4. LLM answer
    const answer = await chat([
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ]);

    const sources = rows.map((r) => ({
      chunkId: r.id,
      umaSyllabusId: r.umaSyllabusId,
      originalName: r.originalName,
      program: r.program,
      score: Math.round(Number(r.score) * 1000) / 1000,
      excerpt: r.chunkText.slice(0, 200),
    }));

    res.json({ ok: true, answer, sources });
  } catch (err) { next(err); }
});
