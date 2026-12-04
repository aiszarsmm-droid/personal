// Звуки интерфейса — синтез через Web Audio: ничего не грузим, лицензия не нужна.
// По умолчанию выключены, включаются колокольчиком.
let ctx = null;
let enabled = false;

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export const sound = {
  get on() { return enabled; },
  set(v) { enabled = v; if (v) ac(); },
  play(name) {
    if (!enabled) return;
    const c = ac();
    if (!c) return;
    const fn = SFX[name];
    if (fn) fn(c, c.currentTime);
  }
};

function tone(c, t, freq, dur, type = 'sine', gain = .2, attack = .005) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + dur + .05);
  return o;
}

function noise(c, t, dur, { gain = .3, type = 'bandpass', f0 = 1200, f1 = f0, q = 1 } = {}) {
  const len = Math.ceil(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  src.connect(f).connect(g).connect(c.destination);
  src.start(t); src.stop(t + dur);
}

const SFX = {
  // колокольчик при открытии окна
  bell(c, t) {
    [[1318, .9, .14], [1975, .7, .07], [2637, .5, .05], [3951, .3, .03]].forEach(([f, d, g]) => tone(c, t, f, d, 'sine', g));
    [[1568, .8, .1], [2349, .6, .05]].forEach(([f, d, g]) => tone(c, t + .12, f, d, 'sine', g));
  },
  // тихий звон лампочки
  ding(c, t) { tone(c, t, 2093, .45, 'sine', .08); tone(c, t, 3136, .3, 'sine', .03); },
  // щелчок колеса
  tick(c, t) { noise(c, t, .03, { gain: .25, f0: 3200, q: 4 }); tone(c, t, 900, .04, 'square', .03); },
  // «вжух» карточки
  whoosh(c, t) { noise(c, t, .45, { gain: .35, f0: 400, f1: 3000, q: .8 }); },
  // хлопок конфетти
  pop(c, t) {
    noise(c, t, .12, { gain: .5, type: 'lowpass', f0: 2500, f1: 300 });
    tone(c, t, 160, .12, 'sine', .3);
    for (let i = 0; i < 6; i++) tone(c, t + .05 + i * .04, 2000 + Math.random() * 2000, .08, 'triangle', .03);
  },
  // салют на двери
  salute(c, t) {
    for (let k = 0; k < 4; k++) {
      const s = t + k * .45;
      noise(c, s, .5, { gain: .5, type: 'lowpass', f0: 900, f1: 80 });
      tone(c, s, 70, .4, 'sine', .35);
      for (let i = 0; i < 10; i++) noise(c, s + .15 + Math.random() * .5, .03, { gain: .12, f0: 4000 + Math.random() * 3000, q: 3 });
    }
  },
  // выигрыш
  win(c, t) { [523, 659, 784, 1047].forEach((f, i) => tone(c, t + i * .1, f, .5, 'triangle', .12)); },
  jackpot(c, t) {
    [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(c, t + i * .09, f, .55, 'square', .06));
    for (let i = 0; i < 14; i++) tone(c, t + .2 + i * .06, 2500 + Math.random() * 1500, .12, 'sine', .04);
  },
  shake(c, t) { noise(c, t, .25, { gain: .2, f0: 5000, f1: 2000, q: 2 }); }
};
