import { config } from '../../config';
import type { DB } from '../../db/connection';
import { all, one, run, tx } from '../../db/connection';
import { audit, type Ctx } from '../../lib/audit';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../../lib/errors';
import { hmac, safeEq, sha256 } from '../../lib/hash';
import { buildBankFile, type BankFormat, type BankRow } from './bankFile';
import { getRun } from './engine';

export const REASON_CODES = ['INVALID_ACCOUNT', 'ACCOUNT_CLOSED', 'ACCOUNT_NAME_MISMATCH', 'INVALID_BRANCH', 'INVALID_PHONE', 'INSUFFICIENT_FUNDS', 'LIMIT_EXCEEDED', 'BANK_TECHNICAL_ERROR', 'OTHER'];
const TERMINAL = ['SETTLED', 'PARTIALLY_SETTLED', 'FAILED'];

export const getBatch = (db: DB, id: number) => one<any>(db, 'SELECT * FROM bank_batches WHERE id=?', id) ?? (() => { throw notFound('Batch'); })();

/** Optimistic-concurrency state transition (version column) on top of the BEGIN IMMEDIATE write lock. */
function transition(db: DB, b: any, to: string, expectedVersion?: number, extra = '', ...params: unknown[]) {
  if (expectedVersion != null && expectedVersion !== b.version) throw conflict('STALE_VERSION', `Batch changed (version ${b.version}, you sent ${expectedVersion}); reload`);
  const r = run(db, `UPDATE bank_batches SET status=?, version=version+1${extra} WHERE id=? AND version=?`, to, ...params, b.id, b.version);
  if (r.changes !== 1) throw conflict('CONCURRENT_UPDATE', 'Batch was modified concurrently');
}

function mirrorRun(db: DB, b: any, status: string) {
  if (b.kind === 'ORIGINAL') run(db, 'UPDATE payroll_runs SET status=? WHERE id=?', status, b.run_id);
}

export function verifyIntegrity(b: any) {
  if (!b.file_content || sha256(b.file_content) !== b.file_hash)
    throw new HttpError(409, 'BANK_FILE_TAMPERED', 'Stored bank file does not match its recorded SHA-256 hash');
}
const sigPayload = (batchId: number, hash: string, step: string, signer: number, at: string) => `${batchId}|${hash}|${step}|${signer}|${at}`;

export function verifySignatures(db: DB, batchId: number) {
  const b = getBatch(db, batchId);
  const sigs = all<any>(db, 'SELECT * FROM approval_signatures WHERE batch_id=?', batchId);
  return sigs.map((s) => ({
    step: s.step, signerId: s.signer_id, signedAt: s.signed_at,
    valid: s.file_hash === b.file_hash && safeEq(s.signature, hmac(config.signingKey, sigPayload(batchId, s.file_hash, s.step, s.signer_id, s.signed_at))),
  }));
}

// ---- 2. Bank file generation & approval --------------------------------------------------------
const bankRow = (l: any, e: any, attempt: number, over: any = {}): BankRow & { attempt: number } => ({
  lineRef: `L${l.id}-A${attempt}`, staffNo: e.staff_no, name: e.full_name,
  bank: over.bankName ?? e.bank_name ?? '', branch: over.bankBranch ?? e.bank_branch ?? '',
  account: over.accountNo ?? e.account_no ?? '', phone: over.phone ?? e.mpesa_phone ?? '',
  amountCents: over.amountCents ?? l.net_cents, attempt,
});

function insertBatch(db: DB, ctx: Ctx, p: { runId: number; kind: 'ORIGINAL' | 'RETRY'; status: string; reference: string; format: BankFormat;
  rows: (BankRow & { attempt: number; line: any; emp: any; fix?: any; fixReason?: string })[]; parent?: number; idem?: string; reason?: string }) {
  const content = buildBankFile(p.format, p.reference, p.rows);
  const total = p.rows.reduce((s, r) => s + r.amountCents, 0);
  const { id } = run(db, `INSERT INTO bank_batches(run_id,parent_batch_id,kind,reference,status,file_format,file_content,file_hash,total_cents,line_count,idempotency_key,retry_reason,created_by)
                          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    p.runId, p.parent ?? null, p.kind, p.reference, p.status, p.format, content, sha256(content), total, p.rows.length, p.idem ?? null, p.reason ?? null, ctx.actorId);
  for (const r of p.rows) {
    try {
      run(db, `INSERT INTO batch_lines(batch_id,payroll_line_id,employee_id,attempt_no,bank_name,bank_branch,account_no,phone,amount_cents,idempotency_key,fix_json,fix_reason)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, id, r.line.id, r.emp.id, r.attempt, r.bank, r.branch, r.account, r.phone, r.amountCents,
        `${r.line.id}:${r.attempt}`, r.fix ? JSON.stringify(r.fix) : null, r.fixReason ?? null);
    } catch (e: any) {
      if (/UNIQUE/i.test(String(e.message))) throw conflict('DOUBLE_PAY_GUARD', `Payroll line ${r.line.id} already has a live (pending/paid) payment`);
      throw e;
    }
  }
  return id;
}

export function generateBankFile(db: DB, ctx: Ctx, runId: number, format: BankFormat = 'CSV') {
  return tx(db, () => {
    const r = getRun(db, runId);
    if (r.status !== 'LOCKED') throw conflict('RUN_NOT_LOCKED', 'Bank file can only be generated for a LOCKED run');
    if (one(db, `SELECT 1 FROM bank_batches WHERE run_id=? AND kind='ORIGINAL'`, runId)) throw conflict('BATCH_EXISTS', 'Bank file already generated (immutable)');
    const lines = all<any>(db, 'SELECT * FROM payroll_lines WHERE run_id=? AND hold_reason IS NULL ORDER BY employee_id', runId);
    if (!lines.length) throw conflict('NOTHING_TO_PAY', 'No payable lines');
    const rows = lines.map((l) => { const emp = one<any>(db, 'SELECT * FROM employees WHERE id=?', l.employee_id); return { ...bankRow(l, emp, 1), line: l, emp }; });
    const id = insertBatch(db, ctx, { runId, kind: 'ORIGINAL', status: 'GENERATED', reference: `PAY-${r.period}`, format, rows });
    run(db, `UPDATE payroll_lines SET pay_status='IN_FLIGHT' WHERE run_id=? AND hold_reason IS NULL`, runId);
    const b = getBatch(db, id);
    audit(db, ctx, { action: 'BANK_FILE_GENERATED', entityType: 'bank_batch', entityId: id, after: { reference: b.reference, hash: b.file_hash, total: b.total_cents, lines: b.line_count, format } });
    return summary(b);
  });
}

export function submitBatch(db: DB, ctx: Ctx, batchId: number, expectedVersion?: number) {
  return tx(db, () => {
    const b = getBatch(db, batchId);
    if (b.kind !== 'ORIGINAL' || b.status !== 'GENERATED') throw conflict('BAD_STATE', `Cannot submit batch in status ${b.status}`);
    verifyIntegrity(b);
    transition(db, b, 'PENDING_APPROVAL', expectedVersion, `, submitted_at=datetime('now')`);
    mirrorRun(db, b, 'PENDING_APPROVAL');
    audit(db, ctx, { action: 'BANK_FILE_SUBMITTED_FOR_APPROVAL', entityType: 'bank_batch', entityId: batchId, after: { hash: b.file_hash } });
    return summary(getBatch(db, batchId));
  });
}

/** Maker-checker signing. ORIGINAL: CHECKER then APPROVER. RETRY: single APPROVER. Signer != creator, one signature per step. */
export function signBatch(db: DB, ctx: Ctx, batchId: number, expectedVersion?: number) {
  return tx(db, () => {
    const b = getBatch(db, batchId);
    const step = ctx.role === 'FINANCE_CHECKER' ? 'CHECKER' : ctx.role === 'FINANCE_APPROVER' ? 'APPROVER' : null;
    if (!step) throw forbidden('Only finance roles can sign', 'RBAC_DENIED');
    const expectStatus = b.kind === 'ORIGINAL' ? 'PENDING_APPROVAL' : 'RETRY_DRAFT';
    if (b.status !== expectStatus) throw conflict('BAD_STATE', `Batch is ${b.status}; expected ${expectStatus}`);
    if (b.kind === 'RETRY' && step !== 'APPROVER') throw forbidden('Retry batches need FINANCE_APPROVER signature', 'RBAC_DENIED');
    if (b.created_by === ctx.actorId) throw forbidden('Segregation of duties: the batch creator cannot sign it', 'SELF_APPROVAL_BLOCKED');
    if (one(db, 'SELECT 1 FROM approval_signatures WHERE batch_id=? AND signer_id=?', batchId, ctx.actorId)) throw forbidden('You have already signed this batch', 'SELF_APPROVAL_BLOCKED');
    if (one(db, 'SELECT 1 FROM approval_signatures WHERE batch_id=? AND step=?', batchId, step)) throw conflict('ALREADY_SIGNED', `${step} signature already present`);
    if (b.kind === 'ORIGINAL' && step === 'APPROVER' && !one(db, `SELECT 1 FROM approval_signatures WHERE batch_id=? AND step='CHECKER'`, batchId))
      throw conflict('CHECKER_FIRST', 'Checker signature required before approver signature');
    verifyIntegrity(b);
    const at = new Date().toISOString();
    const sig = hmac(config.signingKey, sigPayload(batchId, b.file_hash, step, ctx.actorId!, at));
    run(db, 'INSERT INTO approval_signatures(batch_id,step,signer_id,signer_role,file_hash,signed_at,signature,ip) VALUES(?,?,?,?,?,?,?,?)',
      batchId, step, ctx.actorId, ctx.role, b.file_hash, at, sig, ctx.ip);
    const complete = b.kind === 'RETRY' || step === 'APPROVER';
    if (complete) {
      const to = b.kind === 'RETRY' ? 'RETRY_SIGNED' : 'SIGNED_APPROVED';
      transition(db, b, to, expectedVersion);
      mirrorRun(db, b, to);
    } else transition(db, b, b.status, expectedVersion);
    audit(db, ctx, { action: 'BATCH_SIGNED', entityType: 'bank_batch', entityId: batchId, after: { step, hash: b.file_hash, signature: sig } });
    return summary(getBatch(db, batchId));
  });
}

/** Hand-off for manual disbursement. Re-verifies the file hash and every HMAC signature first (no silent edits). */
export function dispatchBatch(db: DB, ctx: Ctx, batchId: number, expectedVersion?: number) {
  return tx(db, () => {
    const b = getBatch(db, batchId);
    const from = b.kind === 'ORIGINAL' ? 'SIGNED_APPROVED' : 'RETRY_SIGNED';
    if (b.status !== from) throw conflict('BAD_STATE', `Batch is ${b.status}; expected ${from}`);
    verifyIntegrity(b);
    const sigs = verifySignatures(db, batchId);
    const need = b.kind === 'ORIGINAL' ? 2 : 1;
    if (sigs.length < need || sigs.some((s) => !s.valid)) throw new HttpError(409, 'SIGNATURE_INVALID', 'Approval signatures missing or invalid for this file hash');
    const to = b.kind === 'ORIGINAL' ? 'SENT_TO_BANK_AWAITING_DISBURSEMENT' : 'RETRY_SENT';
    transition(db, b, to, expectedVersion, `, sent_by=?, sent_at=datetime('now')`, ctx.actorId);
    mirrorRun(db, b, to);
    audit(db, ctx, { action: 'BATCH_DISPATCHED', entityType: 'bank_batch', entityId: batchId, after: { hash: b.file_hash, status: to } });
    return summary(getBatch(db, batchId));
  });
}

// ---- 4. Settlement ingestion --------------------------------------------------------------------
export interface SettlementLine { batchLineId?: number; employeeId?: number; status: 'SUCCESS' | 'FAILED'; bankRef?: string; reasonCode?: string; reasonText?: string }

export function ingestSettlement(db: DB, ctx: Ctx, batchId: number, p: { reference: string; lines: SettlementLine[] }) {
  return tx(db, () => {
    const b = getBatch(db, batchId);
    const prior = one<any>(db, 'SELECT result_json FROM settlement_reports WHERE batch_id=? AND reference=?', batchId, p.reference);
    if (prior) return { ...JSON.parse(prior.result_json), replayed: true };
    if (!['SENT_TO_BANK_AWAITING_DISBURSEMENT', 'RETRY_SENT'].includes(b.status)) throw conflict('BAD_STATE', `Batch is ${b.status}; settlement can only be logged once sent to bank`);
    const outcomes: any[] = [];
    for (const s of p.lines) {
      const bl = s.batchLineId
        ? one<any>(db, 'SELECT * FROM batch_lines WHERE id=? AND batch_id=?', s.batchLineId, batchId)
        : one<any>(db, 'SELECT * FROM batch_lines WHERE employee_id=? AND batch_id=?', s.employeeId, batchId);
      if (!bl) { outcomes.push({ ref: s.batchLineId ?? s.employeeId, outcome: 'NOT_IN_BATCH' }); continue; }
      if (bl.status !== 'PENDING') { outcomes.push({ batchLineId: bl.id, outcome: `SKIPPED_ALREADY_${bl.status}` }); continue; } // never re-settle
      if (s.status === 'FAILED') {
        if (!s.reasonCode || !REASON_CODES.includes(s.reasonCode)) throw badRequest(`FAILED lines need reasonCode from ${REASON_CODES.join(', ')}`);
        run(db, `UPDATE batch_lines SET status='FAILED',reason_code=?,reason_text=?,bank_ref=?,settled_at=datetime('now') WHERE id=?`, s.reasonCode, s.reasonText ?? null, s.bankRef ?? null, bl.id);
        run(db, `UPDATE payroll_lines SET pay_status='FAILED' WHERE id=?`, bl.payroll_line_id);
        outcomes.push({ batchLineId: bl.id, outcome: 'FAILED' });
      } else {
        run(db, `UPDATE batch_lines SET status='PAID',bank_ref=?,settled_at=datetime('now') WHERE id=?`, s.bankRef ?? null, bl.id);
        run(db, `UPDATE payroll_lines SET pay_status='PAID' WHERE id=?`, bl.payroll_line_id);
        outcomes.push({ batchLineId: bl.id, outcome: 'PAID' });
      }
    }
    const counts = one<any>(db, `SELECT SUM(status='PENDING') p, SUM(status='PAID') ok, SUM(status='FAILED') bad FROM batch_lines WHERE batch_id=?`, batchId);
    let status = b.status;
    if (!counts.p) status = counts.bad === 0 ? 'SETTLED' : counts.ok > 0 ? 'PARTIALLY_SETTLED' : 'FAILED';
    transition(db, b, status);
    const result = { batchId, batchStatus: status, outcomes, paid: counts.ok, failed: counts.bad, pending: counts.p };
    run(db, 'INSERT INTO settlement_reports(batch_id,reference,payload_json,result_json,logged_by) VALUES(?,?,?,?,?)', batchId, p.reference, JSON.stringify(p), JSON.stringify(result), ctx.actorId);
    syncRunStatus(db, b.run_id);
    audit(db, ctx, { action: 'BANK_SETTLEMENT_LOGGED', entityType: 'bank_batch', entityId: batchId, after: { reference: p.reference, ...result } });
    return result;
  });
}

/** Run becomes SETTLED only once every payable (non-held) line is PAID; otherwise PARTIALLY_SETTLED. */
export function syncRunStatus(db: DB, runId: number) {
  const r = getRun(db, runId);
  if (r.status === 'RELEASED') return;
  const orig = one<any>(db, `SELECT status FROM bank_batches WHERE run_id=? AND kind='ORIGINAL'`, runId);
  if (!orig || !TERMINAL.includes(orig.status)) return;
  const open = one<any>(db, `SELECT COUNT(*) n FROM payroll_lines WHERE run_id=? AND hold_reason IS NULL AND pay_status<>'PAID'`, runId).n;
  run(db, 'UPDATE payroll_runs SET status=? WHERE id=?', open === 0 ? 'SETTLED' : 'PARTIALLY_SETTLED', runId);
}

// ---- 4b. Retry batches --------------------------------------------------------------------------
export interface RetryFix { payrollLineId: number; bankName?: string; bankBranch?: string; accountNo?: string; phone?: string; amountCents?: number }

export function failedLines(db: DB, runId: number) {
  return all<any>(db, `SELECT l.id AS payroll_line_id, l.net_cents, l.pay_status, e.id AS employee_id, e.staff_no, e.full_name,
      bl.id AS last_batch_line_id, bl.batch_id, bl.attempt_no, bl.bank_name, bl.bank_branch, bl.account_no, bl.phone, bl.amount_cents, bl.reason_code, bl.reason_text
    FROM payroll_lines l JOIN employees e ON e.id=l.employee_id
    JOIN batch_lines bl ON bl.id=(SELECT MAX(id) FROM batch_lines WHERE payroll_line_id=l.id AND status<>'CANCELLED')
    WHERE l.run_id=? AND l.pay_status IN ('FAILED','RETRYING') ORDER BY e.staff_no`, runId);
}

export function createRetryBatch(db: DB, ctx: Ctx, runId: number, p: { fixes: RetryFix[]; reason: string; idempotencyKey: string; format?: BankFormat }) {
  if (!p.idempotencyKey) throw badRequest('idempotencyKey is required');
  if (!p.reason || p.reason.trim().length < 5) throw badRequest('An audit reason (min 5 chars) is required');
  if (!p.fixes?.length) throw badRequest('Select at least one failed line');
  if (new Set(p.fixes.map((f) => f.payrollLineId)).size !== p.fixes.length) throw badRequest('Duplicate payrollLineId in fixes');
  return tx(db, () => {
    const existing = one<any>(db, 'SELECT * FROM bank_batches WHERE idempotency_key=?', p.idempotencyKey);
    if (existing) {
      if (existing.run_id !== runId) throw conflict('IDEMPOTENCY_KEY_REUSED', 'Idempotency key belongs to another run');
      return { ...summary(existing), replayed: true };
    }
    const r = getRun(db, runId);
    if (!['PARTIALLY_SETTLED'].includes(r.status)) throw conflict('RUN_NOT_PARTIALLY_SETTLED', `Run is ${r.status}; retries apply to a partially settled run`);
    const parent = one<any>(db, `SELECT * FROM bank_batches WHERE run_id=? AND kind='ORIGINAL'`, runId);
    const rows: any[] = [];
    for (const f of p.fixes) {
      const l = one<any>(db, 'SELECT * FROM payroll_lines WHERE id=? AND run_id=?', f.payrollLineId, runId);
      if (!l) throw notFound(`Payroll line ${f.payrollLineId}`);
      if (l.pay_status !== 'FAILED') throw conflict('DOUBLE_PAY_GUARD', `Line ${l.id} is ${l.pay_status}; only FAILED lines can be retried (already-paid or in-flight lines are blocked)`);
      const last = one<any>(db, `SELECT * FROM batch_lines WHERE payroll_line_id=? AND status<>'CANCELLED' ORDER BY id DESC LIMIT 1`, l.id);
      if (!last || last.status !== 'FAILED') throw conflict('DOUBLE_PAY_GUARD', `Line ${l.id} has a live payment attempt`);
      if (f.amountCents != null && (!Number.isInteger(f.amountCents) || f.amountCents <= 0 || f.amountCents > l.net_cents)) throw badRequest(`amountCents for line ${l.id} must be 1..${l.net_cents}`);
      const emp = one<any>(db, 'SELECT * FROM employees WHERE id=?', l.employee_id);
      const over = { bankName: f.bankName, bankBranch: f.bankBranch, accountNo: f.accountNo, phone: f.phone, amountCents: f.amountCents };
      const base = { bankName: last.bank_name, bankBranch: last.bank_branch, accountNo: last.account_no, phone: last.phone, amountCents: last.amount_cents };
      const merged = Object.fromEntries(Object.entries({ ...base, ...Object.fromEntries(Object.entries(over).filter(([, v]) => v != null)) }));
      const attempt = one<any>(db, 'SELECT MAX(attempt_no) m FROM batch_lines WHERE payroll_line_id=?', l.id).m + 1;
      const changed = Object.fromEntries(Object.entries(merged).filter(([k, v]) => (base as any)[k] !== v).map(([k, v]) => [k, { from: (base as any)[k], to: v }]));
      rows.push({ ...bankRow(l, emp, attempt, merged), line: l, emp, fix: changed, fixReason: p.reason });
    }
    const n = one<any>(db, `SELECT COUNT(*) n FROM bank_batches WHERE run_id=? AND kind='RETRY'`, runId).n + 1;
    const id = insertBatch(db, ctx, { runId, kind: 'RETRY', status: 'RETRY_DRAFT', reference: `PAY-${r.period}-R${n}`, format: p.format ?? parent.file_format, rows, parent: parent.id, idem: p.idempotencyKey, reason: p.reason });
    for (const row of rows) {
      run(db, `UPDATE payroll_lines SET pay_status='RETRYING' WHERE id=?`, row.line.id);
      audit(db, ctx, { action: 'RETRY_LINE_FIXED', entityType: 'payroll_line', entityId: row.line.id, reason: p.reason, after: { retryBatchId: id, changes: row.fix } });
    }
    const b = getBatch(db, id);
    audit(db, ctx, { action: 'RETRY_BATCH_CREATED', entityType: 'bank_batch', entityId: id, reason: p.reason, after: { reference: b.reference, hash: b.file_hash, lines: rows.length, parent: parent.id } });
    return summary(b);
  });
}

/** Abort an unsent retry: frees its lines so a corrected retry can be raised. */
export function cancelRetryBatch(db: DB, ctx: Ctx, batchId: number, reason: string) {
  if (!reason || reason.trim().length < 5) throw badRequest('A reason is required');
  return tx(db, () => {
    const b = getBatch(db, batchId);
    if (b.kind !== 'RETRY' || !['RETRY_DRAFT', 'RETRY_SIGNED'].includes(b.status)) throw conflict('BAD_STATE', 'Only unsent retry batches can be cancelled');
    transition(db, b, 'RETRY_CANCELLED');
    for (const bl of all<any>(db, 'SELECT * FROM batch_lines WHERE batch_id=?', batchId)) {
      run(db, `UPDATE batch_lines SET status='CANCELLED' WHERE id=?`, bl.id);
      run(db, `UPDATE payroll_lines SET pay_status='FAILED' WHERE id=?`, bl.payroll_line_id);
    }
    audit(db, ctx, { action: 'RETRY_BATCH_CANCELLED', entityType: 'bank_batch', entityId: batchId, reason });
    return summary(getBatch(db, batchId));
  });
}

export const summary = (b: any) => ({ id: b.id, run_id: b.run_id, kind: b.kind, reference: b.reference, status: b.status, version: b.version, file_format: b.file_format,
  file_hash: b.file_hash, total_cents: b.total_cents, line_count: b.line_count, parent_batch_id: b.parent_batch_id, retry_reason: b.retry_reason, created_by: b.created_by, sent_at: b.sent_at });

export function batchDetail(db: DB, id: number) {
  const b = getBatch(db, id);
  const lines = all(db, `SELECT bl.*, e.full_name, e.staff_no FROM batch_lines bl JOIN employees e ON e.id=bl.employee_id WHERE batch_id=? ORDER BY e.staff_no`, id);
  const signatures = verifySignatures(db, id);
  const settlements = all(db, 'SELECT id,reference,logged_by,logged_at,result_json FROM settlement_reports WHERE batch_id=? ORDER BY id', id);
  return { ...summary(b), lines, signatures, settlements };
}
