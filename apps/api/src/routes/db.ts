import { Router } from "express";
import type { DbPingResponse } from "@uma/shared";
import { dbPing } from "../db.js";

export const dbRouter = Router();

dbRouter.get("/db/ping", async (_req, res, next) => {
  try {
    const ok = await dbPing();
    const body: DbPingResponse = { ok };
    res.json(body);
  } catch (err) {
    next(err);
  }
});
