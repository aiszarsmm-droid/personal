'use client';
import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useView } from './store';
import { cx, Select } from './kit';
import { columnsFor, guessMapping, SHEETS } from '@/shared/columns';

export interface PreviewSheet { name: string; total: number; rows: string[][]; guess: { entity: string; headerRow: number; mapping: Record<string, string> } }
export interface Plan { sheet: string; entity: string; headerRow: number; mapping: Record<string, string>; defaultProject: string | null }
export const startPlans = (s: PreviewSheet[], project: string | null): Plan[] => s.map((x) => ({ sheet: x.name, entity: x.guess.entity, headerRow: x.guess.headerRow, mapping: x.guess.mapping, defaultProject: project }));
export function problems(p: Plan, metrics: any[]): string | null {
  if (!p.entity) return null;
  const cols = columnsFor(p.entity, metrics), miss = cols.filter((c) => c.required && !p.mapping[c.key]).map((c) => c.title);
  if (miss.length) return `Укажите колонки: ${miss.join(', ')}`;
  if (cols.some((c) => c.key === 'project_id') && !p.mapping.project_id && !p.defaultProject && p.entity !== 'important_dates') return 'Нет колонки «Проект»: выберите, к какому проекту относится лист';
  return null;
}
/** Сопоставление: слева колонки таблицы, справа поля платформы, ниже первые строки. */
export function Mapping({ sheets, plans, setPlans, projectsById }: { sheets: PreviewSheet[]; plans: Plan[]; setPlans: (p: Plan[]) => void; projectsById?: boolean }) {
  const v = useView(), [open, setOpen] = useState<string | null>(null), metrics = v.ds.metrics;
  const set = (i: number, d: Partial<Plan>) => setPlans(plans.map((p, j) => (j === i ? { ...p, ...d } : p)));
  return <div className="grid gap-3">{plans.map((p, i) => { const s = sheets.find((x) => x.name === p.sheet)!, bad = problems(p, metrics), isOpen = open === p.sheet || !!bad, header = (s.rows[p.headerRow - 1] || []).filter(Boolean);
    return <section key={p.sheet} className="rounded-2xl border border-line bg-white"><div className="flex flex-wrap items-center gap-3 p-3.5"><div className="min-w-40 flex-1"><b className="font-semibold">{s.name}</b><span className="block text-[.85rem] text-mute">строк с данными: {Math.max(0, s.total - p.headerRow)}</span></div><Select className="field !w-56" label={`Что лежит на листе ${s.name}`} empty="Не загружать" value={p.entity || null} onChange={(e) => { const rows = s.rows[p.headerRow - 1] || []; set(i, { entity: e || '', mapping: e ? (e === s.guess.entity ? s.guess.mapping : guessMapping(e, rows, metrics).mapping) : {} }); }} options={SHEETS.map((x) => ({ id: x.entity, name: x.title }))} />{p.entity && <button type="button" className="btn ghost sm" aria-expanded={isOpen} onClick={() => setOpen(open === p.sheet ? null : p.sheet)}>Колонки<ChevronDown size={15} className={cx(isOpen && 'rotate-180')} /></button>}</div>
      {bad && <p className="px-3.5 pb-3 text-down">{bad}</p>}{p.entity && isOpen && <Columns p={p} s={s} header={header} set={(d) => set(i, d)} projectsById={projectsById} />}</section>; })}</div>;
}
function Columns({ p, s, header, set, projectsById }: { p: Plan; s: PreviewSheet; header: string[]; set: (d: Partial<Plan>) => void; projectsById?: boolean }) {
  const v = useView(), cols = useMemo(() => columnsFor(p.entity, v.ds.metrics), [p.entity, v.ds.metrics]), rev = Object.fromEntries(Object.entries(p.mapping).map(([k, h]) => [h, k])), needP = cols.some((c) => c.key === 'project_id') && !p.mapping.project_id;
  return <div className="border-t border-line p-3.5"><div className="mb-3 flex flex-wrap gap-3"><label className="flex items-center gap-2 text-[.875rem]">Заголовки в строке<input type="number" min={1} max={10} className="field !min-h-9 !w-18" value={p.headerRow} onChange={(e) => { const n = Math.min(10, Math.max(1, Number(e.target.value))); set({ headerRow: n, mapping: guessMapping(p.entity, s.rows[n - 1] || [], v.ds.metrics).mapping }); }} /></label>
    {needP && <label className="flex items-center gap-2 text-[.875rem]">Проект для всего листа{projectsById ? <Select className="field !min-h-9 !w-52" empty="Выберите" value={p.defaultProject} onChange={(x) => set({ defaultProject: x })} options={v.ds.projects as any} label="Проект для листа" /> : <><input list="projects" className="field !min-h-9 !w-52" placeholder="Выберите или впишите" value={p.defaultProject || ''} onChange={(e) => set({ defaultProject: e.target.value || null })} /><datalist id="projects">{v.ds.projects.map((x) => <option key={x.id} value={x.name} />)}</datalist></>}</label>}</div>
    <div className="overflow-x-auto"><table className="tbl text-[.875rem]"><thead><tr><th>Колонка таблицы</th><th>Поле платформы</th><th>Примеры</th></tr></thead><tbody>{header.map((h, i) => { const at = (s.rows[p.headerRow - 1] || []).indexOf(h); return <tr key={h + i}><td className="font-medium">{h}</td><td className="min-w-48"><Select className="field !min-h-9 !py-1" label={`Поле для колонки ${h}`} empty="Не загружать" value={rev[h] || null} onChange={(k) => { const m = Object.fromEntries(Object.entries(p.mapping).filter(([x, y]) => y !== h && x !== k)); if (k) m[k] = h; set({ mapping: m }); }} options={cols.map((c) => ({ id: c.key, name: c.title + (c.required ? ' *' : '') }))} /></td><td className="text-mute">{s.rows.slice(p.headerRow, p.headerRow + 3).map((r) => r[at]).filter(Boolean).map((x) => x.slice(0, 40)).join(' · ')}</td></tr>; })}</tbody></table></div></div>;
}
