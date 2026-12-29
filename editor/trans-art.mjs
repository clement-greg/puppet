// What some layer transitions draw round the layer on a canvas over the stage: the bolt of a lightning strike, the dust of a disintegrate, the
// water of a splash, the thump of a rubber stamp, the pencil of a scribble, the earth a spring comes up out of and the glints of ice. Drawn from
// the time alone (so the editor scrubs through them), on the stage (editor/stage.mjs drawTransFx) and in the Effect explorer.
import { EASES } from '../shared/catalog.mjs';
import { ramp, scribbleAt, transLook } from './animation.mjs';

/** The transitions with art, and how many seconds it goes on after the transition [in, out] (a splash settling, the dust blowing away). */
export const TRANS_ART = { lightning: [0, 0], disintegrate: [0, 0.7], splash: [0.5, 0.6], stamp: [0.1, 0], scribble: [0, 0], spring: [0.3, 0.3], freeze: [0, 0] };
/** How long a transition's art lasts, in seconds (0: it has none). */
export const artLen = (type, dir, dur) => (TRANS_ART[type] ? dur + TRANS_ART[type][dir === 'in' ? 0 : 1] : 0);

/** A random number maker that gives the same numbers for the same seed. */
function rng(seed) {
  let h = 1779033703;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 3432918353), h = (h << 13) | (h >>> 19);
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

/**
 * Draw a transition's art on canvas cv (W × H css px; it is sized to fit and cleared): type and dir ('in' / 'out') of the transition, at seconds
 * since it started, dur its length, r = { cx, cy, w, h } where the layer is when the transition isn't moving it, seed the same each time for it.
 */
export function drawTransArt(cv, { type, dir, at, dur, r, W, H, seed }) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), cw = Math.round(W * dpr), ch = Math.round(H * dpr);
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!r || !(at >= 0)) return;
  const z = Math.max(r.w, r.h) / 400, u = Math.min(1, at / dur), rand = rng(seed + type + dir), comes = dir === 'in';
  const art = { lightning, disintegrate, splash, stamp, scribble, spring, freeze }[type];
  if (art) { ctx.save(); art(); ctx.restore(); }

  function lightning() { // three strikes between 0.08 and 0.4, each a flash and a jagged bolt with branches, and a glow where it hits
    boltStrikes(ctx, { u, r, W, H, z, seed, strikes: [[0.08, 0.15], [0.19, 0.25], [0.29, 0.4]] });
  }

  function disintegrate() { // specks of dust blown off it to the right and up (going in, the same backwards: gathering into it)
    const t = comes ? dur - at : at, cols = ['#6b5a4c', '#8c7a68', '#a89580', '#4a3f37', '#c4b29a', '#e0d3bf'];
    for (let i = 0; i < 300; i++) {
      const b = (0.05 + rand() * 0.85) * dur, life = 0.7 + rand() * 0.7, x0 = r.cx + (rand() - 0.5) * r.w * 0.8, y0 = r.cy + (rand() - 0.5) * r.h * 0.85;
      const vx = (110 + rand() * 260) * z, vy = -(15 + rand() * 80) * z, ph = rand() * 6.3, s = (2 + rand() * 4) * z, col = cols[i % cols.length], a = t - b;
      if (a < 0 || a > life) continue;
      ctx.globalAlpha = (1 - a / life) * Math.min(1, a / 0.06) * 0.9;
      ctx.fillStyle = col;
      ctx.fillRect(x0 + vx * a + Math.sin(a * 4 + ph) * 6 * z, y0 + vy * a - 20 * z * a * a, s, s);
    }
  }

  function splash() { // it lands (in, at 0.5) or goes under (out, from 0.4) in a pool, which splashes up drops and rings out ripples
    const gx = r.cx, gy = r.cy + r.h / 2, hit = (comes ? 0.5 : 0.45) * dur, ts = at - hit, end = artLen('splash', dir, dur);
    const pool = comes ? (ts < 0 ? 0 : 1 - ramp(at, end - 0.5, end)) : ramp(at, 0.3 * dur, 0.42 * dur) * (1 - ramp(at, end - 0.4, end));
    if (pool > 0) {
      const rx = r.w * 0.55, ry = rx * 0.14, g = ctx.createRadialGradient(gx, gy, 0, gx, gy, rx);
      g.addColorStop(0, `rgba(70, 140, 215, ${0.75 * pool})`); g.addColorStop(1, `rgba(120, 185, 240, ${0.45 * pool})`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(gx, gy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(225, 242, 255, ${0.8 * pool})`; ctx.lineWidth = 1.5 * z; ctx.stroke();
    }
    if (ts < 0) return;
    for (let k = 0; k < 2; k++) { // ripples
      const t = ts - k * 0.18;
      if (t < 0 || t > 0.9) continue;
      const rx = r.w * (0.35 + 0.9 * t);
      ctx.strokeStyle = `rgba(215, 238, 255, ${(0.85 * (1 - t / 0.9)).toFixed(3)})`; ctx.lineWidth = 2 * z;
      ctx.beginPath(); ctx.ellipse(gx, gy, rx, rx * 0.14, 0, 0, Math.PI * 2); ctx.stroke();
    }
    const gr = r.h * 5;
    for (let i = 0; i < 30; i++) { // drops
      const th = -Math.PI / 2 + (rand() - 0.5) * 2.4, v = (0.6 + rand() * 0.9) * r.h * 1.5, x0 = gx + (rand() - 0.5) * r.w * 0.5, s = (2 + rand() * 3.5) * z;
      const vx = Math.cos(th) * v, vy = Math.sin(th) * v, x = x0 + vx * ts, y = gy + vy * ts + 0.5 * gr * ts * ts;
      if (y > gy + 4 * z || ts > 1.2) continue;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(Math.atan2(vy + gr * ts, vx));
      ctx.fillStyle = 'rgba(185, 225, 255, 0.92)'; ctx.strokeStyle = 'rgba(60, 120, 190, 0.6)'; ctx.lineWidth = 0.8 * z;
      ctx.beginPath(); ctx.ellipse(0, 0, s * 1.6, s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  function stamp() { // as it lands (in, at 0.35): lines of the thump all round it and puffs of dust at its foot
    if (!comes) return;
    const ts = at - 0.35 * dur;
    if (ts < 0 || ts > 0.4) return;
    const f = ts / 0.4;
    ctx.strokeStyle = `rgba(30, 30, 30, ${(0.75 * (1 - f)).toFixed(3)})`; ctx.lineWidth = 3 * z; ctx.lineCap = 'round';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rand() * 0.3, rx = r.w * 0.58 * (1 + f * 0.5), ry = r.h * 0.58 * (1 + f * 0.5), L = 26 * z * (1 - f * 0.6);
      const x = r.cx + Math.cos(a) * rx, y = r.cy + Math.sin(a) * ry;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); ctx.stroke();
    }
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      const R = (10 + rand() * 12) * z * (0.5 + f), x = r.cx + s * (r.w * 0.42 + f * 50 * z + i * 9 * z), y = r.cy + r.h / 2 - i * 5 * z - f * 12 * z;
      ctx.fillStyle = `rgba(200, 192, 180, ${(0.6 * (1 - f)).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
    }
  }

  function scribble() { // the pencil, its point where the scribble has got to
    const p = transLook({ type: 'scribble', dir, u })?.scribble, pt = scribbleAt(p);
    if (!pt) return;
    const x = r.cx + (pt.x - 0.5) * r.w + Math.sin(at * 47) * 1.5 * z, y = r.cy + (pt.y - 0.5) * r.h + Math.cos(at * 53) * 1.5 * z, L = 80 * z, w = 12 * z;
    ctx.translate(x, y); ctx.rotate(-Math.PI / 4);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.3)'; ctx.shadowBlur = 6 * z; ctx.shadowOffsetY = 4 * z;
    const part = (x0, x1, col, tip) => { ctx.fillStyle = col; ctx.beginPath(); if (tip) { ctx.moveTo(x0, 0); ctx.lineTo(x1, -w / 2 * tip); ctx.lineTo(x1, w / 2 * tip); } else ctx.rect(x0, -w / 2, x1 - x0, w); ctx.fill(); };
    part(L + 8 * z, L + 18 * z, '#f19aa8'); part(L, L + 8 * z, '#b9bcc2'); part(20 * z, L, '#f2c230');
    ctx.shadowColor = 'transparent';
    part(0, 20 * z, '#e9c79c', 1); part(0, 7 * z, '#333', 0.35);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.12)'; ctx.fillRect(20 * z, w / 6, L - 20 * z, w / 3);
  }

  function spring() { // a hole in the ground at its foot while it is under, and clods of earth thrown up as it comes out (or goes down)
    const gx = r.cx, gy = r.cy + r.h / 2, burst = comes ? 0 : 0.45 * dur, end = artLen('spring', dir, dur);
    const hole = comes ? 1 - ramp(at, 0.25 * dur, 0.6 * dur) : ramp(at, 0.42 * dur, 0.5 * dur) * (1 - ramp(at, end - 0.3, end));
    if (hole > 0) {
      ctx.fillStyle = `rgba(43, 29, 18, ${(0.85 * hole).toFixed(3)})`;
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI * 2, k = 1 + (Math.sin(i * 2.7) * 0.12), x = gx + Math.cos(a) * r.w * 0.45 * k, y = gy + Math.sin(a) * r.w * 0.06 * k; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.fill();
    }
    const ts = at - burst;
    if (ts < 0 || ts > 0.8) return;
    const gr = r.h * 4;
    for (let i = 0; i < 16; i++) {
      const th = -Math.PI / 2 + (rand() - 0.5) * 2, v = (0.4 + rand() * 0.6) * r.h * 1.6, x = gx + (rand() - 0.5) * r.w * 0.6 + Math.cos(th) * v * ts, y = gy + Math.sin(th) * v * ts + 0.5 * gr * ts * ts, s = (3 + rand() * 5) * z;
      if (y > gy + 6 * z) continue;
      ctx.fillStyle = ['#5a3d24', '#7a5634', '#3f2a19'][i % 3];
      ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.75, rand() * 3, 0, Math.PI * 2); ctx.fill();
    }
  }

  function freeze() { // glints twinkling on the ice
    const ice = transLook({ type: 'freeze', dir, u })?.ice || 0, sh = transLook({ type: 'freeze', dir, u })?.shatter || 0;
    if (ice < 0.3 || sh > 0.05) return;
    for (let i = 0; i < 12; i++) {
      const x = r.cx + (rand() - 0.5) * r.w * 0.75, y = r.cy + (rand() - 0.5) * r.h * 0.8, ph = rand() * 6.3, s = (5 + rand() * 7) * z;
      const tw = Math.max(0, Math.sin(at * 7 + ph)) ** 3 * EASES.inout(ramp(ice, 0.3, 1));
      if (tw < 0.02) continue;
      ctx.fillStyle = `rgba(255, 255, 255, ${tw.toFixed(3)})`; ctx.shadowColor = '#bfe6ff'; ctx.shadowBlur = 6 * z;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, R = (k % 2 ? 0.18 : 1) * s * tw; k ? ctx.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R) : ctx.moveTo(x + R, y); }
      ctx.fill();
    }
  }
}

/** Lightning bolts striking down at r = { cx, cy, w, h }: in each strike window [a, b] of u (0 → 1) a flash of the stage, a jagged bolt with forks and a glow where it hits. */
function boltStrikes(ctx, { u, r, W, H, z, seed, strikes, color = '#9cc4ff', flash = 55, width = 100 }) {
  const i = strikes.findIndex(([a, b]) => u >= a && u < b);
  if (i < 0) return;
  const rand = rng(seed + 'x' + i), [a, b] = strikes[i], fade = 1 - (u - a) / (b - a), x0 = r.cx + (rand() - 0.5) * r.w * 0.8, x1 = r.cx, y1 = r.cy - r.h * 0.1;
  const [cr, cg, cb] = [1, 3, 5].map((j) => parseInt(color.slice(j, j + 2), 16)), wz = z * width / 100;
  ctx.fillStyle = `rgba(225, 235, 255, ${((flash / 100) * fade * (i ? 0.6 : 1)).toFixed(3)})`;
  ctx.fillRect(0, 0, W, H);
  const jr = rng(seed + 'bolt' + i), path = (xa, ya, xb, yb, n, jit) => {
    const pts = [[xa, ya]];
    for (let j = 1; j < n; j++) { const f = j / n; pts.push([xa + (xb - xa) * f + (jr() - 0.5) * jit, ya + (yb - ya) * f + (jr() - 0.5) * jit * 0.3]); }
    pts.push([xb, yb]);
    return pts;
  };
  const main = path(x0, -10, x1, y1, 14, Math.max(14, Math.hypot(x1 - x0, y1) * 0.09)), bolts = [main];
  for (let k = 0; k < 3; k++) { const p = main[3 + Math.floor(jr() * 8)], s = jr() < 0.5 ? -1 : 1; bolts.push(path(p[0], p[1], p[0] + s * (40 + jr() * 80) * z, p[1] + (60 + jr() * 90) * z, 5, 18 * z)); }
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.shadowColor = color;
  bolts.forEach((pts, k) => {
    for (const [lw, col, blur] of [[14, `rgba(${cr}, ${cg}, ${cb}, 0.35)`, 24], [6, 'rgba(195, 220, 255, 0.85)', 10], [2.2, '#ffffff', 0]]) {
      ctx.shadowBlur = blur * z;
      ctx.lineWidth = Math.max(0.8, lw * wz * (k ? 0.5 : 1));
      ctx.strokeStyle = col;
      ctx.beginPath();
      pts.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
  });
  ctx.shadowBlur = 0;
  const g = ctx.createRadialGradient(x1, y1, 0, x1, y1, r.w * 0.6);
  g.addColorStop(0, `rgba(230, 240, 255, ${0.8 * fade})`); g.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x1 - r.w, y1 - r.w, r.w * 2, r.w * 2);
}

/**
 * Draw a timed layer effect's art (shared/custom-effects.mjs layerArt: [{ type: lightning | smoke | sparks | laser, at, dur, … }]) on canvas cv (W × H css px),
 * at seconds into the effect, round r = { cx, cy, w, h } (where the layer is drawn); eye: { x, y, dx, dy, s }, where a laser leaves it, which way it faces and how big it is drawn. Drawn from the time alone, so the editor scrubs through it.
 */
export function drawEffectArt(cv, { art, at, r, eye, W, H, seed, k = W / 1000 }) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), cw = Math.round(W * dpr), ch = Math.round(H * dpr);
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!r) return;
  const z = Math.max(r.w, r.h) / 400;
  art.forEach((a, i) => {
    const t = at - a.at;
    if (!(t >= 0 && t < a.dur)) return;
    const sd = seed + ':' + i;
    ctx.save();
    if (a.type === 'lightning') { // (its strikes spread over its dur, each about two thirds of its share)
      const n = Math.round(a.strikes), strikes = Array.from({ length: n }, (_, j) => [j / n, (j + 0.65) / n]);
      boltStrikes(ctx, { u: t / a.dur, r, W, H, z, seed: sd, strikes, color: a.color, flash: a.flash, width: a.width });
    } else if (a.type === 'smoke') smokeWisps(ctx, a, t, r, k, sd);
    else if (a.type === 'sparks') sparkBurst(ctx, a, t, r, k, sd);
    else if (a.type === 'laser') laserBeam(ctx, a, t, eye || { x: r.cx, y: r.cy, dx: -1, dy: 0, s: 1 }, k, W);
    ctx.restore();
  });
}

/** Wisps of smoke curling up from the top of r: each a soft, wavering trail that is let out over the first part of dur and fades as it rises. */
function smokeWisps(ctx, a, t, r, k, seed) {
  const rand = rng(seed + 'smoke'), n = Math.round(a.amount), [cr, cg, cb] = [1, 3, 5].map((j) => parseInt(a.color.slice(j, j + 2), 16));
  const top = r.cy - r.h * 0.45, rise = a.rise * k, out = Math.min(1, 1.6 * (1 - t / a.dur)); // (it dies down over the last part)
  ctx.lineCap = ctx.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    const x0 = r.cx + (rand() - 0.5) * r.w * (a.spread / 100), delay = rand() * 0.25 * a.dur, ph = rand() * 6.3, sway = (8 + rand() * 14) * k, speed = 0.7 + rand() * 0.6;
    const life = t - delay;
    if (life <= 0) continue;
    const len = Math.min(1, life * speed / 1.2), segs = 18; // (how far up the trail has got, 0 to 1 of rise)
    for (const [lw, al] of [[12, 0.2], [6, 0.34], [2.4, 0.5]]) {
      ctx.lineWidth = lw * k * (1 + len);
      ctx.beginPath();
      for (let j = 0; j <= segs; j++) {
        const f = j / segs, h = f * len, y = top - h * rise, x = x0 + Math.sin(h * 5 + life * 1.8 * speed + ph) * sway * h * 1.6 + Math.sin(life * 0.7 + ph) * 3 * k;
        j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      const g = ctx.createLinearGradient(0, top, 0, top - Math.max(len, 0.05) * rise); // (out of nothing at its foot, thickest just above, thinning to nothing)
      g.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, 0)`);
      g.addColorStop(0.08, `rgba(${cr}, ${cg}, ${cb}, ${(al * out).toFixed(3)})`);
      g.addColorStop(0.45, `rgba(${cr}, ${cg}, ${cb}, ${(al * out * 0.75).toFixed(3)})`);
      g.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
      ctx.strokeStyle = g;
      ctx.stroke();
    }
  }
}

/** Seconds a laser's eye glows up before its beam fires. */
export const laserCharge = (dur) => Math.min(0.45, dur * 0.2);
/** A laser beam out of an eye: it flares up, the beam shoots out, flickers with energy running along it, and goes out again at the end of dur. */
function laserBeam(ctx, a, t, eye, k, W) {
  const [cr, cg, cb] = [1, 3, 5].map((j) => parseInt(a.color.slice(j, j + 2), 16)), rgba = (al) => `rgba(${cr}, ${cg}, ${cb}, ${al.toFixed(3)})`;
  const charge = laserCharge(a.dur), fired = t - charge, end = Math.min(1, (a.dur - t) / 0.18);
  const turn = (a.angle * Math.PI / 180) * (eye.dx < 0 ? -1 : 1), th = Math.atan2(eye.dy, eye.dx) + turn; // (+ aims lower, whichever way it faces)
  const flick = 1 + 0.12 * Math.sin(t * 71) + 0.08 * Math.sin(t * 113 + 1), w = 5 * k * eye.s * (a.width / 100) * flick * end;
  ctx.translate(eye.x, eye.y);
  ctx.rotate(th);
  ctx.lineCap = 'round';
  if (fired > 0 && w > 0.05) {
    const len = Math.min(1, fired / 0.12) * a.reach / 100 * W;
    for (const [lw, al] of [[9, 0.1], [5.2, 0.2], [2.8, 0.5], [1.7, 0.95]]) { // (its glow, layer on layer)
      ctx.strokeStyle = rgba(al); ctx.lineWidth = w * lw;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 246, 238, 0.98)'; ctx.lineWidth = w * 0.8;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();
    ctx.lineWidth = w * 0.45; ctx.strokeStyle = rgba(0.8); // (rings of energy running out along it)
    const gap = 90 * k;
    for (let x = (t * 900 * k) % gap; x < len; x += gap) { ctx.beginPath(); ctx.ellipse(x, 0, w * 0.7, w * 1.9, 0, 0, Math.PI * 2); ctx.stroke(); }
  }
  // the eye: a hot spot in a glow, and a streak of lens flare across it
  const lit = Math.min(1, t / charge) ** 2 * Math.max(0, end), R = (fired > 0 ? 34 : 12 + 30 * lit) * k * eye.s * Math.sqrt(a.width / 100) * flick;
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
  g.addColorStop(0, `rgba(255, 250, 244, ${lit.toFixed(3)})`); g.addColorStop(0.16, `rgba(255, 236, 224, ${(0.9 * lit).toFixed(3)})`);
  g.addColorStop(0.32, rgba(0.75 * lit)); g.addColorStop(1, rgba(0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(-th);
  ctx.scale(1, 0.05);
  ctx.beginPath(); ctx.arc(0, 0, R * 1.9, 0, Math.PI * 2); ctx.fill();
}

/** A burst of sparks thrown out of the middle of r, arcing down under gravity and dimming. */
function sparkBurst(ctx, a, t, r, k, seed) {
  const rand = rng(seed + 'sparks'), n = Math.round(a.amount), sp = a.speed / 100, g = 900 * k;
  ctx.lineCap = 'round';
  ctx.shadowColor = a.color;
  for (let i = 0; i < n; i++) {
    const th = -Math.PI / 2 + (rand() - 0.5) * 2.8, v = (150 + rand() * 330) * k * sp, x0 = r.cx + (rand() - 0.5) * r.w * 0.3, y0 = r.cy - r.h * (0.1 + rand() * 0.25);
    const life = a.dur * (0.5 + rand() * 0.5);
    if (t > life) continue;
    const vx = Math.cos(th) * v, vy = Math.sin(th) * v, x = x0 + vx * t, y = y0 + vy * t + 0.5 * g * t * t, dt = 0.035;
    const px = x - vx * dt, py = y - (vy + g * t) * dt, fade = 1 - t / life;
    ctx.globalAlpha = Math.max(0, fade);
    ctx.shadowBlur = 6 * k;
    ctx.strokeStyle = a.color;
    ctx.lineWidth = 2.2 * k;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
  }
}
