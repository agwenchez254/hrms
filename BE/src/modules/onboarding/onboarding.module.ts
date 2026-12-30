import { Body, Controller, Get, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { DB } from '../../db/connection';
import { all, one, run, tx } from '../../db/connection';
import { audit, type Ctx as C } from '../../lib/audit';
import type { AuthUser } from '../../lib/auth';
import { forbidden, notFound } from '../../lib/errors';
import { emit, notify } from '../../lib/events';
import { can } from '../../lib/rbac';
import { Ctx, CurrentUser, id, InjectDb, Ok, Perms } from '../../nest/core';

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

@Controller()
class OnboardingController {
  constructor(@InjectDb() private db: DB) {}

  // ---- Templates (HR)
  @Perms('onboarding:checklist:manage', 'onboarding:template:write') @Get('onboarding/templates')
  templates() { return all<any>(this.db, 'SELECT * FROM onboarding_templates WHERE active=1').map((t) => ({ ...t, items: all(this.db, 'SELECT * FROM onboarding_template_items WHERE template_id=? ORDER BY sort', t.id) })); }

  @Perms('onboarding:template:write') @Post('onboarding/templates')
  createTemplate(@Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ name: z.string().min(2), items: z.array(z.object({ title: z.string().min(1), defaultAssignee: z.enum(['MANAGER', 'HR', 'EMPLOYEE']).default('MANAGER'), dueOffsetDays: z.number().int().default(0) })).min(1) }).parse(body);
    return tx(this.db, () => {
      const { id: tid } = run(this.db, 'INSERT INTO onboarding_templates(name,created_by) VALUES(?,?)', b.name, u.id);
      b.items.forEach((i, n) => run(this.db, 'INSERT INTO onboarding_template_items(template_id,title,default_assignee,due_offset_days,sort) VALUES(?,?,?,?,?)', tid, i.title, i.defaultAssignee, i.dueOffsetDays, n));
      audit(this.db, ctx, { action: 'ONBOARDING_TEMPLATE_CREATED', entityType: 'onboarding_template', entityId: tid, after: { name: b.name, items: b.items.length } });
      return { id: tid };
    });
  }

  // ---- Checklist helpers
  /** Access: HR (read-any/manage), the employee's line manager, or the employee (read-only). */
  private access(u: AuthUser, c: any, write: boolean) {
    const hr = can(u.role, 'onboarding:read-any') && (!write || can(u.role, 'onboarding:checklist:manage'));
    const emp = one<any>(this.db, 'SELECT * FROM employees WHERE id=?', c.employee_id);
    if (hr || (u.employeeId != null && emp?.manager_id === u.employeeId) || (!write && u.employeeId === c.employee_id)) return emp;
    throw forbidden('You do not have access to this checklist');
  }
  private progress(cid: number) {
    const x = one<any>(this.db, 'SELECT COUNT(*) total, COALESCE(SUM(checked),0) done FROM onboarding_items WHERE checklist_id=?', cid);
    return { total: x.total, done: x.done, percent: x.total ? Math.round((x.done / x.total) * 100) : 0 };
  }
  private detail(c: any) {
    const items = all(this.db, `SELECT i.*, u.full_name AS assignee_name, cb.full_name AS checked_by_name FROM onboarding_items i
      LEFT JOIN users u ON u.id=i.assignee_user_id LEFT JOIN users cb ON cb.id=i.checked_by WHERE checklist_id=? ORDER BY sort,id`, c.id);
    const e = one<any>(this.db, 'SELECT full_name, staff_no FROM employees WHERE id=?', c.employee_id);
    return { ...c, employee_name: e.full_name, staff_no: e.staff_no, progress: this.progress(c.id), items };
  }
  private checklist(cid: number) { const c = one<any>(this.db, 'SELECT * FROM onboarding_checklists WHERE id=?', cid); if (!c) throw notFound('Checklist'); return c; }

  @Perms('onboarding:checklist:manage') @Post('onboarding/checklists')
  create(@Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ employeeId: z.number().int(), templateId: z.number().int().optional(),
      customItems: z.array(z.object({ title: z.string().min(1), assigneeUserId: z.number().int().optional(), dueDate: z.string().optional() })).default([]) }).parse(body);
    return tx(this.db, () => {
      const emp = one<any>(this.db, 'SELECT * FROM employees WHERE id=?', b.employeeId);
      if (!emp) throw notFound('Employee');
      if (!can(u.role, 'onboarding:read-any') && emp.manager_id !== u.employeeId) throw forbidden('You can only create checklists for your direct reports');
      const { id: cid } = run(this.db, 'INSERT INTO onboarding_checklists(employee_id,template_id,created_by) VALUES(?,?,?)', b.employeeId, b.templateId ?? null, u.id);
      let sort = 0;
      if (b.templateId) {
        const mgrUser = emp.manager_id ? one<any>(this.db, 'SELECT user_id FROM employees WHERE id=?', emp.manager_id)?.user_id : null;
        for (const t of all<any>(this.db, 'SELECT * FROM onboarding_template_items WHERE template_id=? ORDER BY sort', b.templateId)) {
          const assignee = t.default_assignee === 'EMPLOYEE' ? emp.user_id : t.default_assignee === 'MANAGER' ? mgrUser : null;
          run(this.db, 'INSERT INTO onboarding_items(checklist_id,title,assignee_user_id,due_date,sort) VALUES(?,?,?,?,?)', cid, t.title, assignee, addDays(emp.start_date, t.due_offset_days), sort++);
        }
      }
      for (const c of b.customItems) run(this.db, 'INSERT INTO onboarding_items(checklist_id,title,assignee_user_id,due_date,sort) VALUES(?,?,?,?,?)', cid, c.title, c.assigneeUserId ?? null, c.dueDate ?? null, sort++);
      audit(this.db, ctx, { action: 'CHECKLIST_CREATED', entityType: 'onboarding_checklist', entityId: cid, after: { employeeId: b.employeeId, items: sort } });
      return this.detail(this.checklist(cid));
    });
  }

  @Get('onboarding/checklists')
  list(@Query() query: unknown, @CurrentUser() u: AuthUser) {
    const q = z.object({ employeeId: z.coerce.number().optional() }).parse(query);
    let rows: any[] = [];
    if (can(u.role, 'onboarding:read-any')) rows = q.employeeId ? all(this.db, 'SELECT * FROM onboarding_checklists WHERE employee_id=? ORDER BY id DESC', q.employeeId) : all(this.db, 'SELECT * FROM onboarding_checklists ORDER BY id DESC');
    else if (u.employeeId) rows = all(this.db, `SELECT c.* FROM onboarding_checklists c JOIN employees e ON e.id=c.employee_id WHERE e.manager_id=? OR c.employee_id=? ORDER BY c.id DESC`, u.employeeId, u.employeeId);
    return rows.map((c) => this.detail(c));
  }

  @Get('onboarding/checklists/:id')
  get(@Param('id') p: string, @CurrentUser() u: AuthUser) { const c = this.checklist(id(p)); this.access(u, c, false); return this.detail(c); }

  @Perms('onboarding:checklist:manage') @Post('onboarding/checklists/:id/items')
  addItem(@Param('id') p: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ title: z.string().min(1), assigneeUserId: z.number().int().optional(), dueDate: z.string().optional() }).parse(body);
    const c = this.checklist(id(p));
    this.access(u, c, true);
    tx(this.db, () => {
      const n = one<any>(this.db, 'SELECT COALESCE(MAX(sort),-1)+1 n FROM onboarding_items WHERE checklist_id=?', c.id).n;
      run(this.db, 'INSERT INTO onboarding_items(checklist_id,title,assignee_user_id,due_date,sort) VALUES(?,?,?,?,?)', c.id, b.title, b.assigneeUserId ?? null, b.dueDate ?? null, n);
      run(this.db, `UPDATE onboarding_checklists SET status='IN_PROGRESS', completed_at=NULL WHERE id=?`, c.id);
      audit(this.db, ctx, { action: 'CHECKLIST_ITEM_ADDED', entityType: 'onboarding_checklist', entityId: c.id, after: b });
    });
    return this.detail(this.checklist(c.id));
  }

  /** Clickable checkbox: persists immediately, records checked_by/checked_at, recomputes %, emits completion event. */
  @Ok() @Patch('onboarding/items/:id/check')
  check(@Param('id') p: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const { checked } = z.object({ checked: z.boolean() }).parse(body);
    return tx(this.db, () => {
      const item = one<any>(this.db, 'SELECT * FROM onboarding_items WHERE id=?', id(p));
      if (!item) throw notFound('Checklist item');
      const c = this.checklist(item.checklist_id);
      const emp = one<any>(this.db, 'SELECT * FROM employees WHERE id=?', c.employee_id);
      const allowed = (can(u.role, 'onboarding:read-any') && can(u.role, 'onboarding:checklist:manage')) || emp.manager_id === u.employeeId || item.assignee_user_id === u.id;
      if (!allowed) throw forbidden('Only the line manager, the item assignee or HR can tick items');
      if (checked) run(this.db, `UPDATE onboarding_items SET checked=1, checked_by=?, checked_at=datetime('now') WHERE id=?`, u.id, item.id);
      else run(this.db, 'UPDATE onboarding_items SET checked=0, checked_by=NULL, checked_at=NULL WHERE id=?', item.id);
      const pr = this.progress(c.id);
      audit(this.db, ctx, { action: checked ? 'CHECKLIST_ITEM_CHECKED' : 'CHECKLIST_ITEM_UNCHECKED', entityType: 'onboarding_item', entityId: item.id, before: { checked: !!item.checked }, after: { checked, percent: pr.percent } });
      if (pr.percent === 100 && c.status !== 'COMPLETED') {
        run(this.db, `UPDATE onboarding_checklists SET status='COMPLETED', completed_at=datetime('now') WHERE id=?`, c.id);
        emit(this.db, 'ONBOARDING_COMPLETED', { checklistId: c.id, employeeId: c.employee_id });
        notify(this.db, c.created_by, `Onboarding complete: ${emp.full_name}`);
        audit(this.db, ctx, { action: 'CHECKLIST_COMPLETED', entityType: 'onboarding_checklist', entityId: c.id });
      } else if (pr.percent < 100 && c.status === 'COMPLETED') {
        run(this.db, `UPDATE onboarding_checklists SET status='IN_PROGRESS', completed_at=NULL WHERE id=?`, c.id);
      }
      return { itemId: item.id, checked, progress: pr, checklistStatus: pr.percent === 100 ? 'COMPLETED' : 'IN_PROGRESS' };
    });
  }

  @Get('me/onboarding') mine(@CurrentUser() u: AuthUser) { return u.employeeId ? all(this.db, 'SELECT * FROM onboarding_checklists WHERE employee_id=?', u.employeeId).map((c) => this.detail(c)) : []; }
}

@Module({ controllers: [OnboardingController] })
export class OnboardingModule {}
