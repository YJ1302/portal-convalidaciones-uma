import fetch from "node-fetch";

export type ResultQuality = "OFFICIAL_PDF" | "OFFICIAL_PAGE" | "UNOFFICIAL_PDF" | "UNOFFICIAL_PAGE" | "PAYWALLED";

export interface SearchResult {
  title: string;
  url: string;        // original URL from search engine
  cleanUrl: string;   // decoded real target URL (never a DDG redirect)
  domain: string;
  snippet: string;
  source: string;
  isPdfLikely: boolean;
  isPaywalled: boolean;
  resultQuality: ResultQuality;
}

const ALLOWED_CT = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/html",
  "text/plain",
];

const PAYWALL_DOMAINS = new Set([
  "scribd.com", "es.scribd.com", "coursehero.com", "studocu.com",
  "chegg.com", "academia.edu", "researchgate.net", "slideshare.net",
  "dokumen.tips", "docplayer.net", "docsity.com",
]);

const PDF_EXTENSIONS = /\.(pdf|docx?)([\?#]|$)/i;

/** Decode DuckDuckGo /l/?uddg=... redirect into the real URL. */
function decodeDdgRedirect(href: string): string {
  try {
    if (!href.includes("duckduckgo.com")) return href;
    const u = new URL(href.startsWith("/") ? `https://duckduckgo.com${href}` : href);
    const uddg = u.searchParams.get("uddg");
    if (uddg) return decodeURIComponent(uddg);
    // /l/ path without param — try rut param
    const rut = u.searchParams.get("rut");
    if (rut) return decodeURIComponent(rut.split("-")[0]);
  } catch { /* ignore */ }
  return href;
}

function extractDomain(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

/** Normalise a domain/URL for comparison: strip protocol and www. */
export function normDomain(s: string): string {
  return s.replace(/^https?:\/\//, "").replace(/^www\./, "").toLowerCase().split("/")[0];
}

/** Does `domain` match or is a subdomain of `official`? */
export function isOfficialDomain(domain: string, official: string): boolean {
  const d = normDomain(domain), o = normDomain(official);
  return d === o || d.endsWith(`.${o}`);
}

function enrichResult(raw: { title: string; href: string; snippet: string; source: string }): Omit<SearchResult, "resultQuality"> {
  const cleanUrl = decodeDdgRedirect(raw.href);
  const domain = extractDomain(cleanUrl);
  const isPdfLikely = PDF_EXTENSIONS.test(cleanUrl);
  const isPaywalled = PAYWALL_DOMAINS.has(domain) ||
    [...PAYWALL_DOMAINS].some((d) => domain.endsWith(`.${d}`));
  return { title: raw.title, url: raw.href, cleanUrl, domain, snippet: raw.snippet, source: raw.source, isPdfLikely, isPaywalled };
}

function computeQuality(r: Omit<SearchResult, "resultQuality">, officialDomain?: string): ResultQuality {
  if (r.isPaywalled) return "PAYWALLED";
  const official = officialDomain ? isOfficialDomain(r.domain, officialDomain) : false;
  if (official && r.isPdfLikely) return "OFFICIAL_PDF";
  if (official) return "OFFICIAL_PAGE";
  return r.isPdfLikely ? "UNOFFICIAL_PDF" : "UNOFFICIAL_PAGE";
}

const EDU_PATTERNS = [/\.edu($|\.)/, /\.ac\./, /\.gob\./, /\.edu\.\w{2}$/, /universit/i, /univ\./i];
function isEduDomain(domain: string) { return EDU_PATTERNS.some((re) => re.test(domain)); }

export async function searchSyllabus(params: {
  universityName: string;
  courseName: string;
  program?: string;
  year?: string;
  officialDomain?: string;
  /** Override the auto-built query entirely (e.g. for malla curricular fallback). */
  rawQuery?: string;
}): Promise<SearchResult[]> {
  // Build query: always include syllabus-specific terms + prefer PDF
  const q = params.rawQuery ?? [
    params.officialDomain ? `site:${params.officialDomain}` : params.universityName,
    params.courseName,
    params.program,
    "sílabo OR silabo OR syllabus pdf",
    params.year,
  ].filter(Boolean).join(" ");

  let rawResults = process.env.SERPAPI_KEY
    ? await searchViaSerpApi(q, process.env.SERPAPI_KEY)
    : await searchViaDuckDuckGo(q);

  // Attach quality labels (requires officialDomain context)
  let results: SearchResult[] = rawResults.map((r) => ({
    ...r,
    resultQuality: computeQuality(r, params.officialDomain),
  }));

  // A) If officialDomain provided: hard-filter to official results
  if (params.officialDomain) {
    const officialResults = results.filter(
      (r) => r.resultQuality === "OFFICIAL_PDF" || r.resultQuality === "OFFICIAL_PAGE",
    );
    if (officialResults.length > 0) return officialResults;
    // Nothing matches → return all flagged so UI can warn
    return results.map((r) => ({ ...r, domainMismatch: true } as SearchResult));
  }

  // B) No officialDomain: sort — official-style PDFs first, paywalled last
  results.sort((a, b) => {
    const score = (r: SearchResult) =>
      (isEduDomain(r.domain) ? 4 : 0) + (r.isPdfLikely ? 2 : 0) + (r.isPaywalled ? -3 : 0);
    return score(b) - score(a);
  });
  return results;
}

async function searchViaDuckDuckGo(q: string): Promise<Omit<SearchResult, "resultQuality">[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; UMA-Convalidaciones/1.0)" },
    signal: AbortSignal.timeout(12000),
    redirect: "follow",
  });
  const html = await res.text();

  // DDG HTML result: href is /l/?uddg=<encoded-url>
  const linkRe = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;

  const raws: Array<{ href: string; title: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null && raws.length < 15) {
    raws.push({ href: m[1], title: m[2].replace(/<[^>]+>/g, "").trim() });
  }
  const snippets: string[] = [];
  while ((m = snippetRe.exec(html)) !== null) {
    snippets.push(m[1].replace(/<[^>]+>/g, "").trim());
  }

  return raws
    .map((r, i) => enrichResult({ ...r, snippet: snippets[i] ?? "", source: "DuckDuckGo" }))
    // Drop ads: after decoding, cleanUrl must not point back to duckduckgo
    .filter((r) => !r.cleanUrl.includes("duckduckgo.com"))
    .slice(0, 10);
}

async function searchViaSerpApi(q: string, key: string): Promise<Omit<SearchResult, "resultQuality">[]> {
  const url = `https://serpapi.com/search.json?q=${encodeURIComponent(q)}&api_key=${key}&num=10`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  const json = await res.json() as Record<string, unknown>;
  const organic = (json.organic_results as Array<Record<string, unknown>>) ?? [];
  return organic.slice(0, 10).map((r) =>
    enrichResult({
      href: String(r.link ?? ""),
      title: String(r.title ?? ""),
      snippet: String(r.snippet ?? ""),
      source: "SerpAPI",
    }),
  );
}

export async function fetchSyllabusContent(rawUrl: string): Promise<{
  buffer: Buffer; mimeType: string; filename: string; fetchFinalUrl: string;
}> {
  const url = decodeDdgRedirect(rawUrl);
  const MAX = 15 * 1024 * 1024;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; UMA-Convalidaciones/1.0)" },
    signal: AbortSignal.timeout(20000),
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`Fetch failed: ${res.status} ${url}`);

  // node-fetch gives the final URL after HTTP redirects
  const fetchFinalUrl: string = (res as unknown as { url: string }).url || url;

  const ct = (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0].trim();
  if (!ALLOWED_CT.some((a) => ct.startsWith(a.split("/")[0]) && ct.includes(a.split("/")[1]))) {
    throw new Error(`Content-type not allowed: ${ct}`);
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of res.body!) {
    const c = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += c.length;
    if (total > MAX) throw new Error("File exceeds 15 MB limit");
    chunks.push(c);
  }
  const buffer = Buffer.concat(chunks);

  // If HTML: scan all href/src for PDF/DOCX links; prefer same-domain
  if (ct.includes("html")) {
    const htmlText = buffer.toString("utf8");
    const pdfLinks: string[] = [];
    const hrefRe = /href="([^"]+\.(?:pdf|docx?)(?:[?#][^"]*)?)"/gi;
    let lm: RegExpExecArray | null;
    while ((lm = hrefRe.exec(htmlText)) !== null) {
      try {
        pdfLinks.push(lm[1].startsWith("http") ? lm[1] : new URL(lm[1], fetchFinalUrl).toString());
      } catch { /* skip malformed */ }
    }
    if (pdfLinks.length > 0) {
      // Prefer same-domain PDF links to avoid SSRF cross-site surprises
      const originHost = new URL(fetchFinalUrl).hostname;
      const sameDomain = pdfLinks.filter((l) => { try { return new URL(l).hostname === originHost; } catch { return false; } });
      const pdfUrl = sameDomain[0] ?? pdfLinks[0];
      return fetchSyllabusContent(pdfUrl); // recurse once; fetchFinalUrl will come from PDF fetch
    }
    // No PDF found — save HTML with low-confidence flag
    const urlPath = new URL(fetchFinalUrl).pathname;
    const filename = urlPath.split("/").pop() || "syllabus.html";
    return { buffer, mimeType: "text/html", filename: filename.includes(".") ? filename : filename + ".html", fetchFinalUrl };
  }

  const urlPath = new URL(fetchFinalUrl).pathname;
  const filename = urlPath.split("/").pop() || "syllabus";
  const ext = ct.includes("pdf") ? ".pdf" : ct.includes("word") ? ".docx" : ".bin";
  return { buffer, mimeType: ct, filename: filename.includes(".") ? filename : filename + ext, fetchFinalUrl };
}

export { ALLOWED_CT, decodeDdgRedirect as decodeDdgUrl };
