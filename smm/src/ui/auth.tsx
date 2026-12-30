'use client';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, FileSpreadsheet, X } from 'lucide-react';
import { api, useStore } from './store';
import { cx } from './kit';

function Frame({ title, text, children }: { title: string; text?: ReactNode; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="card w-full max-w-md p-7 sm:p-9">
        <img src="/icon.svg" alt="" width={44} height={44} className="mb-5" />
        <h1 className="text-2xl">{title}</h1>{text && <div className="mt-1.5 text-mute">{text}</div>}
        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}
function In({ label, name, type = 'text', auto, hint, ...p }: { label: string; name: string; type?: string; auto?: string; hint?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [see, setSee] = useState(false), pw = type === 'password';
  return <label className="mb-4 block"><span className="lbl">{label}</span><span className="relative block"><input className={cx('field', pw && 'pr-11')} name={name} type={pw && see ? 'text' : type} autoComplete={auto} {...p} />
    {pw && <button type="button" onClick={() => setSee(!see)} className="absolute top-1/2 right-2 -translate-y-1/2 p-1.5 text-mute hover:text-ink" aria-label={see ? 'Скрыть пароль' : 'Показать пароль'}>{see ? <EyeOff size={17} /> : <Eye size={17} />}</button>}</span>{hint && <span className="mt-1 block text-[.82rem] text-mute">{hint}</span>}</label>;
}
/** Файл можно приложить прямо при входе: после входа сразу откроется загрузка. */
function Attach({ label }: { label: string }) {
  const file = useStore((s) => s.file), set = useStore((s) => s.set), [over, setOver] = useState(false);
  if (file) return <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-line bg-white px-3 py-2.5"><FileSpreadsheet size={18} className="flex-none text-accent" /><span className="min-w-0 flex-1 truncate">{file.name}</span><button type="button" aria-label="Убрать файл" className="p-1 text-mute hover:text-down" onClick={() => set({ file: null })}><X size={16} /></button></div>;
  return <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) set({ file: f }); }} className={cx('mb-4 flex items-center gap-2.5 rounded-xl border border-dashed border-accent/45 px-3 py-2.5 text-mute transition-colors hover:bg-white/70 focus-within:outline-2 focus-within:outline-accent', over && 'drop')} style={{ cursor: 'pointer' }}>
    <FileSpreadsheet size={18} className="flex-none text-accent" /><span>{label}</span><input type="file" accept=".xlsx,.csv,.tsv" className="sr-only" onChange={(e) => e.target.files?.[0] && set({ file: e.target.files[0] })} /></label>;
}
function useForm(fn: (d: Record<string, any>) => Promise<void>) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); if (busy) return; setBusy(true); setError(''); try { await fn(Object.fromEntries(new FormData(e.currentTarget))); } catch (x: any) { setError(x.message); setBusy(false); } };
  return { error, busy, setBusy, submit };
}
const Err = ({ children }: { children: string }) => (children ? <p role="alert" className="mb-4 rounded-xl bg-down/8 px-3 py-2.5 text-down">{children}</p> : null);
const pair = (d: Record<string, any>) => { if (d.password !== d.repeat) throw new Error('Пароли не совпадают'); };

export function Login({ mail }: { mail: boolean }) {
  const router = useRouter(), [code, setCode] = useState(false), [forgot, setForgot] = useState(false), [sent, setSent] = useState(false);
  const f = useForm(async (d) => {
    if (forgot) { await api('forgot', 'POST', d); setSent(true); f.setBusy(false); return; }
    const r = await api('login', 'POST', { ...d, remember: d.remember === 'on' });
    if (r.needCode) { setCode(true); f.setBusy(false); return; }
    router.push('/dashboard');
  });
  if (forgot) return <Frame title="Новый пароль" text={mail ? 'Пришлём ссылку на почту, указанную в профиле.' : undefined}>
    {!mail ? <p>Почта на платформе пока не подключена. Попросите того, кто дал вам доступ, прислать ссылку для нового пароля.</p> : sent ? <p role="status">Если такой вход есть и к нему привязана почта, письмо уже отправлено. Ссылка действует один час.</p>
      : <form onSubmit={f.submit}><In label="Логин или почта" name="login" auto="username" required /><Err>{f.error}</Err><button className="btn primary w-full" disabled={f.busy}>Прислать ссылку</button></form>}
    <button type="button" className="mt-5 text-accent hover:underline" onClick={() => { setForgot(false); setSent(false); }}>Вернуться ко входу</button></Frame>;
  return (
    <Frame title="Вход" text="Задачи, контент и цифры ваших проектов">
      <form onSubmit={f.submit}>
        <div className={code ? 'hidden' : ''}><In label="Логин или почта" name="login" auto="username" autoCapitalize="none" spellCheck={false} required autoFocus /><In label="Пароль" name="password" type="password" auto="current-password" required /></div>
        {code && <In label="Код из приложения" name="code" inputMode="numeric" auto="one-time-code" pattern="[0-9 ]{6,7}" required autoFocus />}
        {!code && <><Attach label="Приложить файл с данными (XLSX, CSV)" /><label className="mb-5 flex items-center gap-2.5"><input type="checkbox" name="remember" defaultChecked className="size-[1.1rem] accent-[var(--accent)]" />Запомнить меня</label></>}
        <Err>{f.error}</Err>
        <button className="btn primary w-full" disabled={f.busy}>{f.busy ? 'Входим…' : 'Войти'}</button>
      </form>
      {!code && <button type="button" className="mt-5 text-accent hover:underline" onClick={() => setForgot(true)}>Не помню пароль</button>}
    </Frame>
  );
}
export function Setup() {
  const router = useRouter(), f = useForm(async (d) => { pair(d); await api('setup', 'POST', d); router.push('/dashboard'); });
  return (
    <Frame title="Первый запуск" text="Создайте вход владельца. Он один и управляет всей платформой.">
      <form onSubmit={f.submit}>
        <In label="Код первого запуска" name="code" required autoFocus auto="off" hint="Он напечатан в окне, где запущена платформа, или задан в настройке SETUP_CODE." />
        <In label="Ваше имя" name="name" required auto="name" /><In label="Название платформы" name="workspace" placeholder="Моя платформа" />
        <In label="Логин" name="login" required auto="username" autoCapitalize="none" spellCheck={false} hint="Латинские буквы и цифры, можно адрес почты" /><In label="Почта для восстановления, по желанию" name="email" type="email" auto="email" />
        <In label="Пароль" name="password" type="password" auto="new-password" minLength={8} required hint="Не короче 8 знаков" /><In label="Пароль ещё раз" name="repeat" type="password" auto="new-password" required />
        <Err>{f.error}</Err><button className="btn primary w-full" disabled={f.busy}>Создать и войти</button>
      </form>
    </Frame>
  );
}
export function Invite({ token }: { token: string }) {
  const router = useRouter(), [who, setWho] = useState<any>(null), [bad, setBad] = useState('');
  useEffect(() => { api('invite/' + token).then(setWho, (e) => setBad(e.message)); }, [token]);
  const f = useForm(async (d) => { pair(d); const r = await api('invite/' + token, 'POST', { password: d.password }); router.push(r.login ? '/login' : '/dashboard'); });
  if (bad) return <Frame title="Ссылка не работает" text={bad}><a className="btn" href="/login">Ко входу</a></Frame>;
  if (!who) return <Frame title="Проверяем ссылку…"><div className="skel h-24" /></Frame>;
  const fresh = who.kind === 'invite';
  return (
    <Frame title={fresh ? `Здравствуйте, ${who.name}` : 'Новый пароль'} text={<>Ваш логин: <b className="font-semibold text-ink">{who.login}</b></>}>
      <form onSubmit={f.submit}>
        <input type="hidden" name="username" autoComplete="username" value={who.login} readOnly />
        <In label="Придумайте пароль" name="password" type="password" auto="new-password" minLength={8} required autoFocus hint="Не короче 8 знаков" /><In label="Пароль ещё раз" name="repeat" type="password" auto="new-password" required />
        {fresh && <Attach label="Есть таблица с проектами? Приложите её" />}
        <Err>{f.error}</Err><button className="btn primary w-full" disabled={f.busy}>Сохранить и войти</button>
      </form>
    </Frame>
  );
}
