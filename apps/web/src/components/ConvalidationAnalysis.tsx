import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

interface Suggestion {
  umaSyllabusId: string;
  umaSyllabusName: string;
  program: string | null;
  semester: string | null;
  score: number;
  nameSimilarity: number;       // 0–1
  lowNameConfidence: boolean;
  reasons: string[];
  matchedTopics: string[];
  missingTopics: string[];
  externalCredits: unknown;
  umaCredits: unknown;
}

/** Suggestions with nameSimilarity >= this appear in the main list with Accept enabled. */
const HIGH_NAME_SIM = 0.75;

interface DocResult {
  externalDocumentId: string;
  originalName: string;
  externalCourseName: unknown;
  suggestions: Suggestion[];
  error?: string;
}

interface Props {
  requestId: string;
  onAccept: (externalDocumentId: string, umaSyllabusId: string, score: number) => Promise<void>;
}

function ScoreBadge({ score }: { score: number }) {
  const [bg, text] = score >= 85
    ? ["bg-green-100 text-green-800 border-green-300", "✓"]
    : score >= 70
    ? ["bg-amber-100 text-amber-800 border-amber-300", "~"]
    : ["bg-red-100 text-red-700 border-red-300", "✗"];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold ${bg}`}>
      {text} {score}
    </span>
  );
}

function EvidenceRow({ s, expanded, onToggle }: { s: Suggestion; expanded: boolean; onToggle: () => void }) {
  return (
    <div>
      <button onClick={onToggle} className="text-xs text-ink/50 underline">
        {expanded ? "▴ Ocultar evidencia" : "▾ Ver evidencia"}
      </button>
      {expanded && (
        <div className="mt-2 space-y-2 text-xs">
          <div className="rounded bg-ink/5 p-2">
            {s.reasons.map((r, i) => <div key={i}>{r}</div>)}
          </div>
          {s.matchedTopics.length > 0 && (
            <div>
              <span className="font-medium text-green-700">Temas coincidentes: </span>
              {s.matchedTopics.join(" · ")}
            </div>
          )}
          {s.missingTopics.length > 0 && (
            <div>
              <span className="font-medium text-amber-700">Temas faltantes: </span>
              {s.missingTopics.join(" · ")}
            </div>
          )}
          <div className="text-ink/50">
            Créditos externo: <span className={s.externalCredits == null ? "text-amber-600 italic" : ""}>
              {s.externalCredits != null ? String(s.externalCredits) : "No encontrado en el documento"}
            </span>
            {" · "}
            Créditos UMA: {String(s.umaCredits ?? "—")}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ConvalidationAnalysis({ requestId, onAccept }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<DocResult[]>([]);
  const [error, setError] = useState("");
  const [accepting, setAccepting] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [noEmbeddingsWarning, setNoEmbeddingsWarning] = useState(false);
  const [usingUnverified, setUsingUnverified] = useState(false);

  // Auto-load stored suggestions (written by worker after verify)
  useEffect(() => {
    apiFetch<{ ok: true; suggestions: Array<Record<string, unknown>> }>(
      `/requests/${requestId}/convalidation/suggestions`,
    ).then((r) => {
      if (!r.suggestions?.length) return;
      // Group by externalDocumentId
      const grouped = new Map<string, DocResult>();
      for (const s of r.suggestions) {
        const payload = (s.payloadJson ?? {}) as Record<string, unknown>;
        const extDocId = s.externalDocumentId as string;
        const extDoc = s.externalDocument as { originalName: string } | undefined;
        if (!grouped.has(extDocId)) {
          grouped.set(extDocId, {
            externalDocumentId: extDocId,
            originalName: extDoc?.originalName ?? extDocId,
            externalCourseName: (payload.externalJson as Record<string, unknown>)?.courseName,
            suggestions: [],
          });
        }
        const umaSyllabus = s.umaSyllabus as { originalName: string; program: string|null; semester: string|null } | undefined;
        grouped.get(extDocId)!.suggestions.push({
          umaSyllabusId: s.umaSyllabusId as string,
          umaSyllabusName: umaSyllabus?.originalName ?? "",
          program: umaSyllabus?.program ?? null,
          semester: umaSyllabus?.semester ?? null,
          score: s.score as number,
          nameSimilarity: (payload.nameSimilarity as number) ?? 0,
          lowNameConfidence: (payload.lowNameConfidence as boolean) ?? false,
          reasons: (payload.reasons as string[]) ?? [],
          matchedTopics: (payload.matchedTopics as string[]) ?? [],
          missingTopics: (payload.missingTopics as string[]) ?? [],
          externalCredits: (payload.externalJson as Record<string, unknown>)?.credits,
          umaCredits: (payload.umaJson as Record<string, unknown>)?.credits,
        });
      }
      if (grouped.size > 0) {
        setResults([...grouped.values()]);
        setOpen(true);
      }
    }).catch(() => {/* no stored results yet */});
  }, [requestId]);

  async function handleAnalyze() {
    setLoading(true); setError(""); setResults([]); setNoEmbeddingsWarning(false);
    try {
      const res = await apiFetch<{ ok: true; results: DocResult[]; usingUnverified?: boolean }>(
        `/requests/${requestId}/convalidation/analyze`,
        { method: "POST", body: JSON.stringify({ topK: 10 }) },
      );
      setResults(res.results);
      if (res.usingUnverified) setNoEmbeddingsWarning(false); // clear old warning
      setUsingUnverified(res.usingUnverified ?? false);
      setOpen(true);
      // Warn if all suggestions are empty (no embeddings indexed)
      const hasSuggestions = res.results.some((r) => r.suggestions?.length > 0);
      if (!hasSuggestions) setNoEmbeddingsWarning(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally { setLoading(false); }
  }

  async function handleAccept(docId: string, s: Suggestion) {
    setAccepting(`${docId}-${s.umaSyllabusId}`);
    try {
      await onAccept(docId, s.umaSyllabusId, s.score);
    } finally { setAccepting(null); }
  }

  const toggleEvidence = (key: string) =>
    setExpanded((e) => ({ ...e, [key]: !e[key] }));

  return (
    <div className="mb-8 rounded-md border border-blue-200 bg-blue-50/30 p-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold text-sm text-blue-900">🧮 Análisis de Convalidación (IA)</h2>
        <div className="flex gap-2">
          {results.length > 0 && (
            <button onClick={() => setOpen((o) => !o)}
              className="text-xs text-blue-600 underline">
              {open ? "Ocultar" : "Ver resultados"}
            </button>
          )}
          <button onClick={handleAnalyze} disabled={loading}
            className="rounded-md bg-blue-700 text-white px-3 py-1.5 text-xs font-medium hover:bg-blue-800 disabled:opacity-50">
            {loading ? "Analizando… (puede tardar ~30s)" : "▶ Analizar convalidación"}
          </button>
        </div>
      </div>

      <p className="text-xs text-blue-800/70 mb-2">
        Compara sílabos externos vs catálogo UMA usando embeddings + LLM.
        La IA sugiere; <strong>nunca aprueba automáticamente</strong>.
      </p>

      {error && <p className="text-xs text-red-600 mb-2">{error}</p>}

      {noEmbeddingsWarning && (
        <div className="rounded-md bg-amber-50 border border-amber-300 p-3 text-xs text-amber-800">
          ⚠ No hay sílabos UMA indexados. Ve al Panel Admin → Index embeddings primero.
        </div>
      )}

      {usingUnverified && (
        <div className="rounded-md bg-amber-50 border border-amber-300 p-3 text-xs text-amber-800 mt-2">
          ⚠ Ningún sílabo ha sido confirmado todavía. El análisis usa todos los documentos SILABOS sin verificar.
          Confirma cada sílabo arriba para resultados más fiables.
        </div>
      )}

      {open && results.map((docResult) => {
        const allSuggestions = docResult.suggestions ?? [];
        const main  = allSuggestions.filter((s) => s.nameSimilarity >= HIGH_NAME_SIM);
        const other = allSuggestions.filter((s) => s.nameSimilarity < HIGH_NAME_SIM);
        const bestScore = main[0]?.score ?? 0;
        const isConfident = main.length > 0 && bestScore >= 70;

        const renderCard = (s: Suggestion, si: number, isBest: boolean, disabled: boolean) => {
          const key = `${docResult.externalDocumentId}-${s.umaSyllabusId}`;
          return (
            <div key={s.umaSyllabusId}
              className={`mb-2 rounded-md border p-3 text-sm ${
                isBest ? "border-blue-300 bg-white" : "border-ink/10 bg-white/50"
              } ${disabled ? "opacity-70" : ""}`}>
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <ScoreBadge score={s.score} />
                    <span className="font-medium text-xs truncate">{s.umaSyllabusName}</span>
                    {isBest && isConfident && (
                      <span className="text-xs text-blue-600 font-semibold">Mejor coincidencia</span>
                    )}
                    {/* nameSimilarity chip */}
                    <span className={`rounded px-1 py-0 text-[10px] font-medium ${
                      s.nameSimilarity >= HIGH_NAME_SIM
                        ? "bg-green-100 text-green-700"
                        : s.nameSimilarity >= 0.4
                        ? "bg-amber-100 text-amber-700"
                        : "bg-red-100 text-red-600"
                    }`}>
                      nombre {Math.round(s.nameSimilarity * 100)}%
                    </span>
                  </div>
                  <div className="text-xs text-ink/50 mt-0.5">
                    {[s.program, s.semester].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  {disabled ? (
                    <span className="text-xs text-ink/30 italic px-2 py-0.5">Aceptar deshabilitado</span>
                  ) : (
                    <button
                      onClick={() => handleAccept(docResult.externalDocumentId, s)}
                      disabled={accepting === key}
                      className="rounded bg-green-600 text-white px-2 py-0.5 text-xs hover:bg-green-700 disabled:opacity-50">
                      {accepting === key ? "…" : "Aceptar"}
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-1.5">
                <EvidenceRow
                  s={s}
                  expanded={!!expanded[key]}
                  onToggle={() => toggleEvidence(key)}
                />
              </div>
            </div>
          );
        };

        return (
          <div key={docResult.externalDocumentId} className="mt-4">
            <div className="text-xs font-semibold text-ink/70 mb-2">
              📄 {docResult.originalName}
              {docResult.externalCourseName && (
                <span className="ml-2 text-ink/50">→ {String(docResult.externalCourseName)}</span>
              )}
            </div>

            {docResult.error && (
              <p className="text-xs text-red-600">{docResult.error}</p>
            )}

            {/* No confident matches */}
            {main.length === 0 && !docResult.error && (
              <p className="text-xs text-ink/50">
                Sin coincidencias confiables por nombre ({other.length > 0 ? "ver abajo" : "ninguna encontrada"}).
              </p>
            )}

            {main.length > 0 && !isConfident && (
              <div className="mb-2 rounded-md bg-amber-50 border border-amber-300 p-2 text-xs text-amber-800">
                ⚠ Sin coincidencia confiable — mejor puntuación: {bestScore}/100
              </div>
            )}

            {/* Main suggestions (name ≥ 75%) */}
            {main.map((s, si) => renderCard(s, si, si === 0, false))}

            {/* Other suggestions (name < 75%) — collapsed */}
            {other.length > 0 && (
              <details className="mt-1">
                <summary className="cursor-pointer text-xs text-ink/40 hover:text-ink/60 select-none">
                  ▸ Otras coincidencias (similitud de nombre baja) — {other.length}
                </summary>
                <div className="mt-1 pl-2 border-l border-ink/10">
                  {other.map((s, si) => renderCard(s, si, false, true))}
                </div>
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}
