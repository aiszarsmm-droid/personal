import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './db';

export const newId = (p = '') => p + crypto.randomBytes(9).toString('base64url').replace(/[-_]/g, 'x');
export const token = () => crypto.randomBytes(32).toString('base64url');
export const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

let cached: Buffer | undefined;
function key(): Buffer {
  if (cached) return cached;
  let s = process.env.APP_SECRET;
  if (!s) {
    const f = path.join(dataDir(), 'secret.key');
    if (!fs.existsSync(f)) { fs.mkdirSync(dataDir(), { recursive: true }); fs.writeFileSync(f, token(), { mode: 0o600, flag: 'wx' }); }
    s = fs.readFileSync(f, 'utf8').trim();
  }
  return (cached = crypto.createHash('sha256').update(s).digest());
}
export function encrypt(s: string): string {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const b = Buffer.concat([c.update(s, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64');
}
export function decrypt(s: string): string {
  const b = Buffer.from(s, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
export const sign = (s: string) => crypto.createHmac('sha256', key()).update(s).digest('base64url');
export const same = (a: string, b: string) => { const x = Buffer.from(sha(a)), y = Buffer.from(sha(b)); return crypto.timingSafeEqual(x, y); };

const scrypt = (p: string, salt: Buffer) => new Promise<Buffer>((ok, no) => crypto.scrypt(p.normalize('NFKC'), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 2 ** 26 }, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(p: string) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('base64')}:${(await scrypt(p, salt)).toString('base64')}`;
}
export async function checkPassword(p: string, h: string | null) {
  const [s, k] = (h || 'AAAAAAAAAAAAAAAAAAAAAA==:' + Buffer.alloc(32).toString('base64')).split(':');
  const ok = crypto.timingSafeEqual(await scrypt(p, Buffer.from(s, 'base64')), Buffer.from(k, 'base64'));
  return ok && !!h;
}

/* Код из приложения (TOTP, RFC 6238) */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newTotpSecret = () => Array.from(crypto.randomBytes(32), (b) => B32[b & 31]).join('');
export function totp(secret: string, step: number): string {
  let bits = '';
  for (const c of secret) bits += B32.indexOf(c).toString(2).padStart(5, '0');
  const k = Buffer.from((bits.match(/.{8}/g) || []).map((b) => parseInt(b, 2)));
  const m = Buffer.alloc(8);
  m.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', k).update(m).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
/** Возвращает номер шага, если код верный и ещё не использован. */
export function checkTotp(secret: string, code: string, lastStep = 0): number | null {
  const now = Math.floor(Date.now() / 30000);
  for (const s of [now, now - 1, now + 1]) if (s > lastStep && same(totp(secret, s), code.replace(/\s/g, ''))) return s;
  return null;
}
