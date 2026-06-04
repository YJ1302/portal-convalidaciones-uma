import session from "express-session";
import pgSession from "connect-pg-simple";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const pg = require("pg");

const PgStore = pgSession(session);

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

export const sessionMiddleware = session({
  store: new PgStore({ pool, createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET ?? "dev-secret-change-me",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 8 * 60 * 60 * 1000,
  },
});
