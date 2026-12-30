import 'reflect-metadata';
import { createApp } from './app.module';
import { config } from './config';
import { openDb } from './db/connection';
import { seedBaseline } from './statutory/config';

const db = openDb(config.dbPath);
seedBaseline(db); // idempotent; demo data comes from `npm run seed`
const app = await createApp(db);
await app.listen(config.port, '0.0.0.0');
console.log(`HRMS API (NestJS + Fastify) on http://localhost:${config.port}  (db: ${config.dbPath})`);
