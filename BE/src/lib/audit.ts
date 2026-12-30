import type { DB } from '../db/connection';
import { one, run } from '../db/connection';
import { sha256 } from './hash';

export interface Ctx { actorId: number | null; role: string | null; ip: string | null }
export const SYSTEM_CTX: Ctx = { actorId: null, role: 'SYSTEM', ip: null };

export interface AuditEntry {
  action: string; entityType: string; entityId?: string | number | null;
  reason?: string | null; before?: unknown; after?: unknown;
}

const digest = (prev: string | null, r: { ts: string; actor: unknown; role: unknown; action: string; et: string; eid: unknown; reason: unknown; before: unknown; after: unknown }) =>
  sha256([prev ?? '', r.ts, r.actor ?? '', r.role ?? '', r.action, r.et, r.eid ?? '', r.reason ?? '', r.before ?? '', r.after ?? ''].join('|'));

/** Append-only, hash-chained audit record. Call inside the same transaction as the mutation. */
export function audit(db: DB, ctx: Ctx, e: AuditEntry) {
  const prev = one<{ hash: string }>(db, 'SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1')?.hash ?? null;
  const ts = new Date().toISOString();
  const before = e.before === undefined ? null : JSON.stringify(e.before);
  const after = e.after === undefined ? null : JSON.stringify(e.after);
  const eid = e.entityId == null ? null : String(e.entityId);
  const hash = digest(prev, { ts, actor: ctx.actorId, role: ctx.role, action: e.action, et: e.entityType, eid, reason: e.reason, before, after });
  run(db, `INSERT INTO audit_log(ts,actor_id,actor_role,ip,action,entity_type,entity_id,reason,before_json,after_json,prev_hash,hash)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
    ts, ctx.actorId, ctx.role, ctx.ip, e.action, e.entityType, eid, e.reason ?? null, before, after, prev, hash);
}

/** Recompute the chain; returns id of the first broken row, or null if intact. */
export function verifyAuditChain(db: DB): number | null {
  const rows = db.prepare('SELECT * FROM audit_log ORDER BY id').all() as any[];
  let prev: string | null = null;
  for (const r of rows) {
    const h = digest(prev, { ts: r.ts, actor: r.actor_id, role: r.actor_role, action: r.action, et: r.entity_type, eid: r.entity_id, reason: r.reason, before: r.before_json, after: r.after_json });
    if (h !== r.hash || r.prev_hash !== prev) return r.id;
    prev = r.hash;
  }
  return null;
}
