import type { Dataset, Rec } from './entities';
import { addDays, monthOfWeek, periodWeeks, prevWeeks, weeksOfMonth, type Day, type Period } from './dates';

export type Val = number | null;
export type Values = Record<string, Val | undefined>;
export interface Total { value: Val; note?: string; growth?: Val }
export type CompareMode = 'prev' | 'avg4' | 'plan';
export interface Change { base: Val; diff: Val; pct: Val }

const CALC: Record<string, [string, string, number]> = {
  er: ['interactions', 'reach', 100],
  cr: ['leads', 'clicks', 100],
  avg_check: ['revenue', 'sales', 1],
};
const sum = (a: Val[]): Val => { const x = a.filter((v): v is number => v != null); return x.length ? x.reduce((s, v) => s + v, 0) : null; };
const avg = (a: Val[]): Val => { const x = a.filter((v): v is number => v != null); return x.length ? x.reduce((s, v) => s + v, 0) / x.length : null; };
const last = (a: Val[]): Val => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
export const ratio = (a: Val, b: Val, k = 1): Val => (a == null || b == null || b === 0 ? null : (a / b) * k);

/** Если взаимодействия не внесены одной цифрой, складываем реакции, комментарии, репосты и сохранения. */
export function base(v: Values | undefined, key: string): Val {
  if (!v) return null;
  if (v[key] != null) return v[key]!;
  if (key === 'interactions') return sum(['reactions', 'comments', 'reposts', 'saves'].map((k) => v[k] ?? null));
  return null;
}

export class Stats {
  private idx = new Map<string, Values>();
  private agg = new Map<string, string>();
  constructor(private ds: Dataset) {
    for (const r of ds.period_stats) if (!r.deleted_at) this.idx.set(`${r.project_id}|${r.platform_id}|${r.period_type}|${r.start_date}`, r.values || {});
    for (const m of ds.metrics) this.agg.set(m.key, m.agg);
  }
  get(project: string, platform: string, type: 'week' | 'month', start: Day) {
    return this.idx.get(`${project}|${platform}|${type}|${start}`);
  }
  hasWeek(project: string, platform: string, w: Day) {
    return Object.values(this.get(project, platform, 'week', w) || {}).some((v) => v != null);
  }
  platforms(project: string): string[] {
    return this.ds.project_platforms.filter((p) => p.project_id === project && !p.deleted_at).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)).map((p) => p.platform_id);
  }
  /** Значение показателя за одну неделю по набору площадок. */
  week(project: string, platforms: string[], key: string, w: Day): Val {
    const rows = platforms.map((p) => this.get(project, p, 'week', w));
    return combine(rows, key, this.agg.get(key));
  }
  series(project: string, platforms: string[], key: string, weeks: Day[]): Val[] {
    return weeks.map((w) => this.week(project, platforms, key, w));
  }
  /** Есть ли точное месячное значение, внесённое отдельной строкой. */
  exactMonth(project: string, platforms: string[], key: string, month: string) {
    return platforms.length > 0 && platforms.every((p) => base(this.get(project, p, 'month', month + '-01'), key) != null);
  }
  total(project: string, platforms: string[], key: string, weeks: Day[], month?: string): Total {
    const agg = this.agg.get(key) || 'sum';
    if (agg === 'calc') {
      const [a, b, k] = CALC[key] || ['', '', 1];
      if (key === 'er') {
        const byWeek = avg(this.series(project, platforms, 'er', weeks));
        if (byWeek != null) return { value: byWeek, note: weeks.length > 1 ? 'среднее по неделям' : undefined };
      }
      // Знаменатель и числитель берём только с площадок, где есть оба числа.
      const pairs = platforms.map((p) => [this.total(project, [p], a, weeks, month).value, this.total(project, [p], b, weeks, month).value] as const).filter(([x, y]) => x != null && y != null);
      return { value: ratio(sum(pairs.map((x) => x[0])), sum(pairs.map((x) => x[1])), k) };
    }
    let exact = false;
    const per = platforms.map((p) => {
      const m = month ? base(this.get(project, p, 'month', month + '-01'), key) : null;
      if (m != null) { exact = true; return m; }
      const s = this.series(project, [p], key, weeks);
      return agg === 'sum' ? sum(s) : agg === 'last' ? last(s) : avg(s);
    });
    const filled = per.filter((v) => v != null).length;
    const value = agg === 'avg' ? avg(per) : sum(per);
    const notes: string[] = [];
    if (agg === 'reach' && value != null) {
      if (exact) notes.push('за месяц'); else if (weeks.length > 1) notes.push('в среднем за неделю');
      if (filled > 1) notes.push('без учёта пересечений');
    }
    const out: Total = { value, note: notes.join(', ') || undefined };
    if (agg === 'last') {
      const before = sum(platforms.map((p) => last(this.series(project, [p], key, prevWeeks(weeks, 8)))));
      out.growth = value != null && before != null ? value - before : null;
    }
    return out;
  }
  plan(project: string, platform: string | null, key: string, period: Period): Val {
    const own = this.planOf(project, platform, key, period);
    // У проекта с одной площадкой общий план и план площадки — одно и то же.
    if (own != null || this.platforms(project).length !== 1) return own;
    return this.planOf(project, platform ? null : this.platforms(project)[0], key, period);
  }
  private planOf(project: string, platform: string | null, key: string, period: Period): Val {
    const g = this.ds.goals.filter((x) => !x.deleted_at && x.project_id === project && x.metric_key === key && (x.platform_id || null) === platform);
    const pick = (type: string, start: Day): Val => (g.find((x) => x.period_type === type && x.start_date === start) || g.find((x) => x.period_type === type && !x.start_date))?.plan ?? null;
    if (period.kind === 'month') {
      const m = pick('month', period.month + '-01');
      if (m != null) return m;
    }
    const per = periodWeeks(period).map((w) => pick('week', w));
    if (per.some((v) => v == null)) return null;
    const agg = this.agg.get(key) || 'sum';
    return agg === 'sum' ? sum(per) : agg === 'last' ? last(per) : avg(per);
  }
  baseline(project: string, platforms: string[], key: string, period: Period, mode: CompareMode, platform: string | null = platforms.length === 1 ? platforms[0] : null): Val {
    const weeks = periodWeeks(period);
    if (mode === 'plan') return this.plan(project, platform, key, period);
    if (mode === 'avg4') {
      const s = this.series(project, platforms, key, prevWeeks(weeks, 4));
      const a = avg(s);
      return a != null && (this.agg.get(key) || 'sum') === 'sum' ? a * weeks.length : a;
    }
    if (period.kind === 'month') {
      const pm = monthOfWeek(prevWeeks([weeksOfMonth(period.month)[0]], 1)[0]);
      // Точный месячный охват сравниваем только с таким же точным, иначе сравнение нечестное.
      if (platforms.some((p) => base(this.get(project, p, 'month', period.month + '-01'), key) != null)) {
        return this.exactMonth(project, platforms, key, pm) ? this.total(project, platforms, key, weeksOfMonth(pm), pm).value : null;
      }
    }
    return this.total(project, platforms, key, prevWeeks(weeks)).value;
  }
}

function combine(rows: (Values | undefined)[], key: string, agg = 'sum'): Val {
  if (agg === 'calc') {
    const [a, b, k] = CALC[key] || ['', '', 1];
    const pairs = rows.map((r) => [base(r, a), base(r, b)] as const).filter(([x, y]) => x != null && y != null);
    return ratio(sum(pairs.map((x) => x[0])), sum(pairs.map((x) => x[1])), k);
  }
  const v = rows.map((r) => base(r, key));
  return agg === 'avg' ? avg(v) : sum(v);
}

/** Изменение к базе. Ноль или пусто в базе — процента нет («нет базы для сравнения»). */
export function change(value: Val, b: Val): Change {
  if (value == null || b == null) return { base: b, diff: null, pct: null };
  return { base: b, diff: value - b, pct: b === 0 ? null : ((value - b) / Math.abs(b)) * 100 };
}
export const periodMonth = (p: Period) => (p.kind === 'month' ? p.month : undefined);

export function median(a: number[]): Val {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/* ---------- Публикации ---------- */
export const STAT_KEYS = ['reach', 'views', 'reactions', 'comments', 'reposts', 'saves', 'clicks', 'leads'] as const;
export function latestStats(ds: Dataset): Map<string, Rec> {
  const m = new Map<string, Rec>();
  for (const s of ds.post_stats) {
    if (s.deleted_at) continue;
    const c = m.get(s.post_id);
    if (!c || `${s.measured_at || ''}${s.updated_at}` > `${c.measured_at || ''}${c.updated_at}`) m.set(s.post_id, s);
  }
  return m;
}
export const roleOf = (ds: Dataset, id?: string | null): string => (id && ds.options.find((o) => o.id === id)?.role) || 'work';

export interface PostResult { post: Rec; stats?: Rec; metric: 'reach' | 'views'; value: Val; median: Val; sample: number; pct: Val }
/** Сравнение публикации с медианой той же площадки и формата за 8 недель до её недели. */
export function postResult(ds: Dataset, stats: Map<string, Rec>, post: Rec): PostResult {
  const s = stats.get(post.id);
  const metric = s?.reach != null ? 'reach' : 'views';
  const from = post.date ? addDays(post.date, -56) : '';
  const peers = ds.posts.filter((p) => !p.deleted_at && p.id !== post.id && p.project_id === post.project_id && p.platform_id === post.platform_id && (p.format_id || null) === (post.format_id || null) &&
    p.date && post.date && p.date >= from && p.date <= post.date && roleOf(ds, p.status_id) === 'published')
    .map((p) => stats.get(p.id)?.[metric]).filter((v): v is number => v != null);
  const med = median(peers);
  const value: Val = s?.[metric] ?? null;
  return { post, stats: s, metric, value, median: med, sample: peers.length, pct: change(value, med).pct };
}

/* ---------- Вид чисел ---------- */
const nf = (d: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d });
const SYMBOL: Record<string, string> = { RUB: '₽', USD: '$', EUR: '€', KZT: '₸', TRY: '₺', GBP: '£', GEL: '₾', AMD: '֏' };
export function fmtNum(v: Val | undefined, unit = 'num', currency?: string | null): string {
  if (v == null) return '—';
  if (unit === 'pct') return nf(Math.abs(v) < 10 ? 2 : 1).format(v) + ' %';
  const s = nf(Math.abs(v) < 100 && v % 1 ? 1 : 0).format(v);
  return unit === 'money' ? `${s} ${SYMBOL[currency || ''] || currency || ''}`.trim() : s;
}
export const fmtSigned = (v: number, unit = 'num', currency?: string | null) => (v > 0 ? '+' : v < 0 ? '−' : '') + (unit === 'pct' ? fmtNum(Math.abs(v), 'pct').replace('%', 'п. п.') : fmtNum(Math.abs(v), unit, currency));
export const fmtPct = (v: Val) => (v == null ? '' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${nf(Math.abs(v) < 10 ? 1 : 0).format(Math.abs(v))} %`);
