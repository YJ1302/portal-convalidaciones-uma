import type { Job, PgBoss } from "pg-boss";
import { prisma } from "../db.js";
import { collectExternalSyllabus } from "../lib/syllabusCollector.js";
import { JOB_EXT_SYLLABUS_COLLECT } from "./boss.js";

export interface ExtSyllabusCollectData {
  requestId: string;
  universityName: string;
  officialDomain?: string;
  courseName?: string;
  program?: string;
  year?: string;
  userId?: string;
}

export function registerExtSyllabusCollect(boss: PgBoss): void {
  boss.work<ExtSyllabusCollectData>(
    JOB_EXT_SYLLABUS_COLLECT,
    { localConcurrency: 3 },
    async (jobs: Job<ExtSyllabusCollectData>[]) => {
      const job = jobs[0];
      if (!job) return;

      const { requestId, universityName, officialDomain, courseName, program, year, userId } = job.data;
      console.log(
        `[EXT_SYLLABUS_COLLECT] ▶ request=${requestId}  univ="${universityName}"  ` +
        `course="${courseName ?? ""}"  domain="${officialDomain ?? "—"}"`,
      );

      try {
        const result = await collectExternalSyllabus({
          requestId, universityName, officialDomain, courseName, program, year,
          uploadedByUserId: userId,
        });

        const summary = result.attached.length > 0
          ? result.attached.map((d) => `${d.docType}(${d.qualityLabel})`).join(", ")
          : "nothing found";
        console.log(
          `[EXT_SYLLABUS_COLLECT] ✓ request=${requestId}  pass=${result.passUsed}  ` +
          `attached=${result.attached.length}  ${summary}`,
        );

        // Record outcome as a request event so UI can detect completion
        await prisma.requestEvent.create({
          data: {
            requestId,
            actorUserId: userId ?? null,
            eventType: "EXT_SYLLABUS_COLLECTED",
            note: JSON.stringify({
              passUsed: result.passUsed,
              attached: result.attached.length,
              docs: result.attached.map((d) => ({ docType: d.docType, qualityLabel: d.qualityLabel, mimeType: d.mimeType })),
              errors: result.errors.slice(0, 5),
            }),
          },
        });

      } catch (e) {
        const msg = (e as Error).message ?? String(e);
        console.error(`[EXT_SYLLABUS_COLLECT] ✗ request=${requestId}:`, (e as Error).stack ?? msg);

        await prisma.requestEvent.create({
          data: {
            requestId,
            actorUserId: userId ?? null,
            eventType: "EXT_SYLLABUS_COLLECT_FAILED",
            note: msg.slice(0, 300),
          },
        }).catch(() => {});

        throw e; // pg-boss will retry up to retryLimit
      }
    },
  );
}
