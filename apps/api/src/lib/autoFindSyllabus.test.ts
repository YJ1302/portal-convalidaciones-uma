/**
 * Auto-Find Syllabus robustness tests.
 * No network / DB required.  Run with: npx tsx src/lib/autoFindSyllabus.test.ts
 */
import assert from "node:assert/strict";
import { decodeDdgUrl, isOfficialDomain, normDomain } from "./syllabusSearch.js";

// ─────────────────────────────────────────────────────────────────────────────
// A) DuckDuckGo redirect decoding
// ─────────────────────────────────────────────────────────────────────────────
const DDG_ENCODED = "https://duckduckgo.com/l/?uddg=https%3A%2F%2Futp.edu.pe%2Fsilabo.pdf&rut=abc";
assert.equal(
  decodeDdgUrl(DDG_ENCODED),
  "https://utp.edu.pe/silabo.pdf",
  "DDG redirect should be decoded to real URL",
);
assert.equal(
  decodeDdgUrl("https://utp.edu.pe/silabo.pdf"),
  "https://utp.edu.pe/silabo.pdf",
  "Non-DDG URLs must pass through unchanged",
);
console.log("  PASS: DDG URL decoding");

// ─────────────────────────────────────────────────────────────────────────────
// A) Official-domain matching (strict subdomain check)
// ─────────────────────────────────────────────────────────────────────────────
assert.ok(isOfficialDomain("utp.edu.pe",    "utp.edu.pe"),    "exact match");
assert.ok(isOfficialDomain("www.utp.edu.pe","utp.edu.pe"),    "www. stripped");
assert.ok(isOfficialDomain("cv.utp.edu.pe", "utp.edu.pe"),    "subdomain match");
assert.ok(!isOfficialDomain("scribd.com",   "utp.edu.pe"),    "unrelated domain blocked");
assert.ok(!isOfficialDomain("fakeutp.edu.pe","utp.edu.pe"),   "suffix-only must NOT match");
assert.ok(!isOfficialDomain("scribd.com",   "scribd.com.utp.edu.pe"), "no injection");
console.log("  PASS: official-domain matching");

// ─────────────────────────────────────────────────────────────────────────────
// A) normDomain helper
// ─────────────────────────────────────────────────────────────────────────────
assert.equal(normDomain("https://www.UNMSM.edu.pe/path"), "unmsm.edu.pe");
assert.equal(normDomain("http://utp.edu.pe"),             "utp.edu.pe");
console.log("  PASS: normDomain");

// ─────────────────────────────────────────────────────────────────────────────
// C) Credits extraction — Spanish patterns (replicated from extractor.ts)
// ─────────────────────────────────────────────────────────────────────────────
const creditsRe1 = /(?:n[°º]\s*cr[eé]ditos?|cr[eé]ditaje|cr[eé]ditos?\s+acad[eé]micos?|cr[eé]ditos?\s+totales?|total\s+de\s+cr[eé]ditos?)\s*[:\s=]+(\d+(?:[.,]\d+)?)/i;
const creditsRe2 = /(?:cr[eé]ditos?|credits?|unidades?\s+de\s+cr[eé]dito)\s*[:\s=]+(\d+(?:[.,]\d+)?)/i;

function extractCredits(text: string): string | null {
  return creditsRe1.exec(text)?.[1] ?? creditsRe2.exec(text)?.[1] ?? null;
}

assert.equal(extractCredits("N° Créditos: 3"),           "3",  "N° Créditos");
assert.equal(extractCredits("Creditaje: 4"),              "4",  "Creditaje");
assert.equal(extractCredits("Créditos Académicos: 5"),    "5",  "Créditos Académicos");
assert.equal(extractCredits("Total de Créditos: 6"),      "6",  "Total de Créditos");
assert.equal(extractCredits("Créditos: 3"),               "3",  "simple Créditos");
assert.equal(extractCredits("Credits: 2"),                "2",  "English Credits");
assert.equal(extractCredits("No hay nada útil aquí"),     null, "should return null when absent");
console.log("  PASS: credits regex");

// ─────────────────────────────────────────────────────────────────────────────
// C) Hours extraction — extended patterns
// ─────────────────────────────────────────────────────────────────────────────
const hoursRe1 = /(?:horas?\s+(?:te[oó]ricas?|pr[aá]cticas?|semanales?|totales?|lectivas?))\s*[:\s=]+(\d+(?:[.,]\d+)?)/i;
const hoursRe2 = /(?:total\s+de\s+horas?|horas?\s+totales?|carga\s+horaria)\s*[:\s=]+(\d+(?:[.,]\d+)?)/i;
const hoursRe3 = /(?:horas?|hours?)\s*[:\s=]+(\d+(?:[.,]\d+)?)/i;

function extractHours(text: string): string | null {
  return hoursRe1.exec(text)?.[1] ?? hoursRe2.exec(text)?.[1] ?? hoursRe3.exec(text)?.[1] ?? null;
}

assert.equal(extractHours("Horas Semanales: 4"),    "4", "Horas Semanales");
assert.equal(extractHours("Horas Teóricas: 2"),     "2", "Horas Teóricas");
assert.equal(extractHours("Total de Horas: 48"),    "48","Total de Horas");
assert.equal(extractHours("Carga Horaria: 64"),     "64","Carga Horaria");
assert.equal(extractHours("Horas: 3"),              "3", "simple Horas");
console.log("  PASS: hours regex");

// ─────────────────────────────────────────────────────────────────────────────
// A) Paywalled domains
// ─────────────────────────────────────────────────────────────────────────────
const PAYWALLS = new Set(["scribd.com","coursehero.com","studocu.com","chegg.com","docsity.com"]);
const isPW = (d: string) => PAYWALLS.has(d) || [...PAYWALLS].some(p => d.endsWith(`.${p}`));
assert.ok(isPW("scribd.com"),           "scribd blocked");
assert.ok(isPW("es.scribd.com"),        "scribd subdomain blocked");
assert.ok(!isPW("utp.edu.pe"),          "edu domain allowed");
assert.ok(!isPW("files.utp.edu.pe"),    "edu subdomain allowed");
console.log("  PASS: paywalled-domain filter");

console.log("\n✓ All autoFindSyllabus tests passed");
