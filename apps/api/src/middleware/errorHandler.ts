import type { Request, Response, NextFunction } from "express";
import type { ApiError } from "@uma/shared";

export function notFound(_req: Request, res: Response) {
  const body: ApiError = { ok: false, error: "Not Found" };
  res.status(404).json(body);
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const message = err instanceof Error ? err.message : "Internal Server Error";
  console.error("[error]", message);
  const body: ApiError = { ok: false, error: message };
  res.status(500).json(body);
}
