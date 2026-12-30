'use client';
import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, MarkLineComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import { fmtNum, type Val } from '@/shared/calc';
import { addDays, fmtShort } from '@/shared/dates';

echarts.use([LineChart, GridComponent, TooltipComponent, MarkLineComponent, SVGRenderer]);
const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const still = () => document.documentElement.dataset.fx === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const compact = (v: number) => new Intl.NumberFormat('ru', { notation: 'compact', maximumFractionDigits: 1 }).format(v);

function useChart(option: () => any, deps: any[], print = false) {
  const el = useRef<HTMLDivElement>(null), ch = useRef<echarts.ECharts | null>(null);
  useEffect(() => {
    const c = (ch.current = echarts.init(el.current!, undefined, { renderer: 'svg' })), ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current!);
    return () => { ro.disconnect(); c.dispose(); ch.current = null; };
  }, []);
  useEffect(() => { ch.current?.setOption({ animation: !print && !still(), animationDuration: 800, animationDurationUpdate: 500, textStyle: { fontFamily: 'Onest Variable, sans-serif', color: '#566a80', fontSize: 12.5 }, ...option() }, { notMerge: false, replaceMerge: ['series'] }); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return el;
}
const tip = { backgroundColor: 'rgba(255,255,255,.97)', borderColor: 'rgba(120,158,190,.3)', textStyle: { color: '#22344a', fontSize: 13 }, extraCssText: 'border-radius:12px;box-shadow:0 10px 30px -12px rgba(52,114,159,.4)' };

/** Основной график по неделям: прошлый период бледной линией, пропуск — разрыв, ноль — точка на оси. */
export function WeekChart({ weeks, values, prev, plan, name, unit, currency, height = 300, color, print, prevName = 'Прошлый период' }: { weeks: string[]; values: Val[]; prev?: Val[]; plan?: Val; name: string; unit: string; currency?: string; height?: number; color?: string; print?: boolean; prevName?: string }) {
  const ref = useChart(() => {
    const c = color || css('--accent') || '#34729f', f = (v: Val) => fmtNum(v, unit, currency);
    const line = (n: string, data: Val[], col: string, o: any = {}) => ({ id: n === name ? 'main' : 'prev', name: n, type: 'line', data: data.map((v) => v ?? '-'), smooth: 0.25, symbol: 'circle', symbolSize: 7, showSymbol: true, connectNulls: false, lineStyle: { width: 3, color: col }, itemStyle: { color: col, borderColor: '#fff', borderWidth: 1.5 }, emphasis: { scale: 1.7, itemStyle: { shadowBlur: 16, shadowColor: col } }, ...o });
    return {
      grid: { left: 8, right: 16, top: 18, bottom: 4, containLabel: true },
      tooltip: { trigger: 'axis', ...tip, formatter: (p: any[]) => { const i = p[0].dataIndex; return `<b>${fmtShort(weeks[i])} – ${fmtShort(addDays(weeks[i], 6))}</b><br>${esc(name)}: <b>${f(values[i])}</b>${prev ? `<br><span style="color:#566a80">${esc(prevName)}: ${f(prev[i])}</span>` : ''}`; } },
      xAxis: { type: 'category', data: weeks.map(fmtShort), boundaryGap: weeks.length < 3, axisLine: { lineStyle: { color: 'rgba(120,158,190,.45)' } }, axisTick: { show: false }, axisLabel: { color: '#566a80', hideOverlap: true, ...(print ? { interval: 1 } : {}) } },
      yAxis: { type: 'value', splitNumber: 4, axisLabel: { color: '#566a80', formatter: compact }, splitLine: { lineStyle: { color: 'rgba(120,158,190,.2)' } } },
      series: [...(prev ? [line(prevName, prev, '#d59db8', { symbolSize: 5, lineStyle: { width: 2, color: '#e9b8cf' }, z: 1 })] : []), line(name, values, c, { z: 3, areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: c + '2e' }, { offset: 1, color: c + '00' }]) }, markLine: plan != null ? { silent: true, symbol: 'none', animation: false, lineStyle: { color: '#8a5a0b', type: 'dashed' }, label: { formatter: `план ${compact(plan)}`, position: 'insideEndTop', color: '#8a5a0b' }, data: [{ yAxis: plan }] } : undefined })],
    };
  }, [weeks.join(), JSON.stringify(values), JSON.stringify(prev), plan, name, unit, color], print);
  return <div ref={ref} style={{ height }} role="img" aria-label={`${name} по неделям: ${weeks.map((w, i) => `${fmtShort(w)} — ${fmtNum(values[i], unit, currency)}`).join('; ')}`} />;
}
export function Bars({ rows, unit, currency }: { rows: { name: string; value: Val; prev?: Val; color: string }[]; unit: string; currency?: string }) {
  const max = Math.max(1e-9, ...rows.flatMap((r) => [r.value ?? 0, r.prev ?? 0]));
  return <div className="grid gap-3.5">{rows.map((r) => <div key={r.name}><div className="mb-1 flex justify-between gap-3"><span>{r.name}</span><b className="font-semibold">{fmtNum(r.value, unit, currency)}</b></div><div className="h-2.5 overflow-hidden rounded-full bg-accent/8"><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${((r.value ?? 0) / max) * 100}%`, background: r.color }} /></div>{r.prev != null && <div className="mt-1 h-1 rounded-full bg-[#e9b8cf] transition-[width] duration-500" style={{ width: `${(r.prev / max) * 100}%` }} title={`Было ${fmtNum(r.prev, unit, currency)}`} />}</div>)}</div>;
}
export function Funnel({ steps, color }: { steps: { name: string; value: Val; conv: Val }[]; color?: string }) {
  const c = color || 'var(--accent)', w = [100, 78, 58, 40];
  return <ol className="grid gap-1.5">{steps.map((s, i) => <li key={s.name} className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-3"><div className="flex h-12 items-center justify-between gap-2 rounded-xl px-3.5" style={{ width: `${w[i]}%`, minWidth: '11.5rem', background: `color-mix(in srgb, ${c} ${14 + i * 9}%, white)` }}><span className="truncate">{s.name}</span><b className="font-semibold">{fmtNum(s.value)}</b></div><span className="text-[.85rem] text-mute">{i ? (s.conv == null ? 'нет данных' : `конверсия ${fmtNum(s.conv, 'pct')}`) : ''}</span></li>)}</ol>;
}
