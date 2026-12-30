import { q, tx } from './db';
import { decrypt, newId } from './crypto';
import { HttpError } from './auth';
import { loadDataset, Writer } from './data';
import { roleOf } from '@/shared/calc';
import { zoned } from '@/shared/dates';
import { matchPost, type Found } from '@/shared/match';
import { platformKey } from './import';

const TG = () => process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
const VK = () => process.env.VK_API_BASE || 'https://api.vk.com';
async function get(url: string, who: string, body?: URLSearchParams): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000), ...(body ? { method: 'POST', body } : {}) }).catch(() => null);
  if (!r) throw new HttpError(502, `${who} сейчас недоступен с сервера платформы`);
  return r.json().catch(() => ({}));
}
export async function checkService(kind: string, secret: string): Promise<string> {
  if (kind === 'telegram') {
    const j = await get(`${TG()}/bot${encodeURIComponent(secret).replace(/%3A/gi, ':')}/getMe`, 'Telegram');
    if (!j.ok) throw new HttpError(400, 'Telegram не принял токен. Скопируйте его из @BotFather целиком.');
    return `Бот @${j.result.username}`;
  }
  const j = await get(`${VK()}/method/users.get`, 'ВКонтакте', new URLSearchParams({ user_ids: '1', access_token: secret, v: '5.199' }));
  if (j.error) throw new HttpError(400, `ВКонтакте не принял ключ: ${j.error.error_msg}`);
  return 'Ключ ВКонтакте';
}
const handle = (url: string) => (url || '').replace(/^https?:\/\//, '').replace(/^(www\.|m\.)?(t\.me|telegram\.me|vk\.com|vk\.ru)\//, '').replace(/^s\//, '').replace(/[/?#].*$/, '').replace(/^@/, '').toLowerCase();

/** Проверяет подключённые аккаунты и находит пары для новых публикаций. */
export async function runAgent(id: string) {
  const [it] = await q("select * from integrations where id = $1 and kind in ('telegram','vk')", [id]);
  if (!it) throw new HttpError(404, 'Интеграция не найдена');
  try {
    const ds = await loadDataset(it.workspace_id), key = it.kind === 'telegram' ? 'telegram' : 'вконтакте', secret = decrypt(it.secret);
    const accounts = ds.project_platforms.filter((p) => p.account_url && platformKey(ds.platforms.find((x) => x.id === p.platform_id)?.name) === key).map((p) => ({ project_id: p.project_id as string, platform_id: p.platform_id as string, h: handle(p.account_url) }));
    const found: (Found & { project: string; platform: string })[] = [];
    let offset = it.config.offset;
    if (it.kind === 'telegram') {
      const j = await get(`${TG()}/bot${secret}/getUpdates?limit=100&allowed_updates=${encodeURIComponent('["channel_post"]')}${offset ? `&offset=${offset}` : ''}`, 'Telegram');
      if (!j.ok) throw new HttpError(400, `Telegram: ${j.description || 'ошибка'}`);
      for (const u of j.result) {
        offset = u.update_id + 1;
        const m = u.channel_post;
        if (!m) continue;
        const name = String(m.chat.username || '').toLowerCase(), num = String(m.chat.id).replace(/^-100/, '');
        for (const a of accounts) if ((name && a.h === name) || a.h === `c/${num}` || a.h === num) found.push({ project: a.project_id, platform: a.platform_id, url: name ? `https://t.me/${m.chat.username}/${m.message_id}` : `https://t.me/c/${num}/${m.message_id}`, text: m.text || m.caption || '', at: m.date * 1000 });
      }
    } else {
      for (const a of accounts) {
        const j = await get(`${VK()}/method/wall.get`, 'ВКонтакте', new URLSearchParams({ domain: a.h, count: '30', filter: 'owner', access_token: secret, v: '5.199' }));
        if (j.error) throw new HttpError(400, `ВКонтакте, ${a.h}: ${j.error.error_msg}`);
        for (const p of j.response?.items || []) if (p.date * 1000 > Date.now() - 14 * 864e5) found.push({ project: a.project_id, platform: a.platform_id, url: `https://vk.com/wall${p.owner_id}_${p.id}`, text: p.text || '', at: p.date * 1000 });
      }
    }
    let linked = 0, asked = 0;
    for (const f of found) {
      if (ds.posts.some((p) => p.url === f.url) || (await q('select 1 from found_posts where workspace_id = $1 and url = $2', [it.workspace_id, f.url])).length) continue;
      const tz = ds.projects.find((p) => p.id === f.project)?.timezone;
      // Ссылку, которую вставил человек, агент не трогает: в пару берутся только публикации без ссылки.
      const cands = ds.posts.filter((p) => p.project_id === f.project && p.platform_id === f.platform && !p.url && p.date && roleOf(ds, p.status_id) !== 'cancelled').map((p) => ({ id: p.id, topic: p.topic, text: p.text, at: zoned(p.date, p.time || '12:00', tz) }));
      const m = matchPost(f, cands);
      if (m?.sure) { await attach(it.workspace_id, m.id, f.url); const p = ds.posts.find((x) => x.id === m.id)!; p.url = f.url; linked++; } else if (m) asked++;
      await q('insert into found_posts (id, workspace_id, project_id, platform_id, url, text, published_at, status, post_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing', [newId('f_'), it.workspace_id, f.project, f.platform, f.url, f.text.slice(0, 500), new Date(f.at).toISOString(), m ? (m.sure ? 'linked' : 'ask') : 'none', m?.id ?? null]);
    }
    await q('update integrations set last_sync_at = now(), last_error = null, config = config || $2 where id = $1', [id, JSON.stringify(offset ? { offset } : {})]);
    if (linked || asked) await q("insert into sync_log (workspace_id, integration_id, level, message) values ($1,$2,'info',$3)", [it.workspace_id, id, `Агент: найдено ссылок ${linked}, под вопросом ${asked}`]);
    return { linked, asked };
  } catch (e: any) {
    const msg = e instanceof HttpError ? e.message : 'Внутренняя ошибка агента';
    if (!(e instanceof HttpError)) console.error('Агент', e.message);
    await q('update integrations set last_error = $2 where id = $1', [id, msg]);
    throw e instanceof HttpError ? e : new HttpError(500, msg);
  }
}
async function attach(ws: string, post: string, url: string) {
  await tx(async (t) => {
    const w = new Writer(t, ws, { id: null, name: 'Агент ссылок' }, undefined, undefined, false);
    const [s] = await t("select id from options where workspace_id = $1 and list = 'post_status' and role = 'published' and deleted_at is null order by sort limit 1", [ws]);
    await w.update('posts', post, { url, url_auto: true, ...(s ? { status_id: s.id } : {}) });
  });
}
export async function answerFound(ws: string, id: string, yes: boolean) {
  const [f] = await q("update found_posts set status = $3 where workspace_id = $1 and id = $2 and status = 'ask' returning *", [ws, id, yes ? 'linked' : 'no']);
  if (!f) throw new HttpError(404, 'Вопрос уже закрыт');
  if (yes) await attach(ws, f.post_id, f.url);
}
