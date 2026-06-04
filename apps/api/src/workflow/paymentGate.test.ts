/**
 * Payment-gate tests for EXTERNAL_TRANSFER.
 * Run with: npx tsx src/workflow/paymentGate.test.ts
 */
import assert from "node:assert/strict";
import { getAllowedTransitions, getTransition, PAYMENT_GATE_DAYS } from "./index.js";

// ─── Happy path ───────────────────────────────────────────────────────────────

// CREATED → EP_REVIEW (ADMISION)
assert.ok(getTransition("EXTERNAL_TRANSFER", "CREATED", "EP_REVIEW"), "CREATED→EP_REVIEW must exist");

// EP_REVIEW → EP_APPROVED (EP)
assert.ok(getTransition("EXTERNAL_TRANSFER", "EP_REVIEW", "EP_APPROVED"), "EP_REVIEW→EP_APPROVED must exist");

// EP_APPROVED → PAYMENT_PENDING (EP or ADMISION)
const toPending = getTransition("EXTERNAL_TRANSFER", "EP_APPROVED", "PAYMENT_PENDING");
assert.ok(toPending, "EP_APPROVED→PAYMENT_PENDING must exist");
assert.ok(toPending!.allowedRoles.includes("ADMISION"), "ADMISION must be allowed");
assert.equal(toPending!.nextAssignedRole, "ADMISION", "ADMISION owns PAYMENT_PENDING");

// PAYMENT_PENDING → EP_REPORT_EMITTED (ADMISION confirms payment)
const toReport = getTransition("EXTERNAL_TRANSFER", "PAYMENT_PENDING", "EP_REPORT_EMITTED");
assert.ok(toReport, "PAYMENT_PENDING→EP_REPORT_EMITTED must exist");
assert.ok(toReport!.allowedRoles.includes("ADMISION"), "ADMISION must confirm payment");
assert.equal(toReport!.nextAssignedRole, "DECANATURA", "DECANATURA takes over after payment");

// EP_REPORT_EMITTED → DECANATURA_RESOLUTION → OSAR_PROCESSING → CLOSED
assert.ok(getTransition("EXTERNAL_TRANSFER", "EP_REPORT_EMITTED", "DECANATURA_RESOLUTION"), "EP_REPORT_EMITTED→DECANATURA_RESOLUTION");
assert.ok(getTransition("EXTERNAL_TRANSFER", "DECANATURA_RESOLUTION", "OSAR_PROCESSING"), "DECANATURA→OSAR");
assert.ok(getTransition("EXTERNAL_TRANSFER", "OSAR_PROCESSING", "CLOSED"), "OSAR→CLOSED");

// ─── Unpaid path: must stop at PAYMENT_PENDING ────────────────────────────────

// EP cannot bypass payment gate
const epFromPending = getAllowedTransitions("EXTERNAL_TRANSFER", "PAYMENT_PENDING", "EP");
assert.equal(epFromPending.length, 0, "EP must have no allowed transitions from PAYMENT_PENDING");

// DECANATURA cannot transition from PAYMENT_PENDING
const decFromPending = getAllowedTransitions("EXTERNAL_TRANSFER", "PAYMENT_PENDING", "DECANATURA");
assert.equal(decFromPending.length, 0, "DECANATURA must have no allowed transitions from PAYMENT_PENDING");

// OSAR cannot transition from PAYMENT_PENDING
const osarFromPending = getAllowedTransitions("EXTERNAL_TRANSFER", "PAYMENT_PENDING", "OSAR");
assert.equal(osarFromPending.length, 0, "OSAR must have no allowed transitions from PAYMENT_PENDING");

// There is no direct EP_APPROVED→DECANATURA transition
assert.equal(getTransition("EXTERNAL_TRANSFER", "EP_APPROVED", "DECANATURA_RESOLUTION"), undefined, "EP_APPROVED cannot jump to DECANATURA");
assert.equal(getTransition("EXTERNAL_TRANSFER", "EP_APPROVED", "OSAR_PROCESSING"), undefined, "EP_APPROVED cannot jump to OSAR");

// ─── Expiry path ──────────────────────────────────────────────────────────────

// PAYMENT_PENDING → EXPIRED (ADMISION/ADMIN only)
const toExpired = getTransition("EXTERNAL_TRANSFER", "PAYMENT_PENDING", "EXPIRED");
assert.ok(toExpired, "PAYMENT_PENDING→EXPIRED must exist");
assert.ok(toExpired!.allowedRoles.includes("ADMISION"), "ADMISION can mark expired");
assert.ok(toExpired!.allowedRoles.includes("ADMIN"), "ADMIN can mark expired");
assert.equal(toExpired!.nextAssignedRole, null, "No owner after expiry");

// EXPIRED has no further transitions
const fromExpired = getAllowedTransitions("EXTERNAL_TRANSFER", "EXPIRED", "ADMIN");
assert.equal(fromExpired.length, 0, "EXPIRED is a terminal state — no further transitions");

// ─── PAYMENT_GATE_DAYS config ────────────────────────────────────────────────

assert.equal(PAYMENT_GATE_DAYS, 15, "Default payment gate is 15 days");

// ─── FOREIGN_MOBILITY is not affected ────────────────────────────────────────

assert.equal(getTransition("FOREIGN_MOBILITY", "EP_REVIEW", "PAYMENT_PENDING"), undefined, "FOREIGN_MOBILITY has no PAYMENT_PENDING");

console.log("✓ All payment-gate tests passed");
