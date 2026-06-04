import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiFetch } from "../lib/api";

export default function NewRequest() {
  const navigate = useNavigate();
  const [requestType, setRequestType] = useState<"FOREIGN_MOBILITY" | "EXTERNAL_TRANSFER">("FOREIGN_MOBILITY");
  const [studentDni, setStudentDni] = useState("");
  const [studentEmail, setStudentEmail] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: true; request: { id: string } }>("/requests", {
        method: "POST",
        body: JSON.stringify({ requestType, studentDni, studentEmail: studentEmail || undefined }),
      });
      navigate(`/requests/${res.request.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto max-w-md px-6 py-16">
      <Link to="/dashboard" className="text-sm text-ink/50 hover:text-ink">← Dashboard</Link>
      <h1 className="font-display text-3xl mt-4">Nueva Solicitud</h1>

      <form onSubmit={handleSubmit} className="mt-8 space-y-4">
        <div>
          <span className="text-sm font-medium block mb-2">Tipo de solicitud</span>
          <div className="flex gap-3">
            {([
              ["FOREIGN_MOBILITY", "Movilidad Extranjero"],
              ["EXTERNAL_TRANSFER", "Traslado Externo"],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setRequestType(val)}
                className={`flex-1 rounded-md border py-2.5 text-sm transition ${
                  requestType === val ? "bg-ink text-sand border-ink" : "border-ink/20 hover:border-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <label className="block">
          <span className="text-sm font-medium">DNI del estudiante</span>
          <input
            type="text"
            value={studentDni}
            onChange={(e) => setStudentDni(e.target.value)}
            placeholder="12345678"
            required
            className="mt-1 w-full rounded-md border border-ink/20 bg-white px-3 py-2 outline-none focus:border-brass"
          />
        </label>

        <label className="block">
          <span className="text-sm font-medium">Email del estudiante (opcional)</span>
          <input
            type="email"
            value={studentEmail}
            onChange={(e) => setStudentEmail(e.target.value)}
            placeholder="estudiante@uma.edu"
            className="mt-1 w-full rounded-md border border-ink/20 bg-white px-3 py-2 outline-none focus:border-brass"
          />
        </label>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-md bg-brass text-white py-2.5 font-medium transition hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? "Creando…" : "Crear solicitud"}
        </button>
      </form>
    </section>
  );
}
