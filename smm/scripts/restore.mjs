// Восстановление базы из ежедневной копии. Работает только с пустой базой, поэтому ничего не затирает.
// npm run restore -- data/backups/2027-01-10.json.gz
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const file = process.argv[2];
if (!file) { console.error('Укажите файл копии: npm run restore -- data/backups/ДАТА.json.gz'); process.exit(1); }
const dump = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString());
let q, close;
if (process.env.DATABASE_URL) {
  const { default: pg } = await import('pg');
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  q = async (s, p) => (await c.query(s, p)).rows; close = () => c.end();
} else {
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = path.join(path.resolve(process.env.DATA_DIR || 'data'), 'db');
  fs.mkdirSync(dir, { recursive: true });
  const c = await PGlite.create(dir);
  q = async (s, p) => (await c.query(s, p)).rows; close = () => c.close();
}
try {
  if ((await q("select 1 from pg_tables where schemaname='public' and tablename='users'")).length && (await q('select 1 from users limit 1')).length) throw new Error('В базе уже есть пользователи. Восстановление делается только в пустую базу.');
  await q('begin');
  await q('create table if not exists migrations (name text primary key, at timestamptz not null default now())');
  const done = new Set((await q('select name from migrations')).map((r) => r.name));
  for (const { name } of dump.migrations) if (!done.has(name)) for (const s of fs.readFileSync(path.join('migrations', name), 'utf8').split(/;\s*\n/)) if (s.replace(/--.*$/gm, '').trim()) await q(s);
  await q('delete from migrations'); await q('delete from app_settings');
  const first = ['workspaces', 'users', 'integrations', 'field_mappings'];
  for (const t of [...first, ...Object.keys(dump).filter((x) => !first.includes(x))]) {
    for (const row of dump[t] || []) await q(`insert into ${t} select * from json_populate_record(null::${t}, $1)`, [JSON.stringify(row)]);
    console.log(`${t}: ${(dump[t] || []).length}`);
  }
  for (const t of ['audit_log', 'sync_log']) await q(`select setval(pg_get_serial_sequence('${t}', 'id'), coalesce((select max(id) from ${t}), 0) + 1)`);
  await q('commit');
  console.log('Готово');
} catch (e) { console.error('Не получилось:', e.message); process.exitCode = 1; await q('rollback').catch(() => {}); } finally { await close(); }
