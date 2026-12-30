import { Body, Controller, Get, Module, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import type { DB } from '../../db/connection';
import { all, one, run, tx } from '../../db/connection';
import { audit, type Ctx as C } from '../../lib/audit';
import type { AuthUser } from '../../lib/auth';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { can } from '../../lib/rbac';
import { Ctx, CurrentUser, id, InjectDb, Ok, Perms } from '../../nest/core';

const ASSET_TYPES = ['LAPTOP', 'MONITOR', 'PHONE', 'ACCESS_CARD', 'VEHICLE', 'OTHER'] as const;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const A_SELECT = `SELECT a.*, aa.id AS assignment_id, aa.employee_id AS holder_id, aa.handover_status, e.full_name AS holder_name, e.staff_no AS holder_staff_no
  FROM assets a LEFT JOIN asset_assignments aa ON aa.asset_id=a.id AND aa.returned_at IS NULL LEFT JOIN employees e ON e.id=aa.employee_id`;

@Controller()
class AssetsController {
  constructor(@InjectDb() private db: DB) {}

  @Perms('asset:read-all', 'asset:read-team') @Get('assets')
  list(@CurrentUser() u: AuthUser) {
    return can(u.role, 'asset:read-all') ? all(this.db, `${A_SELECT} ORDER BY a.tag`) : all(this.db, `${A_SELECT} WHERE e.manager_id=? ORDER BY a.tag`, u.employeeId);
  }

  @Perms('asset:manage') @Post('assets')
  register(@Body() body: unknown, @Ctx() ctx: C) {
    const b = z.object({ tag: z.string().min(2), serialNo: z.string().min(2), type: z.enum(ASSET_TYPES), makeModel: z.string().optional(), condition: z.string().default('NEW'), valueCents: z.number().int().nonnegative().default(0) }).parse(body);
    return tx(this.db, () => {
      const { id: aid } = run(this.db, 'INSERT INTO assets(tag,serial_no,type,make_model,condition,value_cents) VALUES(?,?,?,?,?,?)', b.tag, b.serialNo, b.type, b.makeModel, b.condition, b.valueCents);
      audit(this.db, ctx, { action: 'ASSET_REGISTERED', entityType: 'asset', entityId: aid, after: b });
      return { id: aid };
    });
  }

  // ---- Requests (line manager -> HR)
  @Perms('asset:request', 'asset:request-decide') @Get('assets/requests')
  requests(@CurrentUser() u: AuthUser) {
    const base = `SELECT q.*, e.full_name AS employee_name FROM asset_requests q JOIN employees e ON e.id=q.employee_id`;
    return can(u.role, 'asset:request-decide') ? all(this.db, `${base} ORDER BY q.id DESC`) : all(this.db, `${base} WHERE q.requested_by=? ORDER BY q.id DESC`, u.id);
  }
  @Perms('asset:request') @Post('assets/requests')
  request(@Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ employeeId: z.number().int(), assetType: z.enum(ASSET_TYPES), justification: z.string().min(3) }).parse(body);
    const emp = one<any>(this.db, 'SELECT * FROM employees WHERE id=?', b.employeeId);
    if (!emp) throw notFound('Employee');
    if (emp.manager_id !== u.employeeId) throw forbidden('You can only request assets for your direct reports');
    return tx(this.db, () => {
      const { id: qid } = run(this.db, 'INSERT INTO asset_requests(requested_by,employee_id,asset_type,justification) VALUES(?,?,?,?)', u.id, b.employeeId, b.assetType, b.justification);
      audit(this.db, ctx, { action: 'ASSET_REQUESTED', entityType: 'asset_request', entityId: qid, after: b });
      return { id: qid };
    });
  }
  @Perms('asset:request-decide') @Ok() @Post('assets/requests/:id/decide')
  decide(@Param('id') p: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ approve: z.boolean(), note: z.string().min(3) }).parse(body);
    tx(this.db, () => {
      const q = one<any>(this.db, 'SELECT * FROM asset_requests WHERE id=?', id(p));
      if (!q) throw notFound('Request');
      if (q.status !== 'PENDING') throw conflict('BAD_STATE', 'Already decided');
      run(this.db, `UPDATE asset_requests SET status=?,decided_by=?,decided_at=datetime('now'),decision_note=? WHERE id=?`, b.approve ? 'APPROVED' : 'REJECTED', u.id, b.note, q.id);
      audit(this.db, ctx, { action: b.approve ? 'ASSET_REQUEST_APPROVED' : 'ASSET_REQUEST_REJECTED', entityType: 'asset_request', entityId: q.id, reason: b.note });
    });
    return { ok: true };
  }

  @Perms('asset:read-all', 'asset:read-team') @Get('assets/:id')
  get(@Param('id') p: string, @CurrentUser() u: AuthUser) {
    const a = one<any>(this.db, `${A_SELECT} WHERE a.id=?`, id(p));
    if (!a) throw notFound('Asset');
    if (!can(u.role, 'asset:read-all') && !(a.holder_id && one(this.db, 'SELECT 1 FROM employees WHERE id=? AND manager_id=?', a.holder_id, u.employeeId))) throw forbidden('Not a member of your team');
    return { ...a,
      assignments: all(this.db, 'SELECT aa.*, e.full_name FROM asset_assignments aa JOIN employees e ON e.id=aa.employee_id WHERE asset_id=? ORDER BY aa.id DESC', a.id),
      maintenance: all(this.db, 'SELECT * FROM asset_maintenance WHERE asset_id=? ORDER BY id DESC', a.id) };
  }

  /** AVAILABLE -> ASSIGNED, handover PENDING_ACCEPTANCE. A partial unique index blocks double assignment at DB level. */
  @Perms('asset:manage') @Post('assets/:id/assign')
  assign(@Param('id') p: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ employeeId: z.number().int(), conditionOut: z.string().min(2) }).parse(body);
    return tx(this.db, () => {
      const a = one<any>(this.db, 'SELECT * FROM assets WHERE id=?', id(p));
      if (!a) throw notFound('Asset');
      if (a.status !== 'AVAILABLE') throw conflict('ASSET_NOT_AVAILABLE', `Asset is ${a.status}`);
      const e = one<any>(this.db, 'SELECT * FROM employees WHERE id=?', b.employeeId);
      if (!e || e.status === 'EXITED') throw badRequest('Employee not found or exited');
      const { id: aid } = run(this.db, 'INSERT INTO asset_assignments(asset_id,employee_id,assigned_by,condition_out) VALUES(?,?,?,?)', a.id, b.employeeId, u.id, b.conditionOut);
      run(this.db, `UPDATE assets SET status='ASSIGNED', condition=? WHERE id=?`, b.conditionOut, a.id);
      audit(this.db, ctx, { action: 'ASSET_ASSIGNED', entityType: 'asset', entityId: a.id, before: { status: a.status }, after: { employeeId: b.employeeId, assignmentId: aid, conditionOut: b.conditionOut } });
      return { assignmentId: aid };
    });
  }

  /** Handover acceptance — only the receiving employee (HR cannot accept on their behalf). */
  @Ok() @Post('assignments/:id/accept')
  accept(@Param('id') p: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ accept: z.boolean(), note: z.string().optional() }).parse(body);
    tx(this.db, () => {
      const aa = one<any>(this.db, 'SELECT * FROM asset_assignments WHERE id=?', id(p));
      if (!aa) throw notFound('Assignment');
      if (aa.employee_id !== u.employeeId) throw forbidden('Only the receiving employee can accept the handover');
      if (aa.handover_status !== 'PENDING_ACCEPTANCE' || aa.returned_at) throw conflict('BAD_STATE', 'Handover is not pending');
      run(this.db, `UPDATE asset_assignments SET handover_status=?, accepted_at=datetime('now'), accept_note=? WHERE id=?`, b.accept ? 'ACCEPTED' : 'DECLINED', b.note ?? null, aa.id);
      audit(this.db, ctx, { action: b.accept ? 'ASSET_HANDOVER_ACCEPTED' : 'ASSET_HANDOVER_DECLINED', entityType: 'asset', entityId: aa.asset_id, reason: b.note, after: { assignmentId: aa.id } });
    });
    return { ok: true };
  }

  private close(ctx: C, aa: any, condIn: string, note?: string) {
    run(this.db, `UPDATE asset_assignments SET returned_at=datetime('now'), condition_in=?, return_checked_by=?, return_note=? WHERE id=?`, condIn, ctx.actorId, note ?? null, aa.id);
  }
  @Perms('asset:manage') @Ok() @Post('assignments/:id/return')
  giveBack(@Param('id') p: string, @Body() body: unknown, @Ctx() ctx: C) {
    const b = z.object({ conditionIn: z.string().min(2), note: z.string().optional(), next: z.enum(['AVAILABLE', 'IN_REPAIR', 'RETIRED', 'LOST']).default('AVAILABLE') }).parse(body);
    tx(this.db, () => {
      const aa = one<any>(this.db, 'SELECT * FROM asset_assignments WHERE id=?', id(p));
      if (!aa || aa.returned_at) throw conflict('BAD_STATE', 'Assignment not open');
      this.close(ctx, aa, b.conditionIn, b.note);
      run(this.db, 'UPDATE assets SET status=?, condition=? WHERE id=?', b.next, b.conditionIn, aa.asset_id);
      audit(this.db, ctx, { action: 'ASSET_RETURNED', entityType: 'asset', entityId: aa.asset_id, reason: b.note, after: { assignmentId: aa.id, conditionIn: b.conditionIn, next: b.next } });
    });
    return { ok: true };
  }
  @Perms('asset:manage') @Post('assignments/:id/transfer')
  transfer(@Param('id') p: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ toEmployeeId: z.number().int(), condition: z.string().min(2), reason: z.string().min(5) }).parse(body);
    return tx(this.db, () => {
      const aa = one<any>(this.db, 'SELECT * FROM asset_assignments WHERE id=?', id(p));
      if (!aa || aa.returned_at) throw conflict('BAD_STATE', 'Assignment not open');
      if (aa.employee_id === b.toEmployeeId) throw badRequest('Already held by that employee');
      this.close(ctx, aa, b.condition, `Transferred: ${b.reason}`);
      const { id: nid } = run(this.db, 'INSERT INTO asset_assignments(asset_id,employee_id,assigned_by,condition_out,transferred_from) VALUES(?,?,?,?,?)', aa.asset_id, b.toEmployeeId, u.id, b.condition, aa.id);
      audit(this.db, ctx, { action: 'ASSET_TRANSFERRED', entityType: 'asset', entityId: aa.asset_id, reason: b.reason, before: { employeeId: aa.employee_id }, after: { employeeId: b.toEmployeeId, assignmentId: nid } });
      return { assignmentId: nid };
    });
  }

  @Perms('asset:manage') @Post('assets/:id/maintenance')
  maintenance(@Param('id') p: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ kind: z.enum(['REPAIR', 'MAINTENANCE', 'INSPECTION']), description: z.string().min(3), costCents: z.number().int().nonnegative().default(0) }).parse(body);
    return tx(this.db, () => {
      const a = one<any>(this.db, 'SELECT * FROM assets WHERE id=?', id(p));
      if (!a) throw notFound('Asset');
      const { id: mid } = run(this.db, 'INSERT INTO asset_maintenance(asset_id,kind,description,cost_cents,logged_by) VALUES(?,?,?,?,?)', a.id, b.kind, b.description, b.costCents, u.id);
      if (b.kind === 'REPAIR' && a.status !== 'ASSIGNED') run(this.db, `UPDATE assets SET status='IN_REPAIR' WHERE id=?`, a.id);
      audit(this.db, ctx, { action: 'ASSET_MAINTENANCE_LOGGED', entityType: 'asset', entityId: a.id, after: { maintenanceId: mid, ...b } });
      return { id: mid };
    });
  }
  @Perms('asset:manage') @Ok() @Post('maintenance/:id/close')
  closeMaintenance(@Param('id') p: string, @Ctx() ctx: C) {
    tx(this.db, () => {
      const m = one<any>(this.db, 'SELECT * FROM asset_maintenance WHERE id=?', id(p));
      if (!m || m.closed_at) throw conflict('BAD_STATE', 'Maintenance record not open');
      run(this.db, `UPDATE asset_maintenance SET closed_at=datetime('now') WHERE id=?`, m.id);
      const holder = one(this.db, 'SELECT 1 FROM asset_assignments WHERE asset_id=? AND returned_at IS NULL', m.asset_id);
      run(this.db, `UPDATE assets SET status=? WHERE id=? AND status='IN_REPAIR'`, holder ? 'ASSIGNED' : 'AVAILABLE', m.asset_id);
      audit(this.db, ctx, { action: 'ASSET_MAINTENANCE_CLOSED', entityType: 'asset', entityId: m.asset_id, after: { maintenanceId: m.id } });
    });
    return { ok: true };
  }

  @Get('me/assets')
  mine(@CurrentUser() u: AuthUser) {
    return u.employeeId ? all(this.db, `SELECT a.*, aa.id AS assignment_id, aa.handover_status, aa.assigned_at, aa.condition_out FROM asset_assignments aa JOIN assets a ON a.id=aa.asset_id
      WHERE aa.employee_id=? AND aa.returned_at IS NULL`, u.employeeId) : [];
  }

  // ---- Offboarding & clearance (links asset returns to the final-payroll hold)
  private outstanding(empId: number) {
    return all(this.db, `SELECT aa.id AS assignment_id, a.id AS asset_id, a.tag, a.type, a.make_model, a.serial_no FROM asset_assignments aa JOIN assets a ON a.id=aa.asset_id WHERE aa.employee_id=? AND aa.returned_at IS NULL`, empId);
  }
  @Perms('offboarding:manage') @Ok() @Post('employees/:id/offboarding/start')
  startOffboarding(@Param('id') p: string, @Body() body: unknown, @Ctx() ctx: C) {
    const b = z.object({ endDate: date, reason: z.string().min(5) }).parse(body);
    tx(this.db, () => {
      const e = one<any>(this.db, 'SELECT * FROM employees WHERE id=?', id(p));
      if (!e) throw notFound('Employee');
      run(this.db, `UPDATE employees SET status='OFFBOARDING', end_date=?, final_pay_cleared=0 WHERE id=?`, b.endDate, e.id);
      audit(this.db, ctx, { action: 'OFFBOARDING_STARTED', entityType: 'employee', entityId: e.id, reason: b.reason, before: { status: e.status }, after: { endDate: b.endDate, finalPayCleared: false } });
    });
    return { ok: true };
  }
  @Perms('offboarding:manage', 'asset:read-all') @Get('employees/:id/clearance')
  clearance(@Param('id') p: string) {
    const e = one<any>(this.db, 'SELECT id,full_name,status,end_date,final_pay_cleared FROM employees WHERE id=?', id(p));
    if (!e) throw notFound('Employee');
    return { employee: e, outstandingAssets: this.outstanding(e.id) };
  }
  @Perms('offboarding:manage') @Ok() @Post('employees/:id/offboarding/clear')
  clear(@Param('id') p: string, @Body() body: unknown, @Ctx() ctx: C) {
    const b = z.object({ note: z.string().min(3) }).parse(body);
    tx(this.db, () => {
      const e = one<any>(this.db, 'SELECT * FROM employees WHERE id=?', id(p));
      if (!e) throw notFound('Employee');
      if (e.status !== 'OFFBOARDING') throw conflict('BAD_STATE', 'Employee is not offboarding');
      const open = this.outstanding(e.id);
      if (open.length) throw conflict('ASSETS_OUTSTANDING', `${open.length} asset(s) not yet returned`);
      run(this.db, 'UPDATE employees SET final_pay_cleared=1 WHERE id=?', e.id);
      audit(this.db, ctx, { action: 'FINAL_PAY_CLEARED', entityType: 'employee', entityId: e.id, reason: b.note });
    });
    return { ok: true };
  }
}

@Module({ controllers: [AssetsController] })
export class AssetsModule {}
