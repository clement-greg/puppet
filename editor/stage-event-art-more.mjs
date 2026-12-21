// More stage events drawn over the stage (a second round, kept apart from stage-event-art.mjs so neither file grows too long): dust from an
// earthquake or a ground pound, a shockwave, a comic burst, falling money, balloons, a shooting star, a rainbow, a gust of wind, a film leader's
// countdown, a TV switching off, glory rays and a typed caption; and their sounds. As there, everything is worked out from how far into its event it
// is (at, seconds; u, 0 to 1) and seeded by the event's id, so scrubbing the timeline shows the same frame every time.

import { seeded } from './util.mjs';
import { EASES } from '../shared/catalog.mjs';
import { ramp, tvOff } from './animation.mjs';
import { TAU, fly, many, mix, noiseBuf, rgba, star4 } from './stage-event-art.mjs';

const BALLOONS = ['#ff3b5c', '#ffc531', '#3ab4ff', '#8a5bff', '#36d07a', '#ff7d2e', '#ff6fc8'];
const RAINBOW = ['#ff3b30', '#ff9500', '#ffd60a', '#34c759', '#0a84ff', '#5856d6', '#af52de'];
/** Words for a caption: how many letters a second it types, and how long it waits before the first. */
export const CAP_CPS = 16, CAP_WAIT = 0.15;
/** The fade in and out of a slow event: up over the first lo of it, down over the last 1 - hi. */
const env = (u, lo, hi) => EASES.inout(ramp(u, 0, lo)) * (1 - EASES.inout(ramp(u, hi, 1)));

export const DRAW_MORE = {
  earthquake(ctx, { ev, at, u }, w, h, k) {
    const n = Math.round(90 * (ev.amount / 100)), fade = 1 - ramp(u, 0.85, 1);
    if (!n || fade <= 0) return;
    for (const p of many(ev, 'eq', n, (r) => ({ x: r(), t0: r() * ev.dur * 0.75, v: 0.6 + 0.8 * r(), s: 1.5 + r() * 3.5, dust: r() < 0.45, sh: 0.35 + 0.35 * r(), ph: r() * TAU, spin: (r() - 0.5) * 12 }))) {
      const t = at - p.t0;
      if (t < 0) continue;
      if (p.dust) { // a stream of dust trickling down and spreading
        const x = p.x * w + Math.sin(t * 2 + p.ph) * 10 * k, y = -10 * k + (140 * t + 90 * t * t) * p.v * k, R = (10 + 30 * t) * k * (p.s / 3), a = 0.35 * fade * (1 - ramp(t, 0.4, 1.8));
        if (a <= 0.01 || y - R > h) continue;
        const g = ctx.createRadialGradient(x, y, 0, x, y, R);
        g.addColorStop(0, `rgba(205, 190, 165, ${a.toFixed(3)})`); g.addColorStop(1, 'rgba(205, 190, 165, 0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
      } else { // bits of grit dropping fast
        const x = p.x * w, y = -10 * k + 0.5 * 1800 * k * t * t * p.v, s = p.s * k;
        if (y > h + 10) continue;
        ctx.save(); ctx.translate(x, y); ctx.rotate(p.spin * t); ctx.globalAlpha = fade;
        ctx.fillStyle = `rgb(${Math.round(200 * p.sh)}, ${Math.round(180 * p.sh)}, ${Math.round(150 * p.sh)})`; ctx.fillRect(-s, -s * 0.7, s * 2, s * 1.4); ctx.restore();
      }
    }
  },
  stomp(ctx, { ev, at, u }, w, h, k) {
    const s = ev.strength / 100, fade = 1 - ramp(u, 0.35, 1);
    if (fade <= 0) return;
    for (const p of many(ev, 'stomp', 18, (r) => ({ x: r(), v: 0.3 + 0.7 * r(), s: 0.5 + 0.8 * r(), dl: r() * 0.08 }))) {
      const t = at - 0.04 - p.dl;
      if (t < 0) continue;
      const dir = p.x < 0.5 ? -1 : 1, x = p.x * w + dir * fly(p.v * 500 * k * s, t, 3), y = h - 10 * k - fly(p.v * 120 * k, t, 2.5);
      const R = k * (30 + 70 * p.s) * (0.4 + 0.6 * EASES.out(ramp(t, 0, 0.5))) * (0.6 + 0.4 * s), a = 0.7 * s * fade * ramp(t, 0, 0.05);
      const g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, rgba(ev.color, a)); g.addColorStop(0.6, rgba(ev.color, a * 0.5)); g.addColorStop(1, rgba(ev.color, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
    }
  },
  shockwave(ctx, { ev, at, u }, w, h, k) {
    const cx = (ev.x / 100) * w, cy = (ev.y / 100) * h, S = (ev.size / 100) * w, s = ev.strength / 100, R = S * EASES.out(u), a = s * (1 - u) ** 1.4;
    if (a <= 0.01) return;
    ctx.strokeStyle = `rgba(0, 0, 0, ${(0.14 * a).toFixed(3)})`; ctx.lineWidth = 10 * k; // (a darker band just inside: the air bent by it)
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(0, R - 18 * k), 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgba(mix(ev.color, '#16324e', 0.55), 0.5 * a); ctx.lineWidth = Math.max(1.5, 7 * k); // (a darker edge, so it shows on a bright stage too)
    ctx.beginPath(); ctx.arc(cx, cy, R + 5 * k, 0, TAU); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    for (const [rr, lw, al, c] of [[R, (40 + 60 * u) * k, 0.18, ev.color], [R, 12 * k, 0.45, ev.color], [R, 3 * k, 1, '#ffffff'], [R * 0.72, 6 * k, 0.3, ev.color]]) {
      ctx.strokeStyle = rgba(c, al * a); ctx.lineWidth = Math.max(1, lw); ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.stroke();
    }
    for (const p of many(ev, 'sw', 36, (r) => ({ a: r() * TAU, d: 0.88 + 0.18 * r(), s: 1 + 2 * r() }))) { // (specks carried out on it)
      ctx.fillStyle = rgba('#ffffff', 0.8 * a); ctx.beginPath(); ctx.arc(cx + Math.cos(p.a) * R * p.d, cy + Math.sin(p.a) * R * p.d, p.s * k, 0, TAU); ctx.fill();
    }
  },
  pow(ctx, { ev, at, u }, w, h, k) {
    const cx = (ev.x / 100) * w, cy = (ev.y / 100) * h, S = (ev.size / 100) * w, r = seeded('pow' + ev.id);
    let sc = at < 0.18 ? EASES.out(at / 0.18) * (1 + 0.3 * Math.sin((Math.PI * at) / 0.18)) : 1 + 0.03 * Math.sin(at * 14) * (1 - ramp(at, 0.18, 0.8));
    sc *= 1 + 0.4 * ramp(u, 0.82, 1);
    const a = 1 - ramp(u, 0.82, 1);
    if (a <= 0 || sc <= 0) return;
    const N = 14, R = S * 0.5, pts = Array.from({ length: N * 2 }, (_, i) => { const ang = (i / (N * 2)) * TAU + (r() - 0.5) * 0.12, rr = i % 2 ? R * (0.66 + 0.08 * r()) : R * (0.9 + 0.2 * r()); return [Math.cos(ang) * rr, Math.sin(ang) * rr * 0.78]; });
    const burst = (f) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * f, y * f) : ctx.moveTo(x * f, y * f))); ctx.closePath(); };
    ctx.save(); ctx.translate(cx, cy); ctx.rotate((r() < 0.5 ? -1 : 1) * (0.08 + 0.08 * r())); ctx.scale(sc, sc); ctx.globalAlpha = a; ctx.lineJoin = 'round';
    ctx.save(); ctx.translate(7 * k, 7 * k); burst(1); ctx.fillStyle = 'rgba(0, 0, 0, .35)'; ctx.fill(); ctx.restore(); // (its shadow)
    burst(1); ctx.fillStyle = mix(ev.color, '#ff5a00', 0.35); ctx.fill(); ctx.strokeStyle = '#111'; ctx.lineWidth = 5 * k; ctx.stroke();
    burst(0.8); ctx.fillStyle = ev.color; ctx.fill();
    burst(0.55); ctx.fillStyle = mix(ev.color, '#ffffff', 0.4); ctx.fill();
    let fs = S * 0.28;
    ctx.font = `900 ${fs.toFixed(1)}px Impact, "Arial Black", sans-serif`;
    const tw = ctx.measureText(ev.text || '').width;
    if (tw > S * 0.78) { fs *= (S * 0.78) / tw; ctx.font = `900 ${fs.toFixed(1)}px Impact, "Arial Black", sans-serif`; }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.rotate(-0.06);
    ctx.strokeStyle = '#111'; ctx.lineWidth = fs * 0.16; ctx.strokeText(ev.text || '', 0, fs * 0.04);
    ctx.fillStyle = ev.ink; ctx.fillText(ev.text || '', 0, fs * 0.04);
    ctx.restore();
  },
  money(ctx, { ev, at, u }, w, h, k) {
    const n = Math.round(8 + 70 * (ev.amount / 100)), cf = ev.coins / 100, fade = 1 - ramp(u, 0.9, 1);
    for (const p of many(ev, 'money', n, (r) => ({ x: r(), t0: r() * ev.dur * 0.55, coin: r() < cf, v: 0.8 + 0.5 * r(), s: 0.8 + 0.5 * r(), ph: r() * TAU, sw: 1.2 + r() * 1.5, fl: 3 + r() * 5, spin: (r() - 0.5) * 3 }))) {
      const t = at - p.t0;
      if (t < 0) continue;
      ctx.save(); ctx.globalAlpha = fade;
      if (p.coin) { // dropping fast, spinning on edge, with a glint
        const R = 14 * k * p.s, x = p.x * w + Math.sin(t * 2 + p.ph) * 6 * k, y = -R + 0.5 * h * 1.4 * t * t * p.v;
        if (y - R > h) { ctx.restore(); continue; }
        const c = Math.cos(t * p.fl * 1.5 + p.ph);
        ctx.translate(x, y); ctx.scale(Math.max(0.08, Math.abs(c)), 1);
        const g = ctx.createRadialGradient(-R * 0.3, -R * 0.3, 0, 0, 0, R);
        g.addColorStop(0, '#fff2a8'); g.addColorStop(0.45, '#ffd54a'); g.addColorStop(1, '#c8901c');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#a8740e'; ctx.lineWidth = Math.max(1, 2 * k); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, R * 0.7, 0, TAU); ctx.stroke();
        if (c > 0.85) { ctx.fillStyle = 'rgba(255, 255, 255, .9)'; star4(ctx, R * 0.7); }
      } else { // a note fluttering down
        const x = p.x * w + Math.sin(t * p.sw + p.ph) * 40 * k, y = -40 * k + (h * 0.3 + 0.12 * h * p.v) * t, nw = 70 * k * p.s, nh = 32 * k * p.s;
        if (y - nw > h) { ctx.restore(); continue; }
        ctx.translate(x, y); ctx.rotate(Math.sin(t * p.sw + p.ph) * 0.6 + p.spin * t * 0.3); ctx.scale(1, Math.cos(t * p.fl + p.ph));
        ctx.fillStyle = '#86c06f'; ctx.fillRect(-nw / 2, -nh / 2, nw, nh);
        ctx.strokeStyle = '#3f7a3a'; ctx.lineWidth = Math.max(1, 2 * k); ctx.strokeRect(-nw / 2 + 3 * k, -nh / 2 + 3 * k, nw - 6 * k, nh - 6 * k);
        ctx.fillStyle = '#d4ecc2'; ctx.beginPath(); ctx.ellipse(0, 0, nh * 0.42, nh * 0.36, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#3f7a3a'; ctx.font = `bold ${(nh * 0.5).toFixed(1)}px Georgia, serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', 0, nh * 0.03);
      }
      ctx.restore();
    }
  },
  balloons(ctx, { ev, at }, w, h, k) {
    const n = Math.round(4 + 22 * (ev.amount / 100));
    for (const p of many(ev, 'bal', n, (r) => ({ x: 0.05 + 0.9 * r(), t0: r() * ev.dur * 0.4, v: 0.8 + 0.4 * r(), ph: r() * TAU, sw: 0.8 + 0.8 * r(), c: BALLOONS[(r() * BALLOONS.length) | 0], R: 28 + 30 * r() }))) {
      const t = at - p.t0;
      if (t < 0) continue;
      const R = p.R * k * (ev.size / 50), x = p.x * w + Math.sin(t * p.sw + p.ph) * 18 * k, y = h + R * 1.4 - t * ((h + R * 5) / (ev.dur * 0.6)) * p.v, tilt = 0.12 * Math.sin(t * p.sw + p.ph + 1);
      if (y + R * 4.5 < 0) continue;
      ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
      ctx.strokeStyle = 'rgba(235, 235, 235, .8)'; ctx.lineWidth = Math.max(1, 1.2 * k); ctx.beginPath(); ctx.moveTo(0, R * 1.12); // (its string, waving)
      for (let i = 1; i <= 3; i++) ctx.quadraticCurveTo(Math.sin(t * 3 + p.ph + i) * R * 0.25, R * (1.12 + i - 0.5), 0, R * (1.12 + i));
      ctx.stroke();
      ctx.fillStyle = mix(p.c, '#000000', 0.2); ctx.beginPath(); ctx.moveTo(0, R * 1.0); ctx.lineTo(-R * 0.1, R * 1.16); ctx.lineTo(R * 0.1, R * 1.16); ctx.closePath(); ctx.fill();
      const g = ctx.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.05, 0, 0, R * 1.1);
      g.addColorStop(0, mix(p.c, '#ffffff', 0.55)); g.addColorStop(0.45, p.c); g.addColorStop(1, mix(p.c, '#000000', 0.25));
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, R * 0.86, R * 1.05, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, .55)'; ctx.beginPath(); ctx.ellipse(-R * 0.36, -R * 0.45, R * 0.13, R * 0.24, -0.5, 0, TAU); ctx.fill();
      ctx.restore();
    }
  },
  meteor(ctx, { ev, at, u }, w, h, k) {
    const side = ev.side < 0 ? -1 : 1, y0 = (ev.y / 100) * h - 0.08 * h, x0 = side > 0 ? -0.1 * w : 1.1 * w, x1 = side > 0 ? 1.1 * w : -0.1 * w, y1 = y0 + 0.32 * h, run = 0.55;
    const pos = (f) => [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f], f = ramp(u, 0, run);
    ctx.globalCompositeOperation = 'lighter';
    for (const p of many(ev, 'met', 44, (r) => ({ f: r(), dx: (r() - 0.5) * 24, dy: (r() - 0.5) * 24, s: 0.5 + r(), tw: 8 + r() * 12, ph: r() * TAU }))) { // sparkles left behind
      const t = at - p.f * run * ev.dur;
      if (t < 0 || t > 1.1) continue;
      const [x, y] = pos(p.f), a = (1 - t / 1.1) * (0.5 + 0.5 * Math.sin(t * p.tw + p.ph));
      ctx.save(); ctx.translate(x + p.dx * k, y + p.dy * k + 20 * k * t); ctx.fillStyle = rgba(ev.color, a); star4(ctx, 5 * k * p.s); ctx.restore();
    }
    if (f >= 1) return;
    const [hx, hy] = pos(f), [tx, ty] = pos(Math.max(0, f - 0.22)), ang = Math.atan2(hy - ty, hx - tx), len = Math.hypot(hx - tx, hy - ty);
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(ang);
    const g = ctx.createLinearGradient(-len, 0, 0, 0);
    g.addColorStop(0, rgba(ev.color, 0)); g.addColorStop(1, rgba(ev.color, 0.95));
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-len, 0); ctx.lineTo(0, -4 * k); ctx.lineTo(0, 4 * k); ctx.closePath(); ctx.fill();
    ctx.restore();
    const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, 28 * k);
    hg.addColorStop(0, 'rgba(255, 255, 255, 1)'); hg.addColorStop(0.3, rgba(ev.color, 0.8)); hg.addColorStop(1, rgba(ev.color, 0));
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(hx, hy, 28 * k, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(at * 3); ctx.fillStyle = 'rgba(255, 255, 255, .95)'; star4(ctx, 16 * k * (0.85 + 0.15 * Math.sin(at * 30))); ctx.restore();
  },
  rainbow(ctx, { ev, u }, w, h, k) {
    const R = (ev.size / 100) * w, cx = w / 2, cy = (ev.y / 100) * h + R, e = EASES.inout(ramp(u, 0, 0.35)), a = (ev.strength / 100) * 0.65 * (1 - EASES.inout(ramp(u, 0.7, 1))) * ramp(u, 0, 0.04);
    if (a <= 0.005 || e <= 0) return;
    const bw = R * 0.045;
    ctx.globalAlpha = a; ctx.lineWidth = bw * 1.08; ctx.lineCap = 'butt';
    if ('filter' in ctx) ctx.filter = `blur(${(bw * 0.35).toFixed(1)}px)`;
    RAINBOW.forEach((c, i) => { ctx.strokeStyle = c; ctx.beginPath(); ctx.arc(cx, cy, R - i * bw, Math.PI, Math.PI + Math.PI * e); ctx.stroke(); });
    ctx.globalAlpha = a * 0.25; ctx.lineWidth = bw * 9; ctx.strokeStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx, cy, R - bw * 3, Math.PI, Math.PI + Math.PI * e); ctx.stroke(); // (a soft glow along it)
    if ('filter' in ctx) ctx.filter = 'none';
  },
  wind(ctx, { ev, at, u }, w, h, k) {
    const s = ev.strength / 100, side = ev.side < 0 ? -1 : 1, en = Math.sin(Math.PI * u) ** 0.8, X = (x) => (side > 0 ? x : w - x);
    ctx.lineCap = 'round';
    for (const p of many(ev, 'wst', Math.round(8 + 22 * s), (r) => ({ y: 0.05 + 0.9 * r(), len: 0.15 + 0.25 * r(), sp: 1.3 + 0.9 * r(), ph: r() * TAU, bend: (r() - 0.5) * 40, t0: r() * ev.dur * 0.6, lw: 1 + 2 * r() }))) { // streaks of air
      const t = at - p.t0;
      if (t < 0) continue;
      const L = p.len * w, xh = -L + t * p.sp * w * 1.2, xt = xh - L, y = p.y * h + Math.sin(t * 3 + p.ph) * 12 * k;
      if (xt > w) continue;
      const g = ctx.createLinearGradient(X(xt), 0, X(xh), 0);
      g.addColorStop(0, 'rgba(255, 255, 255, 0)'); g.addColorStop(0.7, rgba('#ffffff', 0.45 * en * s + 0.1 * en)); g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      const line = () => { ctx.beginPath(); ctx.moveTo(X(xt), y); ctx.quadraticCurveTo(X((xt + xh) / 2), y + p.bend * k, X(xh), y); };
      const sh = ctx.createLinearGradient(X(xt), 0, X(xh), 0); // (a faint grey edge under it, so it shows on a bright stage too)
      sh.addColorStop(0, 'rgba(90, 100, 115, 0)'); sh.addColorStop(0.7, `rgba(90, 100, 115, ${(0.22 * en * (0.4 + 0.6 * s)).toFixed(3)})`); sh.addColorStop(1, 'rgba(90, 100, 115, 0)');
      ctx.save(); ctx.translate(0, 1.5 * k); ctx.strokeStyle = sh; ctx.lineWidth = p.lw * k; line(); ctx.stroke(); ctx.restore();
      ctx.strokeStyle = g; ctx.lineWidth = p.lw * k; line(); ctx.stroke();
    }
    for (const p of many(ev, 'wlf', Math.round(3 + 16 * s), (r) => ({ y: 0.1 + 0.75 * r(), t0: r() * ev.dur * 0.55, sp: 0.7 + 0.6 * r(), spin: (2 + r() * 5) * (r() < 0.5 ? -1 : 1), fl: 3 + r() * 4, s: 0.7 + 0.6 * r(), ph: r() * TAU, sh: r() * 0.45 }))) { // leaves tumbling past
      const t = at - p.t0;
      if (t < 0) continue;
      const x = -30 * k + t * p.sp * w * 0.9, y = p.y * h + Math.sin(t * 2.4 + p.ph) * 40 * k - 25 * k * t, L = 18 * k * p.s;
      if (x - L > w) continue;
      ctx.save(); ctx.translate(X(x), y); ctx.rotate(p.spin * t * side); ctx.scale(1, Math.cos(t * p.fl + p.ph)); ctx.globalAlpha = Math.min(1, en * 1.5);
      ctx.fillStyle = mix(ev.color, '#6a3008', p.sh); ctx.beginPath(); ctx.moveTo(-L, 0); ctx.quadraticCurveTo(0, -L * 0.55, L, 0); ctx.quadraticCurveTo(0, L * 0.55, -L, 0); ctx.fill();
      ctx.strokeStyle = mix(ev.color, '#3a1a04', 0.5); ctx.lineWidth = Math.max(0.6, k); ctx.beginPath(); ctx.moveTo(-L * 1.2, 0); ctx.lineTo(L * 0.8, 0); ctx.stroke();
      ctx.restore();
    }
  },
  countdown(ctx, { ev, at, u }, w, h, k) {
    const from = Math.max(1, Math.round(ev.from)), seg = u * from, n = Math.max(1, from - Math.floor(seg)), p = seg % 1, a = ramp(at, 0, 0.06) * (1 - ramp(u, 0.96, 1));
    if (a <= 0) return;
    const cx = w / 2, cy = h / 2, R = h * 0.36, fr = Math.floor(at * 18), r = seeded('cd' + ev.id + ':' + fr);
    ctx.globalAlpha = a;
    ctx.fillStyle = ev.color; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = mix(ev.color, '#000000', 0.3); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, Math.hypot(w, h), -Math.PI / 2, -Math.PI / 2 + p * TAU); ctx.closePath(); ctx.fill(); // (the sweeping hand)
    ctx.strokeStyle = 'rgba(0, 0, 0, .55)'; ctx.lineWidth = Math.max(1, 2 * k); ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(w, cy); ctx.moveTo(cx, 0); ctx.lineTo(cx, h); ctx.stroke();
    ctx.strokeStyle = '#fbf6ea'; ctx.lineWidth = 6 * k; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    ctx.lineWidth = 3 * k; ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#141210'; ctx.font = `bold ${(h * 0.5).toFixed(1)}px "Helvetica Neue", Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(n), cx, cy + h * 0.02);
    const vg = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, Math.hypot(w, h) * 0.6); // (dark round the edges, and the old film's flicker, scratches and dust)
    vg.addColorStop(0, 'rgba(0, 0, 0, 0)'); vg.addColorStop(1, 'rgba(0, 0, 0, .55)'); ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = `rgba(0, 0, 0, ${(0.08 * r()).toFixed(3)})`; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(0, 0, 0, .3)'; ctx.lineWidth = Math.max(1, k);
    for (let i = 0, m = 1 + ((r() * 3) | 0); i < m; i++) { const x = r() * w; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + (r() - 0.5) * 20 * k, h); ctx.stroke(); }
    ctx.fillStyle = 'rgba(20, 15, 10, .5)';
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(r() * w, r() * h, (0.5 + 2 * r()) * k, 0, TAU); ctx.fill(); }
  },
  tvoff(ctx, { ev, u }, w, h, k) {
    const v = tvOff(ev, u), rw = w * v.sx, rh = h * v.sy, cx = w / 2, cy = h / 2;
    if (v.black > 0.003) {
      ctx.fillStyle = `rgba(0, 0, 0, ${v.black.toFixed(3)})`; ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.rect(cx - rw / 2, cy - rh / 2, rw, rh); ctx.fill('evenodd');
    }
    if (v.glow <= 0.003) return;
    const lh = Math.max(rh, 2.5 * k), lw = Math.max(rw, 3 * k);
    ctx.globalCompositeOperation = 'lighter';
    ctx.shadowBlur = 24 * k; ctx.shadowColor = rgba(ev.color, v.glow);
    ctx.fillStyle = rgba('#ffffff', v.glow); ctx.fillRect(cx - lw / 2, cy - lh / 2, lw, lh);
    ctx.shadowBlur = 0;
    const R = (12 + 30 * (1 - Math.min(1, v.sx * 4))) * k, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R); // (a glowing dot in the middle, brightest as it shrinks)
    g.addColorStop(0, rgba('#ffffff', v.glow)); g.addColorStop(0.3, rgba(ev.color, 0.7 * v.glow)); g.addColorStop(1, rgba(ev.color, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
  },
  glory(ctx, { ev, at, u }, w, h, k) {
    const cx = (ev.x / 100) * w, cy = (ev.y / 100) * h, s = ev.strength / 100, e = env(u, 0.25, 0.75), L = Math.hypot(w, h) * 1.3;
    if (e <= 0.003) return;
    ctx.globalCompositeOperation = 'lighter';
    for (const p of many(ev, 'gl', 18, (r, i) => ({ a: (i / 18) * TAU + (r() - 0.5) * 0.1, wd: 0.03 + 0.045 * r(), ph: r() * TAU }))) { // rays turning slowly
      const ang = p.a + at * 0.12, al = s * e * (0.22 + 0.16 * Math.sin(at * 1.3 + p.ph));
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, L);
      g.addColorStop(0, rgba(ev.color, al)); g.addColorStop(0.6, rgba(ev.color, al * 0.35)); g.addColorStop(1, rgba(ev.color, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang - p.wd) * L, cy + Math.sin(ang - p.wd) * L); ctx.lineTo(cx + Math.cos(ang + p.wd) * L, cy + Math.sin(ang + p.wd) * L); ctx.closePath(); ctx.fill();
    }
    const R = 0.35 * w, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, rgba('#ffffff', 0.7 * s * e)); g.addColorStop(0.3, rgba(ev.color, 0.45 * s * e)); g.addColorStop(1, rgba(ev.color, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
    for (const p of many(ev, 'glm', 30, (r) => ({ x: r(), y: r(), s: 0.5 + r(), tw: 3 + r() * 5, ph: r() * TAU }))) { // motes drifting down in the light
      const y = ((p.y + at * 0.04) % 1) * h, a = s * e * (0.5 + 0.5 * Math.sin(at * p.tw + p.ph));
      ctx.save(); ctx.translate(p.x * w + Math.sin(at + p.ph) * 10 * k, y); ctx.fillStyle = rgba('#ffffff', a); star4(ctx, 4 * k * p.s); ctx.restore();
    }
  },
  caption(ctx, { ev, at, u }, w, h, k) {
    const text = ev.text || '', shown = Math.min(text.length, Math.floor(Math.max(0, at - CAP_WAIT) * CAP_CPS)), a = 1 - ramp(u, 0.85, 1);
    if (a <= 0) return;
    const fs = Math.max(10, w * 0.034), x = w * 0.05, y = (ev.y / 100) * h, typing = shown < text.length, cursor = typing || Math.floor(at * 2.2) % 2 === 0;
    ctx.font = `bold ${fs.toFixed(1)}px "Courier New", "American Typewriter", monospace`; ctx.textBaseline = 'middle';
    const part = text.slice(0, shown), tw = ctx.measureText(part).width, cw = ctx.measureText('M').width;
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(0, 0, 0, .45)'; ctx.fillRect(x - fs * 0.5, y - fs * 0.8, tw + cw + fs, fs * 1.6);
    ctx.shadowColor = 'rgba(0, 0, 0, .6)'; ctx.shadowBlur = 4 * k; ctx.fillStyle = ev.ink;
    ctx.fillText(part, x, y);
    if (cursor) ctx.fillRect(x + tw + cw * 0.1, y - fs * 0.45, cw * 0.8, fs * 0.9);
  },
};

// ---- their sounds, made on the fly (no files) ----
/** A long low rumble that swells and rolls: dur seconds from t0. */
export function rumbleSound(ctx, t0, dur, strength = 0.8) {
  if (dur <= 0.05) return;
  const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain(), v = 0.9 * strength;
  src.buffer = noiseBuf(ctx, dur, 0.99); lp.type = 'lowpass'; lp.frequency.value = 180;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + Math.min(0.6, dur * 0.2)); g.gain.setValueAtTime(v, t0 + dur * 0.7); g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
  const lfo = ctx.createOscillator(), lg = ctx.createGain(); // (rolling)
  lfo.frequency.value = 3.3; lg.gain.value = v * 0.35; lfo.connect(lg).connect(g.gain);
  src.connect(lp).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + dur); lfo.start(t0); lfo.stop(t0 + dur);
}
/** A thud: a heavy low knock. f0: how deep it starts (Hz). */
export function thudSound(ctx, t0, strength = 0.8, f0 = 90) {
  const o = ctx.createOscillator(), og = ctx.createGain(), v = 0.95 * strength;
  o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f0 * 0.35, t0 + 0.35);
  og.gain.setValueAtTime(v, t0); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.45);
  o.connect(og).connect(ctx.destination); o.start(t0); o.stop(t0 + 0.5);
  const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf(ctx, 0.3, 0.95); lp.type = 'lowpass'; lp.frequency.value = 700;
  g.gain.setValueAtTime(v * 0.6, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.25);
  src.connect(lp).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + 0.3);
}
/** A cartoon punch: a slap of noise and a quick drop in pitch. */
export function punchSound(ctx, t0) {
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf(ctx, 0.15, 0); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.8;
  g.gain.setValueAtTime(0.6, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
  src.connect(bp).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + 0.15);
  thudSound(ctx, t0, 0.6, 220);
}
/** A bell (a few sines dying away) at f Hz. */
function bell(ctx, t0, f, v = 0.25, len = 1.2) {
  for (const [m, a] of [[1, 1], [2.76, 0.4], [5.4, 0.18]]) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = f * m; g.gain.setValueAtTime(v * a, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + len / m ** 0.5);
    o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + len);
  }
}
/** Ka-ching: the clunk of a till drawer, then its bell. */
export function kachingSound(ctx, t0) {
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf(ctx, 0.1, 0); bp.type = 'bandpass'; bp.frequency.value = 2500; bp.Q.value = 2;
  g.gain.setValueAtTime(0.5, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
  src.connect(bp).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + 0.1);
  bell(ctx, t0 + 0.11, 2093, 0.22); bell(ctx, t0 + 0.13, 2637, 0.18);
}
/** A twinkle: a quick run of high bells. */
export function chimeSound(ctx, t0) {
  [1568, 1976, 2349, 2794, 3136].forEach((f, i) => bell(ctx, t0 + i * 0.06, f, 0.07, 0.9));
}
/** A whoosh of wind: noise through a band whose pitch and loudness swell and die, dur seconds from t0 (from `late` into it). */
export function whooshSound(ctx, t0, dur, strength = 0.6) {
  if (dur <= 0.05) return;
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain(), v = 0.55 * strength;
  src.buffer = noiseBuf(ctx, dur, 0); bp.type = 'bandpass'; bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(300, t0); bp.frequency.exponentialRampToValueAtTime(1300, t0 + dur * 0.5); bp.frequency.exponentialRampToValueAtTime(400, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(v, t0 + dur * 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(bp).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + dur);
}
/** A siren wailing up and down speed times a second, dur seconds from t0; phase: how far into its wail it starts (seconds). */
export function sirenSound(ctx, t0, dur, speed = 1.5, strength = 0.7, phase = 0) {
  if (dur <= 0.05) return;
  const o = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain(), v = 0.16 * strength, per = 1 / speed;
  o.type = 'sawtooth'; lp.type = 'lowpass'; lp.frequency.value = 2200;
  for (let t = -(phase % per); t < dur; t += per) { // (up for half of each pulse, down for the other)
    o.frequency.setValueAtTime(620, t0 + Math.max(0, t)); o.frequency.linearRampToValueAtTime(980, t0 + Math.max(0, t + per / 2)); o.frequency.linearRampToValueAtTime(620, t0 + Math.max(0, t + per));
  }
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + 0.05); g.gain.setValueAtTime(v, t0 + Math.max(0.06, dur - 0.3)); g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
  o.connect(lp).connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + dur);
}
/** A beep (f Hz, len seconds). */
export function beepSound(ctx, t0, f = 1000, len = 0.12, v = 0.22) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = f; g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + 0.008); g.gain.setValueAtTime(v, t0 + Math.max(0.01, len - 0.01)); g.gain.linearRampToValueAtTime(0, t0 + len);
  o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + len + 0.02);
}
/** An old TV going off (a falling zap) or on (a rising one). */
export function zapSound(ctx, t0, on = false) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(on ? 120 : 1600, t0); o.frequency.exponentialRampToValueAtTime(on ? 1400 : 70, t0 + 0.25);
  g.gain.setValueAtTime(0.18, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
  o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + 0.32);
  const src = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), ng = ctx.createGain(); // (the click of the switch)
  src.buffer = noiseBuf(ctx, 0.03, 0); hp.type = 'highpass'; hp.frequency.value = 2000;
  ng.gain.setValueAtTime(0.4, t0); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.025);
  src.connect(hp).connect(ng).connect(ctx.destination); src.start(t0); src.stop(t0 + 0.03);
}
/** A choir's "aah": a major chord of soft voices, swelling in and dying away over dur seconds. */
export function choirSound(ctx, t0, dur, strength = 0.7) {
  if (dur <= 0.3) return;
  const g = ctx.createGain(), f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), v = 0.05 * strength;
  f1.type = 'lowpass'; f1.frequency.value = 1800; f2.type = 'peaking'; f2.frequency.value = 800; f2.Q.value = 2; f2.gain.value = 9; // (an "ah" vowel)
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + Math.min(0.8, dur * 0.3)); g.gain.setValueAtTime(v, t0 + dur * 0.7); g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
  g.connect(f1).connect(f2).connect(ctx.destination);
  for (const f of [261.63, 329.63, 392, 523.25]) for (const d of [-4, 4]) { // (each note sung by two voices a little apart, with vibrato)
    const o = ctx.createOscillator(), vib = ctx.createOscillator(), vg = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d;
    vib.frequency.value = 5 + Math.random(); vg.gain.value = 6; vib.connect(vg).connect(o.detune);
    o.connect(g); o.start(t0); o.stop(t0 + dur); vib.start(t0); vib.stop(t0 + dur);
  }
}
/** A typewriter key. */
export function keySound(ctx, t0) {
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf(ctx, 0.03, 0); bp.type = 'bandpass'; bp.frequency.value = 2600 + Math.random() * 800; bp.Q.value = 3;
  g.gain.setValueAtTime(0.35, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.025);
  src.connect(bp).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + 0.03);
}

/** The sounds of this round's events: (ctx, ev, late) as in stage-events.mjs's EVENT_SOUNDS. */
export const MORE_SOUNDS = {
  earthquake: (ctx, ev, late) => rumbleSound(ctx, ctx.currentTime + 0.01, ev.dur - late, Math.min(1, ev.strength / 40)),
  stomp: (ctx, ev, late) => { if (late < 0.2) thudSound(ctx, ctx.currentTime + 0.01, ev.strength / 100); },
  pow: (ctx, ev, late) => { if (late < 0.2) punchSound(ctx, ctx.currentTime + 0.01); },
  money: (ctx, ev, late) => { if (late < 0.3) kachingSound(ctx, ctx.currentTime + 0.01); },
  meteor: (ctx, ev, late) => { if (late < 0.3) chimeSound(ctx, ctx.currentTime + 0.01); },
  wind: (ctx, ev, late) => whooshSound(ctx, ctx.currentTime + 0.01, ev.dur - late, ev.strength / 100),
  alarm: (ctx, ev, late) => sirenSound(ctx, ctx.currentTime + 0.01, ev.dur - late, ev.speed, ev.strength / 100, late),
  countdown: (ctx, ev, late) => {
    const from = Math.max(1, Math.round(ev.from));
    for (let i = 0; i < from; i++) { const t = (i * ev.dur) / from; if (t >= late) beepSound(ctx, ctx.currentTime + 0.01 + t - late); }
  },
  tvoff: (ctx, ev, late) => {
    const on = (0.32 + Math.max(0, Math.min(0.8, ev.hold / 100)) * 0.5) * ev.dur;
    if (late < 0.2) zapSound(ctx, ctx.currentTime + 0.01, false);
    if (on >= late) zapSound(ctx, ctx.currentTime + 0.01 + on - late, true);
  },
  glory: (ctx, ev, late) => choirSound(ctx, ctx.currentTime + 0.01, ev.dur - late, ev.strength / 100),
  caption: (ctx, ev, late) => {
    const text = ev.text || '';
    for (let i = 0; i < text.length; i++) { const t = CAP_WAIT + (i + 1) / CAP_CPS; if (text[i] !== ' ' && t >= late && t < ev.dur) keySound(ctx, ctx.currentTime + 0.01 + t - late); }
  },
  censor: (ctx, ev, late) => { const len = ev.dur * 0.94 - late; if (ev.bleep >= 0.5 && len > 0.05) beepSound(ctx, ctx.currentTime + 0.01, 1000, len, 0.2); },
};
