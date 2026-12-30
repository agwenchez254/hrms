import type { DB } from '../../db/connection';
import { all, one, run, tx } from '../../db/connection';
import { audit, type Ctx } from '../../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { emit, notify } from '../../lib/events';
import { getRun } from './engine';

/** 5. HR releases payslips; gated behind SETTLED (every payable line PAID). */
export function releaseRun(db: DB, ctx: Ctx, runId: number) {
  return tx(db, () => {
    const r = getRun(db, runId);
    if (r.status !== 'SETTLED') throw conflict('RUN_NOT_SETTLED', `Run is ${r.status}; payslips can be released only when SETTLED (or use a per-employee override with a reason)`);
    run(db, `UPDATE payroll_runs SET status='RELEASED',released_by=?,released_at=datetime('now') WHERE id=?`, ctx.actorId, runId);
    const people = all<any>(db, `SELECT e.user_id FROM payroll_lines l JOIN employees e ON e.id=l.employee_id WHERE l.run_id=? AND e.user_id IS NOT NULL`, runId);
    for (const p of people) notify(db, p.user_id, `Payslip for ${r.period} is available`, 'Open Payslips to view and download.');
    emit(db, 'PAYSLIPS_RELEASED', { runId, period: r.period, recipients: people.length });
    audit(db, ctx, { action: 'PAYSLIPS_RELEASED', entityType: 'payroll_run', entityId: runId, after: { recipients: people.length } });
    return { released: people.length };
  });
}

/** Explicit HR/Finance override for a single employee, with mandatory reason (does not release the whole run). */
export function overrideRelease(db: DB, ctx: Ctx, runId: number, employeeId: number, reason: string) {
  if (!reason || reason.trim().length < 5) throw badRequest('Override reason required (min 5 chars)');
  return tx(db, () => {
    const r = getRun(db, runId);
    if (['DRAFT', 'LOCKED', 'PENDING_APPROVAL'].includes(r.status)) throw conflict('RUN_NOT_APPROVED', 'Run is not yet approved');
    const l = one<any>(db, 'SELECT l.*, e.user_id FROM payroll_lines l JOIN employees e ON e.id=l.employee_id WHERE run_id=? AND employee_id=?', runId, employeeId);
    if (!l) throw notFound('Payroll line');
    run(db, 'UPDATE payroll_lines SET release_override=1, override_reason=?, override_by=? WHERE id=?', reason, ctx.actorId, l.id);
    notify(db, l.user_id, `Payslip for ${r.period} is available`);
    audit(db, ctx, { action: 'PAYSLIP_RELEASE_OVERRIDE', entityType: 'payroll_line', entityId: l.id, reason });
    return { ok: true };
  });
}

export function listOwnPayslips(db: DB, employeeId: number) {
  return all(db, `SELECT l.id, r.period, l.gross_cents, l.net_cents, l.paye_cents, r.released_at FROM payroll_lines l JOIN payroll_runs r ON r.id=l.run_id
                  WHERE l.employee_id=? AND (r.status='RELEASED' OR l.release_override=1) ORDER BY r.period DESC`, employeeId);
}

/** Employees see only released payslips; privileged readers (payroll:read) may see any locked line. */
export function payslip(db: DB, lineId: number, viewer: { employeeId: number | null; privileged: boolean }) {
  const l = one<any>(db, `SELECT l.*, r.period, r.status AS run_status, r.released_at, e.full_name, e.staff_no, e.kra_pin, e.nssf_no, e.shif_no, e.department, e.job_title
                          FROM payroll_lines l JOIN payroll_runs r ON r.id=l.run_id JOIN employees e ON e.id=l.employee_id WHERE l.id=?`, lineId);
  if (!l) throw notFound('Payslip');
  const own = viewer.employeeId === l.employee_id;
  if (!viewer.privileged && !own) throw forbidden('Not your payslip');
  if (!viewer.privileged && !(l.run_status === 'RELEASED' || l.release_override)) throw forbidden('Payslip has not been released yet', 'PAYSLIP_NOT_RELEASED');
  const { breakdown_json, ...rest } = l;
  return { ...rest, breakdown: JSON.parse(breakdown_json) };
}
