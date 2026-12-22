// Layers (add, remove, reorder) and the scene's run time and the timeline's zoom.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { $, $$, uid } from './util.mjs';
import { ART_MIME, applyHabits } from './svg-paths.mjs';
import { activeLane, artShown, cardT, comp, laneEds, scene, setArtSel, setCardT, setScene, setSelectedTrack, soundFiles } from './state.mjs';
import { remember } from './store.mjs';
import { menuAt, ui } from './lightbox.mjs';
import { save } from './shows.mjs';
import { actors, drawTransFx, syncOver } from './stage.mjs';
import { artLive, running } from './playback.mjs';
import { TL_NAME_W, addStop, canEdit, castOf, editorFlush, laneOf, layerOf, leavesAt, lockAll, r1, renderTimeline, runLen, sceneIndex, spanIn, tl, tlRows } from './timeline.mjs';
import { dropClip } from './timeline-grid.mjs';
import { renderDetail, selectLayer } from './timeline-select.mjs';
import {
  puppetProps,
} from '../app.js';
import { drawStageEvents } from './stage-events.mjs';
import { renderArtPanel } from './svg-import.mjs';
import { addArt, artLook, placeArt, removeArt, showArt } from './svg-filters.mjs';
import { artEls, sceneLayers } from './art.mjs';
import { addTrack, importFiles, renderTrackEdit } from './library.mjs';
import { focusConfig, renderComposer, renderConfigHead, renderSceneTrans, renderTrigger, toast } from './scenes-panel.mjs';
import { render3dSoon } from './world3d.mjs';

// ---- layers: add, remove and reorder (the order is scene.layers, back to front) ----
/** Put a layer at a place in the order: `pos` = { key, before } relative to a row in the explorer (front is up), or in front. */
export function placeLayer(sc, key, pos) {
  const disp = sceneLayers(sc).map((L) => L.key).reverse().filter((k) => k !== key); // front first
  const i = pos ? disp.indexOf(pos.key) : -1;
  disp.splice(i < 0 ? (pos ? disp.length : 0) : pos.before ? i : i + 1, 0, key);
  sc.layers = disp.reverse();
}
export function addPuppetToScene(castId, { pos, t } = {}) {
  const c = castOf(castId);
  if (!scene || !c || running) return;
  editorFlush();
  if (!laneOf(scene, c.id)) {
    const lane = { id: uid(), who: c.id, clips: [] };
    if (t > 0.04) lane.in = r1(t);
    scene.lanes.push(lane);
    placeLayer(scene, 'p:' + c.id, pos);
    save(); renderComposer();
  }
  showArt(scene); renderTimeline(); selectLayer('p:' + c.id);
}
export async function removeLayer(L) {
  if (!scene || !canEdit(L)) return;
  if (L.kind === 'art') return removeArt(L.art.id);
  editorFlush();
  const lane = laneOf(scene, L.cast.id);
  if (lane?.clips?.some((c) => c.text.trim()) && !(await ui.confirm(`Take ${L.cast.name} out of this scene? Its lines and actions here are deleted.`, { title: 'Remove from scene', ok: 'Remove', danger: true }))) return;
  scene.lanes = scene.lanes.filter((l) => l !== lane);
  scene.layers = (scene.layers || []).filter((k) => k !== L.key);
  if (tl.sel === L.key) tl.sel = null;
  save(); showArt(scene); renderTimeline(); renderDetail(); renderComposer();
}
/** Drag and drop in the timeline: rows reorder; a drawing or a puppet from the library comes in at that place (and time). */
export const LAYER_MIME = 'application/x-edgar-layer', PUPPET_MIME = 'application/x-edgar-puppet', AUDIO_MIME = 'application/x-edgar-audio';
const dropClear = () => $$('#tl-grid .drop-before, #tl-grid .drop-after, #timeline.drop').forEach((n) => n.classList.remove('drop-before', 'drop-after', 'drop'));
function dropTarget(e) { // the row under the pointer, and whether it is the upper half (a property row counts as the end of its layer's block)
  const cell = e.target.closest?.('#tl-grid [data-key]');
  if (!cell) return null;
  const r = cell.getBoundingClientRect(), prop = ['tl-prop', 'tl-ptrack', 'tl-ctrack'].some((k) => cell.classList.contains(k)); // (a puppet's clip rows too)
  return { key: cell.dataset.key, before: !prop && e.clientY < r.top + r.height / 2, cell, prop };
}
/** The cells that show where a drop will go: the layer's row, or the last of its property rows. */
function dropCells(d) {
  const all = [...d.cell.parentNode.querySelectorAll(`[data-key="${d.key}"]`)], layer = all.filter((n) => !['tl-prop', 'tl-ptrack', 'tl-ctrack'].some((k) => n.classList.contains(k)));
  return d.prop ? all.slice(-2) : layer;
}

// ---- the run time, zoom ----

/** The editor's view of the scene at the playhead: who is in it (faint when they are out of their in / out) and the art. */
export function applyPresence(sc = scene, t = tl.t) {
  if (running) return;
  sc = comp.scenes.includes(sc) ? sc : null;
  for (const a of actors.values()) {
    const lane = laneOf(sc, a.cast.id);
    a.setPresence(!sc ? 'on' : !lane ? 'off' : t >= spanIn(lane) - 1e-6 && t < leavesAt(sc, lane) ? 'on' : 'ghost');
  }
  for (const [id, el] of artEls) { const p = artShown?.art?.find((q) => q.id === id); if (p) { artLook(el, p); placeArt(el, p, t); } }
  drawStageEvents(sc, t);
  for (const a of actors.values()) { // what the properties make of each puppet at this time
    const lane = laneOf(sc, a.cast.id);
    a.setProps(lane ? puppetProps({ kind: 'puppet', cast: a.cast, item: lane }, t) : {});
    applyHabits(a, lane);
  }
  drawTransFx(sc && sc === artShown ? sc : null, t);
  render3dSoon(); // (cards follow their puppets, and the camera its keys)
}

export function selectScene(s) {
  editorFlush();
  if (tl.clip && !tl.clip.text.trim()) dropClip(tl.clip); // (a new clip left empty)
  setScene(s || comp.scenes[0] || null);
  tl.t = 0; tl.sel = null; tl.multi.clear(); tl.anchor = null; tl.clip = null; tl.fit = 0; setArtSel(null); tl.keys.clear(); setSelectedTrack(null); // (the Scenes panel shows the scene's settings, not a track's)
  $('#scene-name').value = scene ? scene.name : '';
  $('#scene-name').disabled = !scene;
  remember('scene', scene?.id || null);
  if (!running) { artLive.clear(); showArt(scene); syncOver(scene, { place: true }); }
  renderTimeline();
  renderDetail();
  renderSceneHead();
  renderTrigger();
  renderSceneTrans();
  renderComposer();
  renderArtPanel();
  renderTrackEdit();
}
export function triggerText(t = { type: 'click' }, repeat) { // repeat: the scene's (a number of plays, or 'forever')
  if (repeat === 'forever') return 'loops until a click';
  return (repeat > 1 ? `plays ${repeat}×, ` : '') + (t?.type === 'auto' ? 'then automatically' : t?.type === 'delay' ? `then after ${+t.delay || 0}s` : 'then on click');
}
export function renderSceneHead() {
  $('#scene-num').textContent = scene ? `Scene ${sceneIndex() + 1}${scene.hidden ? ' · hidden' : ''}` : 'No scenes yet';
  const b = $('#scene-trigger-badge');
  b.hidden = !scene;
  b.title = scene ? `Replay: ${triggerText(scene.trigger, scene.repeat)}. Click to change` : '';
  b.classList.toggle('on', !!scene?.repeat); // (it repeats or loops)
  b.dataset.mode = scene?.repeat === 'forever' ? 'forever' : scene?.repeat > 1 ? 'times' : 'once';
}
/** The replay menu: how often the scene plays, and how the show moves on after it. */
function replayMenu(anchor) {
  if (!scene) return;
  const r = scene.repeat, t = scene.trigger || { type: 'click' };
  const changed = () => { save(); renderTrigger(); renderSceneHead(); renderComposer(); };
  const setRepeat = (v) => { if (v) scene.repeat = v; else Reflect.deleteProperty(scene, 'repeat'); changed(); };
  const setTrig = (type, delay = t.delay ?? 2) => { scene.trigger = { type, delay }; changed(); };
  menuAt(anchor, [
    { note: 'This scene plays' },
    { label: 'Once', current: !r, run: () => setRepeat(null) },
    { label: r > 1 ? `${r} times` : 'Several times', current: r > 1, sub: [2, 3, 4, 5, 10].map((n) => ({ label: `${n} times`, current: r === n, run: () => setRepeat(n) })) },
    { label: 'Loop forever (until a click)', current: r === 'forever', run: () => setRepeat('forever') },
    null,
    { note: 'Then the show moves on' },
    { label: 'Automatically', current: t.type === 'auto', run: () => setTrig('auto') },
    { label: t.type === 'delay' ? `After ${+t.delay || 0}s` : 'After a delay', current: t.type === 'delay', sub: [1, 2, 3, 5, 10].map((d) => ({ label: `${d} seconds`, current: t.type === 'delay' && +t.delay === d, run: () => setTrig('delay', d) })) },
    { label: 'On a click', current: t.type === 'click', run: () => setTrig('click') },
    null,
    { label: 'More scene settings…', run: () => focusConfig() },
  ]);
}


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupLayers1() {
  {
    const grid = $('#tl-grid');
    const kinds = (e) => { const t = [...e.dataTransfer.types]; return { layer: t.includes(LAYER_MIME), art: t.includes(ART_MIME), puppet: t.includes(PUPPET_MIME), audio: t.includes(AUDIO_MIME), files: t.includes('Files') }; };
    const any = (k) => k.layer || k.art || k.puppet || k.audio || k.files;
    /** The time under the pointer, from the time area (over the names column, or anywhere else: the start). */
    const dropTime = (e) => {
      if (e.target.closest?.('.tl-name, .tl-corner')) return 0;
      const x = e.clientX - grid.getBoundingClientRect().left - TL_NAME_W;
      return x > 0 ? Math.min(Math.max(0, tl.cur.end - 0.1), r1(x / tl.cur.pps)) : 0;
    };
    grid.addEventListener('dragstart', (e) => {
      const n = e.target.closest?.('.tl-name[data-key]');
      if (!n || !canEdit(layerOf(scene, n.dataset.key))) { e.preventDefault(); return; }
      e.dataTransfer.setData(LAYER_MIME, n.dataset.key); e.dataTransfer.effectAllowed = 'move';
      n.classList.add('dragging');
    });
    grid.addEventListener('dragend', () => { dropClear(); $$('#tl-grid .dragging').forEach((n) => n.classList.remove('dragging')); });
    $('#timeline').addEventListener('dragover', (e) => {
      const k = kinds(e);
      if (running || !any(k) || (k.layer && !grid.contains(e.target))) return;
      e.preventDefault(); e.dataTransfer.dropEffect = k.layer ? 'move' : 'copy';
      dropClear();
      const d = k.audio ? null : dropTarget(e); // a sound belongs to the show, not to a row
      if (d) dropCells(d).forEach((n) => n.classList.add(d.before ? 'drop-before' : 'drop-after'));
      else if (!k.layer) $('#timeline').classList.add('drop');
    });
    $('#timeline').addEventListener('dragleave', (e) => { if (!$('#timeline').contains(e.relatedTarget)) dropClear(); });
    $('#timeline').addEventListener('drop', (e) => {
      const k = kinds(e), d = dropTarget(e);
      dropClear();
      if (running || !scene || !any(k)) return;
      e.preventDefault(); e.stopPropagation();
      if (k.files) { // from the computer: the art goes in the scene here (and the sound becomes a track)
        const files = [...e.dataTransfer.files], at = d ? { key: d.key, before: d.before } : null;
        importFiles(files, { pos: at, t: dropTime(e) });
        return;
      }
      if (k.audio) { // a track belongs to the show: it starts here and plays on under the scenes after
        const f = soundFiles.find((x) => x.file === e.dataTransfer.getData(AUDIO_MIME));
        if (f) { const at = dropTime(e); addTrack(f, { quiet: true, at }); toast(`Added "${f.name}" as a track from scene ${sceneIndex() + 1}${at > 0 ? `, ${at} s in,` : ''} to the end of the show. Drag the ends of its bar, here in any scene or in the Scenes panel, to change when it starts and stops.`); }
        return;
      }
      const rows = tlRows(), last = rows[rows.length - 1]?.key;
      const pos = d ? { key: d.key, before: d.before } : k.layer ? last && { key: last, before: false } : null; // empty space: the back (a reorder) or the front (new)
      const t = k.layer ? 0 : dropTime(e); // in the time area, it comes in at that time
      if (k.layer) {
        const key = e.dataTransfer.getData(LAYER_MIME);
        if (!key || !pos || pos.key === key || !canEdit(layerOf(scene, key))) return;
        placeLayer(scene, key, pos);
        save(); showArt(scene); renderTimeline();
      } else if (k.puppet) addPuppetToScene(e.dataTransfer.getData(PUPPET_MIME), { pos, t });
      else addArt(e.dataTransfer.getData(ART_MIME), { pos, t });
    });
  }
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupLayers2() {
  $('#tl-duration').addEventListener('input', () => {
    if (!scene) return;
    const v = parseFloat($('#tl-duration').value);
    if (!(v > 0)) return;
    scene.duration = Math.min(3600, Math.max(0.5, v));
    $('#tl-auto').checked = false; $('#tl-duration').classList.remove('auto');
    save(); renderComposer(); clearTimeout(tl.durT); tl.durT = setTimeout(() => { renderTimeline(); applyPresence(); }, 350);
  });
  $('#tl-duration').addEventListener('change', () => { renderTimeline(); });
  $('#tl-auto').addEventListener('change', (e) => {
    if (!scene) return;
    if (e.target.checked) delete scene.duration; else scene.duration = Math.max(1, +runLen(scene).toFixed(1));
    save(); renderTimeline(); renderComposer(); applyPresence();
  });
  $('#tl-zoom').addEventListener('input', (e) => { tl.pps = +e.target.value; remember('tlZoom', tl.pps); renderTimeline(); });
  $('#btn-tl-stop').onclick = () => addStop(tl.t);
  $('#btn-tl-fit').onclick = () => { tl.pps = tl.fit = 0; remember('tlZoom', 0); renderTimeline(); };
  $('#btn-tl-lock').onclick = (e) => menuAt(e.currentTarget, [{ label: '🔒 Lock all layers', run: () => lockAll(true) }, { label: '🔓 Unlock all layers', run: () => lockAll(false) }]);
  new ResizeObserver(() => { if (!tl.pps && scene) { clearTimeout(tl.fitT); tl.fitT = setTimeout(() => { tl.fit = 0; renderTimeline(); }, 120); } }).observe($('#tl-scroll'));
  $('#scene-name').addEventListener('input', () => { if (!scene) return; scene.name = $('#scene-name').value; save(); renderConfigHead(); clearTimeout(cardT); setCardT(setTimeout(renderComposer, 150)); });
  $('#scene-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); (activeLane || laneEds[0])?.ed.focus(); } });
  $('#scene-trigger-badge').onclick = (e) => replayMenu(e.currentTarget);
}
