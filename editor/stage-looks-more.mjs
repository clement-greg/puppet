// More stage looks: camera views (security camera, camcorder, binoculars, telescope, keyhole), weather (heat haze, sandstorm, hail, drops on the
// lens), night and spooky (police lights, candlelight, spooky mist, night vision, heat camera) and sci-fi and magic (hyperspace, code rain,
// sparkles, fireworks). stageFxInto (editor/stage-looks.mjs) calls stageFxMore2 with its helpers, so this file needs nothing from it.

import { SPROPS } from '../shared/catalog.mjs';
import { colour, seeded } from './util.mjs';
import { hex2 } from './animation.mjs';
import { animate } from './svg-filters.mjs';

const SVGNS = 'http://www.w3.org/2000/svg';
let defsN = 0;
const wrapTo = (v, m) => ((v % m) + m) % m;
const rgba = (c, a) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
const pad2 = (n) => String(n).padStart(2, '0');

/** An svg in host for filters (backdrop-filter: url(#…)) and masks: add(inner) puts inner in its defs and gives back a fresh id for it. */
function defsIn(host) {
  let svg = host._defs;
  if (!svg || svg.parentNode !== host) {
    svg = host._defs = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    svg.dataset.g = 'defs';
    host.appendChild(svg);
  }
  return (make) => { const id = `slk-${++defsN}`; svg.insertAdjacentHTML('beforeend', make(id)); return svg.lastElementChild; };
}
/** A layer over the stage, coloured c, with holes cut in it (inner: svg shapes drawn black in a mask), their edges blurred soft px. */
function holeLayer(layer, host, w, h, c, shapes, soft) {
  const d = layer('');
  const id = `slk-${++defsN}`;
  d.innerHTML = `<svg xmlns="${SVGNS}" width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="position:absolute;inset:0">
    <defs><filter id="${id}f" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${Math.max(0.01, soft).toFixed(2)}"/></filter>
    <mask id="${id}m" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#fff"/><g fill="#000" filter="url(#${id}f)">${shapes}</g></mask></defs>
    <rect width="${w}" height="${h}" fill="${c}" mask="url(#${id}m)"/></svg>`;
  return d;
}
/** The two round eyepieces of binoculars, d px across, looking at (x, y): svg circles. */
const binocShapes = (x, y, d) => { const R = d / 2, o = R * 0.78; return `<circle cx="${(x - o).toFixed(1)}" cy="${y.toFixed(1)}" r="${R.toFixed(1)}"/><circle cx="${(x + o).toFixed(1)}" cy="${y.toFixed(1)}" r="${R.toFixed(1)}"/>`; };
/** Text in a corner of the stage, as a camera draws it over the picture. */
function hud(layer, k, css, text) {
  const d = layer(`inset: auto; font: 700 ${Math.max(8, 26 * k).toFixed(1)}px "Courier New", ui-monospace, monospace; color: #fff; letter-spacing: .06em; white-space: pre;
    text-shadow: 0 0 ${(3 * k).toFixed(1)}px rgba(255,255,255,.55), ${(2 * k).toFixed(1)}px ${(2 * k).toFixed(1)}px 0 rgba(0,0,0,.55); ${css}`);
  d.textContent = text;
  return d;
}

/** Draw the looks of this file that are on (on(g) as in stageFxInto) into host, a layer over a w × h stage. H: stageFxInto's helpers. */
export function stageFxMore2(host, fx, w, h, H) {
  const { layer, filters, on, particleLayer, noiseTile, sval, grainLayer } = H;
  const v = (q) => sval(fx, q) / 100, k = w / 1000, col = (q) => colour(fx[q], SPROPS[q].dflt);
  const rnd = (n, salt, make) => { const r = seeded(salt); return Array.from({ length: n }, () => make(r)); };
  const defs = defsIn(host);

  // ---- weather ----
  if (on('haze') && v('haze') > 0) { // hot air: what is behind bent by flowing noise, strongest near the ground
    const s = v('haze'), size = (20 + 220 * v('hazeSize')) * k, sp = 0.15 + 1.6 * v('hazeSpeed'), top = 100 - sval(fx, 'hazeHeight');
    const f = defs((id) => `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="${(1 / (size * 2.5)).toFixed(5)} ${(1 / size).toFixed(5)}" numOctaves="2" seed="1" result="a"/>
      <feTurbulence type="fractalNoise" baseFrequency="${(1 / (size * 2.5)).toFixed(5)} ${(1 / size).toFixed(5)}" numOctaves="2" seed="2" result="b"/>
      <feComposite in="a" in2="b" operator="arithmetic" k1="0" k2="1" k3="0" k4="0" result="n"/>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="${(s * 70 * k + 2).toFixed(2)}" xChannelSelector="R" yChannelSelector="G"/></filter>`);
    const [ta, tb] = f.querySelectorAll('feTurbulence'), mix = f.querySelector('feComposite');
    let seg = -1;
    animate(f, (now) => { // (the noise flows from one pattern into the next)
      const ph = (now / 1000) * sp, i = Math.floor(ph), u = ph - i, e = u * u * (3 - 2 * u);
      if (i !== seg) { seg = i; ta.setAttribute('seed', String((i % 997) + 1)); tb.setAttribute('seed', String(((i + 1) % 997) + 1)); }
      mix.setAttribute('k2', (1 - e).toFixed(3)); mix.setAttribute('k3', e.toFixed(3));
    });
    const m = `linear-gradient(to bottom, transparent ${Math.max(0, top - 5)}%, #000 ${Math.min(100, top + 30)}%)`;
    layer(`inset: -4%; backdrop-filter: url(#${f.id}); -webkit-backdrop-filter: url(#${f.id}); -webkit-mask-image: ${m}; mask-image: ${m}`); // (bigger than the stage: its edges pull in nothing)
    layer(`background: linear-gradient(to top, rgba(255, 190, 120, .5), transparent ${(sval(fx, 'hazeHeight') * 0.9).toFixed(0)}%); mix-blend-mode: soft-light; opacity: ${(0.8 * s).toFixed(3)}`);
  }
  if (on('sand') && v('sand') > 0) { // a wall of blown sand: the light goes yellow and flat, clouds of dust and streaks of grit race past
    const a = v('sand'), c = col('sandColor'), cr = hex2(c), wind = sval(fx, 'sandWind') / 100, dir = wind < 0 ? -1 : 1, sp = (120 + 900 * Math.abs(wind)) * k;
    filters.push(`sepia(${(0.45 * a).toFixed(3)}) saturate(${(1 - 0.25 * a).toFixed(3)}) contrast(${(1 - 0.25 * a).toFixed(3)})`);
    layer(`background: ${c}; opacity: ${(0.38 * a).toFixed(3)}`);
    for (const [i, sc, f2] of [[0, 1, 1], [1, 1.8, 0.55]]) {
      const tw = Math.round(700 * k * sc), th = Math.round(300 * k * sc);
      layer(`background: ${noiseTile('fog', c, tw, th)} 0 ${i * 30}% / ${tw}px ${th}px repeat; opacity: ${(0.85 * a * (i ? 0.7 : 1)).toFixed(3)};
        --dx: ${dir * tw}px; --dy: 0px; animation: stagefx-drift ${Math.max(0.6, tw / (sp * f2)).toFixed(2)}s linear infinite`);
    }
    const gs = rnd(Math.round(60 + 500 * a), 'sand', (r) => ({ x: r(), y: r(), z: 0.4 + r() * 0.8, ph: r() * 6.3 }));
    particleLayer(host, w, h, (ctx, t) => {
      ctx.strokeStyle = rgba(cr.map((q) => Math.min(255, q + 40)), 1); ctx.lineCap = 'round';
      for (const g of gs) {
        const L = (4 + 22 * Math.abs(wind)) * g.z * k, x = wrapTo(g.x * (w + 2 * L) + dir * t * sp * g.z, w + 2 * L) - L, y = wrapTo(g.y * h + Math.sin(t * 3 + g.ph) * 6 * k + t * 12 * k * g.z, h);
        ctx.globalAlpha = 0.25 + 0.45 * g.z; ctx.lineWidth = Math.max(0.5, 1.4 * g.z * k);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dir * L, y - L * 0.06); ctx.stroke();
      }
    });
  }
  if (on('hail') && v('hail') > 0) { // pellets falling hard and bouncing where they hit the ground
    const a = v('hail'), size = 0.3 + 1.6 * v('hailSize'), ground = (sval(fx, 'hailGround') / 100) * h, c = col('hailColor');
    filters.push(`brightness(${(1 - 0.1 * a).toFixed(3)}) saturate(${(1 - 0.2 * a).toFixed(3)})`);
    const ps = rnd(Math.round(20 + 220 * a), 'hail', (r) => ({ x: r(), o: r(), sp: 0.8 + r() * 0.5, s: 0.6 + r() * 0.8, bx: (r() * 2 - 1), bh: 0.4 + r() * 0.6 }));
    particleLayer(host, w, h, (ctx, t) => {
      ctx.fillStyle = c;
      for (const p of ps) {
        const T = 0.55 / p.sp + 0.35, ph = wrapTo(t / T + p.o, 1), R = Math.max(0.8, 2.6 * size * p.s * k), fall = 0.7;
        let x = p.x * w, y, al = 0.85;
        if (ph < fall) y = -R + (ground + R) * (ph / fall); // (falling, a streak behind it)
        else { const b = (ph - fall) / (1 - fall); y = ground - Math.sin(Math.PI * Math.min(1, b * 1.4)) * 26 * p.bh * size * k * (1 - b); x += p.bx * 22 * k * b; al = 0.85 * (1 - b); }
        ctx.globalAlpha = al; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
        if (ph < fall) { ctx.globalAlpha = 0.25; ctx.fillRect(x - R * 0.35, y - R * 7, R * 0.7, R * 6); }
      }
    });
  }
  if (on('drops') && v('drops') > 0) { // drops on the glass in front: each sits a while, grows, then runs down leaving a trail
    const a = v('drops'), size = 0.3 + 1.5 * v('dropsSize'), run = v('dropsRun'), mist = v('dropsMist');
    if (mist > 0) filters.push(`blur(${(mist * 3 * k).toFixed(2)}px) brightness(${(1 + 0.04 * mist).toFixed(3)}) contrast(${(1 - 0.15 * mist).toFixed(3)})`);
    if (mist > 0) layer(`background: rgba(225, 235, 245, ${(0.18 * mist).toFixed(3)})`);
    const ds = rnd(Math.round(6 + 60 * a), 'drops', (r) => ({ x: r(), y: r(), s: 0.35 + r() ** 2 * 1.3, o: r(), cyc: 4 + r() * 8, runs: r() < 0.35 + 0.6 * run, ph: r() * 6.3 }));
    particleLayer(host, w, h, (ctx, t) => {
      for (const d of ds) {
        const R0 = 20 * d.s * size * k, cyc = d.cyc / (0.4 + run), u = wrapTo(t / cyc + d.o, 1), slot = Math.floor(t / cyc + d.o);
        const r = seeded('drop' + slot + d.x), x = (d.runs ? r() : d.x) * w;
        let y = (d.runs ? r() * 0.7 : d.y) * h, R = R0 * (0.75 + 0.25 * Math.min(1, u * 2)), al = Math.min(1, u * 8, (1 - u) * 8);
        if (d.runs && run > 0 && u > 0.55) { // (runs down, leaving a thin wet trail)
          const g = (u - 0.55) / 0.45, dy = g * g * h * 0.45, wob = Math.sin(g * 12 + d.ph) * 3 * k;
          ctx.strokeStyle = `rgba(235, 245, 255, ${(0.16 * (1 - g)).toFixed(3)})`; ctx.lineWidth = R * 0.35; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + wob, y + dy / 2, x + wob * 0.5, y + dy); ctx.stroke();
          y += dy; R *= 0.85;
        }
        if (al <= 0.01) continue;
        ctx.globalAlpha = al;
        const g1 = ctx.createRadialGradient(x - R * 0.3, y - R * 0.35, R * 0.05, x, y, R); // (a lens: darker rim, bright glint at the top, light caught at the bottom)
        g1.addColorStop(0, 'rgba(255,255,255,.55)'); g1.addColorStop(0.25, 'rgba(220,235,250,.12)'); g1.addColorStop(0.8, 'rgba(40,60,80,.18)'); g1.addColorStop(1, 'rgba(20,30,45,.45)');
        ctx.fillStyle = g1; ctx.beginPath(); ctx.ellipse(x, y, R * 0.9, R, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(x + R * 0.1, y + R * 0.6, R * 0.45, R * 0.18, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    });
  }

  // ---- night and spooky ----
  if (on('candle') && v('candle') > 0) { // dark but for a warm, flickering pool of light round the candle
    const x = (sval(fx, 'candleX') / 100) * w, y = (sval(fx, 'candleY') / 100) * h, R = Math.max(4, (sval(fx, 'candleSize') / 100) * w), fl = v('candleFlicker'), c = col('candleColor'), dark = v('candle');
    filters.push(`saturate(${(1 - 0.2 * dark).toFixed(3)})`);
    const dk = layer(''), gl = layer('mix-blend-mode: soft-light'), gl2 = layer('mix-blend-mode: screen');
    const draw = (j) => {
      const r = R * (1 + 0.06 * fl * j), at = `circle at ${(x + 3 * k * j * fl).toFixed(1)}px ${y.toFixed(1)}px`;
      dk.style.background = `radial-gradient(${at}, transparent ${(r * 0.25).toFixed(1)}px, rgba(8, 4, 0, ${(0.55 * dark).toFixed(3)}) ${(r * 0.8).toFixed(1)}px, rgba(4, 2, 0, ${(0.95 * dark).toFixed(3)}) ${(r * 1.5).toFixed(1)}px)`;
      gl.style.background = `radial-gradient(${at}, ${c} 0, transparent ${(r * 1.1).toFixed(1)}px)`;
      gl2.style.background = `radial-gradient(${at}, ${rgba(hex2(c), 0.35 + 0.1 * j * fl)} 0, transparent ${(r * 0.35).toFixed(1)}px)`;
    };
    draw(0);
    if (fl > 0) { let last = 0, j = 0; animate(dk, (now) => { if (now - last < 50) return; last = now; const tt = now / 1000; j = 0.7 * j + 0.3 * (Math.sin(tt * 11) * 0.5 + Math.sin(tt * 17.3) * 0.3 + (Math.random() - 0.5) * 0.9); draw(j); }); }
  }
  if (on('police') && v('police') > 0) { // red and blue lights flashing from either side, in turns, on a darkened street
    const a = v('police'), sp = 0.4 + 2.2 * v('policeSpeed'), c1 = col('policeColor'), c2 = col('policeColor2'), dark = v('policeDark');
    if (dark > 0) { filters.push(`brightness(${(1 - 0.45 * dark).toFixed(3)}) saturate(${(1 - 0.3 * dark).toFixed(3)})`); layer(`background: #0a1030; mix-blend-mode: multiply; opacity: ${(0.45 * dark).toFixed(3)}`); }
    const L = layer(`background: radial-gradient(ellipse 70% 90% at 0% 45%, ${c1}, transparent 70%); mix-blend-mode: screen; opacity: 0`);
    const R = layer(`background: radial-gradient(ellipse 70% 90% at 100% 45%, ${c2}, transparent 70%); mix-blend-mode: screen; opacity: 0`);
    L._dyn = R._dyn = true;
    animate(L, (now) => { // (each side: two quick flashes, then the other side's turn)
      const ph = wrapTo((now / 1000) * sp, 1), flash = (p, s) => Math.max(0, 1 - Math.abs(p - s) / 0.11), K = host._k?.police ?? 1;
      L.style.opacity = (a * K * Math.max(flash(ph, 0.08), flash(ph, 0.24), 0.14)).toFixed(3);
      R.style.opacity = (a * K * Math.max(flash(ph, 0.58), flash(ph, 0.74), 0.14)).toFixed(3);
    });
  }
  if (on('spooky')) { // cold, sickly light, dark edges and glowing mist creeping along the ground
    const s = v('spooky'), c = col('spookyColor'), mist = v('spookyMist');
    if (s > 0) {
      filters.push(`saturate(${(1 - 0.55 * s).toFixed(3)}) brightness(${(1 - 0.25 * s).toFixed(3)}) contrast(${(1 + 0.15 * s).toFixed(3)})`);
      layer(`background: ${c}; mix-blend-mode: color; opacity: ${(0.28 * s).toFixed(3)}`);
      layer(`background: radial-gradient(ellipse at center, transparent 40%, rgba(2, 8, 6, ${(0.8 * s).toFixed(3)}) 100%)`);
    }
    if (mist > 0) {
      const m = 'linear-gradient(to bottom, transparent 55%, #000 90%)';
      for (const [i, sc, sp] of [[0, 1, 1], [1, 1.6, 0.6]]) {
        const tw = Math.round(800 * k * sc), th = Math.round(320 * k * sc);
        layer(`background: ${noiseTile('fog', c, tw, th)} 0 ${i * 40}% / ${tw}px ${th}px repeat; opacity: ${(0.9 * mist * (i ? 0.7 : 1)).toFixed(3)}; mix-blend-mode: screen;
          -webkit-mask-image: ${m}; mask-image: ${m}; --dx: ${i ? -tw : tw}px; --dy: 0px; animation: stagefx-drift ${(tw / (14 * k * sp)).toFixed(1)}s linear infinite`);
      }
    }
  }
  if (on('nvg') && v('nvg') > 0) { // the whole stage in bright phosphor green, fizzing, maybe framed by the goggles
    const a = v('nvg'), c = col('nvgColor');
    filters.push(`grayscale(${a.toFixed(3)}) brightness(${(1 + 0.7 * a).toFixed(3)}) contrast(${(1 + 0.25 * a).toFixed(3)})`);
    layer(`background: ${c}; mix-blend-mode: multiply; opacity: ${a.toFixed(3)}`);
    layer(`background: radial-gradient(ellipse at center, transparent 45%, rgba(0, 20, 0, ${(0.7 * a).toFixed(3)}) 100%)`);
    if (v('nvgGrain') > 0) grainLayer(v('nvgGrain') * a);
    if (v('nvgMask') > 0) { const d = holeLayer(layer, host, w, h, '#000', binocShapes(w / 2, h / 2, Math.min(w * 0.5, h * 1.02)), 18 * k); d.style.opacity = v('nvgMask').toFixed(3); }
  }
  if (on('heatcam') && v('heatcam') > 0) { // a heat camera's false colours over the whole stage: cold blue to white hot
    const a = v('heatcam'), heat = (sval(fx, 'heatcamHeat') / 100).toFixed(3);
    const T = { r: '0 0.12 0.55 0.92 1 1 1', g: '0 0 0 0.12 0.48 0.86 1', b: '0.12 0.58 0.72 0.3 0 0.12 1' }, L = '0.2126 0.7152 0.0722 0 0';
    const f = defs((id) => `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feColorMatrix in="SourceGraphic" type="matrix" values="${L}  ${L}  ${L}  0 0 0 1 0" result="l"/>
      <feComponentTransfer in="l" result="h"><feFuncR type="linear" slope="1" intercept="${heat}"/><feFuncG type="linear" slope="1" intercept="${heat}"/><feFuncB type="linear" slope="1" intercept="${heat}"/></feComponentTransfer>
      <feComponentTransfer in="h" result="t"><feFuncR type="table" tableValues="${T.r}"/><feFuncG type="table" tableValues="${T.g}"/><feFuncB type="table" tableValues="${T.b}"/></feComponentTransfer>
      <feComposite in="t" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${(1 - a).toFixed(3)}" k4="0"/></filter>`);
    filters.push(`url(#${f.id})`);
    layer(`background: radial-gradient(ellipse at center, transparent 55%, rgba(0, 0, 30, ${(0.45 * a).toFixed(3)}) 100%)`);
  }

  // ---- sci-fi and magic ----
  if (on('warp') && v('warp') > 0) { // stars streaking out from a point, longer and faster the further out
    const a = v('warp'), sp = 0.15 + 2.2 * v('warpSpeed'), cx = (sval(fx, 'warpX') / 100) * w, cy = (sval(fx, 'warpY') / 100) * h, c = hex2(col('warpColor')), far = Math.hypot(w, h);
    layer(`background: radial-gradient(circle at ${cx.toFixed(0)}px ${cy.toFixed(0)}px, rgba(10, 20, 60, ${(0.25 * a).toFixed(3)}), rgba(0, 0, 10, ${(0.55 * a).toFixed(3)}))`);
    const ss = rnd(Math.round(40 + 360 * a), 'warp', (r) => ({ ang: r() * Math.PI * 2, o: r(), s: 0.6 + r() * 0.9 }));
    particleLayer(host, w, h, (ctx, t) => {
      ctx.lineCap = 'round';
      for (const s of ss) {
        const u = wrapTo(t * sp * 0.35 * s.s + s.o, 1), d = far * u ** 2.2, len = Math.min(d, far * (0.02 + 0.5 * sp * 0.15) * u ** 1.4 * s.s), dx = Math.cos(s.ang), dy = Math.sin(s.ang);
        if (d < 2) continue;
        const g = ctx.createLinearGradient(cx + dx * (d - len), cy + dy * (d - len), cx + dx * d, cy + dy * d);
        g.addColorStop(0, rgba(c, 0)); g.addColorStop(1, rgba(c.map((q) => Math.min(255, q + 40)), Math.min(1, 0.2 + u * 1.5)));
        ctx.strokeStyle = g; ctx.lineWidth = Math.max(0.6, (0.6 + 2.4 * u) * s.s * k);
        ctx.beginPath(); ctx.moveTo(cx + dx * (d - len), cy + dy * (d - len)); ctx.lineTo(cx + dx * d, cy + dy * d); ctx.stroke();
      }
    }, 'mix-blend-mode: screen');
  }
  if (on('code') && v('code') > 0) { // columns of glowing characters raining down, each led by a bright one
    const a = v('code'), fs = Math.max(7, (8 + 30 * v('codeSize')) * k), sp = (3 + 30 * v('codeSpeed')) * fs * 0.12, c = hex2(col('codeColor'));
    if (v('codeDark') > 0) layer(`background: #000a04; opacity: ${(0.85 * v('codeDark')).toFixed(3)}`);
    const glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜ0123456789<>=+*', n = Math.max(1, Math.round((w / fs) * (0.25 + 0.75 * a)));
    const cols = rnd(n, 'code', (r) => ({ x: r(), o: r(), sp: 0.6 + r() * 0.9, len: 8 + Math.floor(r() * 18) }));
    particleLayer(host, w, h, (ctx, t) => {
      ctx.font = `${fs.toFixed(1)}px ui-monospace, "Courier New", monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (const cl of cols) {
        const x = Math.round(cl.x * (w / fs)) * fs + fs / 2, span = h + cl.len * fs, head = wrapTo(cl.o * span + t * sp * cl.sp, span), hr = Math.floor(head / fs);
        for (let i = 0; i < cl.len; i++) {
          const row = hr - i, y = row * fs;
          if (y < -fs || y > h) continue;
          const g = glyphs[Math.floor(Math.abs(Math.sin(row * 12.9898 + cl.x * 78.233 + Math.floor(t * 6 + i * 0.3) * 0.7)) * 43758) % glyphs.length];
          ctx.fillStyle = i === 0 ? 'rgba(230, 255, 235, .95)' : rgba(c, (1 - i / cl.len) * 0.9);
          ctx.fillText(g, x, y);
        }
      }
    }, `filter: drop-shadow(0 0 ${(3 * k).toFixed(1)}px ${rgba(c, 0.8)})`);
  }
  if (on('sparkle') && v('sparkle') > 0) { // four-pointed glints twinkling in and out as they drift up
    const a = v('sparkle'), size = 0.3 + 1.6 * v('sparkleSize'), dr = (4 + 60 * v('sparkleDrift')) * k, c = hex2(col('sparkleColor'));
    const ss = rnd(Math.round(10 + 110 * a), 'sparkle', (r) => ({ x: r(), y: r(), s: 0.4 + r() * 0.9, ph: r() * 6.3, tw: 0.6 + r() * 1.6, sw: r() * 6.3 }));
    particleLayer(host, w, h, (ctx, t) => {
      ctx.globalCompositeOperation = 'lighter';
      for (const s of ss) {
        const tw = Math.max(0, Math.sin(t * s.tw + s.ph)) ** 2, R = 18 * s.s * size * k * (0.3 + 0.7 * tw);
        if (tw < 0.02) continue;
        const x = wrapTo(s.x * w + Math.sin(t * 0.4 + s.sw) * 20 * k, w), y = wrapTo(s.y * h - t * dr * s.s, h);
        ctx.fillStyle = rgba(c, tw); ctx.beginPath(); // (a four-pointed star, its points thin)
        for (let i = 0; i < 8; i++) { const ang = (i * Math.PI) / 4 + t * 0.3, rr = i % 2 ? R * 0.18 : R; ctx.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr); }
        ctx.fill();
        const g = ctx.createRadialGradient(x, y, 0, x, y, R * 0.8);
        g.addColorStop(0, rgba([255, 255, 255], tw)); g.addColorStop(1, rgba(c, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 0.8, 0, Math.PI * 2); ctx.fill();
      }
    });
  }
  if (on('fireworks') && v('fireworks') > 0) { // shells rising from below and bursting into falling, fading sparks, one after another
    const a = v('fireworks'), size = 0.4 + 1.4 * v('fireworksSize'), low = v('fireworksLow') * h, every = 2.6 - 2.1 * a, life = 3.2, rise = 1;
    const pal = ['#ff4f6d', '#ffc93c', '#3cc8ff', '#b77dff', '#3ddc84', '#ff8a3d', '#ffffff', '#ff6ad5'];
    particleLayer(host, w, h, (ctx, t) => {
      ctx.globalCompositeOperation = 'lighter';
      const s0 = Math.floor(t / every);
      for (let slot = s0 - Math.ceil((life + rise) / every); slot <= s0; slot++) {
        const at = t - slot * every;
        if (at < 0 || at > life + rise) continue;
        const r = seeded('fw' + slot), bx = (0.12 + 0.76 * r()) * w, by = (0.12 + 0.7 * r()) * low, x0 = bx + (r() - 0.5) * 0.15 * w, c = hex2(pal[(r() * pal.length) | 0]);
        const c2 = r() < 0.4 ? hex2(pal[(r() * pal.length) | 0]) : c, n = 40 + ((r() * 40) | 0), R = (90 + 90 * r()) * size * k;
        if (at < rise) { // (the shell climbing, a spark trail behind it)
          const u = 1 - (1 - at / rise) ** 2, x = x0 + (bx - x0) * u, y = h + 10 * k + (by - h - 10 * k) * u;
          ctx.fillStyle = rgba([255, 230, 190], 0.9); ctx.beginPath(); ctx.arc(x, y, 2.2 * k + 0.6, 0, Math.PI * 2); ctx.fill();
          for (let i = 1; i < 6; i++) { const ui = Math.max(0, u - i * 0.03); ctx.fillStyle = rgba([255, 200, 140], 0.5 - i * 0.08); ctx.beginPath(); ctx.arc(x0 + (bx - x0) * ui, h + (by - h) * ui, 1.4 * k + 0.4, 0, Math.PI * 2); ctx.fill(); }
          continue;
        }
        const u = (at - rise) / life, fade = (1 - u) ** 1.5;
        if (u < 0.08) { const g = ctx.createRadialGradient(bx, by, 0, bx, by, R * 0.6); g.addColorStop(0, rgba([255, 255, 240], 0.8 * (1 - u / 0.08))); g.addColorStop(1, rgba(c, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, R * 0.6, 0, Math.PI * 2); ctx.fill(); }
        for (let i = 0; i < n; i++) { // (each spark flies out, slows, falls, twinkles and fades)
          const ang = (i / n) * Math.PI * 2 + r() * 0.1, sp = 0.75 + 0.25 * Math.sin(i * 7.1), out = R * sp * (1 - Math.exp(-4 * u)), drop = 120 * size * k * u * u;
          const x = bx + Math.cos(ang) * out, y = by + Math.sin(ang) * out + drop, tw = 0.65 + 0.35 * Math.sin(at * 30 + i);
          const cc = i % 2 ? c : c2;
          ctx.fillStyle = rgba(cc, fade * tw); ctx.beginPath(); ctx.arc(x, y, Math.max(0.7, 2 * k * (1 - 0.5 * u)), 0, Math.PI * 2); ctx.fill();
          if (u < 0.5) { ctx.strokeStyle = rgba(cc, fade * 0.35); ctx.lineWidth = Math.max(0.5, k); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(bx + Math.cos(ang) * out * 0.8, by + Math.sin(ang) * out * 0.8 + drop * 0.7); ctx.stroke(); }
        }
      }
    });
  }

  // ---- camera views (last: they frame everything else) ----
  if (on('cctv') && v('cctv') > 0) { // a cheap security camera: grey, grainy, rounded at the edges, with its number, REC and a running clock
    const a = v('cctv'), fish = v('cctvFish');
    filters.push(`grayscale(${(0.9 * a).toFixed(3)}) contrast(${(1 + 0.3 * a).toFixed(3)}) brightness(${(1 - 0.05 * a).toFixed(3)}) blur(${(0.6 * a * k).toFixed(2)}px)`);
    layer(`background: ${col('cctvTint')}; mix-blend-mode: multiply; opacity: ${(0.6 * a).toFixed(3)}`);
    const lh = Math.max(2, h / 240);
    layer(`background: repeating-linear-gradient(to bottom, rgba(0,0,0,${(0.25 * a).toFixed(3)}) 0 ${(lh / 2).toFixed(1)}px, transparent ${(lh / 2).toFixed(1)}px ${lh.toFixed(1)}px)`);
    grainLayer(0.8 * a);
    if (fish > 0) layer(`background: radial-gradient(ellipse 75% 75% at center, transparent ${(70 - 25 * fish).toFixed(0)}%, rgba(0,0,0,${(0.9 * fish).toFixed(3)}) 100%)`);
    const b = 40 * k, br = `${(2.5 * k).toFixed(1)}px solid rgba(255,255,255,.7)`, corner = (pos, s) => layer(`inset: auto; ${pos}; width: ${b}px; height: ${b}px; ${s}`);
    corner(`left: 5%; top: 7%`, `border-left: ${br}; border-top: ${br}`); corner(`right: 5%; top: 7%`, `border-right: ${br}; border-top: ${br}`);
    corner(`left: 5%; bottom: 7%`, `border-left: ${br}; border-bottom: ${br}`); corner(`right: 5%; bottom: 7%`, `border-right: ${br}; border-bottom: ${br}`);
    hud(layer, k, `left: 7.5%; top: 9%`, `CAM ${pad2(Math.round(sval(fx, 'cctvCam')))}`);
    const rec = hud(layer, k, `right: 7.5%; top: 9%`, '● REC');
    const clock = hud(layer, k, `left: 7.5%; bottom: 9%`, '');
    let last = -1;
    animate(clock, (now) => {
      const s = Math.floor(now / 1000);
      rec.style.visibility = Math.floor(now / 600) % 2 ? 'hidden' : '';
      if (s === last) return;
      last = s;
      const d = new Date(), T = (2 * 3600 + 14 * 60 + 7 + s) % 86400;
      clock.textContent = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}  ${pad2(Math.floor(T / 3600))}:${pad2(Math.floor(T / 60) % 60)}:${pad2(T % 60)}`;
    });
  }
  if (on('vhs') && v('vhs') > 0) { // a home video camera: soft, bled, over-bright colours, a noisy tracking band, PLAY and a date stamp
    const a = v('vhs'), noise = v('vhsNoise'), yr = Math.round(sval(fx, 'vhsYear')), r = seeded('vhs' + yr);
    const f = defs((id) => `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feOffset in="SourceGraphic" dx="${(-4 * a * k - 0.5).toFixed(2)}" result="l"/><feOffset in="SourceGraphic" dx="${(4 * a * k + 0.5).toFixed(2)}" result="rr"/>
      <feColorMatrix in="l" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="R"/>
      <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="G"/>
      <feColorMatrix in="rr" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="B"/>
      <feComposite in="R" in2="G" operator="arithmetic" k2="1" k3="1" result="RG"/><feComposite in="RG" in2="B" operator="arithmetic" k2="1" k3="1"/></filter>`);
    filters.push(`url(#${f.id}) saturate(${(1 + 0.35 * a).toFixed(3)}) contrast(${(1 - 0.1 * a).toFixed(3)}) brightness(${(1 + 0.08 * a).toFixed(3)}) blur(${(0.9 * a * k).toFixed(2)}px)`);
    layer(`background: linear-gradient(to bottom, rgba(255, 240, 220, .12), rgba(40, 20, 60, .12)); mix-blend-mode: soft-light; opacity: ${a.toFixed(3)}`);
    if (noise > 0) {
      const lines = rnd(14, 'vhsn', (q) => ({ y: q(), o: q(), l: 0.2 + q() * 0.8 }));
      particleLayer(host, w, h, (ctx, t) => { // (the tracking band rolling slowly up, and a few white flecks of tape noise)
        const by = h * (1 - wrapTo(t * 0.05, 1.2)) , bh = 18 * k + 26 * k * noise;
        ctx.fillStyle = `rgba(255,255,255,${(0.09 * noise).toFixed(3)})`; ctx.fillRect(0, by, w, bh);
        for (let i = 0; i < 70 * noise; i++) { const x = Math.random() * w, y = by + Math.random() * bh; ctx.fillStyle = `rgba(255,255,255,${(0.3 + Math.random() * 0.6).toFixed(2)})`; ctx.fillRect(x, y, (4 + Math.random() * 30) * k, Math.max(1, 1.5 * k)); }
        for (const ln of lines) { if (Math.sin(t * 3 + ln.o * 40) < 0.85) continue; ctx.fillStyle = `rgba(255,255,255,${(0.25 * noise).toFixed(3)})`; ctx.fillRect(ln.o * w * 0.5, ln.y * h, ln.l * w, Math.max(1, 1.2 * k)); }
      });
    }
    const mons = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], mo = mons[(r() * 12) | 0], dd = 1 + ((r() * 28) | 0), hh = 1 + ((r() * 12) | 0), mm = (r() * 60) | 0;
    hud(layer, k, `left: 6%; top: 7%`, 'PLAY ▶');
    hud(layer, k, `right: 6%; top: 7%`, 'SP');
    hud(layer, k, `left: 6%; bottom: 7%; line-height: 1.25`, `${r() < 0.5 ? 'AM' : 'PM'} ${hh}:${pad2(mm)}\n${mo}. ${dd} ${yr}`);
  }
  if (on('binoc')) { // two round eyepieces, the rest dark
    const d = (sval(fx, 'binocSize') / 100) * w, x = (sval(fx, 'binocX') / 100) * w, y = (sval(fx, 'binocY') / 100) * h;
    holeLayer(layer, host, w, h, col('binocColor'), binocShapes(x, y, d), (1 + 30 * v('binocSoft')) * k);
    layer(`background: radial-gradient(circle at ${(x - d * 0.39).toFixed(0)}px ${y.toFixed(0)}px, transparent ${(d * 0.42).toFixed(0)}px, rgba(0,0,0,.3) ${(d * 0.5).toFixed(0)}px, transparent ${(d * 0.52).toFixed(0)}px),
      radial-gradient(circle at ${(x + d * 0.39).toFixed(0)}px ${y.toFixed(0)}px, transparent ${(d * 0.42).toFixed(0)}px, rgba(0,0,0,.3) ${(d * 0.5).toFixed(0)}px, transparent ${(d * 0.52).toFixed(0)}px)`);
  }
  if (on('scope')) { // one round view, darkening to its rim, maybe with crosshairs
    const d = (sval(fx, 'scopeSize') / 100) * w, x = (sval(fx, 'scopeX') / 100) * w, y = (sval(fx, 'scopeY') / 100) * h, R = d / 2, cr = v('scopeCross');
    layer(`background: radial-gradient(circle at ${x.toFixed(0)}px ${y.toFixed(0)}px, transparent ${(R * 0.7).toFixed(0)}px, rgba(0,0,0,.45) ${(R * 0.98).toFixed(0)}px, transparent ${(R * 1.02).toFixed(0)}px)`);
    holeLayer(layer, host, w, h, col('scopeColor'), `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${R.toFixed(1)}"/>`, 2.5 * k);
    if (cr > 0) {
      const c = `rgba(0,0,0,${(0.85 * cr).toFixed(3)})`, lw = Math.max(1, 2 * k), gap = R * 0.08;
      const d2 = layer('');
      d2.innerHTML = `<svg xmlns="${SVGNS}" width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="position:absolute;inset:0"><g stroke="${c}" stroke-width="${lw}" fill="none">
        <path d="M${x - R} ${y}H${x - gap}M${x + gap} ${y}H${x + R}M${x} ${y - R}V${y - gap}M${x} ${y + gap}V${y + R}"/>
        ${[-3, -2, -1, 1, 2, 3].map((i) => `<path d="M${x + i * R * 0.18} ${y - R * 0.03}V${y + R * 0.03}M${x - R * 0.03} ${y + i * R * 0.18}H${x + R * 0.03}"/>`).join('')}
        <circle cx="${x}" cy="${y}" r="${(R * 0.5).toFixed(1)}" stroke-opacity=".5"/></g></svg>`;
    }
  }
  if (on('keyhole')) { // peeking through an old keyhole: a round top over a flared slot
    const S = (sval(fx, 'keyholeSize') / 100) * h, x = (sval(fx, 'keyholeX') / 100) * w, y = (sval(fx, 'keyholeY') / 100) * h, R = S * 0.27, top = y - S / 2 + R;
    const path = `<circle cx="${x.toFixed(1)}" cy="${top.toFixed(1)}" r="${R.toFixed(1)}"/><path d="M${(x - R * 0.42).toFixed(1)} ${(top + R * 0.5).toFixed(1)}L${(x - R * 0.85).toFixed(1)} ${(y + S / 2).toFixed(1)}H${(x + R * 0.85).toFixed(1)}L${(x + R * 0.42).toFixed(1)} ${(top + R * 0.5).toFixed(1)}Z"/>`;
    holeLayer(layer, host, w, h, col('keyholeColor'), path, (1 + 25 * v('keyholeSoft')) * k);
    layer(`background: radial-gradient(circle at ${x.toFixed(0)}px ${y.toFixed(0)}px, transparent ${(S * 0.3).toFixed(0)}px, rgba(0,0,0,.35) ${(S * 0.7).toFixed(0)}px)`);
  }
}
