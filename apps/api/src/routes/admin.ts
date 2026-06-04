import { Router } from "express";
import { prisma } from "../db.js";
import { requireRole } from "../middleware/auth.js";

export const adminRouter = Router();

adminRouter.get("/admin/sla/recompute", requireRole(["ADMIN"]), async (_req, res, next) => {
  try {
    const now = new Date();
    const result = await prisma.convalidationRequest.updateMany({
      where: {
        slaBreached: false,
        slaDueAt: { not: null, lt: now },
        status: { notIn: ["CLOSED"] },
      },
      data: { slaBreached: true },
    });
    res.json({ ok: true, breached: result.count });
  } catch (err) {
    next(err);
  }
});

// Queue overview per role (used by dashboard)
adminRouter.get("/admin/queue", requireRole(["ADMIN"]), async (_req, res, next) => {
  try {
    const counts = await prisma.convalidationRequest.groupBy({
      by: ["assignedRole", "status"],
      _count: { id: true },
      where: { status: { not: "CLOSED" } },
    });
    res.json({ ok: true, counts });
  } catch (err) {
    next(err);
  }
});
