import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type Query = <T = any>(sql: string, params?: any[]) => Promise<T[]>;
interface Db { q: Query; tx<T>(fn: (q: Query) => Promise<T>): Promise<T>; close(): Promise<void> }

export const dataDir = () => path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || 'data');

// Даты отдаём строками ГГГГ-ММ-ДД, моменты времени — ISO-строками, числа — числами.
const ts = (v: string) => new Date(v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')).toISOString();

async function openPg(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  const types = { getTypeParser: (oid: number, f?: any) => (oid === 1082 ? (v: any) => v : oid === 1184 ? ts : oid === 20 ? Number : pg.types.getTypeParser(oid, f)) };
  const pool = new pg.Pool({ connectionString: url, max: 8, types: types as any });
  pool.on('error', (e) => console.error('База данных:', e.message));
  return {
    q: async (s, p) => (await pool.query(s, p)).rows as any,
    async tx(fn) {
      const c = await pool.connect();
      try {
        await c.query('begin');
        const r = await fn(async (s, p) => (await c.query(s, p)).rows as any);
        await c.query('commit');
        return r;
      } catch (e) {
        await c.query('rollback').catch(() => {});
        throw e;
      } finally { c.release(); }
    },
    close: () => pool.end(),
  };
}

/** Встроенную базу нельзя открывать двумя процессами сразу: файлы повредятся. */
function lockDir(dir: string) {
  const f = dir + '.lock', me = `${os.hostname()}:${process.pid}`;
  const [host, pid] = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split(':') : [];
  if (pid && host === os.hostname() && +pid !== process.pid) {
    let alive = true;
    try { process.kill(+pid, 0); } catch { alive = false; }
    if (alive) throw new Error(`Платформа уже запущена (процесс ${pid}). Закройте её и попробуйте снова. Если это не так, удалите файл ${f}`);
  }
  fs.writeFileSync(f, me);
}

async function openLite(dir: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dir !== 'memory://') { fs.mkdirSync(dir, { recursive: true }); lockDir(dir); }
  const db = await PGlite.create(dir, { parsers: { 1082: (v) => v, 1184: ts, 20: Number } });
  return {
    q: async (s, p) => (await db.query(s, p)).rows as any,
    tx: (fn) => db.transaction((t) => fn(async (s, p) => (await t.query(s, p)).rows as any)) as any,
    close: () => db.close(),
  };
}

async function migrate(db: Db) {
  await db.q('create table if not exists migrations (name text primary key, at timestamptz not null default now())');
  const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    await db.tx(async (q) => {
      await q('lock table migrations in exclusive mode');
      if ((await q('select 1 from migrations where name = $1', [f])).length) return;
      for (const s of fs.readFileSync(path.join(dir, f), 'utf8').split(/;\s*\n/)) if (s.replace(/--.*$/gm, '').trim()) await q(s);
      await q('insert into migrations (name) values ($1)', [f]);
    });
  }
}

const g = globalThis as unknown as { __smmDb?: Promise<Db> };
export function db(): Promise<Db> {
  return (g.__smmDb ??= (async () => {
    const url = process.env.DATABASE_URL;
    const d = url ? await openPg(url) : await openLite(process.env.PGLITE_DIR || path.join(dataDir(), 'db'));
    await migrate(d);
    return d;
  })().catch((e) => { g.__smmDb = undefined; throw e; }));
}
export const q: Query = async (s, p) => (await db()).q(s, p);
export const tx = async <T>(fn: (q: Query) => Promise<T>) => (await db()).tx(fn);
