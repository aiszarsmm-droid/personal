// Чистая логика без DOM: даты по Москве, состояния окон, лотерея, коды, тексты.
// Используется и страницей, и тестом tools/test_wheel.mjs.

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля',
  'августа', 'сентября', 'октября', 'ноября', 'декабря'];

export const pad2 = n => String(n).padStart(2, '0');

/** Текущие дата и время по часовому поясу (по умолчанию Москва), а не по телефону. */
export function zonedNow(timeZone = 'Europe/Moscow', date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23'
  }).formatToParts(date);
  const o = {};
  for (const p of parts) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, h: o.hour % 24, mi: o.minute, s: o.second };
}

/** Секунд до ближайшей полуночи по этим часам. */
export function secondsToMidnight(t) {
  return 24 * 3600 - (t.h * 3600 + t.mi * 60 + t.s);
}

/**
 * Фаза сезона: before — до 1 декабря, december — 1–31 декабря, after — с 1 января.
 * today — номер дня декабря (1–31) в фазе december.
 */
export function season(t, year) {
  if (t.y < year || (t.y === year && t.m < 12)) return { phase: 'before', today: 0 };
  if (t.y > year) return { phase: 'after', today: 32 };
  return { phase: 'december', today: t.d };
}

/** Состояние окна: future | today | missed | opened. */
export function windowState(day, today, opened) {
  if (day > today) return 'future';
  if (opened) return 'opened';
  return day === today ? 'today' : 'missed';
}

export const snowCode = day => `SNOW-${pad2(day)}`;
export const luckyCode = (code, t) => `${code}-${pad2(t.d)}${pad2(t.m)}`;

/** «до 7 декабря» / «до 2 января»: 48 часов с момента открытия. */
export function claimDeadline(openDay, year) {
  const d = new Date(Date.UTC(year, 11, openDay + 2));
  return `${d.getUTCDate()} ${MONTHS_GEN[d.getUTCMonth()]}`;
}

export const dayLabel = d => `${d} декабря`;

export function formatRub(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₽';
}

/** Выбор сектора по весам. rnd — число из [0, 1). */
export function pickSector(wheel, rnd = Math.random()) {
  const total = wheel.reduce((s, w) => s + w.chance, 0);
  let x = rnd * total;
  for (let i = 0; i < wheel.length; i++) {
    x -= wheel[i].chance;
    if (x < 0) return i;
  }
  return wheel.length - 1;
}

/**
 * Угол поворота колеса (по часовой, в градусах), при котором стрелка сверху
 * смотрит в сектор index. Сектора равные, сектор 0 начинается от верха.
 * jitter — смещение внутри сектора в долях от половины сектора (−1…1).
 */
export function targetRotation(index, count, current, jitter = 0, spins = 6) {
  const size = 360 / count;
  const inside = index * size + size / 2 + jitter * size * 0.38;
  const want = (360 - inside) % 360;
  let r = Math.ceil(current / 360) * 360 + spins * 360 + want;
  if (r - current < spins * 360) r += 360;
  return r;
}

/** Какой сектор под стрелкой при повороте rotation. */
export function sectorAt(rotation, count) {
  const a = ((360 - (rotation % 360)) % 360 + 360) % 360;
  return Math.floor(a / (360 / count)) % count;
}

export function dayMessage(day, short, name) {
  const who = name ? `Привет, Айсылу! Это ${name}, я из новогоднего домика 🎄` : 'Привет, Айсылу! Я из новогоднего домика 🎄';
  return `${who} Забираю подарок дня №${day} — ${short}. Код: ${snowCode(day)}`;
}

export function wheelMessage(chat, code, name) {
  const who = name ? `Привет, Айсылу! Это ${name}.` : 'Привет, Айсылу!';
  return `${who} Мне выпало в лотерее: ${chat} 🎉 Код: ${code}`;
}

export function chatLinks(contacts, text) {
  const q = encodeURIComponent(text);
  return {
    tg: `https://t.me/${contacts.telegram}?text=${q}`,
    wa: `https://wa.me/${contacts.whatsapp}?text=${q}`
  };
}

/** Склонение: 1 день, 2 дня, 5 дней. */
export function plural(n, one, few, many) {
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return one;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
  return many;
}
