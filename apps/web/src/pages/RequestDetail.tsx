import { useEffect, useRef, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { apiFetch, apiUpload, API_BASE } from "../lib/api";
import AutoFindSyllabus from "../components/AutoFindSyllabus";
import ExternalSyllabusCollector from "../components/ExternalSyllabusCollector";
import SuggestUmaMatch from "../components/SuggestUmaMatch";
import ConvalidationAnalysis from "../components/ConvalidationAnalysis";
import type { AuthUser } from "@uma/shared";

// ── Types ──────────────────────────────────────────────────────────────────────
interface Extraction {
  id: string;
  extractedText: string;
  extractedJson: Record<string, unknown>;
  createdAt: string;
}
interface DocRecord {
  id: string; docType: string; originalName: string;
  mimeType: string; sizeBytes: number; createdAt: string;
  sourceUrl?: string;
  fetchFinalUrl?: string;
  isOfficial: boolean;
  qualityLabel?: string | null;
  verifiedForMatching: boolean;
  extractions?: Extraction[];
}
interface EventRecord {
  id: string; eventType: string; fromStatus: string | null;
  toStatus: string | null; note: string | null; createdAt: string;
}
interface MissingDoc { docType: string; label: string }
interface RequestFull {
  id: string; trackingCode: string; requestType: string; status: string;
  assignedRole: string | null; studentDni: string; studentEmail: string | null;
  slaDueAt: string | null; slaStage: string | null; slaBreached: boolean;
  requestedDocTypes: string[]; subsanacionNote: string | null;
  paymentPendingAt: string | null;
  createdAt: string; updatedAt: string;
  createdBy: { name: string; email: string };
  events: EventRecord[]; documents: DocRecord[];
}
interface Transition { from: string; to: string }

// ── Constants ──────────────────────────────────────────────────────────────────
const STATUS_LABELS: Record<string, string> = {
  CREATED: "Creada", EP_REVIEW: "Revisión EP", EP_REPORT_EMITTED: "Informe EP emitido",
  EP_APPROVED: "Aprobada por EP", SUBSANACION: "Subsanación",
  PAYMENT_PENDING: "Pago pendiente", PAYMENT_VERIFIED: "Pago verificado",
  DECANATURA_RESOLUTION: "Resolución Decanatura", OSAR_PROCESSING: "Procesando OSAR",
  CLOSED: "Cerrada", EXPIRED: "Expirada (sin pago)", CANCELLED: "Cancelada",
};
const TRANSITION_LABELS: Record<string, string> = {
  EP_REVIEW: "Enviar a EP", EP_REPORT_EMITTED: "Confirmar pago y emitir informe",
  EP_APPROVED: "Aprobar convalidación", SUBSANACION: "Solicitar subsanación",
  PAYMENT_PENDING: "Enviar a pago pendiente",
  DECANATURA_RESOLUTION: "Enviar a Decanatura", OSAR_PROCESSING: "Enviar a OSAR",
  EXPIRED: "Marcar como expirada (sin pago)",
  CLOSED: "Cerrar / Finalizar",
};
const DOC_TYPE_LABELS: Record<string, string> = {
  CERTIFICADO_NOTAS: "Certificado de Notas", SILABO: "Sílabo(s)", ID_DOC: "Documento de Identidad",
  CERTIFICADOS_ESTUDIOS: "Certificados de Estudios", SILABOS: "Sílabos",
  PAGO_MATRICULA: "Comprobante de Pago", RESOLUCION_FIRMADA: "Resolución Firmada",
  MALLA_CURRICULAR: "Malla Curricular (baja confianza)",
};

const EVENT_TYPE_LABELS: Record<string, string> = {
  REQUEST_CREATED: "Solicitud creada",
  STATUS_CHANGED: "Estado cambiado",
  EXT_SYLLABUS_COLLECTED: "Sílabo externo recolectado",
  EXT_SYLLABUS_COLLECT_FAILED: "Error recolectando sílabo externo",
};
const SUBSANACION_DOC_OPTIONS: Record<string, string[]> = {
  FOREIGN_MOBILITY: ["SILABO", "ID_DOC", "CERTIFICADO_NOTAS"],
  EXTERNAL_TRANSFER: ["CERTIFICADOS_ESTUDIOS", "SILABOS"],
};
const TEMPLATE_KINDS = [
  { kind: "INFORME", label: "Informe EP" },
  { kind: "FICHA_TECNICA", label: "Ficha Técnica" },
  { kind: "RESOLUCION", label: "Resolución Decanatura" },
];

function fmt(bytes: number) {
  return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
}

// ── ExtractionSummary ──────────────────────────────────────────────────────────
function ExtractionSummary({ json, text }: { json: Record<string, unknown>; text: string }) {
  const [expanded, setExpanded] = useState(false);
  const fields = [
    json.universityName && `Universidad: ${json.universityName}`,
    json.courseName && `Asignatura: ${json.courseName}`,
    json.courseCode && `Código: ${json.courseCode}`,
    json.credits && `Créditos: ${json.credits}`,
    json.hours && `Horas: ${json.hours}`,
  ].filter(Boolean) as string[];
  if (fields.length === 0 && !text) return null;
  return (
    <div className="mt-1 ml-1 text-xs text-ink/60">
      {fields.length > 0 && <p className="italic">{fields.join(" · ")}</p>}
      {text && (
        <button onClick={() => setExpanded(e => !e)} className="text-brass underline mt-0.5">
          {expanded ? "Ocultar texto" : "Ver texto extraído"}
        </button>
      )}
      {expanded && text && (
        <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap bg-ink/5 p-2 rounded text-[10px]">
          {text.slice(0, 2000)}{text.length > 2000 ? "\n…" : ""}
        </pre>
      )}
    </div>
  );
}

// ── VerifyDocBanner ────────────────────────────────────────────────────────────
function VerifyDocBanner({ doc, onVerified }: { doc: DocRecord; onVerified: () => void }) {
  const [verifying, setVerifying] = useState(false);
  const [done, setDone] = useState(false);
  const ext = doc.extractions?.[0];
  const j = (ext?.extractedJson ?? {}) as Record<string, unknown>;
  const topics = Array.isArray(j.topics) ? (j.topics as string[]).slice(0, 10) : [];

  async function handleVerify() {
    setVerifying(true);
    try {
      await apiFetch(`/documents/${doc.id}/verify`, { method: "POST" });
      setDone(true);
      onVerified();
    } catch { /* ignore */ } finally { setVerifying(false); }
  }

  if (done) return null;

  return (
    <div className="mb-3 rounded-md border border-blue-300 bg-blue-50 p-3 text-xs">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-blue-900 mb-1">
            📋 {doc.originalName}
            {doc.qualityLabel && (
              <span className={`ml-2 rounded px-1 py-0 font-semibold ${
                doc.qualityLabel.startsWith("OFFICIAL") ? "bg-green-100 text-green-700"
                : doc.qualityLabel === "PAYWALLED" ? "bg-red-100 text-red-600"
                : "bg-ink/10 text-ink/50"
              }`}>{doc.qualityLabel.replace("_", " ")}</span>
            )}
          </p>
          <div className="space-y-0.5 text-blue-800">
            <p><span className="font-medium">Asignatura:</span> {String(j.courseName ?? "—")}</p>
            <p>
              <span className="font-medium">Créditos:</span>{" "}
              {j.credits != null ? String(j.credits) : <span className="text-amber-700 italic">No encontrado en el documento</span>}
              {" · "}
              <span className="font-medium">Horas:</span>{" "}
              {j.hours != null ? String(j.hours) : <span className="text-amber-700 italic">No encontrado en el documento</span>}
            </p>
            {j.extractionMethod && (
              <p className="text-blue-600 italic">
                Extraído mediante: {j.extractionMethod === "ollama" ? "IA (Ollama)" : "Regex"}
              </p>
            )}
          </div>
          {topics.length > 0 && (
            <details className="mt-1">
              <summary className="cursor-pointer text-blue-600 underline">Ver temas ({topics.length})</summary>
              <ol className="mt-1 list-decimal ml-4 text-blue-800 space-y-0.5">
                {topics.map((t, i) => <li key={i}>{t}</li>)}
              </ol>
            </details>
          )}
          {doc.fetchFinalUrl && (
            <p className="mt-1 text-blue-500 truncate">
              URL final: <a href={doc.fetchFinalUrl} target="_blank" rel="noreferrer" className="underline">{doc.fetchFinalUrl}</a>
            </p>
          )}
        </div>
        <button onClick={handleVerify} disabled={verifying}
          className="shrink-0 rounded bg-blue-700 text-white px-3 py-1.5 text-xs font-medium hover:bg-blue-800 disabled:opacity-50">
          {verifying ? "…" : "✓ Confirmar para análisis"}
        </button>
      </div>
    </div>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────────
function DocumentSection({
  requestId, documents, missingDocs, onRefresh,
}: {
  requestId: string; documents: DocRecord[]; missingDocs: MissingDoc[]; onRefresh: () => void;
}) {
  const [docType, setDocType] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!fileRef.current?.files?.[0] || !docType) return;
    setError(""); setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", fileRef.current.files[0]);
      fd.append("docType", docType);
      await apiUpload(`/requests/${requestId}/documents`, fd);
      fileRef.current.value = "";
      setDocType("");
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally { setUploading(false); }
  }

  return (
    <div>
      <h2 className="font-semibold text-sm uppercase tracking-wide text-ink/60 mb-3">Documentos</h2>

      {missingDocs.length > 0 && (
        <div className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
          <span className="font-medium text-amber-800">Documentos requeridos faltantes: </span>
          {missingDocs.map(d => d.label).join(", ")}
        </div>
      )}

      {documents.length > 0 && (
        <div className="mb-4 divide-y divide-ink/10 border border-ink/10 rounded-md overflow-hidden">
          {documents.map(doc => {
            const ext = doc.extractions?.[0];
            const json = ext?.extractedJson as Record<string, unknown> | undefined;
            return (
              <div key={doc.id} className="px-3 py-2 text-sm hover:bg-ink/[0.02]">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-medium">{DOC_TYPE_LABELS[doc.docType] ?? doc.docType}</span>
                    <span className="ml-2 text-ink/50 text-xs">{doc.originalName} ({fmt(doc.sizeBytes)})</span>
                    {doc.sourceUrl && <span className="ml-2 text-xs text-brass/70 italic">web</span>}
                  </div>
                  <a href={`${API_BASE}/documents/${doc.id}/download`}
                    className="text-xs text-brass underline shrink-0 ml-2" target="_blank" rel="noreferrer">
                    Descargar
                  </a>
                </div>
                {json && !json.error && !json.note && (
                  <ExtractionSummary json={json} text={ext?.extractedText ?? ""} />
                )}
                {(doc.docType === "SILABOS" || doc.docType === "SILABO" || doc.docType === "CERTIFICADOS_ESTUDIOS") && ext && (
                  <SuggestUmaMatch
                    requestId={requestId}
                    documentId={doc.id}
                    documentName={doc.originalName}
                    onSelected={onRefresh}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      <form onSubmit={handleUpload} className="flex flex-wrap gap-2 items-end">
        <div>
          <label className="block text-xs font-medium mb-1">Tipo de documento</label>
          <select value={docType} onChange={e => setDocType(e.target.value)} required
            className="rounded-md border border-ink/20 bg-white px-2 py-1.5 text-sm outline-none focus:border-brass">
            <option value="">Seleccionar…</option>
            {Object.entries(DOC_TYPE_LABELS).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Archivo (PDF/DOC/IMG, máx 15 MB)</label>
          <input ref={fileRef} type="file" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg" required
            className="text-sm" />
        </div>
        <button type="submit" disabled={uploading}
          className="rounded-md bg-ink text-sand px-3 py-1.5 text-sm disabled:opacity-50">
          {uploading ? "Subiendo…" : "Subir"}
        </button>
        {error && <p className="w-full text-xs text-red-600">{error}</p>}
      </form>

      <div className="mt-4">
        <AutoFindSyllabus requestId={requestId} onAttached={onRefresh} />
      </div>
    </div>
  );
}

// DocumentSection receives an optional agentCollector slot rendered below AutoFind
// — wired in from RequestDetail where we have user context.

function GenerateSection({ requestId }: { requestId: string }) {
  const [generating, setGenerating] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function handleGenerate(kind: string) {
    setError(""); setGenerating(kind);
    try {
      const url = `${API_BASE}/requests/${requestId}/generate/${kind}`;
      const res = await fetch(url, { method: "POST", credentials: "include" });
      if (!res.ok) { const j = await res.json(); throw new Error(j.error); }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${requestId}-${kind}.pdf`;
      a.click();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally { setGenerating(null); }
  }

  return (
    <div>
      <h2 className="font-semibold text-sm uppercase tracking-wide text-ink/60 mb-3">Generar documentos</h2>
      <div className="flex flex-wrap gap-2">
        {TEMPLATE_KINDS.map(({ kind, label }) => (
          <button key={kind} onClick={() => handleGenerate(kind)} disabled={generating === kind}
            className="rounded-md border border-ink/20 bg-white px-3 py-1.5 text-sm hover:border-brass disabled:opacity-50 transition">
            {generating === kind ? "Generando…" : `↓ ${label}`}
          </button>
        ))}
      </div>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────
export default function RequestDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [request, setRequest] = useState<RequestFull | null>(null);
  const [missingDocs, setMissingDocs] = useState<MissingDoc[]>([]);
  const [transitions, setTransitions] = useState<Transition[]>([]);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [selectedTo, setSelectedTo] = useState("");
  const [note, setNote] = useState("");
  const [reqDocTypes, setReqDocTypes] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [transError, setTransError] = useState("");

  async function load() {
    try {
      const [rData, tData, uData] = await Promise.all([
        apiFetch<{ ok: true; request: RequestFull; missingDocs: MissingDoc[] }>(`/requests/${id}`),
        apiFetch<{ ok: true; transitions: Transition[] }>(`/requests/${id}/transitions`),
        apiFetch<{ ok: true; user: AuthUser }>("/auth/me"),
      ]);
      setRequest(rData.request);
      setMissingDocs(rData.missingDocs);
      setTransitions(tData.transitions);
      setUser(uData.user);
    } catch { navigate("/dashboard"); }
  }

  useEffect(() => { load(); }, [id]);

  async function handleAcceptSuggestion(externalDocumentId: string, umaSyllabusId: string, score: number) {
    await apiFetch(`/requests/${id}/equivalency`, {
      method: "POST",
      body: JSON.stringify({ externalDocumentId, umaSyllabusId, score }),
    });
    await load();
  }

  async function handleTransition(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTo) return;
    setTransError(""); setSubmitting(true);
    try {
      await apiFetch(`/requests/${id}/transition`, {
        method: "POST",
        body: JSON.stringify({
          toStatus: selectedTo,
          note: note || undefined,
          ...(selectedTo === "SUBSANACION" ? { requestedDocTypes: reqDocTypes } : {}),
        }),
      });
      setNote(""); setSelectedTo(""); setReqDocTypes([]);
      await load();
    } catch (err) {
      setTransError(err instanceof Error ? err.message : "Error");
    } finally { setSubmitting(false); }
  }

  if (!request) return <div className="p-10 text-ink/50">Cargando…</div>;

  const slaDate = request.slaDueAt ? new Date(request.slaDueAt) : null;
  const slaOverdue = request.slaBreached || (slaDate && slaDate < new Date());
  const docOpts = SUBSANACION_DOC_OPTIONS[request.requestType] ?? [];

  const PAYMENT_GATE_DAYS = 15;
  const paymentPendingDate = request.paymentPendingAt ? new Date(request.paymentPendingAt) : null;
  const paymentDaysElapsed = paymentPendingDate
    ? Math.floor((Date.now() - paymentPendingDate.getTime()) / (1000 * 60 * 60 * 24))
    : 0;
  const paymentDaysRemaining = PAYMENT_GATE_DAYS - paymentDaysElapsed;
  const paymentExpirable = request.status === "PAYMENT_PENDING" && paymentDaysRemaining <= 0;

  return (
    <section className="mx-auto max-w-4xl px-6 py-10">
      <div className="mb-6">
        <Link to="/dashboard" className="text-sm text-ink/50 hover:text-ink">← Dashboard</Link>
      </div>

      {/* Header */}
      <div className="flex flex-wrap gap-4 items-start justify-between mb-8">
        <div>
          <h1 className="font-display text-2xl">{request.trackingCode}</h1>
          <p className="text-sm text-ink/60 mt-1">{request.requestType === "FOREIGN_MOBILITY" ? "Movilidad Extranjero" : "Traslado Externo"}</p>
        </div>
        <div className="text-right text-sm space-y-1">
          <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            request.status === "EXPIRED" || request.status === "CANCELLED"
              ? "bg-red-100 text-red-700"
              : request.status === "PAYMENT_PENDING"
              ? "bg-amber-100 text-amber-800"
              : request.status === "CLOSED"
              ? "bg-green-100 text-green-700"
              : "bg-ink/10"
          }`}>
            {STATUS_LABELS[request.status] ?? request.status}
          </span>
          {request.assignedRole && (
            <div className="text-ink/60 text-xs">Asignado: <span className="font-medium">{request.assignedRole}</span></div>
          )}
        </div>
      </div>

      {/* Info grid */}
      <div className="grid grid-cols-2 gap-3 text-sm mb-6 rounded-md border border-ink/10 p-4">
        <div><span className="font-medium">DNI:</span> {request.studentDni}</div>
        <div><span className="font-medium">Email:</span> {request.studentEmail ?? "—"}</div>
        <div><span className="font-medium">Creado por:</span> {request.createdBy.name}</div>
        <div><span className="font-medium">Fecha:</span> {new Date(request.createdAt).toLocaleString()}</div>
        {request.slaStage && (
          <div className={`col-span-2 font-medium ${slaOverdue ? "text-red-600" : "text-amber-700"}`}>
            SLA {request.slaStage}: {slaDate?.toLocaleDateString() ?? "—"}{slaOverdue ? " ⚠ VENCIDO" : ""}
          </div>
        )}
      </div>

      {/* Subsanación banner */}
      {request.status === "SUBSANACION" && request.requestedDocTypes.length > 0 && (
        <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm">
          <p className="font-semibold text-amber-800 mb-1">En subsanación — documentos solicitados por EP:</p>
          <ul className="list-disc ml-4 text-amber-800">
            {request.requestedDocTypes.map(dt => <li key={dt}>{DOC_TYPE_LABELS[dt] ?? dt}</li>)}
          </ul>
          {request.subsanacionNote && (
            <p className="mt-2 text-amber-900 italic">Nota EP: {request.subsanacionNote}</p>
          )}
        </div>
      )}

      {/* Payment pending banner */}
      {request.status === "PAYMENT_PENDING" && (
        <div className="mb-6 rounded-md border border-amber-400 bg-amber-50 p-4 text-sm">
          <p className="font-semibold text-amber-900 mb-1">Pago requerido — traslado externo</p>
          <p className="text-amber-800">
            El estudiante debe acreditar matrícula + 1ª cuota antes de continuar el proceso.
            Suba el comprobante de pago (<strong>PAGO_MATRICULA</strong>) y pulse
            &ldquo;Confirmar pago y emitir informe&rdquo;.
          </p>
          {paymentPendingDate && (
            <p className="mt-2 text-xs text-amber-700">
              Pendiente desde: {paymentPendingDate.toLocaleDateString()}.{" "}
              {paymentDaysRemaining > 0
                ? `Quedan ${paymentDaysRemaining} día(s) para expirar.`
                : <span className="font-semibold text-red-700">Plazo vencido — puede marcar como expirada.</span>}
            </p>
          )}
        </div>
      )}

      {/* Expired banner */}
      {request.status === "EXPIRED" && (
        <div className="mb-6 rounded-md border border-red-300 bg-red-50 p-4 text-sm">
          <p className="font-semibold text-red-800">Solicitud expirada — sin pago</p>
          <p className="text-red-700 mt-1">
            El plazo para acreditar el pago venció sin que se registrara el comprobante. No se pueden realizar más transiciones.
          </p>
        </div>
      )}

      {/* Transition actions */}
      {transitions.length > 0 && (
        <div className="mb-6 rounded-md border border-brass/40 bg-brass/5 p-4">
          <h2 className="font-semibold text-sm mb-3">Acciones ({user?.role})</h2>
          <form onSubmit={handleTransition} className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {transitions.map(t => (
                <button key={t.to} type="button" onClick={() => { setSelectedTo(t.to); setReqDocTypes([]); }}
                  className={`rounded-md px-3 py-1.5 text-sm border transition ${selectedTo === t.to ? "bg-ink text-sand border-ink" : "bg-white border-ink/20 hover:border-ink"}`}>
                  {TRANSITION_LABELS[t.to] ?? t.to}
                </button>
              ))}
            </div>

            {selectedTo === "SUBSANACION" && (
              <div>
                <p className="text-xs font-medium mb-1">Documentos a solicitar al estudiante:</p>
                <div className="flex flex-wrap gap-2">
                  {docOpts.map(dt => (
                    <label key={dt} className="flex items-center gap-1.5 text-sm cursor-pointer">
                      <input type="checkbox" checked={reqDocTypes.includes(dt)}
                        onChange={e => setReqDocTypes(prev => e.target.checked ? [...prev, dt] : prev.filter(x => x !== dt))} />
                      {DOC_TYPE_LABELS[dt] ?? dt}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {selectedTo && (
              <>
                <textarea value={note} onChange={e => setNote(e.target.value)}
                  placeholder={selectedTo === "SUBSANACION" ? "Instrucciones para el estudiante" : "Nota (opcional)"}
                  rows={2}
                  className="w-full rounded-md border border-ink/20 bg-white px-3 py-2 text-sm outline-none focus:border-brass" />
                {transError && <p className="text-sm text-red-600">{transError}</p>}
                <button type="submit" disabled={submitting || (selectedTo === "SUBSANACION" && reqDocTypes.length === 0)}
                  className="rounded-md bg-ink text-sand px-4 py-2 text-sm font-medium hover:bg-ink/90 disabled:opacity-50">
                  {submitting ? "Aplicando…" : `Confirmar: ${TRANSITION_LABELS[selectedTo] ?? selectedTo}`}
                </button>
              </>
            )}
          </form>
        </div>
      )}

      {/* Documents */}
      <div className="mb-8">
        <DocumentSection
          requestId={request.id}
          documents={request.documents}
          missingDocs={missingDocs}
          onRefresh={load}
        />
        {/* Auto-collect agent — EP, ADMISION, ADMIN */}
        {(user?.role === "EP" || user?.role === "ADMISION" || user?.role === "ADMIN") && (
          <ExternalSyllabusCollector
            requestId={request.id}
            onCollected={load}
          />
        )}
      </div>

      {/* Verification banners — for SILABOS docs not yet confirmed */}
      {(user?.role === "EP" || user?.role === "ADMIN") && (() => {
        const unverified = request.documents.filter(
          (d) => (d.docType === "SILABOS" || d.docType === "SILABO") && !d.verifiedForMatching,
        );
        if (!unverified.length) return null;
        return (
          <div className="mb-6">
            <h2 className="font-semibold text-sm uppercase tracking-wide text-blue-700 mb-2">
              Verificación de sílabos ({unverified.length} pendiente{unverified.length > 1 ? "s" : ""})
            </h2>
            <p className="text-xs text-blue-700/70 mb-3">
              Confirme cada sílabo adjunto antes de ejecutar el análisis de convalidación.
              Solo los documentos confirmados se usarán para el scoring.
            </p>
            {unverified.map((d) => <VerifyDocBanner key={d.id} doc={d} onVerified={load} />)}
          </div>
        );
      })()}

      {/* Convalidation Analysis — EP/ADMIN only, when SILABOS docs present */}
      {(user?.role === "EP" || user?.role === "ADMIN") &&
        request.documents.some((d) => d.docType === "SILABOS" || d.docType === "SILABO") && (
        <ConvalidationAnalysis
          requestId={request.id}
          onAccept={handleAcceptSuggestion}
        />
      )}

      {/* Generate */}
      <div className="mb-8">
        <GenerateSection requestId={request.id} />
      </div>

      {/* Timeline */}
      <h2 className="font-semibold text-sm uppercase tracking-wide text-ink/60 mb-3">Historial</h2>
      <ol className="relative border-l border-ink/15 space-y-4 ml-2 mb-4">
        {request.events.map(ev => (
          <li key={ev.id} className="ml-4">
            <div className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border border-sand bg-brass/60" />
            <div className="text-xs text-ink/50">{new Date(ev.createdAt).toLocaleString()}</div>
            <div className="text-sm font-medium">
              {ev.eventType === "STATUS_CHANGED" && ev.fromStatus && ev.toStatus
                ? `${STATUS_LABELS[ev.fromStatus] ?? ev.fromStatus} → ${STATUS_LABELS[ev.toStatus] ?? ev.toStatus}`
                : (EVENT_TYPE_LABELS[ev.eventType] ?? ev.eventType)}
            </div>
            {ev.eventType === "EXT_SYLLABUS_COLLECTED" && ev.note && (() => {
              try {
                const p = JSON.parse(ev.note) as { passUsed?: string; attached?: number };
                return <div className="text-xs text-green-700">Pass: {p.passUsed ?? "?"} · {p.attached ?? 0} doc(s) adjuntado(s)</div>;
              } catch { return null; }
            })()}
            {ev.eventType !== "EXT_SYLLABUS_COLLECTED" && ev.note && (
              <div className="text-sm text-ink/60">{ev.note}</div>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
