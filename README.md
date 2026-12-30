# Kenya Payroll, Onboarding & Asset Management System

```
BE/    NestJS 11 (Fastify adapter) · node:sqlite · Zod · Vitest          → http://localhost:4000/api
FE/    React 19 · Vite · React Router                                     → http://localhost:5173
docs/  architecture.md (ERD, state machines, controls) · statutory-spec.md · rbac-matrix.md
```
Why Fastify: Nest's Fastify adapter serves substantially more requests/sec than the Express adapter; all HTTP code is adapter-agnostic Nest (guards, interceptors, filters), domain logic is plain TypeScript services.

## Runbook (local)
Requires Node ≥ 22.5 (uses built-in `node:sqlite`; tested on Node 24).
```bash
# 1. backend
cd BE && npm install
npm run seed          # creates data/hrms.db with demo users, staff, contracts, assets, onboarding checklist
npm run dev           # API on :4000   (PORT, DB_PATH, JWT_SECRET, SIGNING_KEY env vars)
# 2. frontend (new terminal)
cd FE && npm install && npm run dev      # UI on :5173, proxies /api -> :4000
# 3. tests
cd BE && npm test     # 47 tests: statutory edge cases, lifecycle, retries, RBAC, onboarding, assets
npm run typecheck && npm run docs:rbac   # regenerate docs/rbac-matrix.md from code
```
Demo logins — password `Passw0rd!`: `superadmin@ sysadmin@ hrm@ hro@ linemanager@ preparer@ checker@ approver@ auditor@ alice@ brian@` + `demo.ke`.

> **Full end-to-end test scenario (onboarding, payroll close, partial failures, retries, payslips, audit): [docs/e2e-testing.md](docs/e2e-testing.md)**

### Walk-through of the full payroll lifecycle (use the role switcher chips on the login page)
1. **preparer** → *Payroll runs* → create `2026-12` → open console → add adjustments → *Compute* → *Lock*. (David Mutiso is **held** — offboarding with an unreturned laptop.) → *Generate bank file* → *Submit for approval*.
2. **checker** → *Sign*; sign-out, **approver** → *Sign*. (Preparer, HR, line manager cannot; signing out of order is rejected.)
3. **checker** → *Mark dispatched to bank* (hash + HMAC signatures re-verified).
4. **checker** → on the batch, mark some lines FAILED with a bank reason code → *Log settlement* → run becomes **PARTIALLY_SETTLED**.
5. **hro** (or checker) → *Reconciliation & retry* → tick failed lines, correct account/phone, give a reason → *Create retry batch*. **approver** signs, **checker** dispatches and logs settlement → run **SETTLED**.
6. **hrm** → *Release payslips* → **alice** sees her payslip + P9A (PDF/CSV). Before release she gets `403 PAYSLIP_NOT_RELEASED`.
7. **linemanager** → *Onboarding* → tick Alice's checklist items (saved instantly with who/when); *Assets* → request / view team assets. **alice** accepts the laptop handover.
8. **auditor** → read-only access to runs, hashes, signatures, retry trail, audit log (hash chain verified).

## API quick reference (prefix `/api`, Bearer JWT)
`POST /auth/login` · `GET /auth/me` · `/employees`, `/employees/:id/contracts` · `/payroll/runs`, `/runs/:id/{adjustments,compute,lock,bank-file,release,release-override,failures,retry-batches}` ·
`/payroll/batches/:id/{submit,sign,dispatch,settlement,cancel,file,verify}` · `/me/payslips`, `/payslips/:lineId` · `/reports/paye/:runId[/csv]`, `/reports/remittance/:runId/csv`, `/p9a/:employeeId[/csv|/pdf]?year=` ·
`/onboarding/{templates,checklists,items/:id/check}` · `/assets…`, `/assignments/:id/{accept,return,transfer}`, `/employees/:id/{clearance,offboarding/start,offboarding/clear}` · `/admin/*`, `/config/statutory`, `/audit`, `/audit/verify`.
Errors: `{ "error": { "code", "message", "details" } }`. Send `Idempotency-Key` on any mutating call for safe retries. Fastify rejects empty JSON bodies, so POSTs from clients must send at least `{}`.

## Controls implemented (and tested)
* RBAC guard on every route; segregation of duties: preparer ≠ signer ≠ releaser, signer ≠ batch creator, config maker ≠ checker, no self role change.
* Idempotency: retry `idempotencyKey`, settlement `reference`, per-line `payrollLineId:attempt`, HTTP `Idempotency-Key`; DB partial unique index makes a second live payment for a payroll line impossible; PAID is terminal.
* Concurrency: `BEGIN IMMEDIATE` write transactions + optimistic batch `version` (`expectedVersion`).
* Immutability: DB triggers on locked lines, bank files, signatures, settlement reports, config versions, audit log (hash-chained).
* Statutory rates are effective-dated rows, snapshotted into each run — nothing hard-coded.

## Known gaps / before production
* **Verify every statutory value** (PAYE bands, NSSF limits, SHIF/AHL, reliefs, NITA, due dates) against current KRA / SHA / NSSF / AHL circulars; P9A column layout approximates the KRA card.
* `// TODO: remaining fields` — quarters valuation, post-retirement medical relief, non-NSSF pension caps, bank-specific file layouts (CSV/FIXED/XML are generic), held-line supplementary payments, email/SMS delivery of notifications (outbox table is written, no dispatcher), asymmetric/HSM signing, Postgres migration, password reset/MFA, rate limiting.
* `SIGNING_KEY` / `JWT_SECRET` defaults are for dev only.
