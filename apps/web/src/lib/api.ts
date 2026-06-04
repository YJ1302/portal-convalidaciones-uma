// Production (same-origin deploy): BASE="" → fetch("/health") is a relative URL. ✓
// Dev (separate Vite server):      fallback to localhost:4000.
const BASE: string = import.meta.env.PROD
  ? (import.meta.env.VITE_API_URL ?? "")
  : (import.meta.env.VITE_API_URL ?? "http://localhost:4000");

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export async function apiUpload<T>(
  path: string,
  formData: FormData,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    credentials: "include",
    headers: { ...(extraHeaders ?? {}) },
    body: formData,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const API_BASE = BASE;
