// SQLite schema (Postgres-portable: swap AUTOINCREMENT/ datetime() and partial indexes work as-is).
// All money columns are integer cents.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, full_name TEXT NOT NULL,
  role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS employees(
  id INTEGER PRIMARY KEY, user_id INTEGER UNIQUE REFERENCES users(id), staff_no TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL, national_id TEXT, kra_pin TEXT, nssf_no TEXT, shif_no TEXT, email TEXT, phone TEXT,
  department TEXT, job_title TEXT, manager_id INTEGER REFERENCES employees(id),
  start_date TEXT NOT NULL, end_date TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',            -- ONBOARDING | ACTIVE | OFFBOARDING | EXITED
  bank_name TEXT, bank_branch TEXT, account_no TEXT, mpesa_phone TEXT,
  final_pay_cleared INTEGER NOT NULL DEFAULT 1);     -- 0 while offboarding asset clearance is outstanding

CREATE TABLE IF NOT EXISTS contracts(
  id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id),
  effective_from TEXT NOT NULL, effective_to TEXT,
  basic_cents INTEGER NOT NULL, pay_profile TEXT NOT NULL DEFAULT 'WITH_ALLOWANCES', -- or WITHOUT_ALLOWANCES
  insurance_premium_cents INTEGER NOT NULL DEFAULT 0, mortgage_interest_cents INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id));
CREATE TABLE IF NOT EXISTS contract_allowances(
  id INTEGER PRIMARY KEY, contract_id INTEGER NOT NULL REFERENCES contracts(id),
  name TEXT NOT NULL, kind TEXT NOT NULL,            -- CASH | BENEFIT_IN_KIND | REIMBURSEMENT | PER_DIEM
  amount_cents INTEGER NOT NULL, taxable INTEGER NOT NULL DEFAULT 1, pensionable INTEGER NOT NULL DEFAULT 0);

-- Effective-dated, versioned statutory rules. Never mutated; superseded by later effective_from.
CREATE TABLE IF NOT EXISTS statutory_config(
  id INTEGER PRIMARY KEY, key TEXT NOT NULL, effective_from TEXT NOT NULL, value_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',            -- PENDING | ACTIVE | REJECTED  (maker-checker)
  source_note TEXT, reason TEXT, created_by INTEGER, approved_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS payroll_runs(
  id INTEGER PRIMARY KEY, period TEXT UNIQUE NOT NULL, period_start TEXT NOT NULL, period_end TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT', created_by INTEGER NOT NULL, locked_by INTEGER, locked_at TEXT,
  config_json TEXT, snapshot_json TEXT, snapshot_hash TEXT, released_by INTEGER, released_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS payroll_adjustments(
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES payroll_runs(id), employee_id INTEGER NOT NULL REFERENCES employees(id),
  kind TEXT NOT NULL,                                -- EARNING | DEDUCTION | UNPAID_DAYS
  name TEXT NOT NULL, amount_cents INTEGER NOT NULL DEFAULT 0, days REAL NOT NULL DEFAULT 0, taxable INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER);

CREATE TABLE IF NOT EXISTS payroll_lines(
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES payroll_runs(id), employee_id INTEGER NOT NULL REFERENCES employees(id),
  pay_profile TEXT NOT NULL, gross_cents INTEGER NOT NULL, taxable_cents INTEGER NOT NULL, nssf_ee_cents INTEGER NOT NULL,
  shif_cents INTEGER NOT NULL, ahl_ee_cents INTEGER NOT NULL, paye_cents INTEGER NOT NULL, other_ded_cents INTEGER NOT NULL,
  net_cents INTEGER NOT NULL, breakdown_json TEXT NOT NULL,
  hold_reason TEXT,                                  -- CLEARANCE_PENDING | MISSING_BANK_DETAILS | NON_POSITIVE_NET
  pay_status TEXT NOT NULL DEFAULT 'UNPAID',         -- UNPAID | IN_FLIGHT | PAID | FAILED | RETRYING
  release_override INTEGER NOT NULL DEFAULT 0, override_reason TEXT, override_by INTEGER,
  UNIQUE(run_id, employee_id));

CREATE TABLE IF NOT EXISTS bank_batches(
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES payroll_runs(id), parent_batch_id INTEGER REFERENCES bank_batches(id),
  kind TEXT NOT NULL,                                -- ORIGINAL | RETRY
  reference TEXT UNIQUE NOT NULL, status TEXT NOT NULL, file_format TEXT NOT NULL,
  file_content TEXT, file_hash TEXT, total_cents INTEGER NOT NULL DEFAULT 0, line_count INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT UNIQUE, retry_reason TEXT, version INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  submitted_at TEXT, sent_by INTEGER, sent_at TEXT);

CREATE TABLE IF NOT EXISTS batch_lines(
  id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES bank_batches(id), payroll_line_id INTEGER NOT NULL REFERENCES payroll_lines(id),
  employee_id INTEGER NOT NULL, attempt_no INTEGER NOT NULL DEFAULT 1,
  bank_name TEXT, bank_branch TEXT, account_no TEXT, phone TEXT, amount_cents INTEGER NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,              -- payrollLineId:attemptNo
  status TEXT NOT NULL DEFAULT 'PENDING',            -- PENDING | PAID | FAILED | CANCELLED
  bank_ref TEXT, reason_code TEXT, reason_text TEXT, settled_at TEXT, fix_json TEXT, fix_reason TEXT);
-- DB-level double-pay guard: at most ONE live (pending/paid) batch line per payroll line.
CREATE UNIQUE INDEX IF NOT EXISTS uq_live_batch_line ON batch_lines(payroll_line_id) WHERE status IN ('PENDING','PAID');

CREATE TABLE IF NOT EXISTS approval_signatures(
  id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES bank_batches(id), step TEXT NOT NULL, -- CHECKER | APPROVER
  signer_id INTEGER NOT NULL, signer_role TEXT NOT NULL, file_hash TEXT NOT NULL, signed_at TEXT NOT NULL,
  signature TEXT NOT NULL, ip TEXT, UNIQUE(batch_id, step));

CREATE TABLE IF NOT EXISTS settlement_reports(
  id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES bank_batches(id), reference TEXT NOT NULL,
  payload_json TEXT NOT NULL, result_json TEXT NOT NULL, logged_by INTEGER NOT NULL, logged_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(batch_id, reference));

CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, actor_id INTEGER, actor_role TEXT, ip TEXT, action TEXT NOT NULL,
  entity_type TEXT NOT NULL, entity_id TEXT, reason TEXT, before_json TEXT, after_json TEXT, prev_hash TEXT, hash TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS idempotency_keys(
  key TEXT NOT NULL, user_id INTEGER NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL, request_hash TEXT NOT NULL,
  status INTEGER NOT NULL, response_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY(key, user_id));

CREATE TABLE IF NOT EXISTS domain_events(id INTEGER PRIMARY KEY, ts TEXT NOT NULL DEFAULT (datetime('now')), type TEXT NOT NULL, payload_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notifications(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, body TEXT, read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));

-- Onboarding
CREATE TABLE IF NOT EXISTS onboarding_templates(id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_by INTEGER, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS onboarding_template_items(
  id INTEGER PRIMARY KEY, template_id INTEGER NOT NULL REFERENCES onboarding_templates(id), title TEXT NOT NULL,
  default_assignee TEXT, due_offset_days INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0);  -- default_assignee: MANAGER | HR | EMPLOYEE
CREATE TABLE IF NOT EXISTS onboarding_checklists(
  id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), template_id INTEGER, created_by INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS', completed_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS onboarding_items(
  id INTEGER PRIMARY KEY, checklist_id INTEGER NOT NULL REFERENCES onboarding_checklists(id), title TEXT NOT NULL,
  assignee_user_id INTEGER REFERENCES users(id), due_date TEXT, checked INTEGER NOT NULL DEFAULT 0,
  checked_by INTEGER REFERENCES users(id), checked_at TEXT, sort INTEGER NOT NULL DEFAULT 0, notes TEXT);

-- Assets
CREATE TABLE IF NOT EXISTS assets(
  id INTEGER PRIMARY KEY, tag TEXT UNIQUE NOT NULL, serial_no TEXT UNIQUE NOT NULL, type TEXT NOT NULL, make_model TEXT,
  status TEXT NOT NULL DEFAULT 'AVAILABLE',          -- AVAILABLE | ASSIGNED | IN_REPAIR | RETIRED | LOST
  condition TEXT NOT NULL DEFAULT 'NEW', value_cents INTEGER NOT NULL DEFAULT 0, notes TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS asset_assignments(
  id INTEGER PRIMARY KEY, asset_id INTEGER NOT NULL REFERENCES assets(id), employee_id INTEGER NOT NULL REFERENCES employees(id),
  assigned_by INTEGER NOT NULL, assigned_at TEXT NOT NULL DEFAULT (datetime('now')), condition_out TEXT,
  handover_status TEXT NOT NULL DEFAULT 'PENDING_ACCEPTANCE',  -- PENDING_ACCEPTANCE | ACCEPTED | DECLINED
  accepted_at TEXT, accept_note TEXT, returned_at TEXT, condition_in TEXT, return_checked_by INTEGER, return_note TEXT, transferred_from INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS uq_open_assignment ON asset_assignments(asset_id) WHERE returned_at IS NULL;
CREATE TABLE IF NOT EXISTS asset_maintenance(
  id INTEGER PRIMARY KEY, asset_id INTEGER NOT NULL REFERENCES assets(id), kind TEXT NOT NULL, description TEXT NOT NULL,
  cost_cents INTEGER NOT NULL DEFAULT 0, opened_at TEXT NOT NULL DEFAULT (datetime('now')), closed_at TEXT, logged_by INTEGER);
CREATE TABLE IF NOT EXISTS asset_requests(
  id INTEGER PRIMARY KEY, requested_by INTEGER NOT NULL, employee_id INTEGER NOT NULL REFERENCES employees(id), asset_type TEXT NOT NULL,
  justification TEXT, status TEXT NOT NULL DEFAULT 'PENDING', decided_by INTEGER, decided_at TEXT, decision_note TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));

-- Immutability guards ---------------------------------------------------------------------------
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT,'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT,'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS sig_no_update BEFORE UPDATE ON approval_signatures BEGIN SELECT RAISE(ABORT,'approval_signatures are immutable'); END;
CREATE TRIGGER IF NOT EXISTS sig_no_delete BEFORE DELETE ON approval_signatures BEGIN SELECT RAISE(ABORT,'approval_signatures are immutable'); END;
CREATE TRIGGER IF NOT EXISTS settle_no_update BEFORE UPDATE ON settlement_reports BEGIN SELECT RAISE(ABORT,'settlement_reports are immutable'); END;
CREATE TRIGGER IF NOT EXISTS settle_no_delete BEFORE DELETE ON settlement_reports BEGIN SELECT RAISE(ABORT,'settlement_reports are immutable'); END;
CREATE TRIGGER IF NOT EXISTS cfg_no_delete BEFORE DELETE ON statutory_config BEGIN SELECT RAISE(ABORT,'statutory_config is versioned; never delete'); END;
CREATE TRIGGER IF NOT EXISTS cfg_value_immutable BEFORE UPDATE OF value_json, key, effective_from ON statutory_config BEGIN SELECT RAISE(ABORT,'statutory_config values are immutable; add a new version'); END;
CREATE TRIGGER IF NOT EXISTS lines_locked BEFORE UPDATE OF employee_id,pay_profile,gross_cents,taxable_cents,nssf_ee_cents,shif_cents,ahl_ee_cents,paye_cents,other_ded_cents,net_cents,breakdown_json,hold_reason
  ON payroll_lines WHEN (SELECT status FROM payroll_runs WHERE id=OLD.run_id)<>'DRAFT' BEGIN SELECT RAISE(ABORT,'payroll line is locked'); END;
CREATE TRIGGER IF NOT EXISTS lines_no_delete BEFORE DELETE ON payroll_lines
  WHEN (SELECT status FROM payroll_runs WHERE id=OLD.run_id)<>'DRAFT' BEGIN SELECT RAISE(ABORT,'payroll line is locked'); END;
CREATE TRIGGER IF NOT EXISTS batch_file_immutable BEFORE UPDATE OF file_content,file_hash,total_cents,line_count ON bank_batches
  WHEN OLD.file_hash IS NOT NULL BEGIN SELECT RAISE(ABORT,'bank file is immutable after generation'); END;
CREATE TRIGGER IF NOT EXISTS batch_lines_immutable BEFORE UPDATE OF amount_cents,account_no,bank_name,bank_branch,phone,payroll_line_id,batch_id ON batch_lines
  BEGIN SELECT RAISE(ABORT,'batch line payment details are immutable; create a retry batch'); END;
CREATE TRIGGER IF NOT EXISTS batch_lines_paid_final BEFORE UPDATE OF status ON batch_lines
  WHEN OLD.status='PAID' AND NEW.status<>'PAID' BEGIN SELECT RAISE(ABORT,'a PAID line can never change state'); END;
`;
