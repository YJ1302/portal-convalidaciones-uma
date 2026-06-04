import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch, apiUpload, API_BASE } from "../lib/api";
import AutoFindSyllabus from "../components/AutoFindSyllabus";

type Step = "form" | "otp" | "result";

interface Timeline { eventType: string; note: string | null; createdAt: string }
interface DocRecord { id: string; docType: string; originalName: string; sizeBytes: number; createdAt: string }
interface RequestView {
  id: string; status: string; requestType: string; trackingCode: string; createdAt: string;
  requestedDocTypes: string[]; subsanacionNote: string | null; timeline: Timeline[];
}

const DOC_TYPE_LABELS: Record<string, string> = {
  CERTIFICADO_NOTAS: "Certificado de Notas", SILABO: "Sílabo(s)", ID_DOC: "Documento de Identidad",
  CERTIFICADOS_ESTUDIOS: "Certificados de Estudios", SILABOS: "Sílabos",
  PAGO_MATRICULA: "Comprobante de Pago", RESOLUCION_FIRMADA: "Resolución Firmada",
};

const STATUS_LABELS: Record<string, string> = {
  CREATED: "Creada", EP_REVIEW: "Revisión EP", EP_REPORT_EMITTED: "Informe EP emitido",
  EP_APPROVED: "Aprobada por EP", SUBSANACION: "Subsanación — se requieren documentos",
  PAYMENT_VERIFIED: "Pago verificado", DECANATURA_RESOLUTION: "Resolución Decanatura",
  OSAR_PROCESSING: "Procesando OSAR", CLOSED: "Cerrada ✓",
};

function fmt(bytes: number) {
  return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
}

export default function StudentTracking() {
  const [step, setStep] = useState<Step>("form");
  const [trackingCode, setTrackingCode] = useState("");
  const [dni, setDni] = useState("");
  const [otp, setOtp] = useState("");
  const [token, setToken] = useState("");
  const [request, setRequest] = useState<RequestView | null>(null);
  const [docs, setDocs] = useState<DocRecord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const fileRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [uploading, setUploading] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [notifying, setNotifying] = useState(false);

  async function loadRequestAndDocs(tc: string, t: string) {
    const [rData, dData] = await Promise.all([
      apiFetch<{ ok: true; request: RequestView }>(`/public/requests/${tc}`, {
        headers: { Authorization: `Bearer ${t}` },
      }),
      apiFetch<{ ok: true; documents: DocRecord[] }>(`/public/requests/${request?.id ?? ""}/documents`, {
        headers: { Authorization: `Bearer ${t}` },
      }).catch(() => ({ ok: true as const, documents: [] as DocRecord[] })),
    ]);
    setRequest(rData.request);
    setDocs(dData.documents);
  }

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      await apiFetch("/public/access/start", { method: "POST", body: JSON.stringify({ dni, trackingCode }) });
      setStep("otp");
    } catch (err) { setError(err instanceof Error ? err.message : "Error"); }
    finally { setLoading(false); }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      const res = await apiFetch<{ ok: true; token: string }>("/public/access/verify", {
        method: "POST",
        body: JSON.stringify({ dni, trackingCode, otp }),
      });
      setToken(res.token);
      const rData = await apiFetch<{ ok: true; request: RequestView }>(`/public/requests/${trackingCode}`, {
        headers: { Authorization: `Bearer ${res.token}` },
      });
      setRequest(rData.request);
      // Load docs if we have the request id
      if (rData.request.status === "SUBSANACION") {
        const dData = await apiFetch<{ ok: true; documents: DocRecord[] }>(
          `/public/requests/${rData.request.id}/documents`,
          { headers: { Authorization: `Bearer ${res.token}` } },
        ).catch(() => ({ ok: true as const, documents: [] as DocRecord[] }));
        setDocs(dData.documents);
      }
      setStep("result");
    } catch (err) { setError(err instanceof Error ? err.message : "Error"); }
    finally { setLoading(false); }
  }

  async function handleUpload(docType: string) {
    const file = fileRefs.current[docType]?.files?.[0];
    if (!file || !request) return;
    setUploadError(""); setUploading(docType);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("docType", docType);
      await apiUpload(`/public/requests/${request.id}/documents`, fd, {
        Authorization: `Bearer ${token}`,
      });
      // Reload docs
      const dData = await apiFetch<{ ok: true; documents: DocRecord[] }>(
        `/public/requests/${request.id}/documents`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setDocs(dData.documents);
      if (fileRefs.current[docType]) fileRefs.current[docType]!.value = "";
    } catch (err) { setUploadError(err instanceof Error ? err.message : "Error"); }
    finally { setUploading(null); }
  }

  async function handleNotifyEP() {
    if (!request) return;
    setNotifying(true);
    try {
      // Public OTP token can't call the staff transition endpoint — show instructions
      alert("Para notificar a EP que la subsanación está completa, contacte al área de Admisión o EP con su código: " + request.trackingCode);
    } finally { setNotifying(false); }
  }

  const allUploaded = request?.requestedDocTypes.every(dt => docs.some(d => d.docType === dt)) ?? false;

  return (
    <section className="mx-auto max-w-lg px-6 py-16">
      <Link to="/" className="text-sm text-ink/50 hover:text-ink">← Volver</Link>
      <h1 className="font-display text-3xl mt-4">Consultar Solicitud</h1>

      {step === "form" && (
        <form onSubmit={handleStart} className="mt-8 space-y-4">
          <label className="block">
            <span className="text-sm font-medium">Código de seguimiento</span>
            <input value={trackingCode} onChange={e => setTrackingCode(e.target.value)}
              placeholder="CONV-2026-XXXXXXXX" required
              className="mt-1 w-full rounded-md border border-ink/20 bg-white px-3 py-2 outline-none focus:border-brass" />
          </label>
          <label className="block">
            <span className="text-sm font-medium">DNI</span>
            <input value={dni} onChange={e => setDni(e.target.value)} inputMode="numeric" placeholder="12345678" required
              className="mt-1 w-full rounded-md border border-ink/20 bg-white px-3 py-2 outline-none focus:border-brass" />
          </label>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={loading}
            className="w-full rounded-md bg-brass text-white py-2.5 font-medium hover:opacity-90 disabled:opacity-50">
            {loading ? "Enviando…" : "Solicitar código OTP"}
          </button>
        </form>
      )}

      {step === "otp" && (
        <form onSubmit={handleVerify} className="mt-8 space-y-4">
          <p className="text-sm text-ink/60">Ingresa el código OTP (en desarrollo: revisa la consola del servidor).</p>
          <label className="block">
            <span className="text-sm font-medium">Código OTP (6 dígitos)</span>
            <input value={otp} onChange={e => setOtp(e.target.value)} inputMode="numeric" placeholder="123456" required
              className="mt-1 w-full rounded-md border border-ink/20 bg-white px-3 py-2 outline-none focus:border-brass" />
          </label>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={loading}
            className="w-full rounded-md bg-brass text-white py-2.5 font-medium hover:opacity-90 disabled:opacity-50">
            {loading ? "Verificando…" : "Verificar"}
          </button>
        </form>
      )}

      {step === "result" && request && (
        <div className="mt-8 space-y-6">
          {/* Status card */}
          <div className="rounded-md border border-ink/10 p-4 space-y-2 text-sm">
            <p><span className="font-medium">Código:</span> {request.trackingCode}</p>
            <p><span className="font-medium">Tipo:</span> {request.requestType === "FOREIGN_MOBILITY" ? "Movilidad Extranjero" : "Traslado Externo"}</p>
            <p><span className="font-medium">Estado:</span> <span className={request.status === "SUBSANACION" ? "text-amber-700 font-semibold" : ""}>{STATUS_LABELS[request.status] ?? request.status}</span></p>
          </div>

          {/* Subsanación upload section */}
          {request.status === "SUBSANACION" && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-4 space-y-4">
              <div>
                <p className="font-semibold text-amber-800 text-sm">EP solicita los siguientes documentos:</p>
                {request.subsanacionNote && (
                  <p className="text-sm text-amber-900 mt-1 italic">"{request.subsanacionNote}"</p>
                )}
              </div>

              {request.requestedDocTypes.map(dt => {
                const uploaded = docs.filter(d => d.docType === dt);
                return (
                  <div key={dt} className="bg-white rounded-md border border-amber-200 p-3 text-sm">
                    <p className="font-medium mb-1">{DOC_TYPE_LABELS[dt] ?? dt}</p>
                    {uploaded.length > 0 && (
                      <ul className="mb-2 text-xs text-green-700">
                        {uploaded.map(d => <li key={d.id}>✓ {d.originalName} ({fmt(d.sizeBytes)})</li>)}
                      </ul>
                    )}
                    <div className="flex items-center gap-2">
                      <input ref={el => { fileRefs.current[dt] = el; }} type="file"
                        accept=".pdf,.doc,.docx,.png,.jpg,.jpeg" className="text-xs flex-1" />
                      <button onClick={() => handleUpload(dt)} disabled={uploading === dt}
                        className="rounded bg-brass text-white px-2.5 py-1 text-xs disabled:opacity-50">
                        {uploading === dt ? "Subiendo…" : "Subir"}
                      </button>
                    </div>
                  </div>
                );
              })}

              {uploadError && <p className="text-xs text-red-600">{uploadError}</p>}

              {allUploaded && (
                <button onClick={handleNotifyEP} disabled={notifying}
                  className="w-full rounded-md bg-ink text-sand py-2 text-sm font-medium hover:bg-ink/90 disabled:opacity-50">
                  {notifying ? "Notificando…" : "Notificar a EP — subsanación completada"}
                </button>
              )}
            </div>
          )}

          {/* Auto-find syllabus during SUBSANACION */}
          {request.status === "SUBSANACION" && request.requestedDocTypes.includes("SILABOS") && (
            <AutoFindSyllabus
              requestId={request.id}
              publicToken={token}
              onAttached={async () => {
                const dData = await apiFetch<{ ok: true; documents: DocRecord[] }>(
                  `/public/requests/${request.id}/documents`,
                  { headers: { Authorization: `Bearer ${token}` } },
                ).catch(() => ({ ok: true as const, documents: [] as DocRecord[] }));
                setDocs(dData.documents);
              }}
            />
          )}

          {/* Timeline */}
          <div>
            <h2 className="font-semibold text-sm mb-2">Historial</h2>
            <ul className="space-y-2">
              {request.timeline.map((ev, i) => (
                <li key={i} className="text-sm border-l-2 border-brass pl-3">
                  <span className="font-medium">{ev.eventType}</span>
                  {ev.note && <span className="text-ink/60"> — {ev.note}</span>}
                  <span className="block text-xs text-ink/40">{new Date(ev.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </div>

          <button onClick={() => { setStep("form"); setRequest(null); setDocs([]); setToken(""); }}
            className="text-sm text-ink/50 underline hover:text-ink">
            Consultar otra solicitud
          </button>
        </div>
      )}
    </section>
  );
}
