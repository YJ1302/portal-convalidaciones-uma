import fs from "fs";
import path from "path";

interface ExtractionResult {
  extractedText: string;
  extractedJson: Record<string, unknown>;
}

const MAX_TEXT = 200_000;

// ── field regexes ───────────────────────────────────────────────────────────
function parseFields(text: string): Record<string, unknown> {
  const get = (re: RegExp) => { const m = re.exec(text); return m?.[1]?.trim() ?? null; };

  const universityName =
    get(/(?:universidad|institución)[:\s]+([^\n]{3,80})/i) ??
    get(/institution[:\s]+([^\n]{3,80})/i);

  const courseName =
    get(/(?:denominaci[oó]n|nombre\s+de\s+(?:la\s+)?(?:asignatura|curso|materia))[:\s]+([^\n]{3,80})/i) ??
    get(/(?:asignatura|course|curso|materia)[:\s]+([^\n]{3,80})/i);

  const courseCode =
    get(/(?:c[oó]digo|code|clave|c[oó]d\.?)\s*[:\s]+([A-Z0-9][\w\-]{1,19})/i);

  // Credits: extended Spanish patterns before the simple fallback
  const creditsRaw =
    get(/(?:n[°º]\s*cr[eé]ditos?|cr[eé]ditaje|cr[eé]ditos?\s+acad[eé]micos?|cr[eé]ditos?\s+totales?|total\s+de\s+cr[eé]ditos?)\s*[:\s=]+(\d+(?:[.,]\d+)?)/i) ??
    get(/(?:cr[eé]ditos?|credits?|unidades?\s+de\s+cr[eé]dito)\s*[:\s=]+(\d+(?:[.,]\d+)?)/i) ??
    get(/\b(\d{1,2})\s+cr[eé]ditos?\b/i);

  // Hours: extended patterns
  const hoursRaw =
    get(/(?:horas?\s+(?:te[oó]ricas?|pr[aá]cticas?|semanales?|totales?|lectivas?))\s*[:\s=]+(\d+(?:[.,]\d+)?)/i) ??
    get(/(?:total\s+de\s+horas?|horas?\s+totales?|carga\s+horaria)\s*[:\s=]+(\d+(?:[.,]\d+)?)/i) ??
    get(/(?:horas?|hours?)\s*[:\s=]+(\d+(?:[.,]\d+)?)/i);

  // Topics: numbered/bulleted content sections (incl. roman numerals and modules)
  const topicRe = /(?:Unidad|Tema|Unit|Topic|M[oó]dulo|Bloque)\s+(?:[IVX]+|\d+)[:\.\-]\s*([^\n]{5,100})/gi;
  const topics: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = topicRe.exec(text)) !== null && topics.length < 20) {
    topics.push(m[1].trim());
  }

  return {
    universityName,
    courseName,
    courseCode,
    credits: creditsRaw ? Number(creditsRaw.replace(",", ".")) : null,
    hours: hoursRaw ? Number(hoursRaw.replace(",", ".")) : null,
    topics: topics.length ? topics : null,
    extractionMethod: "regex",
  };
}

export async function extractDocument(filePath: string, mimeType: string): Promise<ExtractionResult> {
  const ext = path.extname(filePath).toLowerCase();

  // PDF
  if (mimeType.includes("pdf") || ext === ".pdf") {
    try {
      const { createRequire } = await import("module");
      const require = createRequire(import.meta.url);
      const pdfParse = require("pdf-parse");
      const buf = fs.readFileSync(filePath);
      const data = await pdfParse(buf);
      const text = (data.text as string).slice(0, MAX_TEXT);
      return { extractedText: text, extractedJson: parseFields(text) };
    } catch (e) {
      return { extractedText: "", extractedJson: { error: String(e) } };
    }
  }

  // DOCX
  if (mimeType.includes("word") || ext === ".docx" || ext === ".doc") {
    try {
      const mammoth = (await import("mammoth")).default;
      const result = await mammoth.extractRawText({ path: filePath });
      const text = result.value.slice(0, MAX_TEXT);
      return { extractedText: text, extractedJson: parseFields(text) };
    } catch (e) {
      return { extractedText: "", extractedJson: { error: String(e) } };
    }
  }

  // HTML / plain text
  if (mimeType.includes("html") || mimeType.includes("text") || ext === ".html" || ext === ".txt") {
    const raw = fs.readFileSync(filePath, "utf8");
    const text = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, MAX_TEXT);
    return { extractedText: text, extractedJson: parseFields(text) };
  }

  // Images / unsupported
  return {
    extractedText: "",
    extractedJson: { note: "image_ocr_not_enabled", mimeType },
  };
}
