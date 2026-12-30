import type { Dataset, Rec } from './entities';
import { periodRange, periodTitle, periodWeeks, prevWeeks, type Period } from './dates';
import { change, periodMonth, roleOf, Stats, type Change, type Val } from './calc';
import { periodKey, rank } from './insights';

export const REPORT_BLOCKS: Record<string, string> = {
  cover: 'Обложка', summary: 'Главное за период', metrics: 'Показатели и план', charts: 'Графики по площадкам', funnel: 'Воронка и продажи',
  top: 'Лучшие и слабые публикации', posts: 'Все публикации со ссылками', tasks: 'Что сделано по задачам', conclusions: 'Выводы и план',
};
export interface ReportOptions { period: Period; platforms: string[]; blocks: string[]; summary: string; plan: string; colors?: { accent?: string } }
export interface MetricRow { key: string; name: string; unit: string; value: Val; note?: string; change: Change; plan: Val; done: Val }
export interface PostRow { id: string; date: string; time: string | null; platform: string; format: string; topic: string; url: string; image: string; metric: string; value: Val; pct: Val; median: Val; stats: Record<string, Val> }
export interface Snapshot {
  title: string; period: Period; periodTitle: string; project: { name: string; logo: string | null; color: string; currency: string };
  accent: string; blocks: string[]; summary: string[]; metrics: MetricRow[];
  byPlatform: { id: string; name: string; color: string; metrics: MetricRow[]; weeks: string[]; series: { key: string; name: string; values: Val[] }[] }[];
  funnel: { name: string; value: Val; conv: Val }[]; sales: MetricRow[];
  best: PostRow[]; weak: PostRow[]; few: boolean; posts: PostRow[]; tasks: { title: string; stage: string; date: string }[];
  conclusions: string; conclusionsApproved: boolean; plan: string;
}

export function metricRows(ds: Dataset, st: Stats, project: Rec, platforms: string[], keys: string[], period: Period, mode: 'prev' | 'avg4' | 'plan' = 'prev', platform: string | null = platforms.length === 1 ? platforms[0] : null): MetricRow[] {
  const weeks = periodWeeks(period), month = periodMonth(period);
  return keys.map((k) => ds.metrics.find((m) => m.key === k)).filter((m): m is Rec => !!m && !m.archived).map((m) => {
    const t = st.total(project.id, platforms, m.key, weeks, month);
    const plan = st.plan(project.id, platform, m.key, period);
    return { key: m.key, name: m.name, unit: m.unit, value: t.value, note: t.note, change: change(t.value, st.baseline(project.id, platforms, m.key, period, mode, platform)), plan, done: t.value != null && plan ? (t.value / plan) * 100 : null };
  });
}
/** Показатели, включённые хотя бы на одной из площадок, в порядке из настроек. */
export function metricKeys(ds: Dataset, project: string, platforms: string[]): string[] {
  const out: string[] = [];
  for (const pp of ds.project_platforms) if (pp.project_id === project && platforms.includes(pp.platform_id)) for (const k of pp.metric_keys || []) if (!out.includes(k)) out.push(k);
  return out;
}
export function funnel(st: Stats, project: string, platforms: string[], period: Period) {
  const steps: [string, string][] = [['reach', 'Охват'], ['clicks', 'Переходы на сайт'], ['leads', 'Заявки'], ['sales', 'Продажи']];
  const weeks = periodWeeks(period), month = periodMonth(period);
  // В воронке за несколько недель охват нужен суммой, иначе конверсия первого шага завышена.
  const vals = steps.map(([k]) => {
    if (k !== 'reach') return st.total(project, platforms, k, weeks, month).value;
    if (month && st.exactMonth(project, platforms, k, month)) return st.total(project, platforms, k, weeks, month).value;
    const s = st.series(project, platforms, k, weeks).filter((v): v is number => v != null);
    return s.length ? s.reduce((a, b) => a + b, 0) : null;
  });
  return steps.map(([, name], i) => ({ name, value: vals[i], conv: i && vals[i] != null && vals[i - 1] ? (vals[i]! / vals[i - 1]!) * 100 : null }));
}
export const mediaSrc = (m: any): string => (typeof m === 'string' ? m : m?.file ? `/api/files/${m.file}` : m?.url || '');

export function buildReport(ds: Dataset, project: Rec, o: ReportOptions): Snapshot {
  const st = new Stats(ds), own = st.platforms(project.id), platforms = own.filter((p) => o.platforms.includes(p));
  // Общий план проекта относится ко всем площадкам сразу: для части площадок его не показываем.
  const one = platforms.length === own.length ? null : platforms.length === 1 ? platforms[0] : 'часть';
  const pl = (id: string) => ds.platforms.find((p) => p.id === id), opt = (id: string) => ds.options.find((x) => x.id === id)?.name || '';
  const weeks = periodWeeks(o.period), r = rank(ds, project.id, o.period, platforms), [a, b] = periodRange(o.period);
  const row = (x: (typeof r.all)[0]): PostRow => ({
    id: x.post.id, date: x.post.date, time: x.post.time, platform: pl(x.post.platform_id)?.name || '', format: opt(x.post.format_id), topic: x.post.topic, url: x.post.url || '',
    image: mediaSrc((x.post.media || [])[0]), metric: x.metric === 'reach' ? 'Охват' : 'Просмотры', value: x.value, pct: x.pct, median: x.median,
    stats: Object.fromEntries(['reach', 'views', 'reactions', 'comments', 'reposts', 'saves', 'clicks', 'leads'].map((k) => [k, x.stats?.[k] ?? null])),
  });
  const keys = metricKeys(ds, project.id, platforms), chartWeeks = [...prevWeeks(weeks, Math.max(0, 8 - weeks.length)), ...weeks];
  const ins = ds.insights.find((i) => i.project_id === project.id && i.period_key === periodKey(o.period) && i.approved);
  return {
    title: `${o.period.kind === 'month' ? 'Отчёт за месяц' : 'Отчёт за период'} · ${project.name}`, period: o.period, periodTitle: periodTitle(o.period),
    project: { name: project.name, logo: project.logo || null, color: project.color || '#34729F', currency: project.currency || '' },
    accent: o.colors?.accent || project.color || '#34729F', blocks: o.blocks.filter((x) => x in REPORT_BLOCKS), summary: o.summary.split('\n').map((s) => s.replace(/^[•\-\s]+/, '').trim()).filter(Boolean),
    metrics: metricRows(ds, st, project, platforms, keys, o.period, 'prev', one),
    byPlatform: platforms.map((p) => {
      const ks = metricKeys(ds, project.id, [p]);
      return { id: p, name: pl(p)?.name || '', color: pl(p)?.color || '#34729F', metrics: metricRows(ds, st, project, [p], ks, o.period), weeks: chartWeeks,
        series: ks.slice(0, 2).map((k) => ({ key: k, name: ds.metrics.find((m) => m.key === k)?.name || k, values: st.series(project.id, [p], k, chartWeeks) })) };
    }),
    funnel: funnel(st, project.id, platforms, o.period), sales: metricRows(ds, st, project, platforms, ['sales', 'revenue', 'avg_check'], o.period, 'prev', one),
    best: r.best.map(row), weak: r.weak.map(row), few: r.few, posts: r.all.map(row),
    tasks: ds.tasks.filter((t) => t.project_id === project.id && t.due_date && t.due_date >= a && t.due_date <= b && roleOf(ds, t.status_id) === 'done')
      .map((t) => ({ title: t.title, stage: ds.stages.find((s) => s.id === t.stage_id)?.name || '', date: t.due_date })),
    conclusions: ins?.text || '', conclusionsApproved: !!ins, plan: o.plan,
  };
}
/** Главное за период: до пяти пунктов по самым заметным изменениям. */
export function draftSummary(ds: Dataset, project: Rec, period: Period, platforms: string[], f: (v: Val, unit: string) => string, pct: (v: Val) => string): string {
  const st = new Stats(ds), rows = metricRows(ds, st, project, platforms, metricKeys(ds, project.id, platforms), period).filter((r) => r.value != null);
  const lines = rows.filter((r) => r.change.pct != null).sort((x, y) => Math.abs(y.change.pct!) - Math.abs(x.change.pct!)).slice(0, 3).map((r) => `${r.name}: ${f(r.value, r.unit)} (${pct(r.change.pct)} к прошлому периоду)`);
  const done = rows.filter((r) => r.done != null).sort((x, y) => y.done! - x.done!)[0];
  if (done) lines.push(`${done.name}: план выполнен на ${Math.round(done.done!)} %`);
  const rk = rank(ds, project.id, period, platforms);
  lines.push(rk.best[0] ? `Лучшая публикация: «${rk.best[0].post.topic}» (${pct(rk.best[0].pct)} к обычному результату)` : `Вышло публикаций: ${rk.all.length}`);
  return lines.slice(0, 5).join('\n');
}
