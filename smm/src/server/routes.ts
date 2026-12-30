import ExcelJS from 'exceljs';
import QRCode from 'qrcode';
import { cookies, headers } from 'next/headers';
import { q, tx } from './db';
import * as A from './auth';
import { COOKIE, HttpError, type Ctx } from './auth';
import { checkPassword, checkTotp, decrypt, encrypt, hashPassword, newId, newTotpSecret, sha, sign, same, token } from './crypto';
import { loadDataset, rollRepeats, runOps, undo, visible, writer } from './data';
import { importSheets, preview, readFile, workbook, type SheetPlan } from './import';
import { account, newMappingId, parseAccount, pushSoon, readSheets, resolveConflict, spreadsheetId, syncIntegration } from './sheets';
import { answerFound, checkService, runAgent } from './agent';
import { fillDemo } from './demo';
import { mailReady, sendMail } from './mail';
import { renderPdf } from './pdf';
import { def, ENTITY_NAMES, isEntity, InputError, type Role } from '@/shared/entities';
import { buildReport, REPORT_BLOCKS, type Snapshot } from '@/shared/report';
import { parsePeriod, fmt } from '@/shared/dates';
import { periodKey } from '@/shared/insights';

interface Req { req: Request; p: string[]; body: any; url: URL }
type H = (r: Req, ctx: Ctx) => Promise<any>;
type Open = (r: Req) => Promise<any>;

const need = (ctx: Ctx, ...roles: Role[]) => { if (!roles.includes(ctx.role)) throw new HttpError(403, 'Недостаточно прав'); };
const superOnly = (ctx: Ctx) => { if (!ctx.user.is_platform_owner) throw new HttpError(403, 'Это доступно только владельцу сервиса'); };
const str = (v: unknown, max = 500) => String(v ?? '').trim().slice(0, max);

async function origin(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const h = await headers();
  return `${(h.get('x-forwarded-proto') || 'http').split(',')[0]}://${h.get('x-forwarded-host') || h.get('host')}`;
}
async function startSession(userId: string, req: Request, remember: boolean) {
  const s = await A.createSession(userId, req.headers.get('user-agent') || '', remember);
  (await cookies()).set(COOKIE, s.raw, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: s.maxAge, secure: (await origin()).startsWith('https:') });
}
const file = (body: Buffer | string, mime: string, name: string, inline = false) =>
  new Response(body as any, { headers: { 'Content-Type': mime, 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'private, no-store' } });
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/* ---------- Без входа ---------- */
const open: Record<string, Open> = {
  'GET state': async () => ({ setup: await A.needsSetup(), mail: mailReady() }),
  'POST setup': async ({ req, body }) => {
    if (!(await A.needsSetup())) throw new HttpError(409, 'Владелец уже создан');
    const n = await q("insert into login_attempts (login, fails) values ('#setup', 1) on conflict (login) do update set fails = case when login_attempts.updated_at < now() - interval '15 minutes' then 1 else login_attempts.fails + 1 end, updated_at = now() returning fails");
    if (n[0].fails > 10) throw new HttpError(429, 'Слишком много попыток. Подождите 15 минут.');
    if (!same(str(body.code), await A.setupCode())) throw new HttpError(403, 'Неверный код первого запуска');
    await startSession(await A.setupOwner(body), req, true);
    return { ok: true };
  },
  'POST login': async ({ req, body }) => {
    const r = await A.login(body.login, body.password, body.code);
    if ('needCode' in r) return r;
    await startSession(r.userId!, req, !!body.remember);
    return { ok: true };
  },
  'POST forgot': async ({ body }) => {
    if (!mailReady()) throw new HttpError(400, 'Почта на платформе не настроена. Попросите владельца прислать ссылку для нового пароля.');
    const l = A.normLogin(body.login);
    const [u] = await q('select id, email from users where (login = $1 or lower(email) = $1) and email is not null and not blocked', [l]);
    const [busy] = u ? await q("select 1 from user_tokens where user_id = $1 and kind = 'reset' and expires_at > now() + interval '58 minutes'", [u.id]) : [];
    if (u && !busy) {
      // Адрес в письме берём только из настройки сервера: заголовок запроса может подделать кто угодно.
      const base = process.env.APP_URL?.replace(/\/$/, '');
      if (!base) throw new HttpError(500, 'На сервере не задан APP_URL, письмо отправить нельзя');
      const t = await A.issueToken(u.id, 'reset', 1);
      sendMail(u.email, 'Новый пароль', `Чтобы задать новый пароль, откройте ссылку. Она действует один час.\n\n${base}/invite/${t}\n\nЕсли вы этого не просили, ничего делать не нужно.`).catch((e) => console.error('Почта:', e.message));
    }
    return { ok: true };
  },
  'GET invite/*': async ({ p }) => { const u = await A.tokenUser(p[1]); return { name: u.name, login: u.login, kind: u.kind }; },
  'POST invite/*': async ({ req, p, body }) => {
    const r = await A.setPasswordByToken(p[1], body.password);
    if (r.needCode) return { login: true }; // со вторым шагом входим обычным путём
    await startSession(r.userId, req, true);
    return { ok: true };
  },
  'GET shared/*': async ({ p }) => { const r = await sharedReport(p[1]); return { snapshot: r.snapshot, created_at: r.created_at, version: r.version }; },
  'GET shared/*/files/*': async ({ p }) => {
    const r = await sharedReport(p[1]);
    if (!JSON.stringify(r.snapshot).includes(`/api/files/${p[3]}"`) && r.snapshot.project.logo !== p[3]) throw new HttpError(404, 'Файл не найден');
    return sendFile(r.workspace_id, p[3]);
  },
};
export async function sharedReport(t: string) {
  // Внутренняя ссылка для печати PDF: подписана и живёт две минуты.
  const m = t.match(/^print~([\w-]+)~([\w-]+)~(\d+)~([\w-]+)$/);
  const [r] = m
    ? +m[3] > Date.now() && same(m[4], sign(`print|${m[1]}|${m[2]}|${m[3]}`)) ? await q('select * from reports where workspace_id = $1 and id = $2 and deleted_at is null', [m[1], m[2]]) : []
    : await q('select * from reports where share_token = $1 and share_expires > now() and deleted_at is null', [t]);
  if (!r) throw new HttpError(404, 'Ссылка на отчёт больше не действует');
  return r as { workspace_id: string; id: string; snapshot: Snapshot; created_at: string; version: number };
}
const SAFE = /^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm|quicktime))$/;
async function sendFile(ws: string, id: string) {
  const [f] = await q('select mime, data, name from files where workspace_id = $1 and id = $2', [ws, id]);
  if (!f) throw new HttpError(404, 'Файл не найден');
  return new Response(Buffer.from(f.data) as any, { headers: { 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
}
const sniff = (b: Buffer): string | null => {
  const h = b.subarray(0, 12).toString('latin1');
  if (h.startsWith('\x89PNG')) return 'image/png';
  if (h.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (h.startsWith('GIF8')) return 'image/gif';
  if (h.startsWith('RIFF') && h.slice(8) === 'WEBP') return 'image/webp';
  if (h.slice(4, 8) === 'ftyp') return h.slice(8) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  if (h.startsWith('\x1a\x45\xdf\xa3')) return 'video/webm';
  return null;
};

/* ---------- С входом ---------- */
async function report(ctx: Ctx, id: string) {
  const [r] = await q('select * from reports where workspace_id = $1 and id = $2 and deleted_at is null', [ctx.ws, id]);
  if (!r || (ctx.projects && !ctx.projects.has(r.project_id))) throw new HttpError(404, 'Отчёт не найден');
  return r;
}
async function integration(ctx: Ctx, id: string) {
  need(ctx, 'owner');
  const [r] = await q('select * from integrations where workspace_id = $1 and id = $2', [ctx.ws, id]);
  if (!r) throw new HttpError(404, 'Интеграция не найдена');
  return r;
}
async function saveMappings(id: string, ctx: Ctx, list: any[]) {
  if (!Array.isArray(list) || !list.length) throw new HttpError(400, 'Выберите хотя бы один лист');
  await tx(async (t) => {
    const keep: string[] = [];
    for (const m of list) {
      if (!isEntity(m.entity) || !m.mapping || typeof m.mapping !== 'object') throw new HttpError(400, 'Проверьте сопоставление колонок');
      if (m.default_project && !(await t('select 1 from projects where workspace_id = $1 and id = $2', [ctx.ws, m.default_project])).length) throw new HttpError(400, 'Проект не найден');
      // Сопоставление обновляем на месте: связь строк с записями сохраняется.
      const [old] = await t('select id from field_mappings where integration_id = $1 and sheet = $2 and entity = $3', [id, m.sheet, m.entity]);
      const mid = old?.id || newMappingId();
      keep.push(mid);
      await t(`insert into field_mappings (id, integration_id, sheet, entity, mapping, default_project, header_row) values ($1,$2,$3,$4,$5,$6,$7) on conflict (id) do update set mapping = $5, default_project = $6, header_row = $7`,
        [mid, id, str(m.sheet), m.entity, JSON.stringify(m.mapping), m.default_project || null, Math.max(1, Math.floor(Number(m.header_row) || 1))]);
    }
    await t('delete from field_mappings where integration_id = $1 and not (id = any($2))', [id, keep]);
  });
}
async function people(ctx: Ctx, id?: string) {
  const rows = await q(
    `select u.id, u.login, u.email, u.name, u.blocked, u.is_platform_owner, u.last_login_at, u.password_hash is not null as active, u.totp_enabled, m.role, m.workspace_id, w.name as workspace,
       (select count(*)::int from projects p where p.workspace_id = m.workspace_id and p.deleted_at is null) as projects_count,
       coalesce((select json_agg(project_id) from project_access a where a.user_id = u.id and a.workspace_id = m.workspace_id), '[]') as project_ids
     from memberships m join users u on u.id = m.user_id join workspaces w on w.id = m.workspace_id
     where (m.workspace_id = $1 or $2) and ($3::text is null or u.id = $3) order by u.created_at`, [ctx.ws, ctx.user.is_platform_owner, id ?? null]);
  return rows;
}
async function person(ctx: Ctx, id: string) {
  need(ctx, 'owner');
  const [u] = await people(ctx, id);
  if (!u) throw new HttpError(404, 'Человек не найден');
  // Владелец обычной платформы управляет только своими помощниками и клиентами.
  if (!ctx.user.is_platform_owner && (u.role === 'owner' || u.is_platform_owner)) throw new HttpError(403, 'Недостаточно прав');
  return u;
}
async function setAccess(ctx: Ctx, user: string, ws: string, role: string, ids: unknown) {
  const list = Array.isArray(ids) ? ids.map(String) : [];
  if (role === 'client' && list.length !== 1) throw new HttpError(400, 'Клиенту выберите один проект');
  if (role === 'assistant' && !list.length) throw new HttpError(400, 'Помощнику выберите хотя бы один проект');
  await tx(async (t) => {
    await t('delete from project_access where user_id = $1 and workspace_id = $2', [user, ws]);
    for (const p of list) {
      if (!(await t('select 1 from projects where workspace_id = $1 and id = $2', [ws, p])).length) throw new HttpError(400, 'Проект не найден');
      await t('insert into project_access (user_id, workspace_id, project_id) values ($1,$2,$3) on conflict do nothing', [user, ws, p]);
    }
  });
}

const routes: Record<string, H> = {
  'POST logout': async (_r, ctx) => { await q('delete from sessions where token_hash = $1', [ctx.session]); (await cookies()).delete(COOKIE); return { ok: true }; },
  'POST logout-all': async (_r, ctx) => { await q('delete from sessions where user_id = $1', [ctx.user.id]); (await cookies()).delete(COOKIE); return { ok: true }; },
  'GET sessions': async (_r, ctx) => (await q('select token_hash, agent, created_at, seen_at from sessions where user_id = $1 and expires_at > now() order by seen_at desc', [ctx.user.id])).map((s) => ({ id: sha(s.token_hash).slice(0, 12), agent: s.agent, created_at: s.created_at, seen_at: s.seen_at, current: s.token_hash === ctx.session })),
  'POST password': async ({ body }, ctx) => {
    await A.login(ctx.user.login, body.current, undefined);
    await q('update users set password_hash = $2 where id = $1', [ctx.user.id, await hashPassword(A.checkNewPassword(body.password))]);
    await q('delete from sessions where user_id = $1 and token_hash <> $2', [ctx.user.id, ctx.session]);
    return { ok: true };
  },
  'PATCH me': async ({ body }, ctx) => {
    const name = str(body.name, 100), email = str(body.email, 200) || null;
    if (!name) throw new HttpError(400, 'Напишите имя');
    if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'Проверьте адрес почты');
    await q('update users set name = $2, email = $3 where id = $1', [ctx.user.id, name, email]).catch((e) => { throw e.code === '23505' ? new HttpError(409, 'Эта почта уже занята') : e; });
    return { ok: true };
  },
  'POST totp/start': async (_r, ctx) => {
    if (ctx.user.totp_enabled) throw new HttpError(409, 'Второй шаг уже включён');
    const s = newTotpSecret();
    await q('update users set totp_secret = $2, totp_last = null where id = $1', [ctx.user.id, encrypt(s)]);
    return { secret: s, qr: await QRCode.toDataURL(`otpauth://totp/${encodeURIComponent('SMM:' + ctx.user.login)}?secret=${s}&issuer=SMM`, { margin: 1, width: 220 }) };
  },
  'POST totp/enable': async ({ body }, ctx) => {
    const [u] = await q('select totp_secret from users where id = $1', [ctx.user.id]);
    const step = u.totp_secret && checkTotp(decrypt(u.totp_secret), str(body.code));
    if (!step) throw new HttpError(400, 'Код не подошёл. Проверьте время на телефоне.');
    await q('update users set totp_enabled = true, totp_last = $2 where id = $1', [ctx.user.id, step]);
    return { ok: true };
  },
  'POST totp/disable': async ({ body }, ctx) => {
    const [u] = await q('select password_hash from users where id = $1', [ctx.user.id]);
    if (!(await checkPassword(str(body.password, 200), u.password_hash))) throw new HttpError(403, 'Неверный пароль');
    await q('update users set totp_enabled = false, totp_secret = null where id = $1', [ctx.user.id]);
    return { ok: true };
  },

  'GET bootstrap': async (_r, ctx) => {
    if (ctx.role !== 'client') await rollRepeats(ctx.ws);
    const ds = visible(ctx, await loadDataset(ctx.ws)), team = ctx.role !== 'client';
    const [locked, integ, conflicts, found, reports] = await Promise.all([
      team ? q("select s.entity, s.record_id, i.config->>'url' as url from sync_rows s join integrations i on i.id = s.integration_id where s.workspace_id = $1 and i.config->>'mode' = 'read'", [ctx.ws]) : [],
      ctx.role === 'owner' ? q("select max(last_sync_at) as at, max(last_error) as error, count(*)::int as n from integrations where workspace_id = $1 and status = 'on' and kind <> 'google_key'", [ctx.ws]) : [],
      ctx.role === 'owner' ? q('select s.mapping_id, s.entity, s.record_id, s.conflict, s.base from sync_rows s where s.workspace_id = $1 and s.conflict is not null', [ctx.ws]) : [],
      team ? q("select id, project_id, platform_id, url, text, published_at, post_id from found_posts where workspace_id = $1 and status = 'ask' order by published_at desc", [ctx.ws]) : [],
      q("select id, project_id, title, period_key, version, created_at, created_by, share_expires, share_token is not null and share_expires > now() as shared from reports where workspace_id = $1 and deleted_at is null order by created_at desc", [ctx.ws]),
    ]);
    const live = new Set(ds.projects.map((p) => p.id));
    return {
      me: { ...ctx.user, role: ctx.role, visiting: ctx.visiting }, workspace: { id: ctx.ws, name: ctx.wsName, settings: ctx.settings }, data: ds,
      locked: Object.fromEntries(locked.map((l) => [l.record_id, l.url])), sync: integ[0] || null, conflicts, found: found.filter((f) => live.has(f.project_id)),
      reports: reports.filter((r) => live.has(r.project_id)).map((r) => (ctx.role === 'owner' ? r : { ...r, share_expires: null })),
    };
  },
  'POST ops': async ({ body }, ctx) => { const r = await runOps(ctx, body.ops); await pushSoon(ctx.ws); return r; },
  'POST undo': async (_r, ctx) => { need(ctx, 'owner', 'assistant'); const r = await undo(ctx); await pushSoon(ctx.ws); return r; },
  'GET audit': async ({ url }, ctx) => {
    need(ctx, 'owner', 'assistant');
    const e = url.searchParams.get('entity'), id = url.searchParams.get('id'), before = Number(url.searchParams.get('before')) || null;
    return q(`select id, user_name, op, entity, record_id, project_id, title, before, after, undone, created_at from audit_log where workspace_id = $1 and ($2::text is null or entity = $2) and ($3::text is null or record_id = $3) and ($4::bigint is null or id < $4)
      and ($5::text[] is null or project_id = any($5)) order by id desc limit 100`, [ctx.ws, e, id, before, ctx.projects ? [...ctx.projects] : null]);
  },
  'GET trash': async (_r, ctx) => {
    need(ctx, 'owner', 'assistant');
    const out: any[] = [];
    for (const e of ENTITY_NAMES) {
      const d = def(e);
      if (!d.write.includes(ctx.role)) continue;
      for (const r of await q(`select * from ${e} where workspace_id = $1 and deleted_at is not null order by deleted_at desc limit 200`, [ctx.ws])) if (!ctx.projects || ctx.projects.has(r.project_id)) out.push({ entity: e, id: r.id, title: r[d.title], project_id: r.project_id ?? null, deleted_at: r.deleted_at });
    }
    if (ctx.role === 'owner') for (const r of await q('select id, title, project_id, deleted_at from reports where workspace_id = $1 and deleted_at is not null', [ctx.ws])) out.push({ entity: 'reports', ...r });
    return out.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
  },
  'PATCH workspace': async ({ body }, ctx) => {
    need(ctx, 'owner');
    if (body.name !== undefined) { const n = str(body.name, 100); if (!n) throw new HttpError(400, 'Напишите название'); await q('update workspaces set name = $2 where id = $1', [ctx.ws, n]); }
    if (body.settings) {
      const s: Record<string, any> = {}, i = body.settings;
      if (/^#[0-9a-f]{6}$/i.test(i.accent ?? '')) s.accent = i.accent;
      if (['full', 'calm', 'off'].includes(i.effects)) s.effects = i.effects;
      if ([15, 16, 17].includes(i.fontSize)) s.fontSize = i.fontSize;
      if (Array.isArray(i.reportBlocks)) s.reportBlocks = i.reportBlocks.filter((x: string) => x in REPORT_BLOCKS);
      if (i.reportAccent === '' || /^#[0-9a-f]{6}$/i.test(i.reportAccent ?? '')) s.reportAccent = i.reportAccent;
      if (i.sprintDays >= 1 && i.sprintDays <= 60) s.sprintDays = Math.round(i.sprintDays);
      if (typeof i.onboarded === 'boolean') s.onboarded = i.onboarded;
      await q('update workspaces set settings = settings || $2 where id = $1', [ctx.ws, JSON.stringify(s)]);
    }
    return { ok: true };
  },
  'POST demo': async (_r, ctx) => { need(ctx, 'owner'); return tx(async (t) => { await fillDemo(writer(ctx, t), await loadDataset(ctx.ws, t)); return { ok: true }; }); },

  'POST import/preview': async ({ body }, ctx) => { need(ctx, 'owner'); const f = body.get('file') as File; return preview(await readFile(f.name, Buffer.from(await f.arrayBuffer())), await loadDataset(ctx.ws)); },
  'POST import/commit': async ({ body }, ctx) => {
    need(ctx, 'owner');
    const f = body.get('file') as File, o = JSON.parse(String(body.get('options') || '{}')) as { sheets: SheetPlan[]; createMissing: boolean; dry: boolean };
    if (!Array.isArray(o.sheets) || !o.sheets.length) throw new HttpError(400, 'Выберите хотя бы один лист');
    const sheets = await readFile(f.name, Buffer.from(await f.arrayBuffer()));
    class Dry extends Error { constructor(public r: any) { super(); } }
    try {
      const r = await tx(async (t) => {
        const w = writer(ctx, t);
        const res = await importSheets(w, await loadDataset(ctx.ws, t), sheets, o.sheets, o.createMissing !== false);
        if (o.dry) throw new Dry(res);
        return res;
      });
      await pushSoon(ctx.ws);
      return r;
    } catch (e) { if (e instanceof Dry) return e.r; throw e; }
  },
  'GET template.xlsx': async (_r, ctx) => file(await workbook(null, (await loadDataset(ctx.ws)).metrics), XLSX, 'Шаблон для платформы.xlsx'),
  'GET export.xlsx': async (_r, ctx) => { need(ctx, 'owner'); const ds = await loadDataset(ctx.ws); return file(await workbook(ds, ds.metrics), XLSX, `${ctx.wsName} — все данные.xlsx`); },
  'POST files': async ({ body }, ctx) => {
    need(ctx, 'owner', 'assistant');
    const f = body.get('file') as File, pid = str(body.get('project_id')) || null;
    if (ctx.projects && (!pid || !ctx.projects.has(pid))) throw new HttpError(403, 'Нет доступа к этому проекту');
    if (!f || f.size > 25e6) throw new HttpError(400, 'Файл больше 25 МБ. Загрузите его на Google Диск и вставьте ссылку.');
    const b = Buffer.from(await f.arrayBuffer()), mime = sniff(b);
    if (!mime || !SAFE.test(mime)) throw new HttpError(400, 'Подходят изображения PNG, JPG, WEBP, GIF и видео MP4, MOV, WEBM');
    const id = newId('f_');
    await q('insert into files (id, workspace_id, project_id, name, mime, size, data) values ($1,$2,$3,$4,$5,$6,$7)', [id, ctx.ws, pid, f.name.slice(0, 200), mime, b.length, b]);
    return { id, mime, name: f.name };
  },
  'GET files/*': async ({ p }, ctx) => {
    const [f] = await q('select project_id from files where workspace_id = $1 and id = $2', [ctx.ws, p[1]]);
    if (!f || (ctx.projects && !ctx.projects.has(f.project_id))) throw new HttpError(404, 'Файл не найден');
    return sendFile(ctx.ws, p[1]);
  },

  /* Люди и платформы */
  'GET people': async (_r, ctx) => { need(ctx, 'owner'); return people(ctx); },
  'POST people': async ({ body }, ctx) => {
    need(ctx, 'owner');
    const log = A.normLogin(body.login), name = str(body.name, 100), role = String(body.role), email = str(body.email, 200) || null;
    if (!A.validLogin(log)) throw new HttpError(400, A.LOGIN_RULE);
    if (!name) throw new HttpError(400, 'Напишите имя');
    if (!['owner', 'assistant', 'client'].includes(role)) throw new HttpError(400, 'Выберите роль');
    if (role === 'owner') superOnly(ctx); // отдельную платформу выдаёт только владелец сервиса
    const hash = body.password ? await hashPassword(A.checkNewPassword(body.password)) : null, id = newId('u_');
    await tx(async (t) => {
      const ws = role === 'owner' ? await A.createWorkspace(str(body.workspace, 100) || `Платформа: ${name}`, t) : ctx.ws;
      await t('insert into users (id, login, email, name, password_hash) values ($1,$2,$3,$4,$5)', [id, log, email, name, hash]);
      await t('insert into memberships (user_id, workspace_id, role) values ($1,$2,$3)', [id, ws, role]);
    }).catch((e) => { throw e.code === '23505' ? new HttpError(409, 'Такой логин или почта уже заняты') : e; });
    if (role !== 'owner') try { await setAccess(ctx, id, ctx.ws, role, body.project_ids); } catch (e) { await q('delete from users where id = $1', [id]); throw e; }
    return { id, link: hash ? null : `${await origin()}/invite/${await A.issueToken(id, 'invite', 24 * 7)}` };
  },
  'PATCH people/*': async ({ p, body }, ctx) => {
    const u = await person(ctx, p[1]);
    if (body.blocked !== undefined) {
      if (u.id === ctx.user.id) throw new HttpError(400, 'Нельзя закрыть доступ самому себе');
      await q('update users set blocked = $2 where id = $1', [u.id, !!body.blocked]);
      if (body.blocked) await q('delete from sessions where user_id = $1', [u.id]);
    }
    if (body.name) await q('update users set name = $2 where id = $1', [u.id, str(body.name, 100)]);
    if (body.project_ids && u.role !== 'owner') await setAccess(ctx, u.id, u.workspace_id, u.role, body.project_ids);
    return { ok: true };
  },
  'POST people/*/link': async ({ p }, ctx) => { const u = await person(ctx, p[1]); return { link: `${await origin()}/invite/${await A.issueToken(u.id, u.active ? 'reset' : 'invite', u.active ? 24 : 24 * 7)}` }; },
  'POST people/*/totp-off': async ({ p }, ctx) => { const u = await person(ctx, p[1]); await q('update users set totp_enabled = false, totp_secret = null where id = $1', [u.id]); return { ok: true }; },
  'DELETE people/*': async ({ p }, ctx) => {
    const u = await person(ctx, p[1]);
    if (u.role === 'owner') throw new HttpError(400, 'Владельца платформы можно только заблокировать: его данные сохранятся');
    await q('delete from users where id = $1', [u.id]);
    return { ok: true };
  },
  'POST enter': async ({ body }, ctx) => {
    const ws = str(body.workspace_id);
    if (!(await q('select 1 from memberships where user_id = $1 and workspace_id = $2', [ctx.user.id, ws])).length) superOnly(ctx);
    const [w] = await q('select id from workspaces where id = $1', [ws]);
    if (!w) throw new HttpError(404, 'Платформа не найдена');
    await q('update sessions set workspace_id = $2 where token_hash = $1', [ctx.session, ws]);
    // Заход в чужую платформу виден её владельцу в истории.
    if (ws !== ctx.ws && !(await q('select 1 from memberships where user_id = $1 and workspace_id = $2', [ctx.user.id, ws])).length) await q("insert into audit_log (workspace_id, user_id, user_name, group_id, op, entity, record_id, title) values ($1,$2,$3,$4,'login','workspace',$1,'Вход поддержки')", [ws, ctx.user.id, `${ctx.user.name} (поддержка)`, newId('h_')]);
    return { ok: true };
  },
  'POST home': async (_r, ctx) => { const [m] = await q("select workspace_id from memberships where user_id = $1 order by (role = 'owner') desc limit 1", [ctx.user.id]); await q('update sessions set workspace_id = $2 where token_hash = $1', [ctx.session, m.workspace_id]); return { ok: true }; },

  /* Интеграции */
  'GET integrations': async (_r, ctx) => {
    need(ctx, 'owner');
    const list = await q('select id, kind, name, config, secret_tail, status, last_sync_at, last_error from integrations where workspace_id = $1 order by created_at', [ctx.ws]);
    for (const i of list) i.mappings = await q('select sheet, entity, mapping, default_project, header_row from field_mappings where integration_id = $1', [i.id]);
    const email = await account(ctx.ws).then((a) => a.client_email, () => null);
    return { list, email, common: !!process.env.GOOGLE_SERVICE_ACCOUNT_JSON, log: await q('select l.*, i.name from sync_log l left join integrations i on i.id = l.integration_id where l.workspace_id = $1 order by l.id desc limit 200', [ctx.ws]) };
  },
  'POST integrations/key': async ({ body }, ctx) => {
    need(ctx, 'owner');
    const kind = String(body.kind), secret = str(body.secret, 10000);
    if (!secret) throw new HttpError(400, 'Вставьте ключ');
    let name = 'Ключ Google', tail = secret.slice(-4);
    if (kind === 'google_key') { const a = parseAccount(secret); name = a.client_email; tail = a.private_key.replace(/-----[^-]+-----|\s/g, '').slice(-4); }
    else if (kind === 'telegram' || kind === 'vk') name = await checkService(kind, secret);
    else throw new HttpError(400, 'Неизвестный сервис');
    await tx(async (t) => {
      const [old] = await t('select id from integrations where workspace_id = $1 and kind = $2', [ctx.ws, kind]);
      if (old) await t("update integrations set name = $2, secret = $3, secret_tail = $4, last_error = null, status = 'on', config = '{}' where id = $1", [old.id, name, encrypt(secret), tail]);
      else await t('insert into integrations (id, workspace_id, kind, name, secret, secret_tail) values ($1,$2,$3,$4,$5,$6)', [newId('in_'), ctx.ws, kind, name, encrypt(secret), tail]);
    });
    return { ok: true };
  },
  'POST integrations/inspect': async ({ body }, ctx) => { need(ctx, 'owner'); const id = spreadsheetId(str(body.url)), r = await readSheets(await account(ctx.ws), id); return { title: r.title, sheets: preview(r.sheets, await loadDataset(ctx.ws)) }; },
  'POST integrations': async ({ body }, ctx) => {
    need(ctx, 'owner');
    const url = str(body.url), sid = spreadsheetId(url), id = newId('in_');
    if ((await q("select 1 from integrations where workspace_id = $1 and kind = 'google_sheet' and config->>'spreadsheetId' = $2", [ctx.ws, sid])).length) throw new HttpError(409, 'Эта таблица уже подключена. Измените её карточку.');
    await q("insert into integrations (id, workspace_id, kind, name, config) values ($1,$2,'google_sheet',$3,$4)", [id, ctx.ws, str(body.name, 200) || 'Google-таблица', JSON.stringify({ url, spreadsheetId: sid, mode: body.mode === 'two' ? 'two' : 'read' })]);
    try { await saveMappings(id, ctx, body.mappings); } catch (e) { await q('delete from integrations where id = $1', [id]); throw e; }
    return { id, result: await syncIntegration(id) };
  },
  'PATCH integrations/*': async ({ p, body }, ctx) => {
    const it = await integration(ctx, p[1]);
    if (body.status) await q('update integrations set status = $2 where id = $1', [it.id, body.status === 'on' ? 'on' : 'paused']);
    if (body.mode) await q('update integrations set config = config || $2 where id = $1', [it.id, JSON.stringify({ mode: body.mode === 'two' ? 'two' : 'read' })]);
    if (body.mappings) await saveMappings(it.id, ctx, body.mappings);
    return { ok: true };
  },
  'DELETE integrations/*': async ({ p }, ctx) => { const it = await integration(ctx, p[1]); await q('delete from integrations where id = $1', [it.id]); return { ok: true }; },
  'POST integrations/*/sync': async ({ p }, ctx) => { const it = await integration(ctx, p[1]); return it.kind === 'google_sheet' ? syncIntegration(it.id) : runAgent(it.id); },
  'POST sync': async (_r, ctx) => {
    need(ctx, 'owner');
    const errors: string[] = [];
    for (const i of await q("select id, kind, name from integrations where workspace_id = $1 and status = 'on' and kind <> 'google_key'", [ctx.ws])) await (i.kind === 'google_sheet' ? syncIntegration(i.id) : runAgent(i.id)).catch((e) => errors.push(`${i.name}: ${e.message}`));
    return { errors };
  },
  'POST conflicts': async ({ body }, ctx) => { need(ctx, 'owner'); await resolveConflict(ctx.ws, str(body.mapping_id), str(body.record_id), body.take === 'table' ? 'table' : 'platform'); await pushSoon(ctx.ws); return { ok: true }; },
  'POST found/*': async ({ p, body }, ctx) => {
    need(ctx, 'owner', 'assistant');
    const [f] = await q('select project_id from found_posts where workspace_id = $1 and id = $2', [ctx.ws, p[1]]);
    if (!f || (ctx.projects && !ctx.projects.has(f.project_id))) throw new HttpError(404, 'Вопрос уже закрыт');
    await answerFound(ctx.ws, p[1], !!body.yes);
    await pushSoon(ctx.ws);
    return { ok: true };
  },

  /* Отчёты */
  'POST reports': async ({ body }, ctx) => {
    need(ctx, 'owner');
    const period = parsePeriod(body.period);
    if (!period) throw new HttpError(400, 'Неверный период');
    const ds = await loadDataset(ctx.ws), pr = ds.projects.find((x) => x.id === body.project_id);
    if (!pr) throw new HttpError(404, 'Проект не найден');
    const snap = buildReport(ds, pr, { period, platforms: (body.platforms || []).map(String), blocks: (body.blocks || []).map(String), summary: str(body.summary, 5000), plan: str(body.plan, 10000), colors: { accent: ctx.settings.reportAccent || undefined } });
    const id = newId('r_'), key = periodKey(period);
    const [r] = await tx(async (t) => {
      await t('select 1 from projects where workspace_id = $1 and id = $2 for update', [ctx.ws, pr.id]);
      return t(`insert into reports (workspace_id, id, project_id, title, period_key, version, snapshot, created_by) values ($1,$2,$3,$4,$5,(select coalesce(max(version), 0) + 1 from reports where workspace_id = $1 and project_id = $3 and period_key = $5),$6,$7) returning id, version`, [ctx.ws, id, pr.id, `${snap.title} · ${snap.periodTitle}`, key, JSON.stringify(snap), ctx.user.name]);
    });
    return r;
  },
  'GET reports/*': async ({ p }, ctx) => { const r = await report(ctx, p[1]); return { id: r.id, snapshot: r.snapshot, version: r.version, created_at: r.created_at, project_id: r.project_id, share: ctx.role === 'owner' && r.share_token && +new Date(r.share_expires) > Date.now() ? { link: `${await origin()}/r/${r.share_token}`, expires: r.share_expires } : null }; },
  'DELETE reports/*': async ({ p }, ctx) => { need(ctx, 'owner'); const r = await report(ctx, p[1]); await q('update reports set deleted_at = now(), share_token = null where workspace_id = $1 and id = $2', [ctx.ws, r.id]); return { ok: true }; },
  'POST reports/*/restore': async ({ p }, ctx) => { need(ctx, 'owner'); await q('update reports set deleted_at = null where workspace_id = $1 and id = $2', [ctx.ws, p[1]]); return { ok: true }; },
  'POST reports/*/share': async ({ p, body }, ctx) => {
    need(ctx, 'owner');
    const r = await report(ctx, p[1]);
    if (body.off) { await q('update reports set share_token = null, share_expires = null where workspace_id = $1 and id = $2', [ctx.ws, r.id]); return { share: null }; }
    const days = Math.min(365, Math.max(1, Math.round(Number(body.days) || 30))), t = token(), ex = new Date(Date.now() + days * 864e5).toISOString();
    await q('update reports set share_token = $3, share_expires = $4 where workspace_id = $1 and id = $2', [ctx.ws, r.id, t, ex]);
    return { share: { link: `${await origin()}/r/${t}`, expires: ex } };
  },
  'GET reports/*/pdf': async ({ p }, ctx) => {
    const r = await report(ctx, p[1]), exp = Date.now() + 120e3, t = `print~${ctx.ws}~${r.id}~${exp}~${sign(`print|${ctx.ws}|${r.id}|${exp}`)}`;
    return file(await renderPdf(`http://127.0.0.1:${process.env.PORT || 3000}/r/${t}`), 'application/pdf', `${r.title}.pdf`);
  },
  'GET reports/*/xlsx': async ({ p }, ctx) => { const r = await report(ctx, p[1]); return file(await reportXlsx(r.snapshot), XLSX, `${r.title}.xlsx`); },
  'GET reports/*/links': async ({ p }, ctx) => {
    const r = await report(ctx, p[1]), s: Snapshot = r.snapshot, pls = [...new Set(s.posts.map((x) => x.platform))];
    return file('\uFEFF' + pls.map((n) => `${n}\n` + s.posts.filter((x) => x.platform === n).map((x) => `${fmt(x.date)} · ${x.topic} · ${x.url || 'ссылки нет'}`).join('\n')).join('\n\n'), 'text/plain; charset=utf-8', `${r.title} — ссылки.txt`);
  },
};
async function reportXlsx(s: Snapshot) {
  const wb = new ExcelJS.Workbook();
  const add = (n: string, cols: [string, number][], rows: any[][]) => { const sh = wb.addWorksheet(n, { views: [{ state: 'frozen', ySplit: 1 }] }); sh.columns = cols.map(([header, width]) => ({ header, width })); sh.getRow(1).font = { bold: true }; rows.forEach((r) => sh.addRow(r)); };
  const row = (n: string) => (m: Snapshot['metrics'][0]) => [n, m.name, m.value, m.change.base, m.change.diff, m.change.pct == null ? 'нет базы для сравнения' : Math.round(m.change.pct * 10) / 10, m.plan, m.done == null ? null : Math.round(m.done), m.note || ''];
  add('Цифры', [['Площадка', 18], ['Показатель', 24], ['Значение', 14], ['Прошлый период', 16], ['Изменение', 12], ['Изменение, %', 24], ['План', 12], ['Выполнение, %', 15], ['Примечание', 36]], [...s.metrics.map(row('Все площадки')), ...s.byPlatform.flatMap((p) => p.metrics.map(row(p.name)))]);
  add('Публикации', [['Дата', 12], ['Время', 8], ['Площадка', 16], ['Формат', 14], ['Тема', 40], ['Ссылка', 50], ['Охват', 10], ['Просмотры', 12], ['Реакции', 10], ['Комментарии', 13], ['Репосты', 10], ['Сохранения', 12], ['Переходы', 10], ['Заявки', 10]], s.posts.map((p) => [fmt(p.date), p.time, p.platform, p.format, p.topic, p.url, ...['reach', 'views', 'reactions', 'comments', 'reposts', 'saves', 'clicks', 'leads'].map((k) => p.stats[k])]));
  add('Ссылки по площадкам', [['Площадка', 16], ['Дата', 12], ['Тема', 40], ['Ссылка', 60]], [...s.posts].sort((a, b) => a.platform.localeCompare(b.platform) || a.date.localeCompare(b.date)).map((p) => [p.platform, fmt(p.date), p.topic, p.url]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function find<T>(map: Record<string, T>, method: string, p: string[]): T | undefined {
  const exact = map[`${method} ${p.join('/')}`];
  if (exact) return exact;
  for (const [k, h] of Object.entries(map)) {
    const [m, path] = k.split(' '), parts = path.split('/');
    if (m === method && parts.length === p.length && parts.every((x, i) => x === '*' || x === p[i])) return h;
  }
}
export async function handle(req: Request, p: string[]): Promise<Response> {
  try {
    const url = new URL(req.url), form = (req.headers.get('content-type') || '').startsWith('multipart/form-data');
    if (req.method !== 'GET') {
      // Запросы на изменение принимаем только со своих страниц.
      const o = req.headers.get('origin'), h = req.headers.get('x-forwarded-host') || req.headers.get('host');
      if (req.headers.get('sec-fetch-site') === 'cross-site' || (o && o !== 'null' && new URL(o).host !== h)) throw new HttpError(403, 'Запрос с чужого сайта отклонён');
      if (Number(req.headers.get('content-length') || 0) > 30e6) throw new HttpError(413, 'Файл слишком большой');
    }
    const free = find(open, req.method, p), closed = find(routes, req.method, p);
    let ctx: Ctx | null = null;
    if (!free) {
      ctx = await A.getCtx((await cookies()).get(COOKIE)?.value);
      if (!ctx) throw new HttpError(401, 'Войдите в платформу');
      if (!closed) throw new HttpError(404, 'Не найдено');
    }
    let body: any = {};
    if (req.method !== 'GET') { try { body = form ? await req.formData() : JSON.parse((await req.text()) || '{}'); } catch { throw new HttpError(400, 'Запрос повреждён'); } if (!body || typeof body !== 'object') body = {}; }
    if (form && ctx && !(body.get('file') instanceof File)) throw new HttpError(400, 'Выберите файл');
    const r = free ? await free({ req, p, body, url }) : await closed!({ req, p, body, url }, ctx!);
    return r instanceof Response ? r : Response.json(r ?? null, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    if (e instanceof HttpError) return Response.json({ error: e.message, ...e.data }, { status: e.status });
    if (e instanceof InputError) return Response.json({ error: e.message }, { status: 400 });
    console.error('Ошибка сервера', req.method, p[0], e);
    return Response.json({ error: 'Что-то пошло не так. Попробуйте ещё раз.' }, { status: 500 });
  }
}
