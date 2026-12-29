// The scene editor: the timeline (the scene explorer, one bar per layer) and the details of the selected layer.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { createActionPalette } from '../script-editor.js';
import { EASES, SPROPS, STAGE_EVENTS, STAGE_SPOTS, TRANSITIONS, XPROPS, isNarrator } from '../shared/catalog.mjs';
import { $, $$, colour, uid } from './util.mjs';
import { clipSecs } from './composition.mjs';
import { EASE_LABEL, LOOK_FADE, cleanLookAnim, cleanLookTimes, cleanStops, eventsEnd, hasAnim, lookAnimEnd, lookKeys, lookSpan, lookTimesEnd, rowProps, sampleKeys, sceneEvents, sceneStops, transEnd } from './animation.mjs';
import { nestLen, nestScene, openNested, precompose } from './nested.mjs';
import { growsIn, madeKind, pathSvg, shapeSvg, vectorSvg } from './draw.mjs';
import { activeLane, comp, laneEds, scene, selectedTrack, setActiveLane, setSelectedTrack, soundFiles } from './state.mjs';
import { ACTION, SPOT_ARROWS } from './actions.mjs';
import { remember, settings } from './store.mjs';
import { menuAt } from './lightbox.mjs';
import { save } from './shows.mjs';
import { actors } from './stage.mjs';
import { audio, keyLabel, running, sceneTok } from './playback.mjs';
import { openEffectExplorer } from './effect-explorer.mjs';
import { evDrag, stageEventsChanged } from './stage-events.mjs';
import { selectFx } from './effects-panel.mjs';
import { STAGE_FX_GROUPS, STAGE_FX_HELP, applyStageFx, fxControl, renderStageFx, stageFxOn, stageFxProps, stageFxReady, sval } from './stage-looks.mjs';
import { editPoints, shapesFromVector } from './svg-import.mjs';
import { KEY_EPS, matchPrevScene, prevSceneLayer, propChanged } from './property-edit.mjs';
import { drawArtSel, showArt } from './svg-filters.mjs';
import { artFile, artName, sceneLayers } from './art.mjs';
import { renderTrackEdit } from './library.mjs';
import { puppetThumb } from './voices.mjs';
import { focusConfig, renderComposer, renderTracks, toast } from './scenes-panel.mjs';
import { applyPresence, removeLayer, renderSceneHead } from './layers.mjs';
import { hideMany, isPicked, layerMarquee, lockMany, manyBarDrag, multiLayers, multiMenu, pickLayer, pruneMulti, renameLayer, renderDetail, selectLayer } from './timeline-select.mjs';
import { addClip, clipDropZone, clipRows, drawClips, drawKeys, marquee, propControl, propViews, refreshKeySel, selectClip, syncProps, timeAtX } from './timeline-grid.mjs';
import { is3dKind } from './space3d.mjs';
import { maskedBy, masksIn, releaseMask } from './masks.mjs';
import { startAt, stopAt } from './track-time.mjs';
import { hasTextFx, textFxEnd } from '../shared/text-effects.mjs';

// ---- scene editor: a timeline (the scene explorer, one bar per layer) and the details of the selected layer ----
export const sceneIndex = () => Math.max(0, comp.scenes.indexOf(scene));
export const castOf = (id) => comp.cast.find((c) => c.id === id);
export const unfollowAll = () => laneEds.forEach((x) => x.ed.unfollow());
export const palette = createActionPalette($('#palette'), {
  catalog: ACTION,
  groups: ACTION.paletteGroups,
  spots: STAGE_SPOTS,
  spotIcons: SPOT_ARROWS,
  initial: settings.palette || { tab: 'gesture' },
  onState: (st) => remember('palette', { tab: st.tab, spot: st.spot }),
  onInsert: (raw) => { // into the clip being edited; with none, a new action clip at the playhead
    const x = activeLane || laneEds[0], L = tl.sel && scene ? layerOf(scene, tl.sel) : null;
    if (x?.clip) { if (!canEdit(L)) return; x.ed.focus(); x.ed.insertTag(raw); return; }
    if (L?.kind === 'puppet') addClip(L, 'act', tl.t, raw);
  },
  onPreview: (raw) => { // try it on the selected puppet, on the preview; nothing is saved
    const a = tl.sel?.startsWith('p:') ? actors.get(tl.sel.slice(2)) : null;
    if (!a) return;
    if (sceneTok?.alive && !sceneTok.done) { toast('Stop the scene to preview an action.'); return; }
    a.puppet.act(raw);
  },
});
export function editorFlush() {
  let changed = false;
  for (const x of laneEds) if (x.clip && x.clip.text !== x.ed.value) { x.clip.text = x.ed.value; changed = true; }
  if (changed) save();
}
export function activateLane(x) {
  setActiveLane(x);
  laneEds.forEach((o) => o.el.classList.toggle('active', o === x));
}

// timeline state: t = the playhead the editor shows, now = scene time while a scene plays, pps = pixels per second (0: fit)
export const tl = { t: 0, fx: null, sel: null, clip: null, fit: 0, pps: +settings.tlZoom || 0, cur: { end: 5, view: 8, pps: 40 }, raf: 0, open: new Set(), keys: new Map(), multi: new Set(), anchor: null }; // multi: the layers selected when there are several (then sel is null); anchor: where a Shift-click selects from; open: layers unfolded to their properties; keys: the selected keyframes (key → { L, prop }); clip: the selected clip of the selected puppet
export const TL_NAME_W = 262, TL_ROW = 28, TL_PROP = 24, TL_CLIP = 26, TL_RULER = 26;
/** The time the stage and the readouts show: the playhead, or the clock of the scene that plays. */
export const playT = () => (running ? tl.live ?? 0 : tl.t);
export const r1 = (v) => Math.round(v * 10) / 10;
export const grab = (el, e) => { try { el.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ } }; // pointer events follow the pointer out of the element
export const fmtT = (t) => { const d = Math.round(Math.max(0, t) * 10); return `${Math.floor(d / 600)}:${((d % 600) / 10).toFixed(1).padStart(4, '0')}`; };
export const laneOf = (sc, castId) => sc?.lanes?.find((l) => l.who === castId);
export const spanIn = (x) => Math.max(0, +x.in || 0);
/** Its in as set: below 0 when it starts before the scene does (the part before 0 is cut off, so it is already partway through). */
export const rawIn = (x) => +x.in || 0;
const spanOut = (x, end) => (x.out > 0 ? Math.min(+x.out, end) : end);
/** Clips that play: something in them, while the puppet is in the scene (from its in, before its out). */
export const clipPlays = (l, c) => !!c.text.trim() && c.t >= spanIn(l) - 1e-6 && !(l.out > 0 && c.t >= +l.out);
/** When a puppet's last clip ends, from the clips' lengths. */
function laneEnd(l) {
  let t = spanIn(l);
  for (const c of l.clips || []) if (clipPlays(l, c)) t = Math.max(t, c.t + clipSecs(c)[0]);
  return t;
}
/** The length of a scene on Auto: the latest thing that comes or goes, or the end of the longest script. */
function autoLen(sc) {
  let t = 0;
  for (const l of sc.lanes || []) if (castOf(l.who)) t = Math.max(t, spanIn(l), +l.out || 0, l.out > 0 ? 0 : laneEnd(l));
  for (const p of sc.art || []) t = Math.max(t, spanIn(p), +p.out || 0);
  return r1(t);
}
/** When everything in a scene that plays out by itself has finished: In transitions, a chart growing in, the last keyframe. An Auto scene
 *  waits for these, or it would end (and its frames stop) at once when nothing is said, leaving a chart flat and a text mid-entrance. */
export function settleEnd(sc) {
  let t = 0;
  const items = [...(sc.lanes || []).filter((l) => castOf(l.who)), ...(sc.art || [])];
  for (const x of items) {
    if (x.off) continue;
    if (x.trans?.in?.dur > 0) t = Math.max(t, spanIn(x) + +x.trans.in.dur);
    for (const ks of Object.values(x.anim || {})) for (const k of ks || []) if (k.t > t) t = +k.t;
    if (growsIn(x)) t = Math.max(t, spanIn(x) + (x.build ?? 1.5));
    if (hasTextFx(x) && !x.hidden) t = Math.max(t, spanIn(x) + Math.max(...x.tfx.map(textFxEnd)));
    if (x.type === 'scene' && nestScene(x)) t = Math.max(t, spanIn(x) + nestLen(nestScene(x))); // (a scene inside it plays through)
    if (x.chart === 'gauge') for (const k of [...(x.anim?.value || []), ...(x.anim?.grow || [])]) t = Math.max(t, k.t + (x.build ?? 1.5)); // (its needle settles after the last key)
  }
  return Math.max(t, eventsEnd(sc), lookTimesEnd(sc), lookAnimEnd(sc));
}
export const runLen = (sc) => (sc.duration > 0 ? +sc.duration : Math.max(5, autoLen(sc)));
/** When a puppet goes from the stage: its lane's Out, or Infinity when that is the end of the scene (its bar reaches the END line: it stays, as one with
 *  no Out does). On Auto its own Out may be what makes the scene that long. It does go there with an Out transition, or when something comes in as it goes. */
export function leavesAt(sc, lane) {
  if (!(lane.out > 0)) return Infinity;
  const out = +lane.out, near = 0.06; // (the length on Auto is rounded to 0.1)
  if (sc.duration > 0) return out < +sc.duration ? out : Infinity;
  if (lane.trans?.out || out < Math.max(runLen(sc), settleEnd(sc)) - near) return out;
  const swap = [...(sc.lanes || []).filter((l) => castOf(l.who)), ...(sc.art || [])].some((x) => x !== lane && !x.off && spanIn(x) > out - near);
  return swap ? out : Infinity;
}

export const layerOf = (sc, key) => sceneLayers(sc).find((x) => x.key === key) || null;
/** Locked layers (item.locked, saved on the lane or the piece of art) can be selected, scrubbed and played, but nothing in the editor changes them. Every path that
 *  changes a layer asks canEdit first (and the controls are disabled in a .locked fieldset, so a new one can't forget). */
export const isLocked = (L) => !!L?.item?.locked;
export const canEdit = (L) => !running && !!L && !L.item.locked;
/** The 3D switch (After Effects' cube): a puppet or 2D art in the camera's space. Off: flat on the stage, the camera doesn't move it. */
const CUBE = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M8 1.75l5.75 3v6.5L8 14.25l-5.75-3v-6.5z"/><path d="M2.25 4.75L8 7.75l5.75-3M8 7.75v6.5"/></svg>';
export const EYE_ON = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z"/><circle cx="8" cy="8" r="2"/></svg>', EYE_OFF = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" opacity=".35"/><path d="M2 2l12 12"/></svg>';
/** A layer's visibility switch (like After Effects' eye): off, it isn't drawn at all, in the editor or the show (item.off). Its keyframes, its place in
 *  the stack and its lines are kept; a puppet that is switched off still speaks. */
function toggleOff(L) {
  if (!L || running || isNarrator(L.cast)) return;
  if (L.item.off) delete L.item.off; else L.item.off = true;
  save(); showArt(scene); renderTimeline(); drawArtSel();
}
/** A layer's right-click menu (its row in the timeline, or the layer on the stage). at: the element to show it by. */
export function layerMenu(L, at) {
  if (!L || running) return;
  const art = L.kind === 'art' ? L.art : null, svg = art && /\.svg$/i.test(art.file || '');
  menuAt(at, [
    { note: layerName(L) },
    ...(isNarrator(L.cast) ? [] : [{ label: L.item.off ? 'Show layer' : 'Hide layer', run: () => toggleOff(L) }]),
    { label: L.item.locked ? 'Unlock' : 'Lock', run: () => toggleLock(L) },
    ...(art && ['path', 'vector'].includes(art.type) ? [{ label: 'Edit points', run: () => editPoints(art.id) }] : []),
    ...(art?.type === 'scene' ? [{ label: 'Open scene', run: () => openNested(art) }] : []),
    ...(art ? [{ label: 'Move into a new scene…', run: () => precompose([L]) }] : []),
    ...(L.item.mask || maskedBy(L).length ? [{ label: 'Release clipping mask', run: () => releaseMask([L]) }] : []),
    ...(svg ? [null, { label: 'Create shapes from vector layer', run: () => shapesFromVector(art.id) }] : []),
    ...(L.kind === 'puppet' && !isNarrator(L.cast) && prevSceneLayer(L) ? [null, { label: 'Match end of previous scene', run: () => matchPrevScene(L) }] : []),
    null,
    { label: 'Take out of this scene', danger: true, run: () => removeLayer(L) },
  ]);
}
/** A menu at the pointer: a stand-in element to place it by. */
export function menuAtPointer(e, open) {
  const pin = Object.assign(document.createElement('span'), { style: `position:fixed;left:${e.clientX}px;top:${e.clientY}px;width:1px;height:1px;` });
  document.body.appendChild(pin);
  open(pin);
  setTimeout(() => pin.remove(), 0);
}
/** Switched-off puppets of a scene aren't drawn (art does it in artLook). */
export function applyOff(sc) { for (const a of actors.values()) a.wrap.classList.toggle('layer-off', !!laneOf(sc, a.cast.id)?.off); }
export function toggleLock(L) {
  if (!L || running) return;
  if (L.item.locked) delete L.item.locked; else { L.item.locked = true; for (const [k, o] of tl.keys) if (o.L.item === L.item) tl.keys.delete(k); }
  save(); renderTimeline(); renderDetail(); drawArtSel();
}
/** Lock or unlock every layer of the scene. */
export function lockAll(on) {
  if (!scene || running) return;
  for (const L of sceneLayers(scene)) if (on) { L.item.locked = true; } else delete L.item.locked;
  tl.keys.clear(); save(); renderTimeline(); renderDetail(); drawArtSel();
}
/** The selected scene's layers in the explorer: front first. */
export const tlRows = () => sceneLayers(scene).reverse();
const tlItem = (L) => L.item;
export const layerName = (L) => (L.kind === 'art' ? artName(L.art) : L.cast.name);
export const puppetColour = (c) => `hsl(${25 + (c.hue || 0)} 78% 52%)`;

function renderTlHead() {
  const sc = scene, auto = !(sc?.duration > 0);
  $('#tl-duration').disabled = $('#tl-auto').disabled = !sc;
  if (document.activeElement !== $('#tl-duration')) $('#tl-duration').value = sc ? +runLen(sc).toFixed(1) : '';
  $('#tl-auto').checked = auto;
  $('#tl-duration').classList.toggle('auto', auto);
  $('#tl-zoom').value = Math.round(tl.cur.pps);
}
function updatePlayhead(t, follow = false) {
  const { pps, end } = tl.cur, x = t * pps;
  const line = $('.tl-line'), head = $('.tl-ph');
  if (line) line.style.left = x + 'px';
  if (head) head.style.left = x + 'px';
  $('#tl-timecode').textContent = `${fmtT(t)} / ${fmtT(end)}`;
  const sc = $('#tl-scroll');
  if (follow && (x + TL_NAME_W > sc.scrollLeft + sc.clientWidth - 20 || x + TL_NAME_W < sc.scrollLeft + TL_NAME_W)) sc.scrollLeft = Math.max(0, x - 60);
}
/** Redraw the whole timeline panel's grid. */
export function renderTimeline() {
  const sc = scene, grid = $('#tl-grid'), scroll = $('#tl-scroll');
  const keep = { l: scroll.scrollLeft, t: scroll.scrollTop };
  grid.innerHTML = '';
  if (!sc) { tl.cur = { end: 5, view: 8, pps: 40 }; renderTlHead(); grid.innerHTML = '<p class="hint" style="margin:10px">No scene yet: add one with + Scene below.</p>'; return; }
  const end = runLen(sc), view = Math.ceil(end + Math.max(3, end * 0.15));
  const avail = Math.max(200, scroll.clientWidth - TL_NAME_W - 6);
  const pps = tl.pps || (tl.fit ||= Math.min(120, Math.max(10, avail / view))); // fitting is done once, so the scale doesn't jump while you edit
  tl.cur = { end, view, pps };
  pruneMulti();
  const rows = tlRows();
  const lines = rows.flatMap((L) => [{ L }, ...(L.kind === 'puppet' && tl.open.has(L.key) ? clipRows(L).map((clip) => ({ L, clip })) : []), ...(tl.open.has(L.key) ? rowProps(L).map((prop) => ({ L, prop })) : [])]); // every row of the grid: a layer, then when it is unfolded a puppet's dialog and actions, and its properties
  const el = (cls, parent = grid, tag = 'div') => { const e = document.createElement(tag); e.className = cls; parent.appendChild(e); return e; };
  const tracks = sceneTracks(sc), body = Math.max(lines.length, 1); // the show's audio tracks that play under this scene: rows under the layers
  const evs = sceneEvents(sc); // its stage events: a row each, under the layers
  const looks = scenesLooks(sc).flatMap(([g, label]) => [{ g, label }, ...(tl.open.has('look:' + g) ? stageFxProps(g).map((k) => ({ g, k })) : [])]); // its stage looks: a row each (unfolded: a row for each setting), between the layers and the audio
  grid.style.gridTemplateColumns = `${TL_NAME_W}px ${Math.ceil(view * pps)}px`;
  grid.style.gridTemplateRows = `${TL_RULER}px ${lines.length ? lines.map((l) => (l.prop ? TL_PROP : l.clip ? TL_CLIP : TL_ROW) + 'px').join(' ') : TL_ROW + 'px'}${evs.map(() => ` ${TL_ROW}px`).join('')}${looks.map((x) => ` ${x.k ? TL_PROP : TL_ROW}px`).join('')}${tracks.map(() => ` ${TL_ROW}px`).join('')}`;
  // the ruler: ticks at a step that suits the zoom, m:ss labels, the end of the run (drag it), the playhead's handle
  const corner = el('tl-corner');
  corner.textContent = rows.length ? `${rows.length} layer${rows.length === 1 ? '' : 's'}, front to back` : '';
  corner.title = 'Click ▸ on a layer to unfold its properties (position, scale, rotation, opacity) and animate them with keyframes';
  const ruler = el('tl-ruler');
  ruler.title = 'Click or drag to move the playhead';
  const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  const major = STEPS.find((s) => s * pps >= 64) || 600, minor = [5, 4, 2].map((n) => major / n).find((s) => s * pps >= 9);
  const tickCss = [`rgba(60, 30, 0, .22) 0 1px, transparent 1px ${major * pps}px`];
  if (minor) tickCss.push(`rgba(60, 30, 0, .07) 0 1px, transparent 1px ${minor * pps}px`);
  for (let k = 0; k * major <= view + 1e-6; k++) {
    const t = k * major;
    if (k && (view - t) * pps < 36) break; // a label this close to the end would stick out past the grid and make it scroll
    const tick = el('tl-tick', ruler);
    tick.style.left = t * pps + 'px';
    tick.textContent = major < 1 ? t.toFixed(1) + 's' : `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
  }
  const endMark = el('tl-end', ruler);
  endMark.style.left = end * pps + 'px';
  endMark.title = sc.duration > 0 ? 'Run time: drag to change' : 'The scene is on Auto: it ends when its scripts finish. Drag to set a run time.';
  endMark.textContent = 'END';
  const ph = el('tl-ph', ruler); // the playhead's handle: the top of the ruler (the end marker's tab is at the bottom, so they can be grabbed apart)
  ph.style.left = tl.t * pps + 'px';
  ph.title = 'Playhead: drag to move it';
  ph.addEventListener('pointerdown', (e) => { e.stopPropagation(); scrub(e, ruler); });
  endMark.addEventListener('pointerdown', (e) => endDrag(e, endMark));
  for (const st of sceneStops(sc)) {
    const m = el('tl-stop' + (st.key ? ' keyed' : ''), ruler);
    m.dataset.stop = st.id;
    m.style.left = st.t * pps + 'px';
    m.textContent = st.key ? keyLabel(st.key) : '';
    m.title = `Click stop at ${fmtT(st.t)}: the scene holds here until ${st.key ? `${keyLabel(st.key)} is pressed` : 'a click (or →, Space, Enter)'}. Drag to move it; click it for choices.`;
    m.addEventListener('pointerdown', (e) => stopDrag(e, m, st));
  }
  ruler.addEventListener('pointerdown', (e) => { if (e.target === ruler || e.target.classList.contains('tl-tick')) scrub(e, ruler); });
  ruler.addEventListener('dblclick', (e) => { if (e.target === ruler || e.target.classList.contains('tl-tick')) addStop(timeAtX(e, ruler)); });
  // one row per layer: the explorer cell, and the bar in the time area
  if (!rows.length) {
    const nm = el('tl-name tl-empty'), tr = el('tl-track');
    nm.textContent = 'Nothing here yet'; nm.style.gridArea = '2 / 1';
    tr.textContent = 'Drag puppets and art here from Assets'; tr.style.gridArea = '2 / 2';
  }
  const masks = masksIn(scene);
  lines.forEach(({ L, prop, clip }, i) => {
    const sel = isPicked(L.key) ? ' sel' : '', art = L.kind === 'art', item = L.item;
    if (clip) { // a puppet's dialog or actions: its clips on the time grid
      const nm = el('tl-name tl-prop tl-clipname' + sel + (item.locked ? ' locked' : '')), tr = el(`tl-track tl-ctrack ${clip}` + sel + (item.locked ? ' locked' : ''));
      nm.style.gridArea = `${i + 2} / 1`; tr.style.gridArea = `${i + 2} / 2`;
      nm.dataset.key = tr.dataset.key = L.key; tr.dataset.clip = clip;
      nm.innerHTML = `<span class="tl-cliplabel">${clip === 'say' ? '💬 Dialog' : '✋ Actions'}</span><button class="tl-addclip" title="${clip === 'say' ? 'A new line' : 'New actions'} at the playhead">+</button>`;
      $('.tl-addclip', nm).onclick = (e) => { e.stopPropagation(); addClip(L, clip, tl.t); };
      nm.onclick = (e) => { if (!e.target.closest('button')) { selectLayer(L.key); selectClip(null); } };
      tr.title = clip === 'say' ? `Double-click to add a line for ${L.cast.name} at that time` : `Double-click to add actions for ${L.cast.name} at that time, or drop an action here from the Actions panel`;
      tr.style.backgroundImage = tickCss.map((g) => `repeating-linear-gradient(90deg, ${g})`).join(', ');
      tr.addEventListener('pointerdown', (e) => { if (e.target === tr && e.button === 0) { selectLayer(L.key); selectClip(null); } });
      tr.addEventListener('dblclick', (e) => { if (e.target === tr) addClip(L, clip, timeAtX(e, tr)); });
      clipDropZone(tr, L);
      drawClips(tr, L, clip);
      return;
    }
    if (prop) { // one of the layer's properties: the stopwatch, its value at the playhead and its keyframes
      const nm = el('tl-name tl-prop' + sel + (item.locked ? ' locked' : '')), tr = el('tl-track tl-ptrack' + sel + (item.locked ? ' locked' : ''));
      nm.style.gridArea = `${i + 2} / 1`; tr.style.gridArea = `${i + 2} / 2`;
      nm.dataset.key = tr.dataset.key = L.key; tr.dataset.prop = prop;
      const vd = XPROPS[prop]?.item !== undefined ? XPROPS[prop] : null; // (a vector shape's own: its number, when there are several, then Fill / Line / Line width)
      nm.append(...propControl(L, prop, vd ? { label: (L.art.items.length > 1 ? `${vd.item + 1} ` : '') + vd.short } : {}));
      tr.style.backgroundImage = tickCss.map((g) => `repeating-linear-gradient(90deg, ${g})`).join(', ');
      tr.addEventListener('pointerdown', (e) => marquee(e, tr, L)); // drag across the rows to select keyframes; a click selects the layer
      drawKeys(tr, L, prop);
      return;
    }
    const nm = el('tl-name' + sel + (item.locked ? ' locked' : '') + (item.off ? ' off' : '') + (isNarrator(L.cast) ? ' voice-only' : ''));
    nm.style.gridArea = `${i + 2} / 1`;
    nm.dataset.key = L.key; nm.draggable = !item.locked;
    nm.title = art ? 'Click to select; click the name again (or double-click it) to rename it. Drag to change what is in front of what.' : 'Click to select. Drag to change what is in front of what. (A puppet goes by the name its lines use.)';
    nm.innerHTML = `<button class="tl-twirl" title="${L.kind === 'puppet' ? 'Show or hide its Dialog and Actions rows and its properties (position, scale, rotation, opacity) and their keyframes' : 'Show or hide its properties and their keyframes'}">${tl.open.has(L.key) ? '▾' : '▸'}</button><span class="tl-grab">⠿</span><button class="tl-eye" title="Show / hide this layer (not drawn in the editor or the show while it is off)">${item.off ? EYE_OFF : EYE_ON}</button><button class="tl-lock" title="Lock / unlock this layer (L)">${item.locked ? '🔒' : '🔓'}</button>${L.kind === 'art' && is3dKind(L.art) ? `<span class="tl-3d fixed" title="${L.art.type === 'camera' ? 'A camera' : L.art.type === 'light' ? 'A light' : 'A 3D object'}: always in 3D space">${CUBE}</span>` : `<button class="tl-3d${item.is3d ? ' on' : ''}" title="${item.is3d ? '3D layer: on. It is in 3D space: the camera sees it in perspective, it moves with the camera, and it has Z and X / Y rotation. Click to make it flat on the stage again' : '3D layer: off. It is flat on the stage and stays put when the camera moves. Click to put it in 3D space (like After Effects\' 3D switch)'}">${CUBE}</button>`}<span class="tl-thumb"></span><span class="tl-label"></span><i class="tl-hasanim" title="Has keyframes" ${hasAnim(item) ? '' : 'hidden'}>◆</i><button class="tl-x" title="Take it out of this scene">✕</button>`;
    $('.tl-twirl', nm).onclick = (e) => { e.stopPropagation(); if (tl.open.has(L.key)) tl.open.delete(L.key); else tl.open.add(L.key); renderTimeline(); };
    $('.tl-lock', nm).onclick = (e) => { e.stopPropagation(); if (tl.multi.has(L.key)) lockMany(multiLayers(), !L.item.locked); else toggleLock(L); }; // (on one of several selected: all of them)
    const cube = $('button.tl-3d', nm);
    if (cube) cube.onclick = (e) => { // the 3D switch (as Properties' 3D layer row)
      e.stopPropagation();
      if (!canEdit(L)) return;
      if (L.item.is3d) delete L.item.is3d; else L.item.is3d = true;
      showArt(scene);
      propChanged(L, { keys: true });
      if (tl.sel === L.key) renderDetail();
    };
    $('.tl-eye', nm).onclick = (e) => { e.stopPropagation(); if (tl.multi.has(L.key)) hideMany(multiLayers(), !L.item.off); else toggleOff(L); };
    const thumb = $('.tl-thumb', nm);
    if (art && L.art.type === 'text') { thumb.innerHTML = '<b class="tl-T">T</b>'; thumb.firstChild.style.color = colour(L.art.color, '#333'); }
    else if (art && L.art.type === 'scene') thumb.innerHTML = '<b class="tl-T">🎬</b>';
    else if (art && L.art.type === 'chart') thumb.innerHTML = '<b class="tl-T">📊</b>';
    else if (art && is3dKind(L.art)) { thumb.innerHTML = `<b class="tl-T tl-3d">${{ prim: '◆', text3d: 'T', model: '🧊', camera: '🎥', light: '💡' }[L.art.type]}</b>`; if (L.art.type !== 'model' && L.art.color) thumb.firstChild.style.color = L.art.color; }
    else if (art && L.art.type === 'shape') thumb.innerHTML = shapeSvg({ ...L.art, strokeW: Math.max(4, L.art.strokeW || 0) });
    else if (art && L.art.type === 'vector') thumb.innerHTML = vectorSvg({ ...L.art, trimStart: 0, trimEnd: 100 }, { hit: false, thumb: true });
    else if (art && L.art.type === 'path') thumb.innerHTML = pathSvg({ ...L.art, trimStart: 0, trimEnd: 100, arrowS: '', arrowE: '', dash: null }, { sw: 7, hit: false });
    else if (art) { const f = artFile(L.art.file); if (f?.kind === 'video') thumb.textContent = '▶'; else { thumb.innerHTML = '<img alt="">'; if (f) thumb.firstChild.src = f.url; } }
    else thumb.replaceChildren(puppetThumb(L.cast));
    $('.tl-label', nm).textContent = layerName(L);
    if (art && !madeKind(L.art) && !(is3dKind(L.art) && L.art.type !== 'model') && !artFile(L.art.file)) $('.tl-label', nm).insertAdjacentHTML('beforeend', ' <small>(file deleted)</small>');
    else if (art && L.art.hidden) $('.tl-label', nm).insertAdjacentHTML('beforeend', ' <small>starts hidden</small>');
    else if (!art && L.cast?.home?.hidden) $('.tl-label', nm).insertAdjacentHTML('beforeend', ' <small>starts off stage</small>');
    const by = masks.get(L.key), of = [...masks].filter(([, m]) => m.key === L.key).length;
    if (by || of) {
      const tag = Object.assign(document.createElement('span'), { className: 'tl-mask', textContent: of ? '◐' : '◩' }); // (a mask; masked)
      $('.tl-label', nm).before(tag);
      tag.title = [of ? `The mask for ${of === 1 ? 'another layer' : `${of} layers`}: it isn't drawn itself` : '', by ? `Shows only where ${layerName(by)} is` : ''].filter(Boolean).join('. ');
    }
    nm.onclick = (e) => {
      if (e.target.closest('.tl-x, .tl-twirl, .tl-lock, .tl-eye, .tl-3d, .tl-rename')) return;
      if (e.shiftKey || e.metaKey || e.ctrlKey) { pickLayer(e, L.key); return; } // Shift: a range, ⌘/Ctrl: one more or one less
      if (art && e.target.closest('.tl-label') && tl.sel === L.key && e.detail === 1) { renameLayer(L, nm); return; } // (the name of the layer already selected)
      selectLayer(L.key);
    };
    if (art) nm.ondblclick = (e) => { if (e.target.closest('.tl-label')) renameLayer(L, nm); };
    nm.oncontextmenu = (e) => { e.preventDefault(); if (tl.multi.has(L.key)) { menuAtPointer(e, (pin) => multiMenu(pin)); return; } if (tl.sel !== L.key) selectLayer(L.key); menuAtPointer(e, (pin) => layerMenu(L, pin)); };
    $('.tl-x', nm).onclick = (e) => { e.stopPropagation(); removeLayer(L); };
    const tr = el('tl-track' + sel + (item.locked ? ' locked' : ''));
    tr.style.gridArea = `${i + 2} / 2`;
    tr.dataset.key = L.key;
    tr.style.backgroundImage = tickCss.map((g) => `repeating-linear-gradient(90deg, ${g})`).join(', ');
    tr.addEventListener('pointerdown', (e) => layerMarquee(e, tr, L)); // a click selects the layer; a drag selects the layers whose bars it touches
    drawBar(tr, L, item);
  });
  evs.forEach((ev, i) => drawEventRow(el, ev, body + i + 2, tickCss));
  const fxRows = body + evs.length; // (the rows above the looks)
  looks.forEach((x, i) => (x.k ? drawLookPropRow(el, x.g, x.k, fxRows + i + 2, tickCss) : drawLookRow(el, x.g, x.label, fxRows + i + 2, tickCss)));
  tracks.forEach((t, k) => drawTrackRow(el, t, fxRows + looks.length + k + 2, tickCss));
  refreshKeySel();
  const over = el('tl-over'); // the part after the end of the run, and the playhead's line
  over.style.gridRow = `2 / ${fxRows + looks.length + tracks.length + 2}`;
  el('tl-shade', over).style.left = end * pps + 'px';
  el('tl-line', over).style.left = tl.t * pps + 'px';
  for (const st of sceneStops(sc)) { const ln = el('tl-stopline', over); ln.dataset.stop = st.id; ln.style.left = st.t * pps + 'px'; }
  renderTlHead();
  updatePlayhead(running ? tl.live ?? 0 : tl.t);
  scroll.scrollLeft = keep.l; scroll.scrollTop = keep.t;
}
/** One layer's bar: where it is in the scene. */
function drawBar(tr, L, item) {
  const { end, pps } = tl.cur, a = rawIn(item), b = Math.max(a, item.out > 0 ? +item.out : end); // (as set: past either end of the scene, the track cuts it off)
  const bar = document.createElement('div');
  bar.className = 'tl-bar ' + L.kind + (isPicked(L.key) ? ' sel' : '') + (a < 0 ? ' cut-l' : '') + (b > end + 1e-6 ? ' cut-r' : '');
  bar.dataset.key = L.key;
  bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
  if (L.kind === 'puppet') bar.style.setProperty('--bar', puppetColour(L.cast));
  bar.innerHTML = '<i class="tl-grip l"></i><span class="tl-bar-label"></span><i class="tl-grip r"></i>';
  $('.tl-bar-label', bar).textContent = layerName(L);
  let tip = `${layerName(L)}: in at ${a < 0 ? `${fmtT(-a)} before the start (cut off)` : fmtT(a)}, ${item.out > 0 ? `out at ${fmtT(b)}${b > end + 1e-6 ? ' (after the end: cut off)' : ''}` : 'until the end'}`;
  for (const dir of ['in', 'out']) { // its transitions, as ramps at the ends
    const x = item.trans?.[dir], e = dir === 'out' ? transEnd(item, scene) : a;
    if (!x || e == null) continue;
    const r = document.createElement('i');
    r.className = 'tl-trans ' + dir + (tl.fx?.kind === 'trans' && tl.fx.key === L.key && tl.fx.dir === dir ? ' fx-sel' : '');
    r.style.width = Math.min(b - a, x.dur) * pps + 'px';
    bar.appendChild(r);
    tip += `\n${dir === 'in' ? 'In' : 'Out'}: ${TRANSITIONS.find(([k]) => k === x.type)[1]}, ${x.dur} s (click its ramp for its settings)`;
  }
  bar.title = tip;
  bar.addEventListener('pointerdown', (e) => barDrag(e, bar, L, item));
  if (L.kind === 'puppet' && !tl.open.has(L.key)) for (const c of item.clips || []) { // folded: a tick on the bar for each line and each action, so you can still see where they are
    const m = document.createElement('i');
    m.className = 'tl-bar-clip ' + c.kind;
    m.style.left = (c.t - a) * pps + 'px';
    bar.appendChild(m);
  }
  tr.appendChild(bar);
}
/** Drag a bar: the body moves it, its edges change the in or the out. Snaps to 0.1 s. It may hang off either end of the scene
 *  (in before 0, out after the end): that part is cut off. Some of it always stays inside the run, so it can be grabbed again. */
function barDrag(e, bar, L, item) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  if (e.shiftKey || e.metaKey || e.ctrlKey) { pickLayer(e, L.key); return; }
  if (tl.multi.has(L.key)) { manyBarDrag(e, bar, L); return; }
  if (tl.sel !== L.key || tl.fx) selectLayer(L.key); // (a selected effect's settings give way to the layer's)
  if (!canEdit(L)) return;
  const { end, view, pps } = tl.cur, fixed = scene.duration > 0, lim = fixed ? end : view;
  const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'move';
  const a0 = rawIn(item), b0 = Math.max(a0, item.out > 0 ? +item.out : end), x0 = e.clientX, outDefault = !(item.out > 0);
  const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  grab(bar, e);
  let changed = false;
  const move = (ev) => {
    const dx = (ev.clientX - x0) / pps;
    let a = a0, b = b0;
    if (mode === 'l') a = clampTo(r1(a0 + dx), -3600, Math.min(b0, lim) - 0.1);
    else if (mode === 'r') b = clampTo(r1(b0 + dx), Math.max(a0, 0) + 0.1, 3600);
    else { const len = b0 - a0; a = clampTo(r1(a0 + dx), 0.1 - len, lim - 0.1); b = r1(a + len); }
    if (a === rawIn(item) && b === Math.max(a, item.out > 0 ? +item.out : end)) return;
    changed = true;
    if (Math.abs(a) > 0.04) item.in = r1(a); else delete item.in;
    if (fixed ? Math.abs(b - end) < 0.04 : outDefault && Math.abs(b - b0) < 0.04) delete item.out; else item.out = r1(b);
    bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
    syncSpanFields(item);
    applyPresence();
  };
  const up = (ev) => {
    bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
    if (changed) { save(); renderTimeline(); renderComposer(); return; }
    if (ev.type !== 'pointerup') return;
    for (const r of bar.querySelectorAll('.tl-trans')) { // a click on a transition's ramp: its settings, in the Properties panel
      const rr = r.getBoundingClientRect();
      if (ev.clientX >= rr.left - 3 && ev.clientX <= rr.right + 3) { selectFx({ kind: 'trans', key: L.key, dir: r.classList.contains('in') ? 'in' : 'out' }); return; }
    }
  };
  bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
}
/** The stage looks that are on in scene sc: [[group, label]] ([] before the end of the file, where they are listed, has been read). */
function scenesLooks(sc) {
  return typeof stageFxReady !== 'undefined' && stageFxReady && sc?.stageFx ? STAGE_FX_GROUPS.filter(([g]) => stageFxOn(sc.stageFx, g)) : [];
}
/** A row for one of the scene's stage events (a shake, lightning, a flash…): its name, and a bar from when it starts to when it is over. */
function drawEventRow(el, ev, row, tickCss) {
  const d = STAGE_EVENTS[ev.type], nm = el('tl-name tl-look tl-evname'), tr = el('tl-track tl-ltrack');
  nm.style.gridArea = `${row} / 1`; tr.style.gridArea = `${row} / 2`;
  nm.innerHTML = `<button class="tl-twirl" disabled></button><span class="tl-grab tl-gap" aria-hidden="true">⠿</span><button class="tl-eye" title="Turn this event on / off (it doesn't play in the editor or the show while it is off)">${ev.off ? EYE_OFF : EYE_ON}</button><span class="tl-thumb"><b class="tl-T"></b></span><span class="tl-label"></span><button class="tl-x" title="Take this event away">✕</button>`;
  nm.classList.toggle('off', !!ev.off);
  $('.tl-T', nm).textContent = d.icon;
  $('.tl-label', nm).textContent = d.label;
  nm.title = `Stage event: ${d.label}, ${d.help}. Click for its settings in the Properties panel.`;
  const open = () => { setPlayhead(ev.t); selectFx({ kind: 'event', id: ev.id }); };
  nm.onclick = (e) => { if (!e.target.closest('.tl-x, .tl-eye')) open(); };
  $('.tl-eye', nm).onclick = (e) => { e.stopPropagation(); if (running) return; if (ev.off) delete ev.off; else ev.off = true; stageEventsChanged(); };
  $('.tl-x', nm).onclick = (e) => { e.stopPropagation(); scene.events = sceneEvents(scene).filter((x) => x !== ev); stageEventsChanged(); };
  tr.style.backgroundImage = tickCss.map((c) => `repeating-linear-gradient(90deg, ${c})`).join(', ');
  const { pps, end } = tl.cur, bar = document.createElement('div'), len = d.loop ? Math.max(ev.dur, end - ev.t) : ev.dur; // (one that loops goes on to the end)
  bar.className = 'tl-bar ev' + (ev.off ? ' off' : '') + (tl.fx?.kind === 'event' && tl.fx.id === ev.id ? ' sel' : '');
  bar.dataset.ev = ev.id;
  Object.assign(bar.style, { left: ev.t * pps + 'px', width: Math.max(16, len * pps) + 'px' });
  bar.innerHTML = '<span class="tl-bar-label"></span>';
  $('.tl-bar-label', bar).textContent = `${d.icon} ${d.label}`;
  bar.title = `${d.label} at ${fmtT(ev.t)}${d.loop ? `, round every ${ev.dur}s until the next scene` : ` for ${ev.dur}s`}: ${d.help}. Drag to move it; click it for its settings in the Properties panel.`;
  bar.addEventListener('pointerdown', (e) => evDrag(e, bar, ev));
  tr.appendChild(bar);
}
/** A row for one of the scene's stage looks: its name, and a bar from when it starts to when it stops, with its fades as ramps at the ends. */
function drawLookRow(el, g, label, row, tickCss) {
  const nm = el('tl-name tl-look'), tr = el('tl-track tl-ltrack');
  nm.style.gridArea = `${row} / 1`; tr.style.gridArea = `${row} / 2`;
  const open = tl.open.has('look:' + g), animated = stageFxProps(g).some((k) => lookKeys(scene, k).length);
  const off = !!scene.lookTimes?.[g]?.off;
  nm.classList.toggle('off', off);
  nm.innerHTML = `<button class="tl-twirl" title="Show or hide its settings, to animate them with keyframes">${open ? '▾' : '▸'}</button><span class="tl-grab tl-gap" aria-hidden="true">⠿</span><button class="tl-eye" title="Turn this look on / off (not drawn in the editor or the show while it is off; its settings and times are kept)">${off ? EYE_OFF : EYE_ON}</button><span class="tl-thumb"><b class="tl-T">☁</b></span><span class="tl-label"></span><i class="tl-hasanim" title="Has keyframes" ${animated ? '' : 'hidden'}>◆</i><button class="tl-x" title="Take this look off">✕</button>`;
  $('.tl-label', nm).textContent = label;
  $('.tl-twirl', nm).onclick = (e) => { e.stopPropagation(); if (open) tl.open.delete('look:' + g); else tl.open.add('look:' + g); renderTimeline(); };
  nm.title = `Stage look: ${label}, over the whole stage. Click for when it starts and stops, its fades and its settings (in the Properties panel). Drag its bar's ends to change when it starts and stops.`;
  nm.onclick = (e) => { if (!e.target.closest('.tl-x, .tl-twirl, .tl-eye')) editLookTime(g); };
  $('.tl-eye', nm).onclick = (e) => { e.stopPropagation(); toggleLookOff(g); };
  $('.tl-x', nm).onclick = (e) => { e.stopPropagation(); removeLook(g); };
  tr.style.backgroundImage = tickCss.map((c) => `repeating-linear-gradient(90deg, ${c})`).join(', ');
  const { end, pps } = tl.cur, { a, b: b0, fi, fo } = lookSpan(scene, g), b = Math.max(a + 0.1, b0 ?? end), bar = document.createElement('div');
  bar.className = 'tl-bar look' + (off ? ' off' : '') + (b0 != null && b0 > end + 1e-6 ? ' cut-r' : '') + (tl.fx?.kind === 'look' && tl.fx.g === g ? ' sel' : '');
  bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
  bar.innerHTML = '<i class="tl-grip l"></i><span class="tl-bar-label"></span><i class="tl-grip r"></i>';
  $('.tl-bar-label', bar).textContent = `☁ ${label}`;
  for (const [dir, f] of [['in', fi], ['out', fo]]) if (f > 0) {
    const r = document.createElement('i');
    r.className = 'tl-trans ' + dir;
    r.style.width = Math.min(b - a, f) * pps + 'px';
    bar.appendChild(r);
  }
  bar.title = `${label}: ${a > 0 ? `starts at ${fmtT(a)}${fi > 0 ? `, fading in over ${fi} s` : ''}` : fi > 0 ? `fades in over ${fi} s from the start` : 'on from the start'}, ${b0 != null ? `stops at ${fmtT(b0)}${fo > 0 ? ` (fading out over ${fo} s before)` : ''}` : 'until the end'}.`
    + '\nDrag its ends to change when it starts and stops, its middle to move it; click it for its fades and settings.';
  bar.addEventListener('pointerdown', (e) => lookDrag(e, bar, g));
  tr.appendChild(bar);
}
/** A stage look's eye: off, it isn't drawn in the editor or the show (sc.lookTimes[g].off); its settings, times and keyframes are kept. */
function toggleLookOff(g) {
  if (!scene || running) return;
  const o = { ...(scene.lookTimes?.[g] || {}) };
  if (o.off) delete o.off; else o.off = true;
  scene.lookTimes = { ...(scene.lookTimes || {}), [g]: o };
  cleanLookTimes(scene);
  lookTimesChanged();
  applyStageFx(scene, true, tl.t);
}
/** One setting of a stage look, unfolded on the timeline: its stopwatch, its value at the playhead, ◀ ◆ ▶, and its keyframes. */
function drawLookPropRow(el, g, k, row, tickCss) {
  const d = SPROPS[k], nm = el('tl-name tl-prop tl-lookprop'), tr = el('tl-track tl-ptrack tl-lookkeys');
  nm.style.gridArea = `${row} / 1`; tr.style.gridArea = `${row} / 2`;
  nm.append(...lookPropControl(k));
  tr.style.backgroundImage = tickCss.map((c) => `repeating-linear-gradient(90deg, ${c})`).join(', ');
  tr.title = `${d.label}: double-click to put a keyframe there`;
  tr.addEventListener('dblclick', (e) => { if (e.target !== tr || running) return; const t = timeAtX(e, tr); putLookKey(k, t, lookValAt(scene, k, t)); lookAnimChanged(); });
  const { end, pps } = tl.cur, ks = lookKeys(scene, k);
  ks.forEach((a, i) => {
    const b = ks[i + 1];
    if (!b) return;
    const seg = document.createElement('i');
    seg.className = 'tl-seg' + (a.ease === 'hold' ? ' hold' : '') + (a.t >= end ? ' beyond' : '');
    seg.style.left = a.t * pps + 'px'; seg.style.width = Math.max(0, b.t - a.t) * pps + 'px';
    tr.appendChild(seg);
  });
  for (const key of ks) {
    const m = document.createElement('i');
    m.className = `tl-key e-${key.ease || 'inout'}` + (key.t > end + 1e-6 ? ' beyond' : '');
    m.style.left = key.t * pps + 'px';
    m.title = `${d.label}: ${d.type === 'color' ? key.v : `${+(+key.v).toFixed(2)}${d.unit ?? '%'}`} at ${fmtT(key.t)}, ${EASE_LABEL[key.ease || 'inout'].toLowerCase()} after it.\nDrag to move it; click to go to it; right-click for how it changes, or to delete it`;
    m.addEventListener('pointerdown', (e) => lookKeyDrag(e, m, k, key));
    m.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); lookKeyMenu(m, k, key); });
    tr.appendChild(m);
  }
}
/** A stage-look setting's controls, for its row on the timeline: ⏱ (keyframes on or off), its name, its value at the playhead (changing it with the
 *  stopwatch on sets a keyframe at the playhead), and ◀ ◆ ▶ (the keyframe before, a keyframe here or not, the keyframe after). Kept in step with the playhead. */
function lookPropControl(k) {
  const d = SPROPS[k], isCol = d.type === 'color', mk = (tag, cls, text, title = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text, title, ...(tag === 'button' ? { type: 'button' } : {}) });
  const watch = mk('button', 'pk-watch', '⏱', `Stopwatch: animate ${d.label.toLowerCase()}. On, changing it at a time sets a keyframe there; off, it is the same all through the scene`);
  const label = mk('span', 'pk-label', d.label, d.help || ''), vals = mk('span', 'pk-vals');
  const inp = Object.assign(document.createElement('input'), isCol ? { type: 'color', className: 'pk-colour', title: d.help || '' } : { type: 'number', step: d.step || 1, min: d.lim[0], max: d.lim[1], title: d.help || '' });
  vals.append(inp, mk('span', 'pk-unit', isCol ? '' : d.unit ?? '%'));
  const { nav, sync: syncNav } = lookKeyNav(k);
  const sync = () => {
    if (!scene?.stageFx) return;
    const v = lookValAt(scene, k, playT()), ks = lookKeys(scene, k);
    if (document.activeElement !== inp || isCol) inp.value = isCol ? v : +(+v).toFixed((d.step || 1) < 1 ? 2 : 0);
    inp.disabled = watch.disabled = running;
    watch.classList.toggle('on', ks.length > 0);
    syncNav();
  };
  const clampV = (x) => Math.min(d.lim[1], Math.max(d.lim[0], x));
  watch.onclick = () => toggleLookAnim(k);
  if (isCol) inp.oninput = () => setLookVal(k, inp.value);
  else {
    inp.onchange = () => { const x = parseFloat(inp.value); if (Number.isFinite(x)) setLookVal(k, clampV(x)); sync(); };
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') inp.blur();
      else if (e.key === 'Escape') { e.stopPropagation(); sync(); inp.blur(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { // (the step, ×10 with Shift; never the layer's nudge)
        e.preventDefault(); e.stopPropagation();
        const x = parseFloat(inp.value);
        if (Number.isFinite(x)) { const v = clampV(x + (e.key === 'ArrowUp' ? 1 : -1) * (d.step || 1) * (e.shiftKey ? 10 : 1)); inp.value = v; setLookVal(k, v); }
      }
    };
  }
  propViews.add({ el: watch, sync });
  sync();
  return [watch, label, vals, nav];
}
/** ◀ ◆ ▶ for stage-look setting k: go to the keyframe before, put a keyframe at the playhead (or take out the one there), go to the keyframe after.
 *  Returns { nav, sync }: sync keeps it in step with the playhead. */
function lookKeyNav(k) {
  const mk = (cls, text, title) => Object.assign(document.createElement('button'), { type: 'button', className: cls, textContent: text, title });
  const nav = Object.assign(document.createElement('span'), { className: 'pk-nav' }), prev = mk('pk-prev', '◀', 'Previous keyframe'), add = mk('pk-add', '◆', 'Add a keyframe at the playhead (with the value it has now); on a keyframe, takes it out'), next = mk('pk-next', '▶', 'Next keyframe');
  nav.append(prev, add, next);
  const sync = () => {
    if (!scene?.stageFx) return;
    const t = playT(), ks = lookKeys(scene, k);
    add.disabled = running;
    add.classList.toggle('on', ks.some((x) => Math.abs(x.t - t) < KEY_EPS));
    prev.disabled = running || !ks.some((x) => x.t < t - 0.005); next.disabled = running || !ks.some((x) => x.t > t + 0.005);
  };
  add.onclick = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!scene?.stageFx || running) return;
    const ks = lookKeys(scene, k), here = ks.find((x) => Math.abs(x.t - tl.t) < KEY_EPS);
    if (here) { scene.lookAnim[k] = ks.filter((x) => x !== here); if (!scene.lookAnim[k].length) scene.stageFx[k] = here.v; cleanLookAnim(scene); } else putLookKey(k, tl.t, lookValAt(scene, k, tl.t));
    lookAnimChanged();
  };
  const jump = (e, dir) => { e.preventDefault(); e.stopPropagation(); const t = tl.t, ks = lookKeys(scene, k), to = dir < 0 ? ks.filter((x) => x.t < t - 0.005).pop() : ks.find((x) => x.t > t + 0.005); if (to) { setPlayhead(to.t, true); syncProps(); } };
  prev.onclick = (e) => jump(e, -1); next.onclick = (e) => jump(e, 1);
  return { nav, sync };
}
/** Drag a stage-look keyframe along its row (snaps to 0.05 s); a click without a drag moves the playhead to it. */
function lookKeyDrag(e, m, k, key) {
  if (e.button !== 0 || running) return;
  e.preventDefault(); e.stopPropagation();
  const { view, pps } = tl.cur, x0 = e.clientX, t0 = key.t;
  let moved = false;
  grab(m, e);
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientX - x0) < 3) return;
    moved = true;
    const t = Math.max(0, Math.min(view, Math.round((t0 + (ev.clientX - x0) / pps) * 20) / 20));
    if (lookKeys(scene, k).some((x) => x !== key && Math.abs(x.t - t) < 0.01)) return; // (one keyframe to a moment)
    key.t = t; m.style.left = t * pps + 'px';
    scene.lookAnim[k].sort((a, b) => a.t - b.t);
    applyStageFx(scene, false, tl.t); applyPresence();
  };
  const up = () => {
    m.removeEventListener('pointermove', move); m.removeEventListener('pointerup', up); m.removeEventListener('pointercancel', up);
    if (moved) lookAnimChanged(); else setPlayhead(key.t);
  };
  m.addEventListener('pointermove', move); m.addEventListener('pointerup', up); m.addEventListener('pointercancel', up);
}
/** A stage-look keyframe's menu: how it changes after it, or delete it. */
function lookKeyMenu(anchor, k, key) {
  if (running) return;
  menuAt(anchor, [
    { note: `${SPROPS[k].label} at ${fmtT(key.t)}: how it changes after it` },
    ...Object.keys(EASES).map((id) => ({ label: EASE_LABEL[id], current: id === (key.ease || 'inout'), run: () => { key.ease = id; lookAnimChanged(); } })),
    null,
    { label: 'Delete keyframe', danger: true, run: () => { const rest = lookKeys(scene, k).filter((x) => x !== key); scene.lookAnim[k] = rest; if (!rest.length) scene.stageFx[k] = key.v; cleanLookAnim(scene); lookAnimChanged(); } },
  ]);
}
/** The value of stage-look setting k in scene sc at time t. */
function lookValAt(sc, k, t) { return sampleKeys(k, lookKeys(sc, k), t) ?? sval(sc?.stageFx, k); }
/** A keyframe for setting k of the selected scene at t (replacing one there). */
function putLookKey(k, t, v, ease) {
  const ks = [...lookKeys(scene, k)], i = ks.findIndex((x) => Math.abs(x.t - t) < KEY_EPS), key = { t: Math.round(Math.max(0, t) * 1000) / 1000, v, ease: ease || (i >= 0 ? ks[i].ease : 'inout') };
  if (i >= 0) ks[i] = key; else ks.push(key);
  ks.sort((a, b) => a.t - b.t);
  scene.lookAnim = { ...(scene.lookAnim || {}), [k]: ks };
}
/** Set stage-look setting k of the selected scene to v: with its stopwatch on, as a keyframe at the playhead; off, for the whole scene. */
function setLookVal(k, v) {
  if (!scene?.stageFx || running) return;
  if (lookKeys(scene, k).length) { putLookKey(k, tl.t, v); lookAnimChanged(); return; }
  scene.stageFx[k] = v;
  save(); applyStageFx(scene, false, tl.t); syncProps();
}
/** The stopwatch of setting k: on, it gets a keyframe at the playhead with the value it has there; off, its keyframes go and it keeps the value at the playhead. */
function toggleLookAnim(k) {
  if (!scene?.stageFx || running) return;
  const v = lookValAt(scene, k, tl.t);
  if (lookKeys(scene, k).length) { scene.stageFx[k] = v; delete scene.lookAnim[k]; cleanLookAnim(scene); } else putLookKey(k, tl.t, v);
  lookAnimChanged();
}
/** After a change to the selected scene's look keyframes: saved, and the stage, the timeline and the controls redrawn. */
function lookAnimChanged() { save(); applyStageFx(scene, true, tl.t); renderTimeline(); syncProps(); }
/** A stage-look setting as a slider (or colour) with a stopwatch, for the look's light box and the Scenes panel: it shows the value at the playhead,
 *  and with the stopwatch on, a change sets a keyframe there. Kept in step with the playhead. */
export function lookSettingCtl(k) {
  const d = SPROPS[k], row = fxControl(d, lookValAt(scene, k, tl.t), (x) => setLookVal(k, x));
  const w = Object.assign(document.createElement('span'), { className: 'pk-watch lk-watch', textContent: '⏱', role: 'button', tabIndex: 0, title: `Stopwatch: animate ${d.label.toLowerCase()} with keyframes (they show on the timeline: unfold the look's row). On, a change sets a keyframe at the playhead` });
  const toggle = (e) => { e.preventDefault(); e.stopPropagation(); toggleLookAnim(k); };
  w.addEventListener('click', toggle);
  w.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') toggle(e); });
  const { nav, sync: syncNav } = lookKeyNav(k);
  row.classList.add('lk-anim'); row.prepend(w); row.append(nav);
  const ins = [...row.querySelectorAll('input')];
  const sync = () => {
    if (!scene?.stageFx) return;
    const v = lookValAt(scene, k, playT());
    for (const i of ins) if (document.activeElement !== i) i.value = d.type === 'color' ? v : +(+v).toFixed((d.step || 1) < 1 ? 2 : 0);
    w.classList.toggle('on', lookKeys(scene, k).length > 0);
    syncNav();
  };
  propViews.add({ el: w, sync });
  sync();
  return row;
}
/** Drag a stage look's bar: its ends set when it starts and stops, its middle moves it. Snaps to 0.1 s. A click (no drag) opens its settings. */
function lookDrag(e, bar, g) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  if (running) return;
  const { end, view, pps } = tl.cur, s0 = lookSpan(scene, g), a0 = s0.a, b0 = Math.max(a0 + 0.1, s0.b ?? end), x0 = e.clientX;
  const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'move';
  const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  grab(bar, e);
  let moved = false;
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientX - x0) < 4) return;
    moved = true;
    const dx = (ev.clientX - x0) / pps;
    let a = a0, b = b0;
    if (mode === 'l') a = clampTo(r1(a0 + dx), 0, b0 - 0.1);
    else if (mode === 'r') b = clampTo(r1(b0 + dx), a0 + 0.1, view);
    else { const len = b0 - a0; a = clampTo(r1(a0 + dx), 0, view - len); b = r1(a + len); }
    setLookSpan(g, a, b);
    bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
    applyPresence();
  };
  const up = () => {
    bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
    if (moved) lookTimesChanged(); else editLookTime(g);
  };
  bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
}
/** Set when stage look g starts (a) and stops (b) in the selected scene: 0 is the start, the scene's end is "until the end" (not saved). */
export function setLookSpan(g, a, b) {
  const o = { ...(scene.lookTimes?.[g] || {}) }, end = runLen(scene);
  if (a > 0.04) o.in = r1(a); else delete o.in;
  if (b != null && Math.abs(b - end) >= 0.04) o.out = r1(b); else delete o.out;
  scene.lookTimes = { ...(scene.lookTimes || {}), [g]: o };
  cleanLookTimes(scene);
}
/** After a change to when the selected scene's looks are on: saved, and the timeline, the Scenes panel and the stage redrawn. */
export function lookTimesChanged() { save(); renderTimeline(); renderStageFx(); applyPresence(); }
/** Take stage look g off the selected scene (its settings and its times). */
export function removeLook(g) {
  if (!scene?.stageFx || running) return;
  for (const k of stageFxProps(g)) delete scene.stageFx[k];
  if (!Object.keys(scene.stageFx).length) delete scene.stageFx;
  if (scene.lookTimes) { delete scene.lookTimes[g]; cleanLookTimes(scene); }
  if (scene.lookAnim) { for (const k of stageFxProps(g)) delete scene.lookAnim[k]; cleanLookAnim(scene); }
  save(); applyStageFx(scene, true); renderStageFx(); renderTimeline(); applyPresence();
}
/** Put stage look g on the selected scene with its defaults, starting at time t (0: from the start). */
export function addLook(g, t = 0) {
  if (!scene || running) return;
  scene.stageFx ||= {};
  for (const k of stageFxProps(g)) if (scene.stageFx[k] === undefined) scene.stageFx[k] = SPROPS[k].dflt;
  if (t > 0.04) setLookSpan(g, t, lookSpan(scene, g).b);
  save(); applyStageFx(scene, true); renderStageFx(); renderTimeline(); applyPresence();
}
/** When stage look g is on in the selected scene, its fades and its settings: selected, they show in the Properties panel. */
export function editLookTime(g) {
  if (!scene || running) return;
  selectFx({ kind: 'look', g });
}
/** The show's audio tracks that play under scene sc. */
function sceneTracks(sc) {
  const i = comp.scenes.indexOf(sc);
  return comp.tracks.filter((t) => { const [a, b] = audio.span(t); return i >= a && i <= b; });
}
/** Where track t plays in the scene on the timeline: [a, b] in seconds, and whether it comes in from the scene before / goes on into the next. */
function trackSpan(t) {
  const i = sceneIndex(), [ai, bi] = audio.span(t), { end } = tl.cur;
  const a = i === ai ? Math.min(+t.start || 0, end) : 0; // (start below 0: it starts partway into its sound)
  const b = i === bi && +t.end > 0 ? +t.end : end; // (an end after the scene's: cut off when the scene ends)
  return { a, b: Math.max(a, b), first: i === ai, last: i === bi };
}
const selectTrack = (t) => { setSelectedTrack(t); renderTracks(); renderTrackEdit(); focusConfig(); renderTimeline(); };
/** A row for an audio track under the layers: its name, and a bar from where it starts to where it stops in this scene. */
function drawTrackRow(el, t, row, tickCss) {
  const sel = t === selectedTrack ? ' sel' : '', missing = !soundFiles.some((f) => f.file === t.file);
  const nm = el('tl-name tl-audio' + sel), tr = el('tl-track tl-atrack' + sel);
  nm.style.gridArea = `${row} / 1`; tr.style.gridArea = `${row} / 2`;
  const { a, b, first, last } = trackSpan(t), [ai, bi] = audio.span(t);
  nm.innerHTML = '<span class="tl-thumb"><b class="tl-T">♪</b></span><span class="tl-label"></span>';
  $('.tl-label', nm).textContent = t.name;
  if (missing) $('.tl-label', nm).insertAdjacentHTML('beforeend', ' <small>(sound deleted)</small>');
  else if (!first || !last) $('.tl-label', nm).insertAdjacentHTML('beforeend', ` <small>scenes ${ai + 1}–${bi + 1}</small>`);
  nm.title = `Audio track "${t.name}": plays under scene${ai === bi ? ` ${ai + 1}` : `s ${ai + 1} to ${bi + 1}`}. Click for its settings; drag its bar's ends to set when it starts and stops.`;
  nm.onclick = () => selectTrack(t);
  tr.style.backgroundImage = tickCss.map((g) => `repeating-linear-gradient(90deg, ${g})`).join(', ');
  tr.onclick = (e) => { if (e.target === tr) selectTrack(t); };
  const { pps } = tl.cur, bar = document.createElement('div');
  bar.className = 'tl-bar audio' + (t === selectedTrack ? ' sel' : '') + (first ? '' : ' cont-l') + (last ? '' : ' cont-r') + (first && last ? '' : ' fixed') + (missing ? ' missing' : '') + (a < 0 ? ' cut-l' : '') + (b > tl.cur.end + 1e-6 ? ' cut-r' : '');
  bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
  bar.innerHTML = '<i class="tl-grip l"></i><span class="tl-bar-label"></span><i class="tl-grip r"></i>';
  $('.tl-bar-label', bar).textContent = `♪ ${t.name}${t.loop ? ' ⟳' : ''}`;
  bar.title = `${t.name}: ${first ? (a < 0 ? `starts ${fmtT(-a)} into its sound` : `starts at ${fmtT(a)}`) : `on from scene ${ai + 1}`}, ${last ? (+t.end > 0 ? (b > tl.cur.end + 1e-6 ? 'plays until the scene is over (its end is after it: cut off)' : `stops at ${fmtT(b)}`) : 'plays until the scene is over') : `goes on into scene ${sceneIndex() + 2}`}`
    + `\nDrag an end to start or stop it partway through this scene${first && last ? ', its middle to move it' : ''}. Right-click for more.`;
  bar.addEventListener('pointerdown', (e) => trackDrag(e, bar, t));
  nm.oncontextmenu = tr.oncontextmenu = (e) => { e.preventDefault(); if (!running) menuAtPointer(e, (pin) => trackMenu(pin, t)); };
  tr.appendChild(bar);
}
/** A track's menu: start or stop it at the playhead, or at this scene's edges, or let it run on. */
function trackMenu(anchor, t) {
  const i = sceneIndex(), { first, last } = trackSpan(t), n = comp.scenes.length, at = fmtT(tl.t);
  const to = (fn) => () => { fn(); trackMoved(); };
  menuAt(anchor, [
    { label: `Start at the playhead (${at})`, run: to(() => startAt(comp.scenes, t, i, Math.min(tl.t, tl.cur.end - 0.1))) },
    { label: `Stop at the playhead (${at})`, run: to(() => stopAt(comp.scenes, t, i, tl.t)) },
    null,
    ...(first && !+t.start ? [] : [{ label: 'Start when this scene starts', run: to(() => startAt(comp.scenes, t, i)) }]),
    ...(last && !(+t.end > 0) ? [] : [{ label: 'Stop when this scene is over', run: to(() => stopAt(comp.scenes, t, i)) }]),
    ...(last && i === n - 1 ? [] : [{ label: 'Play on to the end of the show', run: to(() => stopAt(comp.scenes, t, n - 1)) }]),
    { label: 'Track settings', run: () => selectTrack(t) },
  ]);
}
/** A track starts or stops somewhere else now: save it, and show it wherever it is drawn. */
export function trackMoved() { save(); renderTracks(); renderTrackEdit(); renderTimeline(); }
/** Drag a track's bar: its left end is when it starts in its first scene, its right end when it stops in its last (at the scene's end: when it
 *  is over). Its middle moves it, when it starts and stops in this scene. Snaps to 0.1 s. It may hang off either end: before 0 it starts
 *  partway into its sound, after the end it is cut off when the scene ends. In a scene it only passes through, dragging an end in makes the
 *  track start (or stop) there instead; back at the scene's edge it goes on as before. */
function trackDrag(e, bar, t) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  if (t !== selectedTrack) { setSelectedTrack(t); renderTracks(); renderTrackEdit(); bar.classList.add('sel'); }
  const { first, last, a: a0, b: b0 } = trackSpan(t), { end, pps } = tl.cur;
  const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : first && last ? 'move' : null;
  if (!mode) return;
  const x0 = e.clientX, clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  grab(bar, e);
  let changed = false;
  const i = sceneIndex(), was = { from: t.from, to: t.to, start: t.start, end: t.end };
  const move = (ev) => {
    const dx = (ev.clientX - x0) / pps;
    let a = a0, b = b0;
    if (mode === 'l' ? !first : mode === 'r' && !last) { // it only passes through this scene at that end
      Object.assign(t, was);
      for (const k of ['start', 'end']) if (t[k] === undefined) delete t[k];
      if (mode === 'l') { a = clampTo(r1(a0 + dx), 0, Math.min(b0, end) - 0.1); if (a > 0.04) startAt(comp.scenes, t, i, a); }
      else { b = clampTo(r1(b0 + dx), Math.max(a0, 0) + 0.1, end); if (b < end - 0.04) stopAt(comp.scenes, t, i, b); }
      changed = true;
      bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
      return;
    }
    if (mode === 'l') a = clampTo(r1(a0 + dx), -3600, Math.min(last ? b0 : end, end) - 0.1);
    else if (mode === 'r') b = clampTo(r1(b0 + dx), Math.max(first ? a0 : 0, 0) + 0.1, 3600);
    else { const len = b0 - a0; a = clampTo(r1(a0 + dx), 0.1 - len, end - 0.1); b = r1(a + len); }
    changed = true;
    if (mode !== 'r') { if (Math.abs(a) > 0.04) t.start = r1(a); else delete t.start; }
    if (mode !== 'l') { if (Math.abs(b - end) < 0.04) delete t.end; else t.end = r1(b); }
    bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
  };
  const up = () => {
    bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
    if (changed) trackMoved(); else { renderTrackEdit(); renderTimeline(); }
  };
  bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
}
/** The in / out boxes in the details follow a bar being dragged. */
function syncSpanFields(item) {
  const i = $('#tl-in'), o = $('#tl-out');
  if (i && document.activeElement !== i) i.value = rawIn(item);
  if (o && document.activeElement !== o) o.value = item.out > 0 ? +item.out : '';
}
/** Drag the end marker on the ruler: sets the run time. */
function endDrag(e, mark) {
  if (e.button !== 0 || running) return;
  e.preventDefault(); e.stopPropagation();
  const { view, pps } = tl.cur, x0 = mark.parentNode.getBoundingClientRect().left;
  grab(mark, e);
  const move = (ev) => {
    const d = Math.max(0.5, Math.min(view, r1((ev.clientX - x0) / pps)));
    scene.duration = d;
    mark.style.left = d * pps + 'px';
    const shade = $('.tl-shade'); if (shade) shade.style.left = d * pps + 'px';
    $('#tl-duration').value = d; $('#tl-auto').checked = false; $('#tl-duration').classList.remove('auto');
    tl.cur.end = d; updatePlayhead(tl.t);
  };
  const up = () => { mark.removeEventListener('pointermove', move); mark.removeEventListener('pointerup', up); mark.removeEventListener('pointercancel', up); save(); renderTimeline(); renderSceneHead(); renderComposer(); applyPresence(); };
  mark.addEventListener('pointermove', move); mark.addEventListener('pointerup', up); mark.addEventListener('pointercancel', up);
}
/** A click stop's marker: drag it along the ruler, or click it (without moving) for its menu. */
function stopDrag(e, mark, st) {
  if (e.button !== 0 || running) return;
  e.preventDefault(); e.stopPropagation();
  const { view, pps } = tl.cur, x0 = mark.parentNode.getBoundingClientRect().left, sx = e.clientX;
  let moved = false;
  grab(mark, e);
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientX - sx) < 4) return;
    moved = true;
    st.t = Math.max(0, Math.min(view, r1((ev.clientX - x0) / pps)));
    mark.style.left = st.t * pps + 'px';
    const ln = $(`.tl-stopline[data-stop="${st.id}"]`); if (ln) ln.style.left = st.t * pps + 'px';
  };
  const up = () => {
    mark.removeEventListener('pointermove', move); mark.removeEventListener('pointerup', up); mark.removeEventListener('pointercancel', up);
    if (moved) { cleanStops(scene); save(); renderTimeline(); renderComposer(); return; }
    stopMenu(mark, st);
  };
  mark.addEventListener('pointermove', move); mark.addEventListener('pointerup', up); mark.addEventListener('pointercancel', up);
}
function stopMenu(mark, st) {
  const set = (key) => { if (key) st.key = key; else delete st.key; cleanStops(scene); save(); renderTimeline(); };
  menuAt(mark, [
    { note: `Click stop at ${fmtT(st.t)}. The scene holds here; anything timed later waits.` },
    { label: (st.key ? '\u2003' : '✓ ') + 'Go on with a click (or →, Space, Enter)', current: !st.key, run: () => set('') },
    { label: (st.key ? `✓ Go on with a key: ${keyLabel(st.key)}` : '\u2003Go on with a key…') + (st.key ? '  (change…)' : ''), current: !!st.key, run: async () => {
      const k = await askStopKey(st.key);
      if (k) set(k);
    } },
    null,
    { label: 'Move the playhead here', run: () => setPlayhead(st.t) },
    { label: 'Remove this stop', danger: true, run: () => { scene.stops = sceneStops(scene).filter((x) => x !== st); cleanStops(scene); save(); renderTimeline(); renderComposer(); } },
  ]);
}
/** Ask for the key a click stop waits for: the next key pressed (Escape cancels). */
function askStopKey(cur) {
  return new Promise((res) => {
    const d = document.createElement('dialog');
    d.className = 'lightbox key-ask';
    d.innerHTML = `<h2>Press a key</h2><p class="lb-msg">Press the key that lets the scene go on from this stop${cur ? ` (now ${keyLabel(cur)})` : ''}.</p><p class="hint">A letter, a number or a symbol. Escape cancels.</p><div class="row lb-buttons"><button type="button">Cancel</button></div>`;
    document.body.appendChild(d);
    const done = (k) => { document.removeEventListener('keydown', key, true); d.close(); d.remove(); res(k); };
    const key = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || ['Shift', 'Meta', 'Control', 'Alt', 'CapsLock', 'Tab'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') return done(null);
      if (e.key.length !== 1 || e.key === ' ') { $('.hint', d).textContent = 'That key moves a show on anyway: pick a letter, a number or a symbol. Escape cancels.'; return; }
      done(e.key.toLowerCase());
    };
    document.addEventListener('keydown', key, true);
    $('button', d).onclick = () => done(null);
    d.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
    d.showModal();
  });
}
/** A click stop at `t` (seconds) in the selected scene. */
export function addStop(t) {
  if (!scene) return;
  t = r1(Math.max(0, t));
  if (sceneStops(scene).some((x) => Math.abs(x.t - t) < 0.05)) { toast('There is a click stop there already.'); return; }
  scene.stops = [...sceneStops(scene), { id: uid(), t }];
  cleanStops(scene); save(); renderTimeline(); renderComposer();
  toast(`Click stop at ${fmtT(t)}: playing, the scene holds there until a click or →.`);
}
/** Show which stop the scene is held at (or none). */
export function markStop(id) { $$('.tl-stop, .tl-stopline').forEach((x) => x.classList.toggle('waiting', !!id && x.dataset.stop === id)); }
/** Click or drag on the ruler: move the playhead, and the stage shows what is in the scene at that time. */
function scrub(e, ruler) {
  if (e.button !== 0 || running) return;
  e.preventDefault();
  const x0 = ruler.getBoundingClientRect().left;
  grab(ruler, e);
  const at = (ev) => setPlayhead(Math.max(0, Math.min(tl.cur.view, r1((ev.clientX - x0) / tl.cur.pps))));
  at(e);
  const up = () => { ruler.removeEventListener('pointermove', at); ruler.removeEventListener('pointerup', up); ruler.removeEventListener('pointercancel', up); };
  ruler.addEventListener('pointermove', at); ruler.addEventListener('pointerup', up); ruler.addEventListener('pointercancel', up);
}
export function setPlayhead(t, follow = false) {
  // A box with the focus keeps what it shows (so typing in it is not overwritten): moving the playhead takes the focus
  // away first, so every box shows the value at the new time. (Blurring first commits a typed value at the old time.)
  const a = document.activeElement;
  if (t !== tl.t && a && a !== document.body && (a.matches('input, textarea, select') || a.isContentEditable)) a.blur();
  tl.t = t;
  updatePlayhead(t, follow);
  applyPresence();
  drawArtSel(); syncProps(); // (the handles and the readouts show the properties at the playhead)
}
/** While a scene plays the playhead follows its clock. */
export function tlTick() {
  tl.raf = 0;
  if (!running) { tl.live = null; updatePlayhead(tl.t); syncProps(); drawArtSel(); return; }
  const tok = sceneTok;
  tl.live = tok.sc === scene && tok.t0 ? (tok.end ?? tok.now()) : 0;
  updatePlayhead(tl.live, true);
  syncProps();
  tl.raf = requestAnimationFrame(tlTick);
}

