// Stage events: the camera shake, lightning, flash and zoom punch on the stage, and their menu, markers and settings in the editor.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { STAGE_EVENTS } from '../shared/catalog.mjs';
import { CUSTOM, subEventsOf } from '../shared/custom-effects.mjs';
import { $, seeded, uid, wait } from './util.mjs';
import { boomSound, clickSound, drawCard, drawEventArt, scratchSound } from './stage-event-art.mjs';
import { MORE_SOUNDS } from './stage-event-art-more.mjs';
import { eventLook, eventsAt, liveEvents, newStageEvent, papPops, sceneEvents } from './animation.mjs';
import { scene } from './state.mjs';
import { menuAt } from './lightbox.mjs';
import { save } from './shows.mjs';
import { ac, actors, actorsEl, stageEl } from './stage.mjs';
import { heldTime, running, sceneTok } from './playback.mjs';
import { fmtT, grab, r1, renderTimeline, setPlayhead, tl } from './timeline.mjs';
import { applyPresence } from './layers.mjs';
import { toast } from './scenes-panel.mjs';
import { SVGNS, fxUrl, hashN, mblurFilter, rgbFilter } from './svg-filters.mjs';
import { applyLookAnim, applyLookTimes, fxControl } from './stage-looks.mjs';
import { openEffectExplorer } from './effect-explorer.mjs';
import { selectFx } from './effects-panel.mjs';

// ---- stage events on the stage (see STAGE_EVENTS): the camera moves the layer of puppets and art; flashes and bolts are drawn over it ----
/** A jagged lightning bolt (an svg path) from the top of a w × h box at x (0 to 1) down most of the way, with a few forks: the same for the same seed. */
function boltPath(seed, x, w, h) {
  const r = seeded('bolt' + seed);
  const fork = (x0, y0, len, ang, depth) => {
    let d = `M${x0.toFixed(1)} ${y0.toFixed(1)}`, px = x0, py = y0;
    const n = depth ? 6 : 14, seg = len / n;
    for (let i = 0; i < n; i++) {
      ang += (r() - 0.5) * 0.9;
      px += Math.sin(ang) * seg; py += Math.cos(ang) * seg;
      d += `L${px.toFixed(1)} ${py.toFixed(1)}`;
      if (!depth && i > 2 && r() < 0.3) d += ' ' + fork(px, py, len * (0.2 + r() * 0.25), ang + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5), 1) + ` M${px.toFixed(1)} ${py.toFixed(1)}`;
    }
    return d;
  };
  return fork(x * w, -0.02 * h, h * (0.7 + r() * 0.2), (r() - 0.5) * 0.4, 0);
}
/** Draw a look from eventLook: the camera on cam (an element whose transform it owns), flashes and bolts in over (a layer over the stage, w × h px). */
export function applyEventLook(look, cam, over, w, h) {
  const k = w / 1000;
  const sx = look ? look.scale * look.sx : 1, sy = look ? look.scale * look.sy : 1; // (a TV switching off squashes it flat: sx and sy apart)
  cam.style.transform = look && (look.dx || look.dy || look.rot || sx !== 1 || sy !== 1)
    ? `translate(${(look.dx * k).toFixed(2)}px, ${(look.dy * k).toFixed(2)}px) rotate(${look.rot.toFixed(3)}deg) scale(${sx === sy ? sx.toFixed(4) : `${sx.toFixed(4)}, ${sy.toFixed(4)}`})` : '';
  cam.style.transformOrigin = look && (sx !== 1 || sy !== 1) ? `${look.ox}% ${look.oy}%` : '';
  const cf = []; // (a glitch splits the colours and shifts them; dizzy blurs)
  if (look?.glitch > 0.01) { const g = look.glitch, j = (s) => hashN(look.frame, s); cf.push(fxUrl(rgbFilter(Math.round(18 * g * k * (0.5 + 0.5 * Math.abs(j(1)))), j(2) > 0 ? 0 : 180)), `hue-rotate(${(j(3) * 70 * g).toFixed(0)}deg) contrast(${(1 + 0.4 * g).toFixed(2)}) saturate(${(1 + 0.8 * g).toFixed(2)})`); }
  if (look?.blur > 0.2) cf.push(`blur(${(look.blur * k).toFixed(1)}px)`);
  if (look?.mblur > 0.5) cf.push(fxUrl(mblurFilter(cam, look.mblur * k, 0, 'evmblur'))); // (a whip pan's smear along its move)
  if (cam === actorsEl) setTimeScale(look?.timeScale ?? 1);
  if (cf.length || cam._evFilter) { cam.style.filter = cf.join(' '); cam._evFilter = cf.length > 0; }
  if (!over) return;
  let fl = over._flash, bo = over._bolt, dk = over._dark, ir = over._iris, vg = over._vig, bf = over._bf;
  if (!fl) {
    fl = over._flash = Object.assign(document.createElement('div'), { className: 'ev-flash' });
    bo = over._bolt = document.createElementNS(SVGNS, 'svg');
    bo.setAttribute('class', 'ev-bolt');
    dk = over._dark = Object.assign(document.createElement('div'), { className: 'ev-dark' });
    ir = over._iris = Object.assign(document.createElement('div'), { className: 'ev-iris' });
    vg = over._vig = Object.assign(document.createElement('div'), { className: 'ev-vig' });
    over.append(vg, dk, fl, bo, ir);
  }
  if (!bf || bf.parentNode !== over.parentNode) { // (beside the overlay, not in it: the flash's blending shuts the overlay off from what is under it)
    bf ||= over._bf = Object.assign(document.createElement('div'), { className: 'ev-bf' });
    over.parentNode?.insertBefore(bf, over);
  }
  const bfs = []; // (over all of the stage, its backdrop too: a flashback fades to sepia; an impact frame is a stark negative)
  if (look?.sepia > 0.005) { const s = look.sepia; bfs.push(`sepia(${(0.85 * s).toFixed(3)}) saturate(${(1 - 0.35 * s).toFixed(3)}) brightness(${(1 + 0.08 * s).toFixed(3)}) contrast(${(1 - 0.12 * s).toFixed(3)})`); }
  if (look?.impact > 0.01) bfs.push(`grayscale(1) invert(${look.impact.toFixed(3)}) contrast(${(1 + 5 * look.impact).toFixed(2)})`);
  if (look?.still > 0.005) { const s = look.still; bfs.push(`saturate(${(1 - 0.7 * s).toFixed(3)}) sepia(${(0.2 * s).toFixed(3)}) brightness(${(1 + 0.12 * s).toFixed(3)}) contrast(${(1 - 0.18 * s).toFixed(3)})`); }
  if (look?.cool > 0.005) { const c = look.cool; bfs.push(`saturate(${(1 - 0.35 * c).toFixed(3)}) hue-rotate(${(-12 * c).toFixed(1)}deg) brightness(${(1 + 0.05 * c).toFixed(3)}) contrast(${(1 - 0.1 * c).toFixed(3)}) blur(${(1.2 * c * k).toFixed(2)}px)`); }
  if (look?.vhs > 0.005) { const v = look.vhs; bfs.push(`saturate(${(1 - 0.55 * v).toFixed(3)}) contrast(${(1 + 0.25 * v).toFixed(3)}) brightness(${(1 + 0.06 * v).toFixed(3)}) hue-rotate(${(8 * v).toFixed(1)}deg)`); }
  if (look?.gray > 0.005) bfs.push(`grayscale(${look.gray.toFixed(3)}) contrast(${(1 + 0.08 * look.gray).toFixed(3)})`);
  if (look?.trippy > 0.005) bfs.push(`hue-rotate(${(look.hue % 360).toFixed(1)}deg) saturate(${(1 + 1.6 * look.trippy).toFixed(3)}) contrast(${(1 + 0.15 * look.trippy).toFixed(3)})`);
  const bfv = bfs.join(' ');
  if (bf.style.backdropFilter !== bfv) { bf.style.backdropFilter = bfv; bf.style.webkitBackdropFilter = bfv; }
  drawCensor(over, look?.censor || [], w, h);
  const vs = look?.vig.filter((x) => x.a > 0.003) || []; // (a colour round the edges: a heartbeat's red, a flashback's haze)
  if (vs.length) { const top = vs.reduce((a, x) => (x.a > a.a ? x : a)); vg.style.opacity = top.a.toFixed(3); vg.style.background = `radial-gradient(ellipse at center, transparent 42%, ${top.color} 100%)`; }
  else vg.style.opacity = '0';
  let sp = over._spot;
  if (!sp) { sp = over._spot = Object.assign(document.createElement('div'), { className: 'ev-spot' }); over.insertBefore(sp, dk); }
  if (look?.spot?.a > 0.003) { // (dark but for a soft-edged pool of light)
    const { x, y, r, a } = look.spot, R = (r / 100) * w, at = `circle at ${((x / 100) * w).toFixed(1)}px ${((y / 100) * h).toFixed(1)}px`;
    Object.assign(sp.style, { opacity: a.toFixed(3), background: `radial-gradient(${at}, transparent ${(R * 0.75).toFixed(1)}px, rgba(0, 0, 0, .55) ${(R * 1.05).toFixed(1)}px, #000 ${(R * 1.6).toFixed(1)}px)` });
  } else sp.style.opacity = '0';
  const d = look?.dark.filter((x) => x.a > 0.003) || [];
  dk.style.opacity = d.length ? String(Math.min(1, Math.max(...d.map((x) => x.a))).toFixed(3)) : '0';
  if (d.length) dk.style.background = d[0].color;
  if (look?.iris) { // a circle r % of the stage's width round x, y; the rest covered
    const { x, y, r, color } = look.iris, R = (r / 100) * w;
    Object.assign(ir.style, { display: 'block', background: `radial-gradient(circle at ${((x / 100) * w).toFixed(1)}px ${((y / 100) * h).toFixed(1)}px, transparent ${R.toFixed(1)}px, ${color} ${(R + 1).toFixed(1)}px)` });
  } else ir.style.display = 'none';
  const f = look?.flash.filter((x) => x.a > 0.003) || [];
  fl.style.opacity = f.length ? String(Math.min(1, f.reduce((a, x) => a + x.a, 0)).toFixed(3)) : '0';
  if (f.length) fl.style.background = f.reduce((a, x) => (x.a > a.a ? x : a)).color;
  let cv = over._art, cd = over._card;
  if (!cv) {
    cv = over._art = Object.assign(document.createElement('canvas'), { className: 'ev-art' });
    cd = over._card = Object.assign(document.createElement('div'), { className: 'ev-card' });
    over.append(cv, cd);
  }
  const parts = look?.parts || [];
  if (parts.length || cv._drawn) { // (explosions, bursts, cracks… drawn afresh each frame, then cleared once they are over)
    const dpr = Math.min(2, devicePixelRatio || 1), W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    drawEventArt(ctx, parts, w, h);
    cv._drawn = parts.length > 0;
  }
  drawCard(cd, look?.card, w);
  const b = look?.bolts || [];
  if (!b.length) { if (bo.childElementCount) { bo.replaceChildren(); bo._key = ''; } return; }
  bo.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const key = b.map((x) => x.ev.id).join() + w + 'x' + h;
  if (bo._key !== key) {
    bo._key = key;
    bo.innerHTML = b.map((x) => { const d = boltPath(x.ev.id, x.ev.x / 100, w, h); return `<path d="${d}" fill="none" stroke="${x.ev.color}" stroke-width="${(14 * k).toFixed(1)}" stroke-linejoin="round" opacity=".7" style="filter: blur(${(7 * k).toFixed(1)}px)"/><path d="${d}" fill="none" stroke="#fff" stroke-width="${(4 * k).toFixed(1)}" stroke-linejoin="round" stroke-linecap="round"/>`; }).join('');
  }
  bo.style.opacity = String(Math.min(1, Math.max(...b.map((x) => x.a))).toFixed(3));
}
/** Censor boxes ([{ x, y (% of the stage: the middle), w, h (%), bar, a }]): beside the overlay, as the backdrop filter is, so a blurred box blurs what is under it. */
function drawCensor(over, list, w, h) {
  let box = over._cen;
  if (!list.length && !box?.childElementCount) return;
  if (!box || box.parentNode !== over.parentNode) {
    box ||= over._cen = Object.assign(document.createElement('div'), { className: 'ev-censor' });
    over.parentNode?.insertBefore(box, over);
  }
  while (box.childElementCount > list.length) box.lastChild.remove();
  while (box.childElementCount < list.length) box.appendChild(document.createElement('div'));
  list.forEach((c, i) => {
    const el = box.children[i], cell = Math.max(4, (w / 1000) * 14), bw = (c.w / 100) * w, bh = (c.h / 100) * h;
    el.className = c.bar ? 'ev-cen bar' : 'ev-cen';
    Object.assign(el.style, { left: `${((c.x / 100) * w - bw / 2).toFixed(1)}px`, top: `${((c.y / 100) * h - bh / 2).toFixed(1)}px`, width: `${bw.toFixed(1)}px`, height: `${bh.toFixed(1)}px`,
      opacity: c.a.toFixed(3), fontSize: `${Math.max(8, Math.min(bh * 0.42, bw / 7)).toFixed(1)}px`, backgroundSize: c.bar ? '' : `${cell.toFixed(1)}px ${cell.toFixed(1)}px` });
    const f = c.bar ? '' : `blur(${Math.max(6, (w / 1000) * 16).toFixed(1)}px) saturate(1.3)`;
    if (el.style.backdropFilter !== f) { el.style.backdropFilter = f; el.style.webkitBackdropFilter = f; }
    if (el.textContent !== (c.bar ? 'CENSORED' : '')) el.textContent = c.bar ? 'CENSORED' : '';
  });
}
/** How fast the puppets' own clocks run (a stage event's slow motion or freeze frame): 1 is normal. */
let curScale = 1;
function setTimeScale(s) {
  s = Math.round(s * 1000) / 1000;
  if (s === curScale) return;
  curScale = s;
  for (const a of actors.values()) if (a.puppet) a.puppet._timeScale = s;
}
export var evLast = { sc: null, t: 0 }, evRaf = 0; // (var: the stage is drawn before this end of the file has been read)
/** The stage events of scene sc at its time t (and those fired by actions), on the stage. No scene: clear them. */
export function drawStageEvents(sc, t = 0) {
  if (typeof stageEl === 'undefined' || !stageEl) return;
  if (sc) { applyLookAnim(sc, t); applyLookTimes(sc, t); }
  evLast = { sc, t, at: performance.now() };
  let over = document.getElementById('stage-events');
  const look = sc || liveEvents.length ? eventLook(eventsAt(sc, t, liveEvents, performance.now() / 1000, running && sc && sceneTok.sc === sc ? heldTime() : 0)) : null;
  if (!over && !look) { actorsEl.style.transform = ''; setTimeScale(1); return; }
  if (!over) { over = Object.assign(document.createElement('div'), { id: 'stage-events', className: 'stage-events' }); stageEl.appendChild(over); }
  applyEventLook(look, actorsEl, over, stageEl.clientWidth, stageEl.clientHeight);
  if (running && sc && sceneTok.sc === sc) for (const ev of sceneEvents(sc)) { // (the sounds of the timeline's events: thunder, a boom…, once as each starts)
    if (ev.off || !hasSound(ev.type) || !(t >= ev.t && t < ev.t + 0.25)) continue;
    const heard = (sceneTok.thunder ||= new Set());
    if (!heard.has(ev.id)) { heard.add(ev.id); eventSound(ev, t - ev.t); }
  }
}
/** Fire a stage event now, from an [action] (mult: × its strength). Resolves when it is over. */
export function fireStageEvent(type, mult = 1) {
  const ev = newStageEvent(type, 0, mult), x = { ev, at0: performance.now() / 1000 };
  ev.id = uid(); // (a fresh shake each time)
  liveEvents.push(x);
  if (running || tl.previewing) eventSound(ev);
  const loop = () => {
    const now = performance.now() / 1000;
    for (let i = liveEvents.length - 1; i >= 0; i--) if (now - liveEvents[i].at0 > liveEvents[i].ev.dur) liveEvents.splice(i, 1);
    const playing = running && sceneTok.alive && !sceneTok.done;
    drawStageEvents(playing ? sceneTok.sc : evLast.sc, playing ? sceneTok.now() : evLast.t);
    evRaf = liveEvents.length ? requestAnimationFrame(loop) : 0;
  };
  if (!evRaf) evRaf = requestAnimationFrame(loop);
  return wait(ev.dur * 1000);
}
/** The sound a stage event makes, if any, made on the fly: from `late` seconds into it (a scene that started playing part way through). */
const EVENT_SOUNDS = {
  lightning: (ctx, ev, late) => thunderSound(Math.max(0, 0.25 + seeded(ev.id)() * 0.5 - late), ev.strength / 100),
  explosion: (ctx, ev, late) => { if (late < 0.2) boomSound(ctx, ctx.currentTime + 0.01, ev.strength / 100); },
  freeze: (ctx, ev, late) => { if (late < 0.2) scratchSound(ctx, ctx.currentTime + 0.01); },
  paparazzi: (ctx, ev, late) => { for (const q of papPops(ev)) if (q.t >= late) clickSound(ctx, ctx.currentTime + 0.01 + q.t - late, 0.18 + 0.2 * q.s); },
  shockwave: (ctx, ev, late) => { if (late < 0.2) boomSound(ctx, ctx.currentTime + 0.01, 0.55 * ev.strength / 100); },
  ...MORE_SOUNDS,
};
/** Does an event of this type make a sound (a custom one: if any of its built-in events does)? */
const hasSound = (type) => !!EVENT_SOUNDS[type] || !!CUSTOM.get(type)?.def.events?.some((e) => EVENT_SOUNDS[e.type]);
function eventSound(ev, late = 0) {
  const cu = CUSTOM.get(ev.type);
  if (cu?.def.kind === 'event') { // (a custom event: the sounds of its built-in events, each at its moment)
    for (const x of subEventsOf(cu, ev)) if (EVENT_SOUNDS[x.ev.type] && late < x.at + 0.25) setTimeout(() => eventSound(x.ev, Math.max(0, late - x.at)), Math.max(0, x.at - late) * 1000);
    return;
  }
  const f = EVENT_SOUNDS[ev.type];
  if (!f) return;
  try { f(ac(), ev, late); } catch (e) { console.warn('[stage] no sound:', e.message); }
}
/** A laser, made on the fly: a rising whine for charge seconds, a zap as it fires, then a humming buzz until dur. */
export function laserSound(charge = 0.4, dur = 3) {
  try {
    const ctx = ac(), t0 = ctx.currentTime, fire = t0 + charge, end = t0 + dur, out = ctx.createGain(), lp = ctx.createBiquadFilter();
    out.gain.value = 0.16; lp.type = 'lowpass'; lp.frequency.value = 3200;
    lp.connect(out).connect(ctx.destination);
    const tone = (type, from, to, freqs, vols) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(freqs[0], from); o.frequency.exponentialRampToValueAtTime(freqs[1], freqs[2] ?? to);
      g.gain.setValueAtTime(0.0001, from); for (const [t, v] of vols) g.gain.linearRampToValueAtTime(v, t);
      o.connect(g).connect(lp); o.start(from); o.stop(to + 0.02);
    };
    tone('sine', t0, fire, [220, 1400], [[fire - 0.03, 0.5], [fire, 0]]);
    tone('sawtooth', fire, fire + 0.35, [2400, 180], [[fire + 0.01, 0.8], [fire + 0.35, 0]]);
    for (const f of [110, 113.5, 221]) tone('sawtooth', fire, end, [f, f * 0.97], [[fire + 0.08, 0.32], [Math.max(fire + 0.1, end - 0.15), 0.28], [end, 0]]);
  } catch (e) { console.warn('[stage] no laser sound:', e.message); }
}
/** Thunder, made on the fly: a crack, then low rumbling noise rolling away, after delay seconds. */
export function thunderSound(delay = 0.4, strength = 0.8) {
  try {
    const ctx = ac(), t0 = ctx.currentTime + delay, dur = 3.2, len = Math.ceil(ctx.sampleRate * dur), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { b = 0.985 * b + 0.15 * (Math.random() * 2 - 1); d[i] = b; } // (brown-ish noise: a rumble)
    const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; lp.type = 'lowpass'; lp.frequency.setValueAtTime(1400, t0); lp.frequency.exponentialRampToValueAtTime(140, t0 + 1.2);
    const v = 0.9 * strength;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + 0.04); g.gain.exponentialRampToValueAtTime(v * 0.35, t0 + 0.5);
    g.gain.linearRampToValueAtTime(v * 0.5, t0 + 1.1); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(lp).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + dur);
  } catch (e) { console.warn('[stage] no thunder:', e.message); }
}


// ---- stage events in the editor: the ⚡ menu, the markers on the ruler, the list in the Scenes panel and the settings of one ----
/** The ⚡ menu: each kind of stage event, added at the playhead; and the explorer. */
export function stageEventMenu(anchor) {
  if (!scene) { toast('Select a scene first.'); return; }
  menuAt(anchor, [
    { note: `Add at the playhead (${fmtT(tl.t)}). It happens to the whole stage; or put ${Object.keys(STAGE_EVENTS).map((k) => `[${k}]`).join(', ').replace(/, ([^,]*)$/, ' or $1')} in a line to have it on a word.` },
    ...Object.entries(STAGE_EVENTS).map(([type, d]) => ({ label: `${d.icon}  ${d.label}`, run: () => addStageEvent(type, tl.t) })),
    null,
    { label: '✨ Explore stage events…', run: () => openEffectExplorer({ tab: 'events' }) },
  ]);
}
/** A stage event of a type at t in the selected scene: added, shown on the stage, and its settings opened. */
export function addStageEvent(type, t = tl.t, vals = null) {
  if (!scene) return null;
  const ev = { ...newStageEvent(type, t), ...(vals || {}) };
  ev.t = r1(Math.max(0, t));
  (scene.events ||= []).push(ev);
  stageEventsChanged();
  previewStageEvent(ev);
  toast(`${STAGE_EVENTS[type].label} at ${fmtT(ev.t)}`);
  selectFx({ kind: 'event', id: ev.id });
  return ev;
}
/** After a change to the selected scene's events: in time order, saved, and the ruler, the panel and the stage redrawn. */
export function stageEventsChanged() {
  if (!scene) return;
  if (scene.events) { scene.events.sort((a, b) => a.t - b.t); if (!scene.events.length) delete scene.events; }
  save(); renderTimeline(); renderStageEvents(); applyPresence();
}
/** Play one stage event on the stage, in the editor (not while a scene plays). */
export function previewStageEvent(ev) {
  if (running || !scene) return;
  const sc = scene, t0 = performance.now(), my = (previewStageEvent.tok = {});
  eventSound(ev);
  const step = () => {
    if (previewStageEvent.tok !== my || running || scene !== sc) return;
    const at = (performance.now() - t0) / 1000;
    if (at > ev.dur) { drawStageEvents(sc, tl.t); return; }
    applyEventLook(eventLook([{ ev, at }]), actorsEl, document.getElementById('stage-events') || (drawStageEvents(sc, tl.t), document.getElementById('stage-events')), stageEl.clientWidth, stageEl.clientHeight);
    requestAnimationFrame(step);
  };
  drawStageEvents(sc, tl.t);
  if (!document.getElementById('stage-events')) { const o = Object.assign(document.createElement('div'), { id: 'stage-events', className: 'stage-events' }); stageEl.appendChild(o); }
  requestAnimationFrame(step);
}
/** A stage event's band on the ruler: drag it along, or click it (without moving) for its settings. */
export function evDrag(e, mark, ev) {
  if (e.button !== 0 || running) return;
  e.preventDefault(); e.stopPropagation();
  const { view, pps } = tl.cur, x0 = mark.parentNode.getBoundingClientRect().left, sx = e.clientX, off = e.clientX - mark.getBoundingClientRect().left;
  let moved = false;
  grab(mark, e);
  const move = (ev2) => {
    if (!moved && Math.abs(ev2.clientX - sx) < 4) return;
    moved = true;
    ev.t = Math.max(0, Math.min(view, r1((ev2.clientX - off - x0) / pps)));
    mark.style.left = ev.t * pps + 'px';
  };
  const up = () => {
    mark.removeEventListener('pointermove', move); mark.removeEventListener('pointerup', up); mark.removeEventListener('pointercancel', up);
    if (moved) { stageEventsChanged(); return; }
    editStageEvent(ev);
  };
  mark.addEventListener('pointermove', move); mark.addEventListener('pointerup', up); mark.addEventListener('pointercancel', up);
}
/** The settings of one stage event of the selected scene: selected, they show in the Properties panel. */
function editStageEvent(ev) { selectFx({ kind: 'event', id: ev.id }); }
/** A control for one of a stage event's settings: words (type 'text') in a text box, else a slider or colour (fxControl). */
export function evControl(def, value, onInput) {
  if (def.type !== 'text') return fxControl(def, value, onInput);
  const row = Object.assign(document.createElement('label'), { className: 'fxx-ctl', title: def.help || '' });
  const i = Object.assign(document.createElement('input'), { type: 'text', value: value ?? '', maxLength: 200, className: 'fxx-text' });
  i.oninput = () => onInput(i.value);
  row.append(Object.assign(document.createElement('span'), { textContent: def.label }), i);
  return row;
}
/** The selected scene's stage events, in the Scenes panel: each one (click it for its settings, ✕ takes it away), and + to add one. */
export function renderStageEvents() {
  const box = $('#sc-events');
  if (!box) return;
  box.replaceChildren();
  const list = scene ? sceneEvents(scene) : [];
  if (!list.length) box.innerHTML = '<p class="hint">None. Shakes, lightning, explosions, comic bursts and more happen to the whole stage at a time you pick.</p>';
  for (const ev of list) {
    const d = STAGE_EVENTS[ev.type], row = Object.assign(document.createElement('div'), { className: 'fx-head ev-row' });
    row.innerHTML = '<button type="button" class="link ev-open"></button><button type="button" class="pk-reset" title="Take this event away">✕</button>';
    const open = $('.ev-open', row);
    open.textContent = `${d.icon} ${d.label} · ${fmtT(ev.t)}`;
    open.title = 'Its settings, and see it';
    open.onclick = () => { setPlayhead(ev.t); editStageEvent(ev); };
    $('.pk-reset', row).onclick = () => { scene.events = sceneEvents(scene).filter((x) => x !== ev); stageEventsChanged(); };
    box.appendChild(row);
  }
  const foot = Object.assign(document.createElement('div'), { className: 'row wrap' });
  const add = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: '+ Add at playhead ▾', disabled: !scene });
  add.onclick = (e) => stageEventMenu(e.currentTarget);
  const ex = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: '✨ Explore…', title: 'See every stage event on a sample, change it, and add it' });
  ex.onclick = () => openEffectExplorer({ tab: 'events' });
  foot.append(add, ex);
  box.appendChild(foot);
}

