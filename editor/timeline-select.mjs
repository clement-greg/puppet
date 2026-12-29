// Selecting in the timeline: the selected layer, and several layers at once.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { precompose } from './nested.mjs';
import { createScriptEditor } from '../script-editor.js';
import { PROFILES, STAGE_SPOTS, isNarrator } from '../shared/catalog.mjs';
import { kindProfiles } from './model-actions.mjs';
import { $, $$ } from './util.mjs';
import { wordCount } from './composition.mjs';
import { isAnimated, keysOf } from './animation.mjs';
import { activeLane, artShown, cardT, dock, laneEds, loadingScene, scene, selectedTrack, setActiveLane, setArtSel, setCardT, setLaneEds, setLoadingScene, setSelectedTrack } from './state.mjs';
import { ACTION } from './actions.mjs';
import { remember, settings } from './store.mjs';
import { menuAt, setOptions, ui } from './lightbox.mjs';
import { clipCaptionChoices, setClipCaption } from './captions.mjs';
import { save } from './shows.mjs';
import { actors, laneOver, stageEl } from './stage.mjs';
import { running } from './playback.mjs';
import { TL_NAME_W, TL_RULER, activateLane, canEdit, clipPlays, editorFlush, fmtT, grab, isLocked, laneOf, layerName, layerOf, r1, rawIn, renderTimeline, setPlayhead, tl, tlRows } from './timeline.mjs';
import { addClip, clipLabel, deleteClip, dropClip, propViews, propsBlock, refreshKeySel, selectClip } from './timeline-grid.mjs';
import {
  valueAt,
} from '../app.js';
import { attachAutocomplete } from './autocomplete.mjs';
import { effectsBox, habitsBox, renderArtProps } from './svg-import.mjs';
import { makeMask, maskBox, masksIn, releaseMask } from './masks.mjs';
import { propChanged, saveSoon, setProp } from './property-edit.mjs';
import { boxPoint, drawArtSel, layerBox, showArt } from './svg-filters.mjs';
import { artDefaultName, artName, artSelEl, sceneLayers } from './art.mjs';
import { elevenDefault, voicePicker } from './voices.mjs';
import { renderComposer, renderConfigHead, renderTracks, toast } from './scenes-panel.mjs';
import { renderTrackEdit } from './library.mjs';
import { applyPresence } from './layers.mjs';
import { renderFxProps } from './effects-panel.mjs';
import { PATHFINDER, PATHFINDER_ICONS, pathfind, pathfinderLayers } from './pathfinder.mjs';
import { alignKey, alignSection, alignTo, setAlignKey } from './align.mjs';

// ---- the selected layer ----
/** Select a layer by its key ('p:<cast id>' or 'a:<art id>'): a puppet shows its script, art its properties. */
/** Rename a piece of art in place, in its row of the timeline: Enter or clicking away keeps it, Escape doesn't, empty goes back to its own name. */
export function renameLayer(L, nm) {
  if (L.kind !== 'art' || !canEdit(L) || $('.tl-rename', nm)) return;
  const label = $('.tl-label', nm), p = L.art;
  const inp = Object.assign(document.createElement('input'), { className: 'tl-rename', value: artName(p), placeholder: artDefaultName(p), spellcheck: false,
    title: 'Its name in the timeline, and what [show …] and [hide …] call it in a puppet\'s actions. Enter to keep, Escape to cancel; empty goes back to its own name' });
  label.hidden = true; label.after(inp);
  nm.draggable = false; // (so the text can be selected with the mouse)
  inp.focus(); inp.select();
  let done = false;
  const finish = (keep) => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (keep && v !== artName(p)) { if (v && v !== artDefaultName(p)) p.name = v; else delete p.name; saveSoon(); }
    inp.remove(); label.hidden = false; nm.draggable = !L.item.locked;
    renderTimeline(); renderArtProps();
  };
  inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); };
  inp.onblur = () => finish(true);
  for (const ev of ['click', 'dblclick', 'mousedown', 'pointerdown']) inp.addEventListener(ev, (e) => e.stopPropagation());
}

export function selectLayer(key) {
  const L = key && layerOf(scene, key);
  if (L) tl.anchor = key;
  tl.multi.clear(); // (drawArtSel, below, takes their outlines off the stage)
  if (tl.sel !== (L ? key : null)) {
    tl.keys.clear(); refreshKeySel();
    editorFlush();
    const c = tl.clip; tl.clip = null;
    if (c && !c.text.trim()) dropClip(c);
  }
  tl.sel = L ? key : null;
  tl.fx = null; // (a selected effect gives way to the layer)
  if (L) { dock?.front('script'); dock?.front('properties'); } // if these panels are tabs behind another, bring them forward
  if (L && selectedTrack) { setSelectedTrack(null); renderTracks(); renderTrackEdit(); } // (the Properties panel shows the layer, not the track)
  setArtSel(L?.kind === 'art' ? L.art.id : null);
  drawArtSel();
  syncSel();
  renderDetail();
}
function syncSel(picked = isPicked) {
  $$('#tl-grid [data-key]').forEach((n) => n.classList.toggle('sel', picked(n.dataset.key)));
  $$('#tl-grid .tl-bar').forEach((n) => n.classList.toggle('sel', picked(n.dataset.key)));
}

/* ---- several layers at once (the timeline): tl.multi holds their keys, two or more, and tl.sel is null then, so what works on the selected layer
 * leaves them alone. A click selects one (as before), ⌘/Ctrl-click adds or takes away one, Shift-click selects from the last one clicked (tl.anchor) down
 * or up to this one, and a drag on the empty part of the layer rows selects the layers whose bars it touches. Dragging a bar of one of them moves them all
 * in time; the eye and the lock on one of their rows, L, the arrows and Delete act on all of them; the Properties panel says how many there are. */
const selKeys = () => (tl.multi.size ? [...tl.multi] : tl.sel ? [tl.sel] : []);
export const isPicked = (key) => tl.sel === key || tl.multi.has(key);
export const multiLayers = () => (scene ? [...tl.multi].map((k) => layerOf(scene, k)).filter(Boolean) : []);
/** Select these layers: none or one (as a click does), or several. */
export function selectLayers(keys) {
  keys = [...new Set(keys)].filter((k) => scene && layerOf(scene, k));
  if (keys.length < 2) { selectLayer(keys[0] || null); return; }
  const anchor = tl.anchor;
  if (tl.sel || tl.multi.size) selectLayer(null); // (lets the one layer go as usual: its keyframes, its clip, its script)
  tl.multi = new Set(keys); tl.anchor = anchor;
  syncSel(); renderDetail(); drawArtSel();
}
/** A click on a layer's row or bar with Shift, ⌘ or Ctrl held. */
export function pickLayer(e, key) {
  const add = e.metaKey || e.ctrlKey;
  if (e.shiftKey) {
    const order = tlRows().map((L) => L.key), a = order.indexOf(tl.anchor ?? tl.sel), b = order.indexOf(key);
    if (a < 0 || b < 0) { selectLayer(key); return; }
    const range = order.slice(Math.min(a, b), Math.max(a, b) + 1);
    selectLayers(add ? [...selKeys(), ...range] : range);
    return;
  }
  const cur = selKeys();
  selectLayers(cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]);
  if (tl.multi.size) tl.anchor = key;
}
/** Layers that went away (taken out, undone) leave the selection; one left is just selected. (Called while the timeline is drawn.) */
export function pruneMulti() {
  if (!tl.multi.size) return;
  for (const k of tl.multi) if (!scene || !layerOf(scene, k)) tl.multi.delete(k);
  if (tl.multi.size < 2) { const k = [...tl.multi][0] || null; tl.multi.clear(); queueMicrotask(() => selectLayer(k)); }
}
/** Pointer down on the empty part of a layer's row: a click selects the layer (with Shift / ⌘ as pickLayer does); a drag draws a box, and the layers whose
 * bars it touches are selected (added to the selection with Shift / ⌘ / Ctrl). */
export function layerMarquee(e, tr, L) {
  if (e.button !== 0 || e.target !== tr) return;
  e.preventDefault();
  const grid = $('#tl-grid'), scroll = $('#tl-scroll'), add = e.shiftKey || e.metaKey || e.ctrlKey, base = add ? selKeys() : [];
  const x0 = e.clientX, y0 = e.clientY, g0 = grid.getBoundingClientRect(), sx0 = x0 - g0.left, sy0 = y0 - g0.top;
  let box = null, last = null, picked = new Set(base);
  const update = (ev) => {
    const g = grid.getBoundingClientRect();
    const x1 = Math.max(TL_NAME_W, Math.min(g.width, ev.clientX - g.left)), y1 = Math.max(TL_RULER, Math.min(g.height, ev.clientY - g.top));
    const l = Math.min(sx0, x1), t = Math.min(sy0, y1), w = Math.abs(x1 - sx0), h = Math.abs(y1 - sy0);
    Object.assign(box.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px' });
    picked = new Set(base);
    for (const b of grid.querySelectorAll('.tl-bar')) {
      const r = b.getBoundingClientRect(), bl = r.left - g.left, bt = r.top - g.top;
      if (bl > l + w || bl + r.width < l || bt > t + h || bt + r.height < t) continue;
      picked.add(b.dataset.key);
    }
    syncSel((k) => picked.has(k));
  };
  const move = (ev) => {
    last = ev;
    if (!box) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      box = document.createElement('div'); box.className = 'tl-marquee'; grid.appendChild(box);
    }
    const r = scroll.getBoundingClientRect(), edge = 24; // near an edge of the scrolling area, it scrolls
    const dx = ev.clientX < r.left + TL_NAME_W + edge ? -12 : ev.clientX > r.right - edge ? 12 : 0, dy = ev.clientY < r.top + TL_RULER + edge ? -12 : ev.clientY > r.bottom - edge ? 12 : 0;
    if (dx || dy) { scroll.scrollLeft += dx; scroll.scrollTop += dy; }
    update(ev);
  };
  const onScroll = () => { if (box && last) update(last); };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); scroll.removeEventListener('scroll', onScroll);
    if (box) { box.remove(); const keys = tlRows().map((x) => x.key).filter((k) => picked.has(k)); selectLayers(keys); return; } // (in the explorer's order)
    if (add) pickLayer(e, L.key); else selectLayer(L.key); // just a click
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); scroll.addEventListener('scroll', onScroll);
}
/** Pointer down on the stage where there is nothing to drag (empty stage, or a locked layer: hitKey): a drag draws a box and selects the layers it touches
 * (not the locked or hidden ones; added to the selection with Shift / ⌘ / Ctrl); a click without a drag selects hitKey (none: lets the selection go). */
export function stageMarquee(e, hitKey) {
  e.preventDefault();
  const add = e.shiftKey || e.metaKey || e.ctrlKey, base = add ? selKeys() : [];
  const x0 = e.clientX, y0 = e.clientY;
  const toStage = (cx, cy) => { const r = stageEl.getBoundingClientRect(), kx = stageEl.clientWidth / (r.width || 1), ky = stageEl.clientHeight / (r.height || 1); return { x: (cx - r.left) * kx, y: (cy - r.top) * ky }; };
  const s0 = toStage(x0, y0);
  let box = null, picked = new Set(base);
  const update = (ev) => {
    const s1 = toStage(ev.clientX, ev.clientY), l = Math.min(s0.x, s1.x), t = Math.min(s0.y, s1.y), w = Math.abs(s1.x - s0.x), h = Math.abs(s1.y - s0.y);
    Object.assign(box.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px' });
    picked = new Set(base);
    for (const L of sceneLayers(scene)) {
      if (isLocked(L) || L.item.off || (L.kind === 'art' && artShown !== scene)) continue;
      const b = layerBox(L);
      if (!b) continue;
      const ps = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => boxPoint(b, u, v)), xs = ps.map((p) => p.x), ys = ps.map((p) => p.y); // (its outline, turned as it is)
      if (Math.min(...xs) > l + w || Math.max(...xs) < l || Math.min(...ys) > t + h || Math.max(...ys) < t) continue;
      picked.add(L.key);
    }
    syncSel((k) => picked.has(k));
  };
  const move = (ev) => {
    if (!box) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      box = document.createElement('div'); box.className = 'stage-marquee'; stageEl.appendChild(box);
    }
    update(ev);
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    if (box) { box.remove(); selectLayers(tlRows().map((x) => x.key).filter((k) => picked.has(k))); return; } // (in the explorer's order)
    if (hitKey) { if (add) pickLayer(e, hitKey); else if (tl.sel !== hitKey || tl.fx) selectLayer(hitKey); }
    else if (!add && (tl.sel || tl.multi.size)) selectLayer(null); // (a click on the empty stage lets the selection go)
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
/** Drag the bar of one of several selected layers: the body moves them all in time, an edge moves all their ins (or outs) by as much. Locked ones stay.
 * A click without a drag selects just that layer. */
export function manyBarDrag(e, bar, L) {
  const { end, view, pps } = tl.cur, fixed = scene.duration > 0, lim = fixed ? end : view;
  const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'move', x0 = e.clientX;
  const moving = multiLayers().filter(canEdit).map((M) => { const a0 = rawIn(M.item); return { M, item: M.item, a0, b0: Math.max(a0, M.item.out > 0 ? +M.item.out : end), outDefault: !(M.item.out > 0) }; });
  let lo = -Infinity, hi = Infinity; // how far they may go together
  for (const o of moving) {
    if (mode === 'l') { lo = Math.max(lo, -3600 - o.a0); hi = Math.min(hi, Math.min(o.b0, lim) - 0.1 - o.a0); }
    else if (mode === 'r') { lo = Math.max(lo, Math.max(o.a0, 0) + 0.1 - o.b0); hi = Math.min(hi, 3600 - o.b0); }
    else { lo = Math.max(lo, 0.1 - (o.b0 - o.a0) - o.a0); hi = Math.min(hi, lim - 0.1 - o.a0); }
  }
  grab(bar, e);
  let changed = false, moved = false;
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientX - x0) < 3) return;
    moved = true;
    const d = lo <= hi ? Math.max(lo, Math.min(hi, r1((ev.clientX - x0) / pps))) : 0;
    for (const o of moving) {
      let a = o.a0, b = o.b0;
      if (mode === 'l') a = r1(o.a0 + d); else if (mode === 'r') b = r1(o.b0 + d); else { a = r1(o.a0 + d); b = r1(o.b0 + d); }
      if (a === rawIn(o.item) && b === Math.max(a, o.item.out > 0 ? +o.item.out : end)) continue;
      changed = true;
      if (Math.abs(a) > 0.04) o.item.in = a; else delete o.item.in;
      if (fixed ? Math.abs(b - end) < 0.04 : o.outDefault && Math.abs(b - o.b0) < 0.04) delete o.item.out; else o.item.out = b;
      const el = $(`#tl-grid .tl-bar[data-key="${o.M.key}"]`);
      if (el) { el.style.left = a * pps + 'px'; el.style.width = Math.max(4, (b - a) * pps) + 'px'; }
    }
    applyPresence();
  };
  const up = () => {
    bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
    if (changed) { save(); renderTimeline(); renderComposer(); }
    else if (!moved) selectLayer(L.key);
  };
  bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
}
/** Show (on false) or hide (on true) these layers. */
export function hideMany(Ls, on) {
  if (running || !Ls.length) return;
  for (const L of Ls.filter((x) => !isNarrator(x.cast))) if (on) L.item.off = true; else delete L.item.off;
  save(); showArt(scene); renderTimeline(); renderDetail(); drawArtSel();
}
export function lockMany(Ls, on) {
  if (running || !Ls.length) return;
  for (const L of Ls) if (on) { L.item.locked = true; for (const [k, o] of tl.keys) if (o.L.item === L.item) tl.keys.delete(k); } else delete L.item.locked;
  save(); renderTimeline(); renderDetail(); drawArtSel();
}
/** Take these layers out of the scene (not the locked ones). Asks first if a puppet among them has lines or actions here. */
export async function removeMany(Ls) {
  if (!scene || running) return;
  editorFlush();
  const go = Ls.filter(canEdit), kept = Ls.length - go.length, sc = scene;
  if (!go.length) { toast('They are locked: unlock them first (L).'); return; }
  const talk = go.filter((L) => L.kind === 'puppet' && laneOf(sc, L.cast.id)?.clips?.some((c) => c.text.trim()));
  if (talk.length && !(await ui.confirm(`Take ${go.length} layers out of this scene? ${talk.map((L) => L.cast.name).join(', ')} ${talk.length === 1 ? 'has' : 'have'} lines or actions here; those are deleted.`, { title: 'Remove from scene', ok: 'Remove', danger: true }))) return;
  if (scene !== sc) return;
  const keys = new Set(go.map((L) => L.key));
  sc.art = (sc.art || []).filter((p) => !keys.has('a:' + p.id));
  sc.lanes = sc.lanes.filter((l) => !keys.has('p:' + l.who));
  sc.layers = (sc.layers || []).filter((k) => !keys.has(k));
  for (const k of keys) tl.multi.delete(k);
  if (tl.multi.size < 2) { const k = [...tl.multi][0] || null; tl.multi.clear(); tl.sel = k; setArtSel(k?.startsWith('a:') ? k.slice(2) : null); }
  save(); showArt(sc); renderTimeline(); renderDetail(); renderComposer(); drawArtSel();
  if (kept) toast(`${kept} locked layer${kept === 1 ? ' was' : 's were'} kept.`);
}
/** The right-click menu of a row of several selected layers. */
export function multiMenu(at) {
  const many = multiLayers();
  if (!many.length || running) return;
  const off = many.every((L) => L.item.off), locked = many.every(isLocked);
  menuAt(at, [
    { note: `${many.length} layers` },
    { label: off ? 'Show layers' : 'Hide layers', run: () => hideMany(many, !off) },
    { label: locked ? 'Unlock' : 'Lock', run: () => lockMany(many, !locked) },
    null,
    { label: 'Move into a new scene…', run: () => precompose(many) },
    { label: 'Make clipping mask (the front layer masks the others)', run: () => makeMask(many) },
    ...(many.some((L) => L.item.mask) ? [{ label: 'Release clipping mask', run: () => releaseMask(many) }] : []),
    null,
    { label: 'Take out of this scene', danger: true, run: () => removeMany(many) },
  ]);
}
/** The Properties panel while several layers are selected: how many, which, and what can be done to all of them. */
function renderMultiProps(many) {
  const box = $('#layer-props'), off = many.every((L) => L.item.off), locked = many.every(isLocked);
  box.innerHTML = `<div class="multi-props"><h4>${many.length} layers selected</h4><ul></ul><div class="multi-acts"><button class="small" data-a="off"></button><button class="small" data-a="lock"></button><button class="small" data-a="mask" title="Make clipping mask: the front layer isn't drawn any more, the others show only where it is"></button><button class="small danger-text" data-a="x">Take out of scene</button></div><p class="hint">Drag one of their bars to move them all in time; the arrow keys nudge them on the stage (Shift: further); L locks them; Delete takes them out. ⌘/Ctrl-click a layer to add or drop it, Shift-click to select a range.</p></div>`;
  const ul = $('ul', box);
  for (const L of tlRows().filter((x) => tl.multi.has(x.key))) {
    const li = document.createElement('li');
    li.textContent = layerName(L) + (L.item.locked ? ' 🔒' : '') + (L.item.off ? ' (hidden)' : '');
    const keyMode = alignTo() === 'key';
    li.title = keyMode ? 'Make this the key object (double-click: select just this one)' : 'Select just this one';
    if (keyMode && L.key === alignKey()) li.classList.add('al-key');
    li.onclick = () => { if (keyMode) { setAlignKey(L.key); renderDetail(); drawArtSel(); } else selectLayer(L.key); };
    if (keyMode) li.ondblclick = () => selectLayer(L.key);
    ul.appendChild(li);
  }
  const b = (a) => $(`[data-a="${a}"]`, box);
  b('off').textContent = off ? 'Show all' : 'Hide all'; b('off').onclick = () => hideMany(many, !off);
  b('lock').textContent = locked ? 'Unlock all' : 'Lock all'; b('lock').onclick = () => lockMany(many, !locked);
  const clipped = many.some((L) => masksIn(scene).has(L.key));
  b('mask').textContent = clipped ? 'Release clipping mask' : 'Make clipping mask'; b('mask').onclick = () => (clipped ? releaseMask(many) : makeMask(many));
  b('x').onclick = () => removeMany(many);
  b('x').disabled = locked || running; b('off').disabled = b('lock').disabled = b('mask').disabled = !!running;
  // Pathfinder (as in Illustrator): combine the selected shapes into one
  const pf = pathfinderLayers(many);
  const sec = document.createElement('div');
  sec.className = 'pathfinder';
  sec.innerHTML = `<h5>Pathfinder</h5><div class="pf-btns">${PATHFINDER.map(([k, , help]) => `<button type="button" class="pf-btn" data-pf="${k}" title="${help}" aria-label="${help}">${PATHFINDER_ICONS[k]}</button>`).join('')}</div><p class="hint"></p>`;
  const off2 = !!pf.why || running;
  for (const btn of $$('[data-pf]', sec)) { btn.disabled = off2; btn.onclick = () => pathfind(btn.dataset.pf); }
  $('.hint', sec).textContent = pf.why || 'Makes one vector shape from them, where the front one is; the originals are taken out.';
  $('.multi-acts', box).before(sec);
  sec.before(alignSection(many, renderDetail)); // Align and distribute (as in Illustrator), above it
}
/** On the stage, an outline (no handles) round each of several selected layers. */
export function drawMultiSel() {
  const els = (drawMultiSel.els ||= []); // (kept on the function: drawArtSel can run before this part of the file has)
  const many = running ? [] : multiLayers(), SW = stageEl.clientWidth, SH = stageEl.clientHeight;
  const keyK = alignKey(); // (aligning to a key object: that one is drawn thicker)
  const boxes = [];
  for (const L of many) {
    if (L.item.off || (L.kind === 'art' && artShown !== scene)) continue;
    const b = layerBox(L);
    if (b) boxes.push({ ...b, lock: isLocked(L), key: L.key === keyK });
  }
  while (els.length < boxes.length) { const d = document.createElement('div'); d.className = 'art-sel multi-sel'; artSelEl.after(d); els.push(d); }
  els.forEach((d, i) => {
    const b = boxes[i];
    d.hidden = !b;
    if (!b) return;
    d.classList.toggle('locked', b.lock); d.classList.toggle('key', b.key);
    Object.assign(d.style, { left: b.cx + 'px', top: b.cy + 'px', width: b.w + 'px', height: b.h + 'px', transform: `translate(-50%, -50%) rotate(${b.rot}deg)` });
  });
}

/** Draw the details of the selected layer: a puppet's script in the Script panel, its properties (or a piece of art's) in the Properties panel.
 *  A selected effect (a stage look, a stage event or a transition: tl.fx) shows its settings in the Properties panel over them. */
export function renderDetail() { renderLayerDetail(); renderFxProps(); renderConfigHead(); }
function renderLayerDetail() {
  editorFlush();
  for (const x of laneEds) x.dispose();
  setLaneEds([]); setActiveLane(null);
  const box = $('#lanes'), L = tl.sel && scene ? layerOf(scene, tl.sel) : null;
  box.innerHTML = '';
  $('#layer-props').innerHTML = '';
  const many = scene && !L ? multiLayers() : [];
  if (many.length > 1) {
    $('#props-hint').hidden = $('#palette').hidden = $('#art-props').hidden = true;
    $('#tl-hint').hidden = false; $('#tl-hint').textContent = `${many.length} layers are selected. Select just one of them to script it.`;
    renderMultiProps(many);
    return;
  }
  $('#props-hint').hidden = !!L;
  $('#palette').hidden = L?.kind !== 'puppet' || isNarrator(L.cast); // (a narrator has nothing to act with)
  $('#tl-hint').hidden = L?.kind === 'puppet';
  $('#tl-hint').textContent = !scene ? '' : L?.kind === 'art' ? 'A piece of art has no script: place and size it in the Properties panel.' : tlRows().length ? 'Select a puppet in the scene explorer to script what it says and does, or a piece of art to place and size it.' : 'Drag puppets and art into the scene from Assets, then select one to work on it.';
  if (L?.kind === 'art') { renderArtProps(); return; }
  $('#art-props').hidden = true;
  if (L?.kind === 'puppet') mountLane(box, $('#layer-props'), laneOf(scene, L.cast.id), L.cast);
}
/** A Properties box (it folds, and stays folded) with a layer's four properties in it. */
export function propsBox(L, extra) {
  const det = document.createElement('details');
  det.className = 'props-box'; det.open = settings.propsOpen !== false;
  det.innerHTML = '<summary title="Position, scale, rotation and opacity. The stopwatch makes one animate: then each change at the playhead sets a keyframe">Properties</summary>';
  det.appendChild(propsBlock(L));
  if (extra) det.appendChild(extra);
  det.ontoggle = () => { if (det.open !== (settings.propsOpen !== false)) remember('propsOpen', det.open); };
  return det;
}
/** What only a puppet has besides the four properties: one of the nine spots as its place, and back to the cast's home. */
function puppetExtras(L) {
  const lane = L.item, c = L.cast, el = document.createElement('div');
  el.className = 'prop-extra';
  el.innerHTML = `<label class="tl-field" title="Where it stands when the scene starts: its home, one of the nine spots, or a free place (dragged on the stage, or typed as Position). Not while its position is animated">Place <select id="pl-spot"></select></label>
    <label class="tl-field" id="pl-face" title="Which side of it we see when the scene starts. [turn left], [turn back]… in its clips turn it during the scene">Facing <select></select></label>
    <button type="button" class="small" id="pl-reset" title="Back to the cast member's home spot and size in this scene (taking out the position and scale keyframes, if it has any)">Reset to home</button>`;
  const spot = $('#pl-spot', el), reset = $('#pl-reset', el), face = $('#pl-face select', el), sides = kindProfiles.get(c.kind) || [];
  $('#pl-face', el).hidden = !sides.length;
  setOptions(face, [{ value: '', label: `Usual (${(PROFILES[c.home?.profile] || PROFILES.front).label.toLowerCase()})` }, ...sides.map((n) => ({ value: n, label: PROFILES[n].label }))], lane.profile || '');
  face.onchange = () => {
    if (!canEdit(L)) return sync();
    if (face.value) lane.profile = face.value; else delete lane.profile;
    const a = actors.get(c.id);
    if (a) { a.over = laneOver(lane); a.overOn = !!a.over; if (!running) a.face(); }
    propChanged(L);
  };
  setOptions(spot, [{ value: '', label: 'Home' }, ...STAGE_SPOTS.map((n) => ({ value: n, label: ACTION.label('', n) })), { value: 'custom', label: 'Custom' }], '');
  const sync = () => {
    const custom = Number.isFinite(lane.x) && Number.isFinite(lane.y), anim = isAnimated(lane, 'pos');
    spot.value = anim || custom ? 'custom' : lane.spot || '';
    spot.disabled = anim || !canEdit(L);
    face.value = lane.profile || ''; face.disabled = !canEdit(L);
    reset.hidden = !(lane.scale || custom || lane.spot || anim || isAnimated(lane, 'scale'));
  };
  spot.onchange = () => {
    if (!canEdit(L) || isAnimated(lane, 'pos')) return sync();
    if (spot.value === 'custom') return setProp(L, 'pos', valueAt(L, 'pos', tl.t));
    delete lane.x; delete lane.y;
    if (spot.value) lane.spot = spot.value; else delete lane.spot;
    const a = actors.get(c.id);
    if (a) { a.over = laneOver(lane); a.overOn = !!a.over; }
    propChanged(L);
  };
  reset.onclick = async () => {
    if (!canEdit(L)) return;
    const n = keysOf(lane, 'pos').length + keysOf(lane, 'scale').length;
    if (n && !(await ui.confirm(`Back to home also takes out the ${n} position and scale keyframe${n > 1 ? 's' : ''} of ${c.name} in this scene.`, { title: 'Reset to home', ok: 'Reset', danger: true }))) return;
    delete lane.x; delete lane.y; delete lane.spot; delete lane.scale;
    for (const p of ['pos', 'scale']) if (lane.anim) delete lane.anim[p];
    if (lane.anim && !Object.keys(lane.anim).length) delete lane.anim;
    for (const [k, o] of tl.keys) if (o.L.item === lane && (o.prop === 'pos' || o.prop === 'scale')) tl.keys.delete(k);
    const a = actors.get(c.id);
    if (a) a.over = null;
    if (a && !running) a.goHome();
    propChanged(L, { keys: true });
  };
  propViews.add({ el: spot, sync });
  sync();
  return el;
}
/** The selected puppet: in the Script panel the selected clip's text (or, with none selected, a list of its clips); in the Properties panel its time
 *  in the scene and its properties. */
function mountLane(box, pbox, lane, c) {
  const clip = tl.clip && lane.clips?.includes(tl.clip) ? tl.clip : null, voice = isNarrator(c);
  const el = document.createElement('div');
  el.className = 'lane';
  el.innerHTML = `
    <div class="lane-head">
      <span class="cast-swatch"></span><b class="lane-who"></b>
      <span class="lane-note"></span>
      ${clip ? `<label class="tl-field" title="When it starts, in seconds from the start of the scene">At <input type="number" id="clip-t" min="0" step="0.1"> s</label>
      <span class="tl-field clip-voice" ${clip.kind === 'say' ? '' : 'hidden'}>Voice </span>
      <label class="tl-field clip-cap" title="This line's caption: the show's setting (the Captions button in the toolbar), none, or a style for just this line" ${clip.kind === 'say' ? '' : 'hidden'}>Caption <select></select></label>
      <button type="button" class="small clip-del" title="Delete this clip (Delete)">✕</button>` : ''}
    </div>
    ${clip ? '<div class="editor-wrap lane-wrap"><div class="lane-script"></div></div>' : '<div class="clip-list"></div>'}`;
  const pel = document.createElement('div'); // its time in the scene and its properties, in the Properties panel
  pel.className = 'lane-props';
  pel.innerHTML = `
    <div class="lane-head">
      <span class="cast-swatch"></span><b class="lane-who"></b>
      <label class="tl-field" title="When it comes on stage, in seconds from the start of the scene (below 0: before the scene starts, so it is already partway in)">In <input type="number" id="tl-in" step="0.1"> s</label>
      <label class="tl-field" title="When it leaves (cut mid-sentence if a clip is still running). Empty: it stays to the end of the scene">Out <input type="number" id="tl-out" min="0" step="0.1" placeholder="end"> s</label>
    </div>
    <div class="lock-note" hidden>🔒 Locked: its script and properties can't be changed. Unlock it in the timeline (L).</div>`;
  for (const q of [el, pel]) {
    $('.cast-swatch', q).style.filter = `hue-rotate(${c.hue || 0}deg)`;
    $('.lane-who', q).textContent = c.name;
  }
  const setSpanField = () => {
    if (!canEdit(layerOf(scene, 'p:' + c.id))) return;
    const a = parseFloat($('#tl-in', pel).value) || 0, o = parseFloat($('#tl-out', pel).value);
    if (a !== 0) lane.in = r1(a); else delete lane.in;
    if (o > a) lane.out = r1(o); else delete lane.out;
    save(); renderTimeline(); renderComposer(); applyPresence();
  };
  $('#tl-in', pel).value = rawIn(lane); $('#tl-out', pel).value = lane.out > 0 ? +lane.out : '';
  $('#tl-in', pel).onchange = setSpanField; $('#tl-out', pel).onchange = setSpanField;
  const L = layerOf(scene, 'p:' + c.id), lock = isLocked(L);
  if (lock) $$('#tl-in, #tl-out', pel).forEach((n) => { n.disabled = true; });
  $('.lock-note', pel).hidden = !lock;
  const props = document.createElement('fieldset'); // (a locked layer's controls are all disabled with it)
  props.className = 'lock-fs'; props.disabled = lock;
  if (voice) props.innerHTML = '<p class="hint">A narrator is only a voice: nothing of it is on the stage. Its voice is in its ✎ box in Assets.</p>';
  else props.append(propsBox(L, puppetExtras(L)), habitsBox(L), effectsBox(L));
  if (!voice) props.appendChild(maskBox(L));
  pel.appendChild(props);
  pbox.appendChild(pel);
  if (!clip) { // no clip selected: its clips, in time order, to pick one; and ways to make one
    $('.lane-note', el).textContent = `${(lane.clips || []).length} clip${(lane.clips || []).length === 1 ? '' : 's'}`;
    const list = $('.clip-list', el);
    list.innerHTML = `<div class="clip-add"><button type="button" class="small" data-k="say">+ Line at the playhead</button>${voice ? '' : '<button type="button" class="small" data-k="act">+ Actions at the playhead</button>'}</div>
      <p class="hint">Click a clip in the timeline to edit it. ${voice ? 'Double-click the 💬 Dialog row to add a line at that time.' : 'Double-click the 💬 Dialog or ✋ Actions row to add one at that time, or drag an action from the Actions panel onto the Actions row.'}</p>`;
    for (const b of $$('.clip-add button', list)) { b.disabled = lock; b.onclick = () => addClip(L, b.dataset.k, tl.t); }
    for (const k of lane.clips || []) {
      const row = document.createElement('button');
      row.type = 'button'; row.className = 'clip-row ' + k.kind + (clipPlays(lane, k) ? '' : ' off');
      row.innerHTML = `<span class="clip-at"></span><span class="clip-ic">${k.kind === 'say' ? '💬' : '✋'}</span><span class="clip-txt"></span>`;
      $('.clip-at', row).textContent = fmtT(k.t); $('.clip-txt', row).textContent = (k.voice ? '🎙 ' : '') + clipLabel(k);
      row.onclick = () => { setPlayhead(k.t); selectClip(L, k); };
      list.appendChild(row);
    }
    box.appendChild(el);
    return;
  }
  $('.lane-note', el).textContent = clip.kind === 'say' ? '💬 Line' : '✋ Actions';
  const at = $('#clip-t', el);
  at.value = clip.t; at.disabled = lock;
  at.onchange = () => { if (!canEdit(L)) return; clip.t = Math.max(0, r1(parseFloat(at.value) || 0)); at.value = clip.t; lane.clips.sort((x, y) => x.t - y.t); save(); renderTimeline(); renderComposer(); };
  $('.clip-del', el).disabled = lock;
  $('.clip-del', el).onclick = () => deleteClip(clip);
  $('.clip-voice', el).appendChild(voicePicker({
    value: clip.voice || '', disabled: lock, title: 'The voice of this line: the puppet\'s own, or another one for just this line',
    inherit: () => ({ label: `${c.name}'s voice`, id: c.voice?.elevenVoice || elevenDefault }),
    onPick: (id) => { if (!canEdit(L)) return; if (id) clip.voice = id; else delete clip.voice; save(); renderTimeline(); renderComposer(); },
  }));
  const capSel = $('.clip-cap select', el);
  for (const o of clipCaptionChoices()) capSel.add(new Option(o.label, o.value));
  capSel.value = clip.caption || ''; capSel.disabled = lock;
  capSel.onchange = () => { if (!canEdit(L)) return; setClipCaption(clip, capSel.value); save(); renderTimeline(); };
  const ed = createScriptEditor($('.lane-script', el), {
    catalog: ACTION,
    placeholder: clip.kind === 'say' ? `What ${c.name} says, starting at ${fmtT(clip.t)}. Type [ for ${voice ? 'pauses, art and stage events' : 'actions'} in the line.` : `What ${c.name} does at ${fmtT(clip.t)}: drag or click actions in from the Actions panel, or type [. Words make it a line.`,
  });
  setLoadingScene(true);
  try { ed.value = clip.text; } finally { setLoadingScene(false); }
  ed.readOnly = lock; // (a locked layer's clips can be read and played, not changed)
  const x = { lane, clip, ed, el, dispose: null };
  let barsT = 0;
  ed.el.addEventListener('input', () => {
    if (loadingScene) return;
    clip.text = ed.value;
    if (clip.kind === 'act' && wordCount(clip.text)) { clip.kind = 'say'; $('.lane-note', el).textContent = '💬 Line'; $('.clip-voice', el).hidden = false; $('.clip-cap', el).hidden = false; } // words: it is a line now
    save();
    clearTimeout(cardT); setCardT(setTimeout(renderComposer, 250));
    clearTimeout(barsT); barsT = setTimeout(() => { if (laneEds.includes(x)) renderTimeline(); }, 400); // its bar follows the words
  });
  for (const ev of ['focusin', 'pointerdown', 'keydown']) el.addEventListener(ev, () => { if (activeLane !== x) activateLane(x); });
  const offAc = attachAutocomplete(ed.el, ed.autocomplete, { voiceOnly: voice });
  x.dispose = () => { clearTimeout(barsT); offAc(); ed.destroy(); pel.remove(); };
  laneEds.push(x);
  box.appendChild(el);
  activateLane(x);
}

