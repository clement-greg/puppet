// The timeline's rows and grid: property rows (stopwatch, readout, keyframes), clips, keyframe diamonds, and copying and pasting keyframes.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { EASES, XPROPS, isNarrator, onType, propOn } from '../shared/catalog.mjs';
import { is3dKind } from './space3d.mjs';
import { $, $$, uid } from './util.mjs';
import { clipSecs } from './composition.mjs';
import { EASE_LABEL, FX_GROUPS, PROPS, PROP_LABEL, anchorOf, basicProps, props3d, transformProps, cleanVal, fxProps, isAnimated, isNested, keyVal, keysOf, ptCount, roundTo, scaleSplit } from './animation.mjs';
import { dock, laneEds, pen, scene } from './state.mjs';
import { menuAt, ui } from './lightbox.mjs';
import { clipCaptionChoices, clipCaptionNote, setClipCaption } from './captions.mjs';
import { save } from './shows.mjs';
import { running, typing } from './playback.mjs';
import { TL_NAME_W, TL_RULER, canEdit, clipPlays, editorFlush, fmtT, grab, layerOf, playT, puppetColour, r1, renderTimeline, tl } from './timeline.mjs';
import {
  valueAt,
} from '../app.js';
import { renderArtProps } from './svg-import.mjs';
import { rememberPenStyle } from './pen.mjs';
import { deleteKeys, isDefault, jumpKey, keyAt, propChanged, putKey, resetProp, saveSoon, selectedKeys, setProp, showLayerNow, toggleAnimated, toggleKeyHere } from './property-edit.mjs';
import { drawArtSel, setAnchor, showArt } from './svg-filters.mjs';
import { voiceName } from './voices.mjs';
import { clean, renderComposer, toast } from './scenes-panel.mjs';
import { renderDetail, selectLayer } from './timeline-select.mjs';

// ---- the property rows: stopwatch, readout, keyframes ----
export const propViews = new Set(); // every property control on screen (the timeline's rows and the Script panel's), kept in step by syncProps
export function syncProps() { for (const v of propViews) { if (!v.el.isConnected) propViews.delete(v); else v.sync(); } }
const toUI = (prop, v) => (Array.isArray(v) ? [`${ptCount(v)} points`] : typeof v === 'string' ? [v] : prop === 'pos' ? [v.x * 100, v.y * 100] : prop === 'scale' ? [v * 100] : [v]);
const fromUI = (prop, n) => (typeof n[0] === 'string' ? n[0] : prop === 'pos' ? { x: n[0] / 100, y: n[1] / 100 } : prop === 'scale' ? n[0] / 100 : n[0]);
const PROP_UNIT = { pos: '%', scale: '%', rot: '°', opacity: '%' };
const PROP_HELP = {
  pos: 'Where its anchor point is (its middle, unless you move the anchor), as a percentage of the stage: X from the left edge (0) to the right (100), Y from the top (0) to the bottom (100)',
  scale: 'How big it is: a puppet, a percentage of its normal size; a piece of art, a percentage of the stage width',
  rot: 'Turn in degrees, clockwise. It turns about its anchor point (its middle, unless you move it); 360 is a full turn',
  opacity: 'How see-through: 100 is solid, 0 invisible. It works with [show] / [hide], the fades and the In / Out transitions under Effects',
};
/**
 * The controls of one property of a layer, as a list of elements: the stopwatch (on: it is animated), its name, its value at the playhead (type to
 * change it), ◀ ◆ ▶ (previous key, key here, next key), and with reset: ↺. The same in the timeline and in the Script panel.
 */
export function propControl(L, prop, { reset = false, label: shown } = {}) {
  const it = L.item, def = XPROPS[prop], isCol = def?.type === 'color', n = prop === 'pos' ? 2 : def?.type === 'pts' ? 0 : 1;
  if (def?.type === 'pts') reset = false;
  const mk = (tag, cls, text, title = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text, title, ...(tag === 'button' ? { type: 'button' } : {}) });
  const watch = mk('button', 'pk-watch', '⏱', `Stopwatch: animate ${PROP_LABEL[prop].toLowerCase()}. On, changing the value at a time sets a keyframe there; off, the value is the same all through the scene`);
  const sub = !shown && def?.sub; // (a 3D axis: indented under Position or Rotation, named by its axis alone)
  const label = mk('span', 'pk-label' + (sub ? ' pk-sub' : ''), shown || sub || (prop === 'scale' && scaleSplit(it) ? 'Scale X' : PROP_LABEL[prop]), sub ? `${PROP_LABEL[prop]}: ${PROP_HELP[prop]}` : PROP_HELP[prop]);
  const vals = mk('span', 'pk-vals'), inputs = [];
  for (let i = 0; i < n; i++) {
    if (n > 1) vals.appendChild(mk('span', 'pk-xy', 'XY'[i]));
    const inp = Object.assign(document.createElement('input'), isCol ? { type: 'color', className: 'pk-colour', title: PROP_HELP[prop] } : { type: 'number', step: def?.step ?? (prop === 'rot' ? 1 : prop === 'pos' ? 0.5 : 1), title: PROP_HELP[prop] });
    inputs.push(inp); vals.appendChild(inp);
  }
  vals.appendChild(mk('span', 'pk-unit', PROP_UNIT[prop]));
  const count = def?.type === 'pts' ? vals.insertBefore(mk('span', 'pk-count', ''), vals.firstChild) : null;
  if (prop === 'scale') { // 🔗: Scale X and Y together, or apart (Scale Y gets a row of its own)
    const split = scaleSplit(it), link = mk('button', 'pk-link' + (split ? ' off' : ''), '🔗', split ? 'Scale X and Y are apart: click to link them again (Scale Y then follows Scale X, and its keyframes go)' : 'Scale X and Y are linked: click to set them apart, to stretch it or flip it along one axis');
    link.onclick = () => toggleScaleLink(L);
    vals.appendChild(link);
  }
  const nav = mk('span', 'pk-nav'), prev = mk('button', 'pk-prev', '◀', 'Previous keyframe'), add = mk('button', 'pk-add', '◆', 'Add a keyframe at the playhead (with the value it has now); on a keyframe, takes it out'), next = mk('button', 'pk-next', '▶', 'Next keyframe');
  nav.append(prev, add, next);
  const rst = reset ? mk('button', 'pk-reset', '↺', `Reset ${PROP_LABEL[prop].toLowerCase()}`) : null;
  const sync = () => {
    const t = playT(), v = toUI(prop, valueAt(L, prop, t)), anim = isAnimated(it, prop), ks = keysOf(it, prop), lock = !canEdit(L);
    if (count) count.textContent = v[0];
    inputs.forEach((inp, i) => { if (document.activeElement !== inp || isCol) inp.value = isCol ? v[i] : +v[i].toFixed(def?.step < 1 ? 1 : 1); inp.disabled = lock; });
    watch.classList.toggle('on', anim); watch.disabled = add.disabled = lock;
    add.classList.toggle('on', !!keyAt(it, prop, t));
    prev.disabled = !ks.some((k) => k.t < t - 0.005); next.disabled = !ks.some((k) => k.t > t + 0.005);
    if (rst) { rst.style.visibility = isDefault(L, prop) ? 'hidden' : ''; rst.disabled = lock; } // (hidden, it keeps its place, so the rows line up)
  };
  watch.onclick = () => toggleAnimated(L, prop);
  add.onclick = () => toggleKeyHere(L, prop);
  prev.onclick = () => jumpKey(L, prop, -1); next.onclick = () => jumpKey(L, prop, 1);
  if (rst) rst.onclick = () => resetProp(L, prop);
  const step = +inputs[0]?.step || 1, places = (String(step).split('.')[1] || '').length + 1;
  const rnd = (x) => +x.toFixed(places);
  const nudgeBy = (e) => step * (e.shiftKey ? 10 : e.altKey || e.metaKey || e.ctrlKey ? 0.1 : 1); // Shift: ×10, Alt / ⌘: ×0.1
  /** Set the value with input i at v (the others as they show). A new keyframe redraws the timeline, and with it this
   *  box: the focus goes to the box that takes its place, so the arrow keys keep working on it (not on the layer). */
  const commit = (i, v, nums = inputs.map((x) => parseFloat(x.value))) => {
    nums = [...nums]; nums[i] = rnd(v);
    if (!nums.every(Number.isFinite)) { sync(); return; }
    const inp = inputs[i], had = document.activeElement === inp, where = inp.closest('.tl-prop') ? 'tl' : 'panel';
    inp.value = nums[i];
    setProp(L, prop, fromUI(prop, nums));
    if (had && !inp.isConnected) {
      const twin = [...document.querySelectorAll(`input[data-pk="${CSS.escape(`${L.key}|${prop}|${i}`)}"]`)].find((x) => (x.closest('.tl-prop') ? 'tl' : 'panel') === where);
      twin?.focus();
    }
  };
  inputs.forEach((inp, i) => {
    if (isCol) { inp.oninput = inp.onchange = () => setProp(L, prop, inp.value); return; }
    inp.dataset.pk = `${L.key}|${prop}|${i}`;
    inp.onchange = () => commit(i, parseFloat(inp.value));
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') inp.blur();
      else if (e.key === 'Escape') { e.stopPropagation(); sync(); inp.blur(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { // (ours, not the browser's: the step, ×10 with Shift, and never the layer's nudge)
        e.preventDefault(); e.stopPropagation();
        const v = parseFloat(inp.value);
        if (Number.isFinite(v)) commit(i, v + (e.key === 'ArrowUp' ? 1 : -1) * nudgeBy(e));
      }
    };
    // Drag across the box to scrub its value, as in After Effects: right is up, left is down (Shift ×10, Alt ×0.1). A click without a drag types in it.
    inp.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || inp.disabled || document.activeElement === inp) return; // (in the box already: select text as usual)
      e.preventDefault();
      const x0 = e.clientX, start = inputs.map((x) => parseFloat(x.value)), v0 = start[i];
      let moved = false, lastX = x0, v = v0;
      const move = (ev) => {
        if (!moved && Math.abs(ev.clientX - x0) < 3) return;
        if (!moved) { moved = true; document.body.classList.add('pk-scrubbing'); }
        v += (ev.clientX - lastX) * nudgeBy(ev); lastX = ev.clientX;
        if (Number.isFinite(v)) commit(i, v, start);
      };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
        document.body.classList.remove('pk-scrubbing');
        if (!moved) { inp.focus(); inp.select(); }
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    });
  });
  propViews.add({ el: watch, sync });
  sync();
  return [watch, label, vals, nav, ...(rst ? [rst] : [])];
}
/** The Properties block of the Script panel: the four properties of a layer, and what is the same for puppets and art. */
export function propsBlock(L) {
  const box = document.createElement('div');
  box.className = 'props';
  const kind3 = L.kind === 'art' && is3dKind(L.art);
  if (!kind3) box.appendChild(switch3dRow(L));
  for (const prop of transformProps(L)) { const row = document.createElement('div'); row.className = 'prop-row'; row.append(...propControl(L, prop, { reset: true })); box.appendChild(row); }
  if (!kind3) box.appendChild(anchorRow(L)); // (a 3D object turns about its middle; the camera and lights have no box)
  return box;
}
/** The 3D switch (After Effects' 3D Layer switch): a puppet or a piece of 2D art in 3D space, seen through the scene's camera and lit by its lights,
 *  with Position Z and X and Y rotation. Off, it is flat on the stage again (its 3D values are kept, for when it is switched on again). */
function switch3dRow(L) {
  const mk = (tag, cls, text, title = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text, title });
  const help = '3D layer: put it in 3D space, like After Effects\' 3D switch. It gets Position Z and X and Y rotation, the scene\'s camera sees it from where it is, its lights light it, and it is sorted by distance with other 3D layers next to it in the layer order';
  const row = mk('div', 'prop-row switch3d-row'), pad = mk('span', 'pk-watch', ''), label = mk('span', 'pk-label', '3D layer', help), vals = mk('span', 'pk-vals');
  pad.style.visibility = 'hidden';
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', title: help });
  const sync = () => { box.checked = !!L.item.is3d; box.disabled = !canEdit(L); };
  box.onchange = () => {
    if (!canEdit(L)) return sync();
    if (box.checked) L.item.is3d = true; else delete L.item.is3d;
    if (scene) showArt(scene);
    propChanged(L, { keys: true }); renderDetail();
  };
  vals.append(box, mk('span', 'pk-unit', 'in the camera\'s space'));
  row.append(pad, label, vals);
  propViews.add({ el: row, sync });
  sync();
  return row;
}
/** The Anchor row: the point of the layer it turns and scales about, and that its position puts on the stage. Nine quick points, or X and Y as
 *  percentages of its box (outside 0 to 100 is outside it). Changing it leaves the layer where it is. Not keyframed. */
function anchorRow(L) {
  const help = 'Anchor point: the point it turns, scales and flips about, and that its position puts on the stage. X and Y are percentages of its box (0, 0 the top left; 50, 50 the middle). Changing it leaves it where it is. On the stage, drag the ⊕ in the outline';
  const mk = (tag, cls, text, title = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text, title, ...(tag === 'button' ? { type: 'button' } : {}) });
  const row = mk('div', 'prop-row anchor-row'), pad = mk('span', 'pk-watch', ''), label = mk('span', 'pk-label', 'Anchor', help), vals = mk('span', 'pk-vals'), grid = mk('span', 'anchor-grid');
  pad.style.visibility = 'hidden';
  const spots = [];
  for (const y of [0, 0.5, 1]) for (const x of [0, 0.5, 1]) {
    const b = mk('button', '', '', `Anchor at the ${{ 0: 'top', 0.5: 'middle', 1: 'bottom' }[y]}${x === 0.5 ? '' : x === 0 ? ' left' : ' right'}`);
    b.onclick = () => { setAnchor(L, { x, y }); sync(); };
    spots.push({ b, x, y }); grid.appendChild(b);
  }
  const inputs = [0, 1].map((i) => {
    const inp = Object.assign(document.createElement('input'), { type: 'number', step: 1, title: help });
    inp.onchange = () => { const n = parseFloat(inp.value); if (!Number.isFinite(n)) return sync(); const A = anchorOf(L.item); setAnchor(L, i ? { x: A.x, y: n / 100 } : { x: n / 100, y: A.y }); sync(); };
    return inp;
  });
  vals.append(grid, mk('span', 'pk-xy', 'X'), inputs[0], mk('span', 'pk-xy', 'Y'), inputs[1], mk('span', 'pk-unit', '%'));
  const rst = mk('button', 'pk-reset', '↺', 'Anchor in the middle again');
  rst.onclick = () => { setAnchor(L, { x: 0.5, y: 0.5 }); sync(); };
  const sync = () => {
    const A = anchorOf(L.item), lock = !canEdit(L);
    inputs.forEach((inp, i) => { if (document.activeElement !== inp) inp.value = +((i ? A.y : A.x) * 100).toFixed(1); inp.disabled = lock; });
    for (const o of spots) { o.b.classList.toggle('on', Math.abs(o.x - A.x) < 1e-4 && Math.abs(o.y - A.y) < 1e-4); o.b.disabled = lock; }
    rst.hidden = !L.item.anchor; rst.disabled = lock;
  };
  row.append(pad, label, vals, rst);
  propViews.add({ el: row, sync });
  sync();
  return row;
}
/** Link Scale X and Y (Y follows X; its value and keyframes go), or set them apart (Y starts where X is at the playhead). */
async function toggleScaleLink(L) {
  if (!canEdit(L) || !scene) return;
  const it = L.item;
  if (scaleSplit(it)) {
    const n = keysOf(it, 'scaleY').length;
    if (n && !(await ui.confirm(`Linking takes out the ${n} Scale Y keyframe${n > 1 ? 's' : ''}: Y follows Scale X again.`, { title: 'Link Scale X and Y', ok: 'Link' }))) return;
    delete it.scaleY;
    if (it.anim) { delete it.anim.scaleY; if (!Object.keys(it.anim).length) delete it.anim; }
    for (const [k, o] of tl.keys) if (o.L.item === it && o.prop === 'scaleY') tl.keys.delete(k);
  } else it.scaleY = roundTo(valueAt(L, 'scale', tl.t) * 100, 2);
  propChanged(L, { keys: true });
  if (L.kind === 'art') renderArtProps(); else renderDetail();
}


// ---- clips on the time grid: a puppet's lines and actions ----
const CLIP_ROWS = ['say', 'act'];
/** The clip rows under a puppet's layer: a narrator only talks. */
export const clipRows = (L) => (isNarrator(L.cast) ? ['say'] : CLIP_ROWS);
/** The time under the pointer in a track. */
export const timeAtX = (e, tr) => Math.max(0, Math.min(tl.cur.view, r1((e.clientX - tr.getBoundingClientRect().left) / tl.cur.pps)));
/** What a clip shows on its bar: a line's words, or the actions. */
export const clipLabel = (c) => (c.kind === 'act' ? [...c.text.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1].trim()).join(' › ') : clean(c.text)) || '(empty)';
const clipLane = (c) => scene?.lanes?.find((l) => l.clips?.includes(c)) || null;
/** Draw a puppet's lines (or actions) into its row: each at its time, as long as it runs; red where it is cut off. */
export function drawClips(tr, L, kind) {
  tr.querySelectorAll('.tl-clip, .tl-clip-over').forEach((n) => n.remove());
  const { end, pps } = tl.cur, lane = L.item, to = lane.out > 0 ? Math.min(+lane.out, end) : end;
  const clips = (lane.clips || []).filter((c) => c.kind === kind);
  clips.forEach((c, i) => {
    const [secs, est] = clipSecs(c), plays = clipPlays(lane, c) && c.t < end;
    let stop = to, why = lane.out > 0 && lane.out < end ? `${L.cast.name} leaves` : 'the scene ends';
    const nx = kind === 'say' && clips.slice(i + 1).find((o) => o.text.trim());
    if (nx && nx.t < stop) { stop = nx.t; why = 'the next line starts'; }
    const d = document.createElement('div');
    d.className = `tl-clip ${kind}` + (est ? ' est' : '') + (plays ? '' : ' off') + (tl.clip === c ? ' sel' : '');
    d._c = c;
    d.style.left = c.t * pps + 'px'; d.style.width = Math.max(10, secs * pps) + 'px';
    d.style.setProperty('--bar', puppetColour(L.cast));
    d.appendChild(Object.assign(document.createElement('span'), { className: 'tl-clip-label', textContent: (c.voice ? '🎙 ' : '') + clipLabel(c) }));
    let tip = `${kind === 'say' ? 'Line' : 'Actions'} at ${fmtT(c.t)}: ${clipLabel(c)}${c.voice ? `\nVoice: ${voiceName(c.voice, true)} (its own; ${L.cast.name}'s is ${voiceName(L.cast.voice?.elevenVoice) || 'the default'})` : ''}${clipCaptionNote(c) ? `\nCaption: ${clipCaptionNote(c)} (its own)` : ''}\nRuns ${secs.toFixed(1)} s${est ? ' (an estimate: play the scene to measure it)' : ' (measured the last time it played)'}`;
    if (!plays && c.text.trim()) tip += `\n${L.cast.name} isn't in the scene then, so it won't play`;
    else if (plays && c.t + secs > stop + 0.05) {
      const over = document.createElement('i');
      over.className = 'tl-clip-over';
      over.style.left = stop * pps + 'px'; over.style.width = (c.t + secs - stop) * pps + 'px';
      over.title = `${(c.t + secs - stop).toFixed(1)} s of it is cut off: ${why}`;
      tr.appendChild(over);
      tip += `\n${(c.t + secs - stop).toFixed(1)} s of it is cut off: ${why}`;
    }
    d.title = tip + '\nClick to edit it in the Script panel, drag to move it, right-click for more, Delete removes it';
    d.addEventListener('pointerdown', (e) => clipDown(e, L, c, d));
    d.addEventListener('dblclick', (e) => { e.stopPropagation(); focusClipEditor(); });
    d.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); selectClip(L, c); clipMenu(d, L, c); });
    tr.appendChild(d);
  });
}
function refreshClipSel() { for (const d of $$('#tl-grid .tl-clip')) d.classList.toggle('sel', d._c === tl.clip); }
/** Select a clip (null: none): its text opens in the Script panel. A clip left empty is taken out when it is no longer selected. */
export function selectClip(L, c) {
  if (L && tl.sel !== L.key) selectLayer(L.key);
  if (tl.clip === (c || null)) return;
  editorFlush();
  const prev = tl.clip;
  tl.clip = c || null;
  if (c && L && !tl.open.has(L.key)) { tl.open.add(L.key); renderTimeline(); } // (its rows are folded away: unfold them to show it)
  if (prev && !prev.text.trim()) dropClip(prev);
  refreshClipSel();
  renderDetail();
}
/** Take an (empty) clip out quietly. */
export function dropClip(c) {
  const lane = clipLane(c);
  if (!lane) return;
  lane.clips = lane.clips.filter((x) => x !== c);
  $$('#tl-grid .tl-clip').find((d) => d._c === c)?.remove();
  save();
}
/** A new line or actions for a puppet at time t (text: what is in it), selected, with its text ready to type. */
export function addClip(L, kind, t, text = '') {
  if (!canEdit(L)) return;
  if (kind === 'act' && isNarrator(L.cast)) { toast(`${L.cast.name} is only a voice: add a line instead.`); return; }
  editorFlush();
  const c = { id: uid(), kind, t: Math.max(0, r1(t)), text: text ? text + ' ' : '' };
  tl.open.add(L.key);
  L.item.clips = [...(L.item.clips || []), c].sort((a, b) => a.t - b.t);
  if (text) save();
  renderTimeline();
  selectClip(L, c);
  if (text) renderComposer(); else focusClipEditor();
}
export function deleteClip(c) {
  const lane = clipLane(c), L = lane && layerOf(scene, 'p:' + lane.who);
  if (!canEdit(L)) return;
  lane.clips = lane.clips.filter((x) => x !== c);
  if (tl.clip === c) tl.clip = null;
  save(); renderTimeline(); renderDetail(); renderComposer();
}
function focusClipEditor() { dock?.front('script'); const x = laneEds.find((o) => o.clip); if (x && !x.ed.readOnly) x.ed.focus(); }
/** Pointer down on a clip: select it; dragging moves it in time (snaps to 0.1 s). */
function clipDown(e, L, c, d) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  selectClip(L, c);
  if (running || !canEdit(L)) return;
  const x0 = e.clientX, t0 = c.t, { pps, view } = tl.cur;
  let moved = false;
  grab(d, e);
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientX - x0) < 3) return;
    moved = true;
    c.t = Math.max(0, Math.min(view, r1(t0 + (ev.clientX - x0) / pps)));
    d.style.left = c.t * pps + 'px'; d.classList.add('dragging');
    const f = $('#clip-t'); if (f && document.activeElement !== f) f.value = c.t;
  };
  const up = () => {
    d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', up); d.removeEventListener('pointercancel', up);
    if (!moved) return;
    L.item.clips.sort((a, b) => a.t - b.t);
    save(); renderTimeline(); renderComposer();
  };
  d.addEventListener('pointermove', move); d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
}
function clipMenu(anchor, L, c) {
  const can = canEdit(L);
  menuAt(anchor, [
    { note: `${c.kind === 'say' ? 'Line' : 'Actions'} at ${fmtT(c.t)}` },
    { label: 'Edit in the Script panel', run: focusClipEditor },
    ...(can ? [
      { label: 'Move to the playhead', run: () => { c.t = r1(tl.t); L.item.clips.sort((a, b) => a.t - b.t); save(); renderTimeline(); renderDetail(); } },
      ...(c.kind === 'say' ? [{ label: 'Caption', sub: clipCaptionChoices().map((o) => ({ label: ((c.caption || '') === o.value ? '✓ ' : '\u2003') + o.label, run: () => { setClipCaption(c, o.value); save(); renderTimeline(); renderDetail(); } })) }] : []),
      { label: 'Duplicate after it', run: () => { const copy = { id: uid(), kind: c.kind, t: r1(c.t + clipSecs(c)[0] + 0.2), text: c.text, ...(c.voice ? { voice: c.voice } : {}), ...(c.caption ? { caption: c.caption } : {}) }; L.item.clips = [...L.item.clips, copy].sort((a, b) => a.t - b.t); save(); renderTimeline(); selectClip(L, copy); renderComposer(); } },
      null,
      { label: 'Delete', danger: true, run: () => deleteClip(c) },
    ] : []),
  ]);
}
/** An action dragged from the Actions panel onto a puppet's rows: onto action clip, it is added to it; elsewhere, new actions at that time. */
export function clipDropZone(tr, L) {
  const TAG = 'application/x-edgar-tag';
  tr.addEventListener('dragover', (e) => {
    if (running || !canEdit(L) || ![...e.dataTransfer.types].includes(TAG)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
    tr.classList.add('tag-drop');
  });
  tr.addEventListener('dragleave', (e) => { if (!tr.contains(e.relatedTarget)) tr.classList.remove('tag-drop'); });
  tr.addEventListener('drop', (e) => {
    tr.classList.remove('tag-drop');
    const raw = e.dataTransfer.getData(TAG);
    if (!raw || running || !canEdit(L)) return;
    e.preventDefault(); e.stopPropagation();
    const onto = e.target.closest?.('.tl-clip.act')?._c;
    if (onto) { onto.text = onto.text.trimEnd() + ' ' + raw + ' '; save(); renderTimeline(); tl.clip = null; selectClip(L, onto); renderComposer(); return; }
    addClip(L, 'act', timeAtX(e, tr), raw);
  });
}


// ---- keyframes on the time grid: diamonds, and the segments between them ----
const keyTitle = (prop, k) => `${PROP_LABEL[prop]} at ${fmtT(k.t)}: ${toUI(prop, keyVal(prop, k)).map((x) => (typeof x === 'number' ? +x.toFixed(1) : x)).join(', ')}${PROP_UNIT[prop]}\nThe change after it is ${EASE_LABEL[k.ease || 'inout'].toLowerCase()}. Click to select, drag to move it in time, Shift-click to add to the selection (or drag a box around keyframes from an empty spot), double-click or right-click for easing, Delete removes`;
/** Draw a property row's keyframes into its track. */
export function drawKeys(tr, L, prop) {
  tr.innerHTML = '';
  const { end, pps } = tl.cur, ks = keysOf(L.item, prop);
  ks.forEach((k, i) => {
    const nx = ks[i + 1];
    if (!nx) return;
    const seg = document.createElement('i');
    seg.className = 'tl-seg' + (k.ease === 'hold' ? ' hold' : '') + (k.t >= end ? ' beyond' : '');
    seg._a = k; seg._b = nx;
    seg.style.left = k.t * pps + 'px'; seg.style.width = Math.max(0, nx.t - k.t) * pps + 'px';
    tr.appendChild(seg);
  });
  for (const k of ks) {
    const d = document.createElement('i');
    d.className = `tl-key e-${k.ease || 'inout'}` + (k.t > end + 1e-6 ? ' beyond' : '');
    d._k = k; d._L = L; d._prop = prop; d.title = keyTitle(prop, k) + (k.t > end + 1e-6 ? '\nAfter the end of the scene: it will not play' : '');
    d.style.left = k.t * pps + 'px';
    d.addEventListener('pointerdown', (e) => keyDown(e, L, prop, k));
    d.addEventListener('dblclick', (e) => { e.stopPropagation(); if (!tl.keys.has(k)) selectKey(L, prop, k, false); easeMenu(d); });
    d.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); if (!tl.keys.has(k)) selectKey(L, prop, k, false); easeMenu(d); });
    tr.appendChild(d);
  }
  refreshKeySel(tr);
}
/** Show which keyframes are selected (and light the segments between two selected ones). */
export function refreshKeySel(root = $('#tl-grid')) {
  for (const d of root.querySelectorAll('.tl-key')) d.classList.toggle('sel', tl.keys.has(d._k));
  for (const g of root.querySelectorAll('.tl-seg')) g.classList.toggle('sel', tl.keys.has(g._a) && tl.keys.has(g._b));
}
function selectKey(L, prop, k, add) {
  if (tl.sel !== L.key) selectLayer(L.key);
  if (add) { if (tl.keys.has(k)) tl.keys.delete(k); else tl.keys.set(k, { L, prop }); } else { tl.keys.clear(); tl.keys.set(k, { L, prop }); }
  refreshKeySel();
}
/** Pointer down on the empty part of a property row: drag a box over the time grid to select the keyframes in it (across rows and layers; Shift or ⌘
 * adds to the selection). A click without a drag selects the row's layer and drops the selected keyframes. */
export function marquee(e, tr, L) {
  if (e.button !== 0 || e.target !== tr) return;
  e.preventDefault();
  const grid = $('#tl-grid'), scroll = $('#tl-scroll'), add = e.shiftKey || e.metaKey || e.ctrlKey;
  const base = add ? new Map(tl.keys) : new Map(), x0 = e.clientX, y0 = e.clientY;
  const g0 = grid.getBoundingClientRect(), sx0 = x0 - g0.left, sy0 = y0 - g0.top; // the start, in the grid's own coordinates (it scrolls)
  let box = null, last = null;
  const update = (ev) => {
    const g = grid.getBoundingClientRect();
    const x1 = Math.max(TL_NAME_W, Math.min(g.width, ev.clientX - g.left)), y1 = Math.max(TL_RULER, Math.min(g.height, ev.clientY - g.top));
    const l = Math.min(sx0, x1), t = Math.min(sy0, y1), w = Math.abs(x1 - sx0), h = Math.abs(y1 - sy0);
    Object.assign(box.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px' });
    tl.keys.clear(); for (const [k, o] of base) tl.keys.set(k, o);
    for (const d of grid.querySelectorAll('.tl-key')) {
      const r = d.getBoundingClientRect(), cx = r.left + r.width / 2 - g.left, cy = r.top + r.height / 2 - g.top;
      if (cx < l - 4 || cx > l + w + 4 || cy < t - 4 || cy > t + h + 4) continue;
      if (add && base.has(d._k)) tl.keys.delete(d._k); else tl.keys.set(d._k, { L: d._L, prop: d._prop });
    }
    refreshKeySel();
  };
  const move = (ev) => {
    last = ev;
    if (!box) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      box = document.createElement('div'); box.className = 'tl-marquee'; grid.appendChild(box);
    }
    // near an edge of the scrolling area, it scrolls
    const r = scroll.getBoundingClientRect(), edge = 24;
    const dx = ev.clientX < r.left + TL_NAME_W + edge ? -12 : ev.clientX > r.right - edge ? 12 : 0, dy = ev.clientY < r.top + TL_RULER + edge ? -12 : ev.clientY > r.bottom - edge ? 12 : 0;
    if (dx || dy) { scroll.scrollLeft += dx; scroll.scrollTop += dy; }
    update(ev);
  };
  const onScroll = () => { if (box && last) update(last); };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); scroll.removeEventListener('scroll', onScroll);
    if (box) { box.remove(); const first = selectedKeys()[0]; if (first && !selectedKeys().some((o) => o.L.key === tl.sel)) { const keep = [...tl.keys]; selectLayer(first.L.key); for (const [k, o] of keep) tl.keys.set(k, o); } refreshKeySel(); return; } // (changing layers drops the selected keys: keep them)
    selectLayer(L.key); if (!add) tl.keys.clear(); refreshKeySel(); // just a click
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); scroll.addEventListener('scroll', onScroll);
}
/** Pointer down on a diamond: select it; dragging moves the selected keys in time (snaps to 0.1 s, stays between the keys that don't move and inside the run). */
function keyDown(e, L, prop, k) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  if (!tl.keys.has(k) || e.shiftKey) selectKey(L, prop, k, e.shiftKey); else if (tl.sel !== L.key) selectLayer(L.key);
  if (running || !canEdit(L)) return;
  const { end, pps } = tl.cur, x0 = e.clientX, moving = selectedKeys().filter((o) => canEdit(o.L)).map((o) => {
    const arr = keysOf(o.L.item, o.prop), i = arr.indexOf(o.k), pv = arr[i - 1], nx = arr[i + 1];
    return { ...o, t0: o.k.t, lo: pv && !tl.keys.has(pv) ? pv.t + 0.1 : 0, hi: nx && !tl.keys.has(nx) ? nx.t - 0.1 : Math.max(end, o.k.t) };
  });
  const anchor = moving.find((o) => o.k === k);
  if (!anchor) return;
  const lo = Math.max(...moving.map((o) => o.lo - o.t0)), hi = Math.min(...moving.map((o) => o.hi - o.t0));
  let moved = false;
  const move = (ev) => {
    if (Math.abs(ev.clientX - x0) < 3 && !moved) return;
    let dt = r1(anchor.t0 + (ev.clientX - x0) / pps) - anchor.t0;
    dt = lo <= hi ? Math.max(lo, Math.min(hi, dt)) : 0;
    moved = true;
    for (const o of moving) o.k.t = roundTo(o.t0 + dt, 3);
    for (const o of moving) { const tr = $(`#tl-grid .tl-ptrack[data-key="${o.L.key}"][data-prop="${o.prop}"]`); if (tr) drawKeys(tr, o.L, o.prop); }
    for (const L2 of new Set(moving.map((o) => o.L))) showLayerNow(L2);
    drawArtSel(); syncProps();
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    if (moved) { saveSoon(); renderTimeline(); }
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
/** The easing of the selected keyframes (the change that starts at each), or take them out. */
function easeMenu(anchor) {
  const sel = selectedKeys().filter((o) => canEdit(o.L));
  if (!sel.length) return;
  const same = sel.every((o) => (o.k.ease || 'inout') === (sel[0].k.ease || 'inout')) ? sel[0].k.ease || 'inout' : null;
  menuAt(anchor, [
    { note: `${sel.length > 1 ? sel.length + ' keyframes' : 'Keyframe'}: how it changes after ${sel.length > 1 ? 'each' : 'it'}` },
    ...Object.keys(EASES).map((id) => ({ label: EASE_LABEL[id], current: id === same, run: () => { for (const o of sel) o.k.ease = id; saveSoon(); renderTimeline(); } })),
    null,
    { label: `Copy${sel.length > 1 ? ` ${sel.length} keyframes` : ''}  (⌘C)`, run: () => copyKeys() },
    { label: 'Cut  (⌘X)', run: () => copyKeys({ cut: true }) },
    ...(keyClip ? [{ label: `Paste at the playhead  (⌘V)`, run: () => pasteKeys() }] : []),
    null,
    { label: sel.length > 1 ? 'Delete keyframes' : 'Delete keyframe', danger: true, run: () => deleteKeys(sel) },
  ]);
}

// ---- copying and pasting keyframes: ⌘C / ⌘X the selected ones, ⌘V puts them at the playhead, keeping their timing (the earliest at the playhead) ----
// Copied from one layer, they go onto the selected layer (any layer, in any scene: the properties it has; a Path shape onto another line too).
// Copied from several, each goes back onto its own layer, where the scene has it. A keyframe already at a pasted time is replaced.
let keyClip = null; // { from: [layer keys], items: [{ layer, prop, dt, val, ease }] }
function copyKeys({ cut = false } = {}) {
  const sel = selectedKeys();
  if (!sel.length) return false;
  const t0 = Math.min(...sel.map((o) => o.k.t));
  keyClip = { from: [...new Set(sel.map((o) => o.L.key))], items: sel.map((o) => ({ layer: o.L.key, prop: o.prop, dt: roundTo(o.k.t - t0, 3), val: structuredClone(keyVal(o.prop, o.k)), ease: o.k.ease || 'inout' })) };
  if (cut) deleteKeys(sel.filter((o) => canEdit(o.L)));
  toast(`${cut ? 'Cut' : 'Copied'} ${sel.length} keyframe${sel.length > 1 ? 's' : ''}. Move the playhead (and select a layer) and press ⌘V to paste.`);
  return true;
}
/** Can a layer have this property keyframed? */
const takesProp = (L, prop) => !isNarrator(L.cast) && (PROPS.includes(prop) || prop === 'scaleY' || (XPROPS[prop] && (XPROPS[prop].fx || (XPROPS[prop].l3 && props3d(L).includes(prop)) || (L.kind === 'art' && !XPROPS[prop].l3 && propOn(XPROPS[prop], L.art)))));
function pasteKeys() {
  if (!keyClip || !scene) return false;
  const one = keyClip.from.length === 1, target = one ? (tl.sel && layerOf(scene, tl.sel)) : null;
  if (one && !target) { toast('Select a layer to paste the keyframes onto.'); return true; }
  const pasted = new Map(), skipped = new Set();
  tl.keys.clear();
  for (const it of keyClip.items) {
    const L = one ? target : layerOf(scene, it.layer);
    if (!L || !canEdit(L)) continue;
    if (!takesProp(L, it.prop) || (it.prop === 'pts' && isNested(it.val) !== (L.art?.type === 'vector'))) { skipped.add(PROP_LABEL[it.prop]); continue; }
    const k = putKey(L, it.prop, tl.t + it.dt, cleanVal(L, it.prop, it.val));
    k.ease = it.ease;
    tl.keys.set(k, { L, prop: it.prop });
    pasted.set(L.key, L);
    tl.open.add(L.key);
  }
  for (const L of pasted.values()) { showLayerNow(L); if (L.kind === 'art' && L.art.type === 'path') rememberPenStyle(L.art); }
  drawArtSel(); syncProps(); renderTimeline(); saveSoon();
  renderDetail(); // (a pasted effect or a newly animated property shows in its Properties)
  const n = tl.keys.size;
  toast(n ? `Pasted ${n} keyframe${n > 1 ? 's' : ''} at ${fmtT(tl.t)}${skipped.size ? ` (not ${[...skipped].join(', ').toLowerCase()}: this layer doesn't have ${skipped.size > 1 ? 'them' : 'it'})` : ''}.`
    : skipped.size ? `This layer doesn't have ${[...skipped].join(', ').toLowerCase()}.` : 'Nothing pasted: those layers aren\'t in this scene.');
  return true;
}


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupTimelineGrid1() {
  for (const [k, d] of Object.entries(XPROPS)) { PROP_LABEL[k] = (d.fx && fxProps(d.fx).length > 1 ? FX_GROUPS.find(([g]) => g === d.fx)[1] + ' ' + d.label.toLowerCase() : d.label); PROP_UNIT[k] = d.unit || ''; PROP_HELP[k] = d.help; }
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupTimelineGrid2() {
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || running || typing(e) || pen) return;
    if (!window.getSelection()?.isCollapsed) return; // (text selected on the page: the browser copies that)
    const key = e.key.toLowerCase();
    if ((key === 'c' || key === 'x') && tl.keys.size) { if (copyKeys({ cut: key === 'x' })) e.preventDefault(); }
    else if (key === 'v' && keyClip) { if (pasteKeys()) e.preventDefault(); }
  });
}
