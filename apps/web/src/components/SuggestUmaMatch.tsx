import { useState } from "react";
import { apiFetch } from "../lib/api";

interface MatchResult {
  umaSyllabusId: string;
  score: number;
  originalName: string;
  program: string | null;
  semester: string | null;
  courseName: unknown;
  courseCode: unknown;
  credits: unknown;
  hours: unknown;
}

interface Props {
  requestId: string;
  documentId: string;
  documentName: string;
  onSelected?: () => void;
}

export default function SuggestUmaMatch({ requestId, documentId, documentName, onSelected }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<MatchResult[]>([]);
  const [selecting, setSelecting] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState<string | null>(null);

  async function handleSuggest() {
    setError(""); setLoading(true); setResults([]); setOpen(true); setDone(null);
    try {
      const res = await apiFetch<{ ok: true; results: MatchResult[] }>(
        `/requests/${requestId}/match/uma-syllabus`,
        { method: "POST", body: JSON.stringify({ documentId }) },
      );
      setResults(res.results);
      if (res.results.length === 0) setError("No matches found. Import UMA syllabi first.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally { setLoading(false); }
  }

  async function handleSelect(r: MatchResult) {
    setSelecting(r.umaSyllabusId);
    try {
      await apiFetch(`/requests/${requestId}/equivalency`, {
        method: "POST",
        body: JSON.stringify({ externalDocumentId: documentId, umaSyllabusId: r.umaSyllabusId, score: r.score }),
      });
      setDone(`Equivalencia guardada: ${r.originalName}`);
      onSelected?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally { setSelecting(null); }
  }

  return (
    <div className="mt-2">
      <button
        onClick={open ? () => setOpen(false) : handleSuggest}
        disabled={loading}
        className="rounded bg-ink/10 hover:bg-ink/20 px-2 py-0.5 text-xs transition disabled:opacity-50"
      >
        {loading ? "Buscando coincidencias…" : open ? "Ocultar" : "🔗 Sugerir equivalencia UMA"}
      </button>

      {open && (
        <div className="mt-2 rounded-md border border-ink/10 p-3 space-y-2 bg-white">
          <p className="text-xs font-medium text-ink/60">Coincidencias UMA para: <em>{documentName}</em></p>
          {error && <p className="text-xs text-red-600">{error}</p>}
          {done && <p className="text-xs text-green-700">✓ {done}</p>}
          {results.map((r) => (
            <div key={r.umaSyllabusId}
              className="flex items-start justify-between gap-2 rounded border border-ink/10 p-2 text-xs hover:bg-ink/[0.02]">
              <div className="space-y-0.5 min-w-0">
                <p className="font-medium truncate">{r.originalName}</p>
                <p className="text-ink/50">
                  {[r.program, r.semester].filter(Boolean).join(" · ")}
                  {r.courseName ? ` · ${r.courseName}` : ""}
                  {r.credits ? ` · ${r.credits} cr` : ""}
                </p>
                <p className="text-brass font-semibold">Score: {(r.score * 100).toFixed(1)}%</p>
              </div>
              <button
                onClick={() => handleSelect(r)}
                disabled={!!selecting}
                className="shrink-0 rounded bg-brass text-white px-2 py-1 text-xs disabled:opacity-50"
              >
                {selecting === r.umaSyllabusId ? "…" : "Seleccionar"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
