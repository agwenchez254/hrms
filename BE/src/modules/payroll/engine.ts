import type { DB } from '../../db/connection';
import { all, one, run, tx } from '../../db/connection';
import { audit, type Ctx } from '../../lib/audit';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { sha256 } from '../../lib/hash';
import { computePay } from '../../statutory/calc';
import { loadConfigAt } from '../../statutory/config';
import type { AllowanceInput } from '../../statutory/types';

export const getRun = (db: DB, id: number) => one<any>(db, 'SELECT * FROM payroll_runs WHERE id=?', id) ?? (() => { throw notFound('Payroll run'); })();

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;
const monthBounds = (period: string) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw badRequest('period must be YYYY-MM');
  const [y, m] = period.split('-').map(Number);
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { start: `${period}-01`, end };
};

export function createRun(db: DB, ctx: Ctx, period: string) {
  const { start, end } = monthBounds(period);
  return tx(db, () => {
    if (one(db, 'SELECT 1 FROM payroll_runs WHERE period=?', period)) throw conflict('RUN_EXISTS', `A payroll run for ${period} already exists`);
    const { id } = run(db, 'INSERT INTO payroll_runs(period,period_start,period_end,created_by) VALUES(?,?,?,?)', period, start, end, ctx.actorId);
    audit(db, ctx, { action: 'PAYROLL_RUN_CREATED', entityType: 'payroll_run', entityId: id, after: { period } });
    return getRun(db, id);
  });
}

export interface AdjustmentInput { employeeId: number; kind: 'EARNING' | 'DEDUCTION' | 'UNPAID_DAYS'; name: string; amountCents?: number; days?: number; taxable?: boolean }

/** Imports attendance / ad-hoc adjustments (replaces nothing; additive). Only while DRAFT. */
export function addAdjustments(db: DB, ctx: Ctx, runId: number, items: AdjustmentInput[]) {
  return tx(db, () => {
    const r = getRun(db, runId);
    if (r.status !== 'DRAFT') throw conflict('RUN_NOT_DRAFT', 'Adjustments can only be added to a DRAFT run');
    for (const i of items) {
      if (!one(db, 'SELECT 1 FROM employees WHERE id=?', i.employeeId)) throw badRequest(`Unknown employee ${i.employeeId}`);
      run(db, 'INSERT INTO payroll_adjustments(run_id,employee_id,kind,name,amount_cents,days,taxable,created_by) VALUES(?,?,?,?,?,?,?,?)',
        runId, i.employeeId, i.kind, i.name, i.amountCents ?? 0, i.days ?? 0, i.taxable === false ? 0 : 1, ctx.actorId);
    }
    audit(db, ctx, { action: 'PAYROLL_ADJUSTMENTS_IMPORTED', entityType: 'payroll_run', entityId: runId, after: { count: items.length } });
    return { added: items.length };
  });
}

/** Draft & compute: applies active contracts + statutory config effective at period end. Re-runnable while DRAFT. */
export function computeRun(db: DB, ctx: Ctx, runId: number) {
  return tx(db, () => {
    const r = getRun(db, runId);
    if (r.status !== 'DRAFT') throw conflict('RUN_NOT_DRAFT', 'Only DRAFT runs can be (re)computed');
    const { cfg, versions } = loadConfigAt(db, r.period_end);
    run(db, 'DELETE FROM payroll_lines WHERE run_id=?', runId);
    const emps = all<any>(db, `SELECT * FROM employees WHERE status IN ('ACTIVE','OFFBOARDING') AND start_date<=?
                               AND (end_date IS NULL OR end_date>=?) ORDER BY id`, r.period_end, r.period_start);
    const totalDays = daysBetween(r.period_start, r.period_end);
    let count = 0;
    for (const e of emps) {
      const c = one<any>(db, `SELECT * FROM contracts WHERE employee_id=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?)
                              ORDER BY effective_from DESC LIMIT 1`, e.id, r.period_end, r.period_start);
      if (!c) continue;
      const allowances: AllowanceInput[] = all<any>(db, 'SELECT * FROM contract_allowances WHERE contract_id=?', c.id)
        .map((a) => ({ name: a.name, kind: a.kind, amount: a.amount_cents, taxable: !!a.taxable, pensionable: !!a.pensionable }));
      const adj = all<any>(db, 'SELECT * FROM payroll_adjustments WHERE run_id=? AND employee_id=?', runId, e.id);
      const from = e.start_date > r.period_start ? e.start_date : r.period_start;
      const to = e.end_date && e.end_date < r.period_end ? e.end_date : r.period_end;
      const prorate = Math.max(0, Math.min(1, daysBetween(from, to) / totalDays));
      const b = computePay({
        profile: c.pay_profile, basic: c.basic_cents, allowances, prorate,
        unpaidDays: adj.filter((a) => a.kind === 'UNPAID_DAYS').reduce((s, a) => s + a.days, 0),
        extraEarnings: adj.filter((a) => a.kind === 'EARNING').map((a) => ({ name: a.name, amount: a.amount_cents, taxable: !!a.taxable })),
        otherDeductions: adj.filter((a) => a.kind === 'DEDUCTION').map((a) => ({ name: a.name, amount: a.amount_cents })),
        insurancePremium: c.insurance_premium_cents, mortgageInterest: c.mortgage_interest_cents,
      }, cfg);
      let hold: string | null = null;
      if (e.status === 'OFFBOARDING' && !e.final_pay_cleared) hold = 'CLEARANCE_PENDING';
      else if (!e.account_no && !e.mpesa_phone) hold = 'MISSING_BANK_DETAILS';
      else if (b.net <= 0) hold = 'NON_POSITIVE_NET';
      run(db, `INSERT INTO payroll_lines(run_id,employee_id,pay_profile,gross_cents,taxable_cents,nssf_ee_cents,shif_cents,ahl_ee_cents,paye_cents,
               other_ded_cents,net_cents,breakdown_json,hold_reason) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        runId, e.id, c.pay_profile, b.gross, b.taxable, b.nssfEe, b.shif, b.ahlEe, b.paye, b.otherDeductions, b.net, JSON.stringify(b), hold);
      count++;
    }
    run(db, 'UPDATE payroll_runs SET config_json=? WHERE id=?', JSON.stringify({ cfg, versions }), runId);
    audit(db, ctx, { action: 'PAYROLL_RUN_COMPUTED', entityType: 'payroll_run', entityId: runId, after: { lines: count, configVersions: versions } });
    return { lines: count };
  });
}

/** DRAFT -> LOCKED: freezes lines (DB triggers enforce) and stores a snapshot hash over every line. */
export function lockRun(db: DB, ctx: Ctx, runId: number) {
  return tx(db, () => {
    const r = getRun(db, runId);
    if (r.status !== 'DRAFT') throw conflict('RUN_NOT_DRAFT', 'Run is not DRAFT');
    const lines = all<any>(db, 'SELECT * FROM payroll_lines WHERE run_id=? ORDER BY employee_id', runId);
    if (!lines.length) throw conflict('RUN_EMPTY', 'Compute the run first: no payroll lines');
    const snapshot = { config: JSON.parse(r.config_json), lines: lines.map((l) => ({ e: l.employee_id, g: l.gross_cents, t: l.taxable_cents, p: l.paye_cents, n: l.net_cents, h: l.hold_reason })) };
    const hash = sha256(JSON.stringify(snapshot));
    run(db, `UPDATE payroll_runs SET status='LOCKED',locked_by=?,locked_at=datetime('now'),snapshot_json=?,snapshot_hash=? WHERE id=?`,
      ctx.actorId, JSON.stringify(snapshot), hash, runId);
    audit(db, ctx, { action: 'PAYROLL_RUN_LOCKED', entityType: 'payroll_run', entityId: runId, after: { snapshotHash: hash, lines: lines.length } });
    return { snapshotHash: hash };
  });
}

export function listRuns(db: DB) {
  return all(db, `SELECT r.*, (SELECT COUNT(*) FROM payroll_lines WHERE run_id=r.id) AS line_count,
                  (SELECT COALESCE(SUM(net_cents),0) FROM payroll_lines WHERE run_id=r.id) AS total_net_cents
                  FROM payroll_runs r ORDER BY r.period DESC`);
}

export function runDetail(db: DB, runId: number) {
  const r = getRun(db, runId);
  const lines = all<any>(db, `SELECT l.*, e.full_name, e.staff_no FROM payroll_lines l JOIN employees e ON e.id=l.employee_id WHERE run_id=? ORDER BY e.staff_no`, runId)
    .map((l) => ({ ...l, breakdown: JSON.parse(l.breakdown_json), breakdown_json: undefined }));
  const batches = all<any>(db, `SELECT id,kind,reference,status,file_format,file_hash,total_cents,line_count,parent_batch_id,version,created_by,created_at,sent_at,retry_reason
                                FROM bank_batches WHERE run_id=? ORDER BY id`, runId);
  const signatures = all(db, `SELECT s.batch_id,s.step,s.signer_id,u.full_name AS signer_name,s.signer_role,s.file_hash,s.signed_at,s.signature
                              FROM approval_signatures s JOIN users u ON u.id=s.signer_id WHERE s.batch_id IN (SELECT id FROM bank_batches WHERE run_id=?)`, runId);
  return { run: { ...r, config_json: undefined, snapshot_json: undefined }, lines, batches, signatures };
}
