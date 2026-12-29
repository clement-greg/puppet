// The effect explorer: every layer effect, transition and stage look, live on a sample, to try out and add; and the user's own (★) effects, to edit and delete.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { SCENE_DIRS, SCENE_TRANS, SCENE_TRANS_DUR, SPROPS, STAGE_EVENTS, TRANSITIONS, TRANS_DUR, XPROPS, isNarrator } from '../shared/catalog.mjs';
import { $, $$ } from './util.mjs';
import { FX_GROUPS, FX_GROUP_HELP, SCENE_TRANS_HELP, TRANS_HELP, cleanSceneTrans, cleanTrans, eventLook, fxOn, fxProps, newStageEvent, transClip, transHasDir, transLook } from './animation.mjs';
import { scene } from './state.mjs';
import { save } from './shows.mjs';
import { freshenShow, showsChanged } from './history.mjs';
import { actors, buildSceneTrans } from './stage.mjs';
import { canEdit, fmtT, layerName, renderTimeline, tl } from './timeline.mjs';
import { renderDetail } from './timeline-select.mjs';
import { applyPresence } from './layers.mjs';
import { renderComposer, renderSceneTrans, toast } from './scenes-panel.mjs';
import { artAt, artEls, drawMade } from './art.mjs';
import { madeKind } from './draw.mjs';
import { isObject3d } from './space3d.mjs';
import { snapshot3d } from './world3d.mjs';
import { drawArtSel, fxFilter, fxReflect } from './svg-filters.mjs';
import { saveSoon, showLayerNow } from './property-edit.mjs';
import { renderArtProps } from './svg-import.mjs';
import { STAGE_FX_GROUPS, STAGE_FX_HELP, applyStageFx, fxControl, renderStageFx, stageFxInto, stageFxOn, stageFxProps } from './stage-looks.mjs';
import { addStageEvent, applyEventLook, evControl } from './stage-events.mjs';
import { TRANS_ART, artLen, drawEffectArt, drawTransArt } from './trans-art.mjs';
import { CUSTOM, layerArt, paramsFrom, usedEffectIds } from '../shared/custom-effects.mjs';
import { deleteEffect, libraryEffect, previewEffect, restoreEffects, saveEffect } from './custom-fx.mjs';
import { copyEffect, effectForm, newEffect } from './effect-editor.mjs';
import { ui } from './lightbox.mjs';
import { newTextFx } from '../shared/text-effects.mjs';
import { addTextFx, paintSample, sampleText, textFxControls, textFxItems } from './text-fx.mjs';
import { comp } from './state.mjs';
import {
  transFilter,
} from '../app.js';

// ---- the effect explorer: every layer effect, transition and stage look, live on a sample, to try out and add to a layer or the scene ----
var SAMPLE_PUPPET = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 260"><ellipse cx="100" cy="250" rx="62" ry="8" fill="#000" opacity=".18"/>
  <path d="M46 150 Q30 190 40 222" stroke="#c85f1d" stroke-width="16" stroke-linecap="round" fill="none"/><path d="M154 150 Q176 120 170 88" stroke="#c85f1d" stroke-width="16" stroke-linecap="round" fill="none"/>
  <rect x="52" y="120" width="96" height="118" rx="34" fill="#ec7c23"/><rect x="70" y="150" width="60" height="44" rx="12" fill="#ffd28a"/>
  <circle cx="100" cy="78" r="52" fill="#ffcf9e"/><path d="M50 70 Q60 20 100 24 Q142 20 150 70 Q130 44 100 46 Q70 44 50 70Z" fill="#5a3a22"/>
  <circle cx="82" cy="80" r="7" fill="#2b1d12"/><circle cx="118" cy="80" r="7" fill="#2b1d12"/><circle cx="84" cy="78" r="2" fill="#fff"/><circle cx="120" cy="78" r="2" fill="#fff"/>
  <path d="M80 102 Q100 120 120 102" stroke="#2b1d12" stroke-width="5" stroke-linecap="round" fill="none"/><circle cx="68" cy="96" r="7" fill="#f59a8a" opacity=".6"/><circle cx="132" cy="96" r="7" fill="#f59a8a" opacity=".6"/></svg>`;
/** What the explorer shows effects on: the layer they are for, as it looks at the playhead (without the effects it has), else a puppet's
 *  drawing, else a drawn sample. */
function explorerSample(L) {
  let n = null;
  if (L?.kind === 'puppet') { const a = actors.get(L.cast.id); n = a?.body ? (a.body.loaded && a.body.canvas.width > 2 ? Object.assign(document.createElement('img'), { src: a.body.canvas.toDataURL(), alt: '' }) : null) : a?.svg?.cloneNode(true); }
  else if (L?.kind === 'art') n = layerSample(L);
  if (!n) { const t = document.createElement('div'); t.innerHTML = SAMPLE_PUPPET; n = t.firstElementChild; }
  if (n.classList.contains('fxx-fit')) return n;
  n.removeAttribute('id');
  n.removeAttribute('class');
  n.style.cssText = 'width:100%;height:100%;display:block;object-fit:contain';
  return n;
}
/** A piece of art as it is drawn now: a picture as it is; a text, shape, chart or line drawn again (as big as the view lets it be, its own shape); a
 *  video's frame and a 3D object (as the camera sees it) as pictures. Null: none to show. */
function layerSample(L) {
  const p = L.art, el = artEls.get(p.id);
  const img = (src) => (src ? Object.assign(document.createElement('img'), { src, alt: '' }) : null);
  if (isObject3d(p)) return img(snapshot3d(p.id));
  if (!el || el.hidden) return null;
  if (el.tagName === 'IMG') return el.cloneNode(true);
  if (el.tagName === 'VIDEO') {
    if (!el.videoWidth) return null;
    const c = Object.assign(document.createElement('canvas'), { width: el.videoWidth, height: el.videoHeight });
    try { c.getContext('2d').drawImage(el, 0, 0); return img(c.toDataURL('image/jpeg', 0.85)); } catch { return null; } // (a video from elsewhere can't be copied)
  }
  const kind = madeKind(p);
  if (!kind) return null;
  const v = artAt(p, tl.t), d = Object.assign(document.createElement('div'), { className: 'stage-made' });
  d.dataset.kind = kind;
  drawMade(d, { ...p, ...(v.look || {}), tfxAt: undefined, _w: v.w });
  const fit = Object.assign(document.createElement('div'), { className: 'fxx-fit' }); // (its own shape, as large as fits: see builder.css)
  fit.style.setProperty('--ar', String(Math.max(0.02, el.offsetHeight / (el.offsetWidth || 1)) || 0.6));
  fit.appendChild(d);
  return fit;
}
/** How far through a scene transition its still is, where halfway shows little (all black, all white, edge-on…). */
const SCENE_STILL = { black: 0.3, flash: 0.25, iris: 0.3, curtain: 0.3, spin: 0.3, flip: 0.3, crosszoom: 0.35, smoke: 0.22, door: 0.4, origami: 0.42, glitch: 0.3 };
export function openEffectExplorer({ L = null, tab = 'layer', pick } = {}) {
  if (isNarrator(L?.cast)) L = null; // (a voice only: nothing to put an effect on)
  $('dialog.fxx')?.remove();
  const dlg = Object.assign(document.createElement('dialog'), { className: 'lightbox fxx' });
  dlg.innerHTML = `<div class="fxx-head"><h2>Effect explorer</h2>
      <div class="fxx-tabs" role="tablist"><button type="button" data-tab="layer">Layer effects</button><button type="button" data-tab="trans">Transitions</button><button type="button" data-tab="text">Text effects</button><button type="button" data-tab="stage">Stage looks</button><button type="button" data-tab="events">Stage events</button><button type="button" data-tab="scene">Scene transitions</button></div>
      <span class="spacer"></span><button type="button" class="fxx-new" title="Make an effect of your own, starting from a small working recipe">＋ New</button><span class="fxx-for"></span><button type="button" class="fxx-close" title="Close (Esc)">✕</button></div>
    <div class="fxx-body"><div class="fxx-grid"></div><aside class="fxx-detail"></aside></div>`;
  document.body.appendChild(dlg);
  const name = L ? layerName(L) : null, sample = explorerSample(L), words = sampleText(L), grid = $('.fxx-grid', dlg), detail = $('.fxx-detail', dlg);
  $('.fxx-for', dlg).textContent = L ? `For: ${name}` : scene ? `Stage looks go on: ${scene.name || 'this scene'}` : '';
  let views = [], raf = 0, cur = null;
  let editing = null; // the custom effect being edited: { form, it, pane }
  const close = async () => {
    if (editing && !(await leaveEdit())) return;
    cancelAnimationFrame(raf); dlg.close(); dlg.remove();
  };
  $('.fxx-close', dlg).onclick = close;
  dlg.addEventListener('cancel', (e) => { if (editing) { e.preventDefault(); close(); } }); // (Esc: ask first if an edit isn't saved)
  dlg.addEventListener('close', () => { cancelAnimationFrame(raf); dropViews(); restoreEffects(); dlg.remove(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });

  /** A little stage with the sample on it. */
  function makeView(big, kind) {
    const view = Object.assign(document.createElement('div'), { className: 'fxx-view' + (big ? ' big' : '') });
    if (kind === 'scene') { // (two little scenes, night going to day; each in a holder, as a transition sets styles of its own on that)
      const pane = (cls, holder) => {
        const h = Object.assign(document.createElement('div'), { className: holder }), d = Object.assign(document.createElement('div'), { className: `fxx-sc ${cls}` }), it = Object.assign(document.createElement('div'), { className: 'fxx-item' });
        it.appendChild(sample.cloneNode(true)); d.appendChild(it); h.appendChild(d); view.appendChild(h);
        return h;
      };
      return { view, nw: pane('new', 'fxx-new-sc'), old: pane('old', 'scene-ghost') };
    }
    if (kind === 'text') {
      const item = Object.assign(document.createElement('div'), { className: 'fxx-item fxx-words' }), made = Object.assign(document.createElement('div'), { className: 'stage-made' });
      made.dataset.kind = 'text';
      item.appendChild(made); view.appendChild(item);
      return { view, item, made };
    }
    const item = Object.assign(document.createElement('div'), { className: 'fxx-item' });
    item.appendChild(sample.cloneNode(true));
    const over = Object.assign(document.createElement('div'), { className: 'fxx-over' });
    view.append(item, over);
    return { view, item, over };
  }
  const kOf = (v) => (v.view.clientWidth || 200) / 400; // (the sample fills the little stage, so it is shown as if close up)
  /** A scene transition on its little stage, as the real stage plays it (buildSceneTrans): round and round while looked at (the old scene, the
   *  transition, the new scene), else a still from partway through. */
  function paintScene(v, it, vals, now) {
    const W = v.view.clientWidth, H = v.view.clientHeight;
    if (!W) return;
    let u = SCENE_STILL[it.key] ?? 0.5;
    if (v.live) { v.t0 ??= now; u = (((now - v.t0) / 1000) % (vals.dur + 1.4) - 0.5) / vals.dur; } else v.t0 = null;
    const on = u >= 0 && u < 1, key = on ? [vals.dur, vals.dir, W, H].join() : '';
    if (v.key !== key) {
      v.trans?.stop();
      v.key = key;
      v.trans = on ? buildSceneTrans({ type: it.key, dur: vals.dur, dir: vals.dir }, v.old.cloneNode(true), v.view, v.nw) : null;
      v.trans?.anims.forEach((an) => an.pause());
    }
    v.old.hidden = u >= 0; // (its copy takes its place while the transition is on)
    if (!on) return;
    const ms = u * v.trans.ms;
    for (const an of v.trans.anims) an.currentTime = ms;
    v.trans.draw?.(u, ms);
  }
  /** Show no more of the views that keep doesn't want: a scene transition's filters are taken away with it. */
  function dropViews(keep = () => false) {
    for (const x of views) if (!keep(x)) { x.v.trans?.stop(); x.v.trans = null; }
    views = views.filter(keep);
  }
  /** Show the effect on a view: kind layer / trans / stage, at time now (transitions loop through In, a hold, then Out). */
  function paint(v, it, vals, now) {
    if (it.kind === 'layer') { // (a shockwave is a moment: while it is looked at, it plays round and round)
      let show = it.key === 'shock' && v.live ? { ...vals, shock: Math.round(((now / 1600) % 1) * 100) } : vals;
      const timed = CUSTOM.get(it.key)?.def.dur ? CUSTOM.get(it.key) : null; // (a timed custom effect plays round and round from 0.3 s, or shows a still from a third of the way)
      let clock = null;
      if (timed) {
        const end = Math.max(timed.def.dur, ...(timed.def.art || []).map((a) => a.at + (a.dur ?? 1))), at = v.live ? (now / 1000) % (end + 1.2) - 0.3 : timed.def.dur / 3;
        show = { ...show, [`${it.key}:start`]: 0 }; clock = at;
        let cv = v.over.querySelector('canvas.trans-art');
        if (!cv && timed.art) { cv = Object.assign(document.createElement('canvas'), { className: 'trans-art' }); v.over.appendChild(cv); }
        if (cv) {
          const W = v.view.clientWidth, H = v.view.clientHeight, b = v.item.getBoundingClientRect(), vb = v.view.getBoundingClientRect();
          const r = { cx: b.left - vb.left + b.width / 2, cy: b.top - vb.top + b.height / 2, w: b.width * 0.6, h: b.height * 0.8 };
          drawEffectArt(cv, { art: layerArt(timed, paramsFrom(timed, show)), at, r, W, H, seed: it.key, k: kOf(v) });
        }
      }
      v.item.style.filter = fxFilter(show, 100, v.item, kOf(v), clock);
      v.item.style.webkitBoxReflect = fxReflect(show, kOf(v));
      if (it.key === 'reflect') Object.assign(v.item.style, { top: '3%', bottom: '40%' }); // (room under it for the reflection)
      return;
    }
    if (it.kind === 'text') { v.t0 = v.live ? v.t0 ?? now : null; paintSample(v.made, words, vals, v.live ? now - v.t0 : null); return; }
    if (it.kind === 'scene') { paintScene(v, it, vals, now); return; }
    if (it.kind === 'stage') { const key = JSON.stringify(vals) + v.view.clientWidth; if (v.key !== key) { v.key = key; stageFxInto(v.over, vals, v.view.clientWidth, v.view.clientHeight); } return; }
    if (it.kind === 'event') { // (round and round while looked at; else a still of its strongest moment)
      const still = ({ shake: 0.12, lightning: 0.04, flash: 0.06, zoomPunch: 0.18, iris: 0.5, blackout: 0.5, glitch: 0.1, dizzy: 0.45, heartbeat: 0.3375, impact: 0.08, flashback: 0.5, roll: 0.4, spotlight: 0.5, tilt: 0.5, trippy: 0.45,
        explosion: 0.12, cannon: 0.3, fireworks: 0.3, hearts: 0.45, sparkles: 0.3, freeze: 0.3, slowmo: 0.5, rewind: 0.3, timecard: 0.5, whip: 0.3, rack: 0.3, speedlines: 0.4,
        push: 0.6, crack: 0.3, splat: 0.25, white: 0.5, paparazzi: 0.3, earthquake: 0.45, stomp: 0.06, shockwave: 0.3, pow: 0.4, money: 0.5, balloons: 0.55, meteor: 0.25,
        rainbow: 0.55, wind: 0.45, alarm: 0.111, countdown: 0.15, tvoff: 0.12, drain: 0.5, glory: 0.5, caption: 0.6, censor: 0.5 }[it.key] ?? 0.3) * vals.dur, at = v.live ? (now / 1000) % (vals.dur + 0.9) : still;
      applyEventLook(eventLook([{ ev: vals, at }]), v.item, v.over, v.view.clientWidth, v.view.clientHeight);
      return;
    }
    const dur = vals.dur, cyc = dur * 2 + 1.6, t = v.live ? ((now / 1000) % cyc) : dur * 0.55;
    const n = t < dur ? { type: it.key, dir: 'in', u: t / dur } : t < dur + 0.8 ? null : t < dur * 2 + 0.8 ? { type: it.key, dir: 'out', u: (t - dur - 0.8) / dur } : { type: it.key, dir: 'out', u: 1 };
    const tl = transLook(n) || {}, W = v.view.clientWidth, H = v.view.clientHeight;
    Object.assign(v.item.style, {
      opacity: String(tl.op ?? 1),
      transform: [tl.dx || tl.dy ? `translate(${((tl.dx || 0) * W).toFixed(1)}px, ${((tl.dy || 0) * H).toFixed(1)}px)` : '', tl.sink ? `translate(0, ${(tl.sink * v.item.offsetHeight).toFixed(1)}px)` : '', tl.rot ? `rotate(${tl.rot.toFixed(1)}deg)` : '', tl.scale !== undefined ? `scale(${tl.scale.toFixed(3)})` : '', (tl.sx ?? 1) !== 1 || (tl.sy ?? 1) !== 1 ? `scale(${(tl.sx ?? 1).toFixed(3)}, ${(tl.sy ?? 1).toFixed(3)})` : ''].join(' '),
      filter: transFilter(tl, v.item, kOf(v)),
      clipPath: transClip(tl, undefined, v.item.offsetWidth, v.item.offsetHeight),
    });
    if (!TRANS_ART[it.key]) v.art?.remove();
    else { // (its bolt, dust, splash… over the little stage)
      if (!v.art?.isConnected) { v.art = Object.assign(document.createElement('canvas'), { className: 'trans-art' }); v.over.appendChild(v.art); }
      const out = t >= dur + 0.8, at = out ? t - dur - 0.8 : t, I = v.item;
      drawTransArt(v.art, { type: it.key, dir: out ? 'out' : 'in', at: at < artLen(it.key, out ? 'out' : 'in', dur) ? at : -1, dur, r: { cx: I.offsetLeft + I.offsetWidth / 2, cy: I.offsetTop + I.offsetHeight / 2, w: I.offsetWidth, h: I.offsetHeight }, W, H, seed: it.key });
    }
  }
  const loop = (now) => { for (const x of views) if (x.v.live || x.it.kind === 'trans') paint(x.v, x.it, x.vals, now); raf = requestAnimationFrame(loop); };
  const defaults = (it) => (it.kind === 'layer' ? Object.fromEntries(fxProps(it.key).map((k) => [k, XPROPS[k].dflt]))
    : it.kind === 'text' ? newTextFx(it.key)
    : it.kind === 'stage' ? Object.fromEntries(stageFxProps(it.key).map((k) => [k, SPROPS[k].dflt])) : it.kind === 'event' ? newStageEvent(it.key, 0)
    : it.kind === 'scene' ? { dur: (scene?.transition?.type === it.key && scene.transition.dur) || SCENE_TRANS_DUR[it.key], dir: (scene?.transition?.type === it.key && scene.transition.dir) || 'right' } : { dur: TRANS_DUR[it.key] });
  const itemsOf = () => ({ // (again each time: custom effects come and go)
    layer: FX_GROUPS.map(([key, label]) => ({ kind: 'layer', key, label, help: FX_GROUP_HELP[key] })),
    trans: TRANSITIONS.map(([key, label]) => ({ kind: 'trans', key, label, help: TRANS_HELP[key] })),
    text: textFxItems(),
    stage: STAGE_FX_GROUPS.map(([key, label]) => ({ kind: 'stage', key, label, help: STAGE_FX_HELP[key] })),
    events: Object.entries(STAGE_EVENTS).map(([key, d]) => ({ kind: 'event', key, label: `${d.icon} ${d.label}`, help: d.help })),
    scene: SCENE_TRANS.filter(([key]) => key !== 'none').map(([key, label]) => ({ kind: 'scene', key, label, help: SCENE_TRANS_HELP[key] })),
  });
  let items = itemsOf();
  const KIND_NAME = { layer: 'layer effect', trans: 'transition', text: 'text effect', stage: 'stage look', events: 'stage event', scene: 'scene transition' }; // (by tab)
  function showTab(t, pick) {
    tab = t;
    $('.fxx-new', dlg).title = `Make a new ${KIND_NAME[t]} of your own, starting from a small working recipe`;
    $('.fxx-new', dlg).hidden = t === 'text'; // (these can't be made: only used)
    items = itemsOf();
    for (const b of $$('.fxx-tabs button', dlg)) b.classList.toggle('on', b.dataset.tab === t);
    dropViews();
    grid.replaceChildren();
    let group = null;
    for (const it of items[t]) {
      if (it.group && it.group !== group) grid.appendChild(Object.assign(document.createElement('h4'), { className: 'fxx-group', textContent: group = it.group }));
      const card = Object.assign(document.createElement('button'), { type: 'button', className: 'fxx-card', title: it.help || '' });
      const v = makeView(false, it.kind), vals = defaults(it);
      card.append(v.view, Object.assign(document.createElement('span'), { textContent: it.label }));
      card.onmouseenter = () => { v.live = true; };
      card.onmouseleave = () => { v.live = false; paint(v, it, vals, 0); };
      card.onclick = () => select(it, card);
      grid.appendChild(card);
      views.push({ v, it, vals });
    }
    requestAnimationFrame(() => { for (const x of views) paint(x.v, x.it, x.vals, 0); });
    const i = Math.max(0, items[t].findIndex((it) => it.key === pick));
    const card = grid.querySelectorAll('.fxx-card')[i];
    select(items[t][i], card);
    card?.scrollIntoView({ block: 'nearest' });
  }
  function select(it, card, edit = false) {
    for (const c of grid.children) c.classList.toggle('on', c === card);
    dropViews((x) => !x.detail);
    const vals = defaults(it), v = makeView(true, it.kind);
    v.live = true;
    cur = { it, vals, v };
    detail.replaceChildren();
    detail.append(Object.assign(document.createElement('h3'), { textContent: it.label }), v.view);
    if (it.help) detail.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: it.help }));
    const ctls = Object.assign(document.createElement('div'), { className: 'fxx-ctls' });
    const repaint = () => paint(v, it, vals, performance.now());
    if (it.kind === 'layer') for (const k of fxProps(it.key)) ctls.appendChild(fxControl(XPROPS[k], vals[k], (x) => { vals[k] = x; repaint(); }));
    else if (it.kind === 'stage') for (const k of stageFxProps(it.key)) ctls.appendChild(fxControl(SPROPS[k], vals[k], (x) => { vals[k] = x; repaint(); }));
    else if (it.kind === 'text') textFxControls(ctls, vals, () => { v.t0 = null; repaint(); }, { delay: false });
    else if (it.kind === 'event') {
      ctls.appendChild(fxControl({ label: 'Length', lim: [0.1, 10], step: 0.05, unit: 's', help: 'How long it lasts' }, vals.dur, (x) => { vals.dur = x; }));
      for (const [k, p] of Object.entries(STAGE_EVENTS[it.key].props)) ctls.appendChild(evControl(p, vals[k], (x) => { vals[k] = x; }));
    }
    else ctls.appendChild(fxControl({ label: 'Duration', lim: [0.1, it.kind === 'scene' ? 10 : 5], step: 0.1, unit: 's', help: 'How long it takes' }, vals.dur, (x) => { vals.dur = x; }));
    if (it.kind === 'scene' && transHasDir(it.key)) { // (where the new scene comes from)
      const row = Object.assign(document.createElement('label'), { className: 'fxx-ctl' }), sel = document.createElement('select');
      for (const [d, l] of SCENE_DIRS) sel.add(new Option(l, d));
      sel.value = vals.dir; sel.onchange = () => { vals.dir = sel.value; };
      sel.style.gridColumn = '2 / -1';
      row.append(Object.assign(document.createElement('span'), { textContent: 'Direction' }), sel);
      ctls.appendChild(row);
    }
 detail.appendChild(ctls);
    if (edit) { views.push({ v, it, vals, detail: true }); requestAnimationFrame(repaint); return; } // (editing: the draft's preview and its settings, no more)
    const acts = Object.assign(document.createElement('div'), { className: 'row wrap fxx-acts' });
    const btn = (label, run, primary) => { const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label, className: primary ? 'primary' : '' }); b.onclick = run; acts.appendChild(b); };
    const relayer = () => { showLayerNow(L); drawArtSel(); applyPresence(); saveSoon(); if (L.kind === 'art') renderArtProps(); else renderDetail(); renderTimeline(); };
    if (it.kind === 'layer') {
      if (L) btn(fxOn(L.item, it.key) ? `Update on ${name}` : `Add to ${name}`, () => {
        if (!canEdit(L)) return;
        const p = L.item;
        p.fx ||= {};
        for (const k of fxProps(it.key)) { p.fx[k] = vals[k]; if (p.anim) delete p.anim[k]; }
        relayer(); toast(`${it.label}: on ${name}`); select(it, card);
      }, true);
    } else if (it.kind === 'trans') {
      if (L) for (const dir of ['in', 'out']) btn(`Use as ${dir === 'in' ? 'In' : 'Out'}`, () => {
        if (!canEdit(L)) return;
        (L.item.trans ||= {})[dir] = { type: it.key, dur: vals.dur };
        cleanTrans(L.item); relayer(); toast(`${name} ${dir === 'in' ? 'comes in' : 'goes'} with ${it.label}`);
      }, dir === 'in');
    } else if (it.kind === 'text') {
      if (L?.art?.type === 'text') btn(`Add to ${name}`, () => { const { delay, ...rest } = vals; if (addTextFx(L, it.key, rest)) close(); }, true);
    } else if (it.kind === 'event') {
      if (scene) btn(`Add at ${fmtT(tl.t)} in ${scene.name || 'this scene'}`, () => {
        const { id, t, type, ...rest } = vals;
        addStageEvent(it.key, tl.t, rest);
      }, true);
      const tag = `[${it.key}]`;
      btn(`Copy ${tag}`, () => { navigator.clipboard?.writeText(tag).then(() => toast(`${tag} copied: paste it into a line`), () => toast(tag)); });
      detail.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: `It goes on the scene's timeline at the playhead (move the playhead first, or drag its marker on the ruler after). Or write ${tag} in a puppet's line to have it on that word; a number after it, like [${it.key} 2], is × its strength.` }));
    } else if (it.kind === 'scene') {
      if (scene) btn(scene.transition?.type === it.key ? `Update on ${scene.name || 'this scene'}` : `Use to come into ${scene.name || 'this scene'}`, () => {
        scene.transition = { type: it.key, dur: vals.dur, dir: vals.dir };
        cleanSceneTrans(scene); save(); renderSceneTrans(); renderComposer(); toast(`${scene.name || 'This scene'} comes in with ${it.label}`); select(it, card);
      }, true);
    } else if (scene) btn(stageFxOn(scene.stageFx, it.key) ? 'Update in this scene' : 'Use in this scene', () => {
      scene.stageFx = { ...(scene.stageFx || {}), ...vals };
      save(); applyStageFx(scene, true); renderStageFx(); toast(`${scene.name || 'This scene'}: ${it.label}`); select(it, card);
    }, true);
    const c = CUSTOM.get(it.key);
    if (c) { // (one of the user's own: edit it, or take it out of the library)
      const mine = Object.assign(document.createElement('div'), { className: 'row wrap fxx-acts fxx-mine' });
      const b = (label, run, cls = '') => { const x = Object.assign(document.createElement('button'), { type: 'button', textContent: label, className: cls }); x.onclick = run; mine.appendChild(x); };
      if (libraryEffect(it.key)) { b('✎ Edit…', () => enterEdit(it)); b('Duplicate…', () => enterEdit(it, copyEffect(c.def, taken))); b('Delete…', () => removeCustom(it), 'danger'); }
      else b('Save to my library', async () => { try { await saveEffect(c.def); toast(`${it.label}: in your library`); showTab(tab, it.key); } catch (e) { ui.alert(e.message); } });
      detail.append(Object.assign(document.createElement('p'), { className: 'hint', textContent: libraryEffect(it.key) ? 'One of your own effects, in your library.' : 'One of your own effects, not in your library: a show that uses it keeps a copy of it.' }), mine);
    }
    if (!acts.children.length) acts.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: it.kind === 'stage' || it.kind === 'event' ? 'Select a scene to use it.' : it.kind === 'text' ? 'Select a text, then open the explorer from its Text effects, to add this to it.' : 'Select a puppet or a piece of art, then open the explorer from its Effects, to add this to it.' }));
    detail.appendChild(acts);
    views.push({ v, it, vals, detail: true });
    requestAnimationFrame(repaint);
  }
  for (const b of $$('.fxx-tabs button', dlg)) b.onclick = () => { if (!editing) showTab(b.dataset.tab); };
  const newBtn = $('.fxx-new', dlg);
  newBtn.onclick = () => { if (!editing) enterEdit({ kind: TAB_KIND[tab] }, newEffect(KIND_OF[TAB_KIND[tab]], taken)); };

  // ---- editing one of the user's own effects: the form where the grid was, the draft live in the detail ----
  const KIND_OF = { layer: 'layer', trans: 'transition', stage: 'look', event: 'event', scene: 'scene' }; // (an item's kind → its definition's)
  const TAB_KIND = { layer: 'layer', trans: 'trans', stage: 'stage', events: 'event', scene: 'scene' }; // (a tab → its items' kind)
  /** Is an id in use: in the library, or carried by a show that is open? (A draft being previewed is neither.) */
  const taken = (id) => !!libraryEffect(id) || CUSTOM.get(id)?.from === 'show';
  /** Edit one of your own effects (it), or make a new one: fresh, a definition to start from (a starter recipe, or a copy). */
  function enterEdit(it, fresh = null) {
    const def = fresh || libraryEffect(it.key), isNew = !!fresh;
    if (!def || def.kind !== KIND_OF[it.kind]) return;
    if (isNew) it = { kind: it.kind, key: def.id, label: `★ ${def.name}`, help: def.help };
    const pane = Object.assign(document.createElement('div'), { className: 'fxx-edit' });
    const head = Object.assign(document.createElement('div'), { className: 'row fxe-head' });
    head.append(Object.assign(document.createElement('h3'), { textContent: isNew ? `New ${KIND_NAME[tab]}` : `Edit ${it.label}` }));
    const saveBtn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Save', className: 'primary', disabled: true });
    let shown = JSON.stringify(def);
    dropViews();
    const form = effectForm(def, (d) => {
      saveBtn.disabled = !d || (!isNew && JSON.stringify(d) === JSON.stringify(def));
      if (!d || (JSON.stringify(d) === shown && !isNew)) return;
      shown = JSON.stringify(d);
      previewEffect(d);
      it = { ...it, key: d.id };
      select({ ...it, label: `★ ${d.name}`, help: d.help || d.name }, null, true);
    }, { isNew, taken });
    if (isNew) saveBtn.textContent = 'Save to my library';
    const cancel = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Cancel' });
    const foot = Object.assign(document.createElement('div'), { className: 'row lb-buttons fxe-foot' });
    foot.append(cancel, saveBtn);
    pane.append(head, form.el, foot);
    editing = { form, it, pane };
    dlg.classList.add('editing');
    grid.after(pane);
    cancel.onclick = () => leaveEdit();
    saveBtn.onclick = async () => {
      const d = form.draft();
      if (!d) return;
      saveBtn.disabled = true;
      try {
        const out = await saveEffect(d, { isNew });
        editing = null; pane.remove(); dlg.classList.remove('editing');
        if (comp && usedEffectIds(comp).includes(out.id)) save(); // (the open show carries a copy of what it uses: bring it up to date)
        afterChange();
        toast(isNew ? `★ ${out.name}: in your library, ready to use` : `★ ${out.name}: saved`);
        showTab(tab, out.id);
      } catch (e) { saveBtn.disabled = false; ui.alert(e.message, 'Not saved'); }
    };
    if (!isNew) select({ ...it }, null, true); // (a new one: its first good draft has shown it already)
    const first = form.el.querySelector('input');
    first?.focus();
    if (isNew) first?.select();
  }
  /** Stop editing (asking first if there are changes). False: the user stayed. */
  async function leaveEdit() {
    if (!editing) return true;
    if (editing.form.dirty() && !(await ui.confirm('Drop the changes to this effect?', { title: 'Not saved', ok: 'Drop them', danger: true }))) return false;
    const { it, pane } = editing;
    editing = null; pane.remove(); dlg.classList.remove('editing');
    restoreEffects();
    afterChange();
    showTab(tab, it.key);
    return true;
  }
  async function removeCustom(it) {
    const uses = comp && usedEffectIds(comp).includes(it.key);
    if (!(await ui.confirm(`Delete ${it.label} from your library? It can't be undone.${uses ? ' This show uses it: it keeps its own copy, so it still plays.' : ' Shows that use it keep their own copy, so they still play.'}`, { title: 'Delete effect', ok: 'Delete', danger: true }))) return;
    try { await deleteEffect(it.key); } catch (e) { ui.alert(e.message, 'Not deleted'); return; }
    afterChange();
    toast(`${it.label}: deleted from your library`);
    showTab(tab, CUSTOM.has(it.key) ? it.key : undefined);
  }
  /** Redraw what shows the effects behind the explorer (the panels, the stage, the timeline). */
  function afterChange() { renderTimeline(); if (scene) applyStageFx(scene, true); if (L) relayerQuiet(); }
  const relayerQuiet = () => { showLayerNow(L); drawArtSel(); applyPresence(); };
  dlg.showModal();
  showTab(tab, pick);
  raf = requestAnimationFrame(loop);
}



/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupEffectExplorer() {
  // Back to this page: take a newer copy of the open show (freshenShow). Added last: startup waits (the puppets load) partway through
  // this file, and a focus during that wait used to reach freshenShow before `running` and `pen` existed (a ReferenceError).
  document.addEventListener('visibilitychange', () => { if (!document.hidden) freshenShow(); });
  window.addEventListener('focus', () => freshenShow());
  window.addEventListener('pm-shows', (e) => showsChanged(e.detail)); // a show changed on the server: by Claude through the MCP tools, say
}
