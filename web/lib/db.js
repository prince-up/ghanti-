import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS } from './schema.js';

// With DATABASE_URL set, the app uses that Postgres server. Without it, it runs
// Postgres inside this program (PGlite) and keeps the data in web/.data.
async function open() {
  let begin;
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    pool.on('error', (e) => console.error('database connection lost:', e.message));
    begin = async (fn) => {
      const c = await pool.connect();
      let broken;
      try {
        await c.query('BEGIN');
        const out = await fn({ query: (q, v) => c.query(q, v), script: (q) => c.query(q) });
        await c.query('COMMIT');
        return out;
      } catch (e) {
        await c.query('ROLLBACK').catch((r) => (broken = r));
        throw e;
      } finally {
        c.release(broken);
      }
    };
    begin.close = () => pool.end();
  } else {
    if (process.env.VERCEL) throw new Error('Set DATABASE_URL: files on this server do not last.');
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = process.env.GHANTI_DATA || path.join(process.cwd(), '.data', 'db');
    if (dir !== 'memory://') fs.mkdirSync(dir, { recursive: true });
    const db = await PGlite.create(dir);
    begin = (fn) => db.transaction((t) => fn({ query: (q, v) => t.query(q, v), script: (q) => t.exec(q) }));
    begin.close = () => db.close();
  }
  await begin(async (t) => {
    await t.query('SELECT pg_advisory_xact_lock(727001)');
    await t.query('CREATE TABLE IF NOT EXISTS migrations (n integer PRIMARY KEY)');
    const done = (await t.query('SELECT count(*)::int AS n FROM migrations')).rows[0].n;
    for (let n = done; n < MIGRATIONS.length; n++) {
      await t.script(MIGRATIONS[n]);
      await t.query('INSERT INTO migrations VALUES ($1)', [n]);
    }
  });
  return begin;
}

function database() {
  globalThis.ghantiDb ??= open().catch((e) => {
    globalThis.ghantiDb = undefined;
    throw e;
  });
  return globalThis.ghantiDb;
}

const wrap = (t) => {
  const rows = async (q, ...v) => (await t.query(q, v)).rows;
  return { rows, one: async (q, ...v) => (await rows(q, ...v))[0] };
};

// Sees every school. Only for signing in, first setup and the owner's totals.
export const asSystem = async (fn) => (await database())((t) => fn(wrap(t)));

// Sees one school. The database hides all other rows, whatever the query says.
export const asSchool = async (school, fn) =>
  (await database())(async (t) => {
    await t.query(`SELECT set_config('app.school', $1, true)`, [String(school)]);
    await t.query('SET LOCAL ROLE ghanti_school');
    return fn(wrap(t));
  });

export const closeDb = async () => {
  if (globalThis.ghantiDb) (await globalThis.ghantiDb).close();
  globalThis.ghantiDb = undefined;
};
