import { Router } from "express";
import { nanoid } from "nanoid";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { INITIAL_ASSIGNED_ROLE } from "../workflow/index.js";
import { getMissingDocs } from "../lib/docRules.js";
import type { RequestType, Role } from "@prisma/client";

export const requestsRouter = Router();

function trackingCode() {
  return `CONV-${new Date().getFullYear()}-${nanoid(8).toUpperCase()}`;
}

requestsRouter.post("/requests", requireAuth, async (req, res, next) => {
  try {
    const { requestType, studentDni, studentEmail } = req.body as {
      requestType: RequestType;
      studentDni: string;
      studentEmail?: string;
    };
    if (!requestType || !studentDni) {
      res.status(400).json({ ok: false, error: "requestType and studentDni required" });
      return;
    }
    const assignedRole: Role = INITIAL_ASSIGNED_ROLE[requestType];
    const request = await prisma.convalidationRequest.create({
      data: {
        requestType,
        studentDni,
        studentEmail,
        assignedRole,
        createdByUserId: req.session.userId!,
        trackingCode: trackingCode(),
        status: "CREATED",
        events: {
          create: {
            actorUserId: req.session.userId,
            eventType: "REQUEST_CREATED",
            toStatus: "CREATED",
          },
        },
      },
      include: { events: true },
    });
    res.status(201).json({ ok: true, request });
  } catch (err) {
    next(err);
  }
});

requestsRouter.get("/requests", requireAuth, async (req, res, next) => {
  try {
    const userRole = req.session.userRole as Role;
    // ADMIN sees all; others see their queue + requests they created
    const where = userRole === "ADMIN"
      ? {}
      : { OR: [{ assignedRole: userRole }, { createdByUserId: req.session.userId }] };

    const requests = await prisma.convalidationRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: { createdBy: { select: { name: true, email: true } } },
    });
    res.json({ ok: true, requests });
  } catch (err) {
    next(err);
  }
});

requestsRouter.get("/requests/:id", requireAuth, async (req, res, next) => {
  try {
    const request = await prisma.convalidationRequest.findUnique({
      where: { id: req.params.id },
      include: {
        events: { orderBy: { createdAt: "asc" } },
        documents: {
          include: {
            extractions: {
              select: { id: true, extractedText: true, extractedJson: true, createdAt: true },
            },
          },
        },
        createdBy: { select: { name: true, email: true } },
      },
    });
    if (!request) { res.status(404).json({ ok: false, error: "Not found" }); return; }
    const uploadedDocTypes = request.documents.map((d) => d.docType);
    const missingDocs = getMissingDocs(request.requestType as RequestType, request.status, uploadedDocTypes);
    res.json({ ok: true, request, missingDocs });
  } catch (err) {
    next(err);
  }
});
