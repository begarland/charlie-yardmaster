import pg from 'pg';
import { SCHEMA, SCHEMA_VERSION } from './schema.js';
import { seed } from './seed.js';

const url = process.env.DATABASE_URL;
const local = !url || /localhost|127\.0\.0\.1/.test(url);
const pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 3 });

let ready = null;
// Creates the tables (and the starting cities and cars) the first time a server talks to a new database.
async function prepare() {
  await pool.query('create table if not exists meta (key text primary key, value text not null)');
  const row = (await pool.query(`select value from meta where key = 'schema'`)).rows[0];
  if (Number(row?.value) === SCHEMA_VERSION) return;
  await pool.query(SCHEMA);
  await seed(pool);
  await pool.query(`insert into meta (key, value) values ('schema', $1) on conflict (key) do update set value = excluded.value`, [String(SCHEMA_VERSION)]);
}
const ensure = () => (ready ||= prepare().catch(err => { ready = null; throw err; }));

export async function q(text, params) { await ensure(); return (await pool.query(text, params)).rows; }
export async function one(text, params) { return (await q(text, params))[0] || null; }
