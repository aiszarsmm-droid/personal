'use client';
import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { create, useView } from './store';
import { DateField, Field, Modal, Select, Text, TimeField } from './kit';
import { DATE_KIND, PRIORITY } from '@/shared/entities';
import { todayIn } from '@/shared/dates';

function useDraft(init: Record<string, any>) { const [d, set] = useState(init); return [d, (p: Record<string, any>) => set((x) => ({ ...x, ...p }))] as const; }
export const useOptions = (list: string) => useView().ds.options.filter((o) => o.list === list && !o.archived) as unknown as { id: string; name: string; role: string; color: string }[];
export function useProjectPlatforms(project?: string | null) {
  const { ds } = useView(), own = ds.project_platforms.filter((p) => p.project_id === project).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)).map((p) => ds.platforms.find((x) => x.id === p.platform_id)).filter((x) => x && !x.archived);
  return own as unknown as { id: string; name: string; color: string }[];
}
export function ProjectSelect({ value, onChange, empty, label }: { value: string | null; onChange: (v: string | null) => void; empty?: string; label?: string }) {
  const { ds } = useView();
  return <Select value={value} onChange={onChange} empty={empty} label={label} options={ds.projects.filter((p) => !p.archived) as any} />;
}
function Foot({ busy, onClose, label }: { busy: boolean; onClose: () => void; label: string }): ReactNode { return <><button type="button" className="btn" onClick={onClose}>Отмена</button><button form="new" className="btn primary" disabled={busy}>{label}</button></>; }
function useSave(fn: () => Promise<unknown>, onClose: () => void) {
  const [busy, setBusy] = useState(false);
  return { busy, submit: async (e: React.FormEvent) => { e.preventDefault(); (document.activeElement as HTMLElement)?.blur(); if (busy) return; setBusy(true); const r = await fn(); setBusy(false); if (r) onClose(); } };
}
export function NewTask({ onClose, init = {} }: { onClose: () => void; init?: Record<string, any> }) {
  const v = useView(), st = useOptions('task_status'), [d, set] = useDraft({ project_id: v.current?.id ?? v.projects[0]?.id ?? null, title: '', due_date: todayIn(), priority: 'normal', status_id: st.find((s) => s.role === 'new')?.id ?? st[0]?.id ?? null, ...init });
  const s = useSave(() => create('tasks', d, 'Задача добавлена'), onClose);
  return <Modal title="Новая задача" onClose={onClose} footer={<Foot busy={s.busy} onClose={onClose} label="Добавить" />}><form id="new" onSubmit={s.submit} className="grid gap-4 sm:grid-cols-2">
    <Field label="Что сделать" className="sm:col-span-2"><Text live autoFocus value={d.title} onSave={(x) => set({ title: x })} /></Field>
    <Field label="Проект"><ProjectSelect value={d.project_id} onChange={(x) => set({ project_id: x, stage_id: null })} /></Field><Field label="Этап"><Select empty="Без этапа" value={d.stage_id} onChange={(x) => set({ stage_id: x })} options={v.ds.stages.filter((x) => x.project_id === d.project_id) as any} /></Field>
    <Field label="Срок"><DateField value={d.due_date} onSave={(x) => set({ due_date: x })} /></Field><Field label="Приоритет"><Select value={d.priority} onChange={(x) => set({ priority: x })} options={Object.entries(PRIORITY).map(([id, name]) => ({ id, name }))} /></Field>
    <Field label="Исполнитель" className="sm:col-span-2"><Text live value={d.assignee} onSave={(x) => set({ assignee: x })} placeholder="Необязательно" /></Field></form></Modal>;
}
export function NewPost({ onClose, init = {} }: { onClose: () => void; init?: Record<string, any> }) {
  const v = useView(), router = useRouter(), st = useOptions('post_status'), fm = useOptions('format'), ru = useOptions('rubric'), pr = v.current?.id ?? v.projects[0]?.id ?? null;
  const [d, set] = useDraft({ project_id: pr, topic: '', date: todayIn(), time: '12:00', status_id: st.find((s) => s.role === 'idea')?.id ?? st[0]?.id ?? null, ...init }), pls = useProjectPlatforms(d.project_id), [pick, setPick] = useState<string[]>([]);
  const chosen = pls.filter((p) => pick.includes(p.id)), use = chosen.length ? chosen : pls.slice(0, 1);
  const s = useSave(async () => { let r: any = null; for (const p of use) { r = await create('posts', { ...d, platform_id: p.id }, use.length === 1 ? 'Публикация добавлена' : undefined); if (!r) return null; } return r; }, onClose);
  return <Modal title="Новая публикация" onClose={onClose} footer={<Foot busy={s.busy || !pls.length} onClose={onClose} label={use.length > 1 ? `Добавить (${use.length})` : 'Добавить'} />}><form id="new" onSubmit={s.submit} className="grid gap-4 sm:grid-cols-2">
    <Field label="Тема" className="sm:col-span-2"><Text live autoFocus value={d.topic} onSave={(x) => set({ topic: x })} /></Field><Field label="Проект" className="sm:col-span-2"><ProjectSelect value={d.project_id} onChange={(x) => { set({ project_id: x }); setPick([]); }} /></Field>
    <div className="sm:col-span-2"><span className="lbl">Площадки. На каждую создаётся своя публикация</span>{pls.length ? <div className="flex flex-wrap gap-2">{pls.map((p) => { const on = use.some((x) => x.id === p.id); return <button type="button" key={p.id} aria-pressed={on} className={'btn sm' + (on ? ' primary' : '')} onClick={() => { const base = use.map((x) => x.id); setPick(on ? base.filter((x) => x !== p.id) : [...base, p.id]); }}>{p.name}</button>; })}</div> : <p>У проекта нет площадок. <button type="button" className="text-accent underline" onClick={() => { onClose(); router.push('/settings?tab=projects'); }}>Добавить в настройках</button></p>}</div>
    <Field label="Дата" hint="Без даты публикация попадёт в базу идей"><DateField value={d.date} onSave={(x) => set({ date: x })} /></Field><Field label="Время"><TimeField value={d.time} onSave={(x) => set({ time: x })} /></Field>
    <Field label="Формат"><Select empty="Не выбран" value={d.format_id} onChange={(x) => set({ format_id: x })} options={fm} /></Field><Field label="Рубрика"><Select empty="Не выбрана" value={d.rubric_id} onChange={(x) => set({ rubric_id: x })} options={ru} /></Field></form></Modal>;
}
export function NewDate({ onClose, init = {} }: { onClose: () => void; init?: Record<string, any> }) {
  const v = useView(), [d, set] = useDraft({ project_id: v.current?.id ?? (v.role === 'owner' ? null : v.projects[0]?.id ?? null), title: '', date: todayIn(), kind: 'holiday', remind_days: 14, ...init }), s = useSave(() => create('important_dates', d, 'Дата добавлена'), onClose);
  return <Modal title="Важная дата" onClose={onClose} footer={<Foot busy={s.busy} onClose={onClose} label="Добавить" />}><form id="new" onSubmit={s.submit} className="grid gap-4 sm:grid-cols-2">
    <Field label="Событие" className="sm:col-span-2"><Text live autoFocus value={d.title} onSave={(x) => set({ title: x })} /></Field><Field label="Дата"><DateField value={d.date} onSave={(x) => set({ date: x })} /></Field><Field label="Тип"><Select value={d.kind} onChange={(x) => set({ kind: x })} options={Object.entries(DATE_KIND).map(([id, name]) => ({ id, name }))} /></Field>
    <Field label="Проект"><ProjectSelect empty={v.role === 'owner' ? 'Все проекты' : undefined} value={d.project_id} onChange={(x) => set({ project_id: x })} /></Field><Field label="Напомнить за, дней"><Text live type="number" value={String(d.remind_days ?? '')} onSave={(x) => set({ remind_days: x ? Number(x) : null })} /></Field></form></Modal>;
}
