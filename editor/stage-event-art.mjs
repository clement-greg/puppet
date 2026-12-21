// Stage events drawn over the stage: explosions, bursts of confetti, fireworks, hearts and sparkles, speed lines, a cracked screen, an ink splat,
// paparazzi flashes, a rewinding tape and a time card; and the sounds some make. Everything is worked out from how far into its event it is (at,
// seconds; u, 0 to 1) and seeded by the event's id, so scrubbing the timeline shows the same frame every time.

import { seeded } from './util.mjs';
import { EASES } from '../shared/catalog.mjs';
import { FW_RISE, hex2, papPops, ramp } from './animation.mjs';
import { DRAW_MORE } from './stage-event-art-more.mjs';

export const TAU = Math.PI * 2;
export const rgba = (c, a) => { const [r, g, b] = hex2(c); return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`; };
export const mix = (c, d, e) => { const A = hex2(c), B = hex2(d); return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * e).toString(16).padStart(2, '0')).join(''); };
const CONFETTI = ['#ff4f6d', '#ffc93c', '#3cc8ff', '#7d5cff', '#3ddc84', '#ff8a3d', '#ffffff'];
/** n things made by make(r) from the event's own random numbers (the same every frame). */
export const many = (ev, salt, n, make) => { const r = seeded(salt + ev.id); return Array.from({ length: n }, (_, i) => make(r, i)); };
/** Where something thrown at v0 (px/s) ends up after t s with drag k (per second) and a steady pull g (px/s, the speed it settles to). */
export const fly = (v0, t, k, g = 0) => (v0 * (1 - Math.exp(-k * t))) / k + g * (t - (1 - Math.exp(-k * t)) / k);

function heart(ctx, s) {
  ctx.beginPath(); ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(-s * 1.1, -s * 0.35, -s * 0.5, -s * 1.05, 0, -s * 0.45);
  ctx.bezierCurveTo(s * 0.5, -s * 1.05, s * 1.1, -s * 0.35, 0, s * 0.35); ctx.fill();
}
export function star4(ctx, s) {
  const q = s * 0.18;
  ctx.beginPath(); ctx.moveTo(0, -s); ctx.quadraticCurveTo(q, -q, s, 0); ctx.quadraticCurveTo(q, q, 0, s); ctx.quadraticCurveTo(-q, q, -s, 0); ctx.quadraticCurveTo(-q, -q, 0, -s); ctx.fill();
}

const DRAW = {
  explosion(ctx, { ev, at, u }, w, h, k) {
    const cx = (ev.x / 100) * w, cy = (ev.y / 100) * h, S = (ev.size / 100) * w;
    // smoke: puffs pushed out of the blast, then rising and spreading, dark and fading
    const puffs = many(ev, 'smoke', 16, (r) => ({ a: r() * TAU, v: 0.4 + r() * 0.6, s: 0.25 + r() * 0.25, rise: 0.15 + r() * 0.25, g: 40 + r() * 40 }));
    for (const p of puffs) {
      const d = fly(p.v * S * 2.2, at, 2.4), x = cx + Math.cos(p.a) * d, y = cy + Math.sin(p.a) * d * 0.6 - p.rise * S * at, R = S * p.s * (0.6 + 1.4 * EASES.out(ramp(u, 0, 0.8)));
      const a = 0.75 * ramp(at, 0.05, 0.3) * (1 - ramp(u, 0.45, 1));
      if (a < 0.01) continue;
      const g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, `rgba(${p.g + 20}, ${p.g + 14}, ${p.g + 10}, ${a.toFixed(3)})`); g.addColorStop(1, `rgba(${p.g}, ${p.g}, ${p.g}, 0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
    }
    // a ring of pushed air
    if (at < 0.4) { ctx.strokeStyle = `rgba(255, 255, 255, ${(0.55 * (1 - at / 0.4)).toFixed(3)})`; ctx.lineWidth = Math.max(1, 6 * k * (1 - at / 0.4)); ctx.beginPath(); ctx.arc(cx, cy, S * 1.4 * EASES.out(at / 0.4), 0, TAU); ctx.stroke(); }
    // the fireball: lumps of flame swelling out fast, white hot in the middle, burning away to dark red
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const grow = EASES.out(ramp(at, 0, 0.3)), fade = 1 - ramp(u, 0.08, 0.45), hot = 1 - ramp(u, 0.02, 0.25);
    if (fade > 0) for (const b of many(ev, 'fire', 11, (r) => ({ a: r() * TAU, d: r() * 0.45, s: 0.35 + r() * 0.4 }))) {
      const x = cx + Math.cos(b.a) * b.d * S * grow, y = cy + Math.sin(b.a) * b.d * S * grow * 0.8 - 0.1 * S * at, R = S * b.s * (0.3 + 0.7 * grow);
      const g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, rgba(mix(ev.color, '#fffae0', 0.4 + 0.6 * hot), fade)); g.addColorStop(0.3, rgba(mix(ev.color, '#ffe08a', 0.4 * hot), (0.6 + 0.35 * hot) * fade)); g.addColorStop(0.7, rgba(mix(ev.color, '#6a0a00', 0.4), 0.6 * fade)); g.addColorStop(1, rgba(ev.color, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
    }
    // sparks streaking out
    for (const p of many(ev, 'spark', 26, (r) => ({ a: r() * TAU, v: 0.8 + r() * 1.4 }))) {
      const d = fly(p.v * S * 3, at, 3), d0 = fly(p.v * S * 3, Math.max(0, at - 0.05), 3), a = 1 - ramp(u, 0.1, 0.5);
      if (a <= 0) break;
      ctx.strokeStyle = `rgba(255, 220, 150, ${a.toFixed(3)})`; ctx.lineWidth = Math.max(1, 2 * k);
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(p.a) * d0, cy + Math.sin(p.a) * d0 + 180 * k * at * at); ctx.lineTo(cx + Math.cos(p.a) * d, cy + Math.sin(p.a) * d + 180 * k * at * at); ctx.stroke();
    }
    ctx.restore();
    // bits flying out and falling
    for (const p of many(ev, 'debris', 22, (r) => ({ a: -Math.PI * (0.05 + 0.9 * r()), v: 0.6 + r() * 1.2, s: 3 + r() * 7, spin: (r() - 0.5) * 18, sh: 0.15 + 0.2 * r() }))) {
      const x = cx + Math.cos(p.a) * fly(p.v * S * 2.6, at, 1.2), y = cy + Math.sin(p.a) * fly(p.v * S * 2.6, at, 1.2) + 0.5 * 1500 * k * at * at, a = 1 - ramp(u, 0.7, 1);
      if (y > h + 40 || a <= 0) continue;
      ctx.save(); ctx.translate(x, y); ctx.rotate(p.spin * at); ctx.globalAlpha = a;
      ctx.fillStyle = `rgb(${Math.round(255 * p.sh)}, ${Math.round(220 * p.sh)}, ${Math.round(200 * p.sh)})`; ctx.fillRect(-p.s * k, -p.s * k * 0.6, p.s * 2 * k, p.s * 1.2 * k); ctx.restore();
    }
  },
  cannon(ctx, { ev, at, u }, w, h, k) {
    const sides = ev.side < 0 ? [-1] : ev.side > 0 ? [1] : [-1, 1], n = Math.round(30 + 170 * (ev.amount / 100)), fade = 1 - ramp(u, 0.85, 1);
    for (const side of sides) for (const p of many(ev, 'cannon' + side, n, (r) => ({ t0: r() * 0.25, ang: (0.18 + 0.3 * r()) * Math.PI, v: 0.75 + 0.55 * r(), s: 3 + r() * 4, c: CONFETTI[(r() * CONFETTI.length) | 0], ph: r() * TAU, fl: 4 + r() * 7, sw: 1 + r() * 2, spin: (r() - 0.5) * 9 }))) {
      const t = at - p.t0;
      if (t < 0) continue;
      const v = p.v * h * 2.6, vx = -side * Math.cos(p.ang) * v, vy = -Math.sin(p.ang) * v;
      const x = (side < 0 ? 0 : w) + fly(vx, t, 2.6) + Math.sin(t * p.sw + p.ph) * 16 * k * Math.min(1, t), y = h + fly(vy, t, 2.6, 0.1 * h);
      if (y > h + 20 || x < -20 || x > w + 20) continue;
      const s = p.s * k * 1.3;
      ctx.save(); ctx.translate(x, y); ctx.rotate(p.ph + t * p.spin); ctx.scale(1, Math.cos(t * p.fl + p.ph)); ctx.globalAlpha = fade;
      ctx.fillStyle = p.c; ctx.fillRect(-s * 0.6, -s, s * 1.2, s * 2); ctx.restore();
    }
    if (at < 0.25) for (const side of sides) { // (a puff at the mouth of each cannon)
      const x = side < 0 ? 0 : w, g = ctx.createRadialGradient(x, h, 0, x, h, 120 * k);
      g.addColorStop(0, `rgba(255, 255, 255, ${(0.7 * (1 - at / 0.25)).toFixed(3)})`); g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, h, 120 * k, 0, TAU); ctx.fill();
    }
  },
  fireworks(ctx, { ev, at }, w, h, k) {
    const cx = (ev.x / 100) * w, cy = (ev.y / 100) * h, S = (ev.size / 100) * w;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    if (at < FW_RISE) { // the rocket climbing, with a fizzing tail
      const e = EASES.out(at / FW_RISE), x0 = cx + (w * 0.5 - cx) * 0.15, y = h + (cy - h) * e, x = x0 + (cx - x0) * e;
      const g = ctx.createLinearGradient(x, y, x, y + 90 * k);
      g.addColorStop(0, 'rgba(255, 240, 200, .95)'); g.addColorStop(1, 'rgba(255, 180, 90, 0)');
      ctx.strokeStyle = g; ctx.lineWidth = Math.max(2, 5 * k); ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (x0 - cx) * 0.05, y + 90 * k); ctx.stroke();
      const hg = ctx.createRadialGradient(x, y, 0, x, y, 16 * k + 4); hg.addColorStop(0, 'rgba(255, 245, 210, 1)'); hg.addColorStop(1, 'rgba(255, 200, 120, 0)'); ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(x, y, 16 * k + 4, 0, TAU); ctx.fill();
      ctx.restore(); return;
    }
    const t = at - FW_RISE, life = Math.max(0.3, ev.dur - FW_RISE), cols = [ev.color, mix(ev.color, '#ffffff', 0.5), mix(ev.color, '#ff7a2a', 0.35)];
    if (t < 0.15) { const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, S * 0.4); g.addColorStop(0, `rgba(255, 255, 255, ${(1 - t / 0.15).toFixed(3)})`); g.addColorStop(1, 'rgba(255, 255, 255, 0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, S * 0.4, 0, TAU); ctx.fill(); }
    const pos = (p, tt) => { const d = fly(p.v * S * 3.2, tt, 3.2); return [cx + Math.cos(p.a) * d, cy + Math.sin(p.a) * d + 0.5 * 260 * k * tt * tt]; };
    for (const p of many(ev, 'fw', 90, (r, i) => ({ a: (i / 90) * TAU + r() * 0.1, v: 0.85 + 0.15 * r(), c: cols[(r() * 3) | 0], tw: 10 + r() * 20, ph: r() * TAU }))) {
      const a = (1 - ramp(t, life * 0.35, life)) * (t > life * 0.55 ? 0.55 + 0.45 * Math.sin(t * p.tw + p.ph) : 1);
      if (a <= 0.01) continue;
      const [x, y] = pos(p, t), [x0, y0] = pos(p, Math.max(0, t - 0.12));
      const g = ctx.createLinearGradient(x, y, x0, y0);
      g.addColorStop(0, rgba(p.c, a)); g.addColorStop(1, rgba(p.c, 0));
      ctx.strokeStyle = g; ctx.lineWidth = Math.max(1.4, 3.4 * k); ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x0, y0); ctx.stroke();
      ctx.fillStyle = rgba('#ffffff', a * 0.9); ctx.beginPath(); ctx.arc(x, y, Math.max(0.8, 1.6 * k), 0, TAU); ctx.fill();
    }
    ctx.restore();
  },
  hearts(ctx, { ev, at, u }, w, h, k) {
    const cx = (ev.x / 100) * w, cy = (ev.y / 100) * h, n = Math.round(5 + 30 * (ev.amount / 100));
    for (const p of many(ev, 'hearts', n, (r) => ({ t0: r() * 0.35 * ev.dur, a: -Math.PI * (0.1 + 0.8 * r()), v: 0.5 + r(), s: 0.6 + 0.8 * r(), wb: 2 + r() * 3, ph: r() * TAU, sh: (r() - 0.5) * 0.4 }))) {
      const t = at - p.t0, life = ev.dur - p.t0;
      if (t < 0) continue;
      const lu = t / life, pop = t < 0.25 ? EASES.out(t / 0.25) * (1 + 0.25 * Math.sin(Math.PI * (t / 0.25))) : 1;
      const x = cx + Math.cos(p.a) * fly(p.v * 700 * k, t, 3) + Math.sin(t * p.wb + p.ph) * 16 * k, y = cy + Math.sin(p.a) * fly(p.v * 700 * k, t, 3) - 110 * k * t;
      const a = 1 - ramp(lu, 0.6, 1), s = 30 * k * p.s * pop;
      if (a <= 0) continue;
      ctx.save(); ctx.translate(x, y); ctx.rotate(0.25 * Math.sin(t * p.wb * 0.7 + p.ph)); ctx.globalAlpha = a;
      ctx.fillStyle = p.sh > 0 ? mix(ev.color, '#ffffff', p.sh) : mix(ev.color, '#7a0020', -p.sh); heart(ctx, s);
      ctx.fillStyle = 'rgba(255, 255, 255, .45)'; ctx.beginPath(); ctx.ellipse(-s * 0.4, -s * 0.45, s * 0.16, s * 0.1, -0.6, 0, TAU); ctx.fill();
      ctx.restore();
    }
  },
  sparkles(ctx, { ev, at, u }, w, h, k) {
    const cx = (ev.x / 100) * w, cy = (ev.y / 100) * h, S = (ev.size / 100) * w, n = Math.round(10 + 60 * (ev.amount / 100));
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const p of many(ev, 'spk', n, (r) => ({ t0: r() * 0.2 * ev.dur, a: r() * TAU, v: 0.25 + r() * 0.85, s: 0.5 + r(), tw: 8 + r() * 14, ph: r() * TAU, spin: (r() - 0.5) * 4, wh: r() < 0.35 }))) {
      const t = at - p.t0;
      if (t < 0) continue;
      const lu = t / (ev.dur - p.t0), d = fly(p.v * S * 3, t, 3), x = cx + Math.cos(p.a) * d, y = cy + Math.sin(p.a) * d + 30 * k * t * t;
      const a = (1 - ramp(lu, 0.4, 1)) * (0.5 + 0.5 * Math.sin(t * p.tw + p.ph)) * Math.min(1, t * 20), s = 16 * k * p.s * (1 - 0.6 * lu);
      if (a < 0.02) continue;
      ctx.save(); ctx.translate(x, y); ctx.rotate(p.spin * t);
      ctx.fillStyle = rgba(p.wh ? '#ffffff' : ev.color, a); star4(ctx, s);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 1.4); g.addColorStop(0, rgba(ev.color, a * 0.5)); g.addColorStop(1, rgba(ev.color, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, s * 1.4, 0, TAU); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  },
  speedlines(ctx, { ev, at, u }, w, h, k) {
    const cx = (ev.x / 100) * w, cy = (ev.y / 100) * h, env = EASES.out(ramp(u, 0, 0.12)) * (1 - EASES.inout(ramp(u, 0.75, 1)));
    if (env <= 0) return;
    const fr = Math.floor(at * 12), r = seeded('sl' + ev.id + ':' + fr), n = Math.round(30 + 130 * (ev.amount / 100)), far = Math.hypot(w, h), clear = Math.min(w, h) * 0.26;
    ctx.fillStyle = rgba(ev.color, 0.85 * env);
    for (let i = 0; i < n; i++) { // (thin wedges from beyond the edges in towards the spot, stopping short of it; drawn afresh a dozen times a second)
      const a = (i / n) * TAU + (r() - 0.5) * (TAU / n), r0 = clear * (0.8 + r() * 0.9), wd = (0.004 + r() * 0.012) * TAU / 2;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a - wd) * far, cy + Math.sin(a - wd) * far); ctx.lineTo(cx + Math.cos(a + wd) * far, cy + Math.sin(a + wd) * far); ctx.closePath(); ctx.fill();
    }
  },
  crack(ctx, { ev, at, u }, w, h, k) {
    const cx = (ev.x / 100) * w, cy = (ev.y / 100) * h, S = (ev.size / 100) * w, grow = EASES.out(ramp(at, 0, 0.12)), a = 1 - ramp(u, 0.7, 1);
    if (a <= 0) return;
    const r = seeded('crack' + ev.id), n = 9 + ((r() * 6) | 0), arms = [];
    for (let i = 0; i < n; i++) { // jagged arms out from the hit
      let ang = (i / n) * TAU + (r() - 0.5) * 0.5, x = cx, y = cy;
      const len = S * (0.45 + 0.55 * r()), steps = 9, pts = [[x, y]];
      for (let j = 0; j < steps; j++) { ang += (r() - 0.5) * 0.5; const sl = (len / steps) * (0.6 + 0.8 * r()); x += Math.cos(ang) * sl; y += Math.sin(ang) * sl; pts.push([x, y]); }
      arms.push(pts);
    }
    const lines = [];
    for (const pts of arms) lines.push(pts.slice(0, Math.max(2, Math.ceil(pts.length * grow))));
    for (const ring of [0.25, 0.5, 0.75]) for (let i = 0; i < n; i++) { // and rings between neighbouring arms, like a spider's web (some missing)
      if (r() < 0.3 || grow < ring + 0.2) continue;
      const A = arms[i], B = arms[(i + 1) % n], j = Math.round(ring * (A.length - 1) + (r() - 0.5) * 2), q = Math.max(1, Math.min(A.length - 1, j)), q2 = Math.max(1, Math.min(B.length - 1, j + ((r() * 3) | 0) - 1));
      const m = [(A[q][0] + B[q2][0]) / 2 + (r() - 0.5) * 10 * k, (A[q][1] + B[q2][1]) / 2 + (r() - 0.5) * 10 * k];
      lines.push([A[q], m, B[q2]]);
    }
    for (let i = 0; i < 14; i++) { const ang = r() * TAU, l = S * 0.06 * r(); lines.push([[cx, cy], [cx + Math.cos(ang) * l, cy + Math.sin(ang) * l]]); }
    const path = () => { ctx.beginPath(); for (const pts of lines) { ctx.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]); } };
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    path(); ctx.strokeStyle = `rgba(0, 0, 0, ${(0.45 * a).toFixed(3)})`; ctx.lineWidth = Math.max(1.5, 3 * k); ctx.stroke();
    ctx.save(); ctx.translate(-1, -1); path(); ctx.strokeStyle = `rgba(255, 255, 255, ${(0.9 * a).toFixed(3)})`; ctx.lineWidth = Math.max(0.8, 1.3 * k); ctx.stroke(); ctx.restore();
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, S * 0.08); g.addColorStop(0, `rgba(255, 255, 255, ${(0.7 * a).toFixed(3)})`); g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, S * 0.08, 0, TAU); ctx.fill();
  },
  splat(ctx, { ev, at, u }, w, h, k) {
    const S = (ev.size / 100) * w, slide = 0.06 * h * EASES.in(ramp(u, 0.2, 1)), cx = (ev.x / 100) * w, cy = (ev.y / 100) * h + slide, a = 1 - ramp(u, 0.65, 1);
    const pop = at < 0.1 ? EASES.out(at / 0.1) * (1 + 0.15 * Math.sin(Math.PI * at / 0.1)) : 1, R = S * 0.3 * pop;
    if (a <= 0 || R <= 0) return;
    const r = seeded('splat' + ev.id), N = 28, bumps = Array.from({ length: N }, () => 0.75 + 0.5 * r()), spikes = new Set(Array.from({ length: 6 }, () => (r() * N) | 0));
    ctx.fillStyle = rgba(ev.color, 0.95 * a);
    ctx.beginPath(); // a lumpy blob, with a few long splashes out of it
    for (let i = 0; i <= N; i++) {
      const j = i % N, ang = (j / N) * TAU, rr = R * bumps[j] * (spikes.has(j) ? 1.5 : 1), x = cx + Math.cos(ang) * rr, y = cy + Math.sin(ang) * rr;
      if (i === 0) ctx.moveTo(x, y); else { const pa = ((j - 0.5) / N) * TAU, pr = R * (bumps[(j + N - 1) % N] + bumps[j]) * 0.42; ctx.quadraticCurveTo(cx + Math.cos(pa) * pr, cy + Math.sin(pa) * pr, x, y); }
    }
    ctx.fill();
    for (let i = 0; i < 12; i++) { const ang = r() * TAU, d = R * (1.2 + r() * 1.1) * pop, s = R * (0.04 + 0.12 * r()); ctx.beginPath(); ctx.arc(cx + Math.cos(ang) * d, cy + Math.sin(ang) * d, s, 0, TAU); ctx.fill(); }
    for (let i = 0; i < 6; i++) { // drips running down
      const x = cx + (r() - 0.5) * R * 1.5, top = cy + R * (0.3 + 0.4 * r()), len = R * (0.4 + 1.6 * r()) * EASES.out(ramp(at, 0.15, 0.15 + 1.4 * (0.5 + r()))), wd = R * (0.06 + 0.06 * r());
      if (len < 1) continue;
      ctx.fillRect(x - wd / 2, top - wd, wd, len + wd); ctx.beginPath(); ctx.arc(x, top + len, wd * 0.8, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.25 * a).toFixed(3)})`; ctx.beginPath(); ctx.ellipse(cx - R * 0.35, cy - R * 0.35, R * 0.22, R * 0.1, -0.7, 0, TAU); ctx.fill();
  },
  paparazzi(ctx, { ev, at }, w, h, k) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const q of papPops(ev)) {
      const d = at - q.t;
      if (d < 0 || d > 0.18) continue;
      const a = (1 - d / 0.18) ** 1.5, x = q.x * w, y = q.y * h, R = 160 * k * q.s;
      const g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, `rgba(255, 255, 255, ${a.toFixed(3)})`); g.addColorStop(0.25, `rgba(235, 245, 255, ${(0.7 * a).toFixed(3)})`); g.addColorStop(1, 'rgba(220, 235, 255, 0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.8 * a).toFixed(3)})`; ctx.lineWidth = Math.max(1, 2 * k); ctx.beginPath(); // (a starburst of rays)
      for (let i = 0; i < 4; i++) { const ang = (i / 4) * TAU + 0.4, L = R * 1.6; ctx.moveTo(x - Math.cos(ang) * L, y - Math.sin(ang) * L); ctx.lineTo(x + Math.cos(ang) * L, y + Math.sin(ang) * L); }
      ctx.stroke();
    }
    ctx.restore();
  },
  rewind(ctx, { ev, at, u }, w, h, k) {
    const s = (ev.strength / 100) * ramp(u, 0, 0.08) * (1 - ramp(u, 0.9, 1)), fr = Math.floor(at * 24), r = seeded('vhs' + ev.id + ':' + fr);
    if (s <= 0) return;
    const lh = Math.max(2, 4 * k); // scanlines
    ctx.fillStyle = `rgba(0, 0, 0, ${(0.22 * s).toFixed(3)})`;
    for (let y = 0; y < h; y += lh) ctx.fillRect(0, y, w, lh / 2);
    for (let b = 0; b < 3; b++) { // tracking bands racing up the picture, full of static
      const bh = h * (0.03 + 0.05 * ((b * 7 + 3) % 5) / 5), y = (((h - at * h * (1.2 + 0.5 * b) + b * h * 0.37) % (h + bh)) + h + bh) % (h + bh) - bh;
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.12 * s).toFixed(3)})`; ctx.fillRect(0, y, w, bh);
      for (let i = 0; i < 70; i++) { ctx.fillStyle = `rgba(255, 255, 255, ${(0.6 * s * r()).toFixed(3)})`; ctx.fillRect(r() * w, y + r() * bh, (4 + r() * 30) * k, Math.max(1, 1.5 * k)); }
    }
    const bb = h * 0.06; // the ragged bottom edge of a worn tape
    ctx.fillStyle = `rgba(20, 20, 30, ${(0.6 * s).toFixed(3)})`; ctx.fillRect(0, h - bb, w, bb);
    for (let i = 0; i < 40; i++) { ctx.fillStyle = `rgba(255, 255, 255, ${(0.5 * s * r()).toFixed(3)})`; ctx.fillRect(r() * w, h - bb + r() * bb, (6 + r() * 40) * k, Math.max(1, 2 * k)); }
    if (Math.floor(at * 2.5) % 2 === 0) { // ◀◀ blinking in the corner
      const fs = Math.max(12, 46 * k);
      ctx.font = `bold ${fs.toFixed(0)}px "Courier New", monospace`; ctx.textBaseline = 'top';
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.5 * s).toFixed(3)})`; ctx.fillText('◀◀ REW', 42 * k + 2, 36 * k + 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.95 * Math.min(1, s * 1.4)).toFixed(3)})`; ctx.fillText('◀◀ REW', 42 * k, 36 * k);
    }
  },
};
/** Draw the parts of the events that are drawn ([{ ev, at, u }]) on ctx, a w × h stage (cleared first). */
export function drawEventArt(ctx, parts, w, h) {
  const k = w / 1000;
  for (const p of parts) { const d = DRAW[p.ev.type] || DRAW_MORE[p.ev.type]; if (d) { ctx.save(); d(ctx, p, w, h, k); ctx.restore(); } }
}
/** A time card over the stage: card = { text, color, ink, a } or null. el: its element (made by the caller). */
export function drawCard(el, card, w) {
  if (!card || card.a <= 0.003) { el.style.opacity = '0'; return; }
  if (el.textContent !== card.text) el.textContent = card.text;
  Object.assign(el.style, { opacity: card.a.toFixed(3), background: card.color, color: card.ink, fontSize: `${(w * 0.06).toFixed(1)}px` });
}

// ---- sounds, made on the fly (no files): a boom, a record scratch, camera shutters ----
export function noiseBuf(ctx, dur, color = 0.985) {
  const len = Math.ceil(ctx.sampleRate * dur), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < len; i++) { b = color * b + (1 - color) * 10 * (Math.random() * 2 - 1); d[i] = color ? b : Math.random() * 2 - 1; }
  return buf;
}
/** A boom: a thump and a roar of low noise dying away. */
export function boomSound(ctx, t0, strength = 0.8) {
  const v = 0.9 * strength, src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf(ctx, 2.6, 0.97); lp.type = 'lowpass'; lp.frequency.setValueAtTime(2200, t0); lp.frequency.exponentialRampToValueAtTime(90, t0 + 1.4);
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.5);
  src.connect(lp).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + 2.6);
  const o = ctx.createOscillator(), og = ctx.createGain(); // (the thump)
  o.frequency.setValueAtTime(110, t0); o.frequency.exponentialRampToValueAtTime(32, t0 + 0.5);
  og.gain.setValueAtTime(v, t0); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
  o.connect(og).connect(ctx.destination); o.start(t0); o.stop(t0 + 0.65);
}
/** A record scratch: noise through a band-pass whose pitch is dragged back and forth. */
export function scratchSound(ctx, t0) {
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf(ctx, 0.6, 0); bp.type = 'bandpass'; bp.Q.value = 6;
  bp.frequency.setValueAtTime(900, t0); bp.frequency.exponentialRampToValueAtTime(3400, t0 + 0.12); bp.frequency.exponentialRampToValueAtTime(500, t0 + 0.3); bp.frequency.exponentialRampToValueAtTime(2200, t0 + 0.42);
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.7, t0 + 0.02); g.gain.setValueAtTime(0.7, t0 + 0.38); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.55);
  src.connect(bp).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + 0.6);
}
/** A camera shutter: two quick clicks. */
export function clickSound(ctx, t0, v = 0.35) {
  for (const [dt, f] of [[0, 3200], [0.045, 2400]]) {
    const src = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain(), t = t0 + dt;
    src.buffer = noiseBuf(ctx, 0.04, 0); hp.type = 'highpass'; hp.frequency.value = f;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    src.connect(hp).connect(g).connect(ctx.destination); src.start(t); src.stop(t + 0.04);
  }
}
