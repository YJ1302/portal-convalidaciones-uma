import type { Request, Response, NextFunction } from "express";
import type { Role } from "@prisma/client";

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session?.userId) {
    res.status(401).json({ ok: false, error: "Unauthorized" });
    return;
  }
  next();
}

export function requireRole(roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.session?.userId) {
      res.status(401).json({ ok: false, error: "Unauthorized" });
      return;
    }
    if (!roles.includes(req.session.userRole as Role)) {
      res.status(403).json({ ok: false, error: "Forbidden" });
      return;
    }
    next();
  };
}
