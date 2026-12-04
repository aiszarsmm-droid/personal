// Векторная сцена: крыша, ёлка, мешок, венок, колесо, гирлянды.
const NS = 'http://www.w3.org/2000/svg';
export const BULB_COLORS = ['#FF4D5E', '#FFC94A', '#2EE6A0', '#6FB6FF', '#FF8FA3'];

export function svgEl(tag, attrs = {}, parent) {
  const el = document.createElementNS(NS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(el);
  return el;
}

/* ---------- Крыша пряничного домика ---------- */
export function drawRoof(svg) {
  svg.innerHTML = `
  <defs>
    <pattern id="shingle" width="34" height="22" patternUnits="userSpaceOnUse">
      <rect width="34" height="22" fill="#7c3d1f"/>
      <path d="M0 0a17 17 0 0 0 34 0" fill="#8f4a27" stroke="#FFF8EE" stroke-width="2.5" stroke-opacity=".75"/>
      <circle cx="17" cy="13" r="2" fill="#FF8FA3"/>
    </pattern>
    <radialGradient id="attic" cx="50%" cy="55%"><stop offset="0" stop-color="#fff2c0"/><stop offset=".5" stop-color="#ffc94a"/><stop offset="1" stop-color="#b8661a"/></radialGradient>
  </defs>
  <g class="chimney">
    <rect x="372" y="56" width="44" height="90" fill="#7a3a22"/>
    <path d="M372 76h44M372 98h44M372 120h44M394 56v20M383 76v22M405 76v22M394 98v22" stroke="#5c2a15" stroke-width="2"/>
    <rect x="364" y="46" width="60" height="16" rx="8" fill="#FFF8EE"/>
  </g>
  <path d="M0 200 260 22 520 200Z" fill="url(#shingle)"/>
  <path d="M0 200 260 22 520 200" fill="none" stroke="#5e2a14" stroke-width="6" stroke-linejoin="round"/>
  <path d="M6 196 260 24 514 196" fill="none" stroke="#FFF8EE" stroke-width="15" stroke-linejoin="round" stroke-linecap="round"/>
  <path d="M206 64q14 14 26 4 12 16 28 2 16 14 28 0 12 10 26-4" fill="none" stroke="#FFF8EE" stroke-width="10" stroke-linecap="round"/>
  <circle cx="260" cy="122" r="33" fill="#FFF8EE"/>
  <circle cx="260" cy="122" r="27" fill="url(#attic)" class="attic"/>
  <path d="M260 95v54M233 122h54" stroke="#FFF8EE" stroke-width="4"/>
  <path d="M-6 196h532a8 8 0 0 1 0 16H-6a8 8 0 0 1 0-16Z" fill="#FFF8EE"/>
  <g class="drips" fill="#FFF8EE">
    <circle cx="40" cy="212" r="6"/><circle cx="118" cy="213" r="7"/><circle cx="206" cy="212" r="5"/>
    <circle cx="300" cy="213" r="7"/><circle cx="388" cy="212" r="6"/><circle cx="470" cy="213" r="6"/>
  </g>`;
  // сосульки и блики
  const ice = svgEl('g', {}, svg);
  const xs = [26, 64, 92, 150, 178, 236, 270, 330, 356, 420, 452, 496];
  xs.forEach((x, i) => {
    const h = 14 + ((i * 37) % 20);
    svgEl('path', { d: `M${x - 5} 210 L${x} ${210 + h} L${x + 5} 210Z`, fill: '#dff0ff', opacity: '.92' }, ice);
    if (i % 3 === 0) {
      svgEl('rect', { x: x - 1, y: 212, width: 2, height: h * .6, rx: 1, fill: '#fff', class: 'icicle-glint', style: `animation-delay:${i * 1.3}s` }, ice);
    }
  });
  // гирлянда по карнизу
  const g = svgEl('g', {}, svg);
  let d = 'M4 206';
  const n = 13;
  for (let i = 0; i < n; i++) {
    const x0 = 4 + i * 512 / n, x1 = 4 + (i + 1) * 512 / n;
    d += ` Q${(x0 + x1) / 2} 222 ${x1} 206`;
  }
  svgEl('path', { d, fill: 'none', stroke: '#2a3a26', 'stroke-width': 2 }, g);
  for (let i = 0; i < n; i++) {
    const x = 4 + (i + .5) * 512 / n;
    const c = BULB_COLORS[i % BULB_COLORS.length];
    svgEl('ellipse', { cx: x, cy: 219, rx: 4.5, ry: 6, fill: c, class: 'roof-bulb', style: `--i:${i};filter:drop-shadow(0 0 4px ${c})` }, g);
  }
}

/* ---------- Ёлка ---------- */
export function drawTree(svg) {
  svg.innerHTML = `
  <defs>
    <linearGradient id="fir" x1="0" x2="1"><stop offset="0" stop-color="#0b5d41"/><stop offset=".5" stop-color="#0E7A55"/><stop offset="1" stop-color="#095038"/></linearGradient>
  </defs>
  <rect x="106" y="300" width="28" height="44" rx="4" fill="#6b3d1e"/>
  <g class="boughs">
    <path d="M120 70 30 190h40L18 260h48L4 320h232l-62-60h48l-52-70h40Z" fill="url(#fir)"/>
    <path d="M120 70 30 190h40L18 260h48L4 320" fill="none" stroke="#0a4a34" stroke-width="3"/>
    <path d="M36 186q20 8 34 0 18 10 34 2 18 10 34 0 18 8 32 0 16 8 32-2" fill="none" stroke="#FFF8EE" stroke-width="7" stroke-linecap="round"/>
    <path d="M24 256q22 10 42 0 20 10 40 2 22 10 40 0 22 8 40 0 18 8 34-2" fill="none" stroke="#FFF8EE" stroke-width="8" stroke-linecap="round"/>
    <path d="M10 316q26 10 50 0 26 10 54 0 26 10 54 0 26 10 54 0" fill="none" stroke="#FFF8EE" stroke-width="9" stroke-linecap="round"/>
    <path d="M100 100q20 8 40 0" fill="none" stroke="#FFF8EE" stroke-width="6" stroke-linecap="round"/>
  </g>
  <g class="lights"></g>
  <g class="orns"></g>
  <g class="rays" opacity=".55"><path d="M120 20v-26M120 92v26M84 56h-26M156 56h26M95 31 77 13M145 81l18 18M145 31l18-18M95 81 77 99" stroke="#FFC94A" stroke-width="3" stroke-linecap="round"/></g>
  <path class="star" d="M120 30l8 17 19 2-14 13 4 19-17-10-17 10 4-19-14-13 19-2Z" fill="#FFC94A" stroke="#fff3c4" stroke-width="2"/>`;
  const lights = svg.querySelector('.lights');
  const pts = [[96, 120], [140, 128], [118, 150], [70, 172], [160, 168], [104, 206], [56, 236], [150, 220], [188, 244], [120, 250],
    [36, 300], [84, 282], [136, 292], [190, 300], [212, 312], [70, 312]];
  pts.forEach(([x, y], i) => {
    const c = BULB_COLORS[i % BULB_COLORS.length];
    svgEl('circle', { cx: x, cy: y, r: 5, fill: c, class: 'tl', style: `--i:${i};filter:drop-shadow(0 0 5px ${c})` }, lights);
  });
  const orns = svg.querySelector('.orns');
  [[80, 196, '#D62B3A'], [150, 194, '#FFC94A'], [120, 228, '#6FB6FF'], [60, 266, '#FFC94A'], [176, 270, '#D62B3A'], [120, 300, '#FF8FA3']].forEach(([x, y, c]) => {
    const o = svgEl('g', { class: 'orn' }, orns);
    svgEl('line', { x1: x, y1: y - 14, x2: x, y2: y - 7, stroke: '#c9a24a', 'stroke-width': 1.5 }, o);
    svgEl('rect', { x: x - 3, y: y - 10, width: 6, height: 4, fill: '#c9a24a' }, o);
    svgEl('circle', { cx: x, cy: y, r: 9, fill: c }, o);
    svgEl('circle', { cx: x - 3, cy: y - 3, r: 2.5, fill: '#fff', opacity: '.6' }, o);
  });
}

/* ---------- Мешок Деда Мороза ---------- */
export function drawSack(svg, small = false) {
  svg.innerHTML = `
  <defs>
    <radialGradient id="velvet${small ? 's' : ''}" cx="40%" cy="40%"><stop offset="0" stop-color="#e8414f"/><stop offset=".6" stop-color="#C21F2F"/><stop offset="1" stop-color="#7d0f1a"/></radialGradient>
  </defs>
  <g class="gifts">
    <rect x="58" y="30" width="50" height="46" rx="4" fill="#0E7A55" transform="rotate(-12 83 53)"/>
    <path d="M80 26v52M56 52h52" stroke="#FFC94A" stroke-width="6" transform="rotate(-12 83 53)"/>
    <rect x="104" y="20" width="56" height="52" rx="4" fill="#FFF8EE" transform="rotate(8 132 46)"/>
    <path d="M132 18v56M102 46h60" stroke="#D62B3A" stroke-width="7" transform="rotate(8 132 46)"/>
    <path d="M132 18c-12-16-26-6-14 2m14-2c12-16 26-6 14 2" fill="none" stroke="#D62B3A" stroke-width="5" transform="rotate(8 132 46)"/>
    <rect x="86" y="44" width="40" height="34" rx="4" fill="#FFC94A"/>
    <path d="M106 44v34M86 61h40" stroke="#D62B3A" stroke-width="5"/>
  </g>
  <g class="body">
    <path d="M44 84c-30 30-40 80-28 108 10 22 60 26 94 26s86-2 96-26c12-30 0-80-30-108-14-8-118-8-132 0Z" fill="url(#velvet${small ? 's' : ''})"/>
    <path d="M40 80c20 12 120 12 140 0" fill="none" stroke="#7d0f1a" stroke-width="8" stroke-linecap="round"/>
    <path d="M60 92c-14 30-18 70-8 100M150 98c12 30 14 64 6 96" fill="none" stroke="#a5172a" stroke-width="4" opacity=".6"/>
    <path d="M62 90q48 16 96 0" fill="none" stroke="#d9a63a" stroke-width="6" stroke-linecap="round"/>
    <path d="M84 96c-4 18-6 30-2 44M90 96c2 16 6 28 10 40" fill="none" stroke="#d9a63a" stroke-width="5" stroke-linecap="round"/>
    <path d="M76 138h12l3 30h-18Z M96 134h12l4 30h-18Z" fill="#e5b84a"/>
    <g stroke="#FFC94A" stroke-width="3" stroke-linecap="round" transform="translate(160 170)">
      <path d="M0-20v40M-17-10l34 20M-17 10l34-20M-5-15 0-9l5-6M-5 15 0 9l5 6"/>
    </g>
  </g>`;
}

/* ---------- Венок на двери ---------- */
export function drawWreath(svg) {
  const g = svgEl('g', {}, svg);
  for (let i = 0; i < 22; i++) {
    const a = i / 22 * Math.PI * 2;
    svgEl('ellipse', { cx: 40 + Math.cos(a) * 24, cy: 40 + Math.sin(a) * 24, rx: 10, ry: 6, fill: i % 2 ? '#0E7A55' : '#0b5d41',
      transform: `rotate(${a * 180 / Math.PI + 60} ${40 + Math.cos(a) * 24} ${40 + Math.sin(a) * 24})` }, g);
  }
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2 + .3;
    svgEl('circle', { cx: 40 + Math.cos(a) * 24, cy: 40 + Math.sin(a) * 24, r: 3, fill: '#FFC94A', class: 'glow', style: `animation-delay:${-i * .3}s;filter:drop-shadow(0 0 3px #FFC94A)` }, g);
  }
  svgEl('path', { d: 'M40 62c-10-8-20-4-16 4s14 0 16-4c2 4 12 12 16 4s-6-12-16-4Zm-2 0-8 16m12-16 8 16', fill: '#D62B3A', stroke: '#a81c2a', 'stroke-width': 2 }, g);
}

/* ---------- Внутри открытого окна ---------- */
export const CANDLE = `<svg viewBox="0 0 40 50" aria-hidden="true"><ellipse cx="20" cy="10" rx="5" ry="9" fill="#fff3b0"/><ellipse cx="20" cy="12" rx="2.5" ry="5" fill="#ff9d2e"/><rect x="13" y="20" width="14" height="26" rx="2" fill="#FFF8EE"/><rect x="8" y="44" width="24" height="5" rx="2" fill="#7a3f12" opacity=".6"/></svg>`;
export const GIFT = `<svg viewBox="0 0 40 50" aria-hidden="true"><g fill="#7a3f12" opacity=".75"><rect x="6" y="22" width="28" height="24" rx="2"/><rect x="4" y="16" width="32" height="8" rx="2"/><path d="M20 16c-6-10-14-8-10-2 2 3 10 2 10 2Zm0 0c6-10 14-8 10-2-2 3-10 2-10 2Z"/></g><path d="M20 16v30" stroke="#ffe7a0" stroke-width="3"/></svg>`;

/* ---------- Колесо лотереи ---------- */
const SECTOR_FILL = ['#D62B3A', '#0E7A55', '#FFC94A', '#D62B3A', '#0E7A55', '#FFC94A', '#D62B3A', 'url(#jackpotGrad)'];
const SECTOR_TEXT = ['#fff', '#fff', '#1B2240', '#fff', '#fff', '#1B2240', '#fff', '#5a3300'];

export function drawWheel(svg, wheel) {
  const n = wheel.length, R = 168, step = 360 / n;
  svg.innerHTML = `
  <defs>
    <filter id="bulbGlow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="2.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <radialGradient id="jackpotGrad" cx="50%" cy="50%" r="60%"><stop offset="0" stop-color="#fff2b8"/><stop offset=".6" stop-color="#FFC94A"/><stop offset="1" stop-color="#d9960f"/></radialGradient>
    <radialGradient id="wheelShine" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs>
  <circle r="198" fill="#7a1420"/>
  <circle r="196" fill="none" stroke="#FFC94A" stroke-width="3"/>
  <g class="wheel__rot"></g>`;
  const rot = svg.querySelector('.wheel__rot');
  const pt = (deg, r) => {
    const a = (deg - 90) * Math.PI / 180;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const hls = [];
  for (let i = 0; i < n; i++) {
    const a0 = i * step, a1 = (i + 1) * step;
    const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R);
    const d = `M0 0L${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}Z`;
    svgEl('path', { d, fill: SECTOR_FILL[i % SECTOR_FILL.length], stroke: '#FFF8EE', 'stroke-width': 2.5 }, rot);
    hls.push(svgEl('path', { d, fill: '#fff', class: 'sector-hl' }, rot));
    const g = svgEl('g', { transform: `rotate(${a0 + step / 2 - 90})` }, rot);
    const t = svgEl('text', {
      x: 104, y: 6, 'text-anchor': 'middle', fill: SECTOR_TEXT[i % SECTOR_TEXT.length],
      'font-family': 'Unbounded, Manrope, sans-serif', 'font-weight': 800, 'font-size': wheel[i].short.length > 9 ? 13 : wheel[i].short.length > 6 ? 15 : 18
    }, g);
    t.textContent = wheel[i].short;
    if (wheel[i].jackpot) {
      svgEl('path', { d: 'M152 0l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1Z', fill: '#D62B3A', transform: 'translate(-6 -14) scale(.9)' }, g);
    }
  }
  svgEl('circle', { r: R, fill: 'url(#wheelShine)', 'pointer-events': 'none' }, rot);
  const bulbs = [];
  for (let i = 0; i < 24; i++) {
    const [x, y] = pt(i * 15, 183);
    bulbs.push(svgEl('circle', { cx: x.toFixed(2), cy: y.toFixed(2), r: 5.5, class: 'rim-bulb' }, rot));
  }
  svgEl('circle', { r: 30, fill: '#7a1420', stroke: '#FFC94A', 'stroke-width': 3 }, rot);
  return { rot, bulbs, hls };
}
