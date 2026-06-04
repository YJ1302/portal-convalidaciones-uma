/**
 * Two-pass external syllabus collector.
 *
 * Pass A (strict)  – site:officialDomain + syllabus keywords
 * Pass B (gated)   – quoted courseName query; relevance gate rejects templates/generics
 * Malla fallback   – "malla curricular" / "plan de estudios" on same domain
 *
 * Rules:
 * - Never bypasses logins, captchas, or paywalls.
 * - Strict SSRF protection via isSafeUrl().
 * - Pass B: courseName REQUIRED; relevance gate must pass before attaching.
 * - Max file size 15 MB (enforced by fetchSyllabusContent).
 */
import fs from "fs";
import path from "path";
import { nanoid } from "nanoid";
import { prisma } from "../db.js";
import { isSafeUrl } from "./ssrf.js";
import {
  searchSyllabus,
  fetchSyllabusContent,
  isOfficialDomain,
  normDomain,
  type SearchResult,
} from "./syllabusSearch.js";
import { UPLOAD_ROOT } from "../middleware/upload.js";
import { getBoss, JOB_DOC_EXTRACT } from "../jobs/boss.js";

// ── Constants ─────────────────────────────────────────────────────────────────

/** Maximum documents attached per collection run. */
const MAX_ATTACH = 3;

/**
 * Minimum relevance score for Pass B to attach a result.
 * OR: titleHits >= 1 AND isPdfLikely acts as an alternative admission.
 */
export const PASS_B_THRESHOLD = 0.55;

/** Negative keywords — always block, even if title matches course name. */
const NEGATIVE_KEYWORDS = [
  "template", "plantilla", "sample", "muestra",
  "para elaborar", "how to", "howto", "word sample",
  "faculty resources", "instructivo", "instrucciones",
  "como elaborar", "cómo elaborar", "formato", "guía para",
  "manual de", "elaboración de", "diseño de silabo", "diseño de sílabo",
];

const SYLLABUS_RE = /silab[ou]|s[ií]labo|syllabus|sumilla|silabus/i;
const EDU_DOMAIN_RE = /\.(edu(\.pe)?|ac\.[a-z]{2,})([/?#]|$)/i;

// ── Relevance gate ────────────────────────────────────────────────────────────

/** Strip accents + lower-case + collapse non-alphanum to spaces. */
function normSearch(s: string): string {
  return s.toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ");
}

export interface RelevanceResult {
  score: number;      // 0–1
  titleHits: number;  // # of courseName tokens found in title+url
  blocked: boolean;   // true if a negative keyword was found
}

/**
 * Score a search result for course relevance.
 * Exported for unit testing.
 */
export function courseRelevanceScore(
  result: SearchResult,
  courseName: string,
): RelevanceResult {
  if (!courseName.trim()) return { score: 0.5, titleHits: 0, blocked: false };

  const cnNorm  = normSearch(courseName);
  const cnTokens = cnNorm.split(/\s+/).filter((t) => t.length > 2);
  if (cnTokens.length === 0) return { score: 0.5, titleHits: 0, blocked: false };

  const titleNorm  = normSearch(result.title);
  const snippetNorm = normSearch(result.snippet);
  const urlNorm    = normSearch(result.cleanUrl);
  const titlePlusUrl = `${titleNorm} ${urlNorm}`;

  // Check negative keywords first
  const fullText = `${result.title} ${result.snippet}`.toLowerCase();
  let blocked = false;
  for (const neg of NEGATIVE_KEYWORDS) {
    if (fullText.includes(neg)) { blocked = true; break; }
  }

  // Count course-name token hits
  let titleHits = 0, snippetHits = 0;
  for (const tok of cnTokens) {
    if (titlePlusUrl.includes(tok)) titleHits++;
    if (snippetNorm.includes(tok)) snippetHits++;
  }

  const titleRatio   = titleHits   / cnTokens.length;
  const snippetRatio = snippetHits / cnTokens.length;

  // Build score (not penalised here — blocked is separate)
  let score = titleRatio * 0.50 + snippetRatio * 0.25;

  if (SYLLABUS_RE.test(result.title) || SYLLABUS_RE.test(result.cleanUrl)) score += 0.20;
  if (result.isPdfLikely) score += 0.10;
  if (EDU_DOMAIN_RE.test(result.domain))                                    score += 0.10;

  return { score: Math.min(1, Math.max(0, score)), titleHits, blocked };
}

/** Return true if the result passes the relevance gate for Pass B. */
function passesRelevanceGate(result: SearchResult, courseName: string): boolean {
  const { score, titleHits, blocked } = courseRelevanceScore(result, courseName);
  if (blocked) return false;
  return score >= PASS_B_THRESHOLD || (titleHits >= 1 && result.isPdfLikely);
}

// ── Pass B query builder ──────────────────────────────────────────────────────

function buildPassBQuery(universityName: string, courseName: string): string {
  // Include accent-stripped variant so DDG catches both spellings
  const stripped = courseName.normalize("NFD").replace(/[̀-ͯ]/g, "");
  const courseQ  = stripped !== courseName
    ? `("${courseName}" OR "${stripped}")`
    : `"${courseName}"`;

  return [
    courseQ,
    `"${universityName}"`,
    "(silabo OR sílabo OR syllabus OR sumilla)",
    "(pdf OR doc OR docx)",
    "-template -sample -manual -\"para elaborar\" -plantilla",
  ].join(" ");
}

// ── Public types ──────────────────────────────────────────────────────────────

export interface CollectParams {
  requestId: string;
  universityName: string;
  officialDomain?: string;
  courseName?: string;
  program?: string;
  year?: string;
  uploadedByUserId?: string;
}

export interface CollectedDoc {
  documentId: string;
  docType: string;
  originalName: string;
  qualityLabel: string;
  sourceUrl: string;
  mimeType: string;
}

export interface CollectResult {
  attached: CollectedDoc[];
  errors: string[];
  passUsed: "A" | "B" | "MALLA" | "NONE";
  /** Human-readable reason when passUsed==="NONE". */
  noneReason?: string;
}

// ── Internal: fetch, save, enqueue ───────────────────────────────────────────

async function tryAttach(
  requestId: string,
  result: SearchResult,
  docType: string,
  officialDomain: string | undefined,
  uploadedByUserId: string | undefined,
): Promise<CollectedDoc | null> {
  const safe = isSafeUrl(result.cleanUrl);
  if (!safe.ok) return null;

  try {
    const { buffer, mimeType, filename, fetchFinalUrl } = await fetchSyllabusContent(result.cleanUrl);

    if (officialDomain) {
      if (!isOfficialDomain(normDomain(fetchFinalUrl), officialDomain)) return null;
    }

    const fetchedDomain = normDomain(fetchFinalUrl);
    const official = officialDomain ? isOfficialDomain(fetchedDomain, officialDomain) : false;
    const isPdf = mimeType.includes("pdf") || mimeType.includes("word");
    const qualityLabel = official && isPdf ? "OFFICIAL_PDF"
      : official ? "OFFICIAL_PAGE"
      : isPdf    ? "UNOFFICIAL_PDF"
      : "UNOFFICIAL_PAGE";

    const dir = path.join(UPLOAD_ROOT, requestId);
    fs.mkdirSync(dir, { recursive: true });
    const ext = path.extname(filename) || (isPdf ? ".pdf" : ".html");
    const filePath = path.join(dir, `${nanoid(10)}${ext}`);
    fs.writeFileSync(filePath, buffer);

    const doc = await prisma.requestDocument.create({
      data: {
        requestId, docType, filePath,
        originalName: (result.title || filename).slice(0, 120),
        mimeType, sizeBytes: buffer.length,
        uploadedByUserId: uploadedByUserId ?? null,
        sourceUrl: result.cleanUrl,
        discoveredAt: new Date(),
        fetchFinalUrl, isOfficial: official, qualityLabel,
      },
    });

    await getBoss().send(JOB_DOC_EXTRACT, {
      documentId: doc.id, requestId, filePath, mimeType, docType,
    }).catch((e) => console.error("[collector] enqueue DOC_EXTRACT failed:", e.message));

    return { documentId: doc.id, docType, originalName: doc.originalName, qualityLabel, sourceUrl: result.cleanUrl, mimeType };
  } catch { return null; }
}

// ── Main export ───────────────────────────────────────────────────────────────

export async function collectExternalSyllabus(params: CollectParams): Promise<CollectResult> {
  const {
    requestId, universityName, officialDomain,
    courseName = "", program, year, uploadedByUserId,
  } = params;

  const attached: CollectedDoc[] = [];
  const errors:   string[]       = [];
  let passUsed: CollectResult["passUsed"] = "NONE";

  // ── PASS A: strict official domain ─────────────────────────────────────────
  if (officialDomain) {
    let results: SearchResult[] = [];
    try {
      results = await searchSyllabus({ universityName, courseName, program, year, officialDomain });
    } catch (e) { errors.push(`Pass A search failed: ${(e as Error).message}`); }

    const candidates = results
      .filter((r) => !r.isPaywalled &&
        (r.resultQuality === "OFFICIAL_PDF" || r.resultQuality === "OFFICIAL_PAGE"))
      .slice(0, 5);

    for (const r of candidates) {
      if (attached.length >= MAX_ATTACH) break;
      const doc = await tryAttach(requestId, r, "SILABOS", officialDomain, uploadedByUserId);
      if (doc) { attached.push(doc); passUsed = "A"; }
      else errors.push(`Pass A: skipped ${r.cleanUrl}`);
    }
  }

  // ── PASS B: course-aware, relevance-gated ───────────────────────────────────
  if (attached.length === 0 && courseName.trim()) {
    let results: SearchResult[] = [];
    try {
      const passBQuery = buildPassBQuery(universityName, courseName);
      results = await searchSyllabus({
        universityName, courseName, program, year,
        rawQuery: passBQuery,
      });
    } catch (e) { errors.push(`Pass B search failed: ${(e as Error).message}`); }

    const gated = results
      .filter((r) => !r.isPaywalled && passesRelevanceGate(r, courseName))
      .slice(0, 5);

    const rejected = results.filter((r) => !r.isPaywalled && !passesRelevanceGate(r, courseName));
    if (rejected.length > 0) {
      errors.push(`Pass B: rejected ${rejected.length} irrelevant result(s) — relevance gate`);
    }

    for (const r of gated) {
      if (attached.length >= MAX_ATTACH) break;
      const doc = await tryAttach(requestId, r, "SILABOS", undefined, uploadedByUserId);
      if (doc) { attached.push(doc); passUsed = "B"; }
      else errors.push(`Pass B: fetch failed ${r.cleanUrl}`);
    }
  } else if (attached.length === 0 && !courseName.trim()) {
    errors.push("Pass B skipped: courseName is required for relevance gating");
  }

  // ── MALLA CURRICULAR fallback ───────────────────────────────────────────────
  if (attached.length === 0) {
    const mallaRaw = officialDomain
      ? `site:${officialDomain} "malla curricular" OR "plan de estudios"`
      : `"${universityName}" ("malla curricular" OR "plan de estudios")`;

    let results: SearchResult[] = [];
    try {
      results = await searchSyllabus({ universityName, courseName: "", officialDomain, rawQuery: mallaRaw });
    } catch (e) { errors.push(`Malla search failed: ${(e as Error).message}`); }

    for (const r of results.filter((r) => !r.isPaywalled).slice(0, 3)) {
      if (attached.length >= 1) break;
      const doc = await tryAttach(requestId, r, "MALLA_CURRICULAR", officialDomain, uploadedByUserId);
      if (doc) { attached.push(doc); passUsed = "MALLA"; }
    }
  }

  const noneReason = passUsed === "NONE"
    ? "No public syllabus found for this course. Upload the syllabus file or paste a direct link."
    : undefined;

  return { attached, errors, passUsed, noneReason };
}
