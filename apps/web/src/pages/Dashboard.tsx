import { useEffect, useRef, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { apiFetch } from "../lib/api";
import type { AuthUser } from "@uma/shared";

interface Request {
  id: string;
  trackingCode: string;
  requestType: string;
  status: string;
  assignedRole: string | null;
  studentDni: string;
  slaDueAt: string | null;
  slaBreached: boolean;
  createdAt: string;
  createdBy: { name: string; email: string };
}

function SlaBadge({ slaDueAt, slaBreached }: { slaDueAt: string | null; slaBreached: boolean }) {
  if (!slaDueAt) return null;
  const due = new Date(slaDueAt);
  const now = new Date();
  const hoursLeft = (due.getTime() - now.getTime()) / 36e5;
  if (slaBreached || hoursLeft < 0)
    return <span className="ml-2 rounded px-1.5 py-0.5 text-xs font-semibold bg-red-100 text-red-700">SLA VENCIDO</span>;
  if (hoursLeft < 24)
    return <span className="ml-2 rounded px-1.5 py-0.5 text-xs font-semibold bg-amber-100 text-amber-700">Vence hoy</span>;
  return <span className="ml-2 rounded px-1.5 py-0.5 text-xs text-ink/50">{due.toLocaleDateString()}</span>;
}

const STATUS_LABELS: Record<string, string> = {
  CREATED: "Creada",
  EP_REVIEW: "Revisión EP",
  EP_REPORT_EMITTED: "Informe EP emitido",
  EP_APPROVED: "Aprobada EP",
  SUBSANACION: "Subsanación",
  PAYMENT_VERIFIED: "Pago verificado",
  DECANATURA_RESOLUTION: "Resolución Decanatura",
  OSAR_PROCESSING: "Procesando OSAR",
  CLOSED: "Cerrada",
};

const TYPE_LABELS: Record<string, string> = {
  FOREIGN_MOBILITY: "Movilidad extranjero",
  EXTERNAL_TRANSFER: "Traslado externo",
};

export default function Dashboard() {
  const navigate = useNavigate();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [requests, setRequests] = useState<Request[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch<{ ok: true; user: AuthUser }>("/auth/me")
      .then((d) => setUser(d.user))
      .catch(() => navigate("/staff"));
    apiFetch<{ ok: true; requests: Request[] }>("/requests")
      .then((d) => setRequests(d.requests))
      .catch((e) => setError(e.message));
  }, [navigate]);

  async function handleLogout() {
    await apiFetch("/auth/logout", { method: "POST" });
    navigate("/staff");
  }

  const myQueue = requests.filter((r) => r.assignedRole === user?.role);
  const otherRequests = requests.filter((r) => r.assignedRole !== user?.role);

  function RequestTable({ items, title }: { items: Request[]; title: string }) {
    if (items.length === 0) return null;
    return (
      <div className="mb-8">
        <h2 className="text-base font-semibold mb-3 text-ink/70 uppercase tracking-wide text-xs">{title}</h2>
        <div className="rounded-md border border-ink/10 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-ink/5">
              <tr>
                {["Código", "Tipo", "Estado", "DNI", "SLA", ""].map((h) => (
                  <th key={h} className="px-3 py-2 text-left font-medium text-xs">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} className="border-t border-ink/10 hover:bg-ink/[0.03]">
                  <td className="px-3 py-2 font-mono text-xs">{r.trackingCode}</td>
                  <td className="px-3 py-2 text-xs">{TYPE_LABELS[r.requestType] ?? r.requestType}</td>
                  <td className="px-3 py-2">
                    <span className="text-xs">{STATUS_LABELS[r.status] ?? r.status}</span>
                    <SlaBadge slaDueAt={r.slaDueAt} slaBreached={r.slaBreached} />
                  </td>
                  <td className="px-3 py-2 text-xs">{r.studentDni}</td>
                  <td className="px-3 py-2 text-xs text-ink/50">
                    {r.slaDueAt ? new Date(r.slaDueAt).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-3 py-2">
                    <Link to={`/requests/${r.id}`} className="text-xs text-brass underline">Ver</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <section className="mx-auto max-w-5xl px-6 py-10">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="font-display text-3xl">Dashboard</h1>
          {user && <p className="text-sm text-ink/60 mt-1">{user.name} · <span className="font-medium">{user.role}</span></p>}
        </div>
        <div className="flex gap-4 items-center">
          <Link to="/requests/new" className="rounded-md bg-brass text-white px-4 py-2 text-sm font-medium hover:opacity-90">
            + Nueva solicitud
          </Link>
          <button onClick={handleLogout} className="text-sm text-ink/50 hover:text-ink underline">
            Cerrar sesión
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-red-600 mb-4">{error}</p>}

      <RequestTable items={myQueue} title={`Mi cola (${user?.role})`} />
      <RequestTable items={otherRequests} title="Otras solicitudes" />
      {requests.length === 0 && (
        <p className="text-sm text-ink/50">No hay solicitudes aún.</p>
      )}

      {user?.role === "ADMIN" && <AdminPanel />}
    </section>
  );
}

// ── Admin Panel ───────────────────────────────────────────────────────────────
interface AgentRun {
  id: string; kind: string; status: string;
  totalFound: number; processed: number;
  imported: number; skipped: number; chunksCreated: number;
  startedAt: string; updatedAt: string; lastError: string | null;
}
interface AgentStatus {
  ok: boolean;
  runs: { import: AgentRun | null; index: AgentRun | null };
  catalog: { total: number; indexed: number; pending: number; chunks: number };
}

function ProgressBar({ pct, color = "bg-brass" }: { pct: number; color?: string }) {
  const w = Math.min(100, Math.max(0, pct));
  return (
    <div className="h-2 w-full rounded-full bg-ink/10 overflow-hidden">
      <div className={`h-full rounded-full transition-all duration-300 ${color}`} style={{ width: `${w}%` }} />
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    RUNNING: "bg-amber-100 text-amber-800",
    DONE:    "bg-green-100 text-green-700",
    FAILED:  "bg-red-100 text-red-700",
    STOPPED: "bg-ink/10 text-ink/50",
  };
  return (
    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${map[status] ?? "bg-ink/10 text-ink/50"}`}>
      {status}
    </span>
  );
}

function AgentSection({
  icon, title, run, onStart, onStop, color,
}: {
  icon: string; title: string; run: AgentRun | null;
  onStart: () => void; onStop: (id: string) => void; color: string;
}) {
  const pct = run && run.totalFound > 0 ? (run.processed / run.totalFound) * 100 : 0;
  const isRunning = run?.status === "RUNNING";
  const isFailed  = run?.status === "FAILED";
  return (
    <div className={`rounded-md border p-4 space-y-3 ${isFailed ? "border-red-300 bg-red-50/40" : "border-ink/10"}`}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">{icon} {title}</h3>
          {run && <StatusBadge status={run.status} />}
        </div>
        <div className="flex gap-2">
          {isRunning ? (
            <button onClick={() => onStop(run!.id)}
              className="rounded-md bg-red-100 hover:bg-red-200 text-red-800 px-3 py-1 text-xs font-medium transition">
              ⏹ Stop
            </button>
          ) : (
            <button onClick={onStart}
              className="rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 px-3 py-1 text-xs font-medium transition">
              ▶ Start Agent
            </button>
          )}
        </div>
      </div>

      {/* FAILED: show error prominently */}
      {isFailed && run?.lastError && (
        <div className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-800">
          <span className="font-semibold">Error: </span>{run.lastError}
        </div>
      )}

      {run && !isFailed && (
        <div className="space-y-1.5 text-xs text-ink/60">
          <ProgressBar pct={pct} color={color} />
          <div className="flex justify-between">
            <span>{run.processed.toLocaleString()} / {run.totalFound.toLocaleString()}</span>
            <span className="flex gap-3">
              {run.imported > 0 && <span className="text-green-700">+{run.imported} new</span>}
              {run.skipped > 0 && <span>skip {run.skipped}</span>}
              {run.chunksCreated > 0 && <span className="text-blue-700">+{run.chunksCreated} chunks</span>}
              {run.totalFound > 0 && <span className="font-medium">{pct.toFixed(1)}%</span>}
            </span>
          </div>
          {run.lastError && (
            <p className="text-amber-700 truncate">⚠ {run.lastError}</p>
          )}
          <p className="text-ink/40">
            Updated: {new Date(run.updatedAt).toLocaleTimeString()}
          </p>
        </div>
      )}
    </div>
  );
}

function AdminPanel() {
  const [open, setOpen]       = useState(false);
  const [status, setStatus]   = useState<AgentStatus | null>(null);
  const [error, setError]     = useState("");
  const [ragQ, setRagQ]       = useState("");
  const [ragAnswer, setRagAnswer] = useState<{ answer: string; sources: Array<{ originalName: string; score: number; excerpt: string }> } | null>(null);
  const [ragLoading, setRagLoading] = useState(false);
  const logEnd = useRef<HTMLDivElement>(null);

  async function loadStatus() {
    try {
      const s = await apiFetch<AgentStatus>("/admin/agents/status");
      setStatus(s);
      setError("");
    } catch (e) { setError((e as Error).message); }
  }

  // Poll every 2s when any agent is running
  useEffect(() => {
    if (!open) return;
    loadStatus();
    const isRunning = () =>
      status?.runs.import?.status === "RUNNING" || status?.runs.index?.status === "RUNNING";
    const id = setInterval(() => { if (isRunning() || open) loadStatus(); }, 2000);
    return () => clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, status?.runs.import?.status, status?.runs.index?.status]);

  async function startImport() {
    try {
      await apiFetch("/admin/agents/import/start", { method: "POST", body: JSON.stringify({}) });
      await loadStatus();
    } catch (e) { setError((e as Error).message); }
  }

  async function startIndex() {
    try {
      await apiFetch("/admin/agents/index/start", { method: "POST", body: JSON.stringify({}) });
      await loadStatus();
    } catch (e) { setError((e as Error).message); }
  }

  async function stopAgent(runId: string) {
    try {
      await apiFetch("/admin/agents/stop", { method: "POST", body: JSON.stringify({ runId }) });
      await loadStatus();
    } catch (e) { setError((e as Error).message); }
  }

  // ── RAG ───────────────────────────────────────────────────────────────────
  async function handleRagAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!ragQ.trim()) return;
    setRagLoading(true); setRagAnswer(null);
    try {
      const r = await apiFetch<{ ok: true; answer: string; sources: Array<{ originalName: string; score: number; excerpt: string }> }>("/rag/answer", {
        method: "POST", body: JSON.stringify({ question: ragQ, topK: 5 }),
      });
      setRagAnswer(r);
    } catch (e) { setError((e as Error).message); }
    finally { setRagLoading(false); }
  }

  const catalog = status?.catalog;

  return (
    <div className="mt-10 border-t border-ink/10 pt-6">
      <button onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 text-sm font-medium text-ink/60 hover:text-ink">
        <span>{open ? "▾" : "▸"}</span> Panel Admin — Agentes &amp; RAG
      </button>

      {open && (
        <div className="mt-4 space-y-5">

          {error && <p className="text-xs text-red-600">{error}</p>}

          {/* Catalog status */}
          {catalog && (
            <div className="rounded-md bg-ink/5 px-4 py-3 text-sm flex flex-wrap gap-4 items-center">
              <span>Catálogo: <strong>{catalog.total}</strong></span>
              <span>Indexados: <strong>{catalog.indexed}</strong></span>
              <span>Pendientes: <strong className={catalog.pending > 0 ? "text-amber-600" : "text-green-600"}>{catalog.pending}</strong></span>
              <span>Chunks: <strong>{catalog.chunks}</strong></span>
              <button onClick={loadStatus} className="ml-auto text-xs text-brass underline">↺ Refrescar</button>
            </div>
          )}

          {/* Agent sections */}
          <AgentSection
            icon="📥" title="Import UMA Sílabos"
            run={status?.runs.import ?? null}
            onStart={startImport} onStop={stopAgent} color="bg-amber-400"
          />
          <AgentSection
            icon="🔢" title="Index Embeddings (nomic-embed-text)"
            run={status?.runs.index ?? null}
            onStart={startIndex} onStop={stopAgent} color="bg-blue-500"
          />

          <div ref={logEnd} />

          {/* RAG chat */}
          <div className="rounded-md border border-ink/10 p-4">
            <h3 className="text-sm font-semibold mb-3">🤖 Pregunta RAG (qwen2.5 + nomic-embed-text)</h3>
            <form onSubmit={handleRagAsk} className="flex gap-2">
              <input value={ragQ} onChange={(e) => setRagQ(e.target.value)}
                placeholder="Ej: ¿Cuántos créditos tiene Derecho Empresarial?"
                className="flex-1 rounded-md border border-ink/20 px-3 py-1.5 text-sm outline-none focus:border-brass"
              />
              <button type="submit" disabled={ragLoading}
                className="rounded-md bg-ink text-sand px-3 py-1.5 text-sm disabled:opacity-50">
                {ragLoading ? "…" : "Preguntar"}
              </button>
            </form>
            {ragAnswer && (
              <div className="mt-3 space-y-3">
                <div className="rounded-md bg-blue-50 border border-blue-200 p-3 text-sm whitespace-pre-wrap">
                  {ragAnswer.answer}
                </div>
                {ragAnswer.sources.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-ink/50 mb-1">Fuentes ({ragAnswer.sources.length}):</p>
                    <ul className="space-y-1">
                      {ragAnswer.sources.map((s, i) => (
                        <li key={i} className="text-xs border border-ink/10 rounded p-2">
                          <span className="font-medium">{s.originalName}</span>
                          <span className="ml-2 text-brass font-semibold">{(s.score * 100).toFixed(1)}%</span>
                          <p className="text-ink/50 mt-0.5 line-clamp-2">{s.excerpt}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

        </div>
      )}
    </div>
  );
}
