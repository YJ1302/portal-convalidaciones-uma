import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma } from "../db.js";

export const publicRouter = Router();

const JWT_SECRET = process.env.SESSION_SECRET ?? "dev-secret-change-me";

function randomOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

publicRouter.post("/public/access/start", async (req, res, next) => {
  try {
    const { dni, trackingCode } = req.body as { dni?: string; trackingCode?: string };
    if (!dni || !trackingCode) {
      res.status(400).json({ ok: false, error: "dni and trackingCode required" });
      return;
    }
    const request = await prisma.convalidationRequest.findUnique({ where: { trackingCode } });
    if (!request || request.studentDni !== dni) {
      res.status(404).json({ ok: false, error: "Request not found" });
      return;
    }
    const otp = randomOtp();
    const otpHash = await bcrypt.hash(otp, 10);
    await prisma.otp.create({
      data: { trackingCode, dni, otpHash, expiresAt: new Date(Date.now() + 10 * 60 * 1000) },
    });
    console.log(`[DEV] OTP for ${trackingCode} / ${dni}: ${otp}`);
    res.json({ ok: true, message: "OTP generated (check server console in dev)" });
  } catch (err) {
    next(err);
  }
});

publicRouter.post("/public/access/verify", async (req, res, next) => {
  try {
    const { dni, trackingCode, otp } = req.body as { dni?: string; trackingCode?: string; otp?: string };
    if (!dni || !trackingCode || !otp) {
      res.status(400).json({ ok: false, error: "dni, trackingCode and otp required" });
      return;
    }
    const record = await prisma.otp.findFirst({
      where: { trackingCode, dni, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!record || !(await bcrypt.compare(otp, record.otpHash))) {
      res.status(401).json({ ok: false, error: "Invalid or expired OTP" });
      return;
    }
    await prisma.otp.update({ where: { id: record.id }, data: { consumedAt: new Date() } });
    const token = jwt.sign({ trackingCode, dni }, JWT_SECRET, { expiresIn: "2h" });
    res.json({ ok: true, token });
  } catch (err) {
    next(err);
  }
});

function verifyPublicToken(token: string): { trackingCode: string; dni: string } | null {
  try {
    return jwt.verify(token, JWT_SECRET) as { trackingCode: string; dni: string };
  } catch {
    return null;
  }
}

publicRouter.get("/public/requests/:trackingCode", async (req, res, next) => {
  try {
    const auth = req.headers.authorization ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    const payload = verifyPublicToken(token);
    if (!payload || payload.trackingCode !== req.params.trackingCode) {
      res.status(401).json({ ok: false, error: "Unauthorized" });
      return;
    }
    const request = await prisma.convalidationRequest.findUnique({
      where: { trackingCode: req.params.trackingCode },
      include: {
        events: { select: { eventType: true, note: true, createdAt: true }, orderBy: { createdAt: "asc" } },
      },
    });
    if (!request) { res.status(404).json({ ok: false, error: "Not found" }); return; }
    res.json({
      ok: true,
      request: {
        id: request.id,
        status: request.status,
        requestType: request.requestType,
        trackingCode: request.trackingCode,
        createdAt: request.createdAt,
        requestedDocTypes: request.requestedDocTypes,
        subsanacionNote: request.subsanacionNote,
        timeline: request.events,
      },
    });
  } catch (err) {
    next(err);
  }
});
