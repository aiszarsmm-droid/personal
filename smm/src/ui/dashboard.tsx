'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, ChevronDown, Circle, Clock, Database, Info, Plus, X } from 'lucide-react';
import { api, attempt, remove, update, useStore, useView } from './store';
import { Card, cx, Delta, Empty, Logo, plural, safeUrl, Spark, Status, tone } from './kit';
import { attention, type Alert } from '@/shared/attention';
import { change, fmtNum, roleOf, Stats } from '@/shared/calc';
import { addDays, diffDays, fmt, monday, prevWeeks, todayIn, WD, weekday } from '@/shared/dates';
import { DATE_KIND, PRIORITY, type Rec } from '@/shared/entities';
import { useOptions } from './forms';
import { metricKeys, metricRows, mediaSrc } from '@/shared/report';
import { NewDate, NewPost } from './forms';
import { PrevFilled } from './analytics';

export function useGo() {
  const r = useRouter(), s = useStore();
  return (a: Alert['go'], project?: string | null) => {
    if (project && s.project !== project) s.set({ project });
    if (a.week) s.set({ period: { kind: 'week', start: a.week } });
    r.push(`/${a.page}${a.id ? `?id=${a.id}` : a.platform ? `?platform=${a.platform}` : ''}`);
  };
}
const LV = { red: ['var(--down)', AlertTriangle], yellow: ['#a8740f', Clock], gray: ['#7a8ea3', Info] } as const;

export function Dashboard() {
  const v = useView(), alerts = useMemo(() => attention(v.ds, v.projects), [v.ds, v.projects]);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-5"><h1 className="sr-only">Дашборд</h1>
    {v.admin && <Conflicts />}{v.edit && <Found />}
    {!v.show && v.role !== 'client' && <Attention alerts={alerts} />}
    {v.current && <Summary p={v.current} />}
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2"><TodayPosts /><TodayTasks /></div>
    {!v.current && <Dynamics />}
    <Dates />
  </div>;
}
function Attention({ alerts }: { alerts: Alert[] }) {
  const v = useView(), go = useGo(), [all, setAll] = useState(false), seen = useStore((s) => s.seen), look = useStore((s) => s.look), list = all ? alerts : alerts.slice(0, 6), red = alerts.filter((a) => a.level === 'red').length;
  const fresh = alerts.some((a) => a.level === 'red' && !seen[a.key]);
  useEffect(() => { const t = setTimeout(() => look(alerts.filter((a) => a.level === 'red' && !useStore.getState().seen[a.key]).map((a) => a.key)), 9000); return () => clearTimeout(t); }, [alerts, look]);
  if (!alerts.length) return <Card className="glow-up"><div className="flex items-center gap-3"><CheckCircle2 className="text-up" /><div><h2 className="text-lg">Всё под контролем</h2><p className="text-mute">Просроченных задач, рискованных публикаций и пропущенных цифр нет.</p></div></div></Card>;
  return <Card className={cx(red > 0 && 'glow-down', fresh && 'pulse')} title="Требует внимания" right={<span className="text-mute">{red ? `${red} срочно, ` : ''}всего {alerts.length}</span>}>
    <ul className="-mx-2 grid gap-0.5">{list.map((a) => { const [c, I] = LV[a.level], p = v.ds.projects.find((x) => x.id === a.project_id); return <li key={a.key}><button className="flex w-full items-start gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/80" onClick={() => go(a.go, a.project_id)}>
      <I size={18} className="mt-0.5 flex-none" style={{ color: c }} aria-label={{ red: 'Срочно', yellow: 'Скоро', gray: 'К сведению' }[a.level]} /><span className="min-w-0 flex-1"><b className="font-medium">{a.kind}</b><span className="block text-mute sm:ml-2 sm:inline">{a.text}</span></span>{!v.current && p && <span className="hidden max-w-48 items-center gap-2 text-[.85rem] text-mute md:flex"><Logo p={p} size={20} /><span className="truncate">{p.name}</span></span>}</button></li>; })}</ul>
    {alerts.length > 6 && <button className="btn ghost sm mt-1" onClick={() => setAll(!all)}><ChevronDown size={16} className={all ? 'rotate-180' : ''} />{all ? 'Свернуть' : `Показать ещё ${alerts.length - 6}`}</button>}
  </Card>;
}
function Summary({ p }: { p: Rec }) {
  const v = useView(), go = useGo(), st = useMemo(() => new Stats(v.ds), [v.ds]), pls = st.platforms(p.id), rows = metricRows(v.ds, st, p, pls, metricKeys(v.ds, p.id, pls).slice(0, 12), v.period), have = rows.filter((r) => r.value != null);
  if (!pls.length) return <Card><Empty title="У проекта пока нет площадок" text="Добавьте площадки и показатели в настройках проекта.">{v.admin && <button className="btn primary" onClick={() => go({ page: 'settings' })}>Открыть настройки</button>}</Empty></Card>;
  if (!have.length) return <Card><Empty icon={<Database />} title="За этот период аналитика ещё не заполнена" text={v.admin ? 'Выберите другой период вверху или внесите цифры.' : 'Выберите другой период вверху экрана.'}>{v.admin && <button className="btn primary" onClick={() => go({ page: 'analytics' })}>Внести цифры</button>}<PrevFilled st={st} p={p} pls={pls} /></Empty></Card>;
  return <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">{have.slice(0, 8).map((r) => <button key={r.key} onClick={() => go({ page: 'analytics' })} className={cx('card lift flex min-w-0 flex-col p-4 text-left', r.change.pct != null && r.change.pct >= 5 && 'glow-up', r.change.pct != null && r.change.pct <= -5 && 'glow-down')}><span className="text-mute">{r.name}</span><span className="mt-1 block truncate text-[1.65rem] leading-tight font-semibold">{fmtNum(r.value, r.unit, p.currency)}</span><Delta c={r.change} unit={r.unit} currency={p.currency} />{r.done != null && <span className="mt-1 block text-[.82rem] text-mute">План: {Math.round(r.done)} %</span>}</button>)}</div>;
}
const byProject = (v: ReturnType<typeof useView>) => new Set(v.projects.map((p) => p.id));

function TodayPosts() {
  const v = useView(), go = useGo(), ids = byProject(v), [add, setAdd] = useState(false), posts = v.ds.posts.filter((p) => ids.has(p.project_id) && p.date === todayIn(v.projects.find((x) => x.id === p.project_id)?.timezone) && roleOf(v.ds, p.status_id) !== 'cancelled').sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  return <Card title="Сегодня опубликовать" right={<span className="text-mute">{posts.length || ''}</span>}>{add && <NewPost onClose={() => setAdd(false)} />}
    {posts.length ? <ul className="-mx-2">{posts.map((p) => { const pr = v.projects.find((x) => x.id === p.project_id)!, pl = v.ds.platforms.find((x) => x.id === p.platform_id), im = mediaSrc((p.media || [])[0]); return <li key={p.id}><button className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/80" onClick={() => go({ page: 'content', id: p.id }, v.current ? null : undefined)}>
      <span className="w-11 flex-none font-semibold">{p.time || '—'}</span>{im && !/mp4|webm/.test((p.media || [])[0]?.mime || '') ? <img src={im} alt="" className="size-9 flex-none rounded-lg object-cover" /> : !v.current && <Logo p={pr} size={30} />}<span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.topic}</span><span className="block truncate text-[.85rem] text-mute">{[!v.current && pr.name, pl?.name, v.ds.options.find((o) => o.id === p.format_id)?.name].filter(Boolean).join(' · ')}</span></span><Status o={v.ds.options.find((o) => o.id === p.status_id)} /></button></li>; })}</ul>
      : <Empty title="На сегодня публикаций нет">{v.edit && <button className="btn sm" onClick={() => setAdd(true)}><Plus size={16} />Запланировать</button>}</Empty>}</Card>;
}
export function DoneButton({ t, onDone }: { t: Rec; onDone?: () => void }) {
  const v = useView(), st = useOptions('task_status'), done = roleOf(v.ds, t.status_id) === 'done', to = st.find((s) => s.role === (done ? 'work' : 'done'));
  return <button disabled={!v.edit || !to} aria-label={done ? `Вернуть в работу: ${t.title}` : `Выполнено: ${t.title}`} className={cx('flex-none rounded-full p-0.5 transition-colors', done ? 'text-up' : 'text-mute enabled:hover:text-up')} onClick={(e) => { e.stopPropagation(); const go = () => update('tasks', t.id, { status_id: to!.id }, done ? 'Задача снова в работе' : 'Задача выполнена'); if (onDone && !done) { onDone(); setTimeout(go, 480); } else void go(); }}>{done ? <CheckCircle2 size={21} /> : <Circle size={21} />}</button>;
}
const PR: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
export const sortTasks = (a: Rec, b: Rec) => (PR[a.priority] ?? 2) - (PR[b.priority] ?? 2) || (a.due_date || '9').localeCompare(b.due_date || '9');
function TodayTasks() {
  const v = useView(), go = useGo(), ids = byProject(v), today = todayIn(), [out, setOut] = useState<Record<string, 1>>({});
  const tasks = v.ds.tasks.filter((t) => ids.has(t.project_id) && t.due_date && t.due_date <= today && !['done', 'hold'].includes(roleOf(v.ds, t.status_id))).sort(sortTasks);
  return <Card title="Задачи на сегодня" right={<span className="text-mute">{tasks.length || ''}</span>}>{tasks.length ? <ul className="-mx-2">{tasks.map((t) => <li key={t.id} className={cx('flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-white/80', out[t.id] && 'done-out')}><DoneButton t={t} onDone={() => setOut((o) => ({ ...o, [t.id]: 1 }))} /><button className="min-w-0 flex-1 py-0.5 text-left" onClick={() => go({ page: 'tasks', id: t.id })}><span className="block truncate font-medium">{t.title}</span><span className="block truncate text-[.85rem] text-mute">{!v.current && `${v.projects.find((p) => p.id === t.project_id)?.name} · `}{t.due_date < today ? <span className="text-down">просрочена на {plural(diffDays(t.due_date, today), 'день', 'дня', 'дней')}</span> : 'сегодня'}</span></button>{['urgent', 'high'].includes(t.priority) && <span className="chip" style={tone(t.priority === 'urgent' ? '#b82e48' : '#a8740f')}>{PRIORITY[t.priority]}</span>}</li>)}</ul> : <Empty title="На сегодня всё сделано" />}</Card>;
}
function Dynamics() {
  const v = useView(), s = useStore(), r = useRouter(), st = useMemo(() => new Stats(v.ds), [v.ds]), cur = monday(todayIn()), base = v.period.kind === 'week' ? v.period.start : addDays(cur, -7);
  // Текущая неделя обычно ещё не заполнена, поэтому показываем последнюю заполненную.
  const last = (p: string) => { const pl = st.platforms(p); for (let i = 0, w = base; i < 3; i++, w = addDays(w, -7)) if (pl.some((x) => st.hasWeek(p, x, w))) return w; return base; };
  const cols = [['reach', 'Охват'], ['leads', 'Заявки'], ['sales', 'Продажи']] as const;
  return <Card dense title="Динамика по проектам" right={<span className="text-[.85rem] text-mute">к прошлой неделе</span>}><div className="-mx-5 overflow-x-auto px-5"><table className="tbl min-w-[44rem]"><thead><tr><th>Проект</th><th>Неделя</th>{cols.map(([k, n]) => <th key={k} className="num">{n}</th>)}<th>Охват, 8 недель</th></tr></thead>
    <tbody>{v.projects.map((p) => { const w = last(p.id), pl = st.platforms(p.id), open = () => { s.set({ project: p.id, period: { kind: 'week', start: w } }); r.push('/analytics'); }; return <tr key={p.id} className="cursor-pointer" onClick={open}><td><button className="flex items-center gap-2.5 text-left font-medium"><Logo p={p} size={28} />{p.name}</button></td><td className="text-[.85rem] whitespace-nowrap text-mute">{fmt(w).slice(0, 5)}–{fmt(addDays(w, 6)).slice(0, 5)}</td>
      {cols.map(([k]) => { const val = st.week(p.id, pl, k, w), c = change(val, st.week(p.id, pl, k, addDays(w, -7))); return <td key={k} className="num"><b className="block font-semibold">{fmtNum(val)}</b>{val != null && <Delta c={c} base="нет базы" />}</td>; })}<td><Spark values={st.series(p.id, pl, 'reach', [...prevWeeks([w], 7), w])} color={p.color} /></td></tr>; })}</tbody></table></div></Card>;
}
function Dates() {
  const v = useView(), today = todayIn(), ids = byProject(v), [add, setAdd] = useState(false), list = v.ds.important_dates.filter((d) => (!d.project_id || ids.has(d.project_id)) && d.date >= today && d.date <= addDays(today, 30)).sort((a, b) => a.date.localeCompare(b.date));
  return <Card title="Ближайшие даты" right={<span className="flex items-center gap-2 text-[.85rem] text-mute">30 дней вперёд{v.edit && <button className="btn sm icon" aria-label="Добавить дату" onClick={() => setAdd(true)}><Plus size={16} /></button>}</span>}>{add && <NewDate onClose={() => setAdd(false)} />}{list.length ? <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{list.map((d) => { const n = diffDays(today, d.date); return <li key={d.id} className="group flex items-center gap-3"><span className="grid size-13 flex-none place-content-center rounded-2xl bg-white text-center leading-tight"><b className="text-lg font-semibold">{+d.date.slice(8)}</b><span className="text-[.75rem] text-mute">{WD[weekday(d.date)]}</span></span><span className="min-w-0 flex-1"><span className="block truncate font-medium">{d.title}</span><span className="block truncate text-[.85rem] text-mute">{n ? `через ${plural(n, 'день', 'дня', 'дней')}` : 'сегодня'} · {d.project_id ? v.projects.find((p) => p.id === d.project_id)?.name : DATE_KIND[d.kind] || 'Все проекты'}</span></span>{v.edit && (d.project_id || v.role === 'owner') && <button className="p-1.5 text-mute opacity-0 group-hover:opacity-100 hover:text-down focus:opacity-100" aria-label={`Удалить дату ${d.title}`} onClick={() => remove('important_dates', d.id)}><X size={15} /></button>}</li>; })}</ul> : <Empty title="Ближайший месяц без важных дат" text="Добавьте праздники, запуски и созвоны, и платформа напомнит о них заранее." />}</Card>;
}
function Found() {
  const s = useStore(), v = useView(), list = (s.boot?.found || []).filter((f) => v.projects.some((p) => p.id === f.project_id));
  if (!list.length) return null;
  const say = async (id: string, yes: boolean) => { if (await attempt(() => api(`found/${id}`, 'POST', { yes }), yes ? 'Ссылка добавлена' : 'Понятно, это другой пост')) await s.load(); };
  return <Card title="Нашёл пост, это он?"><ul className="grid gap-4">{list.slice(0, 5).map((f) => <li key={f.id} className="flex flex-wrap items-center gap-3"><div className="min-w-60 flex-1"><p>В плане: <b className="font-medium">{v.ds.posts.find((p) => p.id === f.post_id)?.topic}</b></p><p className="clamp2 text-mute">{f.text || 'Публикация без текста'}</p><a className="text-accent hover:underline" href={safeUrl(f.url)} target="_blank" rel="noreferrer">{f.url}</a></div><button className="btn sm primary" onClick={() => say(f.id, true)}>Да, это он</button><button className="btn sm" onClick={() => say(f.id, false)}>Нет</button></li>)}</ul></Card>;
}
const label = (x: any): string => (x == null || x === '' ? 'пусто' : typeof x === 'object' ? Object.entries(x).map(([k, y]) => `${k}: ${y ?? 'пусто'}`).join(', ') : /^\d{4}-\d\d-\d\d$/.test(x) ? fmt(x) : String(x));
function Conflicts() {
  const s = useStore(), v = useView(), list = s.boot?.conflicts || [];
  if (!list.length) return null;
  const pick = async (c: any, take: string) => { if (await attempt(() => api('conflicts', 'POST', { mapping_id: c.mapping_id, record_id: c.record_id, take }), 'Версия выбрана')) await s.load(); };
  const nice = (x: any) => v.ds.options.find((o) => o.id === x)?.name || v.ds.projects.find((o) => o.id === x)?.name || v.ds.platforms.find((o) => o.id === x)?.name || label(x);
  return <Card title="Строку изменили и в таблице, и на платформе"><ul className="grid gap-4">{list.map((c) => { const r = (v.ds as any)[c.entity]?.find((x: Rec) => x.id === c.record_id); const diff = Object.keys(c.conflict).filter((k) => JSON.stringify(c.conflict[k]) !== JSON.stringify(k === 'values' ? Object.fromEntries(Object.keys(c.conflict.values || {}).map((m) => [m, r?.values?.[m] ?? null])) : r?.[k] ?? null)); return <li key={c.record_id}><p className="mb-2 font-medium">{r?.title || r?.topic || r?.name || 'Аналитика'}</p><div className="grid gap-3 sm:grid-cols-2">{([['platform', 'На платформе', r], ['table', 'В таблице', c.conflict]] as const).map(([k, n, x]) => <div key={k} className="rounded-xl bg-white p-3"><p className="text-[.85rem] text-mute">{n}</p>{diff.map((d) => <p key={d} className="clamp3">{nice(x?.[d])}</p>)}<button className="btn sm mt-2" onClick={() => pick(c, k)}>Оставить эту</button></div>)}</div></li>; })}</ul></Card>;
}
