import { norm } from './columns';

export interface Found { url: string; text: string; at: number }
export interface Candidate { id: string; topic: string; text?: string | null; at: number | null; dayOnly?: boolean }
const squash = (s?: string | null) => norm(s).replace(/ /g, '');

/** Пара для найденной публикации: уверенно — совпало начало текста; под вопросом — совпало только время. */
export function matchPost(f: Found, cands: Candidate[]): { id: string; sure: boolean } | null {
  const ft = squash(f.text), H = 36e5;
  const near = cands.filter((c) => c.at != null && Math.abs(c.at - f.at) <= 36 * H);
  const byText = near.filter((c) => { const t = squash(c.text).slice(0, 60); return t.length >= 20 && ft.startsWith(t); });
  if (byText.length) return { id: closest(byText, f.at).id, sure: byText.length === 1 };
  const byTopic = near.filter((c) => { const t = squash(c.topic); return t.length >= 12 && ft.slice(0, 200).includes(t); });
  if (byTopic.length) return { id: closest(byTopic, f.at).id, sure: false };
  const byTime = near.filter((c) => Math.abs(c.at! - f.at) <= 3 * H);
  return byTime.length ? { id: closest(byTime, f.at).id, sure: false } : null;
}
const closest = (a: Candidate[], at: number) => [...a].sort((x, y) => Math.abs(x.at! - at) - Math.abs(y.at! - at))[0];
