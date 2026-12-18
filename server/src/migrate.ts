// Creates or updates the database schema from db/init.sql.
// Safe to run any number of times (everything in it is IF NOT EXISTS).
//
//   npm run db:migrate                         (uses DATABASE_URL from .env)
//   DATABASE_URL=postgres://... npm run db:migrate   (e.g. a hosted Neon database)

import { readFile } from 'node:fs/promises';
import { pool } from './db.js';

const sql = await readFile(new URL('../db/init.sql', import.meta.url), 'utf8');
const host = new URL(process.env.DATABASE_URL ?? 'postgres://localhost').hostname;

try {
  await pool.query(sql);
  console.log(`Schema is up to date on ${host}.`);
} catch (err) {
  console.error(`Migration failed on ${host}:`, err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
