// The stage and its puppets: putting a scene's puppets and art on the stage, where they stand and how they look at a time.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { EASES, EVENT_TAGS, NARRATOR, STAGE_SPOTS, ownActions, profilesOf } from '../shared/catalog.mjs';
import { EDGAR } from '../shared/edgar.mjs';
import { $, seeded, wait } from './util.mjs';
import { STAGE_MOVES } from './composition.mjs';
import { jumpy, ramp, sampleKeys, transClip, transEnd, transLook } from './animation.mjs';
import { TRANS_ART, artLen, drawEffectArt, laserCharge, drawTransArt } from './trans-art.mjs';
import { artShown, comp } from './state.mjs';
import {
  transFilter,
} from '../app.js';
import { fireStageEvent, laserSound, thunderSound } from './stage-events.mjs';
import { fxFilter, fxReflect, fxUrl, pixelFilter, setArtVisible, showArt, svgUrl, tempFilter } from './svg-filters.mjs';
import { MORE_BELOW, MORE_SCENE_TRANS, sceneTransMore } from './scene-trans-more.mjs';
import { artEls, sceneLayers } from './art.mjs';
import { ttsNote } from './library.mjs';
import { applyPresence } from './layers.mjs';
import { laneOf, rawIn, tl } from './timeline.mjs';
import { running, sceneTok } from './playback.mjs';
import { render3dSoon } from './world3d.mjs';
import { masksSoon, ownMasks } from './masks.mjs';
import { Body3d, modelThumb } from './body3d.mjs';
import { kindProfiles, modelClips } from './model-actions.mjs';
import { CUSTOM, customSceneLook, layerArt, paramsFrom, timedAt } from '../shared/custom-effects.mjs';

// ============================================ the stage and its puppets ============================================
export const stageEl = $('#stage'), stageFrame = $('#stage-frame'), actorsEl = $('#actors');
const TEMPLATE_SVG = $('#puppet-template').content.firstElementChild;
const EDGAR_SIDES = Object.fromEntries(['left', 'back'].map((n) => [n, $('#puppet-template-' + n).content.firstElementChild]));
// the art's shared styles and gradients live once, in a hidden SVG; each puppet copy gets its own ids for the rest
const artHolder = (() => {
  const holder = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  holder.setAttribute('width', '0'); holder.setAttribute('height', '0');
  holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  holder.setAttribute('aria-hidden', 'true');
  holder.appendChild(TEMPLATE_SVG.querySelector('defs').cloneNode(true));
  document.body.prepend(holder);
  return holder;
})();

// The puppets a cast member can be (its cast.kind). Edgar's drawing is in the page; the others are installed puppet packages, puppets/<id>/ on the
// server (see puppet-package.mjs and docs/PUPPET_PACKAGE.md), each a manifest and a rigged drawing. A drawing with data-rig="cutout" on its <svg> is a
// cut-out puppet (rigid parts on pivots, see puppet.js).
export const PUPPET_KINDS = {
  edgar: { label: 'Edgar', about: 'letter puppet', svg: EdgarPuppet.composeProfiles(TEMPLATE_SVG, EDGAR_SIDES, EDGAR.profiles), front: TEMPLATE_SVG, builtIn: true, manifest: EDGAR },
  // a narrator: heard, never seen. Its drawing is an empty stand-in, so it speaks like any puppet (voices, captions, timing), and its actor is never shown
  [NARRATOR]: { label: 'Narrator', about: 'voice only', svg: EdgarPuppet.modelSvg({ box: [0.5, 1] }), builtIn: true, voiceOnly: true, manifest: { id: NARRATOR, name: 'Narrator', rig: 'voice', about: 'voice only', description: 'A voice with nothing on the stage: lines for a storyteller or an announcer.', defaults: { scale: 1, hue: 200 } } },
};
kindProfiles.set('edgar', profilesOf(EDGAR));
export const kindFrom = (p) => ({ label: p.name, about: p.about || `${p.rig} puppet`, url: p.url, manifest: p });
export async function loadPuppetKind(k) {
  const builtIn = (name) => [...Object.keys(EdgarPuppet.GESTURES), ...Object.keys(EdgarPuppet.POSES), 'walk'].some((x) => x.toLowerCase() === name.toLowerCase());
  modelClips.set(k.manifest?.id, [...(k.manifest?.model?.clips || []), ...ownActions(k.manifest, builtIn)]);
  kindProfiles.delete(k.manifest?.id);
  if (k.manifest?.rig === 'model') { // (a 3D puppet: an empty drawing as big as it is stands in for it; its model is loaded when it is on a stage)
    k.svg = EdgarPuppet.modelSvg(k.manifest.model);
    k.thumb = k.manifest.preview ? null : () => modelThumb(k.url, k.manifest.model);
    return;
  }
  const drawing = async (url, name) => {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const doc = new DOMParser().parseFromString(await r.text(), 'image/svg+xml');
    const svg = doc.documentElement;
    if (svg.nodeName !== 'svg') throw new Error('not an SVG');
    svg.removeAttribute('id');
    svg.classList.add('puppet-svg');
    if (name !== 'front' && !k.manifest.profiles?.[name]) return null;
    // its <style> goes to the shared holder once (each copy loses its own, like Edgar's)
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    svg.querySelectorAll('style').forEach((st) => defs.appendChild(document.importNode(st, true)));
    svg.querySelectorAll('style').forEach((st) => st.remove());
    artHolder.appendChild(defs);
    return document.importNode(svg, true);
  };
  try {
    const front = await drawing(k.url, 'front'), others = {};
    // its other profiles: drawings of their own (one that won't load is left out: the puppet still has the rest)
    await Promise.all(Object.entries(k.manifest?.profileUrls || {}).map(async ([n, url]) => { try { others[n] = await drawing(url, n); } catch (e) { console.warn(`[puppets] couldn't load ${url}:`, e.message); } }));
    k.svg = EdgarPuppet.composeProfiles(front, others, k.manifest?.profiles);
    const has = profilesOf(k.manifest).filter((n) => n === 'front' || others[k.manifest.profiles[n].mirror || n]);
    if (has.length > 1) kindProfiles.set(k.manifest.id, has);
  } catch (e) { console.warn(`[puppets] couldn't load ${k.url}:`, e.message); }
}
export const kindId = (c) => (PUPPET_KINDS[c.kind]?.svg ? c.kind : 'edgar');
export function prefixIds(root, p) {
  root.querySelectorAll('style').forEach((s) => s.remove()); // shared, see above
  const ids = new Set();
  root.querySelectorAll('[id]').forEach((el) => { ids.add(el.id); el.id = p + el.id; });
  const fix = (v) => v.replace(/url\(#([^)]+)\)/g, (m, id) => (ids.has(id) ? `url(#${p}${id})` : m));
  for (const el of root.querySelectorAll('*')) {
    for (const a of [...el.attributes]) {
      if ((a.name === 'href' || a.name === 'xlink:href') && a.value.startsWith('#') && ids.has(a.value.slice(1))) el.setAttribute(a.name, '#' + p + a.value.slice(1));
      else if (a.value.includes('url(#')) el.setAttribute(a.name, fix(a.value));
    }
  }
}

export const actors = new Map(); // cast id → actor
export const effects = new Set(); // stage effects still running (a scene ends after they finish)
function trackEffect(p) { const q = Promise.resolve(p).catch(() => {}); effects.add(q); q.finally(() => effects.delete(q)); return p; }

let audioCtx = null;
export const ac = () => { audioCtx ||= new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume?.(); return audioCtx; };

/** A puppet on the stage: the EdgarPuppet plus where it stands, and the stage directions that move it. */
function makeActor(cast) {
  const prefix = 'p' + cast.id + '-';
  const kind = kindId(cast);
  const svg = PUPPET_KINDS[kind].svg.cloneNode(true);
  const VIEWBOX = svg.viewBox.baseVal;
  prefixIds(svg, prefix);
  svg.setAttribute('aria-label', cast.name);
  const wrap = document.createElement('div');
  const voiceOnly = !!PUPPET_KINDS[kind].voiceOnly; // (a narrator)
  wrap.className = 'actor' + (voiceOnly ? ' voice-only' : '');
  const holder = document.createElement('div'); // between the wrapper (moves, and the poof / fade / beam effects) and the svg (presence): the rotation and opacity properties
  holder.className = 'actor-holder';
  holder.appendChild(svg);
  wrap.appendChild(holder);
  actorsEl.appendChild(wrap);
  const model = PUPPET_KINDS[kind].manifest?.rig === 'model' ? PUPPET_KINDS[kind].manifest.model : null;
  const puppet = EdgarPuppet.create(svg, { idPrefix: prefix, model, profiles: PUPPET_KINDS[kind].manifest?.profiles });
  const body = model ? new Body3d(PUPPET_KINDS[kind].url, puppet, model) : null; // (a 3D puppet: its canvas is over its svg, which is only what is measured and clicked)
  if (body) {
    holder.appendChild(body.canvas);
    puppet.onFrame = () => {
      if (body.in3d) { if (level !== 'off' && (!running || sceneTok.done)) render3dSoon(!running); return; } // (in the scene's 3D space: drawn there, every frame while a scene plays; once it is over, the puppet still breathes and blinks)
      if (level === 'off' || !wrap.isConnected || wrap.style.opacity === '0' || document.hidden) return;
      body.draw(Math.min(devicePixelRatio || 1, 2) * cur.s);
    };
    body.ready.then(() => render3dSoon());
  }
  const a = { cast, kind, voiceOnly, vb: VIEWBOX, wrap, holder, svg, puppet, body, props: {}, over: null, st: { spot: 'center', scale: 1, hidden: false, away: 0 } };
  const st = a.st;
  let cur = { x: 0, y: 0, s: 1 }, token = 0, figure = null, walking = null; // (walking: the gesture of the steps it is taking across the stage)
  // what the properties (see Properties and keyframes) drive: pos { x, y } (where the figure's anchor point is, as fractions of the stage: its middle
  // unless the lane moves the anchor) and scale override the spot and size the stage directions work with; rot and opacity are the holder's. null: not
  // driven, the stage directions rule. anchor: the lane's anchor point, in fractions of the drawn figure (see anchorOf); it turns and scales about it.
  const drive = { pos: null, scale: null, rot: 0, opacity: 100, anchor: { x: 0.5, y: 0.5 } };
  const S = () => drive.scale ?? st.scale;
  const clampScale = (v) => { v = parseFloat(v); return Number.isFinite(v) ? Math.min(3, Math.max(0.2, v)) : 1; };
  const ALIASES = { top: 'topCenter', bottom: 'bottomCenter', middle: 'center', home: 'center', centre: 'center', mid: 'center',
    upperleft: 'topLeft', upperright: 'topRight', lowerleft: 'bottomLeft', lowerright: 'bottomRight',
    centerleft: 'left', leftcenter: 'left', centerright: 'right', rightcenter: 'right', topmiddle: 'topCenter', bottommiddle: 'bottomCenter' };
  /** One of the nine spots (by any of its names), or a free place { x, y }: where the middle of the figure goes, as fractions of the stage. */
  const spotName = (arg) => {
    if (arg && typeof arg === 'object') return Number.isFinite(arg.x) && Number.isFinite(arg.y) ? { x: arg.x, y: arg.y } : null;
    const k = String(arg || '').replace(/[-_\s]/g, '').toLowerCase();
    return STAGE_SPOTS.find((n) => n.toLowerCase() === k) || ALIASES[k] || null;
  };

  // the drawn figure (body, limbs, shadow) as a fraction of the SVG box, so "left" puts the puppet at the edge, not its margin
  function figureBox() {
    if (figure) return figure;
    let b;
    // (always the front's: every profile stands in the same place at the same size, so turning doesn't move it)
    const sides = [...svg.children].filter((g) => g.hasAttribute('data-profile')), was = sides.map((g) => g.style.display);
    sides.forEach((g) => { g.style.display = g.getAttribute('data-profile') === 'front' ? '' : 'none'; });
    if (svg.dataset.figure) { const [x, y, width, height] = svg.dataset.figure.split(' ').map(Number); b = { x, y, width, height }; }
    else try { b = svg.getBBox(); } catch { b = null; }
    sides.forEach((g, i) => { g.style.display = was[i]; });
    if (!b || !b.width) b = { x: VIEWBOX.x, y: VIEWBOX.y, width: VIEWBOX.width, height: VIEWBOX.height };
    figure = { x0: (b.x - VIEWBOX.x) / VIEWBOX.width, x1: (b.x + b.width - VIEWBOX.x) / VIEWBOX.width, y0: (b.y - VIEWBOX.y) / VIEWBOX.height, y1: (b.y + b.height - VIEWBOX.y) / VIEWBOX.height };
    return figure;
  }
  /** translate (px from the stage centre) and scale that put the figure at a spot */
  function target(spot, s, A = drive.anchor) { // (a free place puts the anchor point there; the nine spots put the figure's edges or middle)
    const W = wrap.clientWidth, H = wrap.clientHeight, SW = stageEl.clientWidth, SH = stageEl.clientHeight;
    if (!W || !H) return { x: 0, y: 0, s };
    const f = figureBox(), m = Math.max(4, Math.min(SW, SH) * 0.03);
    const fx0 = s * (f.x0 - 0.5) * W, fx1 = s * (f.x1 - 0.5) * W, fy0 = s * (f.y0 - 0.5) * H, fy1 = s * (f.y1 - 0.5) * H;
    if (typeof spot === 'object') return { x: spot.x * SW - SW / 2 - (fx0 + (fx1 - fx0) * A.x), y: spot.y * SH - SH / 2 - (fy0 + (fy1 - fy0) * A.y), s };
    const col = /Left$|^left$/.test(spot) ? 'l' : /Right$|^right$/.test(spot) ? 'r' : 'c';
    const row = /^top/.test(spot) ? 't' : /^bottom/.test(spot) ? 'b' : 'm';
    const x = col === 'l' ? -SW / 2 + m - fx0 : col === 'r' ? SW / 2 - m - fx1 : -(fx0 + fx1) / 2;
    const y = row === 't' ? -SH / 2 + m - fy0 : row === 'b' ? SH / 2 - m - fy1 : -(fy0 + fy1) / 2;
    return { x, y, s };
  }
  function place(t, ms = 0, ease = 'cubic-bezier(.45,.05,.35,1)') {
    if (drive.scale) t = { ...t, s: drive.scale };
    if (drive.pos) t = target(drive.pos, t.s);
    wrap.style.transition = ms ? `transform ${ms}ms ${ease}` : 'none';
    wrap.style.transform = `translate(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px) scale(${t.s})`;
    cur = t;
  }
  function freeze() { // stop a walk or resize where the puppet is on screen now
    const tf = getComputedStyle(wrap).transform;
    const m = new DOMMatrixReadOnly(tf === 'none' ? undefined : tf);
    place({ x: m.e, y: m.f, s: Math.hypot(m.a, m.b) || cur.s });
    if (walking && puppet._gesture === walking) { puppet._gesture = null; walking.resolve(false); }
    walking = null;
  }
  const show = (on, ms = 150) => {
    wrap.style.transition = (wrap.style.transition && wrap.style.transition !== 'none' ? wrap.style.transition + ', ' : '') + `opacity ${ms}ms ease`;
    wrap.style.opacity = on ? '' : '0';
    if (on) offstage(false);
  };
  /** The drawn figure on the stage (px), upright: its middle cx, cy, its size w, h, and its anchor point px, py (ax, ay: in fractions of the figure). */
  function figRect(t, A = drive.anchor) {
    const W = wrap.clientWidth, H = wrap.clientHeight, f = figureBox();
    const at = (u, v) => ({ x: stageEl.clientWidth / 2 + t.x + (f.x0 + (f.x1 - f.x0) * u - 0.5) * W * t.s, y: stageEl.clientHeight / 2 + t.y + (f.y0 + (f.y1 - f.y0) * v - 0.5) * H * t.s });
    const c = at(0.5, 0.5), p = at(A.x, A.y);
    return { w: (f.x1 - f.x0) * W * t.s, h: (f.y1 - f.y0) * H * t.s, cx: c.x, cy: c.y, px: p.x, py: p.y, ax: A.x, ay: A.y };
  }
  function smoke(t) {
    const cloud = document.createElement('div');
    cloud.className = 'smoke';
    stageEl.appendChild(cloud);
    const { longest } = smokeCloud(cloud, figRect(t), Math.random);
    setTimeout(() => cloud.remove(), longest + 50);
  }
  function beam(t, ms = 1500, dir = 'out') {
    beamSound(ms, dir);
    const host = document.createElement('div');
    stageEl.appendChild(host);
    beamColumn(host, figRect(t), ms, Math.random);
    setTimeout(() => host.remove(), ms + 900);
  }
  function shimmer(dir, ms) {
    const glow = 'brightness(1.9) saturate(.6) drop-shadow(0 0 10px rgba(150, 230, 255, .95))';
    const frames = dir === 'out'
      ? [{ opacity: 1, filter: 'none' }, { opacity: 1, filter: glow, offset: 0.3 }, { opacity: 0.45, offset: 0.5 }, { opacity: 0.85, offset: 0.58 }, { opacity: 0.25, offset: 0.72 }, { opacity: 0.55, offset: 0.8 }, { opacity: 0, filter: glow }]
      : [{ opacity: 0, filter: glow }, { opacity: 0.5, offset: 0.25 }, { opacity: 0.2, offset: 0.35 }, { opacity: 0.75, offset: 0.5 }, { opacity: 0.45, offset: 0.6 }, { opacity: 1, filter: glow, offset: 0.75 }, { opacity: 1, filter: 'none' }];
    return wrap.animate(frames, { duration: ms, easing: 'linear', fill: 'forwards' });
  }

  async function moveTo(spotArg, how = 'walk', { scale } = {}) {
    const spot = spotName(spotArg) || (spotArg == null ? st.spot : null);
    if (!spot) { console.warn(`[stage] ${cast.name}: unknown spot`, spotArg); return; }
    const my = ++token;
    st.spot = spot;
    if (scale != null) st.scale = clampScale(scale);
    const t = target(spot, S());
    if (how === 'instant') { place(t); if (st.hidden) { st.hidden = false; show(true, 0); } return; }
    if (how === 'walk' && !st.hidden && drive.pos) { place(t); return; } // keyframed position: it is where the keys say, a walk has nowhere to go
    if (how === 'walk' && !st.hidden) {
      if (walking && puppet._gesture === walking) freeze(); // still walking somewhere: it sets off from where it has got to
      const dist = Math.hypot(t.x - cur.x, t.y - cur.y);
      const steps = puppet._gestureDef('walk'), stride = steps?.stride > 0 && steps.stride * figRect(t).h; // (a walk drawn for this profile: as fast as its steps go, so its feet don't slide)
      const ms = Math.round(stride ? Math.min(12000, Math.max(300, (dist / stride) * steps.cycle)) : Math.min(2600, 500 + dist * 1.6 * (800 / Math.max(300, stageEl.clientHeight))));
      const ahead = { left: -1, right: 1 }[puppet.profile] || 0; // (going the way it isn't facing, it walks backwards)
      const back = ahead * (t.x - cur.x) < 0, free = !puppet._gesture;
      place(t, ms, stride ? 'linear' : undefined);
      // the steps go by the move itself, not by a clock of their own: a busy page starts (or draws) the move late, and it would slide on after its last step
      const move = wrap.getAnimations().find((an) => an.transitionProperty === 'transform');
      if (steps && dist > 20 && free) {
        puppet.gesture('walk', { duration: ms, reverse: back, clock: move && (() => move.currentTime ?? ms) }).catch(() => {}); // (null: the move was cut short)
        walking = puppet._gesture;
      }
      await wait(ms);
      if (move && my === token) await Promise.race([move.finished.catch(() => {}), wait(3000)]);
      if (my === token && (drive.pos || drive.scale)) place(target(drive.pos || st.spot, S()));
      return;
    }
    st.away++; // until it reappears, a [scale] only changes the size it comes back at
    try { await (how === 'beam' ? beamTo(my) : swapTo(my, how)); } finally { st.away--; }
  }
  async function swapTo(my, how) {
    const out = how === 'poof' ? 230 : 0, fadeMs = how === 'poof' ? 120 : 350;
    if (!st.hidden) {
      freeze();
      if (how === 'poof') smoke(cur);
      await wait(out); if (my !== token) return;
      show(false, fadeMs); await wait(fadeMs + 60); if (my !== token) return;
    }
    place(target(st.spot, S()));
    await wait(how === 'poof' ? 220 : 60); if (my !== token) return;
    if (how === 'poof') smoke(cur);
    await wait(how === 'poof' ? 180 : 0); if (my !== token) return;
    st.hidden = false;
    show(true, how === 'poof' ? 160 : 350);
    await wait(how === 'poof' ? 220 : 360);
  }
  async function beamOut(my) {
    if (st.hidden) return true;
    freeze();
    beam(cur, 1500);
    await wait(250); if (my !== token) return false;
    const an = shimmer('out', 1000);
    await wait(1000);
    wrap.style.transition = 'none'; wrap.style.opacity = '0'; an.cancel();
    st.hidden = true;
    return my === token;
  }
  async function beamIn(my) {
    place(target(st.spot, S()));
    wrap.style.opacity = '0';
    beam(cur, 1500, 'in');
    await wait(300); if (my !== token) return;
    const an = shimmer('in', 1000);
    await wait(1000);
    wrap.style.transition = 'none'; wrap.style.opacity = ''; an.cancel();
    st.hidden = false;
    await wait(250);
  }
  async function beamTo(my) { if (!(await beamOut(my))) return; await wait(250); if (my !== token) return; await beamIn(my); }
  async function vanish(how = 'poof') {
    const my = ++token;
    if (how === 'beam') { await beamOut(my); return; }
    if (st.hidden) return;
    freeze();
    if (how === 'poof') { smoke(cur); await wait(230); if (my !== token) return; }
    st.hidden = true;
    show(false, how === 'poof' ? 120 : 350);
    await wait(how === 'poof' ? 160 : 380);
  }
  function setScale(v, ms = 600) {
    st.scale = clampScale(v);
    if (st.hidden || st.away) return;
    place(target(st.spot, S()), ms);
  }
  /** Straight to its home spot and size (or hidden, if it starts off stage). a.over: this scene's own place and size for it (the lane's). */
  function goHome({ show = false } = {}) { // show: arrives on stage even if it starts off stage
    ++token; st.away = 0;
    freeze();
    const h = cast.home || {}, o = a.over || {};
    a.overOn = !!a.over;
    st.spot = spotName(o.pos) || spotName(o.spot ?? h.spot) || 'center';
    st.scale = clampScale(o.scale ?? h.scale ?? 1);
    st.hidden = show ? false : !!h.hidden;
    face();
    wrap.getAnimations().forEach((an) => an.cancel());
    place(target(st.spot, S()));
    wrap.style.transition = 'none';
    wrap.style.opacity = st.hidden ? '0' : '';
    offstage(st.hidden);
  }
  /** Turn it to the profile it starts this scene in (its layer's, else the cast's), if it has that one. */
  function face() {
    const p = homeOf(a).profile;
    puppet.setProfile(puppet.profiles.includes(p) ? p : puppet.profiles[0]);
  }
  /** Starts off stage: the editor shows it as a faint, outlined ghost (CSS, only while nothing plays), so it can be found and placed. */
  function offstage(on) {
    wrap.classList.toggle('offstage', on);
    wrap.title = on ? `${cast.name} starts off stage: [appear] or [beamIn] brings them on (Edit ${cast.name}… to change)` : '';
  }
  /** Whether it is in the scene right now: 'on', a faint 'ghost' (the editor shows it outside its in / out) or 'off'. It has
   *  a layer of its own (the svg's opacity), apart from the wrapper's, which the poof, fade and beam effects use. */
  let level = 'on';
  function setPresence(lv, ms = 0) {
    level = lv;
    svg.style.transition = ms ? `opacity ${ms}ms ease` : 'none';
    if (ms) void svg.getBoundingClientRect(); // so the fade starts from where it is
    svg.style.opacity = lv === 'on' ? '' : lv === 'ghost' ? '0.28' : '0';
    if (body) { body.canvas.style.transition = svg.style.transition; body.canvas.style.opacity = svg.style.opacity; }
    wrap.style.pointerEvents = lv === 'off' ? 'none' : '';
  }
  function relayout() { figure = null; if (!st.away) place(target(st.spot, S())); }
  /** Properties at this moment (from the editor's playhead, or the scene's clock while it plays): { pos, scale, rot, opacity, fx, blend, tr }.
   *  pos and scale only when keyframed; fx: its effects; tr: what a transition does to it now (see transLook). */
  function setProps(p = {}) {
    a.props = p;
    const pos = p.pos ? { x: p.pos.x, y: p.pos.y } : null, sc = p.scale > 0 ? p.scale : null, rot = +p.rot || 0, tr = p.tr || {};
    const op = (p.opacity ?? 100) * (tr.op ?? 1), k = tr.scale ?? 1, A = p.anchor || { x: 0.5, y: 0.5 };
    const moved = pos?.x !== drive.pos?.x || pos?.y !== drive.pos?.y || sc !== drive.scale || A.x !== drive.anchor.x || A.y !== drive.anchor.y;
    drive.pos = pos; drive.scale = sc; drive.anchor = { x: A.x, y: A.y };
    if (moved && !st.away && !(walking && puppet._gesture === walking)) place(target(pos || st.spot, S()));
    drive.opacity = op; holder.style.opacity = op < 100 ? String(Math.max(0, op) / 100) : '';
    drive.rot = rot;
    const sx = p.sx ?? 1, sy = p.sy ?? 1; // (Scale X and Y apart, or flipped: see scaleAt)
    drive.sx = sx; drive.sy = sy;
    const f = figureBox(); // (the pivot is the anchor point, in the drawn figure)
    holder.style.transformOrigin = `${(f.x0 + (f.x1 - f.x0) * A.x) * 100}% ${(f.y0 + (f.y1 - f.y0) * A.y) * 100}%`;
    let mv = '';
    if (tr.dx || tr.dy) { // (moved in stage px; the holder sits in the scaled wrap, so in its own px)
      const ws = wrap.getBoundingClientRect().width / (wrap.offsetWidth || 1) || 1, sr = stageEl.getBoundingClientRect(), z = stageEl.clientWidth / (sr.width || 1);
      mv = `translate(${((tr.dx || 0) * stageEl.clientWidth / z / ws).toFixed(2)}px, ${((tr.dy || 0) * stageEl.clientHeight / z / ws).toFixed(2)}px)`;
    }
    if (tr.sink) mv += ` translate(0, ${(tr.sink * holder.offsetHeight * (f.y1 - f.y0)).toFixed(2)}px)`; // (down into the ground by that much of its figure)
    const tsx = tr.sx ?? 1, tsy = tr.sy ?? 1, trot = rot + (tr.rot || 0);
    holder.style.transform = [mv, trot ? `rotate(${trot.toFixed(2)}deg)` : '', k !== 1 ? `scale(${k.toFixed(4)})` : '', tsx !== 1 || tsy !== 1 ? `scale(${tsx.toFixed(4)}, ${tsy.toFixed(4)})` : '', sx !== 1 || sy !== 1 ? `scale(${sx.toFixed(4)}, ${sy.toFixed(4)})` : ''].filter(Boolean).join(' ');
    holder.style.filter = [fxFilter(p.fx || {}, 100, holder), transFilter(tr, holder)].filter(Boolean).join(' ');
    holder.style.mixBlendMode = p.blend || '';
    holder.style.clipPath = transClip(tr, f, holder.offsetWidth, holder.offsetHeight);
    holder.style.webkitBoxReflect = fxReflect(p.fx, null, (1 - f.y1) * holder.offsetHeight); // (mirrored at the figure's feet, not the bottom of its box)
    masksSoon();
  }
  /** Where the figure's anchor point is (fractions of the stage; its middle by default) at one of the spots (or a free place) and a size. */
  function centreOf(spotArg, s, A = drive.anchor) {
    const r = figRect(target(spotName(spotArg) || 'center', s, A), A);
    return { x: r.px / stageEl.clientWidth, y: r.py / stageEl.clientHeight };
  }
  function applyLook() { (body?.canvas || svg).style.filter = cast.hue ? `hue-rotate(${cast.hue}deg)` : ''; }
  /** Where it is right now, a walk or a fade halfway included: { x, y (its anchor point), fx, fy (its feet), h (its figure's height), op } in stage px. For a 3D puppet in 3D space. */
  function live() {
    const cs = getComputedStyle(wrap), m = new DOMMatrixReadOnly(cs.transform === 'none' ? undefined : cs.transform), t = { x: m.e, y: m.f, s: Math.hypot(m.a, m.b) || cur.s };
    const r = figRect(t), c = figRect(t, { x: 0.5, y: 1 });
    return { x: r.px, y: r.py, fx: c.px, fy: c.py, h: r.h, op: +cs.opacity * +getComputedStyle(svg).opacity };
  }
  /** Out of the page for good (the cast changed, or its kind was replaced). */
  function drop() { body?.destroy(); puppet.destroy(); wrap.remove(); }

  // [actions] this puppet reaches in its lines
  const holdFor = (p) => trackEffect(p);
  puppet.on('tag', (name, arg) => {
    const n = name.toLowerCase();
    if (voiceOnly && !['show', 'hide', 'resetscene', 'reset'].includes(n) && !EVENT_TAGS[n]) return; // (nobody to move or size)
    if (n === 'walk' && (!arg || parseFloat(arg) > 0)) return; // (on the spot: the puppet did it)
    if (STAGE_MOVES[n]) { const p = moveTo(arg ?? 'center', STAGE_MOVES[n]); STAGE_MOVES[n] === 'walk' || STAGE_MOVES[n] === 'instant' ? trackEffect(p) : holdFor(p); }
    else if (n === 'scale' || n === 'size') setScale(arg ?? 1);
    else if (n === 'grow' || n === 'bigger') setScale(st.scale * (parseFloat(arg) || 1.25));
    else if (n === 'shrink' || n === 'smaller') setScale(st.scale / (parseFloat(arg) || 1.25));
    else if (n === 'vanish' || n === 'disappear') holdFor(vanish('poof'));
    else if (n === 'appear' || n === 'reappear') holdFor(moveTo(arg ?? st.spot, 'poof'));
    else if (n === 'beamout') holdFor(vanish('beam'));
    else if (n === 'beamin') holdFor(moveTo(arg ?? st.spot, 'beam'));
    else if (n === 'bg' || n === 'background') console.warn(`[${name}${arg ? ' ' + arg : ''}] backgrounds are art now: put the picture in the scene, send it to the back, and use [show …] / [hide …]`);
    else if (n === 'show' || n === 'hide') setArtVisible(arg, n === 'show');
    else if (n === 'resetscene' || n === 'reset') resetStage({ animate: true });
    else if (EVENT_TAGS[n]) holdFor(fireStageEvent(EVENT_TAGS[n], parseFloat(arg) > 0 ? Math.min(3, Math.max(0.2, parseFloat(arg))) : 1));
  });
  puppet.on('tts', (e) => ttsNote(e));
  puppet.on('error', (e) => console.warn(`[voice] ${cast.name}:`, e?.message || e));

  Object.defineProperties(a, Object.getOwnPropertyDescriptors({ moveTo, vanish, setScale, goHome, face, setPresence, relayout, applyLook, spotName, setProps, centreOf, live, drop, get drive() { return drive; }, get here() { return level === 'on'; }, get spot() { return st.spot; }, get scale() { return st.scale; }, get hidden() { return voiceOnly || st.hidden; }, box: () => figRect(cur) }));
  applyLook();
  return a;
}

/** Make the stage match the cast: add new puppets, drop removed ones, refresh colours. */
export function syncActors() {
  for (const [id, a] of actors) if (!comp.cast.includes(a.cast)) { a.drop(); actors.delete(id); }
  for (const c of comp.cast) {
    let a = actors.get(c.id);
    if (a && (a.cast !== c || a.kind !== kindId(c))) { a.drop(); actors.delete(c.id); a = null; }
    if (!a) { a = makeActor(c); actors.set(c.id, a); layoutActors(); a.goHome(); }
    a.cast = c; a.applyLook();
  }
  if (artShown) showArt(artShown); // puppets take their place in the layers
}
export function layoutActors() {
  const SW = stageEl.clientWidth, SH = stageEl.clientHeight;
  if (!SW || !SH) return;
  const h = SH * 0.92;
  for (const a of actors.values()) {
    const w = h * a.vb.width / a.vb.height;
    Object.assign(a.wrap.style, { width: w + 'px', height: h + 'px', left: (SW - w) / 2 + 'px', top: (SH - h) / 2 + 'px' });
    a.relayout();
  }
  render3dSoon(); // (the stage may have a new size)
  masksSoon();
}

export function resetLook(a) {
  a.puppet.resetRig();
  a.puppet.setExpression('neutral');
  a.puppet.setEyes('auto');
  a.puppet.lookAt(null);
  a.puppet.holdMouth(null);
}
/**
 * Where a puppet starts in the scene it is in: the lane's own place and size where it has them (lane.x, lane.y: where the middle of
 * the figure is, as fractions of the stage; or lane.spot, one of the nine; lane.scale), else the cast member's home.
 */
export const laneOver = (lane) => {
  if (!lane) return null;
  const o = {}, kp = sampleKeys('pos', lane.anim?.pos, 0), ks = sampleKeys('scale', lane.anim?.scale, 0); // (keyframed: where the keys put it at the start)
  if (ks) o.scale = Math.abs(ks); else if (lane.scale) o.scale = Math.abs(+lane.scale); // (its size; a negative scale flips it, see scaleAt)
  if (kp) o.pos = kp; else if (Number.isFinite(lane.x) && Number.isFinite(lane.y)) o.pos = { x: lane.x, y: lane.y }; else if (lane.spot) o.spot = lane.spot;
  if (lane.profile) o.profile = lane.profile;
  return Object.keys(o).length ? o : null;
};

/** { spot, scale, hidden, profile } this puppet starts the scene it is in with (spot: a name, or { x, y }). */
export function homeOf(a) {
  const h = a.cast.home || {}, o = a.over || {};
  return { spot: o.pos || a.spotName(o.spot ?? h.spot) || 'center', scale: o.scale ?? h.scale ?? 1, hidden: a.voiceOnly || !!h.hidden, profile: o.profile || h.profile || 'front' };
}
export const sameSpot = (p, q) => (typeof p === 'object' && typeof q === 'object' ? Math.abs(p.x - q.x) < 0.002 && Math.abs(p.y - q.y) < 0.002 : p === q);
/**
 * Tell the puppets what the scene gives them (lane overrides). In the editor, a puppet whose place is overridden (or was, in the
 * scene before) is put there; a show with no overrides is left exactly as it was.
 */
export function syncOver(sc, { place = false } = {}) {
  for (const a of actors.values()) {
    const o = laneOver(laneOf(sc, a.cast.id));
    a.over = o;
    if (place && !running) a.face();
    if (place && !running && (o || a.overOn)) a.goHome(); // (a.overOn: it was put where a lane said, so it has to be put back)
  }
}
/** Everyone home, neutral and still. animate: puppets that aren't home fade there. */
export function resetStage({ animate = false } = {}) {
  for (const a of actors.values()) {
    if (!animate) a.puppet.stop();
    resetLook(a);
    const h = homeOf(a);
    const atHome = sameSpot(a.spot, h.spot) && Math.abs(a.scale - h.scale) < 0.01 && a.hidden === !!h.hidden;
    a.face();
    if (!animate) a.goHome();
    else if (!atHome) trackEffect(h.hidden ? a.vanish('fade') : a.moveTo(h.spot, 'fade', { scale: h.scale }));
  }
  if (!animate) applyPresence();
}

/** A cloud of smoke puffs round a figure (r: { cx, cy, w, h } in px, in the host's coordinates). Returns its animations and how long they last (ms). */
function smokeCloud(host, r, random) {
  const fw = r.w, fh = r.h, rand = (lo, hi) => lo + random() * (hi - lo), anims = [];
  const size = Math.min(Math.max(fw, fh * 0.75), Math.max(fh * 1.4, Math.sqrt(fw * fh))); // (a wide, short thing, a title say, gets smaller puffs along it)
  let longest = 0;
  for (let i = 0; i < 22; i++) {
    const puff = document.createElement('span');
    const d = rand(0.32, 0.55) * size;
    const px = r.cx + rand(-0.45, 0.45) * fw, py = r.cy + rand(-0.2, 0.5) * fh;
    Object.assign(puff.style, { width: d + 'px', height: d + 'px', left: px - d / 2 + 'px', top: py - d / 2 + 'px' });
    host.appendChild(puff);
    const dur = rand(900, 1400), delay = rand(0, 180), rise = rand(0.35, 0.7) * Math.max(fh, size * 0.8), drift = rand(-0.2, 0.2) * fw;
    longest = Math.max(longest, dur + delay);
    anims.push(puff.animate([
      { transform: 'translate(0,0) scale(.15)', opacity: 0 },
      { transform: `translate(${drift * 0.3}px, ${-rise * 0.2}px) scale(1)`, opacity: 0.95, offset: 0.22 },
      { transform: `translate(${drift}px, ${-rise}px) scale(1.45)`, opacity: 0 },
    ], { duration: dur, delay, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' }));
  }
  return { anims, longest };
}
/** Twinkling stars over and round a figure, for ms (and a little after): they swirl in, flash and fade. Returns their animations. */
function sparkleBurst(host, r, ms, random) {
  const rand = (lo, hi) => lo + random() * (hi - lo), anims = [], size = Math.max(10, Math.min(r.w, r.h) * 0.16), colours = ['#fff6c2', '#ffd76a', '#ffffff', '#c9f0ff', '#ffc2f0'];
  for (let i = 0; i < 34; i++) {
    const star = document.createElement('span');
    const d = rand(0.35, 1) * size, ang = rand(0, Math.PI * 2), rad = rand(0.15, 0.62);
    const ex = r.cx + Math.cos(ang) * rad * r.w, ey = r.cy + Math.sin(ang) * rad * r.h; // where it twinkles
    Object.assign(star.style, { width: d + 'px', height: d + 'px', left: ex - d / 2 + 'px', top: ey - d / 2 + 'px', color: colours[i % colours.length] });
    star.textContent = '✦';
    star.style.fontSize = d + 'px';
    host.appendChild(star);
    const delay = rand(0, ms * 0.55), dur = rand(ms * 0.35, ms * 0.6) + 250, swirl = rand(-0.25, 0.25) * r.w, spin = rand(-180, 180);
    anims.push(star.animate([
      { transform: `translate(${swirl}px, ${rand(0.05, 0.2) * r.h}px) scale(0) rotate(0deg)`, opacity: 0 },
      { transform: `translate(${swirl * 0.3}px, 0) scale(1.25) rotate(${spin * 0.5}deg)`, opacity: 1, offset: 0.35 },
      { transform: `translate(0, ${-rand(0.03, 0.12) * r.h}px) scale(0) rotate(${spin}deg)`, opacity: 0 },
    ], { duration: dur, delay, easing: 'ease-out', fill: 'both' }));
  }
  return { anims };
}
/** Speed lines across the stage at a figure's height, for a zip: side -1 is the left, 1 the right; going in, they rush towards the figure's place. */
function speedLines(host, r, ms, side, dir, random) {
  const rand = (lo, hi) => lo + random() * (hi - lo), anims = [], W = stageEl.clientWidth || 1000, go = dir === 'in' ? -side : side; // (the way they travel)
  for (let i = 0; i < 16; i++) {
    const ln = document.createElement('span'), lw = rand(0.12, 0.35) * W, y = r.cy + rand(-0.45, 0.45) * r.h;
    Object.assign(ln.style, { width: lw + 'px', height: Math.max(1.5, rand(1, 3.5) * (W / 1000)) + 'px', top: y + 'px', left: (go > 0 ? -lw : W) + 'px' });
    host.appendChild(ln);
    const delay = dir === 'in' ? rand(0, ms * 0.5) : rand(ms * 0.25, ms * 0.7), dur = rand(220, 420);
    anims.push(ln.animate([{ transform: 'translateX(0)', opacity: 0 }, { opacity: 0.9, offset: 0.25 }, { transform: `translateX(${go * (W + lw)}px)`, opacity: 0 }],
      { duration: dur, delay, easing: 'linear', fill: 'both' }));
  }
  return { anims };
}
/** A transporter beam column with rising sparkles over a figure, lasting ms. Returns its animations. */
function beamColumn(host, r, ms, random) {
  const el = document.createElement('div');
  el.className = 'beam';
  const bw = r.w * 0.95, bh = r.h * 1.12, rand = (lo, hi) => lo + random() * (hi - lo);
  Object.assign(el.style, { left: r.cx - bw / 2 + 'px', top: r.cy - bh / 2 + 'px', width: bw + 'px', height: bh + 'px' });
  el.innerHTML = '<div class="beam-col"></div><div class="beam-scan"></div>';
  host.appendChild(el);
  const anims = [
    el.animate([{ opacity: 0, transform: 'scaleX(.15)' }, { opacity: 1, transform: 'scaleX(1)', offset: 0.2 }, { opacity: 1, transform: 'scaleX(1)', offset: 0.75 }, { opacity: 0, transform: 'scaleX(.3)' }],
      { duration: ms, easing: 'ease-in-out', fill: 'both' }),
    el.querySelector('.beam-scan').animate([{ backgroundPosition: '0 0' }, { backgroundPosition: `0 ${-bh}px` }], { duration: ms, easing: 'linear' }),
  ];
  const k = Math.max(0.6, bh / 1.12 / (stageEl.clientHeight * 0.85 || 1));
  for (let i = 0; i < 110; i++) {
    const sp = document.createElement('span');
    const d = rand(2, 5) * k;
    Object.assign(sp.style, { width: d + 'px', height: d + 'px', left: rand(0.08, 0.92) * bw + 'px', top: rand(0.05, 0.98) * bh + 'px' });
    el.appendChild(sp);
    const dur = rand(350, 750), delay = rand(0.1, 0.8) * ms - dur / 2;
    anims.push(sp.animate([{ opacity: 0, transform: 'translateY(0) scale(.4)' }, { opacity: 1, transform: `translateY(${-rand(6, 24)}px) scale(1.3)`, offset: 0.4 }, { opacity: 0, transform: `translateY(${-rand(26, 50)}px) scale(.5)` }],
      { duration: dur, delay: Math.max(0, delay), easing: 'ease-out', fill: 'both' }));
  }
  return { anims };
}
/** Where a layer is drawn on the stage now: { cx, cy, w, h } in stage px, or null. */
function layerRect(L) {
  if (L.kind === 'puppet') { const a = actors.get(L.cast.id); return a && a.here && !a.voiceOnly ? a.box() : null; }
  const el = artEls.get(L.art.id);
  if (!el || el.hidden) return null;
  const S = stageEl.getBoundingClientRect(), b = el.getBoundingClientRect(), k = stageEl.clientWidth / (S.width || 1);
  return b.width ? { cx: (b.left + b.width / 2 - S.left) * k, cy: (b.top + b.height / 2 - S.top) * k, w: b.width * k, h: b.height * k } : null;
}
/**
 * The smoke and beams of the transitions playing at time t in a scene, drawn on the stage. They are paused animations set to the moment, so the
 * editor scrubs through them; while a scene plays the beam's sound starts with it. Pass no scene to clear them.
 */
const transFx = new Map(); // layer + which transition → { sig, host, anims }
export function drawTransFx(sc, t = 0) {
  const want = new Set();
  for (const L of sc ? sceneLayers(sc) : []) {
    effectArtFx(L, t, want); // (a timed effect's lightning, smoke, sparks and laser: whether or not the layer has transitions)
    const tr = L.item.trans;
    if (!tr) continue;
    for (const dir of ['in', 'out']) {
      const x = tr[dir];
      if (x && TRANS_ART[x.type]) { artFx(L, sc, dir, x, t, want); continue; }
      if (!x || !['smoke', 'beam', 'sparkle', 'zip-left', 'zip-right'].includes(x.type)) continue;
      const zip = x.type.startsWith('zip');
      const start = dir === 'in' ? rawIn(L.item) : (transEnd(L.item, sc) ?? NaN) - x.dur;
      const at = t - start, len = x.type === 'smoke' ? 1.7 : x.type === 'sparkle' ? x.dur + 0.6 : zip ? x.dur + 0.35 : x.dur + 0.9;
      if (!(at >= 0 && at < len)) continue;
      const r = layerRect(L);
      if (!r) continue;
      const key = L.key + dir, sig = [x.type, x.dur, start, ...(zip ? [r.cy, r.h] : [r.cx, r.cy, r.w, r.h]).map((v) => Math.round(v / 3))].join(); // (a zip's figure moves: its lines keep to its height)
      want.add(key);
      let o = transFx.get(key);
      if (o && o.sig !== sig) { o.host.remove(); o = null; }
      if (!o) {
        const host = document.createElement('div');
        host.className = 'trans-fx' + (x.type === 'smoke' ? ' smoke' : x.type === 'sparkle' ? ' sparkle' : zip ? ' zip' : '');
        stageEl.appendChild(host);
        const made = x.type === 'smoke' ? smokeCloud(host, r, seeded(key + start)) : x.type === 'sparkle' ? sparkleBurst(host, r, x.dur * 1000, seeded(key + start))
          : zip ? speedLines(host, r, x.dur * 1000, x.type === 'zip-left' ? -1 : 1, dir, seeded(key + start)) : beamColumn(host, r, x.dur * 1000, seeded(key + start));
        made.anims.forEach((an) => an.pause());
        o = { sig, host, anims: made.anims };
        transFx.set(key, o);
        if (x.type === 'beam' && (running || tl.previewing) && at < 0.2) beamSound(x.dur * 1000, dir);
      }
      for (const an of o.anims) an.currentTime = at * 1000;
    }
  }
  for (const [k, o] of transFx) if (!want.has(k)) { o.host.remove(); transFx.delete(k); }
}

/**
 * Where a laser leaves a layer and which way it goes: { x, y, dx, dy, s (its size, 1 for a figure as tall as the stage) } in stage px. From a puppet it is
 * the eye its drawing marks (data-laser="x y"; the last one, of the side it shows), else its near or right one, straight ahead from the side and
 * out past the ear and down from the front; it turns with the head, as it is worked out from where the eye is drawn at this moment.
 */
function laserEye(L, r) {
  const a = L.kind === 'puppet' && actors.get(L.cast.id), svg = a && a.wrap?.querySelector('svg');
  const side = svg && ([...svg.querySelectorAll('[data-profile]')].find((g) => g.style.display !== 'none') || svg);
  const el = side && ([...side.querySelectorAll('[data-laser]')].pop() || side.querySelector('[id$="eye-near"]') || side.querySelector('[id$="eye-r"]') || side.querySelector('[id$="eye-l"]'));
  const m = el?.getScreenCTM(), c = (el?.getAttribute('data-laser') || el?.getAttribute('data-center') || '').split(/[\s,]+/).map(Number);
  if (!m || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return { x: r.cx, y: r.cy, dx: -1, dy: 0, s: Math.max(0.4, r.h / stageEl.clientHeight) };
  const S = stageEl.getBoundingClientRect(), k = stageEl.clientWidth / (S.width || 1), front = !/^(left|right)/.test(side.getAttribute('data-profile') || '');
  const p = new DOMPoint(c[0], c[1]).matrixTransform(m), v = front ? [1, 0.45] : [-1, 0]; // (side views are drawn facing left, and mirrored to the right)
  const dx = m.a * v[0] + m.c * v[1], dy = m.b * v[0] + m.d * v[1], n = Math.hypot(dx, dy) || 1;
  return { x: (p.x - S.left) * k, y: (p.y - S.top) * k, dx: dx / n, dy: dy / n, s: Math.max(0.4, r.h / stageEl.clientHeight) };
}

/** What a layer's timed custom effects draw round it (shared/custom-effects.mjs art: lightning, smoke, sparks, laser), on a canvas of its own while they play. */
function effectArtFx(L, t, want) {
  const fx = L.item.fx;
  if (!fx) return;
  for (const c of CUSTOM.values()) {
    if (c.def.kind !== 'layer' || !c.art || !Object.keys(fx).some((k) => k.startsWith(c.def.id + ':'))) continue;
    const tm = timedAt(c, fx, t);
    if (!tm?.at && tm?.at !== 0) continue;
    const r = layerRect(L);
    if (!r) continue;
    const key = L.key + '~' + c.def.id, start = t - tm.at;
    want.add(key);
    let o = transFx.get(key);
    if (o && !o.cv) { o.host.remove(); o = null; }
    if (!o) {
      const host = document.createElement('div'), cv = document.createElement('canvas');
      host.className = 'trans-fx art';
      host.appendChild(cv);
      stageEl.appendChild(host);
      o = { host, cv, anims: [] };
      transFx.set(key, o);
    }
    const art = layerArt(c, paramsFrom(c, fx));
    if (running || tl.previewing) art.forEach((a, i) => { // (thunder, once as each bolt of lightning starts, or the laser's buzz)
      if (!['lightning', 'laser'].includes(a.type) || tm.at < a.at || tm.at > a.at + 0.25) return;
      const heard = o.heard ||= {};
      if (heard[i] !== undefined && Math.abs(heard[i] - start) < 0.05) return;
      heard[i] = start;
      if (a.type === 'laser') laserSound(laserCharge(a.dur), a.dur); else thunderSound(0.05 + a.dur * 0.08, Math.min(1, 0.4 + a.flash / 100));
    });
    drawEffectArt(o.cv, { art, at: tm.at, r, eye: art.some((a) => a.type === 'laser') ? laserEye(L, r) : null, W: stageEl.clientWidth, H: stageEl.clientHeight, seed: key + start });
  }
}

/** The art of a transition drawn on a canvas of its own (editor/trans-art.mjs): a lightning bolt, dust, a splash… */
function artFx(L, sc, dir, x, t, want) {
  const start = dir === 'in' ? rawIn(L.item) : (transEnd(L.item, sc) ?? NaN) - x.dur, at = t - start;
  if (!(at >= 0 && at < artLen(x.type, dir, x.dur))) return;
  const r = layerRect(L);
  if (!r) return;
  const key = L.key + dir;
  want.add(key);
  let o = transFx.get(key);
  if (o && !o.cv) { o.host.remove(); o = null; }
  if (!o) {
    const host = document.createElement('div'), cv = document.createElement('canvas');
    host.className = 'trans-fx art';
    host.appendChild(cv);
    stageEl.appendChild(host);
    o = { host, cv, anims: [] };
    transFx.set(key, o);
  }
  if (x.type === 'lightning' && (running || tl.previewing)) { // (thunder, once as it strikes)
    if (at < 0.25 && o.heard !== start) { o.heard = start; thunderSound(0.05 + x.dur * 0.08, 0.7); }
  }
  const tr = transLook({ type: x.type, dir, u: Math.min(1, at / x.dur) }) || {}, W = stageEl.clientWidth, H = stageEl.clientHeight, sy = (tr.scale ?? 1) * (tr.sy ?? 1), h = r.h / (sy || 1);
  const rest = L.kind === 'puppet' ? r // (a puppet's box is where its figure stands, not where the transition has moved it; art's is where it is drawn)
    : { cx: r.cx - (tr.dx || 0) * W, cy: r.cy - (tr.dy || 0) * H - (tr.sink || 0) * h, w: r.w / ((tr.scale ?? 1) * (tr.sx ?? 1) || 1), h };
  drawTransArt(o.cv, { type: x.type, dir, at, dur: x.dur, r: rest, W, H, seed: key + start });
}

/** A still copy of what the stage shows now (or black), to lay over the stage while a transition plays. Canvases and video frames are copied as pictures. */
export function stageSnapshot(black = false) {
  const g = document.createElement('div');
  g.className = 'scene-ghost';
  g.style.background = black ? '#000' : getComputedStyle(stageEl).backgroundColor;
  if (black) return g;
  const c = actorsEl.cloneNode(true);
  c.removeAttribute('id');
  ownMasks(c);
  const src = actorsEl.querySelectorAll('canvas, video'), dst = c.querySelectorAll('canvas, video');
  src.forEach((v, i) => {
    const d = dst[i];
    try {
      if (v.tagName === 'CANVAS') { d.getContext('2d').drawImage(v, 0, 0); return; }
      const cv = document.createElement('canvas');
      cv.width = v.videoWidth || 2; cv.height = v.videoHeight || 2;
      cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
      cv.className = d.className; cv.style.cssText = d.style.cssText;
      d.replaceWith(cv);
    } catch { /* (a frame that can't be copied is left blank) */ }
  });
  g.appendChild(c);
  return g;
}
/** Another copy of a still of the stage (stageSnapshot), its canvases copied over too. */
function snapCopy(g) {
  const c = g.cloneNode(true), src = g.querySelectorAll('canvas'), dst = c.querySelectorAll('canvas');
  src.forEach((v, i) => { try { dst[i].width = v.width; dst[i].height = v.height; dst[i].getContext('2d').drawImage(v, 0, 0); } catch { /* (left blank) */ } });
  return c;
}
const SCENE_FILTER_TRANS = ['dissolve', 'burn', 'melt', 'dream'];
/** The scene transitions drawn through SVG filters of their own, on the old scene (ghost) or the new (N), W × H px: { els (the filters, to take
 *  away after), draw(u (0 to 1), ms since it started) } for each frame. */
function sceneFilterTrans(type, ghost, N, W, H) {
  const k = Math.max(0.2, W / 1000), rand = seeded(type + Math.round(performance.now())), seed = 1 + Math.floor(rand() * 900);
  const alphaOf = (K, th) => `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${K} 0 0 0 ${(0.5 - K * th).toFixed(3)}`; // (opaque where the noise is over th)
  if (type === 'dissolve') { // the old scene breaks up into specks, gone in a random scatter
    const f = tempFilter(`<feTurbulence type="fractalNoise" baseFrequency="${(0.09 / k).toFixed(4)}" numOctaves="3" seed="${seed}" result="n"/>
      <feColorMatrix in="n" type="matrix" values="${alphaOf(30, 0)}" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/>`);
    const cm = f.querySelector('feColorMatrix');
    ghost.style.filter = fxUrl(f.id);
    return { els: [f], draw: (u) => cm.setAttribute('values', alphaOf(30, 0.22 + 0.58 * u)) };
  }
  if (type === 'burn') { // holes burn through the old scene like film stuck in a projector: glowing edges, charred round them
    const f = tempFilter(`<feTurbulence type="fractalNoise" baseFrequency="${(0.0045 / k).toFixed(5)}" numOctaves="4" seed="${seed}" result="n"/>
      <feColorMatrix in="n" type="matrix" values="${alphaOf(40, 0)}" result="m0"/>
      <feColorMatrix in="n" type="matrix" values="${alphaOf(40, 0)}" result="m1"/>
      <feColorMatrix in="n" type="matrix" values="${alphaOf(40, 0)}" result="m2"/>
      <feComposite in="SourceGraphic" in2="m1" operator="in" result="pic"/>
      <feFlood flood-color="#2b1406" flood-opacity="0.85"/><feComposite in2="m2" operator="out"/><feComposite in2="m1" operator="in" result="char"/>
      <feFlood flood-color="#ffb43a"/><feComposite in2="m1" operator="out"/><feComposite in2="m0" operator="in" result="edge"/>
      <feGaussianBlur in="edge" stdDeviation="${(5 * k).toFixed(1)}" result="glow"/>
      <feMerge><feMergeNode in="glow"/><feMergeNode in="pic"/><feMergeNode in="char"/><feMergeNode in="edge"/><feMergeNode in="glow"/></feMerge>`);
    const [m0, m1, m2] = f.querySelectorAll('feColorMatrix');
    ghost.style.filter = fxUrl(f.id);
    return { els: [f], draw: (u) => { const th = 0.12 + 0.86 * u; m0.setAttribute('values', alphaOf(40, th)); m1.setAttribute('values', alphaOf(40, th + 0.022)); m2.setAttribute('values', alphaOf(40, th + 0.075)); } };
  }
  if (type === 'melt') { // the old scene runs down off the stage in drips, each strip at its own speed
    const n = Math.max(24, Math.round(W / (10 * k))), cw = W / n;
    let walk = 0.5, rects = '';
    for (let i = 0; i < n; i++) {
      walk = Math.min(1, Math.max(0, walk + (rand() - 0.5) * 0.4));
      const sp = 0.5 + 0.5 * (0.65 * walk + 0.35 * rand()), G = Math.round(255 * (0.5 - 0.5 * sp)); // (0.5 to 1 of the fastest)
      rects += `<rect x="${(i * cw).toFixed(2)}" width="${(cw + 0.6).toFixed(2)}" height="${H}" fill="rgb(128,${G},128)"/>`;
    }
    const f = tempFilter(`<feImage href="${svgUrl(W, H, rects, ' preserveAspectRatio="none"')}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none" result="cols"/>
      <feDisplacementMap in="SourceGraphic" in2="cols" scale="0" xChannelSelector="R" yChannelSelector="G"/>`);
    const dm = f.querySelector('feDisplacementMap');
    ghost.style.filter = fxUrl(f.id);
    return { els: [f], draw: (u) => dm.setAttribute('scale', (4.6 * H * u * u).toFixed(1)) }; // (the slowest strip has gone off the bottom by the end)
  }
  // dream: both scenes ripple in waves, the old one fading into the new, which settles
  const P = Math.max(20, 70 * k), amp = 34 * k;
  const tile = svgUrl(10, 100, `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1">${[128, 255, 128, 0, 128].map((r, i) => `<stop offset="${i / 4}" stop-color="rgb(${r},0,128)"/>`).join('')}</linearGradient><rect width="10" height="100" fill="url(#g)"/>`, ' preserveAspectRatio="none"');
  const mk = () => tempFilter(`<feImage href="${tile}" x="0" y="0" width="${W}" height="${P.toFixed(1)}" preserveAspectRatio="none" result="t"/><feTile in="t" result="w"/>
    <feDisplacementMap in="SourceGraphic" in2="w" scale="0" xChannelSelector="R" yChannelSelector="B"/>`);
  const fa = mk(), fb = mk(), set = (f, e, y) => { f.querySelector('feImage').setAttribute('y', y); f.querySelector('feDisplacementMap').setAttribute('scale', (2 * amp * e).toFixed(1)); };
  return { els: [fa, fb], draw: (u, t) => {
    const y = (-((t / 1000) * 1.4 * P) % P).toFixed(1), ea = EASES.inout(ramp(u, 0, 0.5)), eb = 1 - EASES.inout(ramp(u, 0.45, 1));
    set(fa, ea, y); set(fb, eb, y);
    ghost.style.filter = `${fxUrl(fa.id)} brightness(${(1 + 0.25 * ea).toFixed(3)}) blur(${(1.2 * k * ea).toFixed(2)}px)`;
    ghost.style.opacity = String(1 - EASES.inout(ramp(u, 0.25, 0.7)));
    N.style.filter = `${fxUrl(fb.id)} brightness(${(1 + 0.25 * eb).toFixed(3)}) blur(${(1.2 * k * eb).toFixed(2)}px)`;
  } };
}
let sceneTransEnd = null; // finishes the transition playing now at once
export function endSceneTrans() { sceneTransEnd?.(); }
/** Play a scene transition: ghost (from stageSnapshot) is the old scene, already on the stage; the new scene is on the stage under it. Resolves when it is over. */
export function playSceneTrans(tr, ghost) {
  endSceneTrans();
  const x = buildSceneTrans(tr, ghost, stageEl, actorsEl), t0 = performance.now();
  let raf = 0;
  return new Promise((done) => {
    const finish = () => {
      if (sceneTransEnd !== finish) return;
      sceneTransEnd = null; cancelAnimationFrame(raf);
      x.stop();
      done();
    };
    sceneTransEnd = finish;
    if (!x.draw) { Promise.allSettled(x.anims.map((an) => an.finished)).then(finish); return; }
    const step = () => {
      const t = performance.now() - t0;
      if (t >= x.ms) { finish(); return; }
      x.draw(t / x.ms, t);
      raf = requestAnimationFrame(step);
    };
    step();
  });
}
/** Set up a scene transition on a stage (the stage, or a little one in the effect explorer): ghost is the old scene, N the new one, a child of stageEl.
 *  Gives { ms (its length), anims (Web Animations, playing), draw (u (0 to 1), ms since it started: for the ones drawn frame by frame, else null),
 *  stop (takes the ghost and everything else it added away, and leaves N as it was) }. */
export function buildSceneTrans(tr, ghost, stageEl, N) {
  const ms = tr.dur * 1000, ease = 'cubic-bezier(.45,.05,.35,1)', type = tr.type, dir = tr.dir || 'right';
  const off = { right: '100%, 0', left: '-100%, 0', bottom: '0, 100%', top: '0, -100%' }[dir], away = { right: '-100%, 0', left: '100%, 0', bottom: '0, -100%', top: '0, 100%' }[dir];
  const mine = CUSTOM.get(type)?.def.kind === 'scene' ? CUSTOM.get(type) : null; // (one of the user's own: drawn frame by frame from its channels)
  const below = mine ? mine.def.order === 'new' : ['wipe', 'split', 'cover', 'shape', 'clock', 'ink', 'blinds', 'checker', ...MORE_BELOW].includes(type); // the new scene comes in over the old
  if (!stageEl.contains(ghost)) stageEl.appendChild(ghost);
  ghost.classList.toggle('below', below);
  if (below || ['push', 'zoom', 'whip', 'flip', 'crosszoom', 'pixelate', 'spin', 'swap', 'iris', 'doors', 'venetian', 'kaleido', 'door', 'ripple'].includes(type) || mine) N.style.background = getComputedStyle(stageEl).backgroundColor; // (so the old scene doesn't show through the new one's gaps)
  const anims = [], opt = { duration: ms, easing: ease, fill: 'both' }, extra = [];
  let draw = null;
  const more = MORE_SCENE_TRANS.includes(type) ? sceneTransMore(type, { ghost, N, stageEl, dir, opt, snapCopy }) : null; // (stars, brush strokes, smoke, a doorway…: scene-trans-more.mjs)
  if (more) { anims.push(...more.anims); extra.push(...more.extra); }
  if (type === 'fade') anims.push(ghost.animate([{ opacity: 1 }, { opacity: 0 }], { ...opt, easing: 'ease-in-out' }));
  else if (type === 'black') {
    const blk = Object.assign(document.createElement('div'), { className: 'scene-ghost' });
    blk.style.background = '#000';
    stageEl.appendChild(blk); extra.push(blk);
    anims.push(blk.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }], { ...opt, easing: 'ease-in-out' }),
      ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], opt));
  } else if (type === 'push') anims.push(ghost.animate([{ transform: 'none' }, { transform: `translate(${away})` }], opt), N.animate([{ transform: `translate(${off})` }, { transform: 'none' }], opt));
  else if (type === 'reveal') anims.push(ghost.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${away})`, opacity: 0.6 }], opt));
  else if (type === 'cover') anims.push(N.animate([{ transform: `translate(${off})` }, { transform: 'none' }], opt));
  else if (type === 'wipe') {
    const from = { right: 'inset(0 0 0 100%)', left: 'inset(0 100% 0 0)', bottom: 'inset(100% 0 0 0)', top: 'inset(0 0 100% 0)' }[dir];
    anims.push(N.animate([{ clipPath: from }, { clipPath: 'inset(0 0 0 0)' }], { ...opt, easing: 'ease-in-out' }));
  } else if (type === 'split') anims.push(N.animate([{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0% 0 0%)' }], opt));
  else if (type === 'shape') anims.push(N.animate([{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(75% at 50% 50%)' }], { ...opt, easing: 'ease-in' }));
  else if (type === 'zoom') anims.push(ghost.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.35)', opacity: 0 }], opt), N.animate([{ transform: 'scale(.85)' }, { transform: 'none' }], opt));
  else if (type === 'whip') {
    const b = Math.max(8, stageEl.clientWidth * 0.04).toFixed(0), wopt = { ...opt, easing: 'cubic-bezier(.75,0,.25,1)' };
    anims.push(ghost.animate([{ transform: 'none', filter: 'blur(0)' }, { transform: `translate(${away})`, filter: `blur(${b}px)` }], wopt),
      N.animate([{ transform: `translate(${off})`, filter: `blur(${b}px)` }, { transform: 'none', filter: 'blur(0)' }], wopt));
  } else if (type === 'flip') { // the old scene turns edge-on, and the new one turns round from its back
    const P = 'perspective(1800px)';
    anims.push(ghost.animate([{ transform: `${P} rotateY(0deg) scale(1)`, easing: 'cubic-bezier(.5,0,.9,.6)' }, { transform: `${P} rotateY(90deg) scale(.88)`, offset: 0.5 }, { transform: `${P} rotateY(90deg) scale(.88)` }], { ...opt, easing: 'linear' }),
      N.animate([{ transform: `${P} rotateY(-90deg) scale(.88)` }, { transform: `${P} rotateY(-90deg) scale(.88)`, offset: 0.5, easing: 'cubic-bezier(.1,.4,.5,1)' }, { transform: `${P} rotateY(0deg) scale(1)` }], { ...opt, easing: 'linear' }),
      ghost.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(.5)', offset: 0.5 }, { filter: 'brightness(.5)' }], { ...opt, easing: 'linear' }),
      N.animate([{ filter: 'brightness(.5)' }, { filter: 'brightness(.5)', offset: 0.5 }, { filter: 'brightness(1)' }], { ...opt, easing: 'linear' }));
  } else if (type === 'crosszoom') { // a zoom blur into the old scene that carries on into the new one
    const b = Math.max(6, stageEl.clientWidth * 0.018).toFixed(0);
    anims.push(ghost.animate([{ transform: 'scale(1)', filter: 'blur(0) brightness(1)', opacity: 1 }, { transform: 'scale(1.5)', filter: `blur(${b}px) brightness(1.4)`, opacity: 1, offset: 0.45 }, { transform: 'scale(2.2)', filter: `blur(${b}px) brightness(1.8)`, opacity: 0, offset: 0.6 }, { transform: 'scale(2.2)', opacity: 0 }], { ...opt, easing: 'cubic-bezier(.6,0,.4,1)' }),
      N.animate([{ transform: 'scale(.45)', filter: `blur(${b}px) brightness(1.8)` }, { transform: 'scale(.6)', filter: `blur(${b}px) brightness(1.6)`, offset: 0.45 }, { transform: 'scale(1)', filter: 'blur(0) brightness(1)' }], { ...opt, easing: 'cubic-bezier(.3,0,.2,1)' }));
  } else if (type === 'curtain') { // the theatre's curtains close on the old scene, and open again on the new one
    const W = stageEl.clientWidth, fold = Math.max(14, W * 0.045).toFixed(0);
    const cloth = `repeating-linear-gradient(90deg, rgba(0,0,0,.42) 0, rgba(0,0,0,.08) ${fold * 0.3}px, rgba(255,255,255,.1) ${fold * 0.55}px, rgba(0,0,0,.18) ${fold * 0.8}px, rgba(0,0,0,.42) ${fold}px), linear-gradient(180deg, #8e0f1c, #5e0812 70%, #3d050c)`;
    const panel = (side) => {
      const p = Object.assign(document.createElement('div'), { className: 'scene-curtain' });
      p.style.cssText = `position:absolute;top:0;bottom:0;${side}:0;width:51%;z-index:3;pointer-events:none;background:${cloth};box-shadow:0 0 ${(W * 0.03).toFixed(0)}px rgba(0,0,0,.6)`;
      stageEl.appendChild(p); extra.push(p);
      return p;
    };
    const L = panel('left'), R = panel('right'), shut = { offset: 0.42, easing: 'linear' }, copt = { ...opt, easing: 'linear' };
    const swing = (s) => [{ transform: `translateX(${s * 101}%) skewX(${s * -6}deg)`, easing: 'cubic-bezier(.5,0,.3,1)' }, { transform: 'none', ...shut }, { transform: 'none', offset: 0.58, easing: 'cubic-bezier(.6,0,.4,1)' }, { transform: `translateX(${s * 101}%) skewX(${s * -6}deg)` }];
    L.style.transformOrigin = 'top left'; R.style.transformOrigin = 'top right';
    anims.push(L.animate(swing(-1), copt), R.animate(swing(1), copt), ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], copt));
  } else if (type === 'spin') { // the old scene spins away to nothing, and the new one spins in out of the dark
    const blk = Object.assign(document.createElement('div'), { className: 'scene-ghost below' });
    blk.style.background = '#000';
    stageEl.insertBefore(blk, N); extra.push(blk);
    anims.push(ghost.animate([{ transform: 'rotate(0deg) scale(1)', opacity: 1, easing: 'cubic-bezier(.55,0,.9,.5)' }, { transform: 'rotate(200deg) scale(0)', opacity: 0.3, offset: 0.5 }, { transform: 'rotate(200deg) scale(0)', opacity: 0 }], { ...opt, easing: 'linear' }),
      N.animate([{ transform: 'rotate(-200deg) scale(0)' }, { transform: 'rotate(-200deg) scale(0)', offset: 0.5, easing: 'cubic-bezier(.1,.5,.45,1)' }, { transform: 'none' }], { ...opt, easing: 'linear' }));
  } else if (type === 'swap' || type === 'iris') { // (both over the dark)
    const blk = Object.assign(document.createElement('div'), { className: 'scene-ghost below' });
    blk.style.background = '#000';
    stageEl.insertBefore(blk, N); extra.push(blk);
    const lin = { ...opt, easing: 'linear' };
    if (type === 'swap') { // like a hand of cards: the old scene slides aside and round behind, and the new one comes out from behind it to the front
      const P = 'perspective(1800px)', io = 'cubic-bezier(.45,0,.4,1)';
      anims.push(ghost.animate([{ transform: `${P} translateX(0) scale(1) rotateY(0deg)`, filter: 'brightness(1)', zIndex: 2, easing: io },
        { transform: `${P} translateX(-56%) scale(.78) rotateY(20deg)`, filter: 'brightness(.75)', zIndex: 2, offset: 0.5 },
        { transform: `${P} translateX(-56%) scale(.78) rotateY(20deg)`, filter: 'brightness(.75)', zIndex: 0, offset: 0.5, easing: io },
        { transform: `${P} translateX(0) scale(.62) rotateY(0deg)`, filter: 'brightness(.35)', zIndex: 0 }], lin),
      N.animate([{ transform: `${P} translateX(0) scale(.62) rotateY(0deg)`, filter: 'brightness(.35)', easing: io },
        { transform: `${P} translateX(56%) scale(.78) rotateY(-20deg)`, filter: 'brightness(.8)', offset: 0.5, easing: io },
        { transform: `${P} translateX(0) scale(1) rotateY(0deg)`, filter: 'brightness(1)' }], lin));
    } else { // a cartoon ending: a black circle closes in on the middle, waits a moment small, shuts, then opens on the new scene
      const R = Math.hypot(stageEl.clientWidth, stageEl.clientHeight) / 2 + 2, c = (r) => `circle(${r.toFixed(1)}px at 50% 50%)`, small = stageEl.clientWidth * 0.07;
      anims.push(ghost.animate([{ clipPath: c(R), easing: 'cubic-bezier(.4,0,.6,1)' }, { clipPath: c(small), offset: 0.26 }, { clipPath: c(small), offset: 0.36, easing: 'ease-in' }, { clipPath: c(0), offset: 0.44 }, { clipPath: c(0) }], lin),
        N.animate([{ clipPath: c(0) }, { clipPath: c(0), offset: 0.56, easing: 'cubic-bezier(.3,.1,.4,1)' }, { clipPath: c(R) }], lin));
    }
  } else if (type === 'doors') { // the old scene, in two halves, swings open away from you like a pair of barn doors onto the new one
    const P = 'perspective(1600px)', dopt = { ...opt, easing: 'cubic-bezier(.4,0,.3,1)' };
    for (const [side, a] of [['left', 88], ['right', -88]]) {
      const d = snapCopy(ghost);
      d.style.clipPath = side === 'left' ? 'inset(0 50% 0 0)' : 'inset(0 0 0 50%)'; d.style.transformOrigin = `${side} center`;
      stageEl.appendChild(d); extra.push(d);
      anims.push(d.animate([{ transform: `${P} rotateY(0deg)`, filter: 'brightness(1)', opacity: 1 }, { transform: `${P} rotateY(${a * 0.85}deg)`, filter: 'brightness(.45)', opacity: 1, offset: 0.85 }, { transform: `${P} rotateY(${a}deg)`, filter: 'brightness(.3)', opacity: 0 }], dopt));
    }
    ghost.style.opacity = '0';
    anims.push(N.animate([{ transform: 'scale(.9)', filter: 'brightness(.55)' }, { transform: 'none', filter: 'brightness(1)' }], dopt));
  } else if (type === 'flash') { // a burst of white light: the old scene blows out into the glare, and the new one comes back out of it
    const wht = Object.assign(document.createElement('div'), { className: 'scene-ghost' }), b = Math.max(4, stageEl.clientWidth * 0.008).toFixed(1), lin = { ...opt, easing: 'linear' };
    wht.style.background = '#fff';
    stageEl.appendChild(wht); extra.push(wht);
    anims.push(wht.animate([{ opacity: 0, easing: 'ease-in' }, { opacity: 1, offset: 0.4 }, { opacity: 1, offset: 0.5, easing: 'ease-out' }, { opacity: 0 }], lin),
      ghost.animate([{ filter: 'brightness(1) blur(0px)', opacity: 1, easing: 'ease-in' }, { filter: `brightness(3) blur(${b}px)`, opacity: 1, offset: 0.42 }, { opacity: 0, offset: 0.43 }, { opacity: 0 }], lin),
      N.animate([{ filter: `brightness(3) blur(${b}px)` }, { filter: `brightness(3) blur(${b}px)`, offset: 0.45, easing: 'ease-out' }, { filter: 'brightness(1) blur(0px)' }], lin));
  } else if (type === 'shatter') { // the old scene cracks where it is struck, then falls away in shards, spinning, the nearest first
    const W = stageEl.clientWidth, H = stageEl.clientHeight, rand = seeded('shatter' + Math.round(performance.now())), nx = 4, ny = 3, k = W / 1000;
    const hx = W * (0.35 + 0.3 * rand()), hy = H * (0.3 + 0.3 * rand()), pts = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const jx = i > 0 && i < nx, jy = j > 0 && j < ny; pts.push([((i + (jx ? (rand() - 0.5) * 0.7 : 0)) * W) / nx, ((j + (jy ? (rand() - 0.5) * 0.7 : 0)) * H) / ny]); }
    const at = (i, j) => pts[j * (nx + 1) + i], tris = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
      tris.push(...(rand() < 0.5 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]));
    }
    for (const t of tris) {
      const cx = (t[0][0] + t[1][0] + t[2][0]) / 3, cy = (t[0][1] + t[1][1] + t[2][1]) / 3, dist = Math.hypot(cx - hx, cy - hy) / Math.hypot(W, H);
      const s = snapCopy(ghost);
      s.style.clipPath = `polygon(${t.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(', ')})`; s.style.transformOrigin = `${cx.toFixed(1)}px ${cy.toFixed(1)}px`;
      const go = 0.16 + dist * 0.5 + rand() * 0.06, ax = cx - hx, ay = cy - hy, al = Math.hypot(ax, ay) || 1, push = 6 * k;
      const vx = (ax / al) * W * (0.08 + 0.25 * rand()), spin = (rand() - 0.5) * 220, tilt = (rand() - 0.5) * 140, kf = [{ offset: 0, transform: 'none', opacity: 1 }];
      const crack = `perspective(1400px) translate(${((ax / al) * push).toFixed(1)}px, ${((ay / al) * push).toFixed(1)}px)`;
      kf.push({ offset: 0.06, transform: crack, opacity: 1 }, { offset: go, transform: crack, opacity: 1 });
      for (let q = 1; q <= 8; q++) { // (falling under gravity, turning as it goes)
        const f = q / 8, x = (ax / al) * push + vx * f, y = (ay / al) * push - H * 0.08 * f + H * 1.35 * f * f;
        kf.push({ offset: go + (1 - go) * f, transform: `perspective(1400px) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(spin * f).toFixed(1)}deg) rotateX(${(tilt * f).toFixed(1)}deg)`, opacity: f > 0.75 ? 1 - (f - 0.75) / 0.25 : 1 });
      }
      stageEl.appendChild(s); extra.push(s);
      anims.push(s.animate(kf, { ...opt, easing: 'linear' }));
    }
    const cr = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); // (the cracks, glinting for a moment)
    cr.setAttribute('class', 'scene-ghost'); cr.setAttribute('viewBox', `0 0 ${W} ${H}`); cr.style.zIndex = '3';
    cr.innerHTML = tris.map((t) => `<path d="M${t.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="${(1.6 * k).toFixed(2)}" stroke-linejoin="round"/>`).join('');
    stageEl.appendChild(cr); extra.push(cr);
    anims.push(cr.animate([{ opacity: 0 }, { opacity: 1, offset: 0.06 }, { opacity: 0.6, offset: 0.2 }, { opacity: 0, offset: 0.32 }, { opacity: 0 }], { ...opt, easing: 'linear' }));
    ghost.style.opacity = '0';
  } else if (type === 'page') { // the old scene, as a page, turns over its left edge, shading as it goes
    const shade = Object.assign(document.createElement('div'), { className: 'scene-ghost' });
    shade.style.background = 'linear-gradient(90deg, rgba(0,0,0,.05), rgba(0,0,0,.55))';
    ghost.appendChild(shade);
    ghost.style.transformOrigin = 'left center'; ghost.style.backfaceVisibility = 'hidden';
    anims.push(ghost.animate([{ transform: 'perspective(2200px) rotateY(0deg)' }, { transform: 'perspective(2200px) rotateY(-100deg)' }], { ...opt, easing: 'cubic-bezier(.5,0,.6,1)' }),
      shade.animate([{ opacity: 0 }, { opacity: 1 }], opt),
      N.animate([{ filter: 'brightness(.55)' }, { filter: 'brightness(1)' }], opt));
  }
  if (mine) { // (its backdrop under both scenes, its cover over both, and each scene's channels set every frame)
    const W = stageEl.clientWidth, H = stageEl.clientHeight, seed = Math.random();
    if (mine.def.backdrop) { const b = Object.assign(document.createElement('div'), { className: 'scene-ghost below' }); b.style.background = mine.def.backdrop; stageEl.insertBefore(b, N); extra.push(b); }
    const cover = Object.assign(document.createElement('div'), { className: 'scene-ghost' });
    cover.style.cssText = 'z-index: 4; opacity: 0; pointer-events: none';
    stageEl.appendChild(cover); extra.push(cover);
    draw = (u) => {
      const x = customSceneLook(mine, u, dir, W, H, seed);
      Object.assign(ghost.style, x.old); Object.assign(N.style, x.new);
      cover.style.background = x.cover?.color || 'transparent'; cover.style.opacity = String(x.cover?.a || 0);
    };
  } else if (type === 'bars') { // horizontal bars of the old scene drop out in a random order
    const n = 28, order = [...Array(n).keys()], rand = seeded('bars' + performance.now());
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    draw = (u) => {
      const W = stageEl.clientWidth, H = stageEl.clientHeight, gone = new Set(order.slice(0, Math.floor(u * n)));
      let d = '';
      for (let i = 0; i < n; i++) if (!gone.has(i)) d += `M0 ${(i * H) / n}H${W}V${((i + 1) * H) / n + 0.5}H0Z`;
      ghost.style.clipPath = d ? `path('${d}')` : 'inset(50%)';
    };
  } else if (type === 'checker') { // squares of the new scene growing from their middles, in a sweep from the top left corner
    const W = stageEl.clientWidth, H = stageEl.clientHeight, nx = 8, ny = Math.max(3, Math.round((nx * H) / W)), cw = W / nx, ch = H / ny;
    draw = (u) => {
      let d = '';
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const at = ((i + j) / (nx + ny - 2)) * 0.45 + ((i + j) % 2) * 0.1, e = EASES.inout(ramp(u, at, at + 0.45));
        if (e <= 0) continue;
        const hw = (e * cw) / 2 + 0.4, hh = (e * ch) / 2 + 0.4, mx = (i + 0.5) * cw, my = (j + 0.5) * ch;
        d += `M${(mx - hw).toFixed(1)} ${(my - hh).toFixed(1)}H${(mx + hw).toFixed(1)}V${(my + hh).toFixed(1)}H${(mx - hw).toFixed(1)}Z`;
      }
      N.style.clipPath = d ? `path('${d}')` : 'inset(50%)';
    };
  } else if (SCENE_FILTER_TRANS.includes(type)) {
    const fl = sceneFilterTrans(type, ghost, N, stageEl.clientWidth, stageEl.clientHeight);
    extra.push(...fl.els);
    draw = (u, ms0) => {
      fl.draw(u, ms0);
    };
  } else if (type === 'blinds' || type === 'pixelate') { // drawn frame by frame: slats of the new scene opening, or big pixels
    const W = stageEl.clientWidth, H = stageEl.clientHeight, n = 10, big = Math.max(8, Math.round(W * 0.06));
    draw = (u) => {
      if (type === 'blinds') {
        let d = '';
        const sh = H / n;
        for (let i = 0; i < n; i++) { const e = EASES.inout(ramp(u, i * 0.025, 0.75 + i * 0.025)); if (e > 0) d += `M0 ${(i * sh).toFixed(1)}H${W}V${(i * sh + e * sh + 0.6).toFixed(1)}H0Z`; }
        N.style.clipPath = d ? `path('${d}')` : 'inset(50%)';
      } else { // the old scene breaks up into bigger and bigger pixels, then the new one comes back from them
        const b1 = Math.round(1 + (big - 1) * EASES.in(ramp(u, 0, 0.5))), b2 = Math.round(1 + (big - 1) * (1 - EASES.out(ramp(u, 0.5, 1))));
        ghost.style.filter = b1 >= 2 ? fxUrl(pixelFilter(b1)) : '';
        ghost.style.opacity = String(1 - ramp(u, 0.45, 0.55));
        N.style.filter = b2 >= 2 ? fxUrl(pixelFilter(b2)) : '';
      }
    };
  } else if (['clock', 'ink', 'glitch'].includes(type)) { // drawn frame by frame: a mask on the new scene, or the old one broken up
    const rand = seeded(type + Math.round(performance.now())), W = stageEl.clientWidth, H = stageEl.clientHeight, diag = Math.hypot(W, H);
    const blots = type === 'ink' ? Array.from({ length: 9 }, (_, i) => ({ x: i ? rand() * W : W / 2, y: i ? rand() * H : H / 2, at: i ? rand() * 0.5 : 0, span: i ? 0.45 : 0.98, r: (i ? 0.12 + rand() * 0.2 : 0.62) * diag,
      drops: Array.from({ length: 5 }, () => ({ a: rand() * Math.PI * 2, d: 0.6 + rand() * 0.7, s: 0.05 + rand() * 0.08 })) })) : [];
    const setMask = (m) => { N.style.maskImage = N.style.webkitMaskImage = m; };
    draw = (u) => {
      if (type === 'clock') { const d = (EASES.inout(u) * 360).toFixed(2); setMask(`conic-gradient(from 0deg at 50% 50%, #000 ${d}deg, transparent ${d}deg)`); }
      else if (type === 'ink') {
        const g = [];
        for (const b of blots) {
          const e = EASES.inout(ramp(u, b.at, b.at + b.span)), R = b.r * e;
          if (R < 1) continue;
          g.push(`radial-gradient(circle at ${b.x.toFixed(0)}px ${b.y.toFixed(0)}px, #000 ${R.toFixed(1)}px, transparent ${(R + 2).toFixed(1)}px)`);
          for (const dp of b.drops) { const rr = dp.s * b.r * e; g.push(`radial-gradient(circle at ${(b.x + Math.cos(dp.a) * dp.d * R).toFixed(0)}px ${(b.y + Math.sin(dp.a) * dp.d * R).toFixed(0)}px, #000 ${rr.toFixed(1)}px, transparent ${(rr + 1.5).toFixed(1)}px)`); }
        }
        setMask(g.length ? g.join(', ') : 'linear-gradient(transparent, transparent)');
      } else { // glitch: the old scene jumps, splits into bands and shifts colour, more and more of it gone
        const fr = Math.floor(u * 30), gone = EASES.in(Math.min(1, u / 0.8)), j = (s) => jumpy(fr / 30, s);
        if ((j(9) + 1) / 2 < gone || u > 0.8) { ghost.style.opacity = '0'; } else {
          let d = '';
          for (let i = 0; i < 12; i++) if ((jumpy(fr / 30 + i, 5) + 1) / 2 > gone * 0.8) { const y0 = (i * H) / 12; d += `M${(j(i) * 0.06 * W).toFixed(0)} ${y0}h${W}v${H / 12 + 0.5}h${-W}Z`; }
          Object.assign(ghost.style, { opacity: '1', clipPath: d ? `path('${d}')` : 'inset(50%)', transform: `translateX(${(j(2) * 0.04 * W).toFixed(1)}px)`, filter: `hue-rotate(${(j(3) * 160).toFixed(0)}deg) saturate(1.8)` });
        }
        N.style.filter = u < 0.85 && (j(4) + 1) / 2 > 0.7 ? `hue-rotate(${(j(6) * 90).toFixed(0)}deg) contrast(1.4)` : '';
      }
    };
  } else if (more?.draw) draw = more.draw; // (drawn frame by frame, alongside any animations of its own)
  const stop = () => {
    anims.forEach((an) => an.cancel());
    ghost.remove(); extra.forEach((x) => x.remove());
    N.style.background = ''; N.style.maskImage = N.style.webkitMaskImage = ''; N.style.filter = ''; N.style.clipPath = ''; ghost.style.filter = '';
    if (mine) Object.assign(N.style, { transform: '', transformOrigin: '', opacity: '' });
  };
  return { ms, anims, draw, stop };
}

/** Transporter sound, made on the fly: a pulsing, rising shimmer, an upward noise swish and sparkle pings. */
function beamSound(ms, dir) {
  try {
    const ctx = ac(), t0 = ctx.currentTime + 0.02, dur = ms / 1000, end = t0 + dur;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t0);
    out.gain.linearRampToValueAtTime(0.16, t0 + 0.25);
    out.gain.setValueAtTime(0.16, end - 0.45);
    out.gain.linearRampToValueAtTime(0, end);
    const trem = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
    trem.gain.value = 0.6; lfo.frequency.value = 21; depth.gain.value = 0.4;
    lfo.connect(depth).connect(trem.gain);
    trem.connect(out).connect(ctx.destination);
    const rise = dir === 'in' ? 1.08 : 1.04, nodes = [lfo];
    [[880, 0.22], [1318.5, 0.16], [1760, 0.11], [2637, 0.07], [3520, 0.04]].forEach(([f, g], i) => {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(f * rise, end);
      o.detune.value = i % 2 ? 6 : -6; og.gain.value = g;
      o.connect(og).connect(trem); nodes.push(o);
    });
    const len = Math.ceil(ctx.sampleRate * (dur + 0.2)), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), ng = ctx.createGain();
    noise.buffer = buf; bp.type = 'bandpass'; bp.Q.value = 6;
    bp.frequency.setValueAtTime(1200, t0); bp.frequency.exponentialRampToValueAtTime(5200, end);
    ng.gain.value = 0.3;
    noise.connect(bp).connect(ng).connect(out); nodes.push(noise);
    for (let i = 0; i < 16; i++) {
      const at = t0 + 0.15 + Math.random() * (dur - 0.4), o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 3000 + Math.random() * 3500;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.05, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
      o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.14);
    }
    for (const n of nodes) { n.start(t0); n.stop(end + 0.05); }
  } catch (e) { console.warn('[stage] no transporter sound:', e.message); }
}


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export async function setupStage() {
  try {
    const r = await fetch('/api/puppets', { cache: 'no-cache' });
    if (r.ok) for (const p of await r.json()) if (p.id !== 'edgar') PUPPET_KINDS[p.id] = kindFrom(p);
  } catch (e) { console.warn('[puppets] could not list the installed puppets:', e.message); }
  await Promise.all(Object.values(PUPPET_KINDS).filter((k) => k.url).map(loadPuppetKind));
  new ResizeObserver(() => layoutActors()).observe(stageEl);
}
