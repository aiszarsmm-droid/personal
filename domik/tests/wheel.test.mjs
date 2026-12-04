// node domik/tests/wheel.test.mjs — 10 000 прокруток: доли секторов и остановка стрелки.
import { CONFIG } from '../config.js';
import { pickSector, targetRotation, sectorAt, zonedNow, season, windowState } from '../src/logic.js';

const N = 10000, W = CONFIG.wheel, hits = new Array(W.length).fill(0);
let rot = 0, wrong = 0;
for (let i = 0; i < N; i++) {
  const k = pickSector(W);
  hits[k]++;
  rot = targetRotation(k, W.length, rot, Math.random() * 2 - 1);
  if (sectorAt(rot, W.length) !== k) wrong++;
}
let ok = wrong === 0;
console.log('sum of chances:', W.reduce((s, w) => s + w.chance, 0));
W.forEach((w, i) => {
  const got = hits[i] / N * 100, diff = Math.abs(got - w.chance);
  if (diff > 1) ok = false;
  console.log(`${w.code.padEnd(12)} ${String(w.chance).padStart(3)}%  got ${got.toFixed(2)}%  diff ${diff.toFixed(2)}`);
});
console.log('pointer misses:', wrong);

// даты
const t = zonedNow('Europe/Moscow', new Date('2026-12-04T21:30:00Z')); // 00:30 5 дек по Москве
if (!(t.d === 5 && t.m === 12)) { ok = false; console.log('MSK date wrong', t); }
const s = season(t, 2026);
if (s.today !== 5) ok = false;
if (windowState(6, 5, false) !== 'future' || windowState(5, 5, false) !== 'today' ||
    windowState(3, 5, false) !== 'missed' || windowState(3, 5, true) !== 'opened') ok = false;
if (season({ y: 2026, m: 11, d: 30 }, 2026).phase !== 'before' || season({ y: 2027, m: 1, d: 1 }, 2026).phase !== 'after') ok = false;
console.log(ok ? 'OK' : 'FAIL');
process.exit(ok ? 0 : 1);
