import { Router } from "express";
import type { HealthResponse } from "@uma/shared";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json({ ok: true, name: "Portal Convalidaciones UMA", version: "0.1.0" });
});

healthRouter.get("/health", (_req, res) => {
  const body: HealthResponse = { ok: true };
  res.json(body);
});
