import type { DB } from '../db/connection';
import { run } from '../db/connection';

/** Transactional outbox: a worker/webhook dispatcher would drain domain_events. */
export const emit = (db: DB, type: string, payload: unknown) =>
  run(db, 'INSERT INTO domain_events(type,payload_json) VALUES(?,?)', type, JSON.stringify(payload));

export const notify = (db: DB, userId: number | null | undefined, title: string, body?: string) => {
  if (userId) run(db, 'INSERT INTO notifications(user_id,title,body) VALUES(?,?,?)', userId, title, body ?? null);
};
