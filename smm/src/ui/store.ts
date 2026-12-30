'use client';
import { create as makeStore } from 'zustand';
import { useMemo } from 'react';
import { def, emptyDataset, ENTITY_NAMES, type Dataset, type EntityName, type Rec, type Role } from '@/shared/entities';
import { monday, parsePeriod, todayIn, type Period } from '@/shared/dates';
import type { CompareMode } from '@/shared/calc';

export class ApiError extends Error { constructor(m: string, public status: number, public data: any) { super(m); } }
export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  let r: Response;
  try { r = await fetch('/api/' + path, { method, headers: body && !form ? { 'Content-Type': 'application/json' } : undefined, body: body === undefined ? undefined : form ? body : JSON.stringify(body) }); }
  catch { throw new ApiError('Нет связи с платформой. Проверьте интернет.', 0, null); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !/^\/(login|setup|invite|r)/.test(location.pathname)) location.href = '/login';
  if (!r.ok) throw new ApiError(j.error || 'Ошибка сервера', r.status, j);
  return j;
}
export interface Boot {
  me: { id: string; name: string; login: string; email: string | null; role: Role; is_platform_owner: boolean; visiting: boolean; totp_enabled: boolean };
  workspace: { id: string; name: string; settings: Record<string, any> };
  locked: Record<string, string>; sync: { at: string | null; error: string | null; n: number } | null; conflicts: any[]; found: any[]; reports: any[];
}
export interface Toast { id: number; text: string; kind: 'ok' | 'error'; undo?: boolean }
export interface Op { op: 'create' | 'update' | 'delete' | 'restore' | 'replace'; entity: EntityName; id?: string; data?: Record<string, any>; with?: string }
interface State {
  boot: Boot | null; ds: Dataset; error: string | null; project: string; period: Period; compare: CompareMode; show: boolean; collapsed: boolean; toasts: Toast[]; file: File | null; seen: Record<string, 1>;
  load(quiet?: boolean): Promise<void>; set(p: Partial<Pick<State, 'project' | 'period' | 'compare' | 'show' | 'collapsed' | 'file'>>): void; hydrate(): void; look(keys: string[]): void;
  toast(text: string, kind?: Toast['kind'], undo?: boolean): void; drop(id: number): void;
  run(ops: Op[], msg?: string): Promise<Rec[] | null>; undo(): Promise<void>;
}
const KEY = 'smm-view';
let n = 0, pending = 0;
export const useStore = makeStore<State>((set, get) => ({
  boot: null, ds: emptyDataset(), error: null, project: 'all', period: { kind: 'week', start: monday(todayIn()) }, compare: 'prev', show: false, collapsed: false, toasts: [], file: null, seen: {},
  async load(quiet) {
    if (quiet && pending) return;
    try {
      const { data, ...boot } = await api('bootstrap');
      if (quiet && pending) return;
      let { project, show } = get();
      const live = data.projects.filter((p: Rec) => !p.archived);
      if (boot.me.role === 'client') { project = live[0]?.id ?? 'all'; show = true; } else if (project !== 'all' && !data.projects.some((p: Rec) => p.id === project)) project = 'all';
      if (project === 'all' && boot.me.role !== 'client') show = false;
      set({ boot, ds: data, error: null, project, show });
    } catch (e: any) { if (!quiet || !get().boot) set({ error: e.message }); }
  },
  set(p) {
    set(p);
    const { project, period, show, collapsed, compare } = get(), cur = monday(todayIn());
    try { localStorage.setItem(KEY, JSON.stringify({ project, show, collapsed, compare, period: period.kind === 'week' && period.start === cur ? null : period })); } catch { /* память браузера закрыта */ }
  },
  hydrate() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || '{}');
      set({ project: v.project || 'all', show: !!v.show, collapsed: !!v.collapsed, compare: v.compare || 'prev', period: parsePeriod(v.period) || get().period, seen: JSON.parse(localStorage.getItem('smm-seen') || '{}') });
    } catch { /* начинаем с обычного вида */ }
  },
  look(keys) { if (!keys.length) return; const seen = Object.fromEntries([...Object.keys(get().seen), ...keys].slice(-500).map((k) => [k, 1 as const])); set({ seen }); try { localStorage.setItem('smm-seen', JSON.stringify(seen)); } catch { /* не страшно */ } },
  toast(text, kind = 'ok', undo) { const id = ++n; set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, kind, undo }] })); setTimeout(() => get().drop(id), kind === 'error' ? 8000 : 5000); },
  drop(id) { set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })); },
  async run(ops, msg) {
    if (!ops.length) return [];
    const before = get().ds;
    // Правка видна сразу, сервер подтверждает её в фоне.
    set({ ds: apply(before, ops.filter((o) => o.op === 'update' || o.op === 'delete').map((o) => ({ entity: o.entity, record: { ...before[o.entity].find((r) => r.id === o.id)!, ...o.data, ...(o.op === 'delete' ? { deleted_at: 'x' } : {}) } })).filter((x) => x.record.id)) });
    pending++;
    try {
      const r = await api<{ records: { entity: EntityName; record: Rec }[] }>('ops', 'POST', { ops });
      set((s) => ({ ds: apply(s.ds, r.records) }));
      if (msg) get().toast(msg, 'ok', true);
      if (ops.some((o) => o.op === 'replace' || o.op === 'restore' || (o.op === 'update' && o.entity === 'posts' && !!o.data && 'url' in o.data))) { pending--; await get().load(true); pending++; }
      return r.records.map((x) => x.record);
    } catch (e: any) {
      set({ ds: before });
      if (e.data?.inUse) throw e;
      get().toast(e.message, 'error');
      setTimeout(() => void get().load(true), 50);
      return null;
    } finally { pending--; }
  },
  async undo() { try { const r = await api('undo', 'POST', {}); await get().load(); get().toast(`Отменено${r.title ? `: ${r.title}` : ''}`); } catch (e: any) { get().toast(e.message, e.status === 404 ? 'ok' : 'error'); } },
}));
function apply(ds: Dataset, list: { entity: EntityName; record: Rec }[]): Dataset {
  const next = { ...ds };
  for (const { entity, record } of list) {
    const a = next[entity], i = a.findIndex((r) => r.id === record.id);
    next[entity] = record.deleted_at ? a.filter((r) => r.id !== record.id) : i < 0 ? [...a, record] : a.map((r) => (r.id === record.id ? record : r));
  }
  return next;
}

/** Данные экрана: выбранный проект, права и режим показа уже учтены. */
export function useView() {
  const { boot, ds, project, period, compare, show } = useStore();
  const role = boot?.me.role ?? 'client', ro = show || role === 'client';
  const view = useMemo(() => {
    if (!show) return ds;
    const c = { ...ds, post_comments: [] } as Dataset;
    for (const e of ENTITY_NAMES) {
      const hide = Object.entries(def(e).fields).filter(([, f]) => f.internal).map(([k]) => k);
      if (hide.length) c[e] = c[e].map((r) => ({ ...r, ...Object.fromEntries(hide.map((k) => [k, null])) }));
    }
    return c;
  }, [ds, show]);
  const projects = useMemo(() => view.projects.filter((p) => (project === 'all' ? !p.archived : p.id === project)), [view, project]);
  const current = project === 'all' ? null : projects[0] ?? null;
  return { boot, ds: view, project, projects, current, period, compare, show, role, ro, edit: !ro, admin: !ro && role === 'owner' };
}
export const locked = (id: string) => useStore.getState().boot?.locked[id];
export const run = (ops: Op[], msg?: string) => useStore.getState().run(ops, msg).catch((e) => { useStore.getState().toast(e.message, 'error'); return null; });
export const update = (entity: EntityName, id: string, data: Record<string, any>, msg?: string) => run([{ op: 'update', entity, id, data }], msg);
export const create = async (entity: EntityName, data: Record<string, any>, msg?: string) => (await run([{ op: 'create', entity, data }], msg))?.[0] ?? null;
export const remove = (entity: EntityName, id: string, msg = 'Удалено. Запись лежит в корзине 30 дней') => run([{ op: 'delete', entity, id }], msg);
export const toast = (t: string, k: Toast['kind'] = 'ok') => useStore.getState().toast(t, k);
export async function attempt<T>(fn: () => Promise<T>, ok?: string): Promise<T | null> { try { const r = await fn(); if (ok) toast(ok); return r; } catch (e: any) { toast(e.message, 'error'); return null; } }
