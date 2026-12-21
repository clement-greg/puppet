// Stage looks: effects over the whole stage, a scene's own (film, old TV, rain, fog, …).
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { SPROPS } from '../shared/catalog.mjs';
import { CUSTOM, customGrade, overlayCss, paramsFrom, particleSettings, strengthOf } from '../shared/custom-effects.mjs';
import { $, colour, seeded } from './util.mjs';
import { hasLookAnim, hasLookTimes, hex2, lookFxAt, lookLevel, lookSpan } from './animation.mjs';
import { artShown, scene } from './state.mjs';
import { menuAt } from './lightbox.mjs';
import { save } from './shows.mjs';
import { actorsEl, stageEl } from './stage.mjs';
import { running } from './playback.mjs';
import { editLookTime, fmtT, lookSettingCtl, removeLook, renderTimeline, tl } from './timeline.mjs';
import { animate } from './svg-filters.mjs';
import { openEffectExplorer } from './effect-explorer.mjs';
import { evLast, renderStageEvents } from './stage-events.mjs';
import { stageFxMore2 } from './stage-looks-more.mjs';

// ---- stage looks: effects over the whole stage, a scene's own (scene.stageFx = { prop: value }; a look is on while it has a value there) ----
// They are drawn in a layer over the puppets and art (#stage-fx): grain, vignette, scanlines and rays as overlays, and the colour changes as
// a backdrop filter of what is behind it. They aren't keyframed: a scene has its look, and the next scene can have another.
export var STAGE_FX_GROUPS = [['film', 'Film look'], ['tv', 'Old TV'], ['rays', 'Light rays'], ['rain', 'Rain'], ['snow', 'Snow'], ['leaves', 'Falling leaves'], ['confetti', 'Confetti'],
  ['fog', 'Fog'], ['water', 'Underwater'], ['tod', 'Time of day'], ['letterbox', 'Letterbox'], ['bokeh', 'Bokeh lights'], ['flare', 'Lens flare'], ['dream', 'Dream'],
  ['fireflies', 'Fireflies'], ['embers', 'Embers'], ['dust', 'Dust motes'], ['lamp', 'Stage spotlight'],
  ['stars', 'Starry sky'], ['disco', 'Disco lights'], ['search', 'Searchlights'], ['aurora', 'Northern lights'], ['clouds', 'Drifting clouds'],
  ['cctv', 'Security camera'], ['vhs', 'Camcorder'], ['binoc', 'Binoculars'], ['scope', 'Telescope'], ['keyhole', 'Keyhole'],
  ['haze', 'Heat haze'], ['sand', 'Sandstorm'], ['hail', 'Hail'], ['drops', 'Raindrops on the lens'],
  ['police', 'Police lights'], ['candle', 'Candlelight'], ['spooky', 'Spooky'], ['nvg', 'Night vision'], ['heatcam', 'Heat camera'],
  ['warp', 'Hyperspace'], ['code', 'Code rain'], ['sparkle', 'Magic sparkles'], ['fireworks', 'Fireworks']];
export var STAGE_FX_HELP = { film: 'Grain, flicker, a vignette and a faded tint, like old film', tv: 'Scanlines, a rounded glass screen and a rolling bar, like an old television', rays: 'Beams of light spilling across the stage from a window or a lamp',
  rain: 'Slanting rain streaking down, and the light a little greyer', snow: 'Snowflakes drifting down and swaying', leaves: 'Leaves or petals tumbling down on the wind',
  confetti: 'Coloured confetti fluttering down: a party, a win', fog: 'Fog drifting across, thickest near the ground', water: 'A blue-green tint, rippling light and rising bubbles',
  tod: 'The light of an hour of the day: dawn, golden afternoon, sunset or night', letterbox: 'Black bars top and bottom, like a wide cinema screen',
  bokeh: 'Soft circles of out-of-focus light floating in front', flare: 'A camera lens catching a bright light: a glow, a streak and rings', dream: 'Soft focus and a hazy glow round the edges: a dream or a memory',
  fireflies: 'Little lights wandering and blinking in the dark: a summer night, a magic wood', embers: 'Sparks rising on the heat, with the glow of a fire below: a campfire, a forge, a burning city',
  dust: 'Specks of dust hanging and turning in the light: an attic, an old library, a sunbeam', lamp: 'A pool of light on the stage with the rest in the dark: a follow-spot, a solo, a torch',
  stars: 'Twinkling stars across the sky, and now and then a shooting star: a night out, a wish, outer space', disco: 'Coloured spots sweeping over a darkened stage, with glints from a mirror ball: a party, a dance-off',
  search: 'Beams of light swinging across the sky from below: a premiere, a prison break, a city at night',
  aurora: 'Curtains of green and violet light rippling across the night sky: the far north, a magic night, another world',
  clouds: 'Soft clouds drifting across the sky on the wind: a summer\'s day, a daydream, time passing',
  cctv: 'A cheap security camera: grey and grainy, dark round the edges, with its number, REC and a running clock: a heist, a break-in, caught on tape',
  vhs: 'An old home video: soft, bled, over-bright colours, a noisy tracking band, PLAY and a date stamp: a memory, found footage',
  binoc: 'Looking through binoculars: two round eyepieces with the rest in the dark. Keyframe where they look to scan about',
  scope: 'Looking through a telescope: one round view darkening to its rim, with crosshairs if you like: a lookout, a stakeout, a spy',
  keyhole: 'Peeking through an old keyhole in a dark door: snooping, a secret, what is going on in there',
  haze: 'Hot air shimmering up from the ground, bending what is behind it: a desert, a hot road, a forge',
  sand: 'A sandstorm: the light gone yellow and flat, dust clouds and grit racing past on the wind',
  hail: 'Hailstones falling hard and bouncing where they hit the ground',
  drops: 'Raindrops on the camera\'s glass, now and then running down, the stage behind a little misted: a rainy window, a sad car ride',
  police: 'Red and blue lights flashing in turns from either side on a darkened street: the police are here',
  candle: 'A warm, flickering pool of candlelight with the room in the dark round it: a ghost story, a power cut, a dinner for two',
  spooky: 'Cold, sickly light, dark edges and glowing mist creeping along the ground: a haunted house, a graveyard, a curse',
  nvg: 'The whole stage seen through night-vision goggles: bright green and fizzing, framed by the goggles if you like',
  heatcam: 'The whole stage seen through a heat camera: false colours from cold blue to white hot',
  warp: 'Stars streaking out from a point as the ship jumps to light speed: space travel, a time machine, a big launch',
  code: 'Columns of glowing characters raining down the screen: hacking, inside the computer, a digital world',
  sparkle: 'Little four-pointed glints twinkling in and out as they float up: magic, a fairy, something precious',
  fireworks: 'Fireworks going up and bursting in the sky one after another: a celebration, New Year, a happy ending' };
/** A canvas over the stage, w × h px, redrawn about 60 times a second by draw(ctx, seconds) while it is on the page. */
function particleLayer(host, w, h, draw, css = '') {
  const dpr = Math.min(2, devicePixelRatio || 1), cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w * dpr)); cv.height = Math.max(1, Math.round(h * dpr));
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;' + css;
  host.appendChild(cv);
  const ctx = cv.getContext('2d');
  animate(cv, (now) => { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h); draw(ctx, now / 1000); });
  return cv;
}
const wrapTo = (v, m) => ((v % m) + m) % m;
/** A colour lighter (f > 0) or darker (f < 0) by f, as rgb(). */
const shadeHex = (c, f) => `rgb(${hex2(c).map((v) => Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f))).join(', ')})`;
/** A seamless tile (as a data URL) of soft noise in colour c, for fog (soft) or caustics (bright ridges). */
var noiseTiles = new Map();
function noiseTile(kind, c, W, H) {
  const id = `${kind}|${c}|${W}|${H}`;
  if (!noiseTiles.has(id)) { if (noiseTiles.size > 60) noiseTiles.clear(); noiseTiles.set(id, makeNoiseTile(kind, c, W, H)); }
  return noiseTiles.get(id);
}
function makeNoiseTile(kind, c, W, H) {
  const [r, g, b] = hex2(c).map((v) => (v / 255).toFixed(3));
  const f = kind === 'fog' ? `<feTurbulence type="fractalNoise" baseFrequency="${(4 / W).toFixed(4)} ${(5 / H).toFixed(4)}" numOctaves="4" stitchTiles="stitch" seed="3"/><feColorMatrix type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  1.9 0 0 0 -0.6"/>`
    : `<feTurbulence type="turbulence" baseFrequency="${(6 / W).toFixed(4)}" numOctaves="2" stitchTiles="stitch" seed="8"/><feColorMatrix type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  -4 0 0 0 1.1"/>`;
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><filter id="f" x="0" y="0" width="100%" height="100%">${f}</filter><rect width="100%" height="100%" filter="url(#f)"/></svg>`)}")`;
}
/** The weather, lights and grades among a scene's looks (stageFxInto draws the rest): into host, a layer over a w × h stage. Adds backdrop filters to filters. */
function stageFxMore(host, fx, w, h, layer, filters, on) {
  const v = (k) => sval(fx, k) / 100, k = w / 1000, col = (key) => colour(fx[key], SPROPS[key].dflt);
  const rnd = (n, salt, make) => { const r = seeded(salt); return Array.from({ length: n }, () => make(r)); };
  if (on('tod')) { // the light of an hour: warm near dawn and sunset, dark blue at night, none at midday
    const hr = sval(fx, 'todHour'), a = v('todAmount'), dist = (x) => Math.min(Math.abs(hr - x), 24 - Math.abs(hr - x));
    const night = Math.max(0, Math.min(1, (6 - dist(0)) / 3)), gold = Math.max(Math.exp(-(((hr - 6.5) / 1.6) ** 2)), Math.exp(-(((hr - 18.3) / 1.8) ** 2))) * (1 - night);
    if (night + gold > 0.01) {
      filters.push(`brightness(${(1 - 0.45 * night * a + 0.04 * gold * a).toFixed(3)}) saturate(${(1 - 0.45 * night * a + 0.2 * gold * a).toFixed(3)})`);
      if (night > 0.01) layer(`background: #1b2f78; mix-blend-mode: multiply; opacity: ${(0.55 * night * a).toFixed(3)}`);
      if (gold > 0.01) layer(`background: linear-gradient(to bottom, #ff6a3d, #ffb14a 55%, #ffd9a0); mix-blend-mode: soft-light; opacity: ${(0.85 * gold * a).toFixed(3)}`);
      if (night > 0.2) layer(`background: radial-gradient(ellipse at center, transparent 50%, rgba(5, 10, 30, ${(0.55 * night * a).toFixed(3)}) 100%)`);
    }
  }
  if (on('water')) {
    const c = col('waterColor');
    if (v('water') > 0) {
      filters.push(`saturate(${(1 - 0.25 * v('water')).toFixed(3)})`);
      layer(`background: ${c}; mix-blend-mode: color; opacity: ${(0.32 * v('water')).toFixed(3)}`);
      layer(`background: linear-gradient(to bottom, transparent 20%, ${c}); mix-blend-mode: multiply; opacity: ${(0.4 * v('water')).toFixed(3)}`);
    }
    if (v('waterLight') > 0) for (const [i, sc, dur] of [[0, 1, 14], [1, 1.6, 21]]) {
      const tw = Math.round(420 * k * sc), th = Math.round(300 * k * sc);
      layer(`background: ${noiseTile('caustic', '#e9fbff', tw, th)} 0 0 / ${tw}px ${th}px; mix-blend-mode: soft-light; opacity: ${(0.9 * v('waterLight')).toFixed(3)};
        -webkit-mask-image: linear-gradient(to bottom, #000, transparent 85%); mask-image: linear-gradient(to bottom, #000, transparent 85%);
        --dx: ${i ? -tw : tw}px; --dy: ${i ? th : -th}px; animation: stagefx-drift ${dur}s linear infinite`);
    }
    if (v('waterBubbles') > 0) {
      const bs = rnd(Math.round(4 + 40 * v('waterBubbles')), 'bubbles', (r) => ({ x: r(), y: r(), sp: 0.5 + r(), s: 0.5 + r() * 1.6, ph: r() * 6.3 }));
      particleLayer(host, w, h, (ctx, t) => {
        ctx.strokeStyle = 'rgba(235, 252, 255, .75)'; ctx.fillStyle = 'rgba(235, 252, 255, .18)'; ctx.lineWidth = Math.max(0.6, 1.1 * k);
        for (const b of bs) {
          const R = b.s * 4 * k, y = h + R - wrapTo(b.y * (h + 2 * R) + t * b.sp * 70 * k, h + 2 * R), x = b.x * w + Math.sin(t * 2.2 + b.ph) * 6 * k;
          ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      });
    }
  }
  if (on('fog') && v('fog') > 0) {
    const top = 100 - sval(fx, 'fogHeight'), c = col('fogColor'), mask = `linear-gradient(to bottom, transparent ${Math.max(0, top - 10)}%, #000 ${Math.min(100, top + 35)}%)`;
    for (const [i, sc, sp] of [[0, 1, 1], [1, 1.7, 0.6]]) {
      const tw = Math.round(900 * k * sc), th = Math.round(360 * k * sc), pxs = Math.max(1, sval(fx, 'fogSpeed')) * 0.6 * k * sp;
      layer(`background: ${noiseTile('fog', c, tw, th)} 0 ${i ? 20 : 0}% / ${tw}px ${th}px repeat; opacity: ${(0.95 * v('fog') * (i ? 0.7 : 1)).toFixed(3)};
        -webkit-mask-image: ${mask}; mask-image: ${mask}; --dx: ${i ? tw : -tw}px; --dy: 0px; animation: stagefx-drift ${(tw / pxs).toFixed(1)}s linear infinite`);
    }
    layer(`background: linear-gradient(to bottom, transparent ${top}%, ${c}); opacity: ${(0.45 * v('fog')).toFixed(3)}`);
  }
  if (on('rain') && v('rain') > 0) {
    filters.push(`brightness(${(1 - 0.12 * v('rain')).toFixed(3)}) saturate(${(1 - 0.25 * v('rain')).toFixed(3)})`);
    const drops = rnd(Math.round(30 + 420 * v('rain')), 'rain', (r) => ({ x: r(), y: r(), sp: 0.75 + r() * 0.5, len: 0.6 + r() * 0.8, a: 0.25 + r() * 0.5 }));
    const tan = Math.tan((sval(fx, 'rainWind') * Math.PI) / 180), speed = (450 + 14 * sval(fx, 'rainSpeed')) * k, c = col('rainColor'), span = h * Math.abs(tan) + 40 * k;
    particleLayer(host, w, h, (ctx, t) => {
      ctx.strokeStyle = c; ctx.lineWidth = Math.max(0.6, 1.3 * k); ctx.lineCap = 'round';
      for (const d of drops) {
        const L = d.len * 26 * k, dist = d.sp * speed * t, y = wrapTo(d.y * (h + L) + dist, h + L), x = wrapTo(d.x * (w + span) + dist * tan, w + span) - span / 2;
        const len = Math.hypot(1, tan);
        ctx.globalAlpha = d.a; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - (tan / len) * L, y - L / len); ctx.stroke();
      }
    });
  }
  if (on('snow') && v('snow') > 0) {
    const flakes = rnd(Math.round(20 + 300 * v('snow')), 'snow', (r) => ({ x: r(), y: r(), z: 0.4 + r() * 0.9, ph: r() * 6.3, sw: 0.6 + r() * 0.9 }));
    const size = sval(fx, 'snowSize') / 40, wind = sval(fx, 'snowWind'), c = col('snowColor');
    particleLayer(host, w, h, (ctx, t) => {
      ctx.fillStyle = c;
      for (const f of flakes) {
        const R = Math.max(0.6, f.z * 2.2 * size * k), y = wrapTo(f.y * (h + 4 * R) + t * f.z * 55 * k, h + 4 * R) - 2 * R;
        const x = wrapTo(f.x * (w + 40 * k) + t * wind * 0.8 * f.z * k + Math.sin(t * f.sw + f.ph) * 14 * k, w + 40 * k) - 20 * k;
        ctx.globalAlpha = 0.55 + 0.4 * (f.z - 0.4); ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
      }
    });
  }
  if (on('leaves') && v('leaves') > 0) {
    const base = col('leavesColor'), cs = [base, shadeHex(base, 0.25), shadeHex(base, -0.25), shadeHex(base, 0.1), shadeHex(base, -0.4)];
    const ls = rnd(Math.round(4 + 46 * v('leaves')), 'leaves', (r) => ({ x: r(), y: r(), z: 0.5 + r() * 0.8, ph: r() * 6.3, sw: 0.5 + r() * 0.7, spin: (r() * 2 - 1) * 2.2, fl: 1 + r() * 2.5, c: (r() * cs.length) | 0 }));
    const size = sval(fx, 'leavesSize') / 50, wind = sval(fx, 'leavesWind');
    particleLayer(host, w, h, (ctx, t) => {
      for (const l of ls) {
        const L = 9 * l.z * size * k, y = wrapTo(l.y * (h + 6 * L) + t * l.z * 70 * k, h + 6 * L) - 3 * L;
        const x = wrapTo(l.x * (w + 80 * k) + t * wind * 1.1 * l.z * k + Math.sin(t * l.sw + l.ph) * 40 * k, w + 80 * k) - 40 * k;
        ctx.save(); ctx.translate(x, y); ctx.rotate(l.ph + t * l.spin); ctx.scale(Math.cos(t * l.fl + l.ph), 1);
        ctx.fillStyle = cs[l.c]; ctx.beginPath(); ctx.moveTo(0, -L); ctx.quadraticCurveTo(L * 0.75, 0, 0, L); ctx.quadraticCurveTo(-L * 0.75, 0, 0, -L); ctx.fill();
        ctx.strokeStyle = 'rgba(0, 0, 0, .25)'; ctx.lineWidth = Math.max(0.5, 0.08 * L); ctx.beginPath(); ctx.moveTo(0, -L * 0.85); ctx.lineTo(0, L * 1.15); ctx.stroke();
        ctx.restore();
      }
    });
  }
  if (on('confetti') && v('confetti') > 0) {
    const pal = ['#ff4f6d', '#ffc93c', '#3cc8ff', '#7d5cff', '#3ddc84', '#ff8a3d', '#ffffff'];
    const ps = rnd(Math.round(15 + 220 * v('confetti')), 'confetti', (r) => ({ x: r(), y: r(), z: 0.6 + r() * 0.7, ph: r() * 6.3, sw: 1 + r() * 2, spin: (r() * 2 - 1) * 4, fl: 3 + r() * 6, c: pal[(r() * pal.length) | 0] }));
    const size = sval(fx, 'confettiSize') / 45, speed = (40 + 2.4 * sval(fx, 'confettiSpeed')) * k;
    particleLayer(host, w, h, (ctx, t) => {
      for (const p of ps) {
        const s = 5 * p.z * size * k, y = wrapTo(p.y * (h + 8 * s) + t * p.z * speed, h + 8 * s) - 4 * s, x = wrapTo(p.x * w + Math.sin(t * p.sw + p.ph) * 18 * k, w);
        ctx.save(); ctx.translate(x, y); ctx.rotate(p.ph + t * p.spin); ctx.scale(1, Math.cos(t * p.fl + p.ph));
        ctx.fillStyle = p.c; ctx.fillRect(-s * 0.6, -s, s * 1.2, s * 2); ctx.restore();
      }
    });
  }
  if (on('bokeh') && v('bokeh') > 0) {
    const c = hex2(col('bokehColor')), bs = rnd(Math.round(4 + 36 * v('bokeh')), 'bokeh', (r) => ({ x: r(), y: r(), r: 0.5 + r(), ph: r() * 6.3, vx: r() * 2 - 1, vy: r() * 2 - 1, tint: r() * 0.35 }));
    const size = sval(fx, 'bokehSize') / 50, drift = sval(fx, 'bokehDrift') * 0.5 * k;
    particleLayer(host, w, h, (ctx, t) => {
      for (const b of bs) {
        const R = b.r * 38 * size * k, x = wrapTo(b.x * (w + 2 * R) + t * drift * b.vx, w + 2 * R) - R, y = wrapTo(b.y * (h + 2 * R) + t * drift * b.vy * 0.6, h + 2 * R) - R;
        const a = 0.18 + 0.22 * (0.5 + 0.5 * Math.sin(t * 0.8 + b.ph)), [rr, gg, bb] = c.map((q, i) => Math.round(q + (255 - q) * b.tint * (i === 2 ? 1 : 0.4)));
        const g = ctx.createRadialGradient(x, y, 0, x, y, R);
        g.addColorStop(0, `rgba(${rr}, ${gg}, ${bb}, ${(a * 0.7).toFixed(3)})`); g.addColorStop(0.82, `rgba(${rr}, ${gg}, ${bb}, ${a.toFixed(3)})`); g.addColorStop(0.92, `rgba(${rr}, ${gg}, ${bb}, ${(a * 1.25).toFixed(3)})`); g.addColorStop(1, `rgba(${rr}, ${gg}, ${bb}, 0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
      }
    }, 'mix-blend-mode: screen; filter: blur(' + (1.5 * k).toFixed(1) + 'px)');
  }
  if (on('flare') && v('flare') > 0) {
    const fx0 = (sval(fx, 'flareX') / 100) * w, fy0 = (sval(fx, 'flareY') / 100) * h, c = col('flareColor'), a = v('flare');
    const g = layer(`mix-blend-mode: screen; opacity: ${a.toFixed(3)}; animation: stagefx-pulse 3.2s ease-in-out infinite alternate`);
    const blob = (x, y, d, bg) => { const e = document.createElement('div'); e.style.cssText = `position:absolute;left:${(x - d / 2).toFixed(1)}px;top:${(y - d / 2).toFixed(1)}px;width:${d.toFixed(1)}px;height:${d.toFixed(1)}px;border-radius:50%;background:${bg}`; g.appendChild(e); return e; };
    blob(fx0, fy0, 0.55 * w, `radial-gradient(circle, rgba(255,255,255,.95) 0, ${c} 7%, transparent 45%)`);
    const st = blob(fx0, fy0, 1.3 * w, `linear-gradient(90deg, transparent, ${c} 35%, #fff 50%, ${c} 65%, transparent)`);
    Object.assign(st.style, { height: (0.012 * w).toFixed(1) + 'px', top: (fy0 - 0.006 * w).toFixed(1) + 'px', borderRadius: '50%', opacity: '0.8' });
    const cx = w / 2, cy = h / 2;
    for (const [t2, d, ring, hue] of [[0.45, 0.05, false, c], [0.75, 0.11, true, '#9fd8ff'], [1.15, 0.04, false, '#b8ffcf'], [1.4, 0.16, true, c], [1.75, 0.07, false, '#ffb0e0']]) {
      const x = fx0 + (cx - fx0) * t2 * 1.6, y = fy0 + (cy - fy0) * t2 * 1.6;
      blob(x, y, d * w, ring ? `radial-gradient(circle, transparent 58%, ${hue} 68%, transparent 72%)` : `radial-gradient(circle, ${hue}, transparent 70%)`).style.opacity = '0.45';
    }
  }
  if (on('dream')) {
    const d = v('dream'), e = v('dreamEdge'), c = col('dreamColor');
    if (d > 0) {
      filters.push(`brightness(${(1 + 0.08 * d).toFixed(3)}) contrast(${(1 - 0.12 * d).toFixed(3)}) saturate(${(1 - 0.12 * d).toFixed(3)})`);
      const m = `radial-gradient(ellipse at center, transparent ${(60 - 45 * e).toFixed(0)}%, #000 ${(100 - 25 * e).toFixed(0)}%)`;
      layer(`backdrop-filter: blur(${(d * 9 * k).toFixed(1)}px); -webkit-backdrop-filter: blur(${(d * 9 * k).toFixed(1)}px); -webkit-mask-image: ${m}; mask-image: ${m}`);
    }
    if (e > 0) layer(`background: radial-gradient(ellipse at center, transparent ${(55 - 35 * e).toFixed(0)}%, ${c} 100%); mix-blend-mode: screen; opacity: ${(0.85 * e).toFixed(3)}`);
  }
  if (on('dust') && v('dust') > 0) {
    const c = hex2(col('dustColor')), ds = rnd(Math.round(20 + 220 * v('dust')), 'dust', (r) => ({ x: r(), y: r(), z: 0.3 + r() * 0.9, p: Array.from({ length: 4 }, () => r() * 6.3), tw: 0.3 + r() * 1.2 }));
    const size = sval(fx, 'dustSize') / 35, drift = 0.15 + sval(fx, 'dustDrift') / 60;
    particleLayer(host, w, h, (ctx, t) => {
      for (const d of ds) { // (each drifts on slow waves of its own and catches the light now and then)
        const T = t * drift, x = wrapTo(d.x * w + (Math.sin(T * 0.31 + d.p[0]) * 60 + Math.sin(T * 0.77 + d.p[1]) * 18 + T * 6) * d.z * k, w), y = wrapTo(d.y * h + (Math.sin(T * 0.23 + d.p[2]) * 40 + Math.sin(T * 0.61 + d.p[3]) * 14 - T * 3) * d.z * k, h);
        const a = (0.25 + 0.55 * Math.max(0, Math.sin(t * d.tw + d.p[0])) ** 2) * (0.5 + 0.5 * d.z), R = Math.max(0.5, d.z * 1.5 * size * k);
        ctx.fillStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a.toFixed(3)})`; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
      }
    });
  }
  if (on('embers') && v('embers') > 0) {
    const c = col('embersColor'), cr = hex2(c), glow = v('embersGlow');
    if (glow > 0) { // (a warm light from below: tinted, then lit)
      layer(`background: linear-gradient(to top, ${c}, transparent 45%); opacity: ${(0.35 * glow).toFixed(3)}; animation: stagefx-flick 1.7s ease-in-out infinite alternate`);
      layer(`background: linear-gradient(to top, ${c}, transparent 65%); mix-blend-mode: screen; opacity: ${Math.min(1, 1.1 * glow).toFixed(3)}; animation: stagefx-flick 2.3s ease-in-out infinite alternate-reverse`);
    }
    const es = rnd(Math.round(10 + 150 * v('embers')), 'embers', (r) => ({ x: r(), y: r(), sp: 0.5 + r() * 0.9, s: 0.5 + r() * 1.1, ph: r() * 6.3, wg: 0.8 + r() * 2.2, fl: 4 + r() * 9 }));
    const wind = sval(fx, 'embersWind');
    particleLayer(host, w, h, (ctx, t) => {
      ctx.globalCompositeOperation = 'lighter';
      for (const e of es) { // (they rise, wiggle on the heat, flicker, and die away towards the top)
        const span = h * 1.1, rise = wrapTo(e.y * span + t * e.sp * 90 * k, span), y = h + 10 * k - rise, life = rise / span;
        const x = wrapTo(e.x * (w + 120 * k) + rise * wind * 0.006 + Math.sin(t * e.wg + e.ph) * 9 * k, w + 120 * k) - 60 * k;
        const a = Math.min(1, 1.3 * (1 - life) ** 1.2 * (0.6 + 0.4 * Math.sin(t * e.fl + e.ph))), R = Math.max(1, e.s * 3.8 * k * (1 - 0.5 * life));
        if (a < 0.02) continue;
        const g = ctx.createRadialGradient(x, y, 0, x, y, R * 2.5);
        g.addColorStop(0, `rgba(255, 240, 200, ${a.toFixed(3)})`); g.addColorStop(0.3, `rgba(${cr[0]}, ${cr[1]}, ${cr[2]}, ${(a * 0.8).toFixed(3)})`); g.addColorStop(1, `rgba(${cr[0]}, ${cr[1]}, ${cr[2]}, 0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 2.5, 0, Math.PI * 2); ctx.fill();
      }
    });
  }
  if (on('fireflies') && v('fireflies') > 0) {
    const c = hex2(col('firefliesColor')), fs = rnd(Math.round(4 + 56 * v('fireflies')), 'fireflies', (r) => ({ x: r(), y: 0.15 + r() * 0.8, p: Array.from({ length: 5 }, () => r() * 6.3), bl: 0.25 + r() * 0.5, z: 0.6 + r() * 0.6 }));
    const size = sval(fx, 'firefliesSize') / 45, sp = 0.1 + sval(fx, 'firefliesSpeed') / 70;
    particleLayer(host, w, h, (ctx, t) => {
      for (const f of fs) { // (wandering on slow loops, each glowing up and fading on its own beat)
        const T = t * sp, x = f.x * w + (Math.sin(T * 0.9 + f.p[0]) * 70 + Math.sin(T * 2.1 + f.p[1]) * 22) * k, y = f.y * h + (Math.sin(T * 0.7 + f.p[2]) * 45 + Math.sin(T * 1.9 + f.p[3]) * 16) * k;
        const a = Math.max(0, Math.sin(t * f.bl * 2.4 + f.p[4])) ** 1.6, R = Math.max(4, 24 * f.z * size * k);
        if (a < 0.02) continue;
        const g = ctx.createRadialGradient(x, y, 0, x, y, R);
        g.addColorStop(0, `rgba(255, 255, 235, ${a.toFixed(3)})`); g.addColorStop(0.16, `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${(a * 0.95).toFixed(3)})`); g.addColorStop(0.45, `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${(a * 0.25).toFixed(3)})`); g.addColorStop(1, `rgba(${c[0]}, ${c[1]}, ${c[2]}, 0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
      }
    }, 'mix-blend-mode: screen');
  }
  if (on('stars') && v('stars') > 0) {
    const c = hex2(col('starsColor')), low = v('starsLow') * h, tw = v('starsTwinkle'), shoot = v('starsShoot');
    const ss = rnd(Math.round(30 + 370 * v('stars')), 'stars', (r) => { const big = r() < 0.06; return { x: r() * w, y: low * r() ** 1.35, s: big ? 1.6 + r() * 1.2 : 0.4 + r() * 0.9, big, ph: r() * 6.3, sp: 1.5 + r() * 4, b: 0.45 + r() * 0.55 }; });
    const every = 9 - 7.5 * shoot; // (seconds between shooting stars)
    particleLayer(host, w, h, (ctx, t) => {
      for (const s of ss) {
        const a = s.b * (1 - tw * 0.75 * (0.5 + 0.5 * Math.sin(t * s.sp + s.ph))) * (1 - (s.y / Math.max(1, low)) ** 4), R = s.s * Math.max(0.6, k);
        if (a < 0.02) continue;
        ctx.fillStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a.toFixed(3)})`; ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, Math.PI * 2); ctx.fill();
        if (s.big) { // (a glint: a little cross of light)
          const L = R * 5 * a;
          ctx.strokeStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${(a * 0.6).toFixed(3)})`; ctx.lineWidth = Math.max(0.5, R * 0.35);
          ctx.beginPath(); ctx.moveTo(s.x - L, s.y); ctx.lineTo(s.x + L, s.y); ctx.moveTo(s.x, s.y - L); ctx.lineTo(s.x, s.y + L); ctx.stroke();
        }
      }
      if (shoot > 0) { // one at a time, each from its own place, across 0.9 s at the start of its slot
        const slot = Math.floor(t / every), u = (t - slot * every) / 0.9;
        if (u < 1) {
          const r = seeded('shoot' + slot), x0 = (0.1 + 0.8 * r()) * w, y0 = (0.05 + 0.3 * r()) * low, dir = r() < 0.5 ? -1 : 1, len = (0.25 + 0.2 * r()) * w;
          const hx = x0 + dir * len * u, hy = y0 + len * 0.35 * u, tail = len * 0.35 * Math.min(1, u * 3), fade = Math.sin(Math.PI * u);
          const g = ctx.createLinearGradient(hx, hy, hx - dir * tail, hy - tail * 0.35);
          g.addColorStop(0, `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${fade.toFixed(3)})`); g.addColorStop(1, `rgba(${c[0]}, ${c[1]}, ${c[2]}, 0)`);
          ctx.strokeStyle = g; ctx.lineWidth = Math.max(1, 2.2 * k); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx - dir * tail, hy - tail * 0.35); ctx.stroke();
        }
      }
    }, 'mix-blend-mode: screen');
  }
  if (on('disco') && (v('disco') > 0 || v('discoDim') > 0)) {
    const dim = v('discoDim'), sp = 0.1 + v('discoSpeed') * 1.4, R = (40 + 170 * v('discoSize')) * k;
    if (dim > 0) layer(`background: rgb(8, 4, 24); opacity: ${(0.8 * dim).toFixed(3)}`);
    const hues = ['#ff2e88', '#2ee6ff', '#ffe12e', '#7a2eff', '#2eff7a', '#ff7a2e'];
    const spots = rnd(Math.round(2 + 12 * v('disco')), 'disco', (r) => ({ p: Array.from({ length: 4 }, () => r() * 6.3), f: [0.3 + r() * 0.5, 0.25 + r() * 0.45], c: hex2(hues[Math.floor(r() * hues.length)]), s: 0.7 + r() * 0.6 }));
    const glints = rnd(Math.round(20 + 60 * v('disco')), 'glint', (r) => ({ x: r(), y: r(), ph: r() * 6.3, s: 0.6 + r() * 1.2 }));
    particleLayer(host, w, h, (ctx, t) => {
      ctx.globalCompositeOperation = 'lighter';
      for (const s of spots) { // (each on a slow loop of its own about the stage)
        const T = t * sp, x = w * (0.5 + 0.45 * Math.sin(T * s.f[0] + s.p[0])), y = h * (0.55 + 0.4 * Math.sin(T * s.f[1] + s.p[1])), rr = R * s.s;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
        g.addColorStop(0, `rgba(${s.c.join(', ')}, 0.75)`); g.addColorStop(0.55, `rgba(${s.c.join(', ')}, 0.45)`); g.addColorStop(1, `rgba(${s.c.join(', ')}, 0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, rr, rr * 0.8, 0, 0, Math.PI * 2); ctx.fill();
      }
      for (const gl of glints) { // (the mirror ball's glints, turning slowly across)
        const x = wrapTo(gl.x * w + t * sp * 60 * k, w), y = gl.y * h, a = 0.5 + 0.5 * Math.sin(t * 3 + gl.ph);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.65 * a).toFixed(3)})`; ctx.beginPath(); ctx.arc(x, y, Math.max(0.8, gl.s * 2.2 * k), 0, Math.PI * 2); ctx.fill();
      }
    }, 'mix-blend-mode: screen');
  }
  if (on('search') && v('search') > 0) {
    const a = v('search'), n = Math.max(1, Math.round(sval(fx, 'searchCount'))), sp = 0.15 + v('searchSpeed') * 1.2, c = hex2(col('searchColor'));
    layer(`background: linear-gradient(to top, rgba(10, 16, 40, ${(0.35 * a).toFixed(3)}), rgba(5, 8, 25, ${(0.2 * a).toFixed(3)}))`);
    const beams = rnd(n, 'search', (r) => ({ ph: r() * 6.3, f: 0.7 + r() * 0.6, sw: 0.35 + r() * 0.25 }));
    particleLayer(host, w, h, (ctx, t) => {
      ctx.globalCompositeOperation = 'lighter';
      const len = Math.hypot(w, h) * 1.1;
      beams.forEach((b, i) => { // (each swings to and fro on a beat of its own, from a lamp below the stage)
        const x = ((i + 0.5) / n) * w, y = h + 20 * k, ang = Math.sin(t * sp * b.f + b.ph) * b.sw, half = 0.08;
        ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
        const g = ctx.createLinearGradient(0, 0, 0, -len);
        g.addColorStop(0, `rgba(${c.join(', ')}, ${(0.7 * a).toFixed(3)})`); g.addColorStop(0.5, `rgba(${c.join(', ')}, ${(0.34 * a).toFixed(3)})`); g.addColorStop(1, `rgba(${c.join(', ')}, 0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-6 * k, 0); ctx.lineTo(-len * half, -len); ctx.lineTo(len * half, -len); ctx.lineTo(6 * k, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
        const gl = ctx.createRadialGradient(x, h, 0, x, h, 70 * k);
        gl.addColorStop(0, `rgba(${c.join(', ')}, ${(0.8 * a).toFixed(3)})`); gl.addColorStop(1, `rgba(${c.join(', ')}, 0)`);
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, h, 70 * k, 0, Math.PI * 2); ctx.fill();
      });
    }, `mix-blend-mode: screen; filter: blur(${(2.5 * k).toFixed(1)}px)`);
  }
  if (on('aurora') && v('aurora') > 0) { // curtains of light: columns drawn from one strip of colour, each as tall and bright as the ribbon is there
    const a = v('aurora'), low = v('auroraLow') * h, sp = 0.1 + v('auroraSpeed') * 1.4, c1 = hex2(col('auroraColor')), c2 = hex2(col('auroraColor2'));
    const strip = document.createElement('canvas');
    strip.width = 2; strip.height = 128;
    const sx = strip.getContext('2d'), sg = sx.createLinearGradient(0, 0, 0, 128);
    sg.addColorStop(0, `rgba(${c2.join(', ')}, 0)`); sg.addColorStop(0.3, `rgba(${c2.join(', ')}, 0.55)`); sg.addColorStop(0.7, `rgba(${c1.join(', ')}, 0.9)`); sg.addColorStop(0.92, `rgba(${c1.join(', ')}, 1)`); sg.addColorStop(1, `rgba(${c1.join(', ')}, 0)`);
    sx.fillStyle = sg; sx.fillRect(0, 0, 2, 128);
    const ribbons = rnd(3, 'aurora', (r) => ({ ph: r() * 6.3, f: (1.5 + r() * 2.5) / w, s: 0.3 + r() * 0.5, y: 0.45 + r() * 0.4, hh: 0.35 + r() * 0.35, b: 0.5 + r() * 0.5 }));
    const step = Math.max(2, 3 * k);
    particleLayer(host, w, h, (ctx, t) => {
      ctx.globalCompositeOperation = 'lighter';
      const T = t * sp;
      for (const rb of ribbons) for (let x = 0; x < w; x += step) {
        const yb = low * (rb.y + 0.12 * Math.sin(x * rb.f * 6.3 + T * rb.s + rb.ph) + 0.05 * Math.sin(x * rb.f * 17 - T * 1.3 + rb.ph * 2));
        const br = (0.55 + 0.45 * Math.sin(x * rb.f * 23 + T * 2.1 + rb.ph)) * (0.6 + 0.4 * Math.sin(x * rb.f * 4 - T * 0.7)), hh = low * rb.hh * (0.7 + 0.3 * br);
        const al = a * rb.b * br * Math.min(1, x / (w * 0.08), (w - x) / (w * 0.08)) * 0.85;
        if (al < 0.01) continue;
        ctx.globalAlpha = al; ctx.drawImage(strip, x, yb - hh, step + 0.5, hh);
      }
      ctx.globalAlpha = 1;
    }, `mix-blend-mode: screen; filter: blur(${(5 * k).toFixed(1)}px)`);
  }
  if (on('clouds') && v('clouds') > 0) { // soft clouds, each drawn once as a sprite of puffs and slid across on the wind, the far ones smaller, paler and slower
    const n = Math.round(2 + 12 * v('clouds')), low = v('cloudsLow') * h, size = 0.3 + 1.4 * v('cloudsSize'), wind = (4 + 70 * v('cloudsSpeed')) * k, c = hex2(col('cloudsColor'));
    const clouds = rnd(n, 'clouds', (r) => {
      const z = 0.45 + 0.55 * r(), cw = (150 + 200 * r()) * size * z * k, ch = cw * (0.38 + 0.12 * r()), cv = document.createElement('canvas');
      cv.width = Math.ceil(cw); cv.height = Math.ceil(ch);
      const cx = cv.getContext('2d');
      for (let i = 0; i < 9; i++) { // (puffs along a low dome, the middle ones biggest)
        const u = (i + 0.5) / 9, R = ch * (0.22 + 0.26 * Math.sin(Math.PI * u)) * (0.8 + 0.4 * r()), px = cw * (0.12 + 0.76 * u), py = ch * 0.72 - R * 0.55;
        const g = cx.createRadialGradient(px, py - R * 0.2, 0, px, py, R);
        g.addColorStop(0, `rgba(${c.join(', ')}, 0.95)`); g.addColorStop(0.6, `rgba(${c.map((q) => Math.round(q * 0.93)).join(', ')}, 0.75)`); g.addColorStop(1, `rgba(${c.map((q) => Math.round(q * 0.85)).join(', ')}, 0)`);
        cx.fillStyle = g; cx.beginPath(); cx.arc(px, py, R, 0, Math.PI * 2); cx.fill();
      }
      return { cv, cw, ch, z, x: r(), y: r() };
    }).sort((p, q) => p.z - q.z);
    particleLayer(host, w, h, (ctx, t) => {
      for (const cl of clouds) {
        const span = w + cl.cw, x = wrapTo(cl.x * span + t * wind * cl.z, span) - cl.cw, y = Math.max(0, low - cl.ch) * cl.y;
        ctx.globalAlpha = 0.55 + 0.45 * cl.z; ctx.drawImage(cl.cv, x, y, cl.cw, cl.ch);
      }
      ctx.globalAlpha = 1;
    });
  }
  stageFxMore2(host, fx, w, h, { layer, filters, on, particleLayer, noiseTile, sval, grainLayer: (op) => grainLayer(layer, w, op) });
  if (on('lamp') && v('lamp') > 0) { // a pool of light: dark round it, a little of its colour in it
    const x = (sval(fx, 'lampX') / 100) * w, y = (sval(fx, 'lampY') / 100) * h, R = Math.max(2, (sval(fx, 'lampSize') / 100) * w), s2 = v('lampSoft'), c = col('lampColor');
    const r0 = R * (1 - 0.85 * s2), r1 = R * (1 + 0.6 * s2) + 1, at = `circle at ${x.toFixed(1)}px ${y.toFixed(1)}px`;
    layer(`background: radial-gradient(${at}, transparent ${r0.toFixed(1)}px, rgba(0, 0, 0, ${(0.97 * v('lamp')).toFixed(3)}) ${r1.toFixed(1)}px)`);
    layer(`background: radial-gradient(${at}, ${c} 0, transparent ${r1.toFixed(1)}px); mix-blend-mode: soft-light; opacity: 0.7`);
  }
  if (on('letterbox') && v('letterbox') > 0) { // (last: over everything)
    const c = col('letterboxColor'), bh = (v('letterbox') * 100).toFixed(2);
    layer(`inset: 0 0 auto 0; height: ${bh}%; background: ${c}`); layer(`inset: auto 0 0 0; height: ${bh}%; background: ${c}`);
  }
}
export var stageFxProps = (g) => Object.keys(SPROPS).filter((k) => SPROPS[k].g === g);
export var stageFxOn = (fx, g) => stageFxProps(g).some((k) => fx?.[k] !== undefined);
export var sval = (fx, k) => fx?.[k] ?? SPROPS[k].dflt;
var grainTiles = null;
function makeGrainTiles() { // (a few tiles of noise, swapped and shifted each frame: far cheaper than drawing noise over the whole stage)
  return Array.from({ length: 4 }, () => {
    const N = 160, cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const c = cv.getContext('2d'), im = c.createImageData(N, N);
    for (let i = 0; i < N * N; i++) { const v = 128 + (Math.random() - 0.5) * 230; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
    c.putImageData(im, 0, 0);
    return `url(${cv.toDataURL()})`;
  });
}
/** A layer of film grain over a stage w px wide, at opacity op, flickering about 24 times a second. */
function grainLayer(layer, w, op) {
  grainTiles ||= makeGrainTiles();
  const g = layer(`mix-blend-mode: overlay; opacity: ${op.toFixed(3)}; background-size: ${Math.max(60, w / 6).toFixed(0)}px`);
  let last = 0;
  animate(g, (now) => { if (now - last < 42) return; last = now; g.style.backgroundImage = grainTiles[(Math.random() * 4) | 0]; g.style.backgroundPosition = `${(Math.random() * 160) | 0}px ${(Math.random() * 160) | 0}px`; });
  return g;
}
/** Draw the stage looks fx into host (a layer over a stage w × h px). */
export function stageFxInto(host, fx, w, h) {
  host.replaceChildren();
  host._k = {}; host._plain = true;
  const layer = (css) => {
    const d = document.createElement('div'); d.style.cssText = 'position:absolute;inset:0;pointer-events:none;' + css; host.appendChild(d);
    if (/animation:/.test(css)) d.style.animationDelay = `${-(performance.now() / 1000).toFixed(3)}s`; // (on the page's clock, so a redraw, as a keyframed setting changes, doesn't jump)
    return d;
  };
  // every layer a look draws is tagged with it (data-g, and its own opacity as _op), so applyLookTimes can fade each look by itself
  let cur = '';
  const tag = () => { for (const c of host.children) if (!c.dataset.g) { c.dataset.g = cur; c._op = c.style.opacity === '' ? 1 : +c.style.opacity; } };
  const on = (g) => { if (!stageFxOn(fx, g)) return false; tag(); cur = g; return true; };
  const v = (k) => sval(fx, k) / 100, filters = { list: [], push: (f) => filters.list.push([cur, f]) };
  if (on('film')) {
    if (v('filmTone') > 0) filters.push(`sepia(${(v('filmTone') * 0.8).toFixed(2)}) contrast(${(1 + 0.12 * v('filmTone')).toFixed(3)})`);
    if (v('filmVignette') > 0) layer(`background: radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${(0.85 * v('filmVignette')).toFixed(3)}) 100%)`);
    if (v('filmGrain') > 0) grainLayer(layer, w, 0.6 * v('filmGrain'));
    if (v('filmFlicker') > 0) {
      const fl = layer('background: #000; opacity: 0'), a = v('filmFlicker');
      fl._dyn = true; // (sets its own opacity: applyLookTimes leaves it, and it follows host._k.film)
      let last = 0;
      animate(fl, (now) => { if (now - last < 42) return; last = now; fl.style.opacity = (Math.random() * 0.14 * a * (host._k?.film ?? 1)).toFixed(3); });
    }
  }
  if (on('tv')) {
    if (v('tvGlow') > 0) filters.push(`saturate(${(1 + 0.6 * v('tvGlow')).toFixed(2)}) contrast(${(1 + 0.15 * v('tvGlow')).toFixed(2)}) brightness(${(1 + 0.08 * v('tvGlow')).toFixed(2)})`);
    if (v('tvLines') > 0) { const lh = Math.max(2, h / 180); layer(`background: repeating-linear-gradient(to bottom, rgba(0,0,0,${(0.45 * v('tvLines')).toFixed(3)}) 0 ${(lh / 2).toFixed(1)}px, transparent ${(lh / 2).toFixed(1)}px ${lh.toFixed(1)}px)`); }
    if (v('tvRoll') > 0) layer(`inset: auto 0; top: -25%; height: 22%; background: linear-gradient(to bottom, transparent, rgba(255,255,255,${(0.1 * v('tvRoll')).toFixed(3)}) 50%, transparent); animation: stagefx-roll 6s linear infinite`);
    if (v('tvCurve') > 0) { const c = v('tvCurve'); layer(`border-radius: ${(c * 7).toFixed(1)}% / ${(c * 11).toFixed(1)}%; box-shadow: 0 0 0 ${Math.max(w, h)}px #000, inset 0 0 ${(c * w * 0.08).toFixed(0)}px rgba(0,0,0,.75)`); }
  }
  if (on('rays')) {
    const n = Math.round(sval(fx, 'raysCount')), step = 360 / n, lit = step * 0.35, col = colour(fx.raysColor, SPROPS.raysColor.dflt);
    const ox = (sval(fx, 'raysX') + 50) / 2, oy = (sval(fx, 'raysY') + 50) / 2; // (in the ray layer, which is twice the stage and centred on it, so it can swing)
    const mask = `radial-gradient(circle at ${ox}% ${oy}%, #000 0, transparent 45%)`;
    layer(`inset: -50%; background: repeating-conic-gradient(from 0deg at ${ox}% ${oy}%, ${col} 0deg ${lit.toFixed(2)}deg, transparent ${(lit * 1.6).toFixed(2)}deg ${step.toFixed(2)}deg);
      -webkit-mask-image: ${mask}; mask-image: ${mask}; filter: blur(${(w * 0.006).toFixed(1)}px); mix-blend-mode: screen; opacity: ${(0.7 * v('rays')).toFixed(3)};
      transform-origin: ${ox}% ${oy}%; --sway: ${(v('raysSway') * 4).toFixed(2)}deg; animation: stagefx-sway 9s ease-in-out infinite alternate`);
  }
  stageFxMore(host, fx, w, h, layer, filters, on);
  for (const c of CUSTOM.values()) if (c.def.kind === 'look' && on(c.def.id)) customLookInto(host, c, fx, w, h, layer, filters);
  tag();
  const byLook = new Map();
  for (const [g, f] of filters.list) byLook.set(g, [...(byLook.get(g) || []), f]);
  for (const [g, fs] of [...byLook].reverse()) { // (under the others: one layer per look, so each can fade by itself)
    const b = layer(`backdrop-filter: ${fs.join(' ')}; -webkit-backdrop-filter: ${fs.join(' ')}`);
    b.dataset.g = g; b._op = 1; host.prepend(b);
  }
}
/** Fade each stage look on the stage to how much of it shows in scene sc at time t (sc.lookTimes): its layers' opacity, hidden at 0. */
export function applyLookTimes(sc, t = 0) {
  const host = document.getElementById('stage-fx');
  if (!host) return;
  const timed = hasLookTimes(sc);
  if (!timed && host._plain) return;
  host._plain = !timed; host._k = {};
  for (const c of host.children) {
    const g = c.dataset.g;
    if (!g) continue;
    const k = (host._k[g] ??= timed ? lookLevel(sc, g, t) : 1);
    if (!c._dyn) c.style.opacity = +((c._op ?? 1) * k).toFixed(3);
    c.style.visibility = k > 0 ? '' : 'hidden';
  }
}
/** A custom stage look (shared/custom-effects.mjs): its colour grade (a backdrop filter), its overlays and its particle streams. */
function customLookInto(host, c, fx, w, h, layer, filters) {
  const env = paramsFrom(c, fx), s = strengthOf(c, fx), k = w / 1000, id = c.def.id;
  if (s <= 0) return;
  const gr = customGrade(c, env, k, s);
  if (gr.length) filters.push(gr.join(' '));
  for (const l of c.layers || []) {
    const op = (t) => { const v = l.opacity ? l.opacity({ ...env, t }) : 1; return Math.max(0, Math.min(1, typeof v === 'number' && Number.isFinite(v) ? v : 1)) * s; };
    const d = layer(`background: ${overlayCss(l, env)};${l.blend ? ` mix-blend-mode: ${l.blend};` : ''} opacity: ${op(performance.now() / 1000).toFixed(3)}`);
    if (l.liveOpacity) { d._dyn = true; animate(d, (now) => { d.style.opacity = (op(now / 1000) * (host._k?.[id] ?? 1)).toFixed(3); }); }
  }
  for (const p of c.particles || []) particleStream(host, w, h, particleSettings(p, env), s);
}
/** A stream of particles over a w × h stage: q from particleSettings (sizes and speeds in px on a 1000 px stage), s × how many. */
function particleStream(host, w, h, q, s) {
  const k = w / 1000, n = Math.round(q.count * s), m = (q.size * 4 + q.wobble) * k + 10, rnd = seeded(`${q.shape}|${q.from}|${q.count}|${q.angle}`);
  const dir = (a) => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
  const ps = Array.from({ length: n }, () => {
    const a = q.angle + (rnd() - 0.5) * q.spread, [dx, dy] = dir(a), v = Math.max(0, q.speed * (0.7 + 0.6 * rnd())) * k;
    const size = Math.max(0.3, q.size * (1 - (q.sizeVary / 100) * rnd()) * k), col = q.colors[Math.floor(rnd() * q.colors.length)];
    return { a, dx, dy, v, size, col, rx: rnd(), ry: rnd(), age: rnd(), ph: rnd() * Math.PI * 2, rot: rnd() * 360 };
  });
  const span = { top: h + 2 * m, bottom: h + 2 * m, left: w + 2 * m, right: w + 2 * m, everywhere: Math.max(w, h) * 0.5 };
  const shapes = {
    dot: (c, r) => { c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill(); },
    square: (c, r) => c.fillRect(-r, -r, 2 * r, 2 * r),
    ring: (c, r) => { c.lineWidth = Math.max(0.6, r * 0.3); c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke(); },
    streak: (c, r) => { c.lineWidth = Math.max(0.6, r * 0.35); c.lineCap = 'round'; c.beginPath(); c.moveTo(-r * 3, 0); c.lineTo(r * 3, 0); c.stroke(); },
    flake: (c, r) => { c.lineWidth = Math.max(0.6, r * 0.22); c.lineCap = 'round'; c.beginPath(); for (let i = 0; i < 3; i++) { const a = (i * Math.PI) / 3; c.moveTo(-Math.cos(a) * r, -Math.sin(a) * r); c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.stroke(); },
    star: (c, r) => { c.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, rr = i % 2 ? r * 0.28 : r; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } c.closePath(); c.fill(); },
    spark: (c, r) => { c.lineWidth = Math.max(0.6, r * 0.25); c.lineCap = 'round'; c.beginPath(); c.moveTo(-r, 0); c.lineTo(r, 0); c.moveTo(0, -r); c.lineTo(0, r); c.stroke(); c.beginPath(); c.arc(0, 0, r * 0.3, 0, Math.PI * 2); c.fill(); },
    heart: (c, r) => { c.beginPath(); c.moveTo(0, r * 0.9); c.bezierCurveTo(-r * 1.4, -r * 0.1, -r * 0.7, -r * 1.2, 0, -r * 0.45); c.bezierCurveTo(r * 0.7, -r * 1.2, r * 1.4, -r * 0.1, 0, r * 0.9); c.fill(); },
    leaf: (c, r) => { c.beginPath(); c.ellipse(0, 0, r, r * 0.45, 0, 0, Math.PI * 2); c.fill(); },
  };
  const draw = shapes[q.shape] || shapes.dot;
  particleLayer(host, w, h, (ctx, t) => {
    for (const p of ps) {
      let x, y, fade = 1;
      if (q.from === 'everywhere') { // (anywhere on the stage, drifting a little way and fading in and out)
        const life = span.everywhere / Math.max(1, p.v || 1), age = (t / Math.max(0.5, life) + p.age) % 1, dist = p.v ? age * span.everywhere : 0;
        x = p.rx * w + p.dx * dist; y = p.ry * h + p.dy * dist; fade = p.v ? Math.sin(Math.PI * age) : 1;
      } else { // (from one edge, across the stage, round again)
        const D = span[q.from], age = p.v ? (t * p.v / D + p.age) % 1 : p.age, dist = age * D;
        const ox = q.from === 'left' ? -m : q.from === 'right' ? w + m : p.rx * w, oy = q.from === 'top' ? -m : q.from === 'bottom' ? h + m : p.ry * h;
        x = wrapTo(ox + p.dx * dist + m, w + 2 * m) - m; y = wrapTo(oy + p.dy * dist + m, h + 2 * m) - m;
      }
      if (q.wobble) { const wv = Math.sin(t * 1.3 + p.ph) * q.wobble * k; x += -p.dy * wv; y += p.dx * wv; }
      const tw = q.twinkle ? 1 - (q.twinkle / 100) * (0.5 + 0.5 * Math.sin(t * 3 + p.ph * 3)) : 1;
      ctx.globalAlpha = Math.max(0, Math.min(1, (q.opacity / 100) * fade * tw));
      ctx.fillStyle = ctx.strokeStyle = p.col;
      ctx.shadowBlur = q.glow * k; ctx.shadowColor = q.glow ? p.col : 'transparent';
      ctx.save(); ctx.translate(x, y); ctx.rotate(((q.shape === 'streak' ? p.a : p.rot + q.spin * t) * Math.PI) / 180); draw(ctx, p.size); ctx.restore();
    }
  }, q.blend && q.blend !== 'normal' ? `mix-blend-mode: ${q.blend}` : '');
}
var stageFxKey = '';
/** Give the stage the looks of scene sc (only when they or the stage's size changed, unless force). */
export function applyStageFx(sc, force = false, t = null) {
  if (!stageFxReady) return; // (showArt runs before this end of the file has been read: it is drawn once it has)
  let host = $('#stage-fx');
  if (!host) { host = Object.assign(document.createElement('div'), { id: 'stage-fx', className: 'stage-fx' }); actorsEl.after(host); }
  if (t == null) t = evLast && evLast.sc === sc ? evLast.t : running ? 0 : tl.t;
  const fx = lookFxAt(sc, t);
  for (const k of Object.keys(sc?.lookAnim || {})) if (typeof fx[k] === 'number' && SPROPS[k]) { const st = SPROPS[k].step || 1; fx[k] = Math.round(fx[k] / st) * st; } // (in steps, so a slow change isn't redrawn every frame)
  const w = stageEl.clientWidth, h = stageEl.clientHeight, key = `${JSON.stringify(fx)}|${Math.round(w / 40)}x${Math.round(h / 40)}`;
  if (!force && key === stageFxKey) return;
  stageFxKey = key;
  stageFxInto(host, fx, w, h);
  applyLookTimes(sc, t);
}
var lookAnimLast = 0;
/** Redraw the stage looks of scene sc as its keyframed settings are at time t (when they have changed; while it plays, at most 20 times a second). */
export function applyLookAnim(sc, t) {
  if (!hasLookAnim(sc) || typeof stageFxReady === 'undefined' || !stageFxReady || sc !== artShown) return;
  const now = performance.now();
  if (running && now - lookAnimLast < 50) return;
  lookAnimLast = now;
  applyStageFx(sc, false, t);
}
export var stageFxReady = true;
/** The stage looks of the selected scene, in the Scenes panel. */
export function renderStageFx() {
  const box = $('#sc-stagefx');
  if (!box || !stageFxReady) return;
  box.replaceChildren();
  const fx = scene?.stageFx || {}, on = STAGE_FX_GROUPS.filter(([g]) => stageFxOn(fx, g));
  const changed = () => { if (scene && scene.stageFx && !Object.keys(scene.stageFx).length) delete scene.stageFx; save(); applyStageFx(scene, true); };
  if (!on.length) box.innerHTML = '<p class="hint">None: the stage as it is.</p>';
  for (const [g, label] of on) {
    const head = Object.assign(document.createElement('div'), { className: 'fx-head' });
    head.innerHTML = '<b></b><button type="button" class="link lk-when" title="When it starts and stops, and its fades (or drag its bar on the timeline)"></button><button type="button" class="pk-reset" title="Take this look off">✕</button>';
    $('b', head).textContent = label;
    const sp = lookSpan(scene, g);
    $('.lk-when', head).textContent = sp.a > 0 || sp.b != null ? `⏱ ${fmtT(sp.a)}–${sp.b != null ? fmtT(sp.b) : 'end'}` : '⏱ whole scene';
    $('.lk-when', head).onclick = () => editLookTime(g);
    $('.pk-reset', head).onclick = () => removeLook(g);
    box.appendChild(head);
    for (const k of stageFxProps(g)) box.appendChild(lookSettingCtl(k));
  }
  const foot = Object.assign(document.createElement('div'), { className: 'row wrap' });
  const add = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: '+ Add stage look ▾', disabled: !scene });
  add.onclick = (e) => menuAt(e.currentTarget, STAGE_FX_GROUPS.filter(([g]) => !stageFxOn(fx, g)).map(([g, label]) => ({
    label, run: () => { scene.stageFx ||= {}; for (const k of stageFxProps(g)) scene.stageFx[k] = SPROPS[k].dflt; changed(); renderStageFx(); },
  })));
  const ex = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: '✨ Explore effects…', title: 'Try every effect, transition and stage look on a sample' });
  ex.onclick = () => openEffectExplorer({ tab: 'stage' });
  foot.append(add, ex);
  box.appendChild(foot);
  renderStageEvents();
}
/** A slider (with its number) or a colour picker for one setting: def { label, type, lim, step, unit, help }, onInput(value). */
export function fxControl(def, value, onInput) {
  const row = Object.assign(document.createElement('label'), { className: 'fxx-ctl', title: def.help || '' });
  row.appendChild(Object.assign(document.createElement('span'), { textContent: def.label }));
  if (def.type === 'color') {
    const i = Object.assign(document.createElement('input'), { type: 'color', value });
    i.oninput = () => onInput(i.value);
    row.appendChild(i);
    return row;
  }
  const [lo, hi] = def.lim || [0, 100], step = def.step || 1;
  const r = Object.assign(document.createElement('input'), { type: 'range', min: lo, max: hi, step, value });
  const n = Object.assign(document.createElement('input'), { type: 'number', min: lo, max: hi, step, value, className: 'fxx-num' });
  const set = (x) => { x = Math.min(hi, Math.max(lo, +x || 0)); r.value = n.value = x; onInput(x); };
  r.oninput = () => set(r.value);
  n.onchange = () => set(n.value);
  row.append(r, n, Object.assign(document.createElement('i'), { textContent: def.unit ?? '%' }));
  return row;
}


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupStageLooks() {
  new ResizeObserver(() => applyStageFx(artShown)).observe(stageEl);
  applyStageFx(artShown);
  renderStageFx();
  renderTimeline(); // (its stage-look rows: it was first drawn before this end of the file had been read)
}
