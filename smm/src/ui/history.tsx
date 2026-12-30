'use client';
import { useEffect, useState } from 'react';
import { api, useView } from './store';
import { def, isEntity } from '@/shared/entities';
import { fmt } from '@/shared/dates';
import type { Dataset } from '@/shared/entities';

export const OPS: Record<string, string> = { create: 'добавлено', update: 'изменено', delete: 'удалено', restore: 'возвращено', login: 'вход' };
export const when = (s: string) => new Date(s).toLocaleString('ru', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export function show(ds: Dataset, entity: string, field: string, x: any): string {
  if (x == null || x === '' || (Array.isArray(x) && !x.length)) return 'пусто';
  const f = isEntity(entity) ? def(entity).fields[field] : undefined;
  if (f?.type === 'ref') { const r = ds[f.ref!].find((r) => r.id === x); return r ? String(r[def(f.ref!).title]) : 'удалённая запись'; }
  if (f?.type === 'date') return fmt(x);
  if (typeof x === 'boolean') return x ? 'да' : 'нет';
  if (field === 'values') return Object.entries(x).map(([k, y]) => `${ds.metrics.find((m) => m.key === k)?.name || k} ${y}`).join(', ') || 'пусто';
  if (field === 'checklist') return x.map((c: any) => `${c.done ? '☑' : '☐'} ${c.text}`).join(', ');
  if (typeof x === 'object') return Array.isArray(x) ? `${x.length} шт.` : 'настройки';
  return String(x).slice(0, 140);
}
export function Diff({ ds, r }: { ds: Dataset; r: any }) {
  if (r.op !== 'update') return null;
  return <>{Object.keys(r.after || {}).map((k) => <span key={k} className="block text-mute">{(isEntity(r.entity) && def(r.entity).fields[k]?.label) || k}: {show(ds, r.entity, k, r.before?.[k])} → <span className="text-ink">{show(ds, r.entity, k, r.after[k])}</span></span>)}</>;
}
export function History({ entity, id }: { entity: string; id: string }) {
  const v = useView(), [rows, setRows] = useState<any[] | null>(null), [open, setOpen] = useState(false);
  useEffect(() => { if (open) api(`audit?entity=${entity}&id=${id}`).then(setRows, () => setRows([])); }, [open, entity, id]);
  return <details className="mt-5 border-t border-line pt-3" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}><summary className="cursor-pointer text-mute">История правок</summary><ul className="mt-2 grid gap-2.5 text-[.875rem]">{rows ? rows.map((r) => <li key={r.id}><span className="font-medium">{r.user_name}</span> <span className="text-mute">{OPS[r.op]} {when(r.created_at)}</span><Diff ds={v.ds} r={r} /></li>) : 'Загружаем…'}</ul></details>;
}
