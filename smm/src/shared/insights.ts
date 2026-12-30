import type { Dataset, Rec } from './entities';
import { periodRange, periodWeeks, type Period } from './dates';
import { change, fmtNum, fmtPct, latestStats, periodMonth, postResult, roleOf, Stats, type PostResult } from './calc';

export const periodKey = (p: Period) => (p.kind === 'month' ? `month:${p.month}` : p.kind === 'week' ? `week:${p.start}` : `range:${p.start}:${p.weeks}`);

export function publishedPosts(ds: Dataset, project: string, period: Period, platforms?: string[]): Rec[] {
  const [a, b] = periodRange(period);
  return ds.posts.filter((p) => !p.deleted_at && p.project_id === project && p.date && p.date >= a && p.date <= b && roleOf(ds, p.status_id) === 'published' && (!platforms || platforms.includes(p.platform_id)))
    .sort((x, y) => `${x.date}${x.time || ''}`.localeCompare(`${y.date}${y.time || ''}`));
}

export interface Ranking { best: PostResult[]; weak: PostResult[]; all: PostResult[]; few: boolean }
export function rank(ds: Dataset, project: string, period: Period, platforms?: string[]): Ranking {
  const stats = latestStats(ds);
  const all = publishedPosts(ds, project, period, platforms).map((p) => postResult(ds, stats, p));
  const cmp = all.filter((r) => r.pct != null).sort((a, b) => b.pct! - a.pct!);
  return { all, best: cmp.filter((r) => r.pct! >= 20).slice(0, 3), weak: cmp.filter((r) => r.pct! <= -20).slice(-3).reverse(), few: cmp.some((r) => r.sample < 5) || (all.length > 0 && !cmp.length) };
}

/** Черновик выводов. Каждая фраза опирается на цифру; причины названы только возможными. */
export function draftInsight(ds: Dataset, project: Rec, period: Period): string {
  const st = new Stats(ds), pls = st.platforms(project.id), r = rank(ds, project.id, period), L: string[] = [];
  const pl = (id: string) => ds.platforms.find((p) => p.id === id)?.name || '';
  const word = (x: PostResult) => (x.metric === 'reach' ? 'охват' : 'просмотры');
  const post = (x: PostResult) => `«${x.post.topic}» (${pl(x.post.platform_id)}) — ${word(x)} ${fmtNum(x.value)}, ${fmtPct(x.pct)} к обычным ${fmtNum(x.median)}`;
  const count = pls.map((p) => [pl(p), r.all.filter((x) => x.post.platform_id === p).length] as const).filter((x) => x[1]);
  L.push('Что вышло', r.all.length ? `• Публикаций: ${r.all.length}${count.length ? ` (${count.map(([n, c]) => `${n} — ${c}`).join(', ')})` : ''}.` : '• Публикаций со статусом «Опубликовано» за период нет.');

  const month = periodMonth(period), weeks = periodWeeks(period);
  const moves = ds.metrics.filter((m) => !m.archived && ['reach', 'views', 'er', 'clicks', 'leads', 'cr', 'sales', 'revenue'].includes(m.key)).map((m) => {
    const v = st.total(project.id, pls, m.key, weeks, month).value;
    return { m, v, c: change(v, st.baseline(project.id, pls, m.key, period, 'prev')) };
  }).filter((x) => x.c.pct != null);
  const metric = (x: (typeof moves)[0]) => `• ${x.m.name}: ${fmtNum(x.v, x.m.unit, project.currency)}, ${fmtPct(x.c.pct)} к прошлому периоду (было ${fmtNum(x.c.base, x.m.unit, project.currency)}).`;
  const up = moves.filter((x) => x.c.pct! >= 5).sort((a, b) => b.c.pct! - a.c.pct!).slice(0, 4);
  const down = moves.filter((x) => x.c.pct! <= -5).sort((a, b) => a.c.pct! - b.c.pct!).slice(0, 4);

  L.push('', 'Что сработало', ...up.map(metric), ...r.best.map((x) => `• ${post(x)}.`));
  if (!up.length && !r.best.length) L.push('• Заметного роста по цифрам нет.');
  L.push('', 'Что просело', ...down.map(metric), ...r.weak.map((x) => `• ${post(x)}.`));
  if (!down.length && !r.weak.length) L.push('• Заметных падений по цифрам нет.');
  if (down.length) {
    const before = publishedPosts(ds, project.id, prevOf(period)).length;
    if (before > r.all.length) L.push(`• Возможная причина: публикаций стало меньше — ${r.all.length} вместо ${before}.`);
  }
  L.push('', 'Что сделать дальше');
  const next: string[] = [];
  if (r.best[0]) {
    const f = ds.options.find((o) => o.id === r.best[0].post.format_id)?.name, ru = ds.options.find((o) => o.id === r.best[0].post.rubric_id)?.name;
    next.push(`• Повторить подход публикации «${r.best[0].post.topic}» (${fmtPct(r.best[0].pct)})${f ? `: формат «${f}»${ru ? `, рубрика «${ru}»` : ''}` : ''}.`);
  }
  if (r.weak[0]) next.push(`• Проверить подачу темы «${r.weak[0].post.topic}» (${fmtPct(r.weak[0].pct)}): сменить начало или формат.`);
  const cr = moves.find((x) => x.m.key === 'cr' && x.c.pct! <= -5);
  if (cr) next.push(`• Проверить путь от перехода до заявки: конверсия ${fmtNum(cr.v, 'pct')} вместо ${fmtNum(cr.c.base, 'pct')}.`);
  L.push(...(next.length ? next : ['• Данных для рекомендации мало: внесите цифры недели и статистику публикаций.']));
  if (r.few) L.push('', 'Внимание: публикаций для сравнения меньше пяти, выводы по отдельным постам предварительные.');
  return L.join('\n');
}
function prevOf(p: Period): Period {
  const n = periodWeeks(p);
  const d = new Date(n[0] + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 7 * n.length);
  return { kind: 'range', start: d.toISOString().slice(0, 10), weeks: n.length };
}
