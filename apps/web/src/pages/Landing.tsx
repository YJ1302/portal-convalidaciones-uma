import { Link } from "react-router-dom";

export default function Landing() {
  return (
    <section className="mx-auto max-w-5xl px-6 py-20">
      <p className="text-xs uppercase tracking-[0.3em] text-brass mb-4">
        Bienvenido
      </p>
      <h1 className="font-display text-4xl md:text-5xl leading-tight max-w-2xl">
        Portal de Convalidaciones
      </h1>
      <p className="mt-4 max-w-xl text-ink/70">
        Gestione y consulte solicitudes de convalidación de asignaturas.
        Seleccione una opción para continuar.
      </p>

      <div className="mt-10 grid gap-4 sm:grid-cols-2 max-w-xl">
        <Link
          to="/staff"
          className="group rounded-lg border border-ink/15 bg-white px-6 py-5 transition hover:border-ink/40 hover:shadow-sm"
        >
          <span className="font-display text-lg">Ingresar Staff</span>
          <span className="block text-sm text-ink/60 mt-1">
            Acceso para personal y revisores →
          </span>
        </Link>

        <Link
          to="/consulta"
          className="group rounded-lg border border-ink/15 bg-ink text-sand px-6 py-5 transition hover:bg-ink/90"
        >
          <span className="font-display text-lg">Consultar Solicitud</span>
          <span className="block text-sm text-sand/70 mt-1">
            Seguimiento por código y DNI →
          </span>
        </Link>
      </div>
    </section>
  );
}
