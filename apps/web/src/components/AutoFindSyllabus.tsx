import { useState } from "react";
import { apiFetch } from "../lib/api";

type ResultQuality = "OFFICIAL_PDF" | "OFFICIAL_PAGE" | "UNOFFICIAL_PDF" | "UNOFFICIAL_PAGE" | "PAYWALLED";

interface SearchResult {
  title: string;
  url: string;
  cleanUrl: string;
  domain: string;
  snippet: string;
  source: string;
  isPdfLikely: boolean;
  isPaywalled: boolean;
  resultQuality: ResultQuality;
}

const QUALITY_BADGE: Record<ResultQuality, { label: string; cls: string }> = {
  OFFICIAL_PDF:   { label: "Oficial PDF",  cls: "bg-green-100 text-green-800 border border-green-300" },
  OFFICIAL_PAGE:  { label: "Oficial Web",  cls: "bg-blue-100 text-blue-800 border border-blue-300" },
  UNOFFICIAL_PDF: { label: "PDF",          cls: "bg-green-50 text-green-700 border border-green-200" },
  UNOFFICIAL_PAGE:{ label: "Web",          cls: "bg-ink/10 text-ink/50" },
  PAYWALLED:      { label: "Bloqueado",    cls: "bg-red-100 text-red-600 border border-red-200" },
};

interface Props {
  requestId: string;
  publicToken?: string;
  onAttached: () => void;
}

export default function AutoFindSyllabus({ requestId, publicToken, onAttached }: Props) {
  const [university, setUniversity]       = useState("");
  const [course, setCourse]               = useState("");
  const [program, setProgram]             = useState("");
  const [year, setYear]                   = useState("");
  const [officialDomain, setOfficialDomain] = useState("");
  const [results, setResults]       = useState<SearchResult[]>([]);
  const [searching, setSearching]   = useState(false);
  const [attaching, setAttaching]   = useState<string | null>(null);
  const [error, setError]           = useState("");
  const [success, setSuccess]       = useState("");
  const [showPaywalled, setShowPaywalled] = useState(false);
  const [pdfOnly, setPdfOnly]            = useState(false);

  const searchPath = publicToken ? "/public/syllabus/search" : "/syllabus/search";
  const attachPath = publicToken ? "/public/syllabus/attach" : "/syllabus/attach";
  const extraHeaders: Record<string, string> = publicToken ? { Authorization: `Bearer ${publicToken}` } : {};

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setSuccess(""); setSearching(true); setResults([]);
    try {
      const res = await apiFetch<{ ok: true; results: SearchResult[] }>(searchPath, {
        method: "POST",
        body: JSON.stringify({ universityName: university, courseName: course, program: program || undefined, year: year || undefined, officialDomain: officialDomain || undefined }),
        headers: { "Content-Type": "application/json", ...extraHeaders },
      });
      setResults(res.results);
      if (res.results.length === 0) setError("Sin resultados. Intenta con otros términos.");
    } catch (err) { setError(err instanceof Error ? err.message : "Search error"); }
    finally { setSearching(false); }
  }

  async function handleAttach(result: SearchResult) {
    // Always send cleanUrl so DB never stores a DDG redirect
    const urlToSend = result.cleanUrl || result.url;
    setAttaching(urlToSend); setError(""); setSuccess("");
    try {
      await apiFetch(attachPath, {
        method: "POST",
        body: JSON.stringify({
          requestId,
          url: urlToSend,
          originalName: result.title.slice(0, 80),
          officialDomain: officialDomain || undefined,
        }),
        headers: { "Content-Type": "application/json", ...extraHeaders },
      });
      setSuccess(`Adjuntado: ${result.title}`);
      onAttached();
    } catch (err) { setError(err instanceof Error ? err.message : "Attach error"); }
    finally { setAttaching(null); }
  }

  const visible = results.filter((r) => {
    if (!showPaywalled && r.isPaywalled) return false;
    if (pdfOnly && !r.isPdfLikely) return false;
    return true;
  });

  const hiddenCount = results.length - visible.length;

  return (
    <div className="rounded-md border border-ink/10 p-4">
      <h3 className="font-semibold text-sm mb-3">🔍 Auto-Find Syllabus</h3>

      <form onSubmit={handleSearch} className="grid grid-cols-2 gap-2 mb-3">
        <input value={university} onChange={(e) => setUniversity(e.target.value)}
          placeholder="Universidad (ej. UNMSM)" required
          className="col-span-2 rounded-md border border-ink/20 px-2 py-1.5 text-sm outline-none focus:border-brass" />
        <input value={course} onChange={(e) => setCourse(e.target.value)}
          placeholder="Asignatura / Course name" required
          className="rounded-md border border-ink/20 px-2 py-1.5 text-sm outline-none focus:border-brass" />
        <input value={program} onChange={(e) => setProgram(e.target.value)}
          placeholder="Programa (opcional)"
          className="rounded-md border border-ink/20 px-2 py-1.5 text-sm outline-none focus:border-brass" />
        <input value={year} onChange={(e) => setYear(e.target.value)}
          placeholder="Año (opcional)"
          className="rounded-md border border-ink/20 px-2 py-1.5 text-sm outline-none focus:border-brass" />
        <input value={officialDomain} onChange={(e) => setOfficialDomain(e.target.value)}
          placeholder="Dominio oficial (ej: unmsm.edu.pe)"
          className="rounded-md border border-ink/20 px-2 py-1.5 text-sm outline-none focus:border-brass" />
        <button type="submit" disabled={searching}
          className="rounded-md bg-ink text-sand px-3 py-1.5 text-sm disabled:opacity-50 hover:bg-ink/90">
          {searching ? "Buscando…" : "Buscar"}
        </button>
      </form>

      {error   && <p className="text-xs text-red-600 mb-2">{error}</p>}
      {success && <p className="text-xs text-green-700 mb-2">✓ {success}</p>}

      {/* Domain mismatch warning */}
      {results.length > 0 && (results as (typeof results[0] & { domainMismatch?: boolean })[]).every((r) => r.domainMismatch) && (
        <div className="mb-2 rounded-md bg-amber-50 border border-amber-300 p-2 text-xs text-amber-800">
          ⚠ Ningún resultado coincide con el dominio oficial &ldquo;{officialDomain}&rdquo;. Mostrando todos.
          Si los resultados son mayormente bloqueados, <strong>sube el sílabo manualmente</strong>.
        </div>
      )}

      {results.length > 0 && (
        <>
          {/* Filter bar */}
          <div className="flex items-center gap-4 mb-2 text-xs text-ink/60">
            <label className="flex items-center gap-1 cursor-pointer select-none">
              <input type="checkbox" checked={pdfOnly} onChange={(e) => setPdfOnly(e.target.checked)} />
              Solo PDF/DOC
            </label>
            <label className="flex items-center gap-1 cursor-pointer select-none">
              <input type="checkbox" checked={showPaywalled} onChange={(e) => setShowPaywalled(e.target.checked)} />
              Mostrar bloqueados ({results.filter((r) => r.isPaywalled).length})
            </label>
            {hiddenCount > 0 && (
              <span className="ml-auto text-ink/40">{hiddenCount} oculto{hiddenCount > 1 ? "s" : ""}</span>
            )}
          </div>

          <ul className="space-y-2 max-h-80 overflow-y-auto">
            {visible.map((r, i) => (
              <li key={i} className={`text-sm border rounded-md p-2 ${r.isPaywalled ? "border-red-200 bg-red-50/30" : "border-ink/10 hover:bg-ink/[0.02]"}`}>
                {/* Title + quality badge */}
                <div className="flex items-start gap-1.5 flex-wrap">
                  <span className="font-medium text-xs flex-1 min-w-0 truncate">{r.title}</span>
                  {(() => {
                    const q = QUALITY_BADGE[r.resultQuality ?? "UNOFFICIAL_PAGE"];
                    return <span className={`shrink-0 rounded px-1 py-0 text-[10px] font-semibold ${q.cls}`}>{q.label}</span>;
                  })()}
                </div>

                {/* Domain + clean URL */}
                <div className="mt-0.5 text-[11px] text-ink/40 truncate">
                  <span className="font-medium text-ink/60">{r.domain}</span>
                  {" · "}
                  <span className="font-mono">{r.cleanUrl.length > 60 ? r.cleanUrl.slice(0, 60) + "…" : r.cleanUrl}</span>
                </div>

                {r.snippet && (
                  <div className="text-xs text-ink/50 mt-0.5 line-clamp-2">{r.snippet}</div>
                )}

                {/* Actions */}
                <div className="flex items-center gap-2 mt-1.5">
                  <a href={r.cleanUrl} target="_blank" rel="noreferrer"
                    className="text-xs text-brass underline">Ver ↗</a>
                  <button
                    onClick={() => handleAttach(r)}
                    disabled={attaching === (r.cleanUrl || r.url) || r.isPaywalled}
                    title={r.isPaywalled ? "Sitio bloqueado / paywall" : "Adjuntar a la solicitud"}
                    className="ml-auto shrink-0 rounded bg-brass text-white px-2 py-0.5 text-xs disabled:opacity-40">
                    {attaching === (r.cleanUrl || r.url) ? "Adjuntando…" : "Adjuntar"}
                  </button>
                </div>
              </li>
            ))}

            {visible.length === 0 && (
              <li className="text-xs text-ink/40 text-center py-3">
                Sin resultados visibles. Desmarca los filtros para ver más.
              </li>
            )}
          </ul>
        </>
      )}
    </div>
  );
}
