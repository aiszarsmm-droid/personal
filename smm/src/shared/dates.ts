// Все даты — строки ГГГГ-ММ-ДД. Неделя: понедельник–воскресенье, месяц недели — месяц её четверга.
export type Day = string;

const utc = (d: Day) => new Date(d + 'T00:00:00Z');
const iso = (d: Date): Day => d.toISOString().slice(0, 10);

export const isDay = (s: unknown): s is Day =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(+utc(s)) && iso(utc(s)) === s;

export function addDays(d: Day, n: number): Day {
  const x = utc(d);
  x.setUTCDate(x.getUTCDate() + n);
  return iso(x);
}
export const diffDays = (a: Day, b: Day) => Math.round((+utc(b) - +utc(a)) / 864e5);
export const weekday = (d: Day) => (utc(d).getUTCDay() + 6) % 7; // 0 = понедельник
export const monday = (d: Day) => addDays(d, -weekday(d));
export const monthOfWeek = (mon: Day) => addDays(mon, 3).slice(0, 7);

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
export function addMonthsDay(d: Day, n: number): Day {
  const ym = addMonths(d.slice(0, 7), n);
  const last = Number(addDays(addMonths(ym, 1) + '-01', -1).slice(8));
  return `${ym}-${String(Math.min(Number(d.slice(8)), last)).padStart(2, '0')}`;
}
export function weeksOfMonth(ym: string): Day[] {
  const out: Day[] = [];
  for (let m = monday(ym + '-01'); m <= ym + '-31'; m = addDays(m, 7)) if (monthOfWeek(m) === ym) out.push(m);
  return out;
}

/** Сегодняшняя дата в часовом поясе. */
export function todayIn(tz?: string | null, now = new Date()): Day {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return iso(now);
  }
}
/** Момент времени по местной дате и времени проекта. */
export function zoned(d: Day, time: string | null | undefined, tz?: string | null): number {
  const guess = Date.parse(`${d}T${(time || '23:59').slice(0, 5)}:00Z`);
  const offset = (t: number) => {
    try {
      const p = Object.fromEntries(
        new Intl.DateTimeFormat('en-US', {
          timeZone: tz || undefined, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit',
        }).formatToParts(new Date(t)).map((x) => [x.type, x.value]),
      );
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
    } catch {
      return 0;
    }
  };
  return guess - offset(guess - offset(guess));
}
export const validTz = (tz: string) => {
  try { new Intl.DateTimeFormat('ru', { timeZone: tz }); return true; } catch { return false; }
};

export const fmt = (d?: Day | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '—');
export const fmtShort = (d?: Day | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}` : '—');
export const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
export const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
export const monthName = (ym: string) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;

/** Разбор даты из таблицы: 04.01.2027, 2027-01-04, 4/1/27, Date, серийный номер Excel. */
export function parseDay(v: unknown): Day | null {
  if (v == null || v === '') return null;
  if (v instanceof Date) return isNaN(+v) ? null : iso(v);
  if (typeof v === 'number') return v > 20000 && v < 80000 ? iso(new Date(Math.round((v - 25569) * 864e5))) : null;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) { const d = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; return isDay(d) ? d : null; }
  m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4}|\d{2})(?!\d)/);
  if (m) {
    const d = `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return isDay(d) ? d : null;
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) return parseDay(Number(s));
  return null;
}
export function parseTime(v: unknown): string | null {
  if (v == null || v === '') return null;
  if (v instanceof Date) return v.toISOString().slice(11, 16);
  if (typeof v === 'number') {
    const min = Math.round((v % 1) * 1440) % 1440;
    return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  }
  const m = String(v).trim().match(/(?:^|\s)(\d{1,2})[:.](\d{2})(?::\d{2})?$/);
  return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

export type Period =
  | { kind: 'week'; start: Day }
  | { kind: 'month'; month: string }
  | { kind: 'range'; start: Day; weeks: number };

export function periodWeeks(p: Period): Day[] {
  if (p.kind === 'week') return [p.start];
  if (p.kind === 'month') return weeksOfMonth(p.month);
  return Array.from({ length: p.weeks }, (_, i) => addDays(p.start, i * 7));
}
export function periodRange(p: Period): [Day, Day] {
  const w = periodWeeks(p);
  return [w[0], addDays(w[w.length - 1], 6)];
}
export function periodTitle(p: Period): string {
  const [a, b] = periodRange(p);
  if (p.kind === 'month') return monthName(p.month);
  return `${fmtShort(a)} – ${fmt(b)}`;
}
export function shiftPeriod(p: Period, n: number): Period {
  if (p.kind === 'week') return { ...p, start: addDays(p.start, 7 * n) };
  if (p.kind === 'month') return { ...p, month: addMonths(p.month, n) };
  return { ...p, start: addDays(p.start, 7 * p.weeks * n) };
}
export function prevWeeks(weeks: Day[], n = weeks.length): Day[] {
  return Array.from({ length: n }, (_, i) => addDays(weeks[0], -7 * (n - i)));
}
export function parsePeriod(x: any): Period | null {
  if (x?.kind === 'week' && isDay(x.start)) return { kind: 'week', start: monday(x.start) };
  if (x?.kind === 'month' && /^\d{4}-(0[1-9]|1[0-2])$/.test(x.month)) return { kind: 'month', month: x.month };
  if (x?.kind === 'range' && isDay(x.start) && x.weeks >= 1 && x.weeks <= 104) return { kind: 'range', start: monday(x.start), weeks: Math.floor(x.weeks) };
  return null;
}
