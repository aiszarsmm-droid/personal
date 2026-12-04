import { CONFIG } from '../config.js';
import {
  zonedNow, season, windowState, snowCode, luckyCode, claimDeadline, formatRub, pickSector,
  targetRotation, sectorAt, dayMessage, wheelMessage, chatLinks, secondsToMidnight, pad2, plural
} from './logic.js';
import { drawRoof, drawTree, drawSack, drawWreath, drawWheel, svgEl, BULB_COLORS, CANDLE, GIFT } from './art.js';
import { Snow, FX, isPhone } from './fx.js';
import { sound } from './sound.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = window.matchMedia('(pointer: fine)').matches;
const rand = (a, b) => a + Math.random() * (b - a);
const pickOne = arr => arr[Math.floor(Math.random() * arr.length)];
if (reduced) document.body.classList.add('reduced');

/* ================= Хранилище (всё в try/catch) ================= */
const KEY = 'domik-v1';
const store = {
  read() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } },
  write(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* без хранилища просто не помним */ } },
  get(k, d) { const v = this.read()[k]; return v === undefined ? d : v; },
  set(k, v) { const o = this.read(); o[k] = v; this.write(o); },
  clear() { try { localStorage.removeItem(KEY); } catch { /* ничего */ } }
};

/* ================= Время по Москве и тестовый режим ================= */
const params = new URLSearchParams(location.search);
if (params.get('reset') === '1') {
  store.clear();
  params.delete('reset'); // чтобы перезагрузка не стирала всё заново
  try { history.replaceState(null, '', location.pathname + (params.toString() ? `?${params}` : '') + location.hash); } catch { /* ничего */ }
}
let offsetMs = 0;
// Тест дат: ?day=15 или #day-15 (решётка работает и в предпросмотре, где параметры после ? не передаются)
const hashDay = (location.hash.match(/^#day-(\d{1,2}|before|after)$/) || [])[1];
(function testDay() {
  const p = params.get('day') || hashDay;
  if (!p) return;
  const t = zonedNow(CONFIG.timezone);
  let y = CONFIG.year, m = 12, d = Number(p);
  if (p === 'before') { m = 11; d = 30; }
  else if (p === 'after') { y = CONFIG.year + 1; m = 1; d = 2; }
  else if (!(d >= 1 && d <= 31)) return;
  // Москва = UTC+3 круглый год
  const sim = Date.UTC(y, m - 1, d, t.h - 3, t.mi, t.s);
  offsetMs = sim - Date.now();
})();
const now = () => zonedNow(CONFIG.timezone, new Date(Date.now() + offsetMs));
const nowMs = () => Date.now() + offsetMs;
const T0 = now();
const S = season(T0, CONFIG.year);
const dateKey = t => `${t.y}-${pad2(t.m)}-${pad2(t.d)}`;

/* ================= Имя из ссылки ================= */
function clientName() {
  let h = '';
  try { h = decodeURIComponent(location.hash.slice(1)).trim().toLowerCase(); } catch { h = ''; }
  return (h && Object.prototype.hasOwnProperty.call(CONFIG.names, h)) ? CONFIG.names[h] : null;
}
let NAME = clientName();
function applyName() {
  $('#heroFor').textContent = NAME ? `${NAME}, это вам 🎁` : 'Это вам 🎁';
}
applyName();
window.addEventListener('hashchange', () => {
  if (/^#day-/.test(location.hash) || hashDay) { location.reload(); return; }
  NAME = clientName(); applyName(); refreshLinks();
});

/* ================= Стикеры ================= */
const STK_SIZE = { '01': [367, 407], '02': [415, 412], '03': [387, 424], '04': [386, 431], '05': [419, 418], '06': [392, 413],
  '07': [392, 424], '08': [409, 420], '09': [411, 421], '10': [378, 578], '11': [266, 569], '12': [293, 575], '13': [334, 573],
  '14': [334, 600], '15': [491, 365] };

function fillSticker(el) {
  const n = el.dataset.stk;
  if (!n || el.dataset.loaded === n) return;
  el.dataset.loaded = n;
  const [w, h] = STK_SIZE[n] || [400, 400];
  const alt = el.dataset.alt || '';
  el.innerHTML = `<span class="stk__in"><picture><source srcset="assets/stickers/${n}.webp" type="image/webp"><img src="assets/stickers/${n}.png" width="${w}" height="${h}" alt="${alt.replace(/"/g, '&quot;')}" loading="${el.hasAttribute('data-eager') ? 'eager' : 'lazy'}" decoding="async"></picture></span>`;
  if (!alt) el.setAttribute('aria-hidden', 'true');
  el.style.setProperty('--sway', `${rand(3.8, 6.5).toFixed(2)}s`);
}
function stickOn(el) {
  if (el.classList.contains('stuck') || el.classList.contains('idle')) return;
  if (reduced) { el.classList.add('idle'); return; }
  el.classList.add('stuck');
  const inner = $('.stk__in', el);
  inner && inner.addEventListener('animationend', function done(e) {
    if (e.animationName !== 'stickOn') return;
    inner.removeEventListener('animationend', done);
    el.classList.remove('stuck'); el.classList.add('idle');
  });
}
function hopSticker(el) {
  if (reduced || !el.classList.contains('idle')) return;
  el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop');
  const r = el.getBoundingClientRect();
  fx.sparkle(r.left + r.width / 2, r.top + r.height * .35, 14, '#FFC94A', 3.5);
  setTimeout(() => el.classList.remove('hop'), 720);
}
const stkLoadIO = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { fillSticker(e.target); stkLoadIO.unobserve(e.target); }
}), { rootMargin: '400px 0px' });
const stkShowIO = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { fillSticker(e.target); stickOn(e.target); stkShowIO.unobserve(e.target); }
}), { threshold: .25 });
$$('.stk').forEach(el => {
  if (el.hasAttribute('data-eager')) { fillSticker(el); el.classList.add('idle'); return; }
  if (el.closest('.modal')) return;
  stkLoadIO.observe(el); stkShowIO.observe(el);
  if (finePointer) el.addEventListener('pointerenter', () => hopSticker(el));
  el.addEventListener('click', () => hopSticker(el));
});

/* ================= Частицы ================= */
const phone = isPhone();
// бюджет: телефон 120 частиц (снег 45 + у фото до 25 + эффекты 50), компьютер 300 (150 + 50 + 100)
const snow = new Snow($('#snow'), { count: phone ? 45 : 150, still: reduced });
const archSnow = new Snow($('#archSnow'), { count: phone ? 25 : 50, layers: false, still: reduced });
archSnow.density = .5;
const fx = new FX($('#fx'), { max: phone ? 50 : 100 });

let running = true, rafId = 0;
function loop(t) {
  if (!running) return;
  if (!reduced) { snow.frame(t); archSnow.frame(t); }
  fx.frame();
  rafId = requestAnimationFrame(loop);
}
if (reduced) { snow.frame(0); archSnow.frame(0); }
rafId = requestAnimationFrame(loop);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { running = false; cancelAnimationFrame(rafId); }
  else if (!running) { running = true; rafId = requestAnimationFrame(loop); }
});
let resizeT;
window.addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    snow.resize(); archSnow.resize(); fx.resize(); buildGarland(); buildArchLights();
    if (reduced) { snow.frame(0); archSnow.frame(0); }
  }, 150);
});

// параллакс снега: мышь и наклон телефона
if (!reduced) {
  window.addEventListener('mousemove', e => {
    snow.pointer(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1);
  }, { passive: true });
  window.addEventListener('deviceorientation', e => {
    if (e.gamma == null) return;
    snow.pointer(Math.max(-1, Math.min(1, e.gamma / 30)), Math.max(-1, Math.min(1, (e.beta - 45) / 40)));
  }, { passive: true });
  // шлейф из искорок за курсором
  if (finePointer) {
    let last = 0;
    window.addEventListener('mousemove', e => {
      const t = performance.now();
      if (t - last < 28) return;
      last = t; fx.trail(e.clientX, e.clientY);
    }, { passive: true });
  }
}

/* ================= Небо ================= */
(function stars() {
  const svg = $('#stars');
  svg.setAttribute('viewBox', '0 0 100 100');
  const n = phone ? 50 : 90;
  for (let i = 0; i < n; i++) {
    svgEl('circle', { cx: rand(0, 100).toFixed(2), cy: rand(0, 70).toFixed(2), r: rand(.08, .22).toFixed(2),
      style: `--d:${rand(1.6, 4.5).toFixed(2)}s;--dl:${rand(-4, 0).toFixed(2)}s` }, svg);
  }
  if (reduced) return;
  const shoot = $('#shootingStar');
  const fire = () => {
    shoot.style.top = `${rand(5, 30)}%`; shoot.style.left = `${rand(45, 95)}%`;
    shoot.classList.remove('go'); void shoot.offsetWidth; shoot.classList.add('go');
    setTimeout(fire, rand(15000, 20000));
  };
  setTimeout(fire, 5000);
})();

// пасхалка: 5 тапов по луне — снег превращается в сердечки и лайки
(function moon() {
  let taps = 0, timer, hearts = false;
  $('#moon').addEventListener('click', e => {
    taps++; clearTimeout(timer); timer = setTimeout(() => { taps = 0; }, 2500);
    fx.sparkle(e.clientX, e.clientY, 8, '#fff3c4', 2);
    sound.play('ding');
    if (taps >= 5) {
      taps = 0; hearts = !hearts;
      snow.setHearts(hearts);
      if (reduced) snow.frame(0);
      fx.confetti(e.clientX, e.clientY, 30, 7);
    }
  });
})();

/* ================= Гирлянда сверху ================= */
function buildGarland() {
  const host = $('#garland');
  const W = host.clientWidth, H = host.clientHeight;
  const big = W > 900;
  const segs = Math.max(2, Math.round(W / (big ? 260 : 170)));
  const per = big ? 5 : 4;
  let d = '', idx = 0, bulbs = '';
  for (let s = 0; s < segs; s++) {
    const x0 = s * W / segs, x1 = (s + 1) * W / segs, y0 = 2, sag = H * .52;
    const cx = (x0 + x1) / 2, cy = 2 * sag - y0;
    d += (s === 0 ? `M${x0} ${y0}` : '') + ` Q${cx} ${cy} ${x1} ${y0}`;
    for (let k = 1; k <= per; k++) {
      const t = k / (per + 1);
      const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1;
      const y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y0;
      const dx = 2 * (1 - t) * (cx - x0) + 2 * t * (x1 - cx), dy = 2 * (1 - t) * (cy - y0) + 2 * t * (y0 - cy);
      const ang = Math.atan2(dy, dx) * 180 / Math.PI;
      const c = BULB_COLORS[idx % BULB_COLORS.length];
      const sc = big ? 1.15 : 1;
      bulbs += `<g class="bulb" style="--i:${idx};--r:${Math.random().toFixed(2)};--c:${c}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(ang * .6).toFixed(1)}) scale(${sc})">
        <ellipse class="halo" cx="0" cy="13" rx="12" ry="14"/>
        <rect class="cap" x="-3.5" y="0" width="7" height="6" rx="1.5"/>
        <path class="glass" d="M0 5c-6 0-7.5 6-7.5 10C-7.5 21-3.5 25 0 25s7.5-4 7.5-10C7.5 11 6 5 0 5Z"/>
        <ellipse class="shine" cx="-2.6" cy="12" rx="1.6" ry="3.2"/>
        <rect x="-12" y="-2" width="24" height="30" fill="transparent"/>
      </g>`;
      idx++;
    }
  }
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path class="wire" d="${d}"/>${bulbs}</svg>`;
  $$('.bulb', host).forEach(b => b.addEventListener('pointerdown', () => {
    b.classList.remove('pop'); void b.getBoundingClientRect(); b.classList.add('pop');
    const r = b.getBoundingClientRect();
    if (!reduced) fx.sparkle(r.left + r.width / 2, r.top + r.height * .7, 10, getComputedStyle(b).getPropertyValue('--c').trim() || '#FFC94A', 2.5);
    sound.play('ding');
    setTimeout(() => b.classList.remove('pop'), 650);
  }));
}
buildGarland();
(function garlandModes() {
  const host = $('#garland');
  const modes = ['wave', 'twinkle', 'flash'];
  let i = 0;
  host.dataset.mode = modes[0];
  if (reduced) { host.dataset.mode = 'twinkle'; return; }
  setInterval(() => { i = (i + 1) % modes.length; host.dataset.mode = modes[i]; }, 8000);
})();

/* ================= Загрузка ================= */
(function loader() {
  const phrases = ['Разматываем гирлянду…', 'Ищем ключ от домика…', 'Наряжаем ёлку…'];
  $('#loaderText').textContent = pickOne(phrases);
  const g = $('#loaderGarland');
  const bulbs = [];
  for (let i = 0; i < 8; i++) {
    const b = document.createElement('i');
    b.style.setProperty('--c', BULB_COLORS[i % BULB_COLORS.length]);
    g.appendChild(b); bulbs.push(b);
  }
  bulbs.forEach((b, i) => setTimeout(() => b.classList.add('on'), reduced ? 0 : 140 + i * 130));
  const minT = new Promise(r => setTimeout(r, reduced ? 200 : 1350));
  const img = $('#heroImg');
  const imgReady = img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r; });
  const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
  const cap = new Promise(r => setTimeout(r, 2600));
  Promise.race([Promise.all([minT, imgReady, fonts]), cap]).then(() => {
    document.body.classList.remove('is-loading');
    document.body.classList.add('is-ready');
    buildArchLights();
    setTimeout(() => $('#loader').remove(), 900);
  });
})();

/* ================= Появление при прокрутке ================= */
const revealIO = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); }
}), { threshold: .15, rootMargin: '0px 0px -40px 0px' });
$$('.reveal, .ball-step').forEach(el => revealIO.observe(el));

/* ================= Блок 1: фото в арке, гирлянда, параллакс ================= */
function buildArchLights() {
  const svg = $('#archLights');
  const r = svg.getBoundingClientRect();
  const w = r.width, h = r.height;
  if (!w) return;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const i = 14 + 3, x0 = i, x1 = w - i, y1 = h - i - 18, rad = (x1 - x0) / 2, y0 = i;
  const d = `M${x0} ${y1} L${x0} ${y0 + rad} A${rad} ${rad} 0 0 1 ${x1} ${y0 + rad} L${x1} ${y1}`;
  svg.innerHTML = `<path class="wire" d="${d}"/>`;
  const path = svg.querySelector('path');
  const len = path.getTotalLength();
  const n = Math.round(len / 24);
  let out = '';
  for (let k = 0; k <= n; k++) {
    const p = path.getPointAtLength(k / n * len);
    out += `<circle class="h" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="7"/><circle class="l" style="--i:${k}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6"/>`;
  }
  svg.insertAdjacentHTML('beforeend', out);
}
if (!reduced) {
  const pic = $('.arch__photo picture');
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      const y = Math.min(window.scrollY, 900);
      pic.style.transform = `translateY(${(y * .06).toFixed(1)}px)`;
      ticking = false;
    });
  }, { passive: true });
}

/* ================= Голосовое послание ================= */
(function voice() {
  const tag = $('#voiceTag'), audio = $('#voice'), btn = $('#voiceBtn'), label = $('#voiceLabel');
  const time = $('#voiceTime'), bar = $('#voiceBar'), prog = $('#voiceProgressPath'), arch = $('#arch');
  const bars = $$('.vtag__bars i');
  if (!CONFIG.voice || !CONFIG.voice.src) return;
  const fmt = s => `${Math.floor(s / 60)}:${pad2(Math.floor(s % 60))}`;
  audio.src = CONFIG.voice.src;
  audio.addEventListener('loadedmetadata', () => { tag.hidden = false; if (isFinite(audio.duration)) time.textContent = fmt(audio.duration); });
  audio.addEventListener('error', () => { tag.hidden = true; });
  // показываем сразу: метаданные на iOS иногда не грузятся до тапа
  fetch(CONFIG.voice.src, { method: 'HEAD' }).then(r => { if (r.ok) tag.hidden = false; }).catch(() => {});
  let actx, analyser, data, freq, raf, lvl = 0;
  function setupAnalyser() {
    if (analyser || reduced) return;
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      actx = new C();
      const src = actx.createMediaElementSource(audio);
      analyser = actx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser); analyser.connect(actx.destination);
      data = new Uint8Array(analyser.fftSize);
      freq = new Uint8Array(analyser.frequencyBinCount);
    } catch { analyser = null; }
  }
  function meter() {
    if (analyser) {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
      const rms = Math.min(1, Math.sqrt(sum / data.length) * 4);
      lvl += (rms - lvl) * .35;
      analyser.getByteFrequencyData(freq);
      bars.forEach((b, i) => b.style.setProperty('--b', (freq[2 + i * 4] / 255).toFixed(2)));
    } else {
      lvl = .4 + Math.sin(performance.now() / 160) * .3;
      bars.forEach((b, i) => b.style.setProperty('--b', (.5 + Math.sin(performance.now() / 120 + i) * .4).toFixed(2)));
    }
    arch.style.setProperty('--lvl', lvl.toFixed(3));
    raf = requestAnimationFrame(meter);
  }
  function setPlaying(on) {
    tag.classList.toggle('playing', on);
    label.textContent = on ? '⏸ Пауза' : '▶ Послушать голосовое послание';
    btn.setAttribute('aria-label', on ? 'Пауза' : 'Послушать голосовое послание');
    archSnow.density = on ? 1 : .5;
    if (on && !reduced) meter();
    else { cancelAnimationFrame(raf); arch.style.setProperty('--lvl', 0); bars.forEach(b => b.style.setProperty('--b', 0)); }
  }
  btn.addEventListener('click', async () => {
    if (audio.paused) {
      setupAnalyser();
      if (actx && actx.state === 'suspended') await actx.resume().catch(() => {});
      audio.play().catch(() => setPlaying(false));
    } else audio.pause();
  });
  audio.addEventListener('play', () => setPlaying(true));
  audio.addEventListener('pause', () => setPlaying(false));
  audio.addEventListener('ended', () => { setPlaying(false); audio.currentTime = 0; });
  audio.addEventListener('timeupdate', () => {
    const p = audio.duration ? audio.currentTime / audio.duration * 100 : 0;
    bar.style.width = `${p}%`; prog.style.strokeDashoffset = 100 - p;
    if (!audio.paused && isFinite(audio.duration)) time.textContent = `${fmt(audio.currentTime)} / ${fmt(audio.duration)}`;
  });
  const stop = () => { if (!audio.paused) audio.pause(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  window.addEventListener('pagehide', stop);
})();

/* ================= Счётчик-табло до Нового года ================= */
(function countdown() {
  const board = $('#countBoard');
  if (S.phase === 'after') { $('#countdown').hidden = true; return; }
  const target = Date.UTC(CONFIG.year + 1, 0, 1, -3, 0, 0); // 1 января 00:00 по Москве
  const cells = {};
  function group(key, digits, label) {
    const g = document.createElement('span'); g.className = 'count__grp';
    const dd = document.createElement('span'); dd.className = 'count__digits';
    cells[key] = [];
    for (let i = 0; i < digits; i++) {
      const f = document.createElement('span'); f.className = 'flip'; f.innerHTML = '<b>0</b>';
      dd.appendChild(f); cells[key].push(f);
    }
    const s = document.createElement('small'); s.textContent = label;
    g.append(dd, s); board.appendChild(g);
    return s;
  }
  const sep = () => { const s = document.createElement('span'); s.className = 'count__sep'; s.textContent = ':'; board.appendChild(s); };
  const daysLabel = group('d', 2, 'дней');
  board.appendChild(Object.assign(document.createElement('span'), { className: 'count__sep', textContent: ' ' }));
  group('h', 2, 'часов'); sep(); group('m', 2, 'минут'); sep(); group('s', 2, 'секунд');
  function set(key, val) {
    const str = String(val).padStart(cells[key].length, '0').slice(-cells[key].length);
    cells[key].forEach((c, i) => {
      const b = c.firstChild;
      if (b.textContent !== str[i]) {
        b.textContent = str[i];
        if (!reduced) { c.classList.remove('go'); void c.offsetWidth; c.classList.add('go'); }
      }
    });
  }
  function tick() {
    let s = Math.max(0, Math.floor((target - nowMs()) / 1000));
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    set('d', d); set('h', h); set('m', m); set('s', s);
    daysLabel.textContent = plural(d, 'день', 'дня', 'дней');
    board.setAttribute('aria-label', `До Нового года ${d} ${plural(d, 'день', 'дня', 'дней')} ${pad2(h)}:${pad2(m)}:${pad2(s)}`);
  }
  tick(); setInterval(tick, 1000);
})();

/* ================= Блок 2: цифры набегают от нуля ================= */
(function facts() {
  $$('#facts .plate').forEach((p, i) => {
    p.style.setProperty('--c', BULB_COLORS[i % BULB_COLORS.length]);
    p.style.setProperty('--n', i);
    p.style.setProperty('--sw', `${(4 + (i % 3) * .7).toFixed(1)}s`);
  });
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    io.disconnect();
    $$('[data-count]', e.target).forEach(el => {
      const to = Number(el.dataset.count);
      if (reduced) { el.textContent = to; return; }
      const t0 = performance.now(), dur = 1600;
      const step = t => {
        const k = Math.min(1, (t - t0) / dur);
        el.textContent = Math.round(to * (1 - (1 - k) ** 3));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }), { threshold: .3 });
  io.observe($('#facts'));
})();

/* ================= Блок 4: домик ================= */
drawRoof($('#roof'));
drawTree($('#tree'));
drawSack($('#sack'));
drawSack($('#miniSack'), true);
drawWreath($('.door__wreath'));

const dayData = d => CONFIG.days.find(x => x.day === d) || { day: d, type: 'mini', title: 'Подарок', short: 'подарок', text: '' };
const opened = () => store.get('opened', {});
const isOpened = d => Boolean(opened()[d]);
const stateOf = d => (S.phase === 'after' ? (isOpened(d) ? 'opened' : 'missed') : windowState(d, S.today, isOpened(d)));
const winEls = {};

(function buildHouse() {
  const grid = $('#windows');
  for (let d = 1; d <= 30; d++) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'win'; b.dataset.day = d;
    b.innerHTML = `<span class="win__frame"><span class="win__glass"></span><span class="win__inside">${d % 3 === 0 ? GIFT : CANDLE}</span><span class="win__sh win__sh--l"></span><span class="win__sh win__sh--r"></span><span class="win__num">${d}</span></span><span class="win__sill"></span>`;
    grid.appendChild(b); winEls[d] = b;
  }
  winEls[31] = $('#door');
  Object.values(winEls).forEach(paintWindow);
  grid.addEventListener('click', e => { const w = e.target.closest('.win'); if (w) onWindow(Number(w.dataset.day)); });
  $('#door').addEventListener('click', () => onWindow(31));
  if (S.phase === 'after') $('#houseEl').classList.add('is-closed');

  const hint = $('#houseHint');
  if (S.phase === 'before') hint.textContent = 'Первое окошко откроется 1 декабря';
  else if (S.phase === 'after') hint.textContent = 'Домик закрылся до следующего декабря';
  else if (S.today === 31) hint.textContent = 'Сегодня открывается дверь! Тапните по ней';
})();

function paintWindow(el) {
  const d = Number(el.dataset.day), st = stateOf(d), isDoor = d === 31;
  el.classList.remove('is-future', 'is-today', 'is-missed', 'is-open');
  el.classList.add({ future: 'is-future', today: 'is-today', missed: 'is-missed', opened: 'is-open' }[st]);
  const old = $('.win__today', el); if (old) old.remove();
  if (st === 'today' && !isDoor) {
    el.insertAdjacentHTML('beforeend', '<span class="win__today" aria-hidden="true">Сегодня!<svg viewBox="0 0 24 24"><path d="M4 3c8 2 12 8 12 16m0 0-5-4m5 4 4-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>');
  }
  const what = isDoor ? 'Дверь 31 декабря' : `Окошко ${d} декабря`;
  const lab = { future: `${what}: ещё закрыто`, today: `${what}: сегодня, открыть`, missed: `${what}: пропущено, подарок всё ещё ваш`, opened: `${what}: открыто, посмотреть подарок` }[st];
  el.setAttribute('aria-label', lab);
}

const FUTURE_PHRASES = [
  d => `Эй, не подглядывать! Откроется ${d} декабря`,
  d => `Это окошко ещё спит. Будим ${d} декабря`,
  d => `Тут Дед Мороз ещё упаковывает. Загляните ${d}-го`
];
let bubbleT;
function showBubble(el, text) {
  const house = $('#houseEl'), bub = $('#bubble');
  bub.textContent = text; bub.hidden = false;
  bub.style.animation = 'none'; void bub.offsetWidth; bub.style.animation = '';
  const hr = house.getBoundingClientRect(), wr = el.getBoundingClientRect();
  const bw = bub.offsetWidth, bh = bub.offsetHeight;
  const cx = wr.left + wr.width / 2 - hr.left;
  const left = Math.max(4, Math.min(hr.width - bw - 4, cx - bw / 2));
  bub.style.left = `${left}px`;
  bub.style.top = `${wr.top - hr.top - bh - 14}px`;
  bub.style.setProperty('--tail', `${cx - left}px`);
  clearTimeout(bubbleT);
  bubbleT = setTimeout(() => { bub.hidden = true; }, 2800);
}

function onWindow(d) {
  const el = winEls[d], st = stateOf(d);
  if (S.phase === 'after') return;
  if (st === 'future') {
    if (d === 31) showBubble(el, 'Дверь откроется 31 декабря. Там главный подарок года — честно, стоит дождаться.');
    else showBubble(el, pickOne(FUTURE_PHRASES)(d));
    sound.play('shake');
    if (!reduced) {
      el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
      const r = el.getBoundingClientRect();
      for (let i = 0; i < 7; i++) {
        const s = document.createElement('span');
        s.className = 'sill-snow';
        s.style.left = `${rand(0, r.width)}px`; s.style.top = `${r.height}px`;
        s.style.setProperty('--dx', `${rand(-12, 12)}px`);
        s.style.animationDelay = `${rand(0, .2)}s`;
        el.appendChild(s);
        setTimeout(() => s.remove(), 1200);
      }
    }
    return;
  }
  let note = '';
  if (st === 'opened') note = 'Вы тут уже были 🙂 Если ещё не забрали подарок — самое время.';
  else if (st === 'missed') note = 'Вы его пропустили, но я не вредная — подарок всё ещё ваш.';
  if (st === 'today' || st === 'missed') {
    const o = opened(); o[d] = S.today; store.set('opened', o);
    paintWindow(el);
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    sound.play('bell');
    if (!reduced) {
      fx.flash(x, y, d === 31 ? 260 : 150);
      setTimeout(() => { fx.confetti(x, y, d === 31 ? 50 : 36, 8); sound.play('pop'); }, 250);
      if (d === 31) { fx.fireworks(5000); sound.play('salute'); }
    }
    setTimeout(() => openGift(d, el, st === 'missed' ? note : ''), reduced ? 0 : 520);
  } else {
    openGift(d, el, note);
  }
}

/* ================= Блок 5: карточка подарка ================= */
const TYPE_STK = { mini: '05', idea: '09', price: '01', main: '14' };
const TYPE_ALT = { mini: 'Стикер: Айсылу с кружкой какао', idea: 'Стикер: Айсылу вешает шар на ёлку', price: 'Стикер: Айсылу с ёлочкой в мешковине', main: 'Стикер: Айсылу с бенгальскими огнями' };
let lastFocus = null;
const modal = $('#giftModal'), gift = $('#gift');

function countTo(el, from, to, suffix = '') {
  if (reduced) { el.textContent = formatRub(to) + suffix; return; }
  const t0 = performance.now() + 900, dur = 900;
  el.textContent = formatRub(from) + suffix;
  const step = t => {
    const k = Math.max(0, Math.min(1, (t - t0) / dur));
    const v = Math.round((from + (to - from) * (1 - (1 - k) ** 3)) / 100) * 100;
    el.textContent = formatRub(k >= 1 ? to : v) + suffix;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function openGift(d, fromEl, note) {
  const g = dayData(d);
  $('#giftHead').textContent = d === 31 ? 'Вы дошли до двери! 🎉' : `Подарок дня №${d}`;
  $('#giftTitle').textContent = d === 31 ? `Главный приз: ${g.title}` : g.title;
  $('#giftText').textContent = g.text;
  const n = $('#giftNote'); n.hidden = !note; n.textContent = note;
  const price = $('#giftPrice');
  if (g.price) {
    price.hidden = false;
    const old = $('#giftOld');
    old.hidden = !g.old; old.textContent = g.old ? formatRub(g.old) : '';
    countTo($('#giftNew'), g.old || 0, g.price, g.unit ? ` ${g.unit}` : '');
  } else price.hidden = true;
  const openDay = opened()[d] || S.today;
  $('#giftTerm').textContent = `Заберите за 48 часов — до ${claimDeadline(Math.max(openDay, d), CONFIG.year)}`;
  $('#giftCode').textContent = snowCode(d);
  const copy = $('#giftCopy'); copy.textContent = 'Скопировать код';
  setGiftLinks(d);
  const stk = $('#giftStk');
  stk.dataset.stk = TYPE_STK[g.type] || '05'; stk.dataset.alt = TYPE_ALT[g.type] || '';
  stk.classList.remove('stuck', 'idle', 'hop'); delete stk.dataset.loaded;
  fillSticker(stk);
  lastFocus = fromEl || document.activeElement;
  modal.hidden = false;
  document.documentElement.style.overflow = 'hidden';
  gift.classList.remove('pop', 'untie');
  if (fromEl && !reduced) {
    const r = fromEl.getBoundingClientRect();
    gift.style.setProperty('--fx', `${r.left + r.width / 2 - innerWidth / 2}px`);
    gift.style.setProperty('--fy', `${r.top + r.height / 2 - innerHeight / 2}px`);
  }
  void gift.offsetWidth;
  if (!reduced) { gift.classList.add('pop'); sound.play('whoosh'); }
  gift.classList.add('untie');
  setTimeout(() => stickOn(stk), reduced ? 0 : 500);
  gift.focus({ preventScroll: true });
}
function setGiftLinks(d) {
  const g = dayData(d);
  const l = chatLinks(CONFIG.contacts, dayMessage(d, g.short, NAME));
  $('#giftTg').href = l.tg; $('#giftWa').href = l.wa;
  gift.dataset.day = d;
}
function closeGift() {
  if (modal.hidden) return;
  modal.hidden = true;
  document.documentElement.style.overflow = '';
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
}
modal.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeGift(); });
document.addEventListener('keydown', e => {
  if (modal.hidden) return;
  if (e.key === 'Escape') closeGift();
  if (e.key === 'Tab') { // фокус не уходит из карточки
    const f = $$('a[href], button:not([disabled])', gift).filter(x => x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === gift)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});
$('#giftCopy').addEventListener('click', async () => {
  const codeEl = $('#giftCode'), btn = $('#giftCopy');
  try {
    await navigator.clipboard.writeText(codeEl.textContent);
    btn.textContent = 'Скопировано!';
    if (!reduced) {
      const a = codeEl.getBoundingClientRect(), b = btn.getBoundingClientRect();
      const f = document.createElement('span');
      f.className = 'flyflake'; f.textContent = '❄';
      f.style.left = `${a.left + a.width / 2}px`; f.style.top = `${a.top}px`;
      document.body.appendChild(f);
      requestAnimationFrame(() => {
        f.style.transform = `translate(${b.left + b.width / 2 - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top}px) rotate(360deg) scale(1.4)`;
        f.style.opacity = '0';
      });
      setTimeout(() => f.remove(), 800);
    }
    setTimeout(() => { btn.textContent = 'Скопировать код'; }, 2200);
  } catch {
    // не вышло — выделяем код, чтобы скопировать вручную
    const range = document.createRange(); range.selectNodeContents(codeEl);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
    btn.textContent = 'Выделила код — скопируйте';
  }
});

// кнопка первого экрана
$('#ctaToday').addEventListener('click', () => {
  if (S.phase === 'after') { $('#closed').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' }); return; }
  const d = S.phase === 'december' ? S.today : 1;
  const el = winEls[d];
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
  if (S.phase === 'december') setTimeout(() => onWindow(d), reduced ? 50 : 900);
  else setTimeout(() => onWindow(1), 900);
});

// ёлка: игрушки раскачиваются, с веток осыпается снег
(function tree() {
  const t = $('#tree');
  const shake = () => {
    sound.play('ding');
    if (reduced) return;
    t.classList.remove('shake'); void t.getBoundingClientRect(); t.classList.add('shake');
    const r = t.getBoundingClientRect();
    fx.snowPuff(r.left + r.width * .15, r.top + r.height * .3, r.width * .7, 24);
    setTimeout(() => t.classList.remove('shake'), 1300);
  };
  t.addEventListener('click', shake);
  t.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); shake(); } });
})();

/* ================= Блок 8: дверь ================= */
(function doorBlock() {
  const box = $('#doorText');
  if (S.phase === 'after') { $('#doorBlock').hidden = true; return; }
  if (S.phase === 'december' && S.today === 31) {
    box.innerHTML = '';
    const b = document.createElement('b'); b.textContent = 'Вы дошли до двери! 🎉';
    const p = document.createElement('p'); p.textContent = 'Главный приз: месяц SMM FULL PACKAGE за 150 000 ₽ вместо 180 000 ₽.';
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn btn--red btn--glint'; btn.textContent = 'Открыть дверь';
    btn.addEventListener('click', () => { $('#door').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' }); setTimeout(() => onWindow(31), reduced ? 50 : 800); });
    box.append(b, p, btn);
  }
})();

/* ================= Блок 10: после 31 декабря ================= */
if (S.phase === 'after') $('#closed').hidden = false;

/* ================= Блок 6: лотерея ================= */
const lottery = (function () {
  const W = CONFIG.wheel, N = W.length;
  const wheelEl = $('#wheel'), btn = $('#spinBtn'), star = $('#wheelStar'), pointer = $('#pointer');
  const { rot, bulbs, hls } = drawWheel($('#wheelSvg'), W);
  let rotation = 0, spinning = false, chaseShift = 0, idleT;

  const setRot = r => { rot.setAttribute('transform', `rotate(${r.toFixed(2)})`); };
  const paintBulbs = () => bulbs.forEach((b, i) => b.classList.toggle('on', (i + Math.floor(chaseShift)) % 3 === 0));
  function idleChase() {
    clearInterval(idleT);
    if (reduced) { chaseShift = 0; paintBulbs(); return; }
    idleT = setInterval(() => { chaseShift += 1; paintBulbs(); }, 320);
  }
  function sleep() { clearInterval(idleT); wheelEl.classList.add('asleep'); }

  const todayRec = () => {
    const r = store.get('wheel', null);
    return r && r.date === dateKey(now()) ? r : null;
  };

  function showWin(rec, animate) {
    const w = W[rec.i];
    $('#wheelPrize').textContent = w.label;
    $('#wheelCode').textContent = rec.code;
    $('#jackpot').hidden = !w.jackpot;
    const l = chatLinks(CONFIG.contacts, wheelMessage(w.chat, rec.code, NAME));
    $('#wheelTg').href = l.tg; $('#wheelWa').href = l.wa;
    const card = $('#wheelWin');
    card.hidden = false;
    if (!animate) card.style.animation = 'none';
  }
  let restT;
  function showRest(text) {
    const box = $('#wheelRest');
    box.hidden = false;
    if (text) { $('#restText').textContent = text; }
    const wrap = $('#restTimerWrap');
    if (S.phase !== 'december') { wrap.hidden = true; return; }
    const el = $('#restTimer');
    const tick = () => {
      const s = secondsToMidnight(now());
      el.textContent = `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor(s % 3600 / 60))}:${pad2(s % 60)}`;
      if (s <= 1) setTimeout(() => location.reload(), 1500);
    };
    clearInterval(restT); tick(); restT = setInterval(tick, 1000);
    const stk = $('.rest__stk', box); fillSticker(stk); stickOn(stk);
  }

  function init() {
    rotation = 0; setRot(0); paintBulbs(); idleChase();
    if (S.phase === 'before') {
      btn.disabled = true; star.disabled = true; sleep();
      showRest('Лотерея начнёт крутиться 1 декабря ✨');
      return;
    }
    if (S.phase === 'after') {
      btn.hidden = true; star.disabled = true; sleep();
      showRest('Лотерея закрылась до следующего декабря. А выигрыши действуют до 31 января.');
      return;
    }
    const rec = todayRec();
    if (rec) {
      rotation = targetRotation(rec.i, N, 0, 0, 0); setRot(rotation);
      showWin(rec, false); sleep(); showRest();
      btn.textContent = 'Крутить!';
    }
  }

  function spin() {
    if (spinning) return;
    if (S.phase !== 'december') return;
    if (todayRec()) { // повторный тап
      const r = $('#wheelRest');
      r.hidden = false;
      r.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      if (!reduced) { r.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(0)' }], { duration: 400 }); }
      return;
    }
    const i = pickSector(W);
    const t = now();
    const rec = { date: dateKey(t), i, code: luckyCode(W[i].code, t) };
    store.set('wheel', rec); // фиксируем до анимации, чтобы перезагрузка не давала новую попытку
    spinning = true; clearInterval(idleT);
    btn.textContent = 'Крутится…'; btn.disabled = true;
    star.classList.add('press'); setTimeout(() => star.classList.remove('press'), 180);
    const skater = $('#skater'); skater.classList.add('spin-sway');
    const from = rotation, to = targetRotation(i, N, rotation, rand(-1, 1), 5);
    const dur = reduced ? 0 : 4700, t0 = performance.now();
    let lastSector = Math.floor(from / (360 / N));
    const ease = k => 1 - (1 - k) ** 4;
    const frame = tm => {
      const k = dur ? Math.min(1, (tm - t0) / dur) : 1;
      const prev = rotation;
      rotation = from + (to - from) * ease(k);
      setRot(rotation);
      const sec = Math.floor(rotation / (360 / N));
      if (sec !== lastSector) {
        lastSector = sec; sound.play('tick');
        pointer.classList.remove('tick'); void pointer.getBoundingClientRect(); pointer.classList.add('tick');
      }
      chaseShift += Math.min(3, (rotation - prev) / 6 + .05); // лампочки ускоряются вместе с колесом
      paintBulbs();
      if (k < 1) requestAnimationFrame(frame); else done();
    };
    requestAnimationFrame(frame);

    function done() {
      spinning = false;
      skater.classList.remove('spin-sway');
      console.assert(sectorAt(rotation, N) === i, 'стрелка не на выпавшем секторе');
      hls[i].classList.add('on');
      btn.textContent = 'Крутить!'; btn.disabled = false;
      const wr = wheelEl.getBoundingClientRect(), cx = wr.left + wr.width / 2, cy = wr.top + wr.height / 2;
      const jackpot = W[i].jackpot;
      sound.play(jackpot ? 'jackpot' : 'win');
      if (!reduced) {
        skater.classList.add('twirl'); setTimeout(() => skater.classList.remove('twirl'), 1200);
        fx.flash(cx, wr.top + 30, 200);
        fx.confetti(cx, cy, 40, 10); fx.stars(cx, cy, 10);
        sound.play('pop');
        // подарок из мешка по дуге
        const sr = $('#miniSack').getBoundingClientRect();
        const gEl = document.createElement('span');
        gEl.className = 'flygift';
        gEl.innerHTML = '<svg viewBox="0 0 40 40"><rect x="4" y="14" width="32" height="24" rx="3" fill="#D62B3A"/><rect x="2" y="9" width="36" height="8" rx="2" fill="#e6404f"/><path d="M20 9v29" stroke="#FFC94A" stroke-width="5"/><path d="M20 9c-8-10-16-6-10-1 3 2 10 1 10 1Zm0 0c8-10 16-6 10-1-3 2-10 1-10 1Z" fill="#FFC94A"/></svg>';
        document.body.appendChild(gEl);
        fx.arc({ x: sr.left + sr.width / 2 - 22, y: sr.top + 10 }, { x: cx - 22, y: wr.bottom }, () => {
          showWin(rec, true);
          const c = $('#wheelWin').getBoundingClientRect();
          fx.confetti(c.left + c.width / 2, c.top + 20, 24, 7);
        }, gEl);
        if (jackpot) {
          fx.rain(phone ? 40 : 80, 'coin'); setTimeout(() => fx.rain(phone ? 10 : 20, 'star'), 300);
          document.body.classList.add('quake'); setTimeout(() => document.body.classList.remove('quake'), 1100);
          const jb = $('#jackpotBanner'); jb.classList.remove('go'); void jb.offsetWidth; jb.classList.add('go');
        }
      } else showWin(rec, false);
      setTimeout(() => { sleep(); showRest(); }, reduced ? 0 : 1800);
    }
  }
  btn.addEventListener('click', spin);
  star.addEventListener('click', spin);
  init();
  return { refresh() { const r = todayRec(); if (r) showWin(r, false); } };
})();

/* ================= Блок 7: что может выпасть ================= */
(function tags() {
  const ul = $('#tags');
  CONFIG.prices.forEach((p, i) => {
    const li = document.createElement('li');
    li.className = 'tag';
    li.style.setProperty('--sw', `${(4.2 + i * .6).toFixed(1)}s`);
    li.innerHTML = `<span class="tag__may">может выпасть</span><p class="tag__name"></p><p class="tag__prices">${p.old ? `<span class="tag__old">${formatRub(p.old)}</span>` : '<span class="tag__old tag__old--none">—</span>'}<span class="tag__new">${formatRub(p.price)}${p.unit ? ` <small>${p.unit}</small>` : ''}</span></p>`;
    $('.tag__name', li).textContent = p.name;
    if (!p.old) $('.tag__old', li).style.setProperty('display', 'none');
    ul.appendChild(li);
    revealIO.observe(li);
  });
  $('#pricesLead').textContent = `Такие цены получат только те, кому они выпадут в окошке или лотерее. В обычном прайсе их не будет. Мест на январь всего ${CONFIG.januarySlots}: кто первым напишет, того и место.`;
})();

/* ================= Ссылки и подвал ================= */
function refreshLinks() {
  const c = CONFIG.contacts;
  const ask = (NAME ? `Привет, Айсылу! Это ${NAME}, я из новогоднего домика 🎄` : 'Привет, Айсылу! Я из новогоднего домика 🎄') + ' Хочу узнать цену на услугу: ';
  $('#askPrice').href = chatLinks(c, ask).tg;
  if (!modal.hidden && gift.dataset.day) setGiftLinks(Number(gift.dataset.day));
  lottery.refresh();
}
(function footer() {
  const c = CONFIG.contacts;
  $('#footTg').href = `https://t.me/${c.telegram}`; $('#footTg').textContent = `Telegram @${c.telegram}`;
  $('#footWa').href = `https://wa.me/${c.whatsapp}`; $('#footWa').textContent = `WhatsApp ${c.whatsappPretty}`;
  $('#footMail').href = `mailto:${c.email}`; $('#footMail').textContent = c.email;
  $('#footSite').href = c.site; $('#giftSite').href = c.site;
  $('#casesLink').href = `${c.site}#cases`;
  const steps = $('.steps');
  for (let i = 0; i < 16; i++) {
    const s = document.createElement('i');
    s.style.left = `${i * 6}%`; s.style.top = `${i % 2 ? 12 : 0}px`;
    s.style.animationDelay = `${i * .35}s`;
    s.style.transform = `rotate(${i % 2 ? 80 : 100}deg)`;
    steps.appendChild(s);
  }
  refreshLinks();
})();

/* ================= Колокольчик ================= */
(function bell() {
  const b = $('#soundToggle');
  const apply = on => {
    sound.set(on);
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Выключить звуки' : 'Включить звуки');
  };
  apply(Boolean(store.get('sound', false)));
  b.addEventListener('click', () => {
    const on = !sound.on;
    apply(on); store.set('sound', on);
    if (on) sound.play('bell');
  });
})();

// для отладки в консоли
window.__domik = { S, T0, offsetMs };
