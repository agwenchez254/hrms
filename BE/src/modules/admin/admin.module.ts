import { Body, Controller, Get, Module, Param, Post, Put, Query } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { DB } from '../../db/connection';
import { all, one, run, tx } from '../../db/connection';
import { audit, verifyAuditChain, type Ctx as C } from '../../lib/audit';
import type { AuthUser } from '../../lib/auth';
import { conflict, forbidden, notFound } from '../../lib/errors';
import { ROLES, ROLE_PERMISSIONS } from '../../lib/rbac';
import { Ctx, CurrentUser, id, InjectDb, Ok, Perms } from '../../nest/core';
import { CONFIG_KEYS, listConfig } from '../../statutory/config';

const isAdminRole = (r: string) => ['SUPER_ADMIN', 'SYSTEM_ADMIN'].includes(r);

@Controller()
class AdminController {
  constructor(@InjectDb() private db: DB) {}

  @Perms('admin:users') @Get('admin/users')
  users() { return all(this.db, 'SELECT id,email,full_name,role,active,created_at FROM users ORDER BY id'); }

  @Perms('admin:users') @Post('admin/users')
  createUser(@Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ email: z.string().email(), fullName: z.string().min(2), role: z.enum(ROLES), password: z.string().min(8) }).parse(body);
    if (isAdminRole(b.role) && u.role !== 'SUPER_ADMIN') throw forbidden('Only SUPER_ADMIN can create admins');
    return tx(this.db, () => {
      const { id: uid } = run(this.db, 'INSERT INTO users(email,password_hash,full_name,role) VALUES(?,?,?,?)', b.email.toLowerCase(), bcrypt.hashSync(b.password, 10), b.fullName, b.role);
      audit(this.db, ctx, { action: 'USER_CREATED', entityType: 'user', entityId: uid, after: { email: b.email, role: b.role } });
      return { id: uid };
    });
  }

  @Perms('admin:role-assign') @Ok() @Put('admin/users/:id/role')
  assignRole(@Param('id') pid: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ role: z.enum(ROLES), reason: z.string().min(5) }).parse(body), uid = id(pid);
    if (uid === u.id) throw forbidden('You cannot change your own role', 'SELF_APPROVAL_BLOCKED');
    if (isAdminRole(b.role) && u.role !== 'SUPER_ADMIN') throw forbidden('Only SUPER_ADMIN can grant admin roles');
    tx(this.db, () => {
      const t = one<any>(this.db, 'SELECT * FROM users WHERE id=?', uid);
      if (!t) throw notFound('User');
      run(this.db, 'UPDATE users SET role=? WHERE id=?', b.role, uid);
      audit(this.db, ctx, { action: 'ROLE_ASSIGNED', entityType: 'user', entityId: uid, reason: b.reason, before: { role: t.role }, after: { role: b.role } });
    });
    return { ok: true };
  }

  @Perms('admin:users') @Ok() @Put('admin/users/:id/active')
  setActive(@Param('id') pid: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ active: z.boolean(), reason: z.string().min(5) }).parse(body), uid = id(pid);
    if (uid === u.id) throw forbidden('You cannot deactivate yourself');
    tx(this.db, () => {
      run(this.db, 'UPDATE users SET active=? WHERE id=?', b.active ? 1 : 0, uid);
      audit(this.db, ctx, { action: b.active ? 'USER_ACTIVATED' : 'USER_DEACTIVATED', entityType: 'user', entityId: uid, reason: b.reason });
    });
    return { ok: true };
  }

  @Perms('admin:users', 'audit:read') @Get('admin/rbac-matrix') matrix() { return ROLE_PERMISSIONS; }

  // ---- Statutory configuration: versioned, effective-dated, maker-checker
  @Perms('config:read') @Get('config/statutory') config() { return listConfig(this.db); }

  @Perms('admin:config:write') @Post('admin/config/statutory')
  propose(@Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ key: z.enum(CONFIG_KEYS as [string, ...string[]]), effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), value: z.record(z.any()), sourceNote: z.string().optional(), reason: z.string().min(5) }).parse(body);
    return tx(this.db, () => {
      if (one(this.db, `SELECT 1 FROM statutory_config WHERE key=? AND effective_from=? AND status<>'REJECTED'`, b.key, b.effectiveFrom)) throw conflict('CONFIG_EXISTS', 'A version already exists for that key and effective date');
      const { id: cid } = run(this.db, `INSERT INTO statutory_config(key,effective_from,value_json,status,source_note,reason,created_by) VALUES(?,?,?,'PENDING',?,?,?)`,
        b.key, b.effectiveFrom, JSON.stringify(b.value), b.sourceNote ?? null, b.reason, u.id);
      audit(this.db, ctx, { action: 'STATUTORY_CONFIG_PROPOSED', entityType: 'statutory_config', entityId: cid, reason: b.reason, after: b });
      return { id: cid };
    });
  }

  @Perms('admin:config:approve') @Ok() @Post('admin/config/statutory/:id/decision')
  decide(@Param('id') pid: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Ctx() ctx: C) {
    const b = z.object({ approve: z.boolean(), reason: z.string().min(5) }).parse(body);
    tx(this.db, () => {
      const c = one<any>(this.db, 'SELECT * FROM statutory_config WHERE id=?', id(pid));
      if (!c) throw notFound('Config version');
      if (c.status !== 'PENDING') throw conflict('BAD_STATE', 'Already decided');
      if (c.created_by === u.id) throw forbidden('Maker-checker: you cannot approve your own change', 'SELF_APPROVAL_BLOCKED');
      run(this.db, 'UPDATE statutory_config SET status=?, approved_by=? WHERE id=?', b.approve ? 'ACTIVE' : 'REJECTED', u.id, c.id);
      audit(this.db, ctx, { action: b.approve ? 'STATUTORY_CONFIG_APPROVED' : 'STATUTORY_CONFIG_REJECTED', entityType: 'statutory_config', entityId: c.id, reason: b.reason });
    });
    return { ok: true };
  }

  // ---- Audit log (read-only)
  @Perms('audit:read') @Get('audit')
  auditLog(@Query() query: unknown) {
    const q = z.object({ entityType: z.string().optional(), entityId: z.string().optional(), actorId: z.coerce.number().optional(), limit: z.coerce.number().max(500).default(100) }).parse(query);
    const where: string[] = [], p: unknown[] = [];
    if (q.entityType) { where.push('entity_type=?'); p.push(q.entityType); }
    if (q.entityId) { where.push('entity_id=?'); p.push(q.entityId); }
    if (q.actorId) { where.push('actor_id=?'); p.push(q.actorId); }
    return all(this.db, `SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`, ...p, q.limit);
  }
  @Perms('audit:read') @Get('audit/verify') verify() { const b = verifyAuditChain(this.db); return { intact: b === null, firstBrokenId: b }; }
}

@Module({ controllers: [AdminController] })
export class AdminModule {}
