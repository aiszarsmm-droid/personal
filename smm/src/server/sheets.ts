import crypto from 'node:crypto';
import { q, tx, type Query } from './db';
import { decrypt, newId } from './crypto';
import { HttpError } from './auth';
import { equal, genId, loadDataset, Writer } from './data';
import { renderCell, Resolver, rowGetter } from './import';
import { columnsFor } from '@/shared/columns';
import { def, InputError, type EntityName, type Rec } from '@/shared/entities';

const API = () => process.env.GOOGLE_API_BASE || 'https://sheets.googleapis.com';
const TOKEN = () => process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const tokens = new Map<string, { t: string; exp: number }>();

export interface ServiceAccount { client_email: string; private_key: string }
export function parseAccount(s: string): ServiceAccount {
  try { const j = JSON.parse(s); if (j.client_email && j.private_key) return j; } catch { /* ниже понятная ошибка */ }
  throw new HttpError(400, 'Это не ключ сервисного аккаунта Google. Нужен файл JSON с полями client_email и private_key.');
}
async function accessToken(a: ServiceAccount) {
  const c = tokens.get(a.client_email);
  if (c && c.exp > Date.now()) return c.t;
  const now = Math.floor(Date.now() / 1000), b = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
  const head = `${b({ alg: 'RS256', typ: 'JWT' })}.${b({ iss: a.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  let sig: string;
  try { sig = crypto.sign('RSA-SHA256', Buffer.from(head), a.private_key).toString('base64url'); } catch { throw new HttpError(400, 'Ключ Google повреждён. Скачайте файл JSON заново.'); }
  const r = await fetch(TOKEN(), { method: 'POST', signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${sig}` }) }).catch(() => null);
  if (!r) throw new HttpError(502, 'Google сейчас недоступен');
  const j: any = await r.json().catch(() => ({}));
  if (!j.access_token) throw new HttpError(400, 'Google не принял ключ. Проверьте, что сервисный аккаунт не удалён.');
  tokens.set(a.client_email, { t: j.access_token, exp: Date.now() + 50 * 60e3 });
  return j.access_token as string;
}
async function call(a: ServiceAccount, path: string, method = 'GET', body?: unknown): Promise<any> {
  const t = await accessToken(a);
  const r = await fetch(API() + path, { method, signal: AbortSignal.timeout(30000), headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  if (!r) throw new HttpError(502, 'Google сейчас недоступен. Платформа работает, правки уйдут в таблицу позже.');
  if (r.ok) return r.json();
  if (r.status === 403) throw new HttpError(400, `Нет доступа к таблице. Откройте в ней «Настройки доступа» и добавьте ${a.client_email}`);
  if (r.status === 404) throw new HttpError(400, 'Таблица не найдена. Проверьте ссылку.');
  if (r.status === 429) throw new HttpError(502, 'Google просит подождать: слишком много запросов. Повторим при следующем обновлении.');
  throw new HttpError(502, `Google ответил ошибкой ${r.status}`);
}
export const spreadsheetId = (url: string) => {
  const m = url.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/) || url.match(/^([A-Za-z0-9_-]{20,})$/);
  if (!m) throw new HttpError(400, 'Нужна ссылка на Google-таблицу вида https://docs.google.com/spreadsheets/d/…');
  return m[1];
};
const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
export async function readSheets(a: ServiceAccount, id: string, names?: string[]) {
  const meta = await call(a, `/v4/spreadsheets/${id}?fields=properties.title,sheets.properties(title,sheetId)`);
  const all: { title: string; sheetId: number }[] = (meta.sheets || []).map((s: any) => s.properties);
  const want = names ? all.filter((s) => names.includes(s.title)) : all.slice(0, 30);
  if (!want.length) return { title: meta.properties?.title || 'Таблица', sheets: [], all };
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER' });
  for (const s of want) p.append('ranges', quote(s.title));
  const v = await call(a, `/v4/spreadsheets/${id}/values:batchGet?${p}`);
  return { title: meta.properties?.title || 'Таблица', all, sheets: want.map((s, i) => ({ name: s.title, rows: (v.valueRanges?.[i]?.values || []) as any[][] })) };
}
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

/** Ключ Google: свой у интеграции или общий для всей платформы. */
export async function account(ws: string, integ?: any): Promise<ServiceAccount> {
  const s = integ?.secret || (await q("select secret from integrations where workspace_id = $1 and kind = 'google_key'", [ws]))[0]?.secret;
  if (s) return parseAccount(decrypt(s));
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) return parseAccount(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  throw new HttpError(400, 'Сначала добавьте ключ Google в разделе «Интеграции»');
}

const running = new Set<string>();
export async function syncIntegration(id: string): Promise<{ created: number; updated: number; sent: number; removed: number; conflicts: number; errors: number } | null> {
  if (running.has(id)) return null;
  running.add(id);
  try {
    const [it] = await q("select * from integrations where id = $1 and kind = 'google_sheet'", [id]);
    if (!it) throw new HttpError(404, 'Интеграция не найдена');
    try {
      const r = await run(it);
      await q('update integrations set last_sync_at = now(), last_error = $2 where id = $1', [id, r.errors ? `Строк с ошибками: ${r.errors}` : null]);
      return r;
    } catch (e: any) {
      const msg = e instanceof HttpError ? e.message : 'Внутренняя ошибка синхронизации';
      if (!(e instanceof HttpError)) console.error('Синхронизация', e);
      await q('update integrations set last_error = $2 where id = $1', [id, msg]);
      await q("insert into sync_log (workspace_id, integration_id, level, message) values ($1,$2,'error',$3)", [it.workspace_id, id, msg]);
      throw e instanceof HttpError ? e : new HttpError(500, msg);
    }
  } finally { running.delete(id); }
}

/** Берём из записи только поля, которыми управляет таблица. */
function pick(r: Rec, like: Record<string, any>) {
  const o: Record<string, any> = {};
  for (const [k, v] of Object.entries(like)) o[k] = k === 'values' ? Object.fromEntries(Object.keys(v || {}).map((m) => [m, r.values?.[m] ?? null])) : r[k] ?? null;
  return o;
}
const full = (d: Record<string, any>) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v ?? null]));

async function run(it: any) {
  const ws: string = it.workspace_id, two = it.config.mode === 'two', acc = await account(ws, it);
  const maps = await q('select * from field_mappings where integration_id = $1', [it.id]);
  const src = await readSheets(acc, it.config.spreadsheetId, maps.map((m) => m.sheet));
  const res = { created: 0, updated: 0, sent: 0, removed: 0, conflicts: 0, errors: 0 };
  const logs: [string, string | null, number | null, string][] = [];
  const log = (level: string, sheet: string | null, row: number | null, msg: string) => { logs.push([level, sheet, row, msg]); if (level === 'error') res.errors++; };
  interface Write { map: any; row: number; raw: any[]; cells: [number, any][]; done?: { record: string; base: any } }
  const writes: Write[] = [], appends: { map: any; values: any[]; record: string; base: any; key: string }[] = [];

  await tx(async (t) => {
    const w = new Writer(t, ws, { id: null, name: 'Google-таблица' }, undefined, undefined, false);
    const ds = await loadDataset(ws, t);
    const order: EntityName[] = ['projects', 'project_platforms', 'posts', 'tasks', 'period_stats', 'post_stats', 'important_dates', 'goals'];
    maps.sort((a, b) => order.indexOf(a.entity) - order.indexOf(b.entity));
    for (const m of maps) {
      const e = m.entity as EntityName, sheet = src.sheets.find((s) => s.name === m.sheet);
      if (!sheet) { log('error', m.sheet, null, 'Лист не найден: его удалили или переименовали'); continue; }
      const header = (sheet.rows[m.header_row - 1] || []).map((x) => String(x ?? '').trim());
      const lost = Object.values(m.mapping as Record<string, string>).filter((h) => !header.includes(h));
      if (lost.length) { log('error', m.sheet, null, `Не найдены колонки: ${lost.join(', ')}. Проверьте сопоставление.`); continue; }
      const cols = columnsFor(e, ds.metrics).filter((c) => m.mapping[c.key]), idCol = m.mapping.id ? header.indexOf(m.mapping.id) : -1;
      const rs = new Resolver(w, ds, true, true), idx = rs.index(e);
      const old = await t('select * from sync_rows where mapping_id = $1', [m.id]);
      const byKey = new Map(old.map((x) => [x.row_key, x])), byRec = new Map(old.map((x) => [x.record_id, x])), seen = new Set<string>();
      let blind = false, rows = 0;
      const cellsFor = (r: Rec, keys: Set<string>): [number, any][] => cols.filter((c) => keys.has(c.key)).map((c) => {
        const v = renderCell(ds, e, c, r, (d) => d);
        // Апостроф заставляет Google хранить значение как текст: формулой или датой оно не станет.
        return [header.indexOf(m.mapping[c.key]), typeof v === 'string' && v && !['date', 'time'].includes(c.kind) && !/^https?:\/\//.test(v) ? `'${v}` : v];
      });
      const changedKeys = (a: any, b: any) => new Set(cols.filter((c) => (c.key.startsWith('metric:') ? !equal(a.values?.[c.key.slice(7)], b.values?.[c.key.slice(7)]) : c.key in b || c.key in a ? !equal(a[c.key], b[c.key]) : false)).map((c) => c.key));

      for (let i = m.header_row; i < sheet.rows.length; i++) {
        const raw = sheet.rows[i];
        if (!raw.some((x, n) => n !== idCol && String(x ?? '').trim() !== '')) continue;
        rows++;
        await t('savepoint row_');
        const sizes = Object.fromEntries(Object.entries(ds).map(([k, v]) => [k, v.length]));
        try {
          const x = await rs.parse(e, rowGetter(header, m.mapping, raw), m.default_project);
          const remote = full(x.data), key = x.rawId || x.natural;
          if (seen.has(key)) throw new InputError('повтор: такая строка уже есть выше');
          let link = byKey.get(key);
          let rec: Rec | undefined = link ? await w.get(e, link.record_id) : undefined;
          if (link && !rec) { seen.add(key); await t('release savepoint row_'); continue; } // удалено на платформе насовсем
          if (!link) {
            rec = x.id ? await w.get(e, x.id) : undefined;
            if (!rec) rec = idx.get(x.natural);
            if (rec && byRec.has(rec.id) && (seen.has(byRec.get(rec.id).row_key) || x.rawId)) rec = undefined;
            if (rec) link = byRec.get(rec.id);
          }
          seen.add(key);
          if (link) seen.add(link.row_key);
          if (rec?.deleted_at && link) { await t('release savepoint row_'); continue; } // удалённое на платформе из таблицы не возвращается
          let base = remote, keep: Record<string, any> | null = null;
          if (!rec) {
            if (e === 'posts' && !x.data.status_id) x.data.status_id = ds.options.find((o) => o.list === 'post_status' && o.role === (x.data.url ? 'published' : 'idea'))?.id;
            if (e === 'tasks' && !x.data.status_id) x.data.status_id = ds.options.find((o) => o.list === 'task_status' && o.role === 'new')?.id;
            rec = await w.create(e, x.data, x.id || genId(e));
            ds[e].push(rec);
            idx.set(rs.naturalOf(e, rec), rec);
            res.created++;
          } else {
            if (rec.deleted_at) rec = await w.restore(e, rec.id);
            const local = pick(rec, remote), was = link?.base;
            const rCh = !was || !equal(remote, was), lCh = !!was && !equal(local, pick({ ...was } as Rec, remote));
            if (two && lCh && rCh && !equal(local, remote)) {
              // Изменили с двух сторон: ничего не затираем, показываем обе версии.
              keep = { conflict: remote };
              base = was;
              res.conflicts++;
            } else if (two && lCh && !rCh) {
              writes.push({ map: m, row: i, raw, cells: cellsFor(rec, changedKeys(local, remote)), done: { record: rec.id, base: local } });
              base = was;
            } else if (rCh && !equal(local, remote)) {
              const upd = remote.values ? { ...remote, values: { ...rec.values, ...remote.values } } : remote;
              const nullRequired = Object.fromEntries(Object.entries(upd).filter(([k, v]) => !(v == null && def(e).fields[k]?.required)));
              const n = await w.update(e, rec.id, nullRequired);
              Object.assign(ds[e].find((r) => r.id === n.id) || {}, n);
              rec = n;
              res.updated++;
            }
          }
          if (two && idCol >= 0 && !x.rawId) writes.push({ map: m, row: i, raw, cells: [[idCol, `'${rec.id}`]] });
          await t(`insert into sync_rows (integration_id, mapping_id, workspace_id, entity, record_id, row_key, base, conflict) values ($1,$2,$3,$4,$5,$6,$7,$8)
            on conflict (mapping_id, record_id) do update set row_key = $6, base = $7, conflict = $8, seen_at = now()`, [it.id, m.id, ws, e, rec.id, two && idCol >= 0 && !x.rawId ? rec.id : key, JSON.stringify(base), keep ? JSON.stringify(keep.conflict) : null]);
          await t('release savepoint row_');
        } catch (err: any) {
          await t('rollback to savepoint row_');
          for (const [k, n] of Object.entries(sizes)) ds[k as EntityName].length = n;
          const known = err instanceof InputError || err instanceof HttpError;
          if (!known) console.error('Строка таблицы', err);
          log('error', m.sheet, i + 1, known ? err.message : 'Строку не удалось сохранить');
          const rid = idCol >= 0 ? String(raw[idCol] ?? '').trim() : '';
          if (rid) seen.add(rid); else blind = true;
        }
      }
      // Строки, которых в таблице больше нет, уходят в корзину. При пустом листе или нечитаемых строках ничего не удаляем.
      const gone = old.filter((x) => !seen.has(x.row_key));
      if (gone.length && !rows) log('error', m.sheet, null, 'Лист пуст. Записи на платформе оставлены, проверьте таблицу.');
      else if (gone.length && blind) log('warn', m.sheet, null, 'Есть строки с ошибками без ID, поэтому удалённые строки пока не убраны.');
      else for (const g of gone) {
        const r = await w.get(e, g.record_id);
        if (r && !r.deleted_at) {
          try { await t('savepoint del_'); await w.remove(e, r.id); res.removed++; ds[e] = ds[e].filter((y) => y.id !== r.id); } catch (err: any) { await t('rollback to savepoint del_'); log('warn', m.sheet, null, err.message); continue; }
        }
        await t('delete from sync_rows where mapping_id = $1 and record_id = $2', [m.id, g.record_id]);
      }
      // Новое с платформы дописываем в таблицу, если понятно, что этому листу оно принадлежит.
      const shared = maps.filter((y) => y.entity === e && !y.default_project).length;
      if (two && (m.default_project || (m.mapping.project_id && shared === 1) || e === 'projects') && (idCol >= 0 || !def(e).fields.title && !def(e).fields.topic)) {
        const linked = new Set((await t('select record_id from sync_rows where workspace_id = $1 and entity = $2', [ws, e])).map((x) => x.record_id));
        const demo = new Set(ds.projects.filter((p) => p.is_demo).map((p) => p.id));
        for (const r of ds[e]) {
          if (linked.has(r.id) || demo.has(e === 'projects' ? r.id : r.project_id) || (m.default_project && r.project_id !== m.default_project)) continue;
          const line: any[] = Array(header.length).fill('');
          for (const [c, v] of cellsFor(r, new Set(cols.map((c) => c.key)))) line[c] = v;
          const like = Object.fromEntries([...cols.filter((c) => c.key !== 'id' && c.key !== 'active' && !c.key.startsWith('metric:')).map((c) => [c.key, null]), ...(e === 'period_stats' ? [['values', Object.fromEntries(cols.filter((c) => c.key.startsWith('metric:')).map((c) => [c.key.slice(7), null]))]] : []), ...(m.default_project ? [['project_id', null]] : [])]);
          appends.push({ map: m, values: line, record: r.id, base: pick(r, like), key: idCol >= 0 ? r.id : rs.naturalOf(e, r) });
        }
      }
    }
    await t("delete from sync_log where integration_id = $1 and level <> 'info'", [it.id]);
    for (const [level, sheet, row, msg] of logs.slice(0, 200)) await t('insert into sync_log (workspace_id, integration_id, level, sheet, row, message) values ($1,$2,$3,$4,$5,$6)', [ws, it.id, level, sheet, row, msg]);
  });

  if (writes.length || appends.length) {
    // Перед записью перечитываем листы: если строки за это время сдвинулись, правка подождёт следующего обновления.
    const fresh = await readSheets(acc, it.config.spreadsheetId, [...new Set([...writes, ...appends].map((x) => x.map.sheet))]);
    const still = writes.filter((x) => equal(fresh.sheets.find((s) => s.name === x.map.sheet)?.rows[x.row], x.raw) && x.cells.length);
    if (still.length) {
      await call(acc, `/v4/spreadsheets/${it.config.spreadsheetId}/values:batchUpdate`, 'POST', { valueInputOption: 'USER_ENTERED', data: still.flatMap((x) => x.cells.map(([c, v]) => ({ range: `${quote(x.map.sheet)}!${colName(c)}${x.row + 1}`, values: [[v ?? '']] }))) });
      for (const x of still) if (x.done) { res.sent++; await q('update sync_rows set base = $3 where mapping_id = $1 and record_id = $2', [x.map.id, x.done.record, JSON.stringify(x.done.base)]); }
    }
    for (const m of new Set(appends.map((x) => x.map))) {
      const a = appends.filter((x) => x.map === m);
      await call(acc, `/v4/spreadsheets/${it.config.spreadsheetId}/values/${encodeURIComponent(quote(m.sheet) + '!A' + m.header_row)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, 'POST', { values: a.map((x) => x.values) });
      for (const x of a) {
        res.sent++;
        await q('insert into sync_rows (integration_id, mapping_id, workspace_id, entity, record_id, row_key, base) values ($1,$2,$3,$4,$5,$6,$7) on conflict (mapping_id, record_id) do nothing', [it.id, m.id, ws, m.entity, x.record, x.key, JSON.stringify(x.base)]);
      }
    }
  }
  const parts = [res.created && `добавлено ${res.created}`, res.updated && `обновлено ${res.updated}`, res.sent && `отправлено в таблицу ${res.sent}`, res.removed && `в корзину ${res.removed}`, res.conflicts && `ждут выбора версии ${res.conflicts}`].filter(Boolean);
  if (parts.length) await q("insert into sync_log (workspace_id, integration_id, level, message) values ($1,$2,'info',$3)", [ws, it.id, 'Обновление: ' + parts.join(', ')]);
  return res;
}

export async function resolveConflict(ws: string, mapping: string, record: string, take: 'platform' | 'table') {
  await tx(async (t: Query) => {
    const [s] = await t('select * from sync_rows where workspace_id = $1 and mapping_id = $2 and record_id = $3 and conflict is not null for update', [ws, mapping, record]);
    if (!s) throw new HttpError(404, 'Расхождение уже разобрано');
    if (take === 'table') {
      const w = new Writer(t, ws, { id: null, name: 'Google-таблица' }, undefined, undefined, false), cur = await w.get(s.entity, record);
      if (cur) await w.update(s.entity, record, s.conflict.values ? { ...s.conflict, values: { ...cur.values, ...s.conflict.values } } : s.conflict);
    }
    await t('update sync_rows set base = conflict, conflict = null where mapping_id = $1 and record_id = $2', [mapping, record]);
  });
}
/** Правка с платформы уходит в таблицу сразу, с небольшой задержкой, чтобы собрать несколько правок в один запрос. */
const timers = new Map<string, NodeJS.Timeout>();
export async function pushSoon(ws: string) {
  const list = await q("select id from integrations where workspace_id = $1 and kind = 'google_sheet' and status = 'on' and config->>'mode' = 'two'", [ws]);
  for (const { id } of list) {
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => { timers.delete(id); syncIntegration(id).then((r) => { if (r === null) void pushSoon(ws); }, () => {}); }, Number(process.env.PUSH_DELAY_MS || 1500)));
  }
}
export const newMappingId = () => newId('fm_');
