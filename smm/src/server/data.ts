import { q, tx, type Query } from './db';
import { HttpError, type Ctx } from './auth';
import { newId } from './crypto';
import { clean, def, emptyDataset, ENTITY_NAMES, InputError, isEntity, periodStart, USED_BY, type Dataset, type EntityName, type Rec } from '@/shared/entities';
import { addDays, addMonthsDay, diffDays, todayIn, validTz } from '@/shared/dates';

const PREFIX: Record<EntityName, string> = {
  projects: 'p_', platforms: 'pl_', metrics: 'm_', options: 'o_', project_platforms: 'pp_', stages: 'st_', sprints: 'sp_', tasks: 't_', posts: 'c_', post_comments: 'k_',
  post_stats: 's_', period_stats: 'a_', important_dates: 'd_', goals: 'g_', insights: 'i_',
};
export const genId = (e: EntityName) => newId(PREFIX[e]);
const isJson = (e: EntityName, f: string) => def(e).fields[f]?.type === 'json';
const param = (e: EntityName, f: string, v: any) => (isJson(e, f) && v != null ? JSON.stringify(v) : v);
const same = (a: any, b: any) => canon(a) === canon(b);
const canon = (v: any): string => (v == null ? 'null' : typeof v === 'object' && !Array.isArray(v) ? '{' + Object.keys(v).sort().map((k) => k + canon(v[k])).join() + '}' : Array.isArray(v) ? '[' + v.map(canon).join() + ']' : JSON.stringify(v));
export const equal = same;

export interface Actor { id: string | null; name: string }
export interface Op { op: 'create' | 'update' | 'delete' | 'restore' | 'replace'; entity: EntityName; id?: string; data?: Record<string, any>; with?: string }

/** Одна запись истории = одно изменение; общий group_id объединяет массовую правку для отмены. */
export class Writer {
  constructor(public t: Query, public ws: string, public actor: Actor, public group = newId('h_'), private guard?: (e: EntityName, r: Record<string, any>, before?: Rec) => void, private lockCheck = true) {}

  async get(e: EntityName, id: string, lock = false): Promise<Rec | undefined> {
    return (await this.t<Rec>(`select * from ${e} where workspace_id = $1 and id = $2${lock ? ' for update' : ''}`, [this.ws, id]))[0];
  }
  private async log(op: string, e: EntityName, r: Rec, before: any, after: any) {
    let title = String(r[def(e).title] ?? '');
    if (e === 'project_platforms' || e === 'period_stats') title = (await this.get('platforms', r.platform_id))?.name || '';
    if (e === 'post_stats') title = (await this.get('posts', r.post_id))?.topic || '';
    await this.t('insert into audit_log (workspace_id,user_id,user_name,group_id,op,entity,record_id,project_id,title,before,after) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [this.ws, this.actor.id, this.actor.name, this.group, op, e, r.id, e === 'projects' ? r.id : r.project_id ?? null, title.slice(0, 200), before && JSON.stringify(before), after && JSON.stringify(after)]);
  }
  private async refs(e: EntityName, data: Record<string, any>, projectId: string | null) {
    for (const [k, v] of Object.entries(data)) {
      const f = def(e).fields[k];
      if (f?.type !== 'ref' || v == null) continue;
      const r = await this.get(f.ref!, v);
      if (!r) throw new InputError(`${f.label}: запись не найдена`);
      if (f.ref === 'options') {
        const want = e === 'tasks' ? 'task_status' : { status_id: 'post_status', format_id: 'format', rubric_id: 'rubric', goal_id: 'goal' }[k];
        if (r.list !== want) throw new InputError(`${f.label}: значение из другого списка`);
      }
      if (['stages', 'sprints', 'posts', 'important_dates'].includes(f.ref!) && r.project_id && r.project_id !== projectId) throw new InputError(`${f.label}: запись из другого проекта`);
    }
  }
  private async notLocked(e: EntityName, id: string) {
    if (!this.lockCheck) return;
    const [r] = await this.t(`select 1 from sync_rows s join integrations i on i.id = s.integration_id where s.workspace_id = $1 and s.entity = $2 and s.record_id = $3 and i.config->>'mode' = 'read'`, [this.ws, e, id]);
    if (r) throw new HttpError(423, 'Эта запись приходит из Google-таблицы и закрыта для правки. Измените её в таблице.');
  }
  private prepare(e: EntityName, input: Record<string, any>) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(input)) if (k in def(e).fields) out[k] = clean(e, k, v);
    if (e === 'projects' && out.timezone && !validTz(out.timezone)) throw new InputError('Неизвестный часовой пояс');
    return out;
  }

  async create(e: EntityName, input: Record<string, any>, id?: string): Promise<Rec> {
    const d = def(e), full = Object.fromEntries(Object.keys(d.fields).map((k) => [k, input[k]]));
    const data = this.prepare(e, full);
    if ((e === 'period_stats' || e === 'goals') && data.start_date) data.start_date = periodStart(data.period_type, data.start_date);
    if (e === 'sprints' && data.end_date < data.start_date) throw new InputError('Конец спринта раньше начала');
    this.guard?.(e, data);
    await this.refs(e, data, data.project_id);
    // Для недели и площадки может быть только одна строка: повторное добавление дополняет существующую.
    const uniq = { period_stats: ['project_id', 'platform_id', 'period_type', 'start_date'], project_platforms: ['project_id', 'platform_id'], insights: ['project_id', 'period_key'] }[e as string];
    if (uniq) {
      const [old] = await this.t<Rec>(`select * from ${e} where workspace_id = $1 and deleted_at is null and ${uniq.map((c, i) => `${c} = $${i + 2}`).join(' and ')} for update`, [this.ws, ...uniq.map((c) => data[c])]);
      if (old) {
        const patch = Object.fromEntries(Object.entries(input).filter(([k]) => k in d.fields && !uniq.includes(k)));
        if (e === 'period_stats' && patch.values) patch.values = { ...old.values, ...patch.values };
        return this.update(e, old.id, patch);
      }
    }
    if (e === 'metrics' && (await this.t('select 1 from metrics where workspace_id = $1 and key = $2 and deleted_at is null', [this.ws, data.key])).length) throw new InputError('Такой показатель уже есть');
    const cols = Object.keys(data), nid = id || genId(e);
    const [r] = await this.t<Rec>(`insert into ${e} (workspace_id, id, ${cols.map((c) => `"${c}"`).join(', ')}) values ($1, $2, ${cols.map((_, i) => '$' + (i + 3)).join(', ')}) returning *`, [this.ws, nid, ...cols.map((c) => param(e, c, data[c]))]);
    await this.log('create', e, r, null, null);
    return r;
  }

  async update(e: EntityName, id: string, input: Record<string, any>): Promise<Rec> {
    const old = await this.get(e, id, true);
    if (!old) throw new HttpError(404, 'Запись не найдена');
    const data = this.prepare(e, input), changed: Record<string, any> = {};
    if ((e === 'period_stats' || e === 'goals') && data.start_date) data.start_date = periodStart(data.period_type || old.period_type, data.start_date);
    for (const k of Object.keys(data)) if (!same(data[k], old[k])) changed[k] = data[k];
    if (!Object.keys(changed).length) return old;
    if (e === 'metrics' && old.builtin && ('key' in changed || 'agg' in changed)) throw new InputError('Формулу встроенного показателя менять нельзя');
    if (e === 'metrics' && 'key' in changed) throw new InputError('Ключ показателя не меняется');
    const next = { ...old, ...changed };
    if (e === 'sprints' && next.end_date < next.start_date) throw new InputError('Конец спринта раньше начала');
    if (e === 'tasks' && next.start_date && next.due_date && next.due_date < next.start_date) {
      if ('due_date' in changed) changed.start_date = changed.due_date; else changed.due_date = changed.start_date;
    }
    this.guard?.(e, next, old);
    await this.notLocked(e, id);
    // При смене проекта связи со старым проектом снимаются.
    if ('project_id' in changed && (e === 'tasks' || e === 'posts')) for (const k of e === 'tasks' ? ['stage_id', 'sprint_id', 'post_id'] : ['date_id']) if (!(k in changed) && old[k]) changed[k] = null;
    await this.refs(e, changed, next.project_id);
    const cols = Object.keys(changed);
    const [r] = await this.t<Rec>(`update ${e} set ${cols.map((c, i) => `"${c}" = $${i + 3}`).join(', ')}, updated_at = now() where workspace_id = $1 and id = $2 returning *`, [this.ws, id, ...cols.map((c) => param(e, c, changed[c]))]);
    await this.log('update', e, r, Object.fromEntries(cols.map((c) => [c, old[c] ?? null])), changed);
    return r;
  }

  async used(e: EntityName, r: Rec): Promise<number> {
    let n = 0;
    for (const [t, c] of USED_BY[e] || []) n += (await this.t<{ n: number }>(`select count(*)::int as n from ${t} where workspace_id = $1 and "${c}" = $2 and deleted_at is null`, [this.ws, r.id]))[0].n;
    if (e === 'metrics') n += (await this.t<{ n: number }>(`select count(*)::int as n from period_stats where workspace_id = $1 and values ? $2 and deleted_at is null`, [this.ws, r.key]))[0].n;
    return n;
  }
  async remove(e: EntityName, id: string): Promise<Rec> {
    const old = await this.get(e, id, true);
    if (!old) throw new HttpError(404, 'Запись не найдена');
    if (old.deleted_at) return old;
    this.guard?.(e, old, old);
    await this.notLocked(e, id);
    if (e === 'metrics' && old.builtin) throw new HttpError(409, 'Встроенный показатель можно только убрать в архив', { inUse: 1, canReplace: false });
    const n = await this.used(e, old);
    if (n) throw new HttpError(409, `«${old.name}» используется: ${n}. Выберите замену или уберите в архив.`, { inUse: n, canReplace: e !== 'metrics' && e !== 'platforms' });
    const [r] = await this.t<Rec>(`update ${e} set deleted_at = now(), updated_at = now() where workspace_id = $1 and id = $2 returning *`, [this.ws, id]);
    await this.log('delete', e, r, null, null);
    return r;
  }
  async restore(e: EntityName, id: string): Promise<Rec> {
    const old = await this.get(e, id, true);
    if (!old) throw new HttpError(404, 'Записи уже нет в корзине');
    this.guard?.(e, old, old);
    try {
      await this.t('savepoint r');
      const [r] = await this.t<Rec>(`update ${e} set deleted_at = null, updated_at = now() where workspace_id = $1 and id = $2 returning *`, [this.ws, id]);
      await this.log('restore', e, r, null, null);
      return r;
    } catch (err: any) {
      await this.t('rollback to savepoint r');
      if (err.code === '23505') throw new HttpError(409, 'Такая запись уже создана заново, восстановить старую нельзя');
      throw err;
    }
  }
  async replace(e: EntityName, id: string, to: string): Promise<Rec> {
    const a = await this.get(e, id, true), b = await this.get(e, to);
    if (!a || !b || b.deleted_at || id === to) throw new InputError('Выберите замену');
    this.guard?.(e, a, a);
    if ((e === 'options' && a.list !== b.list) || (e === 'stages' && a.project_id !== b.project_id) || !['options', 'stages'].includes(e)) throw new InputError('Такая замена невозможна');
    for (const [t, c] of USED_BY[e]!) for (const r of await this.t(`select id from ${t} where workspace_id = $1 and "${c}" = $2 and deleted_at is null`, [this.ws, id])) await this.update(t, r.id, { [c]: to });
    return this.remove(e, id);
  }
}

function guard(ctx: Ctx) {
  return (e: EntityName, r: Record<string, any>, before?: Rec) => {
    if (!def(e).write.includes(ctx.role)) throw new HttpError(403, 'Недостаточно прав для этого изменения');
    if (!ctx.projects) return;
    for (const x of before ? [r, before] : [r]) {
      const p = e === 'projects' ? x.id : x.project_id;
      if (!p || !ctx.projects.has(p)) throw new HttpError(403, 'Нет доступа к этому проекту');
    }
  };
}
export const writer = (ctx: Ctx, t: Query, group?: string) => new Writer(t, ctx.ws, { id: ctx.user.id, name: ctx.visiting ? `${ctx.user.name} (поддержка)` : ctx.user.name }, group, guard(ctx));

export async function runOps(ctx: Ctx, ops: Op[]) {
  if (!Array.isArray(ops) || !ops.length || ops.length > 1000) throw new HttpError(400, 'Нет изменений');
  return tx(async (t) => {
    const w = writer(ctx, t), records: { entity: EntityName; record: Rec }[] = [];
    for (const o of ops) {
      if (!isEntity(o?.entity)) throw new HttpError(400, 'Неизвестный вид записи');
      if (o.op !== 'create' && typeof o.id !== 'string') throw new HttpError(400, 'Не указана запись');
      const data = { ...(o.data || {}) };
      if (o.entity === 'post_comments') data.author = w.actor.name;
      if (o.entity === 'posts' && 'url' in data && !('url_auto' in data)) data.url_auto = false;
      const record = o.op === 'create' ? await w.create(o.entity, data) : o.op === 'update' ? await w.update(o.entity, o.id!, data) : o.op === 'delete' ? await w.remove(o.entity, o.id!)
        : o.op === 'restore' ? await w.restore(o.entity, o.id!) : o.op === 'replace' ? await w.replace(o.entity, o.id!, String(o.with)) : null;
      if (!record) throw new HttpError(400, 'Неизвестное действие');
      records.push({ entity: o.entity, record });
    }
    return { records, group: w.group };
  });
}

/** Отмена последнего действия пользователя. Поле, которое после этого поменял кто-то ещё, не трогаем. */
export async function undo(ctx: Ctx) {
  return tx(async (t) => {
    const [g] = await t("select group_id from audit_log where workspace_id = $1 and user_id = $2 and not undone and op not in ('undo', 'login') order by id desc limit 1", [ctx.ws, ctx.user.id]);
    if (!g) throw new HttpError(404, 'Отменять нечего');
    const rows = await t('select * from audit_log where workspace_id = $1 and group_id = $2 order by id desc', [ctx.ws, g.group_id]);
    const w = writer(ctx, t);
    for (const r of rows) {
      const e = r.entity as EntityName;
      if (!isEntity(e)) continue;
      const cur = await w.get(e, r.record_id);
      if (!cur) continue;
      if (r.op === 'create') { if (!cur.deleted_at) await w.remove(e, cur.id); }
      else if (r.op === 'delete') { if (cur.deleted_at) await w.restore(e, cur.id); }
      else if (r.op === 'restore') { if (!cur.deleted_at) await w.remove(e, cur.id); }
      else if (r.op === 'update') {
        const back = Object.fromEntries(Object.entries(r.before || {}).filter(([k]) => equal(cur[k], r.after?.[k])));
        if (Object.keys(back).length) await w.update(e, cur.id, back);
      }
    }
    await t('update audit_log set undone = true where workspace_id = $1 and group_id = any($2)', [ctx.ws, [g.group_id, w.group]]);
    return { count: rows.length, title: rows[0]?.title };
  });
}

export async function loadDataset(ws: string, run: Query = q): Promise<Dataset> {
  const ds = emptyDataset();
  for (const e of ENTITY_NAMES) ds[e] = (await run<Rec>(`select * from ${e} where workspace_id = $1 and deleted_at is null order by created_at, id`, [ws])).map(({ workspace_id: _w, ...r }: any) => r);
  for (const e of ['projects', 'platforms', 'metrics', 'options', 'project_platforms', 'stages', 'tasks'] as EntityName[]) ds[e].sort((a, b) => (a.sort ?? 1e9) - (b.sort ?? 1e9));
  // Записи удалённого проекта скрыты вместе с ним и вернутся при восстановлении.
  const live = new Set(ds.projects.map((p) => p.id));
  for (const e of ENTITY_NAMES) if (e !== 'projects' && def(e).project !== 'none') ds[e] = ds[e].filter((r) => !r.project_id || live.has(r.project_id));
  return ds;
}
/** То, что пользователь вправе видеть: лишнее вырезается на сервере, а не прячется на экране. */
export function visible(ctx: Ctx, ds: Dataset): Dataset {
  if (ctx.role === 'owner') return ds;
  const out = emptyDataset();
  for (const e of ENTITY_NAMES) {
    const d = def(e);
    if (d.read && !d.read.includes(ctx.role)) continue;
    let rows = ds[e];
    if (e === 'projects') rows = rows.filter((r) => ctx.projects!.has(r.id) && !(ctx.role === 'client' && r.archived));
    else if (d.project !== 'none') rows = rows.filter((r) => (r.project_id ? ctx.projects!.has(r.project_id) : !(ctx.role === 'client' && e === 'sprints')));
    if (ctx.role === 'client') {
      if (e === 'insights') rows = rows.filter((r) => r.approved);
      const hide = Object.entries(d.fields).filter(([, f]) => f.internal).map(([k]) => k);
      rows = rows.map((r) => { const c = { ...r }; for (const k of hide) delete c[k]; return c as Rec; });
    }
    out[e] = rows;
  }
  return out;
}

/** Повторяющиеся задачи: следующая появляется, когда прошлая выполнена или наступил её срок. */
export async function rollRepeats(ws: string) {
  const today = todayIn('Europe/Moscow');
  const due = await q(`select t.id from tasks t left join options o on o.workspace_id = t.workspace_id and o.id = t.status_id where t.workspace_id = $1 and t.deleted_at is null and t.repeat in ('day','week','month') and t.due_date is not null and (t.due_date <= $2 or o.role = 'done')`, [ws, today]);
  for (const { id } of due) {
    await tx(async (t) => {
      const w = new Writer(t, ws, { id: null, name: 'Повтор задач' }, undefined, undefined, false);
      const x = await w.get('tasks', id, true);
      if (!x || x.deleted_at || !['day', 'week', 'month'].includes(x.repeat)) return;
      const step = (d: string, n: number) => (x.repeat === 'day' ? addDays(d, n) : x.repeat === 'week' ? addDays(d, 7 * n) : addMonthsDay(d, n));
      let n = 1;
      while (step(x.due_date, n) < today && n < 2000) n++;
      const next = step(x.due_date, n);
      const [st] = await t("select id from options where workspace_id = $1 and list = 'task_status' and role = 'new' and deleted_at is null order by sort limit 1", [ws]);
      await w.create('tasks', { ...x, due_date: next, start_date: x.start_date ? addDays(next, -diffDays(x.start_date, x.due_date)) : null, status_id: st?.id ?? null, sprint_id: null, post_id: null, depends_on: null,
        checklist: (x.checklist || []).map((c: any) => ({ ...c, done: false })) });
      await w.update('tasks', id, { repeat: 'none' });
    }).catch((e) => console.error('Повтор задачи', id, e.message));
  }
}
export async function purgeTrash() {
  const old = "deleted_at < now() - interval '30 days'";
  for (const e of ENTITY_NAMES) if (e !== 'projects' && def(e).project !== 'none') await q(`delete from ${e} x using projects p where p.workspace_id = x.workspace_id and p.id = x.project_id and p.${old}`);
  for (const e of [...ENTITY_NAMES, 'reports']) await q(`delete from ${e} where ${old}`);
}
