import { prisma } from "../db.js";
import { chat } from "./ollama.js";

/** Minimum token-overlap to include a candidate in the main scoring pass. */
export const NAME_SIM_THRESHOLD = 0.25;
/** UI threshold: suggestions below this are shown collapsed with Accept disabled. */
export const HIGH_NAME_SIM_THRESHOLD = 0.75;

/**
 * Single-word / short generic tokens that appear in almost every syllabus.
 * Topics whose *all* meaningful tokens are in this set are excluded from missingTopics.
 */
const GENERIC_TOPIC_TOKENS = new Set([
  "introduccion", "introduction", "generalidades", "overview",
  "rol", "role", "profesional", "professional",
  "comunicacion", "communication", "terapeutica", "therapeutic",
  "signos", "vitales", "vital", "signs",
  "basico", "basica", "basic", "basics",
  "procedimientos", "procedures", "procedimiento",
  "atencion", "atención", "attention", "cuidados", "care",
  "evaluacion", "evaluation", "valoracion", "assessment", "valoración",
  "historia", "clinica", "clinical", "history",
  "etica", "ethics", "ethical", "deontologia", "deontología",
  "fundamentos", "foundations", "principios", "principles",
  "metodologia", "methodology", "metodología",
  "investigacion", "research", "investigación",
  "conceptos", "concepts", "concepto", "concept",
  "definicion", "definition", "definición",
  "clasificacion", "classification", "clasificación",
  "manejo", "management", "tratamiento", "treatment",
  "diagnostico", "diagnosis", "diagnóstico",
]);

export interface ScoredSuggestion {
  umaSyllabusId: string;
  umaSyllabusName: string;
  program: string | null;
  semester: string | null;
  score: number;           // 0–100
  similarityScore: number; // 0–1
  creditsScore: number;    // 0–1
  hoursScore: number;      // 0–1
  topicsScore: number;     // 0–1
  nameSimilarity: number;  // 0–1 token overlap between external courseName and UMA name
  lowNameConfidence: boolean; // true when courseName provided but no candidate ≥ NAME_SIM_THRESHOLD
  matchedTopics: string[];
  missingTopics: string[];
  reasons: string[];
  externalJson: Record<string, unknown>;
  umaJson: Record<string, unknown>;
}

// ── Course-name token similarity ──────────────────────────────────────────────

function normalizeTokens(s: string | null | undefined): Set<string> {
  if (!s || typeof s !== "string") return new Set();
  return new Set(
    s.toLowerCase()
      .normalize("NFD").replace(/[̀-ͯ]/g, "") // strip combining diacritics
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 2), // skip short stop-words
  );
}

/**
 * Jaccard-like overlap using min denominator so partial matches score higher.
 * "Cálculo I" vs "Cálculo Diferencial" → 1/1 = 1.0 on shared token "calculo".
 */
function tokenOverlap(a: string, b: string): number {
  if (!a || !b) return 0;
  const ta = normalizeTokens(a), tb = normalizeTokens(b);
  if (!ta.size || !tb.size) return 0;
  let hits = 0;
  for (const t of ta) { if (tb.has(t)) hits++; }
  return hits / Math.min(ta.size, tb.size);
}

function courseNameSimilarity(extCourse: string, umaName: string, umaProgram: string | null): number {
  const umaText = [umaName, umaProgram].filter(Boolean).join(" ");
  return tokenOverlap(extCourse, umaText);
}

/** Match a numeric value within tolerance. Returns 0–1. */
function numericMatch(a: unknown, b: unknown, tolerance = 0.25): number {
  const na = Number(a), nb = Number(b);
  if (!a || !b || isNaN(na) || isNaN(nb) || na === 0 || nb === 0) return 0.5; // unknown → neutral
  const diff = Math.abs(na - nb) / Math.max(na, nb);
  return Math.max(0, 1 - diff / tolerance);
}

/** Returns true when every meaningful token of `phrase` is generic or a course-name token. */
function isSpuriousTopic(phrase: unknown, excludeTokens: Set<string>): boolean {
  if (!phrase || typeof phrase !== "string") return true; // null / non-string → filter out
  const tokens = normalizeTokens(phrase);
  if (!tokens.size) return true;
  return [...tokens].every((t) => GENERIC_TOPIC_TOKENS.has(t) || excludeTokens.has(t));
}

/**
 * Compare topic lists via Ollama LLM.
 * - Course-name tokens (both sides) are stripped from the topic lists before the LLM call
 *   so the course title itself never shows up as a "missing topic".
 * - The returned missing list is cleaned with the generic-token blacklist.
 */
async function topicsOverlap(
  extTopics: string[], umaTopics: string[],
  extText: string, umaText: string,
  extCourseName = "", umaCourseName = "",
): Promise<{ score: number; matched: string[]; missing: string[] }> {
  // Build exclusion set: all meaningful tokens from both course names
  const excludeTokens = new Set<string>([
    ...normalizeTokens(extCourseName),
    ...normalizeTokens(umaCourseName),
  ]);

  const cleanExt = extTopics.filter((t) => !isSpuriousTopic(t, excludeTokens));
  const cleanUma = umaTopics.filter((t) => !isSpuriousTopic(t, excludeTokens));

  if (!cleanExt.length && !cleanUma.length) return { score: 0.5, matched: [], missing: [] };

  const prompt = `Compara los contenidos de dos sílabos académicos y determina el grado de equivalencia.

Sílabo EXTERNO (estudiante):
Temas: ${cleanExt.slice(0, 15).join("; ") || extText.slice(0, 500)}

Sílabo UMA:
Temas: ${cleanUma.slice(0, 15).join("; ") || umaText.slice(0, 500)}

Responde SOLO con JSON válido (sin texto extra):
{
  "score": <número 0.0 a 1.0>,
  "matched": ["<tema coincidente 1>", ...],
  "missing": ["<tema faltante en externo 1>", ...]
}`;

  try {
    const raw = await chat([{ role: "user", content: prompt }]);
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { score: 0.3, matched: [], missing: [] };
    const parsed = JSON.parse(jsonMatch[0]) as { score: number; matched: string[]; missing: string[] };

    // Post-process: remove course-name items and generic items from missing
    const cleanMissing = (Array.isArray(parsed.missing) ? parsed.missing : [])
      .filter((item) => typeof item === "string" && !isSpuriousTopic(item, excludeTokens))
      .slice(0, 8);

    return {
      score: Math.min(1, Math.max(0, Number(parsed.score) || 0)),
      matched: Array.isArray(parsed.matched) ? parsed.matched.slice(0, 10) : [],
      missing: cleanMissing,
    };
  } catch {
    return { score: 0.3, matched: [], missing: [] };
  }
}

/** Try to extract structured fields via LLM if extractedJson is sparse. */
export async function llmEnrichExtraction(docId: string, text: string): Promise<Record<string, unknown>> {
  const extraction = await prisma.documentExtraction.findUnique({ where: { documentId: docId } });
  if (!extraction) return {};
  const j = extraction.extractedJson as Record<string, unknown>;
  // Guard: already enriched or has enough data
  if (j.llmEnriched || (j.courseName && j.credits)) return j;
  if (!text.trim()) return j;

  const prompt = `Extrae información estructurada de este sílabo académico.
Responde SOLO con JSON válido:
{
  "courseName": "<nombre de la asignatura>",
  "courseCode": "<código o null>",
  "credits": <número o null>,
  "hours": <horas semanales o null>,
  "topics": ["<tema 1>", "<tema 2>"]
}

Texto del sílabo (primeros 1500 chars):
${text.slice(0, 1500)}`;

  try {
    const raw = await chat([{ role: "user", content: prompt }]);
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return j;
    const parsed = JSON.parse(m[0]) as Record<string, unknown>;
    const merged = { ...j, ...parsed, llmEnriched: true, extractionMethod: "ollama" };
    await prisma.documentExtraction.update({
      where: { documentId: docId },
      data: { extractedJson: merged },
    });
    return merged;
  } catch {
    return j;
  }
}

export async function scoreCandidates(
  externalDocId: string,
  topK = 10,
): Promise<ScoredSuggestion[]> {
  // 1. Get extraction for external doc
  const extraction = await prisma.documentExtraction.findUnique({ where: { documentId: externalDocId } });
  if (!extraction) throw new Error("No extraction found for external document. Run /documents/:id/extract first.");

  let extJson = extraction.extractedJson as Record<string, unknown>;
  // LLM-enrich if sparse
  if (!extJson.courseName) {
    extJson = await llmEnrichExtraction(externalDocId, extraction.extractedText);
  }

  // 2. Vector similarity search using raw SQL
  // We need the external document's text embedding — create one on the fly
  const { embed } = await import("./ollama.js");
  const queryVec = await embed(extraction.extractedText.slice(0, 2000) || (extJson.courseName as string ?? ""));
  const vecLiteral = `[${queryVec.join(",")}]`;

  const rows = await prisma.$queryRaw<Array<{
    umaSyllabusId: string; score: number;
  }>>`
    SELECT ec."umaSyllabusId",
           MAX(1 - (ec.embedding <=> ${vecLiteral}::vector)) AS score
    FROM "EmbeddingChunk" ec
    WHERE ec.embedding IS NOT NULL
    GROUP BY ec."umaSyllabusId"
    ORDER BY score DESC
    LIMIT ${topK}
  `;

  if (!rows.length) return [];

  // 3. Fetch UMA syllabus metadata for all topK candidates
  const umaIds = rows.map((r) => r.umaSyllabusId);
  const umaList = await prisma.umaSyllabus.findMany({
    where: { id: { in: umaIds } },
    select: { id: true, originalName: true, program: true, semester: true, extractedText: true, extractedJson: true },
  });
  const umaMap = new Map(umaList.map((u) => [u.id, u]));

  // 4. Course-name prefilter — compute nameSimilarity for every candidate
  const extCourseName = String(extJson.courseName ?? "").trim();

  const withSim = rows
    .map((row) => {
      const uma = umaMap.get(row.umaSyllabusId);
      if (!uma) return null;
      const nameSim = extCourseName
        ? courseNameSimilarity(extCourseName, uma.originalName, uma.program)
        : 0;
      return { row, uma, nameSim };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // Keep only candidates that pass the threshold; if none pass, keep all (lowNameConfidence)
  const passing = extCourseName ? withSim.filter((x) => x.nameSim >= NAME_SIM_THRESHOLD) : withSim;
  const lowNameConfidence = extCourseName.length > 0 && passing.length === 0;
  const candidates = passing.length > 0 ? passing : withSim;

  // 5. Hybrid scoring for top 5 (LLM call for topics)
  const scored: ScoredSuggestion[] = [];
  for (const { row, uma, nameSim } of candidates.slice(0, 5)) {
    const umaJson = uma.extractedJson as Record<string, unknown>;
    const similarity = Math.min(1, Math.max(0, Number(row.score)));

    const credits = numericMatch(extJson.credits, umaJson.credits);
    const hours   = numericMatch(extJson.hours,   umaJson.hours);

    const extTopics = Array.isArray(extJson.topics) ? extJson.topics as string[] : [];
    const umaTopics = Array.isArray(umaJson.topics) ? umaJson.topics as string[] : [];
    const umaCourseName = String((umaJson as Record<string, unknown>).courseName ?? uma.originalName ?? "");
    const tOverlap = await topicsOverlap(
      extTopics, umaTopics,
      extraction.extractedText, uma.extractedText,
      extCourseName, umaCourseName,
    );

    const finalScore = Math.round(
      similarity    * 50 +
      credits       * 20 +
      hours         * 10 +
      tOverlap.score * 20,
    );

    const reasons: string[] = [];
    if (nameSim >= NAME_SIM_THRESHOLD) reasons.push(`Nombre coincide (${(nameSim * 100).toFixed(0)}%)`);
    else if (extCourseName)            reasons.push(`Nombre diferente (similitud ${(nameSim * 100).toFixed(0)}%)`);
    if (similarity > 0.7)   reasons.push(`Alta similitud de contenido (${(similarity * 100).toFixed(0)}%)`);
    else if (similarity > 0.4) reasons.push(`Similitud moderada de contenido (${(similarity * 100).toFixed(0)}%)`);
    else                       reasons.push(`Baja similitud de contenido (${(similarity * 100).toFixed(0)}%)`);
    if (credits > 0.8)     reasons.push(`Créditos coinciden (${extJson.credits} ≈ ${umaJson.credits})`);
    else if (extJson.credits && umaJson.credits) reasons.push(`Créditos difieren (ext: ${extJson.credits} UMA: ${umaJson.credits})`);
    if (tOverlap.matched.length) reasons.push(`${tOverlap.matched.length} tema(s) coinciden`);
    if (tOverlap.missing.length) reasons.push(`${tOverlap.missing.length} tema(s) faltan en externo`);

    scored.push({
      umaSyllabusId: uma.id,
      umaSyllabusName: uma.originalName,
      program: uma.program,
      semester: uma.semester,
      score: finalScore,
      similarityScore: similarity,
      creditsScore: credits,
      hoursScore: hours,
      topicsScore: tOverlap.score,
      nameSimilarity: nameSim,
      lowNameConfidence,
      matchedTopics: tOverlap.matched,
      missingTopics: tOverlap.missing,
      reasons,
      externalJson: extJson,
      umaJson,
    });
  }

  return scored.sort((a, b) => b.score - a.score);
}
