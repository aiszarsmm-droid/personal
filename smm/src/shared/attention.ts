import { addDays, diffDays, fmt, fmtShort, monday, todayIn, zoned } from './dates';
import { thresholds, type Dataset, type Rec } from './entities';
import { change, fmtNum, fmtPct, roleOf, Stats } from './calc';

export type Level = 'red' | 'yellow' | 'gray';
export interface Alert { key: string; level: Level; kind: string; text: string; project_id: string | null; go: { page: string; id?: string; platform?: string; week?: string } }

/** «Требует внимания»: правила из ТЗ. Пороги берутся из настроек проекта. */
export function attention(ds: Dataset, projects: Rec[], now = new Date()): Alert[] {
  const out: Alert[] = [];
  const st = new Stats(ds);
  const plName = (id: string) => ds.platforms.find((p) => p.id === id)?.name || 'Площадка';
  for (const p of projects) {
    const th = thresholds(p), today = todayIn(p.timezone, now);
    for (const t of ds.tasks) {
      if (t.project_id !== p.id || !t.due_date || t.due_date >= today) continue;
      const r = roleOf(ds, t.status_id);
      if (r !== 'done' && r !== 'hold') out.push({ key: 't' + t.id, level: 'red', kind: 'Просрочена задача', text: `${t.title} · срок ${fmt(t.due_date)}`, project_id: p.id, go: { page: 'tasks', id: t.id } });
    }
    for (const x of ds.posts) {
      if (x.project_id !== p.id || !x.date) continue;
      const r = roleOf(ds, x.status_id), at = zoned(x.date, x.time, p.timezone), name = `${x.topic} · ${plName(x.platform_id)}`;
      const go = { page: 'content', id: x.id };
      if (r === 'cancelled') continue;
      if (r === 'published') {
        const story = ds.options.find((o) => o.id === x.format_id)?.role === 'story';
        if (!x.url && !story) out.push({ key: 'l' + x.id, level: 'gray', kind: 'Нет ссылки', text: name, project_id: p.id, go });
      } else if (at < +now) {
        if (r !== 'idea') out.push({ key: 'n' + x.id, level: 'red', kind: 'Публикация не подтверждена', text: `${name} · ${fmtShort(x.date)} ${x.time || ''}`, project_id: p.id, go });
      } else if (at - +now < th.hours * 36e5 && !['ready', 'planned'].includes(r)) {
        out.push({ key: 'r' + x.id, level: 'red', kind: 'Публикация под угрозой', text: `${name} · материал не готов, выход ${fmtShort(x.date)} ${x.time || ''}`, project_id: p.id, go });
      }
    }
    for (const d of ds.important_dates) {
      if (d.project_id && d.project_id !== p.id) continue;
      if (d.kind === 'call' || d.kind === 'report') continue; // к созвону и сдаче отчёта публикации не нужны
      const left = diffDays(today, d.date);
      if (left < 0 || left > (d.remind_days ?? th.days)) continue;
      const has = ds.posts.some((x) => x.project_id === p.id && roleOf(ds, x.status_id) !== 'cancelled' && (x.date_id === d.id || x.date === d.date));
      if (!has) out.push({ key: `d${d.id}${p.id}`, level: 'yellow', kind: 'Важная дата близко', text: `${d.title} ${fmt(d.date)} · публикаций к дате нет`, project_id: p.id, go: { page: 'content', week: monday(d.date) } });
    }
    const w = addDays(monday(today), -7), prev = addDays(w, -7);
    for (const pl of st.platforms(p.id)) {
      const go = { page: 'analytics', platform: pl, week: w };
      if (!st.hasWeek(p.id, pl, w)) {
        out.push({ key: `s${p.id}${pl}${w}`, level: 'yellow', kind: 'Нет данных', text: `${plName(pl)} · аналитика за ${fmtShort(w)}–${fmtShort(addDays(w, 6))} не заполнена`, project_id: p.id, go });
        continue;
      }
      const keys: string[] = ds.project_platforms.find((x) => x.project_id === p.id && x.platform_id === pl)?.metric_keys || [];
      const drops = keys.map((k) => ({ m: ds.metrics.find((m) => m.key === k), c: change(st.week(p.id, [pl], k, w), st.week(p.id, [pl], k, prev)), v: st.week(p.id, [pl], k, w) }))
        .filter((x) => x.m && x.c.pct != null && x.c.pct <= -th.drop).sort((a, b) => a.c.pct! - b.c.pct!);
      if (drops.length) {
        const a = drops.slice(0, 2).map((x) => `${x.m!.name.toLowerCase()} ${fmtPct(x.c.pct)} (${fmtNum(x.v, x.m!.unit, p.currency)})`).join(', ');
        out.push({ key: `m${p.id}${pl}${w}`, level: 'yellow', kind: 'Падение метрики', text: `${plName(pl)} · ${a}${drops.length > 2 ? ` и ещё ${drops.length - 2}` : ''}`, project_id: p.id, go });
      }
    }
  }
  const order = { red: 0, yellow: 1, gray: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}
