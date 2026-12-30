import jwt from 'jsonwebtoken';
import { config } from '../config';
import type { DB } from '../db/connection';
import { one } from '../db/connection';
import { unauthorized } from './errors';
import type { Ctx } from './audit';

export interface AuthUser { id: number; role: string; email: string; fullName: string; employeeId: number | null }

export const signToken = (u: { id: number; role: string }) =>
  jwt.sign({ sub: String(u.id), role: u.role }, config.jwtSecret, { expiresIn: config.jwtTtl as any });

/** Resolves the bearer token to a user. Role is re-read from the DB on every request so changes/deactivation apply immediately. */
export function resolveUser(db: DB, header: string | undefined): AuthUser {
  if (!header?.startsWith('Bearer ')) throw unauthorized();
  let sub: number;
  try { sub = Number((jwt.verify(header.slice(7), config.jwtSecret) as { sub: string }).sub); } catch { throw unauthorized('Invalid or expired token'); }
  const u = one<any>(db, `SELECT u.id,u.email,u.full_name,u.role,u.active,e.id AS employee_id FROM users u
                          LEFT JOIN employees e ON e.user_id=u.id WHERE u.id=?`, sub);
  if (!u || !u.active) throw unauthorized('Account disabled');
  return { id: u.id, role: u.role, email: u.email, fullName: u.full_name, employeeId: u.employee_id ?? null };
}

export const ctxOf = (req: { user?: AuthUser; ip?: string }): Ctx => ({ actorId: req.user?.id ?? null, role: req.user?.role ?? null, ip: req.ip ?? null });
