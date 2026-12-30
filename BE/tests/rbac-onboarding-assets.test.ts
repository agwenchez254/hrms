import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { EMAIL, setup, type Harness } from './helpers';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../src/lib/rbac';

let h: Harness;
beforeEach(async () => { h = await setup(); });

describe('RBAC denials', () => {
  it('rejects unauthenticated and bad tokens', async () => {
    expect((await request(h.app).get('/api/employees')).status).toBe(401);
    expect((await request(h.app).get('/api/employees').set('Authorization', 'Bearer nope')).status).toBe(401);
    expect((await request(h.app).get('/health')).status).toBe(200);
  });
  it('blocks each role from actions outside its duties', async () => {
    const cases: [string, 'get' | 'post', string, number][] = [
      [EMAIL.lm, 'post', '/payroll/runs', 403], [EMAIL.alice, 'get', '/payroll/runs', 403],
      [EMAIL.hrm, 'post', '/payroll/batches/1/sign', 403], [EMAIL.hrm, 'post', '/payroll/batches/1/dispatch', 403], [EMAIL.hrm, 'post', '/payroll/runs/1/release-override', 403],
      [EMAIL.prep, 'post', '/payroll/batches/1/sign', 403], [EMAIL.hro, 'post', '/payroll/runs/1/release', 403], [EMAIL.lm, 'post', '/payroll/runs/1/release', 403],
      [EMAIL.aud, 'post', '/payroll/runs', 403], [EMAIL.aud, 'post', '/assets', 403], [EMAIL.chk, 'post', '/payroll/runs/1/lock', 403],
      [EMAIL.alice, 'get', '/audit', 403], [EMAIL.hrm, 'get', '/admin/users', 403], [EMAIL.lm, 'post', '/assets', 403],
      [EMAIL.apr, 'post', '/payroll/batches/1/dispatch', 403], [EMAIL.hro, 'post', '/admin/config/statutory', 403],
    ];
    for (const [who, m, url, want] of cases) {
      const c = await h.as(who);
      const r = m === 'get' ? await c.get(url) : await c.post(url, {});
      expect([who, url, r.status]).toEqual([who, url, want]);
      expect(r.body.error.code).toBe('RBAC_DENIED');
    }
  });
  it('HR manager can prepare a run', async () => {
    const hrm = await h.as(EMAIL.hrm);
    const r = await hrm.post('/payroll/runs', { period: '2026-11' });
    expect(r.status).toBe(201);
  });
  it('matrix has no role holding both prepare and anything that moves money or bypasses the settlement gate', () => {
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      const hasPrepare = perms.includes('payroll:prepare');
      const hasSign = perms.some((p) => ['payroll:sign-checker', 'payroll:sign-approver', 'payroll:release-override', 'payroll:dispatch'].includes(p));
      expect([role, hasPrepare && hasSign]).toEqual([role, false]);
    }
    expect(PERMISSIONS.every((p) => Object.values(ROLE_PERMISSIONS).some((ps) => ps.includes(p)))).toBe(true);
  });
  it('line manager sees only direct reports; employee only self; admins cannot self-promote', async () => {
    expect((await (await h.as(EMAIL.lm)).get('/employees')).body.map((e: any) => e.staff_no).sort()).toEqual(['E002', 'E003', 'E004', 'E005', 'E006']);
    expect((await (await h.as(EMAIL.alice)).get('/employees')).body).toHaveLength(1);
    expect((await (await h.as(EMAIL.lm)).get(`/employees/${h.seed.employees.hrm}`)).status).toBe(403);
    const sa = await h.as(EMAIL.sa);
    expect((await sa.put(`/admin/users/${h.seed.users.superadmin}/role`, { role: 'AUDITOR', reason: 'self change' })).status).toBe(403);
    expect((await sa.put(`/admin/users/${h.seed.users.alice}/role`, { role: 'LINE_MANAGER', reason: 'promotion approved' })).status).toBe(200);
    expect((await (await h.as(EMAIL.sys)).put(`/admin/users/${h.seed.users.alice}/role`, { role: 'SUPER_ADMIN', reason: 'attempt escalate' })).status).toBe(403);
  });
  it('statutory config is maker-checker and effective dated', async () => {
    const sa = await h.as(EMAIL.sa), sys = await h.as(EMAIL.sys);
    const p = await sa.post('/admin/config/statutory', { key: 'SHIF', effectiveFrom: '2027-01-01', value: { rate: 0.03, minMonthly: 30000, deductibleFromTax: true }, reason: 'New SHA circular' });
    expect(p.status).toBe(201);
    expect((await sa.post(`/admin/config/statutory/${p.body.id}/decision`, { approve: true, reason: 'self approving' })).body.error.code).toBe('SELF_APPROVAL_BLOCKED');
    expect((await sys.post(`/admin/config/statutory/${p.body.id}/decision`, { approve: true, reason: 'verified circular' })).status).toBe(200);
    expect(() => h.db.prepare(`UPDATE statutory_config SET value_json='{}' WHERE id=?`).run(p.body.id)).toThrow(/immutable/);
  });
});

describe('onboarding checklists', () => {
  it('manager ticks persist with checked_by/at, % updates, completion emits an event', async () => {
    const lm = await h.as(EMAIL.lm), alice = await h.as(EMAIL.alice), brian = await h.as(EMAIL.brian);
    const lists = (await lm.get('/onboarding/checklists')).body;
    const cl = lists.find((c: any) => c.staff_no === 'E003');
    expect(cl.progress.percent).toBe(0);
    const first = await lm.patch(`/onboarding/items/${cl.items[2].id}/check`, { checked: true });
    expect(first.body.progress).toMatchObject({ done: 1, total: 5, percent: 20 });
    const after = (await lm.get(`/onboarding/checklists/${cl.id}`)).body;
    expect(after.items[2]).toMatchObject({ checked: 1, checked_by: h.seed.users.lm }); expect(after.items[2].checked_at).toBeTruthy();
    expect((await brian.patch(`/onboarding/items/${cl.items[0].id}/check`, { checked: true })).status).toBe(403);   // not his checklist
    expect((await alice.get(`/onboarding/checklists/${cl.id}`)).status).toBe(200);                                  // can view own
    expect((await alice.patch(`/onboarding/items/${cl.items[0].id}/check`, { checked: true })).status).toBe(403);   // not the assignee
    expect((await alice.patch(`/onboarding/items/${cl.items[4].id}/check`, { checked: true })).status).toBe(200);   // her own task
    for (const i of [0, 1, 3]) await lm.patch(`/onboarding/items/${cl.items[i].id}/check`, { checked: true });
    expect((await lm.get(`/onboarding/checklists/${cl.id}`)).body.status).toBe('COMPLETED');
    expect(h.db.prepare(`SELECT COUNT(*) n FROM domain_events WHERE type='ONBOARDING_COMPLETED'`).get()).toMatchObject({ n: 1 });
    expect((await lm.patch(`/onboarding/items/${cl.items[1].id}/check`, { checked: false })).body.checklistStatus).toBe('IN_PROGRESS');
  });
  it('line manager can create checklists from templates only for direct reports', async () => {
    const lm = await h.as(EMAIL.lm);
    const tpl = (await lm.get('/onboarding/templates')).body[0];
    const ok = await lm.post('/onboarding/checklists', { employeeId: h.seed.employees.brian, templateId: tpl.id, customItems: [{ title: 'Buy cake' }] });
    expect(ok.status).toBe(201); expect(ok.body.items).toHaveLength(6);
    expect((await lm.post('/onboarding/checklists', { employeeId: h.seed.employees.hrm, templateId: tpl.id })).status).toBe(403);
  });
});

describe('assets & offboarding clearance', () => {
  it('assign, accept, transfer, return, and block double assignment', async () => {
    const hrm = await h.as(EMAIL.hrm), alice = await h.as(EMAIL.alice), brian = await h.as(EMAIL.brian);
    const { l1, p1 } = h.seed.assets;
    expect((await hrm.post(`/assets/${l1}/assign`, { employeeId: h.seed.employees.brian, conditionOut: 'Good' })).status).toBe(409); // already Alice's
    const asg = await hrm.post(`/assets/${p1}/assign`, { employeeId: h.seed.employees.alice, conditionOut: 'New, boxed' });
    expect(asg.status).toBe(201);
    expect((await brian.post(`/assignments/${asg.body.assignmentId}/accept`, { accept: true })).status).toBe(403);
    expect((await alice.post(`/assignments/${asg.body.assignmentId}/accept`, { accept: true, note: 'received' })).status).toBe(200);
    const tr = await hrm.post(`/assignments/${asg.body.assignmentId}/transfer`, { toEmployeeId: h.seed.employees.brian, condition: 'Good', reason: 'Team reshuffle' });
    expect(tr.status).toBe(201);
    expect((await hrm.post(`/assignments/${tr.body.assignmentId}/return`, { conditionIn: 'Cracked screen', next: 'IN_REPAIR' })).status).toBe(200);
    expect((await hrm.get(`/assets/${p1}`)).body).toMatchObject({ status: 'IN_REPAIR', holder_id: null });
    const m = await hrm.post(`/assets/${p1}/maintenance`, { kind: 'REPAIR', description: 'Replace screen', costCents: 800000 });
    await hrm.post(`/maintenance/${m.body.id}/close`);
    expect((await hrm.get(`/assets/${p1}`)).body.status).toBe('AVAILABLE');
    expect((await hrm.get(`/assets/${p1}`)).body.assignments).toHaveLength(2);
    expect((await (await h.as(EMAIL.lm)).get('/assets')).body.every((a: any) => a.holder_id)).toBe(true); // team-scoped
  });
  it('final pay stays on hold until assets are returned and clearance is granted', async () => {
    const hro = await h.as(EMAIL.hro), prep = await h.as(EMAIL.prep);
    const david = h.seed.employees.david;
    expect((await hro.post(`/employees/${david}/offboarding/clear`, { note: 'all good' })).body.error.code).toBe('ASSETS_OUTSTANDING');
    const hold = async () => {
      const run = (await prep.post('/payroll/runs', { period: `2026-${hold.n++}` })).body;
      await prep.post(`/payroll/runs/${run.id}/compute`);
      return (await prep.get(`/payroll/runs/${run.id}`)).body.lines.find((l: any) => l.employee_id === david).hold_reason;
    };
    hold.n = 11;
    expect(await hold()).toBe('CLEARANCE_PENDING');
    const open = (await hro.get(`/employees/${david}/clearance`)).body.outstandingAssets;
    await hro.post(`/assignments/${open[0].assignment_id}/return`, { conditionIn: 'Good' });
    expect((await hro.post(`/employees/${david}/offboarding/clear`, { note: 'laptop returned' })).status).toBe(200);
    expect(await hold()).toBeNull();
  });
  it('line manager requests assets for reports; HR decides', async () => {
    const lm = await h.as(EMAIL.lm), hrm = await h.as(EMAIL.hrm);
    const rq = await lm.post('/assets/requests', { employeeId: h.seed.employees.cynthia, assetType: 'LAPTOP', justification: 'New hire needs a laptop' });
    expect(rq.status).toBe(201);
    expect((await lm.post('/assets/requests', { employeeId: h.seed.employees.hrm, assetType: 'LAPTOP', justification: 'nope' })).status).toBe(403);
    expect((await lm.post(`/assets/requests/${rq.body.id}/decide`, { approve: true, note: 'ok' })).status).toBe(403);
    expect((await hrm.post(`/assets/requests/${rq.body.id}/decide`, { approve: true, note: 'approved' })).status).toBe(200);
  });
});
