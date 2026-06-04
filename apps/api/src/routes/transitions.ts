import { Router } from "express";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { getTransition, computeSla, getAllowedTransitions, PAYMENT_GATE_DAYS } from "../workflow/index.js";
import type { Role, RequestType } from "@prisma/client";

export const transitionsRouter = Router();

transitionsRouter.post("/requests/:id/transition", requireAuth, async (req, res, next) => {
  try {
    const { toStatus, note, requestedDocTypes } = req.body as {
      toStatus?: string;
      note?: string;
      requestedDocTypes?: string[];
    };
    if (!toStatus) {
      res.status(400).json({ ok: false, error: "toStatus required" });
      return;
    }

    // Validate SUBSANACION must include requestedDocTypes
    if (toStatus === "SUBSANACION" && (!requestedDocTypes || requestedDocTypes.length === 0)) {
      res.status(400).json({ ok: false, error: "requestedDocTypes required for SUBSANACION transition" });
      return;
    }

    const request = await prisma.convalidationRequest.findUnique({ where: { id: req.params.id } });
    if (!request) { res.status(404).json({ ok: false, error: "Request not found" }); return; }

    const userRole = req.session.userRole as Role;
    const transition = getTransition(request.requestType as RequestType, request.status, toStatus);

    if (!transition) {
      res.status(422).json({ ok: false, error: `Transition ${request.status}→${toStatus} not defined for ${request.requestType}` });
      return;
    }
    if (!transition.allowedRoles.includes(userRole)) {
      res.status(403).json({ ok: false, error: `Role ${userRole} cannot perform this transition` });
      return;
    }

    // Guard: EXPIRED is only allowed after PAYMENT_GATE_DAYS calendar days
    if (toStatus === "EXPIRED") {
      const pendingAt = (request as { paymentPendingAt: Date | null }).paymentPendingAt;
      if (!pendingAt) {
        res.status(422).json({ ok: false, error: "No paymentPendingAt recorded for this request" });
        return;
      }
      const msElapsed = Date.now() - pendingAt.getTime();
      const daysElapsed = msElapsed / (1000 * 60 * 60 * 24);
      if (daysElapsed < PAYMENT_GATE_DAYS) {
        res.status(422).json({
          ok: false,
          error: `Cannot expire before ${PAYMENT_GATE_DAYS} days. ${Math.ceil(PAYMENT_GATE_DAYS - daysElapsed)} day(s) remaining.`,
        });
        return;
      }
    }

    const sla = computeSla(transition, new Date());

    const updated = await prisma.convalidationRequest.update({
      where: { id: request.id },
      data: {
        status: toStatus,
        assignedRole: transition.nextAssignedRole,
        ...(sla ? { slaDueAt: sla.slaDueAt, slaStage: sla.slaStage, slaBreached: false } : {}),
        ...(toStatus === "PAYMENT_PENDING" ? { paymentPendingAt: new Date() } : {}),
        ...(toStatus === "SUBSANACION"
          ? { requestedDocTypes: requestedDocTypes!, subsanacionNote: note ?? null }
          : {}),
        // Clear subsanación fields when leaving SUBSANACION
        ...(request.status === "SUBSANACION" && toStatus !== "SUBSANACION"
          ? { requestedDocTypes: [], subsanacionNote: null }
          : {}),
        events: {
          create: {
            actorUserId: req.session.userId,
            eventType: "STATUS_CHANGED",
            fromStatus: request.status,
            toStatus,
            note: note ?? null,
          },
        },
      },
      include: { events: { orderBy: { createdAt: "asc" } } },
    });

    res.json({ ok: true, request: updated });
  } catch (err) { next(err); }
});

transitionsRouter.get("/requests/:id/transitions", requireAuth, async (req, res, next) => {
  try {
    const request = await prisma.convalidationRequest.findUnique({ where: { id: req.params.id } });
    if (!request) { res.status(404).json({ ok: false, error: "Not found" }); return; }

    const transitions = getAllowedTransitions(
      request.requestType as RequestType,
      request.status,
      req.session.userRole as Role,
    );
    res.json({ ok: true, transitions: transitions.map((t) => ({ from: t.from, to: t.to })) });
  } catch (err) { next(err); }
});
