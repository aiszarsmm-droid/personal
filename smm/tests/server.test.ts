import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.PGLITE_DIR = 'memory://';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smm-'));
process.env.PUSH_DELAY_MS = '999999';
const A = await import('@/server/auth');
const D = await import('@/server/data');
const I = await import('@/server/import');
const S = await import('@/server/sheets');
const { db, q, tx } = await import('@/server/db');
const { encrypt, newId } = await import('@/server/crypto');
const { runAgent, answerFound } = await import('@/server/agent');
const { fillDemo } = await import('@/server/demo');
const { buildReport } = await import('@/shared/report');
const { draftInsight } = await import('@/shared/insights');
type Ctx = import('@/server/auth').Ctx;

let owner: Ctx, guest: Ctx;
const session = async (id: string) => (await A.getCtx((await A.createSession(id, 'тест', true)).raw))!;
const load = (c: Ctx) => D.loadDataset(c.ws);
const op = async (c: Ctx, ...ops: any[]) => (await D.runOps(c, ops)).records.map((r) => r.record);
async function addUser(login: string, role: string, ws: string, projects: string[] = []) {
  const id = newId('u_');
  await q('insert into users (id, login, name) values ($1,$2,$2)', [id, login]);
  await q('insert into memberships (user_id, workspace_id, role) values ($1,$2,$3)', [id, ws, role]);
  for (const p of projects) await q('insert into project_access values ($1,$2,$3)', [id, ws, p]);
  return session(id);
}
beforeAll(async () => {
  owner = await session(await A.setupOwner({ login: 'Main', name: 'Владелец', password: 'пароль-12345', email: 'o@example.com' }));
  guest = await addUser('guest', 'owner', await A.createWorkspace('Чужая'));
});
afterAll(async () => (await db()).close());

describe('вход', () => {
  it('второй раз владельца не создать', async () => { await expect(A.setupOwner({ login: 'xxx', name: 'x', password: '12345678' })).rejects.toThrow('уже создан'); });
  it('входит по логину и по почте, блокирует после пяти ошибок', async () => {
    expect(await A.login('main', 'пароль-12345', null)).toHaveProperty('userId');
    expect(await A.login('O@example.com', 'пароль-12345', null)).toHaveProperty('userId');
    for (let i = 0; i < 4; i++) await expect(A.login('main', 'нет', null)).rejects.toMatchObject({ status: 401 });
    await expect(A.login('main', 'нет', null)).rejects.toMatchObject({ status: 429 });
    await expect(A.login('main', 'пароль-12345', null)).rejects.toMatchObject({ status: 429 });
    await q('delete from login_attempts');
  });
  it('параллельный перебор лимит не обходит', async () => {
    const r = await Promise.allSettled(Array.from({ length: 12 }, () => A.login('main', 'нет', null)));
    expect(r.filter((x: any) => x.reason.status === 401).length).toBeLessThanOrEqual(4);
    await q('delete from login_attempts');
  });
  it('ссылка приглашения одноразовая', async () => {
    const t = await A.issueToken(guest.user.id, 'invite', 1);
    await A.setPasswordByToken(t, 'новый-пароль');
    await expect(A.setPasswordByToken(t, 'ещё-пароль')).rejects.toMatchObject({ status: 404 });
    guest = await session(guest.user.id);
  });
});
describe('данные и права', () => {
  it('создаёт, меняет, удаляет, отменяет', async () => {
    const [p] = await op(owner, { op: 'create', entity: 'projects', data: { name: 'Кофе', currency: 'RUB' } });
    const [t] = await op(owner, { op: 'create', entity: 'tasks', data: { project_id: p.id, title: 'А' } });
    await op(owner, { op: 'update', entity: 'tasks', id: t.id, data: { title: 'Б' } });
    await D.undo(owner);
    expect((await load(owner)).tasks[0].title).toBe('А');
    await op(owner, { op: 'delete', entity: 'tasks', id: t.id });
    expect((await load(owner)).tasks).toHaveLength(0);
    await op(owner, { op: 'restore', entity: 'tasks', id: t.id });
    expect((await load(owner)).tasks).toHaveLength(1);
  });
  it('используемый статус не удаляется, а заменяется', async () => {
    const ds = await load(owner), [a, b] = ds.options.filter((o) => o.list === 'task_status');
    await op(owner, { op: 'update', entity: 'tasks', id: ds.tasks[0].id, data: { status_id: a.id } });
    await expect(op(owner, { op: 'delete', entity: 'options', id: a.id })).rejects.toMatchObject({ status: 409 });
    await op(owner, { op: 'replace', entity: 'options', id: a.id, with: b.id });
    expect((await load(owner)).tasks[0].status_id).toBe(b.id);
    await D.undo(owner);
    expect((await load(owner)).tasks[0].status_id).toBe(a.id);
  });
  it('чужая платформа недоступна', async () => {
    const t = (await load(owner)).tasks[0];
    await expect(op(guest, { op: 'update', entity: 'tasks', id: t.id, data: { title: 'взлом' } })).rejects.toMatchObject({ status: 404 });
    await expect(op(guest, { op: 'create', entity: 'tasks', data: { project_id: t.project_id, title: 'x' } })).rejects.toThrow('не найдена');
    expect((await load(guest)).tasks).toHaveLength(0);
  });
  it('помощник видит только свои проекты, клиент ничего не меняет', async () => {
    const mine = (await load(owner)).projects[0];
    const [other] = await op(owner, { op: 'create', entity: 'projects', data: { name: 'Секретный', notes: 'тайна' } });
    const [ot] = await op(owner, { op: 'create', entity: 'tasks', data: { project_id: other.id, title: 'чужая' } });
    await op(owner, { op: 'update', entity: 'projects', id: mine.id, data: { notes: 'внутреннее' } });
    const helper = await addUser('helper', 'assistant', owner.ws, [mine.id]), client = await addUser('client', 'client', owner.ws, [mine.id]);
    expect(D.visible(helper, await load(owner)).projects.map((p) => p.id)).toEqual([mine.id]);
    const [t] = await op(helper, { op: 'create', entity: 'tasks', data: { project_id: mine.id, title: 'от помощника', comment: 'внутри' } });
    await expect(op(helper, { op: 'update', entity: 'tasks', id: t.id, data: { project_id: other.id } })).rejects.toMatchObject({ status: 403 });
    await expect(op(helper, { op: 'update', entity: 'tasks', id: ot.id, data: { title: 'x' } })).rejects.toMatchObject({ status: 403 });
    await expect(op(helper, { op: 'update', entity: 'projects', id: mine.id, data: { name: 'x' } })).rejects.toMatchObject({ status: 403 });
    await expect(op(client, { op: 'update', entity: 'tasks', id: t.id, data: { title: 'x' } })).rejects.toMatchObject({ status: 403 });
    const seen = JSON.stringify(D.visible(client, await load(owner)));
    expect(seen).toContain('от помощника');
    expect(seen).not.toMatch(/внутри|внутреннее|Секретный|тайна/);
  });
  it('повторяющаяся задача создаёт следующую один раз', async () => {
    const p = (await load(owner)).projects[0];
    await op(owner, { op: 'create', entity: 'tasks', data: { project_id: p.id, title: 'Повтор', due_date: '2026-01-05', repeat: 'week' } });
    await D.rollRepeats(owner.ws); await D.rollRepeats(owner.ws);
    const r = (await load(owner)).tasks.filter((t) => t.title === 'Повтор');
    expect(r).toHaveLength(2);
    expect(new Date(r.find((t) => t.repeat === 'week')!.due_date + 'T00:00Z').getUTCDay()).toBe(1);
  });
});
describe('файл с данными', () => {
  const run = async (c: Ctx, name: string, buf: Buffer) => {
    const sheets = await I.readFile(name, buf);
    return tx(async (t) => { const ds = await D.loadDataset(c.ws, t); return I.importSheets(D.writer(c, t), ds, sheets, I.preview(sheets, ds).filter((s) => s.guess.entity).map((s) => ({ sheet: s.name, ...s.guess, entity: s.guess.entity as any })), true); });
  };
  it('шаблон загружается в пустую платформу и повторно не дублирует', async () => {
    const b = await I.workbook(null, (await load(guest)).metrics);
    const r = await run(guest, 'a.xlsx', b);
    expect(r.errors).toEqual([]);
    const ds = await load(guest);
    expect(ds.projects.map((p) => p.name)).toEqual(['Кофейня «Утро»']);
    expect(ds.period_stats[0]).toMatchObject({ start_date: '2027-01-04', values: { reach: 12500, leads: 18 } });
    const again = await run(guest, 'a.xlsx', b);
    expect(again.created).toBe(0);
    expect((await load(guest)).posts).toHaveLength(1);
  });
  it('CSV с ошибкой: плохая строка пропускается с причиной, ВК и ВКонтакте — одна площадка', async () => {
    const r = await run(guest, 'Контент-план.csv', Buffer.from('Клиент;Дата;Соцсеть;Тема;Ссылка\nЧай;05.02.2027;ВК;Первый;\nЧай;нет;вконтакте;Второй;\nЧай;06.02.2027;ВКонтакте;Третий;https://vk.com/wall1_1'));
    expect(r.created).toBe(2);
    expect(r.errors).toMatchObject([{ row: 3 }]);
    const ds = await load(guest);
    expect(ds.platforms.filter((p) => I.platformKey(p.name) === 'вконтакте')).toHaveLength(1);
    expect(ds.options.find((o) => o.id === ds.posts.find((p) => p.topic === 'Третий')!.status_id)!.role).toBe('published');
  });
  it('выгрузка возвращается обратно без потерь и дублей', async () => {
    const ds = await load(guest), r = await run(guest, 'x.xlsx', await I.workbook(ds, ds.metrics));
    expect(r.errors).toEqual([]);
    expect(r.created).toBe(0);
    expect(r.updated).toBe(0);
    // Та же выгрузка в другую платформу: записи копируются и не связываются с исходными.
    const other = await addUser('third', 'owner', await A.createWorkspace('Третья'));
    const c = await run(other, 'x.xlsx', await I.workbook(ds, ds.metrics));
    expect(c.errors).toEqual([]);
    expect((await load(other)).posts).toHaveLength(ds.posts.length);
  });
});
describe('Google-таблица', () => {
  let grid: Record<string, any[][]>, server: http.Server, writes = 0, down = false, ctx: Ctx, id: string;
  const un = (v: any) => (typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v);
  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      let b = ''; for await (const c of req) b += c;
      const u = new URL(req.url!, 'http://x'), send = (o: any, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (down) return send({}, 503);
      if (u.pathname === '/token') return send({ access_token: 'x' });
      if (u.pathname.endsWith('values:batchGet')) return send({ valueRanges: u.searchParams.getAll('ranges').map((r) => ({ values: grid[r.slice(1, -1)] })) });
      if (u.pathname.endsWith('values:batchUpdate')) {
        writes++;
        for (const d of JSON.parse(b).data) { const [, s, c, r] = d.range.match(/^'(.+)'!([A-Z])(\d+)$/); const row = grid[s][+r - 1]; while (row.length < c.charCodeAt(0) - 64) row.push(''); row[c.charCodeAt(0) - 65] = un(d.values[0][0]); }
        return send({});
      }
      if (u.pathname.endsWith(':append')) { writes++; const s = decodeURIComponent(u.pathname.split('/values/')[1]).match(/^'(.+)'!/)![1]; for (const v of JSON.parse(b).values) grid[s].push(v.map(un)); return send({}); }
      send({ properties: { title: 'Моя таблица' }, sheets: Object.keys(grid).map((title, i) => ({ properties: { title, sheetId: i } })) });
    }).listen(0);
    await new Promise((r) => server.once('listening', r));
    const url = `http://127.0.0.1:${(server.address() as any).port}`;
    process.env.GOOGLE_API_BASE = url; process.env.GOOGLE_TOKEN_URL = url + '/token';
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    ctx = await addUser('sheet', 'owner', await A.createWorkspace('Таблица'));
    grid = { Задачи: [['ID', 'Проект', 'Задача', 'Срок', 'Статус'], ['1', 'Кофе', 'Первая', 46391, 'Новая'], ['', 'Кофе', 'Вторая', 46392, 'В работе'], ['3', 'Кофе', 'Плохая', 'когда-то', 'Новая']], Аналитика: [['Проект', 'Площадка', 'Начало', 'Охват', 'Заявки'], ['Кофе', 'ВК', 46391, 100, '']] };
    id = newId('in_');
    await q("insert into integrations (id, workspace_id, kind, name, config, secret) values ($1,$2,'google_sheet','Т',$3,$4)", [id, ctx.ws, JSON.stringify({ spreadsheetId: 'x'.repeat(30), mode: 'two', url: 'u' }), encrypt(JSON.stringify({ client_email: 'a@b', private_key: privateKey }))]);
    const map = async (sheet: string, entity: string, mapping: any) => q('insert into field_mappings (id, integration_id, sheet, entity, mapping) values ($1,$2,$3,$4,$5)', [S.newMappingId(), id, sheet, entity, JSON.stringify(mapping)]);
    await map('Задачи', 'tasks', { id: 'ID', project_id: 'Проект', title: 'Задача', due_date: 'Срок', status_id: 'Статус' });
    await map('Аналитика', 'period_stats', { project_id: 'Проект', platform_id: 'Площадка', start_date: 'Начало', 'metric:reach': 'Охват', 'metric:leads': 'Заявки' });
  });
  afterAll(() => { server.close(); });
  const task = async (t: string) => (await load(ctx)).tasks.find((x) => x.title === t)!;

  it('читает строки, пишет ID, ошибочную строку не грузит', async () => {
    const r = await S.syncIntegration(id);
    expect(r).toMatchObject({ created: 3, errors: 1 });
    expect(grid.Задачи[2][0]).toBe((await task('Вторая')).id);
    expect(await q('select sheet, row, message from sync_log where level = $1', ['error'])).toMatchObject([{ sheet: 'Задачи', row: 4 }]);
    expect((await load(ctx)).period_stats[0].values).toEqual({ reach: 100 }); // пустая ячейка — нет данных, а не ноль
    grid.Задачи[3][3] = 46393;
    writes = 0;
    expect(await S.syncIntegration(id)).toMatchObject({ created: 1, errors: 0 });
    expect(await S.syncIntegration(id)).toMatchObject({ created: 0, updated: 0, sent: 0, removed: 0 });
    expect(writes).toBe(0);
  });
  it('правка уходит в таблицу по ID даже после сортировки, без дублей', async () => {
    const [h, ...rows] = grid.Задачи; grid.Задачи = [h, ...rows.reverse()];
    await op(ctx, { op: 'update', entity: 'tasks', id: (await task('Первая')).id, data: { title: '=Первая!', due_date: '2027-02-01' } });
    expect(await S.syncIntegration(id)).toMatchObject({ sent: 1 });
    expect(grid.Задачи.find((r) => r[0] === '1')).toEqual(['1', 'Кофе', '=Первая!', '2027-02-01', 'Новая']);
    expect(await S.syncIntegration(id)).toMatchObject({ created: 0, updated: 0, sent: 0 });
    expect(grid.Задачи).toHaveLength(4);
  });
  it('новая запись платформы дописывается один раз', async () => {
    const p = (await load(ctx)).projects[0];
    await op(ctx, { op: 'create', entity: 'tasks', data: { project_id: p.id, title: 'С платформы', due_date: '2027-03-01' } });
    await S.syncIntegration(id); await S.syncIntegration(id);
    expect(grid.Задачи.filter((r) => r[2] === 'С платформы')).toHaveLength(1);
    expect((await load(ctx)).tasks.filter((t) => t.title === 'С платформы')).toHaveLength(1);
  });
  it('правка с двух сторон даёт выбор версии', async () => {
    const t = await task('Вторая'), row = grid.Задачи.find((r) => r[2] === 'Вторая')!;
    row[2] = 'Из таблицы';
    await op(ctx, { op: 'update', entity: 'tasks', id: t.id, data: { title: 'С экрана' } });
    expect(await S.syncIntegration(id)).toMatchObject({ conflicts: 1, sent: 0, updated: 0 });
    const [c] = await q('select mapping_id from sync_rows where conflict is not null');
    await S.resolveConflict(ctx.ws, c.mapping_id, t.id, 'platform');
    await S.syncIntegration(id);
    expect(row[2]).toBe('С экрана');
  });
  it('Google недоступен: работа идёт, правка уходит позже', async () => {
    down = true;
    await op(ctx, { op: 'update', entity: 'tasks', id: (await task('С экрана')).id, data: { title: 'Позже' } });
    await expect(S.syncIntegration(id)).rejects.toThrow('Google');
    down = false;
    await S.syncIntegration(id);
    expect(grid.Задачи.some((r) => r[2] === 'Позже')).toBe(true);
  });
  it('удалённая строка — в корзину, пустой лист ничего не удаляет', async () => {
    const all = grid.Задачи;
    grid.Задачи = [all[0]];
    expect(await S.syncIntegration(id)).toMatchObject({ removed: 0, errors: 1 });
    grid.Задачи = all.filter((r) => r[2] !== 'Позже');
    expect(await S.syncIntegration(id)).toMatchObject({ removed: 1 });
    expect(await q("select 1 from tasks where workspace_id = $1 and title = 'Позже' and deleted_at is not null", [ctx.ws])).toHaveLength(1);
  });
  it('в режиме чтения записи закрыты для правки', async () => {
    await q(`update integrations set config = config || '{"mode":"read"}' where id = $1`, [id]);
    await expect(op(ctx, { op: 'update', entity: 'tasks', id: (await task('Плохая')).id, data: { title: 'x' } })).rejects.toMatchObject({ status: 423 });
    grid.Аналитика[1][4] = 0;
    await S.syncIntegration(id);
    expect((await load(ctx)).period_stats[0].values).toEqual({ reach: 100, leads: 0 });
  });
});
it('агент Telegram ставит ссылку при совпадении и спрашивает при сомнении', async () => {
  const ctx = await addUser('agent', 'owner', await A.createWorkspace('Агент')), ds = await load(ctx), tg = ds.platforms.find((p) => p.name === 'Telegram')!;
  const [p] = await op(ctx, { op: 'create', entity: 'projects', data: { name: 'К', timezone: 'Europe/Moscow' } });
  await op(ctx, { op: 'create', entity: 'project_platforms', data: { project_id: p.id, platform_id: tg.id, account_url: 'https://t.me/MyChan' } });
  const mk = (topic: string, text: string, time: string, url?: string) => ({ op: 'create', entity: 'posts', data: { project_id: p.id, platform_id: tg.id, topic, text, date: '2027-01-10', time, url } });
  const [a, b, c] = await op(ctx, mk('Один', 'Сегодня расскажем про обжарку зерна', '12:00'), mk('Два', 'Второй текст публикации подлиннее', '18:00'), mk('Три', 'Третий текст, ссылка вставлена вручную', '20:00', 'https://t.me/mychan/999'));
  const at = (h: number) => Date.UTC(2027, 0, 10, h - 3) / 1000, msg = (n: number, text: string, h: number) => ({ update_id: n, channel_post: { chat: { id: -1001, username: 'MyChan' }, message_id: n, date: at(h), text } });
  const server = http.createServer((req, res) => { res.end(JSON.stringify({ ok: true, result: req.url!.includes('offset') ? [] : [msg(5, 'Сегодня расскажем про обжарку зерна и помол', 12), msg(6, 'Передумали, другой текст', 18), msg(7, 'Третий текст, ссылка вставлена вручную', 20)] })); }).listen(0);
  await new Promise((r) => server.once('listening', r));
  process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${(server.address() as any).port}`;
  await q("insert into integrations (id, workspace_id, kind, name, secret) values ('tg', $1, 'telegram', 'б', $2)", [ctx.ws, encrypt('1:a')]);
  expect(await runAgent('tg')).toMatchObject({ linked: 1 });
  expect(await runAgent('tg')).toMatchObject({ linked: 0, asked: 0 });
  server.close();
  const get = async (id: string) => (await load(ctx)).posts.find((x) => x.id === id)!;
  expect((await get(a.id)).url).toBe('https://t.me/MyChan/5');
  expect((await get(b.id)).url).toBeNull();
  expect((await get(c.id)).url).toBe('https://t.me/mychan/999');
  const [f] = await q("select id from found_posts where status = 'ask' and post_id = $1", [b.id]);
  await answerFound(ctx.ws, f.id, true);
  expect((await get(b.id)).url).toBe('https://t.me/MyChan/6');
});
it('пример, выводы и отчёт', async () => {
  const ctx = await addUser('demo', 'owner', await A.createWorkspace('Пример'));
  await tx(async (t) => fillDemo(D.writer(ctx, t), await D.loadDataset(ctx.ws, t)));
  const ds = await load(ctx), p = ds.projects[0], w = [...new Set(ds.period_stats.map((s) => s.start_date))].sort().at(-1)!;
  const text = draftInsight(ds, p, { kind: 'week', start: w });
  expect(text).toMatch(/Что сработало[\s\S]*%/);
  const r = buildReport(ds, p, { period: { kind: 'week', start: w }, platforms: ds.project_platforms.filter((x) => x.project_id === p.id).map((x) => x.platform_id), blocks: ['cover'], summary: 'а\nб', plan: '' });
  expect(r.byPlatform).toHaveLength(3);
  expect(r.metrics.find((m) => m.key === 'reach')!.value).toBeGreaterThan(0);
  expect(r.conclusions).toBe(''); // неутверждённый текст в отчёт не попадает
});
