import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../lib/api";

interface Props {
  requestId: string;
  defaultUniversity?: string;
  onCollected: () => void;
}

type CollectState = "idle" | "collecting" | "done" | "failed";

interface CollectOutcome {
  passUsed: string;
  attached: number;
  docs: Array<{ docType: string; qualityLabel: string; mimeType: string }>;
  errors: string[];
  noneReason?: string;
}

const PASS_LABELS: Record<string, string> = {
  A:     "Dominio oficial (Pass A)",
  B:     "Búsqueda pública (Pass B)",
  MALLA: "Malla curricular (fallback)",
  NONE:  "Sin resultados",
};

export default function ExternalSyllabusCollector({ requestId, defaultUniversity = "", onCollected }: Props) {
  const [open, setOpen]             = useState(false);
  const [university, setUniversity] = useState(defaultUniversity);
  const [domain, setDomain]         = useState("");
  const [course, setCourse]         = useState("");
  const [program, setProgram]       = useState("");
  const [year, setYear]             = useState("");
  const [state, setState]           = useState<CollectState>("idle");
  const [outcome, setOutcome]       = useState<CollectOutcome | null>(null);
  const [error, setError]           = useState("");
  // Direct-link attach
  const [directUrl, setDirectUrl]   = useState("");
  const [attaching, setAttaching]   = useState(false);
  const pollRef     = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef<number>(0);

  function stopPolling() {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  }
  useEffect(() => () => stopPolling(), []);

  // ── Agent collect ────────────────────────────────────────────────────────────
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!university.trim()) return;
    setState("collecting"); setOutcome(null); setError("");
    startedAtRef.current = Date.now();

    try {
      await apiFetch(`/requests/${requestId}/external-syllabus/collect`, {
        method: "POST",
        body: JSON.stringify({
          universityName:  university.trim(),
          officialDomain:  domain.trim()   || undefined,
          courseName:      course.trim()   || undefined,
          program:         program.trim()  || undefined,
          year:            year.trim()     || undefined,
        }),
      });
    } catch (err) {
      setState("failed");
      setError(err instanceof Error ? err.message : "Error al iniciar recolección");
      return;
    }

    stopPolling();
    pollRef.current = setInterval(async () => {
      if (Date.now() - startedAtRef.current > 90_000) {
        stopPolling();
        setState("done");
        setOutcome({ passUsed: "?", attached: 0, docs: [], errors: ["Timeout — el agente puede seguir en segundo plano"] });
        onCollected();
        return;
      }
      try {
        const data = await apiFetch<{ ok: true; request: { events: Array<{ eventType: string; note: string | null; createdAt: string }> } }>(
          `/requests/${requestId}`,
        );
        const events = data.request.events ?? [];
        const done = events.find(
          (ev) => ev.eventType === "EXT_SYLLABUS_COLLECTED" &&
            new Date(ev.createdAt).getTime() > startedAtRef.current,
        );
        const failed = events.find(
          (ev) => ev.eventType === "EXT_SYLLABUS_COLLECT_FAILED" &&
            new Date(ev.createdAt).getTime() > startedAtRef.current,
        );
        if (done) {
          stopPolling();
          try { setOutcome(JSON.parse(done.note ?? "{}") as CollectOutcome); }
          catch { setOutcome({ passUsed: "?", attached: 0, docs: [], errors: [] }); }
          setState("done"); onCollected();
        } else if (failed) {
          stopPolling(); setState("failed");
          setError(failed.note ?? "Error desconocido"); onCollected();
        }
      } catch { /* ignore poll errors */ }
    }, 3000);
  }

  // ── Direct URL attach ────────────────────────────────────────────────────────
  async function handleDirectAttach(e: React.FormEvent) {
    e.preventDefault();
    const url = directUrl.trim();
    if (!url) return;
    setAttaching(true); setError("");
    try {
      await apiFetch("/syllabus/attach", {
        method: "POST",
        body: JSON.stringify({
          requestId,
          url,
          officialDomain: domain.trim() || undefined,
          originalName: course.trim() || undefined,
        }),
      });
      setDirectUrl("");
      onCollected();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al adjuntar");
    } finally { setAttaching(false); }
  }

  const noResults = state === "done" && outcome && outcome.attached === 0 && outcome.passUsed !== "MALLA";
  const mallaOnly = state === "done" && outcome && outcome.passUsed === "MALLA";

  return (
    <div className="rounded-md border border-violet-200 bg-violet-50/30 p-4 mt-4">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 text-sm font-semibold text-violet-800 hover:text-violet-900"
      >
        <span>{open ? "▾" : "▸"}</span> 🤖 Auto-collect sílabo externo
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-violet-700/80">
            El agente buscará sílabos públicos de la universidad. Pass B requiere
            <strong> nombre de asignatura</strong> y aplica filtro de relevancia para no adjuntar plantillas.
          </p>

          <form onSubmit={handleSubmit} className="grid grid-cols-2 gap-2">
            <input value={university} onChange={(e) => setUniversity(e.target.value)}
              placeholder="Universidad externa (ej. UNMSM)" required
              className="col-span-2 rounded-md border border-violet-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-violet-500" />
            <input value={domain} onChange={(e) => setDomain(e.target.value)}
              placeholder="Dominio oficial (ej. unmsm.edu.pe) — opcional"
              className="col-span-2 rounded-md border border-violet-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-violet-500" />
            <input value={course} onChange={(e) => setCourse(e.target.value)}
              placeholder="Asignatura (ej. Cálculo Diferencial) — recomendado"
              className="rounded-md border border-violet-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-violet-500" />
            <input value={program} onChange={(e) => setProgram(e.target.value)}
              placeholder="Programa (opcional)"
              className="rounded-md border border-violet-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-violet-500" />
            <input value={year} onChange={(e) => setYear(e.target.value)}
              placeholder="Año (opcional)"
              className="rounded-md border border-violet-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-violet-500" />
            <button type="submit" disabled={state === "collecting" || !university.trim()}
              className="rounded-md bg-violet-700 text-white px-3 py-1.5 text-sm font-medium hover:bg-violet-800 disabled:opacity-50 transition">
              {state === "collecting" ? "Recolectando…" : "▶ Iniciar recolección"}
            </button>
          </form>

          {state === "collecting" && (
            <div className="flex items-center gap-2 text-xs text-violet-700 animate-pulse">
              <span>⏳</span>
              <span>Buscando sílabos públicos y verificando relevancia… (15–60 seg)</span>
            </div>
          )}

          {/* ── Success ── */}
          {state === "done" && outcome && outcome.attached > 0 && !mallaOnly && (
            <div className="rounded-md border border-green-300 bg-green-50 p-3 text-xs">
              <p className="font-semibold text-green-800 mb-1">
                ✓ {outcome.attached} documento(s) adjuntado(s) — {PASS_LABELS[outcome.passUsed] ?? outcome.passUsed}
              </p>
              <ul className="space-y-0.5 text-green-700 mb-1">
                {outcome.docs.map((d, i) => (
                  <li key={i}>📄 {d.docType} · {d.qualityLabel} · {d.mimeType.split("/")[1]?.toUpperCase() ?? d.mimeType}</li>
                ))}
              </ul>
              <p className="text-green-700">
                Revisa los sílabos y pulsa <strong>Confirmar para análisis</strong>.
              </p>
              {outcome.errors.length > 0 && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-amber-700 underline">Detalles ({outcome.errors.length})</summary>
                  <ul className="mt-1 text-amber-800 space-y-0.5">{outcome.errors.map((e, i) => <li key={i}>· {e}</li>)}</ul>
                </details>
              )}
            </div>
          )}

          {/* ── Malla only ── */}
          {mallaOnly && (
            <div className="rounded-md border border-blue-300 bg-blue-50 p-3 text-xs text-blue-800">
              <p className="font-semibold mb-1">📋 Malla curricular adjuntada (fallback)</p>
              <p>Solo se encontró la malla del programa, no el sílabo individual de la asignatura.
                Se necesita el sílabo específico para comparación de temas.</p>
              <p className="mt-1 font-medium">Pega el enlace directo del sílabo abajo 👇</p>
            </div>
          )}

          {/* ── No results — upload instructions ── */}
          {noResults && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs space-y-2">
              <p className="font-semibold text-amber-900">
                ⚠ No se encontró sílabo público relevante
              </p>
              <p className="text-amber-800">
                {outcome?.noneReason ?? "No se encontró ningún sílabo para esta asignatura en fuentes públicas."}
              </p>
              {outcome?.errors && outcome.errors.some(e => e.includes("relevance gate")) && (
                <p className="text-amber-700 italic text-[11px]">
                  Los resultados encontrados fueron rechazados por el filtro de relevancia (plantillas, guías de elaboración, etc.).
                </p>
              )}
              <p className="text-amber-800 font-medium mt-1">Opciones:</p>
              <ul className="list-disc ml-4 text-amber-800 space-y-0.5">
                <li>Sube el sílabo como archivo en la sección <strong>Documentos</strong></li>
                <li>Pega el enlace directo del sílabo en el campo de abajo</li>
              </ul>
            </div>
          )}

          {/* ── Direct-link attach (shown when no results OR malla only) ── */}
          {(noResults || mallaOnly) && (
            <form onSubmit={handleDirectAttach} className="flex gap-2 items-center">
              <input
                value={directUrl} onChange={(e) => setDirectUrl(e.target.value)}
                placeholder="https://universidad.edu.pe/…/silabo_curso.pdf"
                type="url"
                className="flex-1 rounded-md border border-amber-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-violet-500"
              />
              <button type="submit" disabled={attaching || !directUrl.trim()}
                className="shrink-0 rounded-md bg-violet-700 text-white px-3 py-1.5 text-sm disabled:opacity-50 hover:bg-violet-800">
                {attaching ? "…" : "Adjuntar enlace"}
              </button>
            </form>
          )}

          {/* ── Error ── */}
          {(state === "failed" || error) && (
            <div className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-700">
              <span className="font-semibold">Error: </span>{error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
