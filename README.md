# Portal de Convalidaciones – UMA

Phase 4. Documents + Subsanación UX + PDF generation + OSAR polish. Built on Phases 1–3.

## Structure
- `apps/api` — Express + TypeScript + Prisma + session auth
- `apps/web` — React + Vite + TypeScript + Tailwind
- `packages/shared` — shared TypeScript types
- `docker-compose.yml` — Postgres 16

## Prerequisites
Node 18+, pnpm 9+, Docker.

## Setup & run

```bash
# 1. install deps
pnpm install

# 2. env files
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env

# 3. start Postgres
docker compose up -d

# 4. run migration
pnpm prisma:migrate

# 5. seed users
pnpm prisma:seed

# 6. run everything (api + web in parallel)
pnpm dev
```

- API: http://localhost:4000
- Web: http://localhost:5173

## Seeded staff accounts (dev only)
All passwords: `Password1!`

| Email | Role |
|---|---|
| admin@uma.edu | ADMIN |
| convenios@uma.edu | CONVENIOS |
| admision@uma.edu | ADMISION |
| ep@uma.edu | EP |
| decanatura@uma.edu | DECANATURA |
| osar@uma.edu | OSAR |

## API quick-test

```bash
# health checks
curl http://localhost:4000/health
curl http://localhost:4000/db/ping

# login (stores session cookie)
curl -c cookies.txt -X POST http://localhost:4000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@uma.edu","password":"Password1!"}'

# create a request
curl -b cookies.txt -X POST http://localhost:4000/requests \
  -H "Content-Type: application/json" \
  -d '{"requestType":"FOREIGN_MOBILITY","studentDni":"12345678"}'

# start OTP (trackingCode from above response)
curl -X POST http://localhost:4000/public/access/start \
  -H "Content-Type: application/json" \
  -d '{"dni":"12345678","trackingCode":"CONV-..."}'
# OTP printed to API console in dev mode

# verify OTP and get public token
curl -X POST http://localhost:4000/public/access/verify \
  -H "Content-Type: application/json" \
  -d '{"dni":"12345678","trackingCode":"CONV-...","otp":"123456"}'

# view public request with token
curl http://localhost:4000/public/requests/CONV-... \
  -H "Authorization: Bearer <token>"
```

## Stop Postgres
```bash
docker compose down
```

## Phase 3 — Workflow test steps

### FOREIGN_MOBILITY (Movilidad extranjero)
```bash
# 1. Login as CONVENIOS — create request
curl -c c.txt -X POST localhost:4000/auth/login -H "Content-Type: application/json" \
  -d '{"email":"convenios@uma.edu","password":"Password1!"}'
curl -b c.txt -X POST localhost:4000/requests -H "Content-Type: application/json" \
  -d '{"requestType":"FOREIGN_MOBILITY","studentDni":"11111111"}'
# → assignedRole: CONVENIOS, status: CREATED

# 2. CONVENIOS → send to EP (SLA 2 business days starts)
curl -b c.txt -X POST localhost:4000/requests/<id>/transition -H "Content-Type: application/json" \
  -d '{"toStatus":"EP_REVIEW","note":"Certificado enviado a EP"}'
# → status: EP_REVIEW, assignedRole: EP, slaDueAt: +2 business days

# 3. EP → emit informe
# login as ep@uma.edu, then:
curl -b c_ep.txt -X POST localhost:4000/requests/<id>/transition \
  -H "Content-Type: application/json" -d '{"toStatus":"EP_REPORT_EMITTED"}'
# → assignedRole: DECANATURA

# 4. DECANATURA → resolution (SLA 2 business days)
# login as decanatura@uma.edu
curl -b c_dean.txt -X POST localhost:4000/requests/<id>/transition \
  -H "Content-Type: application/json" -d '{"toStatus":"DECANATURA_RESOLUTION"}'

# 5. DECANATURA → OSAR
curl -b c_dean.txt -X POST localhost:4000/requests/<id>/transition \
  -H "Content-Type: application/json" -d '{"toStatus":"OSAR_PROCESSING"}'

# 6. OSAR → CLOSED
# login as osar@uma.edu
curl -b c_osar.txt -X POST localhost:4000/requests/<id>/transition \
  -H "Content-Type: application/json" -d '{"toStatus":"CLOSED"}'
```

### EXTERNAL_TRANSFER (Traslado externo)
Same pattern with these statuses:
`CREATED (ADMISION) → EP_REVIEW → [SUBSANACION 30d SLA | EP_APPROVED] → PAYMENT_VERIFIED → EP_REPORT_EMITTED (2d SLA) → DECANATURA_RESOLUTION (2d SLA) → OSAR_PROCESSING → CLOSED`

Key branch: EP can send to `SUBSANACION` (30 business days SLA) and back to `EP_REVIEW` when docs arrive.
If ADMISION does not confirm payment: EP_APPROVED → CLOSED (no payment path).

### SLA recompute (admin)
```bash
curl -b c_admin.txt localhost:4000/admin/sla/recompute
# → { ok: true, breached: N }  marks slaBreached=true on overdue open requests
```

### Available transitions per request
```bash
curl -b c.txt localhost:4000/requests/<id>/transitions
# → { ok: true, transitions: [{ from, to }] }  — only transitions allowed for your role
```
