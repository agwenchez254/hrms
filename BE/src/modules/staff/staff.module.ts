import { Body, Controller, Get, Module, Param, Post, Put } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { DB } from '../../db/connection';
import { all, one, run, tx } from '../../db/connection';
import { audit, type Ctx as C } from '../../lib/audit';
import type { AuthUser } from '../../lib/auth';
import { forbidden, notFound } from '../../lib/errors';
import { can } from '../../lib/rbac';
import { Ctx, CurrentUser, id, InjectDb, Ok, Perms } from '../../nest/core';

const COLS = 'id,user_id,staff_no,full_name,national_id,kra_pin,nssf_no,shif_no,email,phone,department,job_title,manager_id,start_date,end_date,status,bank_name,bank_branch,account_no,mpesa_phone,final_pay_cleared';
const SAFE = 'id,staff_no,full_name,email,phone,department,job_title,manager_id,start_date,status';

/** Visibility: staff:read => all; LINE_MANAGER => direct reports (+self); everyone else => self only. */
export function canSeeEmployee(db: DB, user: AuthUser, empId: number) {
  if (can(user.role, 'staff:read') || user.employeeId === empId) return true;
  if (user.role === 'LINE_MANAGER' && user.employeeId) return !!one(db, 'SELECT 1 FROM employees WHERE id=? AND manager_id=?', empId, user.employeeId);
  return false;
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const empSchema = z.object({
  staffNo: z.string().min(1), fullName: z.string().min(2), nationalId: z.string().optional(), kraPin: z.string().optional(), nssfNo: z.string().optional(), shifNo: z.string().optional(),
  email: z.string().email().optional(), phone: z.string().optional(), department: z.string().optional(), jobTitle: z.string().optional(), managerId: z.number().int().nullable().optional(),
  startDate: date, status: z.enum(['ONBOARDING', 'ACTIVE']).default('ONBOARDING'),
  bankName: z.string().optional(), bankBranch: z.string().optional(), accountNo: z.string().optional(), mpesaPhone: z.string().optional(),
  login: z.object({ password: z.string().min(8), role: z.enum(['EMPLOYEE', 'LINE_MANAGER']).default('EMPLOYEE') }).optional(),
});
const COLMAP: Record<string, string> = { fullName: 'full_name', nationalId: 'national_id', kraPin: 'kra_pin', nssfNo: 'nssf_no', shifNo: 'shif_no', email: 'email', phone: 'phone', department: 'department',
  jobTitle: 'job_title', managerId: 'manager_id', startDate: 'start_date', status: 'status', bankName: 'bank_name', bankBranch: 'bank_branch', accountNo: 'account_no', mpesaPhone: 'mpesa_phone' };

@Controller()
class StaffController {
  constructor(@InjectDb() private db: DB) {}

  @Get('employees')
  list(@CurrentUser() u: AuthUser) {
    if (can(u.role, 'staff:read')) return all(this.db, `SELECT ${COLS} FROM employees ORDER BY staff_no`);
    if (u.role === 'LINE_MANAGER' && u.employeeId) return all(this.db, `SELECT ${SAFE} FROM employees WHERE manager_id=? OR id=? ORDER BY staff_no`, u.employeeId, u.employeeId);
    if (u.employeeId) return all(this.db, `SELECT ${SAFE} FROM employees WHERE id=?`, u.employeeId);
    return [];
  }

  @Get('employees/:id')
  get(@Param('id') pid: string, @CurrentUser() u: AuthUser) {
    const eid = id(pid);
    if (!canSeeEmployee(this.db, u, eid)) throw forbidden('Not allowed to view this employee');
    const e = one(this.db, `SELECT ${can(u.role, 'staff:read') || u.employeeId === eid ? COLS : SAFE} FROM employees WHERE id=?`, eid);
    if (!e) throw notFound('Employee');
    return e;
  }

  @Perms('staff:write') @Post('employees')
  create(@Body() body: unknown, @Ctx() ctx: C) {
    const b = empSchema.parse(body);
    return tx(this.db, () => {
      let userId: number | null = null;
      if (b.login) {
        if (!b.email) throw forbidden('email required to create a login');
        userId = run(this.db, 'INSERT INTO users(email,password_hash,full_name,role) VALUES(?,?,?,?)', b.email.toLowerCase(), bcrypt.hashSync(b.login.password, 10), b.fullName, b.login.role).id;
      }
      const { id: eid } = run(this.db, `INSERT INTO employees(user_id,staff_no,full_name,national_id,kra_pin,nssf_no,shif_no,email,phone,department,job_title,manager_id,start_date,status,bank_name,bank_branch,account_no,mpesa_phone)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, userId, b.staffNo, b.fullName, b.nationalId, b.kraPin, b.nssfNo, b.shifNo, b.email, b.phone, b.department, b.jobTitle, b.managerId, b.startDate, b.status, b.bankName, b.bankBranch, b.accountNo, b.mpesaPhone);
      audit(this.db, ctx, { action: 'EMPLOYEE_CREATED', entityType: 'employee', entityId: eid, after: { staffNo: b.staffNo, fullName: b.fullName, managerId: b.managerId } });
      return { id: eid };
    });
  }

  @Perms('staff:write') @Ok() @Put('employees/:id')
  update(@Param('id') pid: string, @Body() body: unknown, @Ctx() ctx: C) {
    const b = empSchema.partial().omit({ login: true, staffNo: true }).extend({ reason: z.string().min(5) }).parse(body), eid = id(pid);
    tx(this.db, () => {
      const before = one<any>(this.db, 'SELECT * FROM employees WHERE id=?', eid);
      if (!before) throw notFound('Employee');
      const sets: string[] = [], vals: unknown[] = [], changed: Record<string, unknown> = {};
      for (const [k, col] of Object.entries(COLMAP)) if ((b as any)[k] !== undefined) { sets.push(`${col}=?`); vals.push((b as any)[k]); changed[col] = { from: before[col], to: (b as any)[k] }; }
      if (!sets.length) return;
      run(this.db, `UPDATE employees SET ${sets.join(',')} WHERE id=?`, ...vals, eid);
      audit(this.db, ctx, { action: 'EMPLOYEE_UPDATED', entityType: 'employee', entityId: eid, reason: b.reason, after: changed });
    });
    return { ok: true };
  }

  // ---- Contracts & allowance structures (effective-dated; the previous open contract is closed automatically)
  @Perms('staff:read') @Get('employees/:id/contracts')
  contracts(@Param('id') pid: string) {
    return all<any>(this.db, 'SELECT * FROM contracts WHERE employee_id=? ORDER BY effective_from DESC', id(pid))
      .map((c) => ({ ...c, allowances: all(this.db, 'SELECT * FROM contract_allowances WHERE contract_id=?', c.id) }));
  }

  @Perms('contract:write') @Post('employees/:id/contracts')
  addContract(@Param('id') pid: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({
      effectiveFrom: date, basicCents: z.number().int().positive(), payProfile: z.enum(['WITH_ALLOWANCES', 'WITHOUT_ALLOWANCES']),
      insurancePremiumCents: z.number().int().nonnegative().default(0), mortgageInterestCents: z.number().int().nonnegative().default(0), reason: z.string().min(5),
      allowances: z.array(z.object({ name: z.string(), kind: z.enum(['CASH', 'BENEFIT_IN_KIND', 'REIMBURSEMENT', 'PER_DIEM']), amountCents: z.number().int().nonnegative(), taxable: z.boolean().default(true), pensionable: z.boolean().default(false) })).default([]),
    }).parse(body), eid = id(pid);
    return tx(this.db, () => {
      if (!one(this.db, 'SELECT 1 FROM employees WHERE id=?', eid)) throw notFound('Employee');
      const open = one<any>(this.db, 'SELECT * FROM contracts WHERE employee_id=? AND effective_to IS NULL', eid);
      if (open) run(this.db, 'UPDATE contracts SET effective_to=? WHERE id=?', new Date(Date.parse(b.effectiveFrom) - 86_400_000).toISOString().slice(0, 10), open.id);
      const { id: cid } = run(this.db, 'INSERT INTO contracts(employee_id,effective_from,basic_cents,pay_profile,insurance_premium_cents,mortgage_interest_cents,created_by) VALUES(?,?,?,?,?,?,?)',
        eid, b.effectiveFrom, b.basicCents, b.payProfile, b.insurancePremiumCents, b.mortgageInterestCents, u.id);
      for (const a of b.allowances) run(this.db, 'INSERT INTO contract_allowances(contract_id,name,kind,amount_cents,taxable,pensionable) VALUES(?,?,?,?,?,?)', cid, a.name, a.kind, a.amountCents, a.taxable ? 1 : 0, a.pensionable ? 1 : 0);
      audit(this.db, ctx, { action: 'CONTRACT_CREATED', entityType: 'contract', entityId: cid, reason: b.reason, before: open ? { previousContract: open.id } : undefined, after: { employeeId: eid, basicCents: b.basicCents, payProfile: b.payProfile, allowances: b.allowances.length } });
      return { id: cid };
    });
  }
}

@Module({ controllers: [StaffController] })
export class StaffModule {}
