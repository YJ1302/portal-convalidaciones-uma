import { Link, Outlet } from "react-router-dom";

export default function App() {
  return (
    <div className="min-h-screen bg-sand text-ink font-body flex flex-col">
      <header className="border-b border-ink/10">
        <div className="mx-auto max-w-5xl px-6 py-4 flex items-center justify-between">
          <Link to="/" className="font-display text-lg tracking-tight">
            UMA <span className="text-brass">·</span> Convalidaciones
          </Link>
          <span className="text-xs uppercase tracking-[0.2em] text-ink/50">
            Portal académico
          </span>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-ink/10">
        <div className="mx-auto max-w-5xl px-6 py-4 text-xs text-ink/50">
          © {new Date().getFullYear()} Universidad — Portal de Convalidaciones · Fase 2
        </div>
      </footer>
    </div>
  );
}
