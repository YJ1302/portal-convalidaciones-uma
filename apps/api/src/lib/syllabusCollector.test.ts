/**
 * Relevance gate unit tests for Pass B of the External Syllabus Collector.
 * Run with: npx tsx src/lib/syllabusCollector.test.ts
 *
 * No DB / network required — tests only the pure scoring function.
 */
import assert from "node:assert/strict";
import { courseRelevanceScore, PASS_B_THRESHOLD } from "./syllabusCollector.js";
import type { SearchResult } from "./syllabusSearch.js";

// ── Helpers ───────────────────────────────────────────────────────────────────

function fakeResult(overrides: Partial<SearchResult>): SearchResult {
  return {
    title: "",
    url: "https://example.edu.pe/silabo.pdf",
    cleanUrl: "https://example.edu.pe/silabo.pdf",
    domain: "example.edu.pe",
    snippet: "",
    source: "DuckDuckGo",
    isPdfLikely: false,
    isPaywalled: false,
    resultQuality: "UNOFFICIAL_PAGE",
    ...overrides,
  };
}

function passes(result: SearchResult, courseName: string): boolean {
  const { score, titleHits, blocked } = courseRelevanceScore(result, courseName);
  if (blocked) return false;
  return score >= PASS_B_THRESHOLD || (titleHits >= 1 && result.isPdfLikely);
}

// ── A) Blocks "Sample Syllabus" for courseName="Cálculo" ─────────────────────

{
  const r = fakeResult({
    title:      "Sample Syllabus Template - Word",
    snippet:    "Download this sample syllabus template for your course",
    cleanUrl:   "https://example.com/sample-syllabus-template.docx",
    domain:     "example.com",
    isPdfLikely: true,
  });
  const { blocked } = courseRelevanceScore(r, "Cálculo");
  assert.ok(blocked, "BLOCK: 'Sample Syllabus' must be blocked by negative keyword");
  assert.ok(!passes(r, "Cálculo"), "BLOCK: should not pass gate");
  console.log("  PASS: 'Sample Syllabus' is blocked");
}

// ── B) Blocks generic "Guía para elaborar sílabos" ───────────────────────────

{
  const r = fakeResult({
    title:   "Guía para elaborar el sílabo — Facultad de Ingeniería",
    snippet: "Instrucciones para elaboración del silabo según el reglamento",
    domain:  "unmsm.edu.pe",
    isPdfLikely: true,
  });
  const { blocked } = courseRelevanceScore(r, "Cálculo Diferencial");
  assert.ok(blocked, "BLOCK: 'para elaborar' negative keyword must trigger block");
  console.log("  PASS: 'Guía para elaborar' is blocked");
}

// ── C) Blocks "Instructivo sílabo" ───────────────────────────────────────────

{
  const r = fakeResult({
    title:   "Instructivo para la elaboración del sílabo 2024",
    snippet: "Plantilla oficial de la universidad para diseñar el sílabo",
    domain:  "pucp.edu.pe",
  });
  const { blocked } = courseRelevanceScore(r, "Física");
  assert.ok(blocked, "BLOCK: 'instructivo' must be blocked");
  console.log("  PASS: 'Instructivo para elaboración' is blocked");
}

// ── D) Allows PDF whose title includes "Silabo Cálculo" ──────────────────────

{
  const r = fakeResult({
    title:      "Silabo Cálculo Diferencial 2024-I - FISI UNMSM",
    snippet:    "Sílabo de la asignatura Cálculo Diferencial, primer ciclo 2024",
    cleanUrl:   "https://fisi.unmsm.edu.pe/docs/silabo_calculo_2024.pdf",
    domain:     "fisi.unmsm.edu.pe",
    isPdfLikely: true,
    resultQuality: "UNOFFICIAL_PDF",
  });
  const { blocked, titleHits } = courseRelevanceScore(r, "Cálculo Diferencial");
  assert.ok(!blocked, "ALLOW: no negative keyword");
  assert.ok(titleHits >= 1, "ALLOW: courseName tokens found in title");
  assert.ok(passes(r, "Cálculo Diferencial"), "ALLOW: should pass gate (titleHits >= 1 && isPdfLikely)");
  console.log("  PASS: 'Silabo Cálculo Diferencial' PDF is allowed");
}

// ── E) Allows high-score edu result with syllabus signal ─────────────────────

{
  const r = fakeResult({
    title:      "Cálculo - Sílabo - Escuela de Ciencias - PUCP",
    snippet:    "Silabo oficial de Cálculo, incluye contenido, bibliografía y evaluación",
    cleanUrl:   "https://ciencias.pucp.edu.pe/silabos/calculo.html",
    domain:     "ciencias.pucp.edu.pe",
    isPdfLikely: false,
  });
  const { score, blocked } = courseRelevanceScore(r, "Cálculo");
  assert.ok(!blocked, "ALLOW: no negative keyword");
  assert.ok(score >= PASS_B_THRESHOLD, `ALLOW: score ${score.toFixed(2)} should be >= ${PASS_B_THRESHOLD}`);
  console.log(`  PASS: edu syllabus page allowed (score=${score.toFixed(2)})`);
}

// ── F) Blocks low-relevance generic faculty page ──────────────────────────────

{
  const r = fakeResult({
    title:   "Faculty Resources — Academic Affairs Office",
    snippet: "Download syllabus templates and faculty handbooks here",
    cleanUrl: "https://academics.example.edu/resources",
    domain:  "academics.example.edu",
    isPdfLikely: false,
  });
  const { blocked, score, titleHits } = courseRelevanceScore(r, "Epidemiología");
  // "faculty resources" is negative keyword
  assert.ok(blocked || (!passes(r, "Epidemiología")),
    `BLOCK: generic faculty page should not pass (blocked=${blocked} score=${score.toFixed(2)} titleHits=${titleHits})`);
  console.log("  PASS: generic faculty resources page blocked or rejected");
}

// ── G) No course name → neutral score, no block ──────────────────────────────

{
  const r = fakeResult({ title: "Silabo 2024", snippet: "Contenido del curso" });
  const { score, blocked } = courseRelevanceScore(r, "");
  assert.equal(score, 0.5, "empty courseName returns neutral 0.5");
  assert.equal(blocked, false, "empty courseName does not block");
  console.log("  PASS: empty courseName returns neutral");
}

console.log("\n✓ All syllabusCollector relevance-gate tests passed");
