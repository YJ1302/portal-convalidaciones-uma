import { Router } from "express";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { requireRole } from "../middleware/auth.js";
import { generatePdf } from "../lib/pdfGen.js";
import { isStaffAuthed } from "../lib/requestAccess.js";
import type { RequestType } from "@prisma/client";

export const templatesRouter = Router();

templatesRouter.get("/templates", requireRole(["ADMIN"]), async (_req, res, next) => {
  try {
    const templates = await prisma.template.findMany({ orderBy: { kind: "asc" } });
    res.json({ ok: true, templates });
  } catch (err) { next(err); }
});

templatesRouter.put("/templates/:id", requireRole(["ADMIN"]), async (req, res, next) => {
  try {
    const { title, content } = req.body as { title?: string; content?: string };
    const tpl = await prisma.template.update({
      where: { id: req.params.id },
      data: { ...(title ? { title } : {}), ...(content ? { content } : {}) },
    });
    res.json({ ok: true, template: tpl });
  } catch (err) { next(err); }
});

templatesRouter.post("/requests/:id/generate/:kind", requireAuth, async (req, res, next) => {
  try {
    const request = await prisma.convalidationRequest.findUnique({
      where: { id: req.params.id },
      include: { createdBy: { select: { name: true, email: true } } },
    });
    if (!request) { res.status(404).json({ ok: false, error: "Not found" }); return; }

    const template = await prisma.template.findUnique({ where: { kind: req.params.kind } });
    if (!template) { res.status(404).json({ ok: false, error: `Template ${req.params.kind} not found` }); return; }

    const ctx: Record<string, string> = {
      trackingCode: request.trackingCode,
      studentDni: request.studentDni,
      studentEmail: request.studentEmail ?? "—",
      requestType: request.requestType,
      status: request.status,
      assignedRole: request.assignedRole ?? "—",
      createdBy: request.createdBy.name,
      date: new Date().toLocaleDateString("es-ES"),
      year: String(new Date().getFullYear()),
    };

    const pdfBytes = await generatePdf(template.content, ctx);

    const format = (req.query.format as string) ?? "pdf";
    if (format === "pdf") {
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${request.trackingCode}-${template.kind}.pdf"`);
      res.send(Buffer.from(pdfBytes));
    } else {
      // Return JSON preview
      res.json({ ok: true, kind: template.kind, ctx });
    }
  } catch (err) { next(err); }
});
