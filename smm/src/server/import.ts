import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { HttpError } from './auth';
import { equal, genId, Writer } from './data';
import { DATE_KIND, DEFAULT_METRIC_KEYS, InputError, PRIORITY, type Dataset, type EntityName, type Rec } from '@/shared/entities';
import { columnsFor, guessSheet, norm, SHEETS, type Col } from '@/shared/columns';
import { parseDay, parseTime, validTz, fmt } from '@/shared/dates';

export interface RawSheet { name: string; rows: any[][] }
const MAX_ROWS = 20000;

function cell(v: any): any {
  if (v == null) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v || 'formula' in v || 'sharedFormula' in v) return cell(v.result);
    if (Array.isArray(v.richText)) return v.richText.map((t: any) => t.text).join('');
    if ('hyperlink' in v) return typeof v.text === 'string' && /^https?:/.test(v.text) ? v.text : v.hyperlink?.startsWith('http') ? v.hyperlink : cell(v.text);
    return '';
  }
  return v;
}
export function parseCsv(s: string): string[][] {
  s = s.replace(/^\uFEFF/, '');
  const first = s.slice(0, s.search(/\r?\n/) < 0 ? s.length : s.search(/\r?\n/));
  const sep = [';', '\t', ','].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cur = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) { if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += ch; }
    else if (ch === '"' && !cur) quoted = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
export async function readFile(name: string, buf: Buffer): Promise<RawSheet[]> {
  let sheets: RawSheet[];
  if (buf.subarray(0, 2).toString() === 'PK') {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf as any); } catch { throw new HttpError(400, 'Не получилось открыть файл. Сохраните таблицу как XLSX или CSV и попробуйте снова.'); }
    sheets = wb.worksheets.filter((w) => w.state === 'visible').map((w) => {
      if (w.rowCount > MAX_ROWS + 50) throw new HttpError(400, `Лист «${w.name}»: больше ${MAX_ROWS} строк. Разделите файл на части.`);
      const rows: any[][] = [];
      w.eachRow({ includeEmpty: true }, (r) => rows.push(Array.from({ length: Math.min(r.cellCount, 100) }, (_, i) => cell(r.getCell(i + 1).value))));
      return { name: w.name, rows };
    });
  } else if (/\.(csv|tsv|txt)$/i.test(name)) {
    let s: string;
    try { s = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { s = new TextDecoder('windows-1251').decode(buf); }
    const rows = parseCsv(s);
    if (rows.length > MAX_ROWS) throw new HttpError(400, `Больше ${MAX_ROWS} строк. Разделите файл на части.`);
    sheets = [{ name: name.replace(/\.\w+$/, ''), rows }];
  } else throw new HttpError(400, 'Подходят файлы XLSX и CSV. Старый XLS сохраните как XLSX.');
  return sheets.filter((s) => s.rows.some((r) => r.some((x) => x !== '')));
}

export function parseNum(v: any): number | null {
  if (v === '' || v == null) return null;
  if (typeof v === 'number') return v;
  let s = String(v).replace(/[\s\u00a0\u202f'’]/g, '').replace(/(%|₽|\$|€|₸|руб\.?|р\.|шт\.?|[A-Z]{3})$/i, '').replace(/^[$€₽]/, '').replace('−', '-');
  if (/^[-–—]*$/.test(s) || /^(н\/д|нет)$/i.test(s)) return null;
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if ((s.match(/,/g) || []).length > 1) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const n = Number(s);
  if (!Number.isFinite(n)) throw new InputError(`«${String(v).slice(0, 30)}» — не число`);
  return n;
}
const PLATFORM_ALIAS: Record<string, string> = {
  вк: 'вконтакте', vk: 'вконтакте', vkontakte: 'вконтакте', 'в контакте': 'вконтакте', инстаграм: 'instagram', инстаграмм: 'instagram', инста: 'instagram', inst: 'instagram', insta: 'instagram', ig: 'instagram',
  нельзяграм: 'instagram', телеграм: 'telegram', телеграмм: 'telegram', тг: 'telegram', tg: 'telegram', тикток: 'tiktok', 'тик ток': 'tiktok', tt: 'tiktok', ютуб: 'youtube', yt: 'youtube', ютьюб: 'youtube',
};
export const platformKey = (s: unknown) => { const n = norm(s); return PLATFORM_ALIAS[n] || n; };
const OWN_ID = /^[a-z]{1,2}_[A-Za-z0-9]{8,20}$/;
const foreign = (e: string, project: string | null, id: string) => 'x_' + crypto.createHash('sha256').update(`${e}|${project}|${id}`).digest('base64url').slice(0, 16);
const COLORS = ['#34729F', '#C2608F', '#3E9C8F', '#B98A2E', '#7A6FC4', '#C4524A', '#5B7FD1', '#6B8E4E'];

export interface Parsed { id?: string; rawId?: string; data: Record<string, any>; natural: string }

/** Превращает строку таблицы в запись платформы: ищет проект, площадку и статус по названию. */
export class Resolver {
  created: Record<string, number> = {};
  private postIds = new Map<string, string>();
  constructor(private w: Writer, private ds: Dataset, private createMissing: boolean, private keepEmpty = false) {}

  private find(e: EntityName, name: string, where: (r: Rec) => boolean = () => true) {
    const n = e === 'platforms' ? platformKey(name) : norm(name);
    return this.ds[e].find((r) => where(r) && (r.id === name || (e === 'platforms' ? platformKey(r.name) : norm(r.name)) === n));
  }
  async ensure(e: EntityName, name: string, extra: Record<string, any> = {}, where?: (r: Rec) => boolean): Promise<Rec> {
    const f = this.find(e, name, where);
    if (f) return f;
    if (!this.createMissing) throw new InputError(`«${name}» нет в списках платформы`);
    const r = await this.w.create(e, { name: name.trim().slice(0, 200), color: COLORS[this.ds[e].length % COLORS.length], sort: this.ds[e].length, ...extra });
    this.ds[e].push(r);
    this.created[e] = (this.created[e] || 0) + 1;
    return r;
  }
  async project(name: string) {
    return this.ensure('projects', name, { currency: 'RUB', timezone: 'Europe/Moscow' });
  }
  async linkPlatform(project_id: string, platform_id: string, data: Record<string, any> = {}) {
    if (this.ds.project_platforms.some((p) => p.project_id === project_id && p.platform_id === platform_id)) return;
    if (!this.createMissing) return;
    this.ds.project_platforms.push(await this.w.create('project_platforms', { project_id, platform_id, metric_keys: DEFAULT_METRIC_KEYS, sort: this.ds.project_platforms.length, ...data }));
  }

  async parse(e: EntityName, get: (key: string) => any, defaultProject?: string | null): Promise<Parsed> {
    const data: Record<string, any> = {}, cols = columnsFor(e, this.ds.metrics);
    const wrap = async (title: string, fn: () => any) => { try { return await fn(); } catch (x) { if (x instanceof InputError && !x.message.startsWith(title)) throw new InputError(`${title}: ${x.message}`); throw x; } };
    let rawId = '';
    const text = (k: string) => { const v = get(k); return v instanceof Date ? fmt(parseDay(v)) : String(v ?? '').trim(); };
    // Проект нужен первым: от него зависят этапы и спринты.
    if (cols.some((x) => x.key === 'project_id')) {
      const s = text('project_id');
      if (e === 'important_dates' && (!s || norm(s) === 'все')) data.project_id = s ? null : defaultProject || null;
      else if (s) data.project_id = (await wrap('Проект', () => this.project(s))).id;
      else if (defaultProject) data.project_id = defaultProject;
      else throw new InputError('Проект: не указан');
    }
    const pid: string | null = data.project_id ?? null;
    for (const c of cols) {
      if (c.key === 'project_id') continue;
      const v = get(c.key), s = text(c.key);
      if (v === undefined) continue; // колонка не сопоставлена
      if (c.required && s === '') throw new InputError(`${c.title}: пусто`);
      if (c.kind === 'id') { rawId = s; continue; }
      if (s === '') { if (this.keepEmpty) { if (c.key.startsWith('metric:')) (data.values ||= {})[c.key.slice(7)] = null; else if (c.key !== 'active' && c.key !== 'period_type') data[c.key] = null; } continue; }
      await wrap(c.title, async () => {
        const opt = (list: string) => this.ensure('options', s, { list }, (r) => r.list === list).then((r) => r.id);
        switch (c.kind) {
          case 'text': data[c.key] = s; break;
          case 'num': { const n = parseNum(v); if (c.key.startsWith('metric:')) (data.values ||= {})[c.key.slice(7)] = n; else data[c.key] = n; break; }
          case 'bool': data.archived = /^(нет|no|false|0|-|архив.*)$/i.test(s); break;
          case 'date': { const d = parseDay(v); if (!d) throw new InputError(`«${s.slice(0, 30)}» — не дата. Нужен вид 04.01.2027`); data[c.key] = d; break; }
          case 'time': { const t = parseTime(v); if (!t) throw new InputError(`«${s.slice(0, 30)}» — не время`); data[c.key] = t; break; }
          case 'platform': data.platform_id = (await this.ensure('platforms', s)).id; break;
          case 'stage': data.stage_id = (await this.ensure('stages', s, { project_id: pid }, (r) => r.project_id === pid)).id; break;
          case 'sprint': { const r = this.find('sprints', s, (x) => !x.project_id || x.project_id === pid); if (r) data.sprint_id = r.id; break; }
          case 'post': data.post_id = await this.post(s); break;
          case 'tasks': data.depends_on = s.split(/[,;\s]+/).filter(Boolean).map((x) => (OWN_ID.test(x) ? x : foreign('tasks', pid, x))); break;
          case 'media': data.media = s.split(/[\s,;]+/).filter((x) => /^https?:\/\//.test(x)).map((url) => ({ url })); break;
          case 'metric': { const m = this.metric(s); if (!m) throw new InputError(`показателя «${s}» нет`); data[c.key] = m.key; break; }
          case 'metrics': data.metric_keys = (this.metric(s) ? [s] : s.split(s.includes(';') ? ';' : ',')).map((x) => this.metric(x)?.key).filter(Boolean); break;
          case 'priority': data.priority = Object.entries(PRIORITY).find(([k, n]) => k === s || norm(n).slice(0, 4) === norm(s).slice(0, 4))?.[0] || 'normal'; break;
          case 'date_kind': data.kind = Object.entries(DATE_KIND).find(([, n]) => norm(n) === norm(s))?.[0] || 'other'; break;
          case 'period_type': data.period_type = /^(мес|month)/i.test(s) ? 'month' : 'week'; break;
          case 'task_status': case 'post_status': case 'format': case 'rubric': case 'goal': data[c.key] = await opt(c.kind); break;
        }
      });
    }
    if ((e === 'period_stats' || e === 'goals') && !data.period_type) data.period_type = 'week';
    if (e === 'projects' && data.timezone && !validTz(data.timezone)) throw new InputError(`Часовой пояс: «${data.timezone}» не распознан, нужен вид Europe/Moscow`);
    if (e === 'projects' && data.color && !/^#[0-9a-f]{6}$/i.test(data.color)) delete data.color;
    if (e === 'post_stats') data.project_id = this.ds.posts.find((p) => p.id === data.post_id)?.project_id ?? (await this.w.get('posts', data.post_id))?.project_id;
    if (data.platform_id && pid && ['posts', 'period_stats'].includes(e)) await this.linkPlatform(pid, data.platform_id);
    const id = rawId ? (OWN_ID.test(rawId) ? rawId : foreign(e, pid, rawId)) : undefined;
    if (e === 'posts' && rawId && id) this.postIds.set(rawId, id);
    const nk: Partial<Record<EntityName, any[]>> = {
      projects: [norm(data.name)], project_platforms: [pid, data.platform_id], tasks: [pid, norm(data.title), data.due_date], posts: [pid, data.platform_id, data.date, norm(data.topic)],
      period_stats: [pid, data.platform_id, data.period_type, data.start_date], post_stats: [data.post_id, data.measured_at], important_dates: [pid, data.date, norm(data.title)], goals: [pid, data.platform_id, data.metric_key, data.period_type, data.start_date],
    };
    return { id, rawId: rawId || undefined, data, natural: JSON.stringify((nk[e] || []).map((x) => x ?? null)) };
  }
  private metric(s: string) { const n = norm(s); return this.ds.metrics.find((m) => m.key === s.trim() || norm(m.name) === n); }
  private async post(s: string): Promise<string> {
    const tries = [this.postIds.get(s), s, ...this.ds.projects.map((p) => foreign('posts', p.id, s))];
    for (const id of tries) if (id && (this.ds.posts.some((p) => p.id === id) || (await this.w.get('posts', id)))) return id;
    throw new InputError(`публикации с ID «${s}» нет`);
  }
  naturalOf(e: EntityName, r: Rec): string {
    const x: Partial<Record<EntityName, any[]>> = {
      projects: [norm(r.name)], project_platforms: [r.project_id, r.platform_id], tasks: [r.project_id, norm(r.title), r.due_date], posts: [r.project_id, r.platform_id, r.date, norm(r.topic)],
      period_stats: [r.project_id, r.platform_id, r.period_type, r.start_date], post_stats: [r.post_id, r.measured_at], important_dates: [r.project_id, r.date, norm(r.title)], goals: [r.project_id, r.platform_id, r.metric_key, r.period_type, r.start_date],
    };
    return JSON.stringify((x[e] || []).map((v) => v ?? null));
  }
  index(e: EntityName) { return new Map(this.ds[e].map((r) => [this.naturalOf(e, r), r])); }
}

export interface SheetPlan { sheet: string; entity: EntityName; headerRow: number; mapping: Record<string, string>; defaultProject?: string | null }
export interface ImportResult { created: number; updated: number; same: number; errors: { sheet: string; row: number; message: string }[]; added: Record<string, number>; sheets: { sheet: string; entity: string; ok: number; bad: number }[] }

export const preview = (sheets: RawSheet[], ds: Dataset) =>
  sheets.map((s) => ({ name: s.name, total: s.rows.length, guess: guessSheet(s.name, s.rows, ds.metrics), rows: s.rows.slice(0, 14).map((r) => r.map((x) => (x instanceof Date ? (x.getUTCFullYear() < 1901 ? parseTime(x)! : fmt(parseDay(x))) : String(x).slice(0, 120)))) }));

export function rowGetter(header: string[], mapping: Record<string, string>, row: any[]) {
  const at = new Map(Object.entries(mapping).map(([k, h]) => [k, header.indexOf(h)]));
  return (k: string) => { const i = at.get(k); return i == null || i < 0 ? undefined : row[i] ?? ''; };
}

export async function importSheets(w: Writer, ds: Dataset, sheets: RawSheet[], plans: SheetPlan[], createMissing: boolean): Promise<ImportResult> {
  const res: ImportResult = { created: 0, updated: 0, same: 0, errors: [], added: {}, sheets: [] };
  const rs = new Resolver(w, ds, createMissing);
  const order = SHEETS.map((s) => s.entity);
  for (const p of [...plans].sort((a, b) => order.indexOf(a.entity) - order.indexOf(b.entity))) {
    const s = sheets.find((x) => x.name === p.sheet);
    if (!s || !order.includes(p.entity)) continue;
    const header = (s.rows[p.headerRow - 1] || []).map((x) => String(x ?? '').trim()), idx = rs.index(p.entity);
    const stat = { sheet: s.name, entity: p.entity, ok: 0, bad: 0 };
    let def: string | null = null;
    if (p.defaultProject) def = (await rs.project(p.defaultProject)).id;
    for (let i = p.headerRow; i < s.rows.length; i++) {
      const row = s.rows[i];
      if (!row.some((x) => String(x ?? '').trim() !== '')) continue;
      await w.t('savepoint row_');
      const sizes = Object.fromEntries(Object.entries(ds).map(([k, v]) => [k, v.length]));
      try {
        const x = await rs.parse(p.entity, rowGetter(header, p.mapping, row), def);
        let cur: Rec | undefined = x.id ? await w.get(p.entity, x.id) : undefined;
        if (!cur) cur = idx.get(x.natural);
        if (cur?.deleted_at) await w.restore(p.entity, cur.id);
        let r: Rec;
        if (cur) {
          if (x.data.values) x.data.values = { ...cur.values, ...x.data.values };
          if (x.data.media) x.data.media = [...(cur.media || []).filter((m: any) => m.file), ...x.data.media];
          r = await w.update(p.entity, cur.id, x.data);
          if (equal(r.updated_at, cur.updated_at)) res.same++; else res.updated++;
        } else {
          if (p.entity === 'posts' && !x.data.status_id) x.data.status_id = ds.options.find((o) => o.role === (x.data.url ? 'published' : 'idea') && o.list === 'post_status')?.id;
          if (p.entity === 'tasks' && !x.data.status_id) x.data.status_id = ds.options.find((o) => o.role === 'new' && o.list === 'task_status')?.id;
          r = await w.create(p.entity, x.data, x.id || genId(p.entity));
          ds[p.entity].push(r);
          res.created++;
        }
        idx.set(rs.naturalOf(p.entity, r), r);
        stat.ok++;
        await w.t('release savepoint row_');
      } catch (err: any) {
        await w.t('rollback to savepoint row_');
        for (const [k, n] of Object.entries(sizes)) ds[k as EntityName].length = n;
        if (!(err instanceof InputError) && !(err instanceof HttpError)) { console.error(err); }
        stat.bad++;
        if (res.errors.length < 300) res.errors.push({ sheet: s.name, row: i + 1, message: err instanceof InputError || err instanceof HttpError ? err.message : 'Строку не удалось сохранить' });
      }
    }
    res.sheets.push(stat);
  }
  res.added = rs.created;
  return res;
}

/* ---------- Выгрузка в том же формате ---------- */
export function renderCell(ds: Dataset, entity: EntityName, x: Col, r: Rec, date: (d: string) => string = fmt): any {
  const v = x.key.startsWith('metric:') ? r.values?.[x.key.slice(7)] : r[x.key];
  const name = (e: EntityName) => ds[e].find((y) => y.id === v)?.name ?? '';
  const mName = (k: string) => ds.metrics.find((m) => m.key === k)?.name || k;
  switch (x.kind) {
    case 'project': return v ? name('projects') : entity === 'important_dates' ? 'все' : '';
    case 'platform': return name('platforms');
    case 'stage': return name('stages');
    case 'sprint': return name('sprints');
    case 'task_status': case 'post_status': case 'format': case 'rubric': case 'goal': return name('options');
    case 'date': return v ? date(v) : '';
    case 'bool': return r.archived ? 'нет' : 'да';
    case 'priority': return PRIORITY[v] || '';
    case 'date_kind': return DATE_KIND[v] || '';
    case 'period_type': return v === 'month' ? 'месяц' : 'неделя';
    case 'metric': return mName(v);
    case 'metrics': return (v || []).map(mName).join('; ');
    case 'tasks': return (v || []).join(', ');
    case 'media': return (v || []).map((m: any) => m.url).filter(Boolean).join(' ');
    default: return v ?? '';
  }
}
export async function workbook(ds: Dataset | null, metrics: Rec[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const example: Partial<Record<EntityName, Record<string, any>>> = {
    projects: { name: 'Кофейня «Утро»', country: 'Россия', currency: 'RUB', timezone: 'Europe/Moscow', color: '#34729F', active: 'да' },
    project_platforms: { project_id: 'Кофейня «Утро»', platform_id: 'Instagram', account_url: 'https://instagram.com/primer', metric_keys: 'Охват; Просмотры; Подписчики; Заявки', sort: 1 },
    tasks: { project_id: 'Кофейня «Утро»', stage_id: 'Запуск', title: 'Собрать контент-план', due_date: '11.01.2027', status_id: 'Новая', priority: 'Высокий' },
    posts: { project_id: 'Кофейня «Утро»', date: '12.01.2027', time: '12:00', platform_id: 'Instagram', format_id: 'Карусель', rubric_id: 'Экспертное', topic: 'Как выбрать зерно', goal_id: 'Охват', status_id: 'Идея' },
    period_stats: { project_id: 'Кофейня «Утро»', platform_id: 'Instagram', period_type: 'неделя', start_date: '04.01.2027', 'metric:reach': 12500, 'metric:views': 30100, 'metric:followers': 2140, 'metric:leads': 18 },
    important_dates: { date: '14.02.2027', project_id: 'все', title: 'День влюблённых', kind: 'Праздник', remind_days: 14 },
    goals: { project_id: 'Кофейня «Утро»', platform_id: 'Instagram', metric_key: 'Заявки', period_type: 'месяц', plan: 80 },
  };
  for (const s of SHEETS) {
    const cols = columnsFor(s.entity, metrics), sh = wb.addWorksheet(s.title, { views: [{ state: 'frozen', ySplit: 1 }] });
    sh.columns = cols.map((x) => ({ header: x.title, key: x.key, width: x.key === 'text' ? 50 : Math.max(14, x.title.length + 3) }));
    sh.getRow(1).eachCell((x) => { x.font = { bold: true, color: { argb: 'FF22344A' } }; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCEAF6' } }; });
    if (!ds) { if (example[s.entity]) sh.addRow(cols.map((x) => example[s.entity]![x.key] ?? '')); continue; }
    for (const r of ds[s.entity]) sh.addRow(cols.map((x) => renderCell(ds, s.entity, x, r)));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
