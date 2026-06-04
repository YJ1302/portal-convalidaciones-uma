import type { Role, RequestType } from "@prisma/client";
import { addBusinessDays } from "./sla.js";

export interface TransitionDef {
  from: string;
  to: string;
  allowedRoles: Role[];
  /** Role that becomes assignedRole on the request after transition */
  nextAssignedRole: Role | null;
  /** SLA rule applied after transition */
  sla?: { stage: string; businessDays: number };
}

// ─── FOREIGN_MOBILITY ────────────────────────────────────────────────────────
// SOP: Convenios → EP (2d SLA on emit) → Decanatura (2d SLA on resolution) → OSAR → Closed
const FOREIGN_MOBILITY_TRANSITIONS: TransitionDef[] = [
  {
    from: "CREATED",
    to: "EP_REVIEW",
    allowedRoles: ["CONVENIOS", "ADMIN"],
    nextAssignedRole: "EP",
    sla: { stage: "EP", businessDays: 2 },
  },
  {
    from: "EP_REVIEW",
    to: "EP_REPORT_EMITTED",
    allowedRoles: ["EP", "ADMIN"],
    nextAssignedRole: "DECANATURA",
  },
  {
    from: "EP_REPORT_EMITTED",
    to: "DECANATURA_RESOLUTION",
    allowedRoles: ["DECANATURA", "ADMIN"],
    nextAssignedRole: "DECANATURA",
    sla: { stage: "DECANATURA", businessDays: 2 },
  },
  {
    from: "DECANATURA_RESOLUTION",
    to: "OSAR_PROCESSING",
    allowedRoles: ["DECANATURA", "ADMIN"],
    nextAssignedRole: "OSAR",
  },
  {
    from: "OSAR_PROCESSING",
    to: "CLOSED",
    allowedRoles: ["OSAR", "ADMIN"],
    nextAssignedRole: null,
  },
];

// ─── EXTERNAL_TRANSFER ───────────────────────────────────────────────────────
// SOP: Admisión → EP_REVIEW → (SUBSANACION 30d | EP_APPROVED) → PAYMENT_PENDING
//       (15 cal days) → EP_REPORT_EMITTED (2d SLA) → DECANATURA_RESOLUTION (2d SLA) → OSAR → Closed
//       PAYMENT_PENDING → EXPIRED if no payment within PAYMENT_GATE_DAYS

/** Calendar days before ADMISION/ADMIN may mark a PAYMENT_PENDING request as EXPIRED */
export const PAYMENT_GATE_DAYS = 15;

const EXTERNAL_TRANSFER_TRANSITIONS: TransitionDef[] = [
  {
    from: "CREATED",
    to: "EP_REVIEW",
    allowedRoles: ["ADMISION", "ADMIN"],
    nextAssignedRole: "EP",
  },
  {
    from: "EP_REVIEW",
    to: "SUBSANACION",
    allowedRoles: ["EP", "ADMIN"],
    nextAssignedRole: "EP",
    sla: { stage: "SUBSANACION", businessDays: 30 },
  },
  {
    from: "EP_REVIEW",
    to: "EP_APPROVED",
    allowedRoles: ["EP", "ADMIN"],
    nextAssignedRole: "ADMISION",
  },
  {
    from: "SUBSANACION",
    to: "EP_REVIEW",
    allowedRoles: ["EP", "ADMISION", "ADMIN"],
    nextAssignedRole: "EP",
  },
  {
    from: "EP_APPROVED",
    to: "PAYMENT_PENDING",
    allowedRoles: ["EP", "ADMISION", "ADMIN"],
    nextAssignedRole: "ADMISION",
  },
  // ADMISION confirms payment proof → moves directly to EP_REPORT_EMITTED → Decanatura
  {
    from: "PAYMENT_PENDING",
    to: "EP_REPORT_EMITTED",
    allowedRoles: ["ADMISION", "ADMIN"],
    nextAssignedRole: "DECANATURA",
    sla: { stage: "DECANATURA", businessDays: 2 },
  },
  // No payment within PAYMENT_GATE_DAYS → EXPIRED
  {
    from: "PAYMENT_PENDING",
    to: "EXPIRED",
    allowedRoles: ["ADMISION", "ADMIN"],
    nextAssignedRole: null,
  },
  {
    from: "EP_REPORT_EMITTED",
    to: "DECANATURA_RESOLUTION",
    allowedRoles: ["DECANATURA", "ADMIN"],
    nextAssignedRole: "DECANATURA",
  },
  {
    from: "DECANATURA_RESOLUTION",
    to: "OSAR_PROCESSING",
    allowedRoles: ["DECANATURA", "ADMIN"],
    nextAssignedRole: "OSAR",
  },
  {
    from: "OSAR_PROCESSING",
    to: "CLOSED",
    allowedRoles: ["OSAR", "ADMIN"],
    nextAssignedRole: null,
  },
];

const TRANSITIONS: Record<RequestType, TransitionDef[]> = {
  FOREIGN_MOBILITY: FOREIGN_MOBILITY_TRANSITIONS,
  EXTERNAL_TRANSFER: EXTERNAL_TRANSFER_TRANSITIONS,
};

export function getTransition(
  requestType: RequestType,
  fromStatus: string,
  toStatus: string,
): TransitionDef | undefined {
  return TRANSITIONS[requestType]?.find(
    (t) => t.from === fromStatus && t.to === toStatus,
  );
}

export function getAllowedTransitions(
  requestType: RequestType,
  currentStatus: string,
  role: Role,
): TransitionDef[] {
  return (TRANSITIONS[requestType] ?? []).filter(
    (t) => t.from === currentStatus && (t.allowedRoles.includes(role) || role === "ADMIN"),
  );
}

export function computeSla(transition: TransitionDef, now: Date): { slaDueAt: Date; slaStage: string } | null {
  if (!transition.sla) return null;
  return {
    slaDueAt: addBusinessDays(now, transition.sla.businessDays),
    slaStage: transition.sla.stage,
  };
}

/** Initial assignedRole when a request is created */
export const INITIAL_ASSIGNED_ROLE: Record<RequestType, Role> = {
  FOREIGN_MOBILITY: "CONVENIOS",
  EXTERNAL_TRANSFER: "ADMISION",
};
