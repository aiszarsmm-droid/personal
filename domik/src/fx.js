// Частицы на canvas: снег в три слоя и эффекты (конфетти, искры, монеты, фейерверк).
const isPhone = () => window.matchMedia('(max-width: 768px)').matches;
const rand = (a, b) => a + Math.random() * (b - a);
const COLORS = ['#D62B3A', '#0E7A55', '#FFC94A', '#FFF8EE', '#FF8FA3', '#A9C4E8'];

function fit(canvas, maxDpr) {
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function sprite(char, size) {
  const c = document.createElement('canvas');
  c.width = c.height = size * 2;
  const x = c.getContext('2d');
  x.font = `${size * 1.4}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(char, size, size * 1.08);
  return c;
}

/* ---------- Снег ---------- */
export class Snow {
  constructor(canvas, { count, layers = true, still = false } = {}) {
    this.c = canvas; this.still = still; this.mode = 'snow';
    this.density = 1; this.px = 0; this.py = 0; this.tx = 0; this.ty = 0;
    this.max = count; this.layers = layers;
    this.resize();
    this.flakes = [];
    for (let i = 0; i < this.max; i++) this.flakes.push(this.make(true));
    this.hearts = null;
  }
  resize() { Object.assign(this, fit(this.c, 1.5)); }
  make(anywhere) {
    const r = Math.random();
    const layer = !this.layers ? 1 : r < .45 ? 0 : r < .8 ? 1 : 2;
    const size = [rand(.7, 1.4), rand(1.4, 2.4), rand(2.6, 4)][layer];
    const speed = [rand(.25, .5), rand(.55, 1), rand(1.1, 1.8)][layer];
    return {
      x: rand(0, this.w), y: anywhere ? rand(0, this.h) : rand(-20, -4),
      r: size, v: speed, layer, ph: rand(0, 6.28), sw: rand(.3, 1.1),
      a: [.45, .7, .9][layer], kind: Math.random() < .5 ? 0 : 1, rot: rand(-.5, .5)
    };
  }
  setHearts(on) {
    this.mode = on ? 'hearts' : 'snow';
    if (on && !this.hearts) this.hearts = [sprite('❤️', 14), sprite('👍', 14)];
  }
  pointer(nx, ny) { this.tx = nx; this.ty = ny; }
  frame(t) {
    const { ctx, w, h } = this;
    ctx.clearRect(0, 0, w, h);
    this.px += (this.tx - this.px) * .05;
    this.py += (this.ty - this.py) * .05;
    const active = Math.round(this.flakes.length * Math.min(1, this.density));
    for (let i = 0; i < active; i++) {
      const f = this.flakes[i];
      if (!this.still) {
        f.y += f.v * (this.density > 1 ? 1.15 : 1);
        f.x += Math.sin(t / 1000 * f.sw + f.ph) * .3 * (f.layer + 1) * .5;
        if (f.y > h + 8) Object.assign(f, this.make(false));
        if (f.x > w + 10) f.x = -10; else if (f.x < -10) f.x = w + 10;
      }
      const k = [6, 14, 26][f.layer];
      const x = f.x + this.px * k, y = f.y + this.py * k * .6;
      if (this.mode === 'hearts' && f.layer > 0) {
        const s = this.hearts[f.kind], sz = f.r * 5;
        ctx.globalAlpha = .9;
        ctx.drawImage(s, x - sz / 2, y - sz / 2, sz, sz);
      } else {
        ctx.globalAlpha = f.a;
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(x, y, f.r, 0, 6.283); ctx.fill();
      }
    }
    // гуще: добавочные хлопья поверх (для голосового)
    ctx.globalAlpha = 1;
  }
}

/* ---------- Эффекты ---------- */
export class FX {
  constructor(canvas, { max }) {
    this.c = canvas; this.max = max; this.p = []; this.flashes = [];
    this.resize();
  }
  resize() { Object.assign(this, fit(this.c, 2)); }
  room(n) { return Math.max(0, Math.min(n, this.max - this.p.length)); }
  add(o) { this.p.push(Object.assign({ life: 1, decay: .012, g: .15, drag: .99, rot: 0, vr: 0 }, o)); }

  confetti(x, y, n = 60, power = 9) {
    n = this.room(n);
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI, 0) + rand(-.3, .3), s = rand(power * .45, power);
      this.add({ t: 'conf', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, w: rand(5, 9), h: rand(8, 14),
        c: COLORS[i % COLORS.length], rot: rand(0, 6), vr: rand(-.3, .3), g: .22, drag: .975, decay: rand(.006, .011) });
    }
  }
  rain(n = 60, kind = 'conf') {
    n = this.room(n);
    for (let i = 0; i < n; i++) {
      this.add({ t: kind, x: rand(0, this.w), y: rand(-this.h * .5, -10), vx: rand(-1, 1), vy: rand(1, 4),
        w: rand(5, 9), h: rand(8, 14), r: rand(7, 12), c: kind === 'coin' ? '#FFC94A' : COLORS[i % COLORS.length],
        rot: rand(0, 6), vr: rand(-.2, .2), g: .12, drag: .985, decay: .004 });
    }
  }
  sparkle(x, y, n = 12, color = '#FFC94A', spread = 3) {
    n = this.room(n);
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.283), s = rand(.5, spread);
      this.add({ t: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: rand(1.2, 2.6), c: color, g: .02, drag: .95, decay: rand(.02, .04) });
    }
  }
  stars(x, y, n = 10) {
    n = this.room(n);
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI, 0), s = rand(3, 8);
      this.add({ t: 'star', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: rand(5, 9), c: '#FFC94A', g: .18, drag: .98, vr: rand(-.2, .2), decay: .01 });
    }
  }
  snowPuff(x, y, w, n = 20) {
    n = this.room(n);
    for (let i = 0; i < n; i++) {
      this.add({ t: 'spark', x: x + rand(0, w), y: y + rand(0, 40), vx: rand(-.6, .6), vy: rand(.5, 2), r: rand(1.5, 3), c: '#ffffff', g: .06, drag: .99, decay: .012 });
    }
  }
  flash(x, y, r = 160) { this.flashes.push({ x, y, r, life: 1 }); }
  firework(x, y) {
    const c = COLORS[Math.floor(rand(0, COLORS.length))];
    const n = this.room(isPhone() ? 22 : 46);
    for (let i = 0; i < n; i++) {
      const a = i / n * 6.283, s = rand(2.5, 5.5);
      this.add({ t: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: rand(1.6, 2.8), c, g: .05, drag: .965, decay: rand(.012, .02) });
    }
    this.flash(x, y, 120);
  }
  fireworks(ms = 4200) {
    const end = performance.now() + ms;
    const go = () => {
      if (performance.now() > end) return;
      this.firework(rand(this.w * .15, this.w * .85), rand(this.h * .12, this.h * .45));
      setTimeout(go, rand(280, 560));
    };
    go();
  }
  trail(x, y) {
    if (this.p.length > this.max * .8) return;
    this.add({ t: 'spark', x, y, vx: rand(-.4, .4), vy: rand(-.2, .6), r: rand(1, 2.2), c: Math.random() < .5 ? '#FFC94A' : '#fff', g: .02, drag: .96, decay: .035 });
  }
  arc(from, to, onDone, el) {
    // подарок по дуге (DOM-элемент), из мешка к центру
    if (!el) return onDone && onDone();
    const t0 = performance.now(), dur = 900;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur);
      const x = from.x + (to.x - from.x) * k;
      const y = from.y + (to.y - from.y) * k - Math.sin(k * Math.PI) * 180;
      el.style.transform = `translate(${x}px, ${y}px) rotate(${k * 540}deg) scale(${.6 + k * .6})`;
      if (k < 1) requestAnimationFrame(step); else { el.remove(); onDone && onDone(); }
    };
    requestAnimationFrame(step);
  }
  get busy() { return this.p.length > 0 || this.flashes.length > 0; }
  frame() {
    const { ctx, w, h } = this;
    ctx.clearRect(0, 0, w, h);
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      g.addColorStop(0, `rgba(255,240,190,${.75 * f.life})`);
      g.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = g; ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill();
      f.life -= .05;
      if (f.life <= 0) this.flashes.splice(i, 1);
    }
    for (let i = this.p.length - 1; i >= 0; i--) {
      const p = this.p[i];
      p.vx *= p.drag; p.vy = p.vy * p.drag + p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0 || p.y > h + 40) { this.p.splice(i, 1); continue; }
      ctx.globalAlpha = Math.min(1, p.life * 1.6);
      ctx.fillStyle = p.c;
      if (p.t === 'conf') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(p.rot * 2.3));
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      } else if (p.t === 'coin') {
        ctx.save(); ctx.translate(p.x, p.y);
        ctx.scale(Math.abs(Math.cos(p.rot * 2)) + .15, 1);
        ctx.beginPath(); ctx.arc(0, 0, p.r, 0, 6.283); ctx.fill();
        ctx.strokeStyle = '#c98e12'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = '#fff3c4'; ctx.fillRect(-1.5, -p.r * .5, 3, p.r); ctx.restore();
      } else if (p.t === 'star') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const rr = k % 2 ? p.r * .45 : p.r, a = k * Math.PI / 5 - Math.PI / 2;
          ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath(); ctx.fill(); ctx.restore();
      } else {
        ctx.shadowColor = p.c; ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
    ctx.globalAlpha = 1;
  }
}

export { isPhone };
