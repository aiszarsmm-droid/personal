import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { dataDir, q } from './db';
import { purgeTrash, rollRepeats } from './data';
import { syncIntegration } from './sheets';
import { runAgent } from './agent';
import { needsSetup, setupCode } from './auth';

const g = globalThis as unknown as { __smmJobs?: boolean };

export async function tick() {
  const due = await q(`select id, kind from integrations where status = 'on' and ((kind = 'google_sheet' and coalesce(last_sync_at, 'epoch') < now() - interval '9 minutes 50 seconds')
    or (kind in ('telegram','vk') and coalesce(last_sync_at, 'epoch') < now() - interval '2 hours'))`);
  for (const i of due) await (i.kind === 'google_sheet' ? syncIntegration(i.id) : runAgent(i.id)).catch(() => {}); // причина уже записана в карточку интеграции
}
/** Полная копия базы в один сжатый файл. Хранится 30 дней, восстановление: npm run restore. */
export async function backup() {
  const dir = path.join(dataDir(), 'backups'), day = new Date().toISOString().slice(0, 10), file = path.join(dir, `${day}.json.gz`);
  if (fs.existsSync(file)) return;
  fs.mkdirSync(dir, { recursive: true });
  const tables = await q("select tablename from pg_tables where schemaname = 'public' order by 1"), out: Record<string, any[]> = {};
  for (const { tablename: t } of tables) if (t !== 'sessions' && t !== 'user_tokens') out[t] = (await q(`select row_to_json(x)::text as r from ${t} x`)).map((r) => JSON.parse(r.r));
  fs.writeFileSync(file + '.tmp', zlib.gzipSync(JSON.stringify(out)), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
  for (const f of fs.readdirSync(dir)) if (/^\d{4}-\d\d-\d\d\.json\.gz$/.test(f) && f.slice(0, 10) < new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)) fs.unlinkSync(path.join(dir, f));
}
async function daily() {
  await backup();
  await purgeTrash();
  await q("delete from sync_log where created_at < now() - interval '30 days'");
  for (const w of await q('select id from workspaces')) await rollRepeats(w.id);
}
export async function startJobs() {
  if (g.__smmJobs) return;
  g.__smmJobs = true;
  if (await needsSetup()) console.log(`\n  Первый запуск. Откройте адрес платформы и введите код: ${await setupCode()}\n`);
  let busy = false, hour = -1;
  const loop = async () => {
    if (busy) return;
    busy = true;
    try {
      const h = Math.floor(Date.now() / 36e5);
      if (h !== hour) { hour = h; await daily(); }
      await tick();
    } catch (e: any) { console.error('Фоновая задача:', e.message); } finally { busy = false; }
  };
  setInterval(loop, 60e3).unref();
  setTimeout(loop, 3000).unref();
}
