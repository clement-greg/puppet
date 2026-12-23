// The Scenes panel: the scene cards and audio tracks (the composer), adding and reordering scenes, and the selected scene's trigger, transition and settings.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { SCENE_DIRS, SCENE_TRANS, SCENE_TRANS_DUR } from '../shared/catalog.mjs';
import { $, $$, uid } from './util.mjs';
import { newScene } from './composition.mjs';
import { SCENE_TRANS_HELP, SCENE_TRANS_ICON, cleanSceneTrans, sceneStops, sceneTrans, transHasDir } from './animation.mjs';
import { comp, dock, scene, selectedTrack, setSelectedTrack, soundFiles } from './state.mjs';
import { remember, settings } from './store.mjs';
import { menuAt, ui } from './lightbox.mjs';
import { save } from './shows.mjs';
import { actorsEl, endSceneTrans, playSceneTrans, stageEl, stageSnapshot, syncOver } from './stage.mjs';
import { audio, present, run, running } from './playback.mjs';
import { nextShown, sceneBefore } from './scene-order.mjs';
import { EYE_OFF, EYE_ON, castOf, fmtT, layerOf, renderTimeline, runLen, sceneIndex, tl, trackMoved } from './timeline.mjs';
import { startAt, stopAt } from './track-time.mjs';
import { selectLayer } from './timeline-select.mjs';
import { applyPresence, renderSceneHead, selectScene, triggerText } from './layers.mjs';
import { renderStageFx } from './stage-looks.mjs';
import { placeArt, showArt } from './svg-filters.mjs';
import { artEls } from './art.mjs';
import { renderTrackEdit } from './library.mjs';

// ---- trigger (the selected scene's settings in the Scenes panel) ----
export function renderTrigger() {
  const t = scene?.trigger || { type: 'click', delay: 2 };
  $$('#trigger-pick input[name=trigger]').forEach((r) => { r.checked = r.value === t.type; r.disabled = !scene; });
  $('#trigger-delay').value = t.delay ?? 2;
  const r = scene?.repeat, kind = r === 'forever' ? 'forever' : r > 1 ? 'times' : 'once';
  $$('#repeat-pick input[name=repeat]').forEach((x) => { x.checked = x.value === kind; x.disabled = !scene; });
  $('#repeat-times').value = r > 1 ? r : 2;
}


// ---- the transition into the selected scene (in the Scenes panel) ----
const transPick = $('#sc-trans-pick');
export function renderSceneTrans() {
  fillTransPick();
  const x = sceneTrans(scene), type = x?.type || 'none';
  for (const b of transPick.children) { b.classList.toggle('on', b.dataset.k === type); b.setAttribute('aria-checked', b.dataset.k === type); b.disabled = !scene; }
  const now = $('#sc-trans-now');
  now.classList.toggle('none', !x);
  now.innerHTML = x ? `<span class="st-ic">${SCENE_TRANS_ICON[x.type]}</span><span class="st-l"></span>` : '<span class="st-l">None</span>';
  $('.st-l', now).textContent ||= SCENE_TRANS.find(([k]) => k === x.type)[1];
  now.title = x ? SCENE_TRANS_HELP[x.type] : '';
  $('#sc-trans-explore').disabled = !scene;
  if (!scene) closeTransPick();
  $('#sc-trans-opts').hidden = !x;
  $('#sc-trans-dir').hidden = !x || !transHasDir(x.type);
  if (x) { $('#sc-trans-dir').value = x.dir || 'right'; $('#sc-trans-dur').value = x.dur; }
  renderStageFx();
}
/** The gallery of every scene transition, as a popover under the Explore button. */
function openTransPick() {
  const btn = $('#sc-trans-explore');
  transPick.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  const r = btn.getBoundingClientRect(), w = transPick.offsetWidth, h = transPick.offsetHeight;
  transPick.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px`;
  transPick.style.top = `${r.bottom + 4 + h <= innerHeight - 8 ? r.bottom + 4 : Math.max(8, r.top - 4 - h)}px`;
  (transPick.querySelector('button.on') || transPick.firstElementChild)?.focus();
}
function closeTransPick() {
  if (transPick.hidden) return;
  transPick.hidden = true;
  $('#sc-trans-explore').setAttribute('aria-expanded', 'false');
}
/** Show a scene's transition on the stage in the editor: from the scene before (as it is near its end), or from black for the first. */
function previewSceneTrans(sc) {
  const x = sceneTrans(sc);
  if (!x || running || sc !== scene) return;
  const prev = sceneBefore(comp.scenes, sc);
  endSceneTrans();
  let ghost;
  if (prev) {
    const t = prev.duration > 0 ? Math.max(0, prev.duration - 0.6) : 0;
    showArt(prev); syncOver(prev, { place: true }); applyPresence(prev, t);
    for (const [id, el] of artEls) { const p = prev.art?.find((q) => q.id === id); if (p) placeArt(el, p, t); }
    ghost = stageSnapshot();
    showArt(sc); syncOver(sc, { place: true }); applyPresence();
  } else ghost = stageSnapshot(true);
  for (const n of actorsEl.querySelectorAll('.stage-art')) if (!artEls.has(n.dataset.id)) n.remove(); // (the scene before's art, still fading out)
  for (const el of artEls.values()) el.style.transition = 'none';
  stageEl.appendChild(ghost);
  playSceneTrans(x, ghost).then(() => { for (const el of artEls.values()) el.style.transition = ''; });
}


// ---- scenes: add, duplicate, delete, reorder ----
function addScene(after = scene) {
  const s = newScene(`Scene ${comp.scenes.length + 1}`, '', comp.cast[0]?.id ?? null);
  const at = after ? comp.scenes.indexOf(after) + 1 : comp.scenes.length;
  comp.scenes.splice(at, 0, s);
  save(); selectScene(s);
  $('#scene-name').focus(); $('#scene-name').select();
}
function duplicateScene(s = scene) {
  if (!s) return;
  const copy = { ...structuredClone(s), id: uid(), name: s.name + ' (copy)' };
  comp.scenes.splice(comp.scenes.indexOf(s) + 1, 0, copy);
  save(); selectScene(copy);
}
/** Hide scene s (the show skips it; it stays here to edit and play) or bring it back. */
function toggleSceneHidden(s = scene) {
  if (!s) return;
  if (s.hidden) delete s.hidden; else s.hidden = true;
  save(); renderSceneHead(); renderComposer(); renderConfigHead(); renderTimeline();
  if (s.hidden && nextShown(comp.scenes, 0) < 0) toast('Every scene is hidden now: there is nothing to present.');
}
async function deleteScene(s = scene) {
  if (!s) return;
  if (!(await ui.confirm(`Delete the scene "${s.name}"?`, { title: 'Delete scene', ok: 'Delete', danger: true }))) return;
  const k = comp.scenes.indexOf(s);
  // tracks that started or ended on it move to its neighbour
  const nb = comp.scenes[k + 1] || comp.scenes[k - 1];
  for (const t of comp.tracks) { if (t.from === s.id) { t.from = nb?.id; delete t.start; } if (t.to === s.id) { t.to = (comp.scenes[k - 1] || nb)?.id; delete t.end; } }
  comp.scenes.splice(k, 1);
  save();
  selectScene(comp.scenes[Math.min(k, comp.scenes.length - 1)] || null);
}


// ---- the composer: scenes in order, and audio tracks under the scenes they span ----
// cards run along a row when the panel is wide (docked top / bottom) and down a column when it is narrow (docked left / right)
const CARD_W = 168, CARD_H = 92, composerEl = $('#composer');
let vert = false;
const geo = () => (vert ? { len: CARD_H, gap: 8 } : { len: CARD_W, gap: 14 });
function detectOrientation() { const w = composerEl.clientWidth; if (w) vert = vert ? w < 580 : w < 520; }
export const clean = (text) => String(text).replace(/\[[^\]]*\]\s*/g, '').replace(/\s+/g, ' ').trim();
/** A scene's words for its card: its lines in time order (with who says them when more than one puppet talks). */
const preview = (s) => {
  const lines = (s.lanes || []).flatMap((l) => (l.clips || []).filter((c) => c.kind === 'say' && clean(c.text)).map((c) => ({ t: c.t, who: l.who, text: clean(c.text) }))).sort((a, b) => a.t - b.t);
  const many = new Set(lines.map((x) => x.who)).size > 1;
  return lines.map((x) => (many ? `${castOf(x.who)?.name || '?'}: ` : '') + x.text).join(' · ');
};
let playingIndex = -1;
export function markPlaying(i) { playingIndex = i; $$('.scene-card').forEach((c, k) => c.classList.toggle('playing', k === i)); }

export function renderComposer() {
  const row = $('#scene-row');
  row.innerHTML = '';
  detectOrientation();
  composerEl.classList.toggle('vert', vert);
  composerEl.style.setProperty('--card-w', CARD_W + 'px');
  composerEl.style.setProperty('--card-h', CARD_H + 'px');
  composerEl.style.setProperty('--gap', geo().gap + 'px');
  const before = (e, r) => (vert ? e.clientY < r.top + r.height / 2 : e.clientX < r.left + r.width / 2);
  comp.scenes.forEach((s, i) => {
    const card = document.createElement('div');
    card.className = 'scene-card' + (s === scene ? ' active' : '') + (i === playingIndex ? ' playing' : '') + (s.hidden ? ' off' : '');
    card.draggable = true;
    card.dataset.i = i;
    const t = s.trigger || { type: 'click' };
    const trig = t.type === 'auto' ? '⏵ auto' : t.type === 'delay' ? `⏱ ${+t.delay || 0}s` : '🖱 click';
    card.innerHTML = `<div class="sc-top"><span class="sc-num">${i + 1}</span><span class="sc-name"></span><button type="button" class="sc-eye" title="${s.hidden ? 'Hidden: skipped when presenting. Click to unhide it' : 'Hide this scene: it is skipped when presenting'}" aria-label="Hidden from the show" aria-pressed="${!!s.hidden}">${s.hidden ? EYE_OFF : EYE_ON}</button></div><div class="sc-text"></div><div class="sc-trig"></div>`;
    $('.sc-name', card).textContent = s.name || 'Untitled';
    $('.sc-text', card).textContent = preview(s) || '(actions only)';
    const st = sceneTrans(s);
    const nStops = sceneStops(s).length;
    $('.sc-trig', card).textContent = (st ? '✦ ' : '') + trig + (s.duration > 0 ? ` · ${+(+s.duration).toFixed(1)}s` : '') + (nStops ? ` · ⏸ ${nStops}` : '') + (s.repeat === 'forever' ? ' · 🔁 ∞' : s.repeat > 1 ? ` · 🔁 ×${s.repeat}` : '');
    if (st) card.dataset.trans = SCENE_TRANS.find(([k]) => k === st.type)[1];
    $('.sc-trig', card).title = 'How the show moves on after this scene: click to change it';
    card.title = `${s.name}\n${s.hidden ? 'hidden: skipped when presenting, ' : ''}${st ? `comes in with ${card.dataset.trans} (${st.dur} s), ` : ''}${s.duration > 0 ? `runs ${+(+s.duration).toFixed(1)} s, ` : ''}${nStops ? `holds at ${nStops} click stop${nStops === 1 ? '' : 's'}, ` : ''}${triggerText(t, s.repeat)}`;
    card.onclick = () => { showSceneConfig(s); dock?.reveal('properties'); }; // (a card brings its settings up in the Properties panel)
    $('.sc-trig', card).onclick = (e) => { e.stopPropagation(); showSceneConfig(s); focusConfig(); };
    $('.sc-eye', card).onclick = (e) => { e.stopPropagation(); toggleSceneHidden(s); };
    $('.sc-eye', card).ondblclick = (e) => e.stopPropagation();
    card.ondblclick = () => { $('#scene-name').focus(); $('#scene-name').select(); };
    card.oncontextmenu = (e) => { e.preventDefault(); selectScene(s); menuAt(card, [
      { label: 'Play this scene', run: () => run(i, { only: true }) },
      ...(s.hidden ? [] : [{ label: 'Present from here', run: () => present(i) }]),
      { label: s.hidden ? 'Unhide scene' : 'Hide scene', run: () => toggleSceneHidden(s) },
      null,
      { label: 'New scene after this', run: () => addScene(s) },
      { label: 'Duplicate', run: () => duplicateScene(s) },
      { label: 'Delete…', danger: true, run: () => deleteScene(s) },
    ]); };
    // drag to reorder
    card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-edgar-scene', String(i)); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
    card.addEventListener('dragend', () => { card.classList.remove('dragging'); $$('.scene-card').forEach((c) => c.classList.remove('drop-before', 'drop-after')); });
    card.addEventListener('dragover', (e) => {
      if (![...e.dataTransfer.types].includes('application/x-edgar-scene')) return;
      e.preventDefault();
      const r = card.getBoundingClientRect(), bf = before(e, r);
      $$('.scene-card').forEach((c) => c.classList.remove('drop-before', 'drop-after'));
      card.classList.add(bf ? 'drop-before' : 'drop-after');
    });
    card.addEventListener('drop', (e) => {
      const from = +e.dataTransfer.getData('application/x-edgar-scene');
      if (!Number.isFinite(from)) return;
      e.preventDefault();
      const r = card.getBoundingClientRect();
      let to = i + (before(e, r) ? 0 : 1);
      const [moved] = comp.scenes.splice(from, 1);
      if (from < to) to--;
      comp.scenes.splice(to, 0, moved);
      save(); renderComposer(); renderSceneHead();
    });
    row.appendChild(card);
  });
  const add = document.createElement('button');
  add.className = 'scene-add';
  add.textContent = '+';
  add.title = 'Add a scene at the end';
  add.onclick = () => addScene(comp.scenes[comp.scenes.length - 1]);
  row.appendChild(add);
  renderTracks();
}

/** The audio tracks' bars beside (or under) the scene cards. Tracks that don't play at the same time share a lane, so the lanes only take
 *  as much room as the most tracks that play at once, however many scenes and tracks the show has. */
export function renderTracks() {
  const lanes = $('#track-lanes'), scrolled = lanes.scrollLeft;
  lanes.innerHTML = '';
  const n = comp.scenes.length, { len, gap } = geo(), step = len + gap;
  const [at, along, coord] = vert ? ['top', 'height', 'clientY'] : ['left', 'width', 'clientX'];
  const bars = []; // { bar, p, q }: each track's bar, and where it is drawn from and to
  for (const t of comp.tracks) {
    const bar = document.createElement('div');
    bar.className = 'track-bar' + (t === selectedTrack ? ' active' : '') + (soundFiles.some((f) => f.file === t.file) ? '' : ' missing');
    // a card stands for its scene's whole run, so a track that starts or stops partway through a scene has its end partway along the card
    const ends = () => {
      const [a, b] = audio.span(t), la = runLen(comp.scenes[a]), lb = runLen(comp.scenes[b]);
      return { a, b, ta: Math.max(0, Math.min(la, +t.start || 0)), tb: +t.end > 0 ? Math.min(lb, +t.end) : lb, la, lb };
    };
    const place = () => {
      const { a, b, ta, tb, la, lb } = n ? ends() : { a: 0, b: 0, ta: 0, tb: 1, la: 1, lb: 1 };
      const p = a * step + (ta / la) * len, q = b * step + (tb / lb) * len;
      const size = Math.max(22, q - p);
      bar.style[at] = p + 'px'; bar.style[along] = size + 'px';
      return { bar, p, q: p + size };
    };
    const says = (side) => {
      const { a, b, ta, tb } = ends();
      return side === 'l' ? `scene ${a + 1}${ta > 0 ? ` at ${fmtT(ta)}` : ''}` : `${+t.end > 0 ? '' : 'the end of '}scene ${b + 1}${+t.end > 0 ? ` at ${fmtT(tb)}` : ''}`;
    };
    bars.push(place());
    bar.innerHTML = `<span class="grip l" title="Drag: when it starts (any time in a scene; it sticks to the scenes' edges)"></span><span class="tb-name"></span><span class="grip r" title="Drag: when it stops (any time in a scene; it sticks to the scenes' edges)"></span>`;
    $('.tb-name', bar).textContent = `♪ ${t.name}${t.loop ? ' ⟳' : ''}`;
    if (n) bar.title = `${t.name}: plays from ${says('l')} to ${says('r')}`;
    bar.onclick = (e) => { if (!e.target.classList.contains('grip')) { setSelectedTrack(t); renderTracks(); renderTrackEdit(); dock?.reveal('properties'); renderTimeline(); } };
    for (const side of ['l', 'r']) {
      const grip = $('.grip.' + side, bar);
      grip.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        grip.setPointerCapture(e.pointerId);
        const laneX = bar.parentElement.getBoundingClientRect()[at], SNAP = len / 16;
        const r = bar.getBoundingClientRect(), off = e[coord] - (side === 'l' ? r[at] : r[vert ? 'bottom' : 'right']); // (the grip is held a little inside the bar's end)
        let moved = false;
        const move = (ev) => {
          if (!moved && Math.abs(ev[coord] - e[coord]) < 3) return;
          moved = true;
          bar.style.zIndex = 1; // (over the others in its lane, until it is let go and the lanes are worked out again)
          const x = ev[coord] - laneX - off, k = Math.max(0, Math.min(n - 1, Math.floor((x + gap / 2) / step))), px = Math.max(0, Math.min(len, x - k * step));
          const run = runLen(comp.scenes[k]), sec = px < SNAP ? 0 : px > len - SNAP ? run : (px / len) * run;
          const { a, b, ta, tb } = ends();
          if (side === 'l') { // (never past its other end)
            if (sec === run && k < b) startAt(comp.scenes, t, k + 1);
            else if (k < b || (k === b && sec <= tb - 0.1)) startAt(comp.scenes, t, k, Math.min(sec, run - 0.1));
          } else if (sec === 0 && k > a) stopAt(comp.scenes, t, k - 1);
          else if (k > a || (k === a && sec >= ta + 0.1)) stopAt(comp.scenes, t, k, sec === run ? null : sec);
          place();
          $('.tb-name', bar).textContent = `${side === 'l' ? 'from' : 'to'} ${says(side)}`;
        };
        const up = () => { grip.removeEventListener('pointermove', move); if (moved) trackMoved(); };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', up, { once: true });
      });
    }
  }
  const laneEnds = []; // where the last bar in each lane ends
  for (const { bar, p, q } of bars.sort((x, y) => x.p - y.p)) {
    let k = laneEnds.findIndex((end) => end <= p + 0.5);
    if (k < 0) {
      k = laneEnds.length;
      const lane = document.createElement('div');
      lane.className = 'track-lane';
      lane.style[along] = Math.max(1, n) * step - gap + 'px';
      lanes.appendChild(lane);
    }
    laneEnds[k] = q;
    lanes.children[k].appendChild(bar);
  }
  lanes.scrollLeft = scrolled;
  if (!comp.tracks.length) lanes.innerHTML = '<div class="lane-empty" title="Add music or sound that plays under a run of scenes">No audio tracks. Drop a sound on the timeline, or use + Track on a sound in the Assets panel, to add music that plays under a run of scenes.</div>';
}


// ---- the selected scene's (or audio track's) settings, in the Properties panel when no layer is selected ----
/** Scene s's settings in the Properties panel: select it, or (already selected) let go of the layer, effect or track that was showing there. */
function showSceneConfig(s) {
  if (s !== scene) { selectScene(s); return; }
  if (selectedTrack) { setSelectedTrack(null); renderTracks(); renderTrackEdit(); }
  if (tl.sel || tl.multi.size || tl.fx) selectLayer(null);
}
/** The block's title, which of its two forms shows (the scene's, or the selected track's: ✕ goes back), and whether it shows at all:
 *  a selected track takes the Properties panel over, and the scene's settings are there when no layer (or effect) is selected. */
export function renderConfigHead() {
  const t = comp.tracks.includes(selectedTrack) ? selectedTrack : null;
  $('#sc-cfg-title').textContent = t ? `Track: ${t.name}` : scene ? `Scene ${sceneIndex() + 1}: ${scene.name || 'Untitled'}` : 'No scene yet';
  $('#btn-scene-hide').textContent = scene?.hidden ? 'Unhide scene' : 'Hide scene';
  $('#scene-cfg').hidden = !!t; $('#track-edit').hidden = !t; $('#sc-cfg-back').hidden = !t;
  $$('#scene-cfg button, #scene-cfg input').forEach((n) => { n.disabled = !scene; });
  const layer = scene && ((tl.sel && layerOf(scene, tl.sel)) || tl.multi.size > 1);
  const show = !!t || !layer;
  $('#scene-config').hidden = !show;
  $('.properties-panel').classList.toggle('track-mode', !!t);
  if (show) $('#props-hint').hidden = true; // (the scene's settings say what to do instead)
}
/** Show the settings: bring the Properties panel forward, and put the cursor in the form. */
export function focusConfig() {
  dock?.reveal('properties');
  requestAnimationFrame(() => {
    $('#scene-config').scrollIntoView({ block: 'nearest' });
    (selectedTrack ? $('#track-edit .t-name') : $('#trigger-pick input:checked') || $('#trigger-pick input'))?.focus();
  });
}
/** Bring the Assets panel forward, with one of its lists unfolded. */
export function showAssets(group, reveal = true) {
  if (reveal) dock?.reveal('assets');
  const g = $(`.asset-group[data-group="${group}"]`);
  if (g) { setFolded(g, false); g.scrollIntoView({ block: 'nearest' }); }
}
const assetFolds = { ...(settings.assetFolds || {}) };
function setFolded(g, folded) {
  g.classList.toggle('folded', folded);
  $('.asset-fold span', g).textContent = folded ? '▸' : '▾';
  if (folded) assetFolds[g.dataset.group] = true; else delete assetFolds[g.dataset.group];
  remember('assetFolds', { ...assetFolds });
}
/**
 * One row of the Assets list: a thumbnail, a name and a line of detail, and buttons on the right. The whole row drags (drag: [mime, value]).
 * thumb: a node or text. acts: [{ text, title, run }].
 */
export function assetRow({ thumb, name, meta = '', title = '', drag, run, acts = [], active = false }) {
  const li = document.createElement('li');
  li.className = 'asset-row' + (active ? ' active' : '');
  li.title = title; li.dataset.q = `${name} ${meta}`.toLowerCase();
  li.innerHTML = '<span class="asset-thumb"></span><span class="asset-info"><span class="asset-name"></span><span class="asset-meta"></span></span><span class="asset-acts"></span>';
  const th = $('.asset-thumb', li);
  if (typeof thumb === 'string') th.textContent = thumb; else if (thumb) th.appendChild(thumb);
  $('.asset-name', li).textContent = name;
  $('.asset-meta', li).textContent = meta;
  for (const a of acts) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'small asset-act ' + (a.cls || ''), textContent: a.text, title: a.title || '' });
    b.onclick = (e) => { e.stopPropagation(); a.run(e); };
    $('.asset-acts', li).appendChild(b);
  }
  if (drag) { li.draggable = true; li.ondragstart = (e) => { e.dataTransfer.setData(drag[0], drag[1]); e.dataTransfer.effectAllowed = 'copy'; }; }
  if (run) { li.tabIndex = 0; li.onclick = run; li.onkeydown = (e) => { if (e.target === li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); run(e); } }; }
  return li;
}
export const assetEmpty = (text) => Object.assign(document.createElement('li'), { className: 'asset-empty', textContent: text });
/** The filter box hides the rows that don't match, in every list. */
export function filterAssets() {
  const q = $('#asset-filter').value.trim().toLowerCase();
  for (const n of $$('#asset-list .asset-row')) n.hidden = !!q && !n.dataset.q.includes(q);
}
/** A short message that fades by itself. */
/** A short note at the bottom of the page. action: { label, run } adds a button to it (and keeps it up a little longer). */
export function toast(text, action = null) {
  $('.toast')?.remove();
  const t = Object.assign(document.createElement('div'), { className: 'toast', role: 'status', textContent: text });
  if (action) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'toast-act', textContent: action.label });
    b.onclick = () => { t.remove(); action.run(); };
    t.appendChild(b);
  }
  document.body.appendChild(t);
  const ms = action ? 7000 : 4200;
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 600);
}


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupScenesPanel1() {
  $('#trigger-pick').addEventListener('change', (e) => {
    if (!scene) return;
    const type = $('#trigger-pick input[name=trigger]:checked')?.value || 'click';
    scene.trigger = { type, delay: Math.max(0, parseFloat($('#trigger-delay').value) || 0) };
    if (e.target.id === 'trigger-delay') { scene.trigger.type = 'delay'; renderTrigger(); }
    save(); renderSceneHead(); renderComposer();
  });
  $('#trigger-delay').addEventListener('input', (e) => $('#trigger-pick').dispatchEvent(new Event('change', { bubbles: true })) || e);
  $('#repeat-pick').addEventListener('change', (e) => {
    if (!scene) return;
    const kind = e.target.id === 'repeat-times' ? 'times' : $('#repeat-pick input[name=repeat]:checked')?.value || 'once';
    const n = Math.min(999, Math.max(2, Math.round(parseFloat($('#repeat-times').value) || 2)));
    scene.repeat = kind === 'forever' ? 'forever' : kind === 'times' ? n : undefined;
    if (scene.repeat === undefined) Reflect.deleteProperty(scene, 'repeat');
    renderTrigger(); save(); renderSceneHead(); renderComposer();
  });
}

/** The gallery's buttons, one per scene transition: made again when the list has changed (the user's own ★ ones come and go). */
let filled = '';
function fillTransPick() {
  const sig = JSON.stringify(SCENE_TRANS.map(([k, l]) => [k, l, SCENE_TRANS_ICON[k]]));
  if (sig === filled) return;
  filled = sig;
  transPick.replaceChildren();
  for (const [k, label] of SCENE_TRANS) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.k = k; b.title = SCENE_TRANS_HELP[k]; b.setAttribute('role', 'radio');
    b.innerHTML = `<span class="st-ic">${SCENE_TRANS_ICON[k]}</span><span class="st-l">${label}</span>`;
    b.onclick = () => {
      if (!scene) return;
      if (k === 'none') delete scene.transition;
      else scene.transition = { type: k, dur: scene.transition?.type === k ? scene.transition.dur : SCENE_TRANS_DUR[k], dir: scene.transition?.dir };
      cleanSceneTrans(scene);
      closeTransPick(); $('#sc-trans-explore').focus();
      save(); renderSceneTrans(); renderComposer();
      if (k !== 'none') previewSceneTrans(scene);
    };
    transPick.appendChild(b);
  }
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupScenesPanel2() {
  fillTransPick();
  // the popover: the Explore button opens and closes it; a click elsewhere, Esc, a scroll or a resize closes it
  $('#sc-trans-explore').onclick = () => (transPick.hidden ? openTransPick() : closeTransPick());
  document.addEventListener('mousedown', (e) => { if (!transPick.contains(e.target) && !e.target.closest('#sc-trans-explore')) closeTransPick(); }, true);
  transPick.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeTransPick(); $('#sc-trans-explore').focus(); }
  });
  addEventListener('resize', closeTransPick);
  document.addEventListener('scroll', (e) => { if (!transPick.contains(e.target)) closeTransPick(); }, true);
  $('#sc-trans-dir').innerHTML = SCENE_DIRS.map(([d, l]) => `<option value="${d}">${l}</option>`).join('');
  $('#sc-trans-dir').onchange = (e) => { const x = sceneTrans(scene); if (!x) return; x.dir = e.target.value; save(); previewSceneTrans(scene); };
  $('#sc-trans-dur').onchange = (e) => { const x = sceneTrans(scene); if (!x) return; x.dur = +e.target.value; cleanSceneTrans(scene); save(); renderSceneTrans(); renderComposer(); };
  $('#sc-trans-play').onclick = () => previewSceneTrans(scene);
  $('#sc-trans-all').onclick = () => {
    const x = sceneTrans(scene);
    if (!x) return;
    for (const s of comp.scenes) s.transition = { ...x };
    save(); renderComposer();
    toast(`Every scene now comes in with ${SCENE_TRANS.find(([k]) => k === x.type)[1]}`);
  };
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupScenesPanel3() {
  $('#btn-scene-add').onclick = () => addScene();
  $('#btn-scene-hide').onclick = () => toggleSceneHidden();
  $('#btn-scene-dup').onclick = () => duplicateScene();
  $('#btn-scene-del').onclick = () => deleteScene();
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupScenesPanel4() {
  new ResizeObserver(() => { const was = vert; detectOrientation(); if (vert !== was) renderComposer(); }).observe(composerEl);
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupScenesPanel5() {
  $('#sc-cfg-back').onclick = () => { setSelectedTrack(null); renderTracks(); renderTrackEdit(); };
  $$('.asset-group').forEach((g) => {
    $('.asset-fold', g).onclick = () => setFolded(g, !g.classList.contains('folded'));
    if (assetFolds[g.dataset.group]) { g.classList.add('folded'); $('.asset-fold span', g).textContent = '▸'; }
  });
  $('#asset-filter').addEventListener('input', filterAssets);
}
