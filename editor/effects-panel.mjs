// The Effects panel: every transition, layer effect, stage look and stage event, as tiles to drag onto the stage, the timeline or a layer's
// Effects in the Properties panel (or click one to put it on what is selected). And a selected effect's settings, in the Properties panel:
// a stage look (its bar on the timeline), a stage event (its marker on the ruler) or a layer's In or Out transition (the ramp at an end of its bar).
//
//   tl.fx = { kind: 'look', g } | { kind: 'event', id } | { kind: 'trans', key, dir }   (and sc: the scene it is in)
//
// Where each kind can be dropped:
//   transition    on a layer: on the stage (the half of it it is dropped on: In or Out), on its bar in the timeline (its In or Out half),
//                 or on the In or Out well in its Effects
//   layer effect  on a layer: on the stage, on its row in the timeline, or anywhere on its Effects
//   text effect   on a text: on the stage, on its row in the timeline, or on its Text effects
//   stage look    on the stage (it starts at the playhead) or the timeline (it starts where it is dropped)
//   stage event   the same

import { STAGE_EVENTS, TRANSITIONS, TRANS_DUR, XPROPS, isNarrator } from '../shared/catalog.mjs';
import { $, $$ } from './util.mjs';
import { FX_GROUPS, FX_GROUP_HELP, LOOK_FADE, TRANS_HELP, cleanLookTimes, cleanTrans, fxOn, fxProps, lookSpan, sceneEvents, transEnd } from './animation.mjs';
import { dock, scene } from './state.mjs';
import { menuAt } from './lightbox.mjs';
import { stageEl, stageFrame } from './stage.mjs';
import { running } from './playback.mjs';
import { TL_NAME_W, addLook, canEdit, fmtT, layerName, layerOf, lookSettingCtl, lookTimesChanged, playT, r1, removeLook, renderTimeline, runLen, setLookSpan, tl, tlRows } from './timeline.mjs';
import { propViews } from './timeline-grid.mjs';
import { renderDetail, selectLayer } from './timeline-select.mjs';
import { applyPresence } from './layers.mjs';
import { toast } from './scenes-panel.mjs';
import { drawArtSel, layerBox } from './svg-filters.mjs';
import { saveSoon, showLayerNow, stageHit } from './property-edit.mjs';
import { previewTrans } from './svg-import.mjs';
import { STAGE_FX_GROUPS, STAGE_FX_HELP, fxControl, stageFxOn, stageFxProps } from './stage-looks.mjs';
import { addStageEvent, evControl, previewStageEvent, stageEventsChanged } from './stage-events.mjs';
import { openEffectExplorer } from './effect-explorer.mjs';
import { addTextFx, textFxItems } from './text-fx.mjs';

export const FX_MIME = 'application/x-edgar-fx';
var dragging = null; // the tile being dragged: { kind, key, label } (var: other files call in here before the end of this one is read)
var folded = new Set();

// ---- what is in the panel ----
const SECTIONS = [
  ['trans', 'Transitions', 'drop on a layer\'s In or Out'],
  ['layer', 'Layer effects', 'drop on a puppet or a piece of art'],
  ['text', 'Text effects', 'drop on a text'],
  ['look', 'Stage looks', 'drop on the stage or the timeline'],
  ['event', 'Stage events', 'drop on the stage or the timeline'],
];
function itemsOf(kind) {
  if (kind === 'trans') return TRANSITIONS.map(([key, label]) => ({ kind, key, label, icon: '⇄', help: TRANS_HELP[key] }));
  if (kind === 'layer') return FX_GROUPS.map(([key, label]) => ({ kind, key, label, icon: '✦', help: FX_GROUP_HELP[key] }));
  if (kind === 'text') return textFxItems().map((it) => ({ ...it, icon: 'T', help: `${it.help} (${it.group.toLowerCase()})` }));
  if (kind === 'look') return STAGE_FX_GROUPS.map(([key, label]) => ({ kind, key, label, icon: '☁', help: STAGE_FX_HELP[key] }));
  return Object.entries(STAGE_EVENTS).map(([key, d]) => ({ kind, key, label: d.label, icon: d.icon, help: d.help }));
}
const HOW = {
  trans: 'Drag onto a layer: on the stage, its bar in the timeline (the In or the Out half) or the In / Out well in its Effects. Or click it to use it on the selected layer.',
  layer: 'Drag onto a puppet or a piece of art: on the stage, its row in the timeline, or its Effects in the Properties panel. Or click it to put it on the selected layer.',
  text: 'Drag onto a text: on the stage, its row in the timeline, or its Text effects in the Properties panel. Or click it to put it on the selected text.',
  look: 'Drag onto the stage (it starts at the playhead) or the timeline (it starts where you drop it). Or click it to start it at the playhead.',
  event: 'Drag onto the stage (it happens at the playhead) or the timeline (it happens where you drop it). Or click it to add it at the playhead.',
};

/** The panel: a filter, and a foldable section of tiles for each kind. */
export function renderEffectsPanel() {
  const lib = $('#fx-lib');
  if (!lib) return;
  const q = ($('#fx-filter')?.value || '').trim().toLowerCase();
  lib.replaceChildren();
  for (const [kind, title, note] of SECTIONS) {
    const items = itemsOf(kind).filter((it) => !q || it.label.toLowerCase().includes(q));
    if (!items.length) continue;
    const sec = Object.assign(document.createElement('section'), { className: 'asset-group fx-group' + (folded.has(kind) && !q ? ' folded' : '') });
    sec.dataset.kind = kind;
    sec.innerHTML = `<div class="asset-head"><button class="asset-fold" title="Fold this list"><span>${folded.has(kind) && !q ? '▸' : '▾'}</span> ${title}</button><span class="h-note"></span></div><div class="fx-tiles"></div>`;
    $('.h-note', sec).textContent = note;
    $('.asset-fold', sec).onclick = () => { if (folded.has(kind)) folded.delete(kind); else folded.add(kind); renderEffectsPanel(); };
    const tiles = $('.fx-tiles', sec);
    for (const it of items) {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'fx-tile fx-' + kind, draggable: true, title: `${it.help || it.label}\n\n${HOW[kind]}` });
      b.innerHTML = '<span class="fx-tile-ic"></span><span class="fx-tile-label"></span>';
      $('.fx-tile-ic', b).textContent = it.icon;
      $('.fx-tile-label', b).textContent = it.label;
      b.addEventListener('dragstart', (e) => startDrag(e, it));
      b.addEventListener('dragend', endDrag);
      b.onclick = () => clickTile(it, b);
      tiles.appendChild(b);
    }
    lib.appendChild(sec);
  }
  if (!lib.children.length) lib.innerHTML = '<p class="hint">No effect has that name.</p>';
  const foot = Object.assign(document.createElement('div'), { className: 'fx-lib-foot' });
  const ex = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: '✨ Explore effects…', title: 'See every effect live on a sample, change its settings, then add it' });
  ex.onclick = () => { const L = tl.sel && scene ? layerOf(scene, tl.sel) : null; openEffectExplorer(L ? { L } : { tab: 'stage' }); };
  foot.appendChild(ex);
  lib.appendChild(foot);
}

// ---- dragging a tile ----
function startDrag(e, it) {
  if (running) { e.preventDefault(); return; }
  dragging = it;
  e.dataTransfer.setData(FX_MIME, `${it.kind}:${it.key}`);
  e.dataTransfer.setData('text/plain', it.label);
  e.dataTransfer.effectAllowed = 'copy';
  document.body.classList.add('fx-dragging', 'fx-dragging-' + it.kind);
  if (it.kind === 'trans') for (const bar of $$('#tl-grid .tl-bar[data-key]')) { // In and Out halves on each layer's bar
    if (!canEdit(layerOf(scene, bar.dataset.key))) continue;
    for (const dir of ['in', 'out']) {
      const z = Object.assign(document.createElement('i'), { className: 'tl-dropzone ' + dir, textContent: dir === 'in' ? 'In' : 'Out' });
      z.dataset.dir = dir;
      bar.appendChild(z);
    }
  }
}
function endDrag() {
  dragging = null;
  document.body.classList.remove('fx-dragging', ...SECTIONS.map(([k]) => 'fx-dragging-' + k));
  $$('#tl-grid .tl-dropzone').forEach((n) => n.remove());
  clearMarks();
}
const isFx = (e) => !!dragging && e.dataTransfer.types.includes(FX_MIME);
function clearMarks() {
  $$('.fx-drop-row, .tl-dropzone.on, .fx-over').forEach((n) => n.classList.remove('fx-drop-row', 'on', 'fx-over'));
  $('#timeline')?.classList.remove('fx-drop-time');
  stageFrame?.classList.remove('fx-drop-stage');
  for (const id of ['fx-tl-line', 'fx-stage-box', 'fx-stage-note']) { const n = document.getElementById(id); if (n) n.hidden = true; }
}

// ---- putting an effect on ----
const relayer = (L) => { showLayerNow(L); drawArtSel(); applyPresence(); saveSoon(); renderDetail(); renderTimeline(); };
const noScene = () => { if (scene) return false; toast('Select a scene first.'); return true; };
const heardOnly = (L) => { if (!isNarrator(L.cast)) return false; toast(`${layerName(L)} is only a voice: there is nothing to put an effect on.`); return true; };
/** Layer effect g on layer L, with its default settings (if it isn't on it already); L selected, so its settings show. */
function addLayerFx(L, g) {
  if (!L) { toast('Select a puppet or a piece of art first, or drag the effect onto one.'); return; }
  if (!canEdit(L)) { toast(`${layerName(L)} is locked.`); return; }
  if (heardOnly(L)) return;
  const p = L.item, label = FX_GROUPS.find(([k]) => k === g)?.[1] || g;
  if (tl.sel !== L.key) selectLayer(L.key);
  if (fxOn(p, g)) toast(`${layerName(L)} has ${label} already: its settings are under Effects.`);
  else {
    p.fx ||= {};
    for (const k of fxProps(g)) p.fx[k] = XPROPS[k].dflt;
    toast(`${label}: on ${layerName(L)}`);
  }
  relayer(L);
  dock?.reveal('properties');
}
/** Transition type as layer L's In or Out (dir), then its settings shown and the playhead run through it. */
function setTrans(L, type, dir) {
  if (!L) { toast('Select a puppet or a piece of art first, or drag the transition onto one.'); return; }
  if (!canEdit(L)) { toast(`${layerName(L)} is locked.`); return; }
  if (heardOnly(L)) return;
  const p = L.item, was = p.trans?.[dir];
  (p.trans ||= {})[dir] = { type, dur: was?.type === type ? was.dur : TRANS_DUR[type] };
  cleanTrans(p);
  showLayerNow(L); drawArtSel(); applyPresence(); saveSoon();
  selectFx({ kind: 'trans', key: L.key, dir });
  previewTrans(L, dir);
  toast(`${layerName(L)} ${dir === 'in' ? 'comes in' : 'goes'} with ${TRANSITIONS.find(([k]) => k === type)[1]}`);
}
/** Stage look g in the selected scene, from t; selected, so its settings show. */
function addLookAt(g, t) {
  if (noScene() || running) return;
  if (stageFxOn(scene.stageFx, g)) toast(`${STAGE_FX_GROUPS.find(([k]) => k === g)?.[1]} is on in this scene already: drag its bar's ends on the timeline to change when.`);
  else addLook(g, r1(Math.max(0, t)));
  selectFx({ kind: 'look', g });
}
function addEventAt(type, t) { if (noScene() || running) return; addStageEvent(type, Math.max(0, t)); } // (it selects the new event)
/** A drop target d ({ L } / { L, dir } / { t }) for tile it. */
function apply(it, d) {
  if (it.kind === 'layer') addLayerFx(d.L, it.key);
  else if (it.kind === 'text') { if (addTextFx(d.L, it.key)) dock?.reveal('properties'); }
  else if (it.kind === 'trans') setTrans(d.L, it.key, d.dir);
  else if (it.kind === 'look') addLookAt(it.key, d.t);
  else addEventAt(it.key, d.t);
}
/** A click on a tile: on the selected layer, or at the playhead. */
function clickTile(it, anchor) {
  if (noScene() || running) return;
  if (it.kind === 'look' || it.kind === 'event') { apply(it, { t: tl.t }); return; }
  const L = tl.sel ? layerOf(scene, tl.sel) : null;
  if (it.kind === 'layer' || it.kind === 'text' || !L) { apply(it, { L, dir: 'in' }); return; }
  menuAt(anchor, [
    { note: `${it.label} on ${layerName(L)}` },
    { label: 'Use as its In (how it comes in)', run: () => setTrans(L, it.key, 'in') },
    { label: 'Use as its Out (how it goes)', run: () => setTrans(L, it.key, 'out') },
  ]);
}

// ---- drop targets in the Properties panel (svg-import.mjs puts them on a layer's Effects box and its In / Out wells) ----
function target(node, ok, run) {
  node.addEventListener('dragover', (e) => { if (!isFx(e) || !ok(dragging)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; node.classList.add('fx-over'); });
  node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('fx-over'); });
  node.addEventListener('drop', (e) => { const it = dragging; node.classList.remove('fx-over'); if (!it || !ok(it)) return; e.preventDefault(); e.stopPropagation(); run(it); });
}
/** A layer's Effects box: a layer effect dropped on it goes on L. */
export function fxDropTarget(node, L) { target(node, (it) => it.kind === 'layer' && canEdit(L), (it) => addLayerFx(L, it.key)); }
/** A text's Text effects box: a text effect dropped on it goes on L. */
export function textFxDropTarget(node, L) { target(node, (it) => it.kind === 'text' && canEdit(L), (it) => addTextFx(L, it.key)); }
/** A layer's In or Out well: a transition dropped on it is L's In or Out. */
export function transDropTarget(node, L, dir) { target(node, (it) => it.kind === 'trans' && canEdit(L), (it) => setTrans(L, it.key, dir)); }

// ---- drops on the timeline ----
function tlTime(e) {
  const x = e.clientX - $('#tl-grid').getBoundingClientRect().left - TL_NAME_W;
  return x > 0 ? Math.min(tl.cur.view, r1(x / tl.cur.pps)) : 0;
}
function tlTarget(e) {
  const it = dragging;
  if (it.kind === 'look' || it.kind === 'event') return { t: tlTime(e) };
  const cell = e.target.closest?.('#tl-grid [data-key]'), L = cell && layerOf(scene, cell.dataset.key);
  if (!L || !canEdit(L) || (it.kind === 'text' && L.art?.type !== 'text')) return null;
  if (it.kind === 'layer' || it.kind === 'text') return { L };
  const z = e.target.closest('.tl-dropzone');
  if (z) return { L, dir: z.dataset.dir, z };
  const bar = $(`#tl-grid .tl-bar[data-key="${CSS.escape(L.key)}"]`);
  if (!bar) return null;
  const r = bar.getBoundingClientRect(), dir = e.clientX < r.left + r.width / 2 ? 'in' : 'out';
  return { L, dir, z: bar.querySelector('.tl-dropzone.' + dir) };
}
function markTimeline(d) {
  if (d.t != null) {
    const grid = $('#tl-grid'), line = document.getElementById('fx-tl-line') || grid.appendChild(Object.assign(document.createElement('div'), { id: 'fx-tl-line', className: 'fx-tl-line' }));
    if (line.parentNode !== grid) grid.appendChild(line);
    line.hidden = false;
    line.style.left = TL_NAME_W + d.t * tl.cur.pps + 'px';
    line.dataset.label = `${dragging.icon} ${dragging.label} at ${fmtT(d.t)}`;
    $('#timeline').classList.add('fx-drop-time');
  } else if (d.z) d.z.classList.add('on');
  else $$(`#tl-grid [data-key="${CSS.escape(d.L.key)}"]`).forEach((n) => n.classList.add('fx-drop-row'));
}

// ---- drops on the stage ----
/** The layer on the stage under the pointer: what is drawn there, else the front one whose box it is in. */
function stageLayer(e) {
  const hit = stageHit(e);
  if (hit) return layerOf(scene, hit.art ? 'a:' + hit.art : 'p:' + hit.puppet);
  const p = stagePt(e);
  return tlRows().find((L) => { const b = !L.item.off && layerBox(L); return b && inBox(b, p).inside; }) || null;
}
function stagePt(e) { const r = stageEl.getBoundingClientRect(), k = r.width / (stageEl.clientWidth || 1); return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k }; }
/** Point p (stage px) in layerBox b's own (turned) frame: u from -0.5 (its left) to 0.5, and whether it is inside. */
function inBox(b, p) {
  const th = (-b.rot * Math.PI) / 180, dx = p.x - b.cx, dy = p.y - b.cy, u = (dx * Math.cos(th) - dy * Math.sin(th)) / (b.w || 1), v = (dx * Math.sin(th) + dy * Math.cos(th)) / (b.h || 1);
  return { u, inside: Math.abs(u) <= 0.5 && Math.abs(v) <= 0.5 };
}
function stageTarget(e) {
  const it = dragging;
  if (it.kind === 'look' || it.kind === 'event') return { t: tl.t };
  const L = stageLayer(e);
  if (!L || !canEdit(L) || (it.kind === 'text' && L.art?.type !== 'text')) return null;
  const b = layerBox(L);
  if (it.kind === 'layer' || it.kind === 'text') return { L, b };
  return { L, b, dir: b && inBox(b, stagePt(e)).u > 0 ? 'out' : 'in' };
}
function markStage(d) {
  const note = document.getElementById('fx-stage-note') || stageEl.appendChild(Object.assign(document.createElement('div'), { id: 'fx-stage-note', className: 'fx-stage-note' }));
  note.hidden = false;
  if (d.t != null) {
    stageFrame.classList.add('fx-drop-stage');
    note.textContent = `${dragging.icon} ${dragging.label} at ${fmtT(d.t)} (the playhead)`;
    return;
  }
  note.textContent = dragging.kind === 'trans' ? `${dragging.label} as ${layerName(d.L)}'s ${d.dir === 'in' ? 'In' : 'Out'}` : `${dragging.label} on ${layerName(d.L)}`;
  if (!d.b) return;
  let box = document.getElementById('fx-stage-box');
  if (!box) {
    box = Object.assign(document.createElement('div'), { id: 'fx-stage-box', className: 'fx-stage-box' });
    box.innerHTML = '<i class="in">In</i><i class="out">Out</i>';
    stageEl.appendChild(box);
  }
  box.hidden = false;
  box.classList.toggle('halves', dragging.kind === 'trans');
  $('.in', box).classList.toggle('on', d.dir === 'in'); $('.out', box).classList.toggle('on', d.dir === 'out');
  Object.assign(box.style, { left: d.b.cx + 'px', top: d.b.cy + 'px', width: Math.max(24, d.b.w) + 'px', height: Math.max(24, d.b.h) + 'px', transform: `translate(-50%, -50%) rotate(${d.b.rot}deg)` });
}

/** Drag and drop on the timeline and the stage. */
function dropZone(node, find, mark) {
  node.addEventListener('dragover', (e) => {
    if (!isFx(e)) return;
    clearMarks();
    const d = !running && scene ? find(e) : null;
    if (!d) { e.dataTransfer.dropEffect = 'none'; return; }
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
    mark(d);
  });
  node.addEventListener('dragleave', (e) => { if (dragging && !node.contains(e.relatedTarget)) clearMarks(); });
  node.addEventListener('drop', (e) => {
    const it = dragging;
    if (!it || !isFx(e)) return;
    const d = !running && scene ? find(e) : null;
    clearMarks();
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    apply(it, d);
  });
}

// ---- a selected effect's settings, in the Properties panel ----
/** Select an effect (null: none), so its settings show in the Properties panel. A transition selects its layer too. */
export function selectFx(fx) {
  if (fx?.kind === 'trans' && tl.sel !== fx.key) selectLayer(fx.key);
  tl.fx = fx && scene ? { ...fx, sc: scene } : null;
  renderTimeline();
  renderFxProps();
  if (tl.fx) dock?.reveal('properties');
}
/** tl.fx, if it is still there (in the selected scene); else null. */
function liveFx() {
  const fx = tl.fx;
  const ok = fx && scene && fx.sc === scene && (
    fx.kind === 'look' ? stageFxOn(scene.stageFx, fx.g)
      : fx.kind === 'event' ? sceneEvents(scene).some((x) => x.id === fx.id)
        : !!layerOf(scene, fx.key)?.item.trans?.[fx.dir]);
  if (!ok) tl.fx = null;
  return tl.fx;
}
const back = () => { tl.fx = null; renderDetail(); renderTimeline(); };
export function renderFxProps() {
  const box = $('#fx-props');
  if (!box) return;
  const fx = liveFx();
  box.closest('.properties-panel')?.classList.toggle('fx-mode', !!fx);
  box.replaceChildren();
  if (!fx) return;
  if (fx.kind === 'look') lookProps(box, fx.g);
  else if (fx.kind === 'event') eventProps(box, sceneEvents(scene).find((x) => x.id === fx.id));
  else transProps(box, layerOf(scene, fx.key), fx.dir);
}
function head(box, kind, title, help, backLabel) {
  box.innerHTML = `<div class="fx-props-head"><span class="fx-props-kind"></span><button type="button" class="link fx-back"></button></div><h3></h3><p class="hint"></p>`;
  $('.fx-props-kind', box).textContent = kind;
  $('.fx-back', box).textContent = backLabel;
  $('.fx-back', box).onclick = back;
  $('h3', box).textContent = title;
  $('.hint', box).textContent = help || '';
}
function buttons(box, list) {
  const row = Object.assign(document.createElement('div'), { className: 'row wrap fx-props-acts' });
  for (const [label, run, cls] of list) {
    if (!label) { row.appendChild(Object.assign(document.createElement('span'), { className: 'spacer' })); continue; }
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'small ' + (cls || ''), textContent: label });
    b.onclick = run;
    row.appendChild(b);
  }
  box.appendChild(row);
}
/** A stage look: when it starts and stops and its fades, then its settings (each can be animated). */
function lookProps(box, g) {
  const label = STAGE_FX_GROUPS.find(([h]) => h === g)?.[1] || g;
  head(box, 'Stage look', `☁ ${label}`, STAGE_FX_HELP[g], 'Done');
  const when = Object.assign(document.createElement('div'), { className: 'fxx-ctls lk-when' }), set = Object.assign(document.createElement('div'), { className: 'fxx-ctls lk-set' });
  const h1 = Object.assign(document.createElement('h4'), { textContent: 'When' }), h2 = document.createElement('h4');
  h2.innerHTML = 'Settings <small>⏱ animates one · ◆ keys it at the playhead</small> <small class="lk-at"></small>';
  box.append(h1, when, h2, set);
  const end = runLen(scene), top = Math.max(Math.ceil(tl.cur.view || end + 3), Math.ceil(lookSpan(scene, g).b ?? 0));
  const drawWhen = () => {
    when.replaceChildren();
    const sp = lookSpan(scene, g), o = () => ({ ...(scene.lookTimes?.[g] || {}) }), put = (x) => { scene.lookTimes = { ...(scene.lookTimes || {}), [g]: x }; cleanLookTimes(scene); lookTimesChanged(); };
    when.appendChild(fxControl({ label: 'Starts at', lim: [0, top], step: 0.1, unit: 's', help: 'When it starts, in seconds from the start of the scene: 0 for from the start' }, sp.a, (x) => { setLookSpan(g, x, lookSpan(scene, g).b); lookTimesChanged(); }));
    when.appendChild(fxControl({ label: 'Fade in', lim: [0, 10], step: 0.1, unit: 's', help: 'How long it takes to come in, from when it starts: 0 to cut straight in' }, sp.fi, (x) => put({ ...o(), fadeIn: x })));
    when.appendChild(fxControl({ label: 'Stops at', lim: [0, top], step: 0.1, unit: 's', help: `When it has gone, in seconds from the start of the scene. At the scene's end (${fmtT(end)}) it stays on until the end` }, sp.b ?? end, (x) => { setLookSpan(g, lookSpan(scene, g).a, Math.max(x, lookSpan(scene, g).a + 0.1)); lookTimesChanged(); }));
    when.appendChild(fxControl({ label: 'Fade out', lim: [0, 10], step: 0.1, unit: 's', help: 'How long it takes to go, before it stops: 0 to cut straight out. (With no stop it stays to the end.)' }, +(scene.lookTimes?.[g]?.fadeOut ?? LOOK_FADE), (x) => put({ ...o(), fadeOut: x })));
  };
  drawWhen();
  for (const k of stageFxProps(g)) set.appendChild(lookSettingCtl(k));
  const at = $('.lk-at', h2), syncAt = () => { at.textContent = `at ${fmtT(playT())}`; };
  propViews.add({ el: at, sync: syncAt });
  syncAt();
  buttons(box, [
    ['Whole scene', () => { if (scene.lookTimes) { delete scene.lookTimes[g]; cleanLookTimes(scene); } lookTimesChanged(); drawWhen(); }],
    [null],
    ['Take it off', () => { tl.fx = null; removeLook(g); renderDetail(); }, 'danger-text'],
  ]);
}
/** A stage event: when, how long, its own settings; see it, or take it away. */
function eventProps(box, ev) {
  const d = STAGE_EVENTS[ev.type];
  head(box, 'Stage event', `${d.icon} ${d.label}`, d.help, 'Done');
  const ctls = Object.assign(document.createElement('div'), { className: 'fxx-ctls' });
  box.appendChild(ctls);
  ctls.appendChild(fxControl({ label: 'At', lim: [0, Math.max(60, Math.ceil(ev.t + 10))], step: 0.1, unit: 's', help: 'When it happens, in seconds from the start of the scene' }, ev.t, (x) => { ev.t = r1(x); stageEventsChanged(); }));
  ctls.appendChild(fxControl({ label: 'Length', lim: [0.1, 10], step: 0.05, unit: 's', help: 'How long it lasts' }, ev.dur, (x) => { ev.dur = x; stageEventsChanged(); }));
  for (const [k, p] of Object.entries(d.props)) ctls.appendChild(evControl(p, ev[k], (x) => { ev[k] = x; stageEventsChanged(); }));
  buttons(box, [
    ['▶ See it', () => previewStageEvent(ev)],
    [null],
    ['Remove', () => { scene.events = sceneEvents(scene).filter((x) => x !== ev); tl.fx = null; stageEventsChanged(); renderDetail(); }, 'danger-text'],
  ]);
}
/** A layer's In or Out transition: how long it takes; see it, or take it off. Another transition dropped on it replaces it. */
function transProps(box, L, dir) {
  const p = L.item, x = p.trans[dir], label = TRANSITIONS.find(([k]) => k === x.type)[1];
  head(box, `${layerName(L)} · ${dir === 'in' ? 'In transition' : 'Out transition'}`, `⇄ ${label}`, TRANS_HELP[x.type], `← ${layerName(L)}`);
  const fs = Object.assign(document.createElement('fieldset'), { className: 'fxx-ctls lock-fs', disabled: !canEdit(L) });
  box.appendChild(fs);
  fs.appendChild(fxControl({ label: 'Duration', lim: [0.1, 10], step: 0.1, unit: 's', help: 'How long it takes, in seconds' }, x.dur, (v) => { x.dur = v; cleanTrans(p); showLayerNow(L); applyPresence(); saveSoon(); renderTimeline(); }));
  if (dir === 'out' && transEnd(p, scene) == null) box.insertAdjacentHTML('beforeend', '<p class="hint">Give it an Out time (or the scene a set length) to play this.</p>');
  const swap = Object.assign(document.createElement('div'), { className: 'fx-well set', title: 'Drop another transition here from the Effects panel to use it instead' });
  swap.innerHTML = '<span class="fx-well-empty">Drop another transition here to change it</span>';
  transDropTarget(swap, L, dir);
  box.appendChild(swap);
  buttons(box, [
    ['▶ See it', () => previewTrans(L, dir)],
    [null],
    ['Take it off', () => { if (!canEdit(L)) return; delete p.trans[dir]; cleanTrans(p); tl.fx = null; relayer(L); }, 'danger-text'],
  ]);
}

/** The wiring this part of the page needs (app.js calls it after the stage looks are set up). */
export function setupEffectsPanel() {
  renderEffectsPanel();
  $('#fx-filter')?.addEventListener('input', renderEffectsPanel);
  dropZone($('#timeline'), tlTarget, markTimeline);
  dropZone(stageFrame, stageTarget, markStage);
  document.addEventListener('drop', () => { if (dragging) clearMarks(); });
}
