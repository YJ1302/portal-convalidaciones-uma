import type { Request } from "express";
import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.SESSION_SECRET ?? "dev-secret-change-me";

/** Returns the trackingCode from a valid public Bearer token, or null */
export function publicTokenTrackingCode(req: Request): string | null {
  const auth = req.headers.authorization ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET) as { trackingCode: string };
    return payload.trackingCode ?? null;
  } catch {
    return null;
  }
}

/** True if request has a valid staff session */
export function isStaffAuthed(req: Request): boolean {
  return !!req.session?.userId;
}
