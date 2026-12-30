import { Body, Controller, Get, Module, Post, Req } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { DB } from '../../db/connection';
import { all, one, run } from '../../db/connection';
import { audit } from '../../lib/audit';
import { signToken, type AuthUser } from '../../lib/auth';
import { unauthorized } from '../../lib/errors';
import { permissionsOf } from '../../lib/rbac';
import { CurrentUser, InjectDb, Ok, Public } from '../../nest/core';

@Controller()
class AuthController {
  constructor(@InjectDb() private db: DB) {}

  @Public() @Ok() @Post('auth/login')
  login(@Body() body: unknown, @Req() req: any) {
    const { email, password } = z.object({ email: z.string().email(), password: z.string() }).parse(body);
    const u = one<any>(this.db, 'SELECT * FROM users WHERE email=?', email.toLowerCase());
    const ok = !!u && !!u.active && bcrypt.compareSync(password, u.password_hash);
    audit(this.db, { actorId: u?.id ?? null, role: u?.role ?? null, ip: req.ip ?? null }, { action: ok ? 'LOGIN_OK' : 'LOGIN_FAILED', entityType: 'user', entityId: u?.id ?? email });
    if (!ok) throw unauthorized('Invalid credentials');
    return { token: signToken(u), user: { id: u.id, email: u.email, fullName: u.full_name, role: u.role, permissions: permissionsOf(u.role) } };
  }

  @Get('auth/me') me(@CurrentUser() u: AuthUser) { return { ...u, permissions: permissionsOf(u.role) }; }
  @Get('me/notifications') notifications(@CurrentUser() u: AuthUser) { return all(this.db, 'SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50', u.id); }
  @Ok() @Post('me/notifications/read') read(@CurrentUser() u: AuthUser) { run(this.db, 'UPDATE notifications SET read=1 WHERE user_id=?', u.id); return { ok: true }; }
}

@Module({ controllers: [AuthController] })
export class AuthModule {}
