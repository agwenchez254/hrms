import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { SCHEMA } from './schema';

export type DB = DatabaseSync;
type Param = string | number | null | bigint | Uint8Array;

export function openDb(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

const norm = (p: unknown[]): Param[] => p.map((v) => (v === undefined ? null : (v as Param)));
export const one = <T = any>(db: DB, sql: string, ...p: unknown[]): T | undefined =>
  db.prepare(sql).get(...norm(p)) as T | undefined;
export const all = <T = any>(db: DB, sql: string, ...p: unknown[]): T[] =>
  db.prepare(sql).all(...norm(p)) as T[];
export const run = (db: DB, sql: string, ...p: unknown[]) => {
  const r = db.prepare(sql).run(...norm(p));
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
};

const depth = new WeakMap<DB, number>();
/**
 * Write transaction. BEGIN IMMEDIATE takes the SQLite write lock up-front, so concurrent
 * batch/retry mutations are serialised (Postgres equivalent: SELECT ... FOR UPDATE on the batch/run row).
 */
export function tx<T>(db: DB, fn: () => T): T {
  const d = depth.get(db) ?? 0;
  if (d > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth.set(db, 1);
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    depth.set(db, 0);
  }
}
