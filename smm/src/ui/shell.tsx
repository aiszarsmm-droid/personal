'use client';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BarChart3, CalendarDays, Check as Tick, ChevronDown, ChevronLeft, ChevronRight, FileText, LayoutDashboard, ListChecks, LogOut, Menu, Plus, Presentation, RefreshCw, Search, Settings, Undo2, Upload, X } from 'lucide-react';
import { api, attempt, useStore, useView } from './store';
import { cx, Logo, MenuItem, Popover } from './kit';
import { addDays, addMonths, monday, monthOfWeek, periodTitle, shiftPeriod, todayIn, type Period } from '@/shared/dates';
import { ImportWizard } from './import';
import { Onboarding } from './onboarding';
import { NewDate, NewPost, NewTask } from './forms';

const NAV = [['dashboard', 'Дашборд', LayoutDashboard], ['tasks', 'Задачник', ListChecks], ['content', 'Контент-план', CalendarDays], ['analytics', 'Аналитика', BarChart3], ['reports', 'Отчёты', FileText], ['settings', 'Настройки', Settings]] as const;

export function Shell({ children }: { children: ReactNode }) {
  const s = useStore(), v = useView(), path = usePathname(), [mobile, setMobile] = useState(false), [add, setAdd] = useState<'task' | 'post' | 'date' | 'file' | null>(null), last = useRef(0);
  useEffect(() => { s.hydrate(); void s.load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible' && Date.now() - last.current > 30e3) { last.current = Date.now(); void useStore.getState().load(true); } };
    const t = setInterval(again, 120e3);
    document.addEventListener('visibilitychange', again);
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ' && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) && useStore.getState().boot?.me.role !== 'client') { e.preventDefault(); void useStore.getState().undo(); } };
    document.addEventListener('keydown', key);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', again); document.removeEventListener('keydown', key); };
  }, []);
  useEffect(() => setMobile(false), [path]);
  const set = v.boot?.workspace.settings;
  useEffect(() => {
    const r = document.documentElement;
    r.dataset.fx = set?.effects || 'full';
    r.style.setProperty('--accent', set?.accent || '#34729f');
    r.style.fontSize = `${set?.fontSize || 16}px`;
  }, [set]);

  if (s.error) return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1 className="text-2xl">Не получилось загрузить данные</h1><p className="mt-2 text-mute">{s.error}</p><button className="btn primary mt-5" onClick={() => s.load()}>Попробовать снова</button></div></main>;
  if (!v.boot) return <Loading />;
  const nav = NAV.filter(([k]) => !(k === 'settings' && (v.show || v.role !== 'owner')));
  const fresh = v.admin && !s.ds.projects.length && !path.startsWith('/settings');
  const small = s.collapsed;
  return (
    <div className={cx('min-h-dvh lg:grid', small ? 'lg:grid-cols-[4.75rem_minmax(0,1fr)]' : 'lg:grid-cols-[15rem_minmax(0,1fr)]')}>
      {mobile && <div className="fixed inset-0 z-40 bg-ink/25 lg:hidden" onClick={() => setMobile(false)} />}
      <aside className={cx('glass no-print fixed inset-y-0 left-0 z-50 flex w-60 flex-col p-3 transition-transform lg:sticky lg:top-0 lg:z-30 lg:h-dvh lg:w-auto lg:translate-x-0', mobile ? '!bg-white/95' : '-translate-x-full')}>
        <div className={cx('mb-4 flex items-center gap-2.5 px-2 pt-2', small && 'lg:justify-center lg:px-0')}><img src="/icon.svg" alt="" width={34} height={34} /><span className={cx('min-w-0 flex-1 truncate font-semibold', small && 'lg:hidden')}>{v.show && v.current ? v.current.name : v.boot.workspace.name}</span><button className="btn ghost icon sm lg:hidden" aria-label="Закрыть меню" onClick={() => setMobile(false)}><X size={18} /></button></div>
        <nav className="grid gap-1">{nav.map(([k, n, I]) => <Link key={k} href={`/${k}`} title={small ? n : undefined} className={cx('side-link', small && 'lg:justify-center lg:px-0')} aria-current={path.startsWith(`/${k}`) ? 'page' : undefined}><I size={19} className="flex-none" /><span className={cx(small && 'lg:sr-only')}>{n}</span></Link>)}</nav>
        <div className="mt-auto grid gap-1">
          {!v.show && <div className={cx('truncate px-3 pb-1 text-[.82rem] text-mute', small && 'lg:hidden')}>{v.boot.me.name}</div>}
          <button className={cx('side-link w-full', small && 'lg:justify-center lg:px-0')} title="Выйти" onClick={async () => { await attempt(() => api('logout', 'POST', {})); location.href = '/login'; }}><LogOut size={19} className="flex-none" /><span className={cx(small && 'lg:sr-only')}>Выйти</span></button>
          <button className={cx('side-link hidden w-full lg:flex', small && 'lg:justify-center lg:px-0')} aria-label={small ? 'Развернуть меню' : 'Свернуть меню'} onClick={() => s.set({ collapsed: !small })}>{small ? <ChevronRight size={19} /> : <><ChevronLeft size={19} />Свернуть</>}</button>
        </div>
      </aside>
      <div className="min-w-0">
        {v.boot.me.visiting && <div className="no-print flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-accent px-4 py-2 text-white">Вы в чужой платформе «{v.boot.workspace.name}». Ваши правки увидит её владелец.<button className="font-semibold underline underline-offset-4" onClick={async () => { if (await attempt(() => api('home', 'POST', {}))) { s.set({ project: 'all' }); location.href = '/settings?tab=people'; } }}>Вернуться к себе</button></div>}
        <header className="glass no-print sticky top-0 z-30 flex flex-wrap items-center gap-2 border-x-0 border-t-0 px-3 py-2.5 sm:px-6">
          <button className="btn ghost icon lg:hidden" aria-label="Открыть меню" onClick={() => setMobile(true)}><Menu size={20} /></button>
          <ProjectPicker /><PeriodPicker />
          <div className="ml-auto flex items-center gap-1.5">
            {v.role === 'owner' && !v.show && !!v.boot.sync?.n && <SyncButton />}
            {v.edit && <button className="btn ghost icon" title="Отменить последнее действие (Ctrl+Z)" aria-label="Отменить последнее действие" onClick={() => s.undo()}><Undo2 size={18} /></button>}
            {v.role !== 'client' && <button className={cx('btn', v.show && 'primary')} aria-pressed={v.show} title={v.show ? 'Вернуть служебные кнопки' : 'Скрыть другие проекты и внутренние заметки'} onClick={() => { if (!v.show && v.project === 'all') { const p = v.projects[0]; if (!p) return; s.set({ project: p.id, show: true }); s.toast(`Показываем «${p.name}». Другие проекты и заметки скрыты.`); } else s.set({ show: !v.show }); }}><Presentation size={18} /><span className="hidden xl:inline">{v.show ? 'Выйти из показа' : 'Режим показа'}</span></button>}
            {v.edit && <Popover btn="btn primary" align="right" className="w-60" label="Добавить" button={<><Plus size={18} /><span className="hidden sm:inline">Добавить</span></>}>{(c) => <>
              {([['task', 'Задачу', ListChecks], ['post', 'Публикацию', CalendarDays], ['date', 'Важную дату', Tick], ...(v.admin ? [['file', 'Данные из файла', Upload]] : [])] as any[]).map(([k, n, I]) => <MenuItem key={k} onClick={() => { c(); setAdd(k); }}><I size={17} className="text-accent" />{n}</MenuItem>)}</>}</Popover>}
          </div>
        </header>
        <main className="shell-main mx-auto max-w-[1500px] p-3 pb-24 sm:p-6">{fresh ? <Onboarding /> : children}</main>
      </div>
      {add === 'task' && <NewTask onClose={() => setAdd(null)} />}{add === 'post' && <NewPost onClose={() => setAdd(null)} />}{add === 'date' && <NewDate onClose={() => setAdd(null)} />}
      {(add === 'file' || (s.file && v.role === 'owner')) && <ImportWizard onClose={() => { setAdd(null); s.set({ file: null }); }} />}
      <Toasts />
    </div>
  );
}
const Loading = () => <div className="grid min-h-dvh gap-5 p-6 lg:grid-cols-[14rem_1fr]" role="status" aria-label="Загружаем данные"><div className="skel hidden lg:block" /><div className="grid content-start gap-5"><div className="skel h-14" /><div className="skel h-36" /><div className="grid gap-5 md:grid-cols-2"><div className="skel h-52" /><div className="skel h-52" /></div><div className="skel h-64" /></div></div>;

function ProjectPicker() {
  const s = useStore(), v = useView(), [q, setQ] = useState('');
  const list = useMemo(() => s.ds.projects.filter((p) => (!p.archived || p.id === s.project) && p.name.toLowerCase().includes(q.toLowerCase())), [s.ds, q, s.project]);
  const label = v.current ? <><Logo p={v.current} size={24} /><span className="max-w-32 truncate sm:max-w-52">{v.current.name}</span></> : <span>Все проекты</span>;
  if (v.ro) return <div className="flex items-center gap-2.5 px-2 font-semibold">{label}</div>;
  return <Popover className="w-72" button={<>{label}<ChevronDown size={15} className="text-mute" /></>}>{(c) => <>
    <div className="relative mb-1"><Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-mute" /><input autoFocus className="field pl-9" placeholder="Найти проект" aria-label="Найти проект" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <div className="max-h-80 overflow-y-auto">{!q && <MenuItem active={s.project === 'all'} onClick={() => { s.set({ project: 'all' }); c(); }}>Все проекты</MenuItem>}{list.map((p) => <MenuItem key={p.id} active={s.project === p.id} onClick={() => { s.set({ project: p.id }); setQ(''); c(); }}><Logo p={p} size={24} /><span className="truncate">{p.name}</span></MenuItem>)}{!list.length && <p className="px-3 py-2 text-mute">Ничего не нашлось</p>}</div></>}</Popover>;
}
export function PeriodPicker() {
  const s = useStore(), p = s.period, w = monday(todayIn()), m = monthOfWeek(w);
  const opts: [string, Period][] = [['Эта неделя', { kind: 'week', start: w }], ['Прошлая неделя', { kind: 'week', start: addDays(w, -7) }], ['Этот месяц', { kind: 'month', month: m }], ['Прошлый месяц', { kind: 'month', month: addMonths(m, -1) }], ['Последние 4 недели', { kind: 'range', start: addDays(w, -28), weeks: 4 }], ['Последние 8 недель', { kind: 'range', start: addDays(w, -56), weeks: 8 }]];
  const name = opts.find(([, o]) => JSON.stringify(o) === JSON.stringify(p))?.[0], [n, setN] = useState(p.kind === 'range' ? p.weeks : 3);
  return <div className="flex items-center"><button className="btn ghost icon sm" aria-label="Предыдущий период" onClick={() => s.set({ period: shiftPeriod(p, -1) })}><ChevronLeft size={18} /></button>
    <Popover btn="btn ghost px-2" className="w-72" button={<span className="flex flex-col items-start leading-tight"><span>{name || (p.kind === 'week' ? 'Неделя' : p.kind === 'month' ? periodTitle(p) : `${p.weeks} нед.`)}</span>{!(p.kind === 'month' && !name) && <span className="text-[.78rem] font-normal text-mute">{periodTitle(p)}</span>}</span>}>{(c) => <>{opts.map(([t, o]) => <MenuItem key={t} active={t === name} onClick={() => { s.set({ period: o }); c(); }}>{t}</MenuItem>)}
      <div className="mt-1 flex items-center gap-2 border-t border-line px-3 pt-3 pb-1"><span className="flex-1">Недель подряд</span><input type="number" min={2} max={52} aria-label="Сколько недель подряд" className="field !w-20" value={n} onChange={(e) => setN(Number(e.target.value))} /><button className="btn sm" onClick={() => { const k = Math.min(52, Math.max(2, n || 2)); s.set({ period: { kind: 'range', start: addDays(w, -7 * k), weeks: k } }); c(); }}>Показать</button></div></>}</Popover>
    <button className="btn ghost icon sm" aria-label="Следующий период" onClick={() => s.set({ period: shiftPeriod(p, 1) })}><ChevronRight size={18} /></button></div>;
}
function SyncButton() {
  const s = useStore(), [busy, setBusy] = useState(false), y = s.boot!.sync!, router = useRouter();
  const at = y.at ? new Date(y.at) : null, t = at ? (Date.now() - +at < 864e5 ? at.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }) : at.toLocaleDateString('ru')) : 'ещё не было';
  return <button className={cx('btn ghost', y.error && 'text-down')} disabled={busy} title={y.error || 'Обновить сейчас'} onClick={async () => { setBusy(true); const r = await attempt(() => api('sync', 'POST', {})); await s.load(); setBusy(false); if (r) { if (r.errors.length) { s.toast(r.errors[0], 'error'); router.push('/settings?tab=integrations'); } else s.toast('Данные обновлены'); } }}><RefreshCw size={17} className={busy ? 'animate-spin' : ''} /><span className="hidden text-[.85rem] md:inline">{y.error ? 'Ошибка' : t}</span></button>;
}
/** Сообщения лежат в верхнем слое, чтобы их было видно и поверх окон. */
function Toasts() {
  const s = useStore(), ref = useRef<HTMLDivElement>(null), top = s.toasts.at(-1)?.id;
  useEffect(() => { const e = ref.current; if (!e?.showPopover) return; if (e.matches(':popover-open')) e.hidePopover(); if (top) e.showPopover(); }, [top]);
  return (
      <div ref={ref} popover="manual" className="no-print pointer-events-none fixed inset-x-0 top-auto bottom-4 m-0 w-full max-w-none flex-col items-center gap-2 overflow-visible border-0 bg-transparent px-4 [&:popover-open]:flex" aria-live="polite">
      {s.toasts.map((t) => <div key={t.id} className={cx('pop pointer-events-auto flex max-w-xl items-center gap-3 rounded-2xl px-4 py-3 text-white shadow-xl', t.kind === 'error' ? 'bg-down' : 'bg-ink')}><span>{t.text}</span>{t.undo && <button className="font-semibold text-[#bfe0f7] underline-offset-4 hover:underline" onClick={() => { s.drop(t.id); void s.undo(); }}>Отменить</button>}<button aria-label="Закрыть сообщение" className="opacity-70 hover:opacity-100" onClick={() => s.drop(t.id)}><X size={16} /></button></div>)}
    </div>
  );
}
