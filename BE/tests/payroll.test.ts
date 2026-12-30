import { beforeEach, describe, expect, it } from 'vitest';
import { all, one } from '../src/db/connection';
import { verifyAuditChain } from '../src/lib/audit';
import { EMAIL, runToSent, setup, type Harness } from './helpers';

let h: Harness;
beforeEach(async () => { h = await setup(); });

async function settleSome(batchId: number, failEmployeeIds: number[], reference = 'BANK-REP-1') {
  const chk = await h.as(EMAIL.chk);
  const detail = (await chk.get(`/payroll/batches/${batchId}`)).body;
  const lines = detail.lines.map((l: any) => failEmployeeIds.includes(l.employee_id)
    ? { batchLineId: l.id, status: 'FAILED', reasonCode: 'INVALID_ACCOUNT', reasonText: 'Account not found' }
    : { batchLineId: l.id, status: 'SUCCESS', bankRef: 'TXN' + l.id });
  return chk.post(`/payroll/batches/${batchId}/settlement`, { reference, lines });
}

describe('payroll lifecycle & segregation of duties', () => {
  it('rejects a duplicate period and computes a line per active contract', async () => {
    const prep = await h.as(EMAIL.prep);
    const run = (await prep.post('/payroll/runs', { period: '2026-12' })).body;
    expect((await prep.post('/payroll/runs', { period: '2026-12' })).status).toBe(409);
    expect((await prep.post(`/payroll/runs/${run.id}/compute`)).body.lines).toBe(7);
    expect((await prep.post('/payroll/runs', { period: 'bad' })).status).toBe(400);
  });

  it('full happy path incl. payslip gating', async () => {
    const { runId, batchId, sent } = await runToSent(h);
    expect(sent.body.status).toBe('SENT_TO_BANK_AWAITING_DISBURSEMENT');
    const detail = (await (await h.as(EMAIL.chk)).get(`/payroll/runs/${runId}`)).body;
    expect(detail.run.status).toBe('SENT_TO_BANK_AWAITING_DISBURSEMENT');
    const david = detail.lines.find((l: any) => l.staff_no === 'E006');
    expect(david.hold_reason).toBe('CLEARANCE_PENDING');
    // David is not in the bank file
    const bd = (await (await h.as(EMAIL.chk)).get(`/payroll/batches/${batchId}`)).body;
    expect(bd.lines.map((l: any) => l.staff_no)).not.toContain('E006');
    expect(bd.signatures).toHaveLength(2);
    expect(bd.signatures.every((s: any) => s.valid)).toBe(true);

    const settle = await settleSome(batchId, []);
    expect(settle.body.batchStatus).toBe('SETTLED');
    // Release gating
    const alice = await h.as(EMAIL.alice), hrm = await h.as(EMAIL.hrm);
    expect((await alice.get('/me/payslips')).body).toHaveLength(0);
    const aliceLine = detail.lines.find((l: any) => l.staff_no === 'E003');
    expect((await alice.get(`/payslips/${aliceLine.id}`)).status).toBe(403);
    expect((await (await h.as(EMAIL.hro)).post(`/payroll/runs/${runId}/release`)).status).toBe(403); // HR officer cannot release
    expect((await hrm.post(`/payroll/runs/${runId}/release`)).status).toBe(200);
    expect((await alice.get(`/payslips/${aliceLine.id}`)).status).toBe(200);
    expect((await (await h.as(EMAIL.brian)).get(`/payslips/${aliceLine.id}`)).status).toBe(403); // someone else's
    // P9A + exports
    const p9a = await alice.get(`/p9a/${detail.lines.find((l: any) => l.staff_no === 'E003').employee_id}?year=2026`);
    expect(p9a.status).toBe(200); expect(p9a.body.months).toHaveLength(1); expect(p9a.body.totals.paye).toBeGreaterThan(0);
    const pdf = await alice.get(`/p9a/${p9a.body.employee.id}/pdf?year=2026`);
    expect(pdf.status).toBe(200); expect(pdf.headers['content-type']).toContain('pdf');
    const sched = await (await h.as(EMAIL.prep)).get(`/reports/paye/${runId}`);
    expect(sched.body.remittance.paye).toBeGreaterThan(0);
  });

  it('WITH vs WITHOUT allowances profiles are honoured in the run', async () => {
    const prep = await h.as(EMAIL.prep);
    const run = (await prep.post('/payroll/runs', { period: '2026-12' })).body;
    await prep.post(`/payroll/runs/${run.id}/compute`);
    const d = (await prep.get(`/payroll/runs/${run.id}`)).body;
    const brian = d.lines.find((l: any) => l.staff_no === 'E004'), alice = d.lines.find((l: any) => l.staff_no === 'E003');
    expect(brian.breakdown.gross).toBe(6_000_000);                 // 60,000 basic only; 10,000 allowance on file ignored
    expect(alice.breakdown.gross).toBe(10_000_000);                // 85,000 + 15,000 taxable; 5,000 transport non-taxable
    expect(alice.breakdown.nonTaxableCash).toBe(500_000);
  });

  it('blocks signing out of order, self-approval and wrong roles', async () => {
    const prep = await h.as(EMAIL.prep), chk = await h.as(EMAIL.chk), apr = await h.as(EMAIL.apr), hrm = await h.as(EMAIL.hrm);
    const run = (await prep.post('/payroll/runs', { period: '2026-12' })).body;
    await prep.post(`/payroll/runs/${run.id}/compute`); await prep.post(`/payroll/runs/${run.id}/lock`);
    const batch = (await prep.post(`/payroll/runs/${run.id}/bank-file`, {})).body;
    expect((await prep.post(`/payroll/runs/${run.id}/bank-file`, {})).status).toBe(409);          // file is immutable/unique
    expect((await chk.post(`/payroll/batches/${batch.id}/sign`)).status).toBe(409);                // not submitted yet
    await prep.post(`/payroll/batches/${batch.id}/submit`);
    expect((await apr.post(`/payroll/batches/${batch.id}/sign`)).body.error.code).toBe('CHECKER_FIRST');
    expect((await prep.post(`/payroll/batches/${batch.id}/sign`)).status).toBe(403);               // preparer can't sign
    expect((await hrm.post(`/payroll/batches/${batch.id}/sign`)).status).toBe(403);
    expect((await chk.post(`/payroll/batches/${batch.id}/sign`)).status).toBe(200);
    expect((await chk.post(`/payroll/batches/${batch.id}/sign`)).status).toBe(403);                // same signer twice
    expect((await chk.post(`/payroll/batches/${batch.id}/dispatch`)).status).toBe(409);            // approver hasn't signed
    expect((await apr.post(`/payroll/batches/${batch.id}/sign`)).status).toBe(200);
    expect((await prep.post(`/payroll/batches/${batch.id}/dispatch`)).status).toBe(403);
  });

  it('detects bank-file tampering at dispatch', async () => {
    const prep = await h.as(EMAIL.prep), chk = await h.as(EMAIL.chk), apr = await h.as(EMAIL.apr);
    const run = (await prep.post('/payroll/runs', { period: '2026-12' })).body;
    await prep.post(`/payroll/runs/${run.id}/compute`); await prep.post(`/payroll/runs/${run.id}/lock`);
    const batch = (await prep.post(`/payroll/runs/${run.id}/bank-file`, {})).body;
    // The DB trigger refuses edits...
    expect(() => h.db.prepare('UPDATE bank_batches SET file_content=? WHERE id=?').run('evil', batch.id)).toThrow(/immutable/);
    await prep.post(`/payroll/batches/${batch.id}/submit`); await chk.post(`/payroll/batches/${batch.id}/sign`); await apr.post(`/payroll/batches/${batch.id}/sign`);
    // ...so simulate a privileged DB bypass and make sure the hash check still catches it.
    h.db.exec('DROP TRIGGER batch_file_immutable');
    h.db.prepare('UPDATE bank_batches SET file_content=? WHERE id=?').run('evil', batch.id);
    const r = await chk.post(`/payroll/batches/${batch.id}/dispatch`);
    expect(r.status).toBe(409); expect(r.body.error.code).toBe('BANK_FILE_TAMPERED');
  });

  it('locked payroll lines are immutable at the DB level', async () => {
    const prep = await h.as(EMAIL.prep);
    const run = (await prep.post('/payroll/runs', { period: '2026-12' })).body;
    await prep.post(`/payroll/runs/${run.id}/compute`); await prep.post(`/payroll/runs/${run.id}/lock`);
    expect(() => h.db.prepare('UPDATE payroll_lines SET net_cents=1 WHERE run_id=?').run(run.id)).toThrow(/locked/);
    expect((await prep.post(`/payroll/runs/${run.id}/compute`)).status).toBe(409);
  });
});

describe('partial failure, retry batches and double-pay prevention', () => {
  async function partial() {
    const { runId, batchId } = await runToSent(h);
    const failEmps = [h.seed.employees.brian, h.seed.employees.cynthia];
    const s = await settleSome(batchId, failEmps);
    expect(s.body.batchStatus).toBe('PARTIALLY_SETTLED');
    return { runId, batchId, failEmps };
  }

  it('creates a child retry batch for failed lines only, with approval + idempotency', async () => {
    const { runId, batchId, failEmps } = await partial();
    const hro = await h.as(EMAIL.hro), chk = await h.as(EMAIL.chk), apr = await h.as(EMAIL.apr), hrm = await h.as(EMAIL.hrm);
    expect((await hrm.post(`/payroll/runs/${runId}/release`)).status).toBe(409);                       // not SETTLED yet
    const fails = (await hro.get(`/payroll/runs/${runId}/failures`)).body.lines;
    expect(fails.map((f: any) => f.employee_id).sort()).toEqual([...failEmps].sort());
    expect(fails[0].reason_code).toBe('INVALID_ACCOUNT');

    const body = { reason: 'Corrected account numbers confirmed by staff', idempotencyKey: 'retry-key-0001', fixes: fails.map((f: any) => ({ payrollLineId: f.payroll_line_id, accountNo: '9900' + f.employee_id })) };
    const r1 = await hro.post(`/payroll/runs/${runId}/retry-batches`, body);
    expect(r1.status).toBe(201); expect(r1.body.status).toBe('RETRY_DRAFT'); expect(r1.body.parent_batch_id).toBe(batchId); expect(r1.body.line_count).toBe(2);
    const r2 = await hro.post(`/payroll/runs/${runId}/retry-batches`, body);                              // replay => same batch, no duplicate
    expect(r2.status).toBe(201); expect(r2.body.id).toBe(r1.body.id); expect(r2.body.replayed).toBe(true);
    // A different key containing the same (now RETRYING) lines is refused
    const r3 = await hro.post(`/payroll/runs/${runId}/retry-batches`, { ...body, idempotencyKey: 'retry-key-0002' });
    expect(r3.status).toBe(409); expect(r3.body.error.code).toBe('DOUBLE_PAY_GUARD');

    // Approval: creator-role checker cannot sign retry; approver can; then dispatch
    expect((await chk.post(`/payroll/batches/${r1.body.id}/sign`)).status).toBe(403);
    expect((await apr.post(`/payroll/batches/${r1.body.id}/sign`)).body.status).toBe('RETRY_SIGNED');
    expect((await chk.post(`/payroll/batches/${r1.body.id}/dispatch`)).body.status).toBe('RETRY_SENT');
    const s = await chk.post(`/payroll/batches/${r1.body.id}/settlement`, { reference: 'RETRY-REP-1', lines: (await chk.get(`/payroll/batches/${r1.body.id}`)).body.lines.map((l: any) => ({ batchLineId: l.id, status: 'SUCCESS' })) });
    expect(s.body.batchStatus).toBe('SETTLED');
    const replay = await chk.post(`/payroll/batches/${r1.body.id}/settlement`, { reference: 'RETRY-REP-1', lines: [{ batchLineId: 1, status: 'SUCCESS' }] });
    expect(replay.body.replayed).toBe(true);
    expect((await chk.get(`/payroll/runs/${runId}`)).body.run.status).toBe('SETTLED');
    expect((await hrm.post(`/payroll/runs/${runId}/release`)).status).toBe(200);
    // Corrected account made it into the retry file; originals untouched
    const rb = (await chk.get(`/payroll/batches/${r1.body.id}`)).body;
    expect(rb.lines[0].account_no).toMatch(/^9900/);
    expect(JSON.parse(rb.lines[0].fix_json).accountNo.to).toMatch(/^9900/);
  });

  it('never allows an already-paid employee into a retry, in the API or the database', async () => {
    const { runId, failEmps } = await partial();
    const hro = await h.as(EMAIL.hro);
    const paidLine = one<any>(h.db, `SELECT id FROM payroll_lines WHERE run_id=? AND pay_status='PAID' LIMIT 1`, runId);
    const r = await hro.post(`/payroll/runs/${runId}/retry-batches`, { reason: 'trying to double pay', idempotencyKey: 'dbl-pay-key-1', fixes: [{ payrollLineId: paidLine.id }] });
    expect(r.status).toBe(409); expect(r.body.error.code).toBe('DOUBLE_PAY_GUARD');
    // DB-level: a second live batch_line for a PAID payroll line violates the partial unique index
    expect(() => h.db.prepare(`INSERT INTO batch_lines(batch_id,payroll_line_id,employee_id,attempt_no,amount_cents,idempotency_key) VALUES(1,?,1,2,100,'x:2')`).run(paidLine.id)).toThrow(/UNIQUE/);
    // PAID is final
    expect(() => h.db.prepare(`UPDATE batch_lines SET status='FAILED' WHERE payroll_line_id=?`).run(paidLine.id)).toThrow(/PAID/);
    expect(failEmps.length).toBe(2);
  });

  it('a bank report cannot re-settle a line and unreported lines stay pending', async () => {
    const { batchId } = await runToSent(h);
    const chk = await h.as(EMAIL.chk);
    const lines = (await chk.get(`/payroll/batches/${batchId}`)).body.lines;
    const first = await chk.post(`/payroll/batches/${batchId}/settlement`, { reference: 'PART-1', lines: [{ batchLineId: lines[0].id, status: 'SUCCESS' }] });
    expect(first.body.pending).toBe(lines.length - 1); expect(first.body.batchStatus).toBe('SENT_TO_BANK_AWAITING_DISBURSEMENT');
    const second = await chk.post(`/payroll/batches/${batchId}/settlement`, { reference: 'PART-2', lines: [{ batchLineId: lines[0].id, status: 'FAILED', reasonCode: 'OTHER' }] });
    expect(second.body.outcomes[0].outcome).toBe('SKIPPED_ALREADY_PAID');
    const bad = await chk.post(`/payroll/batches/${batchId}/settlement`, { reference: 'PART-3', lines: [{ batchLineId: lines[1].id, status: 'FAILED' }] });
    expect(bad.status).toBe(400);                                                                           // reason code mandatory
  });

  it('cancelling an unsent retry frees its lines for a corrected retry', async () => {
    const { runId } = await partial();
    const hro = await h.as(EMAIL.hro);
    const fails = (await hro.get(`/payroll/runs/${runId}/failures`)).body.lines;
    const mk = (k: string) => hro.post(`/payroll/runs/${runId}/retry-batches`, { reason: 'fix attempt for failed lines', idempotencyKey: k, fixes: [{ payrollLineId: fails[0].payroll_line_id }] });
    const a = await mk('cancel-key-001');
    expect((await hro.post(`/payroll/batches/${a.body.id}/cancel`, { reason: 'wrong account' })).body.status).toBe('RETRY_CANCELLED');
    const b = await mk('cancel-key-002');
    expect(b.status).toBe(201); expect(b.body.reference).toMatch(/-R2$/);
  });

  it('release override exposes one payslip with a mandatory reason', async () => {
    const { runId } = await partial();
    const alice = await h.as(EMAIL.alice), brian = await h.as(EMAIL.brian), apr = await h.as(EMAIL.apr);
    const lineId = one<any>(h.db, 'SELECT id FROM payroll_lines WHERE run_id=? AND employee_id=?', runId, h.seed.employees.brian).id;
    expect((await apr.post(`/payroll/runs/${runId}/release-override`, { employeeId: h.seed.employees.brian, reason: '' })).status).toBe(400);
    expect((await brian.get(`/payslips/${lineId}`)).status).toBe(403);
    expect((await apr.post(`/payroll/runs/${runId}/release-override`, { employeeId: h.seed.employees.brian, reason: 'Paid in cash by finance' })).status).toBe(200);
    expect((await brian.get(`/payslips/${lineId}`)).status).toBe(200);
    expect((await alice.get('/me/payslips')).body).toHaveLength(0);
  });
});

describe('audit trail', () => {
  it('is hash-chained, append-only and records actor/role/ip', async () => {
    await runToSent(h);
    expect(verifyAuditChain(h.db)).toBeNull();
    expect(() => h.db.prepare('UPDATE audit_log SET reason=? WHERE id=1').run('x')).toThrow(/append-only/);
    expect(() => h.db.prepare('DELETE FROM audit_log').run()).toThrow(/append-only/);
    const rows = all<any>(h.db, `SELECT * FROM audit_log WHERE action='BATCH_SIGNED'`);
    expect(rows).toHaveLength(2);
    expect(rows[0].actor_role).toBe('FINANCE_CHECKER'); expect(rows[0].actor_id).toBeGreaterThan(0); expect(rows[0].ip).toBeTruthy();
    const aud = await h.as(EMAIL.aud);
    expect((await aud.get('/audit/verify')).body.intact).toBe(true);
    expect((await aud.get('/audit?limit=5')).body).toHaveLength(5);
  });
});

describe('HTTP idempotency key', () => {
  it('replays the stored response and rejects key reuse with a different payload', async () => {
    const prep = await h.as(EMAIL.prep);
    const a = await prep.post('/payroll/runs', { period: '2027-01' }, 'idem-key-1');
    const b = await prep.post('/payroll/runs', { period: '2027-01' }, 'idem-key-1');
    expect(a.status).toBe(201); expect(b.status).toBe(201); expect(b.body.id).toBe(a.body.id); expect(b.headers['idempotent-replay']).toBe('true');
    expect((await prep.post('/payroll/runs', { period: '2027-02' }, 'idem-key-1')).status).toBe(422);
  });
});
