import request from 'supertest';
import 'reflect-metadata';
import { createApp } from '../src/app.module';
import { openDb, type DB } from '../src/db/connection';
import { DEMO_PASSWORD, seedDemo } from '../src/db/seed';

export async function setup() {
  const db: DB = openDb(':memory:');
  const seed = seedDemo(db);
  const nest = await createApp(db);
  const app = nest.getHttpServer();
  const tokens: Record<string, string> = {};
  async function as(email: string) {
    if (!tokens[email]) {
      const r = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
      if (r.status !== 200) throw new Error('login failed ' + email + ' ' + r.status);
      tokens[email] = r.body.token;
    }
    const t = tokens[email];
    const h = (rq: request.Test) => rq.set('Authorization', `Bearer ${t}`);
    return {
      get: (u: string) => h(request(app).get('/api' + u)),
      post: (u: string, b: unknown = {}, idem?: string) => { const q = h(request(app).post('/api' + u)); if (idem) q.set('Idempotency-Key', idem); return q.send(b as object); },
      put: (u: string, b: unknown = {}) => h(request(app).put('/api' + u)).send(b as object),
      patch: (u: string, b: unknown = {}) => h(request(app).patch('/api' + u)).send(b as object),
    };
  }
  return { db, app, seed, as };
}
export type Harness = Awaited<ReturnType<typeof setup>>;
export const EMAIL = { prep: 'preparer@demo.ke', chk: 'checker@demo.ke', apr: 'approver@demo.ke', hrm: 'hrm@demo.ke', hro: 'hro@demo.ke', lm: 'linemanager@demo.ke',
  alice: 'alice@demo.ke', brian: 'brian@demo.ke', aud: 'auditor@demo.ke', sa: 'superadmin@demo.ke', sys: 'sysadmin@demo.ke' };

/** Drives a run all the way to SENT_TO_BANK_AWAITING_DISBURSEMENT. */
export async function runToSent(h: Harness, period = '2026-12') {
  const prep = await h.as(EMAIL.prep), chk = await h.as(EMAIL.chk), apr = await h.as(EMAIL.apr);
  const run = (await prep.post('/payroll/runs', { period })).body;
  await prep.post(`/payroll/runs/${run.id}/compute`);
  await prep.post(`/payroll/runs/${run.id}/lock`);
  const batch = (await prep.post(`/payroll/runs/${run.id}/bank-file`, { format: 'CSV' })).body;
  await prep.post(`/payroll/batches/${batch.id}/submit`);
  await chk.post(`/payroll/batches/${batch.id}/sign`);
  await apr.post(`/payroll/batches/${batch.id}/sign`);
  const sent = await chk.post(`/payroll/batches/${batch.id}/dispatch`);
  return { runId: run.id as number, batchId: batch.id as number, sent };
}
