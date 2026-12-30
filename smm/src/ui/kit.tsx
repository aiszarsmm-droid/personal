'use client';
import { createContext, useContext, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Calendar, Minus, X } from 'lucide-react';
import { fmt, parseDay, parseTime } from '@/shared/dates';
import { fmtNum, fmtPct, fmtSigned, type Change, type Val } from '@/shared/calc';
import type { Rec } from '@/shared/entities';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');
export const tone = (c?: string | null) => ({ '--c': c || '#34729F' }) as CSSProperties;
export const safeUrl = (u?: string | null) => (u && /^https?:\/\//i.test(u) ? u : undefined);
export const plural = (n: number, one: string, few: string, many: string) => { const a = Math.abs(n) % 100, b = a % 10; return `${n} ${a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many}`; };

export function Modal({ title, onClose, children, width = '34rem', footer }: { title: string; onClose: () => void; children: ReactNode; width?: string; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className="modal" style={{ '--w': width } as CSSProperties} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => e.target === ref.current && onClose()}>
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-3"><h2 id={id} className="text-xl">{title}</h2><button type="button" className="btn ghost icon sm" onClick={onClose} aria-label="Закрыть"><X size={18} /></button></div>
        <div className="overflow-y-auto px-6 pb-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </dialog>
  );
}
export function Popover({ button, children, className, label, align = 'left', btn = 'btn' }: { button: ReactNode; children: (close: () => void) => ReactNode; className?: string; label?: string; align?: 'left' | 'right'; btn?: string }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false), k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', f); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', f); document.removeEventListener('keydown', k); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" className={btn} aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className={cx('pop absolute top-full z-40 mt-2 rounded-2xl border border-line bg-white p-2 shadow-xl', align === 'right' ? 'right-0' : 'left-0', className)}>{children(() => setOpen(false))}</div>}
    </div>
  );
}
export const MenuItem = ({ children, onClick, active, danger }: { children: ReactNode; onClick: () => void; active?: boolean; danger?: boolean }) =>
  <button type="button" onClick={onClick} className={cx('flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-tint', active && 'bg-tint font-medium text-accent', danger && 'text-down')}>{children}</button>;

const Labelled = createContext<string | undefined>(undefined);
export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  const id = useId();
  return <div className={className}><span className="lbl" id={id}>{label}</span><Labelled.Provider value={id}>{children}</Labelled.Provider>{hint && <p className="mt-1 text-[.82rem] text-mute">{hint}</p>}</div>;
}
interface EditProps { value: string | null | undefined; onSave: (v: string | null) => void; disabled?: boolean; className?: string; placeholder?: string; label?: string; autoFocus?: boolean; live?: boolean }
/** Поле сохраняется само: при выходе из него или по Enter. */
export function Text({ value, onSave, disabled, className = 'field', placeholder, label, autoFocus, live, type = 'text' }: EditProps & { type?: string }) {
  const [v, setV] = useState(value ?? ''), by = useContext(Labelled), focus = useRef(false);
  useEffect(() => { if (!focus.current) setV(value ?? ''); }, [value]);
  const save = () => { if (v !== (value ?? '')) onSave(v.trim() || null); };
  return <input type={type} className={className} value={v} disabled={disabled} placeholder={placeholder} aria-label={label} aria-labelledby={label ? undefined : by} autoFocus={autoFocus} onFocus={() => { focus.current = true; }} onChange={(e) => { setV(e.target.value); if (live) onSave(e.target.value || null); }} onBlur={() => { focus.current = false; if (!live) save(); }}
    onKeyDown={(e) => { if (e.key === 'Enter' && !live) e.currentTarget.blur(); if (e.key === 'Escape' && !live) { setV(value ?? ''); } }} />;
}
export function Area({ value, onSave, disabled, className = 'field', placeholder, label, live, rows = 4 }: EditProps & { rows?: number }) {
  const [v, setV] = useState(value ?? ''), by = useContext(Labelled), focus = useRef(false);
  useEffect(() => { if (!focus.current) setV(value ?? ''); }, [value]);
  return <textarea rows={rows} className={className} value={v} disabled={disabled} placeholder={placeholder} aria-label={label} aria-labelledby={label ? undefined : by} onFocus={() => { focus.current = true; }} onChange={(e) => { setV(e.target.value); if (live) onSave(e.target.value || null); }} onBlur={() => { focus.current = false; if (!live && v !== (value ?? '')) onSave(v.trim() ? v : null); }} />;
}
export function DateField({ value, onSave, disabled, className = 'field', label }: Omit<EditProps, 'live'>) {
  const [v, setV] = useState(value ? fmt(value) : ''), by = useContext(Labelled), ref = useRef<HTMLInputElement>(null), [bad, setBad] = useState(false);
  useEffect(() => { setV(value ? fmt(value) : ''); setBad(false); }, [value]);
  const save = () => { if (!v.trim()) { if (value) onSave(null); return setBad(false); } const d = parseDay(v.trim()); setBad(!d); if (d && d !== value) onSave(d); };
  return (
    <span className="relative block">
      <input className={cx(className, 'pr-9', bad && '!border-down')} inputMode="numeric" placeholder="ДД.ММ.ГГГГ" value={v} disabled={disabled} aria-label={label} aria-labelledby={label ? undefined : by} aria-invalid={bad} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} />
      {!disabled && <button type="button" tabIndex={-1} className="absolute top-1/2 right-2 -translate-y-1/2 p-1 text-mute hover:text-accent" aria-label="Открыть календарь" onClick={() => { try { ref.current?.showPicker(); } catch { ref.current?.focus(); } }}><Calendar size={15} /></button>}
      <input ref={ref} type="date" tabIndex={-1} aria-hidden className="pointer-events-none absolute right-2 bottom-0 h-0 w-0 opacity-0" value={value ?? ''} onChange={(e) => onSave(e.target.value || null)} />
    </span>
  );
}
export const TimeField = (p: EditProps) => <Text {...p} placeholder="12:00" onSave={(v) => { const t = v ? parseTime(v.includes(':') || v.includes('.') ? v : v + ':00') : null; if (!v || t) p.onSave(t); }} />;
export function Select({ value, onChange, options, empty, disabled, className = 'field', label, style }: { value: string | null | undefined; onChange: (v: string | null) => void; options: { id: string; name: string }[]; empty?: string; disabled?: boolean; className?: string; label?: string; style?: CSSProperties }) {
  const by = useContext(Labelled), lost = value && !options.some((o) => o.id === value);
  return <select className={className} style={style} value={value ?? ''} disabled={disabled} aria-label={label} aria-labelledby={label ? undefined : by} onChange={(e) => onChange(e.target.value || null)}>
    {(empty !== undefined || !value) && <option value="">{empty ?? 'Не выбрано'}</option>}{lost && <option value={value}>В архиве</option>}{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
  </select>;
}
export function Check({ checked, onChange, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; children?: ReactNode; disabled?: boolean }) {
  return <label className="flex items-start gap-2.5"><input type="checkbox" className="mt-[.2em] size-[1.1rem] flex-none accent-[var(--accent)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span>{children}</span></label>;
}
export const Status = ({ o, className }: { o?: Rec | null; className?: string }) => (o ? <span className={cx('chip', className)} style={tone(o.color)}><i className="dot" />{o.name}</span> : null);
export function Logo({ p, size = 28 }: { p: Record<string, any>; size?: number }) {
  const s = { width: size, height: size, borderRadius: size * 0.32 };
  if (p.logo) return <img src={p.logo.startsWith('/') ? p.logo : `/api/files/${p.logo}`} alt="" style={s} className="flex-none bg-white object-cover" />;
  const ch = String(p.name).replace(/^Пример:\s*/, '').match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() || '•';
  return <span aria-hidden style={{ ...s, fontSize: size * 0.46, background: `color-mix(in srgb, ${p.color || '#34729F'} 88%, white)` }} className="grid flex-none place-items-center font-semibold text-white">{ch}</span>;
}
export function Empty({ title, text, children, icon }: { title: string; text?: ReactNode; children?: ReactNode; icon?: ReactNode }) {
  return <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">{icon && <div className="mb-1 text-accent/70">{icon}</div>}<p className="font-semibold">{title}</p>{text && <p className="max-w-md text-mute">{text}</p>}{children && <div className="mt-3 flex flex-wrap justify-center gap-2">{children}</div>}</div>;
}
export function Delta({ c, unit, currency, abs, base = 'нет базы для сравнения', className }: { c: Change; unit?: string; currency?: string | null; abs?: boolean; base?: string; className?: string }) {
  if (c.pct == null) return <span className={cx('text-[.82rem] text-mute', className)}>{base}{abs && c.diff != null && c.diff !== 0 ? ` · ${fmtSigned(c.diff, unit, currency)}` : ''}</span>;
  const z = Math.abs(c.pct) < 0.05, up = c.pct > 0;
  return <span className={cx('inline-flex items-center gap-1 text-[.875rem] font-medium whitespace-nowrap', z ? 'text-mute' : up ? 'text-up' : 'text-down', className)}>
    {z ? <Minus size={14} aria-hidden /> : up ? <ArrowUpRight size={15} aria-hidden /> : <ArrowDownRight size={15} aria-hidden />}{z ? '0 %' : fmtPct(c.pct)}{abs && c.diff != null && !z && <span className="font-normal opacity-85">({fmtSigned(c.diff, unit, currency)})</span>}
  </span>;
}
export function CountUp({ value, unit, currency }: { value: Val; unit?: string; currency?: string | null }) {
  const [v, setV] = useState<Val>(value), from = useRef<number>(0);
  useEffect(() => {
    if (value == null || document.documentElement.dataset.fx === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches) { setV(value); from.current = value ?? 0; return; }
    const a = from.current, t0 = performance.now();
    let id = 0;
    const f = (t: number) => { const k = Math.min(1, (t - t0) / 450), e = 1 - (1 - k) ** 3; setV(k === 1 ? value : a + (value - a) * e); if (k < 1) id = requestAnimationFrame(f); else from.current = value; };
    id = requestAnimationFrame(f);
    return () => cancelAnimationFrame(id);
  }, [value]);
  const shown = v != null && value != null && value % 1 === 0 ? Math.round(v) : v;
  return <>{fmtNum(shown, unit, currency)}</>;
}
export function Spark({ values, color = 'var(--accent)', width = 110, height = 32, label }: { values: Val[]; color?: string; width?: number; height?: number; label?: string }) {
  const nums = values.filter((v): v is number => v != null);
  if (nums.length < 2) return <span className="text-[.8rem] text-mute">мало данных</span>;
  const min = Math.min(...nums), max = Math.max(...nums), x = (i: number) => 4 + (i / (values.length - 1)) * (width - 8), y = (v: number) => (max === min ? height / 2 : height - 5 - ((v - min) / (max - min)) * (height - 10));
  let d = '', pen = false;
  values.forEach((v, i) => { if (v == null) pen = false; else { d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; } });
  const li = values.findLastIndex((v) => v != null);
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="spark max-w-full" role="img" aria-label={label || `Динамика: ${nums.map((v) => fmtNum(v)).join(', ')}`}><path key={d} className="l" pathLength={1} d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /><circle cx={x(li)} cy={y(values[li]!)} r={3} fill={color} /></svg>;
}
export function Card({ title, right, children, className, dense, id }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; dense?: boolean; id?: string }) {
  return <section id={id} className={cx('card p-5', dense && 'dense', className)}>{(title || right) && <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg">{title}</h2>{right}</div>}{children}</section>;
}
/** Сжимаем картинку в браузере: загрузка и отчёты остаются быстрыми. */
export async function shrink(f: File, max = 1600): Promise<File> {
  if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size < 300_000) return f;
  try {
    const b = await createImageBitmap(f), k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas');
    c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
    c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.86));
    return blob && blob.size < f.size ? new File([blob], f.name.replace(/\.\w+$/, '.webp'), { type: 'image/webp' }) : f;
  } catch { return f; }
}
