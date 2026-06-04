const STOPWORDS = new Set([
  "de","la","el","en","y","a","los","las","con","del","que","se","por","para","un","una",
  "es","al","su","sus","como","más","pero","o","e","también","this","the","and","for","of",
  "to","in","is","on","with","are","at","be","as","an","it","not","or","by","from","was",
]);

export function tokenize(text: string): string[] {
  return text.toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "") // strip accents
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

type TfMap = Map<string, number>;

function tf(tokens: string[]): TfMap {
  const m = new Map<string, number>();
  for (const t of tokens) m.set(t, (m.get(t) ?? 0) + 1);
  return m;
}

export function cosine(aTokens: string[], bTokens: string[]): number {
  if (!aTokens.length || !bTokens.length) return 0;
  const a = tf(aTokens);
  const b = tf(bTokens);
  let dot = 0, magA = 0, magB = 0;
  for (const [t, v] of a) { magA += v * v; const bv = b.get(t); if (bv) dot += v * bv; }
  for (const [, v] of b) magB += v * v;
  if (!magA || !magB) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

/** Score boosted by course-name exact/partial overlap. */
export function syllabusScore(
  queryText: string,
  queryJson: Record<string, unknown>,
  umaSyllabusText: string,
  umaSyllabusJson: Record<string, unknown>,
): number {
  const qt = tokenize(queryText.slice(0, 20_000));
  const ut = tokenize(umaSyllabusText.slice(0, 20_000));
  let score = cosine(qt, ut);

  // boost if course names share tokens
  const qName = String(queryJson.courseName ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const uName = String(umaSyllabusJson.courseName ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (qName && uName) {
    const qTokens = new Set(qName.split(/\s+/).filter((t) => t.length > 2));
    const uTokens = uName.split(/\s+/).filter((t) => t.length > 2);
    const overlap = uTokens.filter((t) => qTokens.has(t)).length;
    if (overlap > 0) score += 0.2 * (overlap / Math.max(qTokens.size, uTokens.length));
  }

  // boost if course code matches
  const qCode = String(queryJson.courseCode ?? "").toUpperCase().trim();
  const uCode = String(umaSyllabusJson.courseCode ?? "").toUpperCase().trim();
  if (qCode && uCode && qCode === uCode) score += 0.3;

  return Math.min(score, 1);
}
