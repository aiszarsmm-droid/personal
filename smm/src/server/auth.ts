import { q, tx, type Query } from './db';
import { checkPassword, checkTotp, decrypt, hashPassword, newId, sha, token } from './crypto';
import { DEFAULT_OPTIONS, DEFAULT_PLATFORMS, BUILTIN_METRICS, type Role } from '@/shared/entities';

export class HttpError extends Error {
  constructor(public status: number, message: string, public data?: Record<string, unknown>) { super(message); }
}
export interface Ctx {
  user: { id: string; name: string; login: string; email: string | null; is_platform_owner: boolean; totp_enabled: boolean };
  ws: string;
  wsName: string;
  settings: Record<string, any>;
  role: Role;
  /** Доступные проекты; null — все. */
  projects: Set<string> | null;
  /** Владелец сервиса зашёл в чужую платформу. */
  visiting: boolean;
  session: string;
}
export const COOKIE = 'smm_session';
const DAY = 864e5;

export async function getCtx(raw: string | undefined): Promise<Ctx | null> {
  if (!raw) return null;
  const h = sha(raw);
  const [s] = await q(
    `select s.workspace_id, s.seen_at, u.id, u.name, u.login, u.email, u.is_platform_owner, u.totp_enabled, w.name as ws_name, w.settings, m.role
     from sessions s join users u on u.id = s.user_id join workspaces w on w.id = s.workspace_id
     left join memberships m on m.user_id = u.id and m.workspace_id = s.workspace_id
     where s.token_hash = $1 and s.expires_at > now() and not u.blocked`, [h]);
  if (!s || (!s.role && !s.is_platform_owner)) return null;
  if (Date.now() - +new Date(s.seen_at) > 3e5) await q('update sessions set seen_at = now() where token_hash = $1', [h]);
  const role: Role = s.role || 'owner';
  let projects: Set<string> | null = null;
  if (role !== 'owner') projects = new Set((await q('select project_id from project_access where user_id = $1 and workspace_id = $2', [s.id, s.workspace_id])).map((r) => r.project_id));
  return {
    user: { id: s.id, name: s.name, login: s.login, email: s.email, is_platform_owner: s.is_platform_owner, totp_enabled: s.totp_enabled },
    ws: s.workspace_id, wsName: s.ws_name, settings: s.settings || {}, role, projects, visiting: !s.role, session: h,
  };
}

export async function createSession(userId: string, agent: string, remember: boolean) {
  const [m] = await q('select workspace_id from memberships where user_id = $1 order by (role = \'owner\') desc limit 1', [userId]);
  if (!m) throw new HttpError(403, 'У этого входа нет доступа ни к одной платформе');
  const raw = token(), days = remember ? 60 : 1;
  await q('insert into sessions (token_hash, user_id, workspace_id, agent, expires_at) values ($1,$2,$3,$4,$5)', [sha(raw), userId, m.workspace_id, agent.slice(0, 200), new Date(Date.now() + days * DAY).toISOString()]);
  await q('update users set last_login_at = now() where id = $1', [userId]);
  await q('delete from sessions where expires_at < now()');
  return { raw, maxAge: remember ? days * 86400 : undefined };
}

export const normLogin = (s: unknown) => String(s ?? '').trim().toLowerCase();
export function checkNewPassword(p: unknown): string {
  if (typeof p !== 'string' || p.length < 8) throw new HttpError(400, 'Пароль должен быть не короче 8 знаков');
  if (p.length > 200) throw new HttpError(400, 'Пароль слишком длинный');
  return p;
}

async function assertNotLocked(login: string) {
  const [a] = await q('select locked_until from login_attempts where login = $1 and locked_until > now()', [login]);
  if (a) throw new HttpError(429, `Слишком много попыток. Вход откроется через ${Math.max(1, Math.ceil((+new Date(a.locked_until) - Date.now()) / 6e4))} мин.`);
}
/** Попытка засчитывается до проверки пароля, поэтому параллельным перебором лимит не обойти. */
async function reserveAttempt(login: string): Promise<number> {
  const [r] = await q(
    `insert into login_attempts (login, fails) values ($1, 1) on conflict (login) do update set
       fails = case when login_attempts.locked_until is not null or login_attempts.updated_at < now() - interval '15 minutes' then 1 else login_attempts.fails + 1 end,
       locked_until = null, updated_at = now()
     where login_attempts.locked_until is null or login_attempts.locked_until <= now() returning fails`, [login]);
  if (!r) { await assertNotLocked(login); throw new HttpError(429, 'Слишком много попыток. Попробуйте через 15 минут.'); }
  if (r.fails > 5) { await lock(login); throw new HttpError(429, 'Слишком много попыток. Вход закрыт на 15 минут.'); }
  return r.fails;
}
const lock = (login: string) => q("update login_attempts set locked_until = now() + interval '15 minutes' where login = $1", [login]);

export async function login(rawLogin: unknown, password: unknown, code: unknown) {
  const name = normLogin(rawLogin);
  if (!name || typeof password !== 'string' || !password) throw new HttpError(400, 'Введите логин и пароль');
  if (name.length > 200 || password.length > 200) throw new HttpError(400, 'Неверный логин или пароль');
  const [u] = await q('select * from users where login = $1 or lower(email) = $1 order by (login = $1) desc limit 1', [name]);
  const who = u ? u.login : name;
  await assertNotLocked(who);
  const n = await reserveAttempt(who);
  const fail = async (msg: string): Promise<never> => {
    if (n >= 5) { await lock(who); throw new HttpError(429, 'Пять неверных попыток. Вход закрыт на 15 минут.'); }
    throw new HttpError(401, `${msg}. Осталось попыток: ${5 - n}`);
  };
  if (!(await checkPassword(password, u?.password_hash ?? null)) || !u) return fail('Неверный логин или пароль');
  if (u.blocked) throw new HttpError(403, 'Доступ приостановлен. Обратитесь к владельцу платформы.');
  if (u.totp_enabled) {
    if (!code) {
      await q('update login_attempts set fails = greatest(fails - 1, 0) where login = $1', [who]);
      return { needCode: true as const };
    }
    const step = checkTotp(decrypt(u.totp_secret), String(code), u.totp_last || 0);
    if (!step) return fail('Неверный код из приложения');
    if (!(await q('update users set totp_last = $2 where id = $1 and coalesce(totp_last, 0) < $2 returning id', [u.id, step])).length) return fail('Код уже использован');
  }
  await q('delete from login_attempts where login = $1', [who]);
  return { userId: u.id as string };
}

export async function issueToken(userId: string, kind: 'invite' | 'reset', hours: number) {
  const raw = token();
  await q('delete from user_tokens where user_id = $1 or expires_at < now()', [userId]);
  await q('insert into user_tokens (token_hash, user_id, kind, expires_at) values ($1,$2,$3,$4)', [sha(raw), userId, kind, new Date(Date.now() + hours * 36e5).toISOString()]);
  return raw;
}
export async function tokenUser(raw: unknown) {
  const [r] = await q('select t.kind, u.id, u.login, u.name, u.blocked from user_tokens t join users u on u.id = t.user_id where t.token_hash = $1 and t.expires_at > now()', [sha(String(raw ?? ''))]);
  if (!r || r.blocked) throw new HttpError(404, 'Ссылка устарела или уже использована. Попросите новую.');
  return r;
}
export async function setPasswordByToken(raw: unknown, password: unknown) {
  const p = await hashPassword(checkNewPassword(password)), u = await tokenUser(raw);
  if (!(await q('delete from user_tokens where token_hash = $1 returning user_id', [sha(String(raw))])).length) throw new HttpError(404, 'Ссылка уже использована');
  await q('update users set password_hash = $2 where id = $1', [u.id, p]);
  await q('delete from sessions where user_id = $1', [u.id]);
  await q('delete from login_attempts where login = $1', [u.login]);
  const [t] = await q('select totp_enabled from users where id = $1', [u.id]);
  return { userId: u.id as string, needCode: !!t.totp_enabled };
}

export async function createWorkspace(name: string, run: Query = q) {
  const id = newId('w_');
  await run('insert into workspaces (id, name) values ($1,$2)', [id, name]);
  for (const [i, [n, color]] of DEFAULT_PLATFORMS.entries()) await run('insert into platforms (workspace_id,id,name,color,sort) values ($1,$2,$3,$4,$5)', [id, newId('pl_'), n, color, i]);
  for (const [i, [key, n, unit, agg]] of BUILTIN_METRICS.entries()) await run('insert into metrics (workspace_id,id,key,name,unit,agg,builtin,sort) values ($1,$2,$3,$4,$5,$6,true,$7)', [id, newId('m_'), key, n, unit, agg, i]);
  for (const [i, [list, n, color, role]] of DEFAULT_OPTIONS.entries()) await run('insert into options (workspace_id,id,list,name,color,role,sort) values ($1,$2,$3,$4,$5,$6,$7)', [id, newId('o_'), list, n, color, role, i]);
  return id;
}

/* ---------- Первый запуск ---------- */
export const needsSetup = async () => !(await q('select 1 from users limit 1')).length;
export async function setupCode(): Promise<string> {
  if (process.env.SETUP_CODE) return process.env.SETUP_CODE;
  await q("insert into app_settings (key, value) values ('setup_code', $1) on conflict do nothing", [JSON.stringify(token().slice(0, 12))]);
  return (await q("select value from app_settings where key = 'setup_code'"))[0].value;
}
export async function setupOwner(b: any) {
  const pass = await hashPassword(checkNewPassword(b.password)), log = normLogin(b.login), name = String(b.name || '').trim(), email = String(b.email || '').trim() || null;
  if (!validLogin(log)) throw new HttpError(400, LOGIN_RULE);
  if (!name) throw new HttpError(400, 'Напишите имя');
  return tx(async (t) => {
    await t('lock table users in exclusive mode');
    if ((await t('select 1 from users limit 1')).length) throw new HttpError(409, 'Владелец уже создан');
    const id = newId('u_'), ws = await createWorkspace(String(b.workspace || '').trim() || 'Моя платформа', t);
    await t('insert into users (id, login, email, name, password_hash, is_platform_owner) values ($1,$2,$3,$4,$5,true)', [id, log, email, name, pass]);
    await t("insert into memberships (user_id, workspace_id, role) values ($1,$2,'owner')", [id, ws]);
    return id;
  });
}
export const LOGIN_RULE = 'Логин: от 3 знаков, латинские буквы, цифры, точка, дефис, подчёркивание или адрес почты';
export const validLogin = (s: string) => /^[a-z0-9._@+-]{3,100}$/.test(s);
