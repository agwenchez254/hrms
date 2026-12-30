# Architecture & Data Model

**Stack:** NestJS 11 on the **Fastify** adapter (higher throughput than Express), `node:sqlite` (swap for Postgres in prod — SQL is portable; see *Production notes*), Zod validation, React + Vite front end. Money is **integer cents** everywhere.

```
FE (React/Vite) ──/api──▶ Nest(Fastify) ─ AuthGuard(JWT+RBAC) ─ IdempotencyInterceptor ─ Controllers
                                              └▶ domain services (plain TS: engine, batchService, payslips, reports)
                                                   └▶ SQLite  (triggers = immutability, partial unique index = double-pay guard)
```

## ERD
```mermaid
erDiagram
  users ||--o| employees : "has profile"
  employees ||--o{ employees : "manager_id"
  employees ||--o{ contracts : has
  contracts ||--o{ contract_allowances : has
  statutory_config }o--|| payroll_runs : "snapshotted into"
  payroll_runs ||--o{ payroll_lines : has
  payroll_runs ||--o{ payroll_adjustments : has
  payroll_runs ||--o{ bank_batches : has
  bank_batches ||--o{ bank_batches : "parent (retry)"
  bank_batches ||--o{ batch_lines : has
  payroll_lines ||--o{ batch_lines : "attempts"
  bank_batches ||--o{ approval_signatures : "signed by"
  bank_batches ||--o{ settlement_reports : "reported by"
  employees ||--o{ onboarding_checklists : has
  onboarding_checklists ||--o{ onboarding_items : has
  onboarding_templates ||--o{ onboarding_template_items : has
  assets ||--o{ asset_assignments : "held via"
  employees ||--o{ asset_assignments : holds
  assets ||--o{ asset_maintenance : has
  employees ||--o{ asset_requests : "requested for"
  audit_log }o--o| users : "actor"
```
Key integrity rules (enforced in the database, not only the API):
| Rule | Mechanism |
|---|---|
| At most one live (PENDING/PAID) payment per payroll line — **no double pay** | partial unique index `uq_live_batch_line` |
| A PAID line can never change state | trigger `batch_lines_paid_final` |
| Payment details of a batch line never edited (retry = new line) | trigger `batch_lines_immutable` |
| Bank file/hash immutable after generation | trigger `batch_file_immutable` (+ SHA-256 re-verified at submit/sign/dispatch) |
| Locked payroll lines immutable | trigger `lines_locked` |
| Audit log, signatures, settlement reports append-only | triggers; audit rows hash-chained (`GET /audit/verify`) |
| Statutory config never edited/deleted, only superseded | triggers + `effective_from` versions |
| One open asset assignment per asset | partial unique index `uq_open_assignment` |

## State machines
### Payroll run
```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> DRAFT: adjustments / recompute
  DRAFT --> LOCKED: lock (snapshot hash)
  LOCKED --> PENDING_APPROVAL: generate bank file + submit
  PENDING_APPROVAL --> SIGNED_APPROVED: CHECKER sig, then APPROVER sig
  SIGNED_APPROVED --> SENT_TO_BANK_AWAITING_DISBURSEMENT: dispatch (hash + HMACs re-verified)
  SENT_TO_BANK_AWAITING_DISBURSEMENT --> SETTLED: all lines PAID
  SENT_TO_BANK_AWAITING_DISBURSEMENT --> PARTIALLY_SETTLED: some FAILED
  PARTIALLY_SETTLED --> SETTLED: retry batches pay the rest
  SETTLED --> RELEASED: HR releases payslips
```
### Retry (child) batch
```mermaid
stateDiagram-v2
  [*] --> RETRY_DRAFT: fixes + reason + idempotency key (lines -> RETRYING)
  RETRY_DRAFT --> RETRY_SIGNED: FINANCE_APPROVER signs (creator cannot)
  RETRY_DRAFT --> RETRY_CANCELLED: cancel (lines freed -> FAILED)
  RETRY_SIGNED --> RETRY_SENT: dispatch
  RETRY_SIGNED --> RETRY_CANCELLED
  RETRY_SENT --> SETTLED
  RETRY_SENT --> PARTIALLY_SETTLED
  RETRY_SENT --> FAILED
```
### Payroll line `pay_status`
`UNPAID → IN_FLIGHT → PAID` (final) or `FAILED → RETRYING → IN_FLIGHT/PAID/FAILED …`. Only `FAILED` lines can enter a retry.

## Concurrency & idempotency
* Every mutating service call runs in `BEGIN IMMEDIATE` (single-writer lock; Postgres: `SELECT … FOR UPDATE` on run/batch rows).
* Batches carry a `version`; clients may send `expectedVersion` → `409 STALE_VERSION`.
* Retry creation: `idempotencyKey` (unique on `bank_batches`) → replay returns the same batch. Each batch line has key `payrollLineId:attemptNo`.
* Settlement ingestion: unique `(batch_id, reference)` → replay returns stored result; lines not `PENDING` are skipped, never re-settled.
* Generic `Idempotency-Key` HTTP header on any POST/PUT/PATCH (stored response replay; key reuse with a different body → 422).

## Segregation of duties
No role holds both *prepare* and *sign/release* (asserted in tests). Additionally enforced at runtime: signer ≠ batch creator; one signature per user per batch; CHECKER before APPROVER; retry needs APPROVER; statutory config changes need a different admin to approve; admins cannot change their own role; line managers cannot approve payroll/release payslips.

## Audit
`audit_log(actor_id, actor_role, ip, ts, action, entity, reason, before, after, prev_hash, hash)` — written in the same transaction as every financial / asset / config / role mutation. Sensitive changes (employee bank details, retry fixes, role changes, overrides, config) require a `reason`.

## Production notes
Replace `node:sqlite` with Postgres (same SQL; use `SERIAL`, `timestamptz`, and keep partial unique indexes; replace triggers with `BEFORE UPDATE` plpgsql). Keep `JWT_SECRET`/`SIGNING_KEY` in a KMS/HSM (signatures are HMAC-SHA256 today; swap for asymmetric signing if non-repudiation to third parties is needed). Verify all statutory values against current KRA/SHA/NSSF/AHL circulars before go-live.
