import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import cors from "cors";

// Web dist served in production (same-origin deploy)
const __dirname_  = path.dirname(fileURLToPath(import.meta.url));
// src/index.ts → ../../web/dist  (apps/api/src → apps/api → apps → apps/web/dist)
const WEB_DIST    = path.join(__dirname_, "..", "..", "web", "dist");
import { requestLogger } from "./middleware/logger.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";
import { sessionMiddleware } from "./session.js";
import { healthRouter } from "./routes/health.js";
import { dbRouter } from "./routes/db.js";
import { authRouter } from "./routes/auth.js";
import { requestsRouter } from "./routes/requests.js";
import { transitionsRouter } from "./routes/transitions.js";
import { adminRouter } from "./routes/admin.js";
import { documentsRouter } from "./routes/documents.js";
import { publicDocumentsRouter } from "./routes/publicDocuments.js";
import { templatesRouter } from "./routes/templates.js";
import { syllabusRouter } from "./routes/syllabus.js";
import { umaSyllabusRouter } from "./routes/umaSyllabus.js";
import { ragRouter } from "./routes/rag.js";
import { convalidationRouter } from "./routes/convalidation.js";
import { publicRouter } from "./routes/public.js";
import { agentsRouter } from "./routes/agents.js";
import { startBoss } from "./jobs/boss.js";

const app = express();
const PORT = Number(process.env.PORT ?? 4000);

const isProd = process.env.NODE_ENV === "production";

// In production we serve the web dist from the same origin — no separate CORS needed.
// In dev, allow the Vite dev server origins.
const ALLOWED = isProd
  ? []  // same-origin in prod: CORS not needed for self-requests
  : ["http://localhost:5173", "http://localhost:5174", process.env.WEB_ORIGIN].filter(Boolean);
app.use(cors({ origin: (o, cb) => cb(null, !o || isProd || ALLOWED.includes(o as string)), credentials: true }));

// Serve built web assets (production only — Vite dev server handles this in dev)
if (isProd && fs.existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST));
}
app.use(express.json());
app.use(requestLogger);
app.use(sessionMiddleware);

app.use(healthRouter);
app.use(dbRouter);
app.use(authRouter);
app.use(requestsRouter);
app.use(transitionsRouter);
app.use(adminRouter);
app.use(documentsRouter);
app.use(publicDocumentsRouter);
app.use(templatesRouter);
app.use(syllabusRouter);
app.use(umaSyllabusRouter);
app.use(ragRouter);
app.use(convalidationRouter);
app.use(publicRouter);
app.use(agentsRouter);

// SPA fallback: serve index.html for HTML-accepting GET requests that didn't match an API route.
// This enables client-side routing (/dashboard, /requests/:id, etc.) in production.
if (isProd && fs.existsSync(WEB_DIST)) {
  app.get("*", (req, res, next) => {
    if (req.method === "GET" && req.accepts("html")) {
      const indexPath = path.join(WEB_DIST, "index.html");
      if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
    }
    next();
  });
}

app.use(notFound);
app.use(errorHandler);

// Bootstrap: start boss BEFORE listening so send() is always safe
async function bootstrap() {
  try {
    await startBoss();
    console.log("[boss] ready — API can enqueue jobs");
  } catch (e) {
    console.error("[boss] start failed — agent jobs will be unavailable:", (e as Error).message);
  }
  app.listen(PORT, () => console.log(`[api] listening on http://localhost:${PORT}`));
}

bootstrap();
