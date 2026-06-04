-- CreateTable: agent run tracking
CREATE TABLE "AgentRun" (
    "id"            TEXT NOT NULL,
    "kind"          TEXT NOT NULL,
    "status"        TEXT NOT NULL DEFAULT 'RUNNING',
    "totalFound"    INTEGER NOT NULL DEFAULT 0,
    "processed"     INTEGER NOT NULL DEFAULT 0,
    "imported"      INTEGER NOT NULL DEFAULT 0,
    "skipped"       INTEGER NOT NULL DEFAULT 0,
    "chunksCreated" INTEGER NOT NULL DEFAULT 0,
    "startedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"     TIMESTAMP(3) NOT NULL,
    "lastError"     TEXT,
    "meta"          JSONB,

    CONSTRAINT "AgentRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AgentRun_kind_status_idx" ON "AgentRun"("kind", "status");
