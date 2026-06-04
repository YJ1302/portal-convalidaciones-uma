import { PgBoss } from "pg-boss";

export const JOB_UMA_IMPORT            = "UMA_IMPORT";
export const JOB_UMA_INDEX             = "UMA_INDEX";
export const JOB_DOC_EXTRACT           = "DOC_EXTRACT";
export const JOB_CONVALIDATION_ANALYZE = "CONVALIDATION_ANALYZE";
export const JOB_EXT_SYLLABUS_COLLECT  = "EXT_SYLLABUS_COLLECT";

const ALL_QUEUES = [
  JOB_UMA_IMPORT, JOB_UMA_INDEX,
  JOB_DOC_EXTRACT, JOB_CONVALIDATION_ANALYZE,
  JOB_EXT_SYLLABUS_COLLECT,
];

let _boss: PgBoss | null = null;
let _started = false;

/** Lazy singleton — same instance reused by both API server (send) and worker (work). */
export function getBoss(): PgBoss {
  if (!_boss) {
    _boss = new PgBoss({
      connectionString: process.env.DATABASE_URL!,
      archiveCompletedAfterSeconds: 60 * 60 * 24 * 3,
      retryLimit: 2,
      retryDelay: 60,
    });
    _boss.on("error", (err) => console.error("[boss] error:", err.message));
  }
  return _boss;
}

/**
 * Start the boss and ensure all queues exist.
 * pg-boss v12 requires createQueue() before send() or work().
 * Safe to call from both the API server and the worker.
 */
export async function startBoss(): Promise<PgBoss> {
  const b = getBoss();
  if (!_started) {
    await b.start();
    await Promise.all(ALL_QUEUES.map((q) => b.createQueue(q)));
    _started = true;
    console.log("[boss] started, queues ensured:", ALL_QUEUES.join(", "));
  }
  return b;
}
