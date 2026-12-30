'use client';
import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { locked, update, useView } from './store';
import { cx, Logo } from './kit';
import { addDays, addMonths, diffDays, fmt, fmtShort, monday, MONTHS, todayIn, WD, weekday } from '@/shared/dates';
import type { Rec } from '@/shared/entities';
import { roleOf } from '@/shared/calc';

const SCALES = { week: ['Неделя', 62, 14], month: ['Месяц', 26, 42], quarter: ['Квартал', 10.5, 98] } as const;
type Row = { kind: 'project' | 'stage' | 'task'; key: string; name: string; rec?: Rec; from?: string; to?: string; color?: string };
const H = 38, SIDE = 250;

/** Диаграмма Ганта: проект → этап → задачи, все проекты на одной шкале. */
export function Gantt({ tasks, onOpen }: { tasks: Rec[]; onOpen: (id: string) => void }) {
  const v = useView(), [scale, setScale] = useState<keyof typeof SCALES>('month'), today = todayIn(), [start, setStart] = useState(() => addDays(monday(today), -7)), [closed, setClosed] = useState<Record<string, boolean>>({});
  const [drag, setDrag] = useState<{ id: string; mode: 'move' | 'l' | 'r'; dx: number } | null>(null), d0 = useRef<{ x: number; moved: boolean }>({ x: 0, moved: false });
  const [, px, days] = SCALES[scale], end = addDays(start, days - 1), X = (d: string) => diffDays(start, d) * px;
  const span = (t: Rec) => { let a = t.start_date || t.due_date, b = t.due_date || t.start_date; if (drag?.id === t.id) { const n = Math.round(drag.dx / px); if (drag.mode !== 'r') a = addDays(a, n); if (drag.mode !== 'l') b = addDays(b, n); if (a > b) drag.mode === 'l' ? (a = b) : (b = a); } return [a, b] as [string, string]; };
  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const p of v.projects) {
      const mine = tasks.filter((t) => t.project_id === p.id && (t.start_date || t.due_date));
      if (!mine.length) continue;
      out.push({ kind: 'project', key: p.id, name: p.name, rec: p });
      if (closed[p.id]) continue;
      for (const st of [...v.ds.stages.filter((s) => s.project_id === p.id), null]) {
        const list = mine.filter((t) => (st ? t.stage_id === st.id : !t.stage_id || !v.ds.stages.some((s) => s.id === t.stage_id))).sort((a, b) => (a.start_date || a.due_date).localeCompare(b.start_date || b.due_date));
        if (!list.length) continue;
        const key = p.id + (st?.id || '-');
        out.push({ kind: 'stage', key, name: st?.name || 'Без этапа', color: st?.color || '#8CA3B8', from: list.map((t) => t.start_date || t.due_date).sort()[0], to: list.map((t) => t.due_date || t.start_date).sort().at(-1) });
        if (!closed[key]) for (const t of list) out.push({ kind: 'task', key: t.id, name: t.title, rec: t, color: v.ds.options.find((o) => o.id === t.status_id)?.color || '#34729F' });
      }
    }
    return out;
  }, [v.projects, v.ds, tasks, closed]);
  const at = new Map(rows.map((r, i) => [r.key, i])), W = days * px, dates = v.ds.important_dates.filter((d) => d.date >= start && d.date <= end && (!d.project_id || v.projects.some((p) => p.id === d.project_id)));
  const down = (e: PointerEvent, t: Rec, mode: 'move' | 'l' | 'r') => { if (!v.edit || locked(t.id)) return; e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); d0.current = { x: e.clientX, moved: false }; setDrag({ id: t.id, mode, dx: 0 }); };
  const move = (e: PointerEvent) => { if (!drag) return; const dx = e.clientX - d0.current.x; if (Math.abs(dx) > 4) d0.current.moved = true; setDrag({ ...drag, dx }); };
  const up = (t: Rec) => { if (!drag) return; const [a, b] = span(t), n = Math.round(drag.dx / px); setDrag(null); if (n) void update('tasks', t.id, { start_date: t.start_date || drag.mode === 'l' ? a : null, due_date: b }, `Срок: ${fmt(b)}`); };
  const heads = useMemo(() => { const o: { x: number; w: number; t: string }[] = []; if (scale === 'quarter') for (let i = 0; i < days; i += 7) o.push({ x: i * px, w: 7 * px, t: fmtShort(addDays(start, i)) }); else for (let i = 0; i < days; i++) { const d = addDays(start, i); o.push({ x: i * px, w: px, t: scale === 'week' ? `${WD[weekday(d)]} ${+d.slice(8)}` : String(+d.slice(8)) }); } return o; }, [scale, start, days, px]);
  const months = useMemo(() => { const o: { x: number; t: string }[] = []; for (let m = start.slice(0, 7); m <= end.slice(0, 7); m = addMonths(m, 1)) o.push({ x: Math.max(0, X(m + '-01')), t: `${MONTHS[+m.slice(5) - 1]} ${m.slice(0, 4)}` }); return o; }, [start, end, px]); // eslint-disable-line react-hooks/exhaustive-deps
  const step = scale === 'week' ? 7 : scale === 'month' ? 14 : 28;
  return <section className="card dense overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-3"><h2 className="text-lg">Диаграмма Ганта</h2><div className="flex items-center gap-1.5"><div className="tabs">{Object.entries(SCALES).map(([k, [n]]) => <button key={k} aria-pressed={scale === k} onClick={() => setScale(k as any)}>{n}</button>)}</div><button className="btn icon sm" aria-label="Раньше" onClick={() => setStart(addDays(start, -step))}><ChevronLeft size={17} /></button><button className="btn sm" onClick={() => setStart(addDays(monday(today), -7))}>Сегодня</button><button className="btn icon sm" aria-label="Позже" onClick={() => setStart(addDays(start, step))}><ChevronRight size={17} /></button></div></div>
    {!rows.length ? <p className="px-5 pb-6 text-mute">Задайте задачам срок, и они появятся на шкале.</p> :
    <div className="overflow-x-auto border-t border-line"><div className="relative" style={{ width: SIDE + W, minWidth: '100%' }}>
      <div className="relative h-13 border-b border-line text-[.8rem] text-mute" style={{ marginLeft: SIDE }}>{months.map((m, i) => (months[i + 1]?.x ?? W) - m.x > 90 && <span key={m.t} className="absolute top-1.5 font-medium text-ink" style={{ left: m.x + 6 }}>{m.t}</span>)}{heads.map((h) => <span key={h.x} className="absolute bottom-1 text-center" style={{ left: h.x, width: h.w }}>{h.t}</span>)}</div>
      <div className="relative">
        <div className="absolute inset-y-0" style={{ left: SIDE, width: W }} aria-hidden>
          {scale !== 'quarter' && Array.from({ length: days }, (_, i) => weekday(addDays(start, i)) > 4 && <i key={i} className="absolute inset-y-0 bg-accent/5" style={{ left: i * px, width: px }} />)}
          {dates.map((d) => <i key={d.id} title={`${fmt(d.date)} · ${d.title}`} className="absolute inset-y-0 border-l-2 border-dotted border-[#cf8fae]" style={{ left: X(d.date) + px / 2 }} />)}
          {today >= start && today <= end && <i className="absolute inset-y-0 w-0.5 bg-accent" style={{ left: X(today) + px / 2 }} />}
        </div>
        {rows.map((r) => { const t = r.rec, isT = r.kind === 'task', [a, b] = isT ? span(t!) : [r.from, r.to], vis = a && b && b >= start && a <= end, l = vis ? Math.max(0, X(a!)) : 0, w = vis ? Math.min(W, X(b!) + px) - l : 0;
          return <div key={r.key} className={cx('relative flex border-b border-line/50', r.kind === 'project' && 'bg-tint/60')} style={{ height: H }}>
            <div className={cx('sticky left-0 z-10 flex flex-none items-center gap-2 border-r border-line pr-2', r.kind === 'project' ? 'bg-[#eaf2f8] pl-2 font-semibold' : r.kind === 'stage' ? 'bg-white pl-5 text-mute' : 'bg-white pl-11')} style={{ width: SIDE }}>
              {isT ? <button className="truncate text-left hover:text-accent" title={r.name} onClick={() => onOpen(t!.id)}>{r.name}</button> : <button className="flex min-w-0 items-center gap-2 text-left" aria-expanded={!closed[r.key]} onClick={() => setClosed({ ...closed, [r.key]: !closed[r.key] })}><ChevronDown size={15} className={cx('flex-none transition-transform', closed[r.key] && '-rotate-90')} />{r.kind === 'project' && <Logo p={r.rec!} size={22} />}<span className="truncate">{r.name}</span></button>}
            </div>
            {vis && r.kind === 'stage' && <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full" style={{ left: SIDE + l, width: w, background: r.color, opacity: .55 }} />}
            {vis && isT && <div role="button" tabIndex={0} title={`${r.name}\n${fmt(a)} – ${fmt(b)}`} onKeyDown={(e) => e.key === 'Enter' && onOpen(t!.id)} onClick={() => !d0.current.moved && onOpen(t!.id)} onPointerDown={(e) => down(e, t!, 'move')} onPointerMove={move} onPointerUp={() => up(t!)} onPointerCancel={() => setDrag(null)}
              className={cx('absolute top-1.5 flex items-center overflow-hidden rounded-lg px-2 text-[.8rem] whitespace-nowrap text-white select-none', v.edit && 'cursor-grab touch-none active:cursor-grabbing', drag?.id === t!.id && 'z-20 shadow-lg ring-2 ring-white', roleOf(v.ds, t!.status_id) === 'done' && 'opacity-60')} style={{ left: SIDE + l + 1, width: Math.max(10, w - 2), height: H - 12, background: `color-mix(in srgb, ${r.color} 88%, #14202e)` }}>
              {v.edit && <><i className="absolute inset-y-0 left-0 w-2 cursor-ew-resize" onPointerDown={(e) => down(e, t!, 'l')} onPointerMove={move} onPointerUp={(e) => { e.stopPropagation(); up(t!); }} /><i className="absolute inset-y-0 right-0 w-2 cursor-ew-resize" onPointerDown={(e) => down(e, t!, 'r')} onPointerMove={move} onPointerUp={(e) => { e.stopPropagation(); up(t!); }} /></>}{w > 54 && <span className="pointer-events-none truncate">{r.name}</span>}</div>}
          </div>; })}
        <svg className="pointer-events-none absolute top-0" style={{ left: SIDE }} width={W} height={rows.length * H} aria-hidden>{rows.flatMap((r, i) => (r.kind !== 'task' ? [] : ((r.rec!.depends_on || []) as string[]).map((id) => { const j = at.get(id), p = j != null ? rows[j].rec : null; if (!p) return null; const x1 = X(span(p)[1]) + px, x2 = X(span(r.rec!)[0]), y1 = j! * H + H / 2, y2 = i * H + H / 2; if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > W) return null; const m = x1 + 7; return <path key={r.key + id} d={x2 > x1 + 14 ? `M${x1} ${y1}H${m}V${y2}H${x2 - 1}` : `M${x1} ${y1}H${m}V${y2 - H / 2}H${x2 - 9}V${y2}H${x2 - 1}`} fill="none" stroke="#7a8ea3" strokeWidth={1.5} markerEnd="url(#arr)" />; })))}<defs><marker id="arr" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={6} markerHeight={6} orient="auto"><path d="M0 0 8 4 0 8z" fill="#7a8ea3" /></marker></defs></svg>
      </div></div></div>}
    <div className="flex flex-wrap gap-x-5 gap-y-1 px-5 py-3 text-[.82rem] text-mute"><span><i className="mr-1.5 inline-block h-3 w-0.5 bg-accent align-middle" />сегодня</span>{dates.map((d) => <span key={d.id}><i className="mr-1.5 inline-block h-3 border-l-2 border-dotted border-[#cf8fae] align-middle" />{fmtShort(d.date)} {d.title}</span>)}{v.edit && <span className="ml-auto hidden sm:inline">Тяните полоску, чтобы сдвинуть срок, за край — чтобы изменить длину</span>}</div>
  </section>;
}
