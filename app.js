// Edgar puppet theatre: build a composition out of scenes, preview it, then present it full screen.
//
//   composition  = a cast of puppets + an ordered list of scenes + audio tracks
//   scene        = a timeline: one lane per puppet in it (its dialogue and [actions]) and pieces of art, each in the
//                  scene from an `in` to an `out` time, in a stacking order, and a trigger that says how the show
//                  moves on afterwards; [after Name] in a lane waits for that puppet to finish
//   cast         = puppets on the stage, each with a name, colour, ElevenLabs voice and home spot
//   track        = a sound file that plays under a run of scenes (from one scene to another)
//
// The page is a builder (preview, timeline, script, actions, scenes) in dockable panels (dock.js). Present puts the same stage full screen.
import { createScriptEditor, createActionPalette } from './script-editor.js';
import { initDock } from './dock.js';
import { chartSvg, newChart, CHART_TYPES, PALETTE } from './charts.js';
import {
  BLENDS, DIR_TRANSITIONS, EASES, EVENT_TAGS, FONTS, LIMITS, SCENE_DIRS, SCENE_TRANS, SCENE_TRANS_DUR, SHAPES, SPROPS, STAGE_EVENTS, STAGE_SPOTS, TRANSITIONS, TRANS_DUR, XPROPS, onType,
} from './shared/catalog.mjs';
import {
  $, $$, colour, esc, seeded, uid, wait,
} from './editor/util.mjs';
import {
  HUES, NAMES, STAGE_MOVES, clipComposition, clipHash, clipSecs, clipsFromScripts, lanesFromText, migrateScenes, newScene, slugName, voiceFrom, wordCount,
} from './editor/composition.mjs';
import {
  EASE_LABEL, FX_GROUPS, FX_GROUP_HELP, GLIDE, LOOK_FADE, PROPS, PROP_LABEL, SCENE_TRANS_HELP, SCENE_TRANS_ICON, TRANS_GROUPS, TRANS_HELP, anchorOf, basicProps, clampR, cleanAnchor, cleanAnim, cleanComposition, cleanLookAnim, cleanLookTimes, cleanSceneTrans, cleanStops, cleanTrans, cleanVal, cleanVector, eventLook, eventsAt, eventsEnd, fxOn, fxProps, hasAnim, hasLookAnim, hasLookTimes, hex2, isAnimated, isNested, jumpy, keyVal, keysOf, liveEvents, lookAnimEnd, lookFxAt, lookKeys, lookLevel, lookSpan, lookTimesEnd, moves, newStageEvent, ptCount, ramp, roundTo, rowProps, sampleKeys, scaleSplit, sceneEvents, sceneStops, sceneTrans, transClip, transEnd, transHasDir, transLook,
} from './editor/animation.mjs';
import {
  CAPS, DASHES, ENDS, FONT_FALLBACK, JOINS, boxOf, coverWidth, dashKind, fromSubs, growsIn, madeKind, madeLabel, pathD, pathPoly, pathSegs, pathSvg, shapeSvg, subsOf, vectorSvg,
} from './editor/draw.mjs';
import {
  ART_MIME, HABITS, applyHabits, elementSubs, habitOn, unOutline,
} from './editor/svg-paths.mjs';
import {
  comp, setComp, compositions, setCompositions, soundFiles, setSoundFiles, saveT, setSaveT, saving, setSaving, saveFailed, setSaveFailed, dock, setDock, scene, setScene, laneEds, setLaneEds, activeLane, setActiveLane, loadingScene, setLoadingScene, cardT, setCardT, selectedTrack, setSelectedTrack, artFiles, setArtFiles, artListed, setArtListed, artShown, setArtShown, artSel, setArtSel, pen, setPen,
} from './editor/state.mjs';
import {
  ACTION, SPOT_ARROWS, artNames,
} from './editor/actions.mjs';
import {
  remember, settings, setupStore, store,
} from './editor/store.mjs';
import {
  MENU_ICONS, menuAt, setOptions, setupLightbox, ui,
} from './editor/lightbox.mjs';
import {
  OPEN_SHOW, blankShow, fetchShows, freeShowPath, joinPath, markSeen, overwriteOk, save, saveStatus, setupShows, showBase, showFolder, showKey, showPaths, showSafe, showSaved, showStamp, showsUnloaded, startAtLoad,
} from './editor/shows.mjs';
import {
  freshenShow, renderShowPath, resetHistory, setupHistory, writeShows,
} from './editor/history.mjs';
import {
  PUPPET_KINDS, ac, actors, actorsEl, drawTransFx, effects, endSceneTrans, homeOf, kindFrom, kindId, laneOver, layoutActors, loadPuppetKind, playSceneTrans, prefixIds, resetLook, resetStage, sameSpot, setupStage, stageEl, stageFrame, stageSnapshot, syncActors, syncOver,
} from './editor/stage.mjs';
import {
  artLive, audio, keyLabel, playScene, present, run, running, sceneTok, setupPlayback, speakAs, stopAll, timelineSpace, typing,
} from './editor/playback.mjs';
import {
  TL_NAME_W, TL_RULER, activateLane, addStop, applyOff, canEdit, castOf, clipPlays, editLookTime, editorFlush, fmtT, grab, isLocked, laneOf, layerMenu, layerName, layerOf, lockAll, lookMenu, lookSettingCtl, menuAtPointer, palette, playT, puppetColour, r1, rawIn, removeLook, renderTimeline, runLen, sceneIndex, setPlayhead, spanIn, tl, tlRows, toggleLock,
} from './editor/timeline.mjs';
import {
  addClip, clipLabel, deleteClip, dropClip, propControl, propViews, propsBlock, refreshKeySel, selectClip, setupTimelineGrid1, setupTimelineGrid2, syncProps,
} from './editor/timeline-grid.mjs';
import {
  drawMultiSel, lockMany, multiLayers, propsBox, removeMany, renderDetail, selectLayer,
} from './editor/timeline-select.mjs';
import {
  AUDIO_MIME, PUPPET_MIME, addPuppetToScene, applyPresence, placeLayer, removeLayer, renderSceneHead, selectScene, setupLayers1, setupLayers2, triggerText,
} from './editor/layers.mjs';
import {
  assetEmpty, assetRow, filterAssets, focusConfig, renderComposer, renderConfigHead, renderTracks, setupScenesPanel1, setupScenesPanel2, setupScenesPanel3, setupScenesPanel4, setupScenesPanel5, showAssets, toast,
} from './editor/scenes-panel.mjs';
import {
  KIND_BLURB, kindThumb, loadElevenVoices, playSample, puppetThumb, renderPuppetRows, setupVoices, voiceName,
} from './editor/voices.mjs';
import {
  addPuppet, addTrack, convertAllBackgrounds, convertBackgrounds, fileDrag, importFiles, loadSounds, movedBackgrounds, puppetIn, renderTrackEdit, setupLibrary1, setupLibrary2, setupLibrary3, setupLibrary4, uploadFiles,
} from './editor/library.mjs';
import {
  addMade, artAnchorEl, artAt, artEls, artFile, artName, artRotEl, artSelEl, artSize, artSizeEl, artSizes, artWrapEl, defaultArtW, drawMade, fontOptions, openFonts, penEl, sceneLayers, setupArt, useFont,
} from './editor/art.mjs';
import {
  SVGNS, addArt, animate, artLook, dissolveFilter, drawArtSel, fxFilter, fxReflect, mblurFilter, meltFilter, moveLayer, pixelsFilter, placeArt, removeArt, selectArt, selectedArt, selectedPuppet, setupSvgFilters, shatterFilter, showArt, swirlFilter, threshFilter,
} from './editor/svg-filters.mjs';
import {
  deleteKeys, fitTextBox, propChanged, saveSoon, selectedKeys, setProp, setupPropertyEdit, showLayerNow, stageHit,
} from './editor/property-edit.mjs';
import {
  directEdit, directOn, finishPen, inSub, normPath, pathXf, penDraw, penEditHit, penFresh, penShown, penTool, rememberPenStyle, removePoint, restructure, setDirect, snap45, splitPts, stagePt,
} from './editor/pen.mjs';
import {
  loadArt, renderArtProps, setupSvgImport,
} from './editor/svg-import.mjs';


setupLightbox(); // lightbox.mjs
// ---- compositions -----------------------------------------------------------------------------------------------
export const newPuppet = (name, hue = 0, home = { spot: 'center', scale: 1, hidden: false }, voice = voiceFrom(settings), kind = 'edgar') => ({ id: uid(), name, kind, hue, voice, home });

// ---- clips: what a puppet says and does, placed on the timeline ---------------------------------------------------------

// ---- properties and keyframes -------------------------------------------------------------------------------------------
/**
 * Its scale at time t as X and Y (signed fractions: -1 is flipped at full size). size: the size it is laid out at (positive, its place and, for art,
 * its width); fx, fy: what is left over, drawn as a CSS scale about its middle (1, 1 when it is linked and not flipped).
 * A puppet's size is kept in its range (puppets are laid out at 0.2 to 3); art's is the larger of the two.
 */
export function scaleAt(L, t) {
  const x = valueAt(L, 'scale', t), y = scaleSplit(L.item) ? valueAt(L, 'scaleY', t) / 100 : x;
  const size = L.kind === 'art' ? Math.max(Math.abs(x), Math.abs(y), 1e-4) : Math.min(3, Math.max(0.2, Math.abs(x)));
  return { x, y, size, fx: x / size, fy: y / size };
}
/** A layer's effects at time t: { prop: value } for each effect setting that is on. */
export function fxAt(L, t) {
  const fx = {};
  for (const [k, d] of Object.entries(XPROPS)) if (d.fx && (L.item.fx?.[k] !== undefined || isAnimated(L.item, k))) fx[k] = valueAt(L, k, t);
  return fx;
}

// ---- stage events: moments that happen to the whole stage, a shake, a flash of lightning, a punch of the camera ----

/** The transition playing on a layer at time t: { type, dur, dir: 'in' | 'out', start, u (0 to 1 through it) }, or null. */
export function transNow(item, t, sc = artShown) {
  const tr = item?.trans;
  if (!tr) return null;
  const a = +item.in || 0, b = tr.out ? transEnd(item, sc) : null;
  if (tr.in && t >= a - 1e-6 && t < a + tr.in.dur) return { ...tr.in, dir: 'in', start: a, u: Math.max(0, (t - a) / tr.in.dur) };
  if (tr.out && b != null && t >= b - tr.out.dur && (t < b || running)) return { ...tr.out, dir: 'out', start: b - tr.out.dur, u: Math.min(1, (t - (b - tr.out.dur)) / tr.out.dur) }; // (while playing it stays gone after; in the editor it is a ghost there)
  return null;
}
/** The extra CSS filter a transition adds (blur, the beam's glow, a dissolve: el is the element it is for). */
export function transFilter(tl, el = null, kk = null) {
  if (!tl) return '';
  const f = [], k = kk ?? (stageEl.clientWidth || 1000) / 1000;
  if (tl.dissolve !== undefined) { if (tl.dissolve < 0.005) f.push('opacity(0)'); else if (tl.dissolve < 0.995 && el) f.push(`url(#${dissolveFilter(el, tl.dissolve)})`); }
  if (tl.pixels !== undefined) { if (tl.pixels < 0.005) f.push('opacity(0)'); else if (tl.pixels < 0.995 && el) f.push(`url(#${pixelsFilter(el, tl.pixels)})`); }
  if (tl.melt > 0.002 && el) f.push(`url(#${meltFilter(el, tl.melt)})`);
  for (const kind of ['burn', 'ink']) if (tl[kind] !== undefined) { if (tl[kind] < 0.005) f.push('opacity(0)'); else if (tl[kind] < 0.995 && el) f.push(`url(#${threshFilter(el, kind, tl[kind])})`); }
  if (tl.swirl > 0.003 && el) f.push(`url(#${swirlFilter(el, tl.swirl)})`);
  if (tl.shatter > 0.003 && el) f.push(`url(#${shatterFilter(el, tl.shatter)})`);
  if (tl.smear > 0.5) f.push(`url(#${mblurFilter(el, tl.smear * k, 0, 'smear')})`);
  if (tl.neon > 0.01) f.push(`saturate(${(1 + 0.6 * tl.neon).toFixed(3)}) brightness(${(1 + 0.35 * tl.neon).toFixed(3)}) drop-shadow(0 0 ${(4 * k).toFixed(1)}px rgba(255, 255, 255, ${(0.9 * tl.neon).toFixed(3)})) drop-shadow(0 0 ${(14 * k).toFixed(1)}px rgba(255, 90, 210, ${(0.7 * tl.neon).toFixed(3)}))`);
  if (tl.blur > 0.05) f.push(`blur(${(tl.blur * k).toFixed(2)}px)`);
  if (Math.abs(tl.hue || 0) > 0.5) f.push(`hue-rotate(${tl.hue.toFixed(1)}deg) saturate(1.6)`);
  if (tl.glow > 0.01) f.push(`brightness(${(1 + 0.9 * tl.glow).toFixed(3)}) saturate(${(1 - 0.4 * tl.glow).toFixed(3)}) drop-shadow(0 0 ${(10 * k).toFixed(1)}px rgba(150, 230, 255, ${(0.95 * tl.glow).toFixed(3)}))`);
  return f.join(' ');
}
/** The value a layer's property has when it has no keys: a puppet at a spot (or home) has no x, y of its own, so its middle is worked out from its figure. */
export function staticVal(L, prop) {
  const it = L.item, d = XPROPS[prop];
  if (d) return (d.fx ? it.fx?.[prop] : it[d.field]) ?? d.dflt;
  if (prop === 'rot') return it.rot || 0;
  if (prop === 'opacity') return it.opacity ?? 100;
  if (L.kind === 'art') return prop === 'pos' ? { x: it.x, y: it.y } : it.w;
  const scale = it.scale ? +it.scale : L.cast.home?.scale ?? 1;
  if (prop === 'scale') return scale;
  if (Number.isFinite(it.x) && Number.isFinite(it.y)) return { x: it.x, y: it.y };
  return actors.get(L.cast.id)?.centreOf(it.spot || L.cast.home?.spot || 'center', scale, anchorOf(it)) || { x: 0.5, y: 0.5 };
}
export const valueAt = (L, prop, t) => sampleKeys(prop, keysOf(L.item, prop), t) ?? staticVal(L, prop);
/** What a layer's properties are at time t: { pos, scale, rot, opacity }. */
export const valuesAt = (L, t) => Object.fromEntries(PROPS.map((p) => [p, valueAt(L, p, t)]));
/** What the puppet is told at time t: pos and scale only when keyframed (else the stage directions and the lane's place rule), rot and opacity always. */
export const puppetProps = (L, t) => {
  const ks = sampleKeys('scale', keysOf(L.item, 'scale'), t), sc = scaleAt(L, t);
  return { pos: sampleKeys('pos', keysOf(L.item, 'pos'), t), scale: ks == null ? null : Math.min(3, Math.max(0.2, Math.abs(ks))), rot: valueAt(L, 'rot', t), opacity: valueAt(L, 'opacity', t),
    sx: sc.fx, sy: sc.fy, anchor: anchorOf(L.item), fx: fxAt(L, t), blend: L.item.blend || '', tr: editorLook(transLook(transNow(L.item, t))) };
};
/** In the editor a layer in the middle of a transition stays faintly there, so it can still be seen and picked. */
export const editorLook = (tl) => (!tl || running ? tl : { ...tl, ...(tl.op !== undefined ? { op: Math.max(0.2, tl.op) } : {}), ...(tl.dissolve !== undefined ? { dissolve: Math.max(0.2, tl.dissolve) } : {}), ...(tl.pixels !== undefined ? { pixels: Math.max(0.2, tl.pixels) } : {}) });

await setupShows(); // shows.mjs
setupHistory(); // history.mjs
await setupStage(); // stage.mjs
setupPlayback(); // playback.mjs
// ============================================ the builder ============================================
setupTimelineGrid1(); // timeline-grid.mjs
setupTimelineGrid2(); // timeline-grid.mjs
setupLayers1(); // layers.mjs
setupLayers2(); // layers.mjs
setupScenesPanel1(); // scenes-panel.mjs
setupScenesPanel2(); // scenes-panel.mjs
setupScenesPanel3(); // scenes-panel.mjs
setupScenesPanel4(); // scenes-panel.mjs
setupScenesPanel5(); // scenes-panel.mjs
setupVoices(); // voices.mjs
setupLibrary1(); // library.mjs
setupLibrary2(); // library.mjs
setupArt(); // art.mjs
setupSvgFilters(); // svg-filters.mjs
setupPropertyEdit(); // property-edit.mjs
setupSvgImport(); // svg-import.mjs
// ---- transport and present buttons ----
$('#btn-play-scene').onclick = () => { editorFlush(); if (scene) run(sceneIndex(), { only: true }); };
$('#btn-play-from').onclick = () => { editorFlush(); if (scene) run(sceneIndex()); };
$('#btn-stop').onclick = () => stopAll();
$('#btn-reset-stage').onclick = () => { stopAll(); resetStage(); };
$('#btn-present').onclick = () => present(0);
$('#btn-present-here').onclick = () => present(sceneIndex());
$('#mime-mode').checked = !!settings.mime;
$('#mime-mode').onchange = (e) => remember('mime', e.target.checked);

// ---- compositions: rename, new, open, duplicate, export, import, delete ----
export const compName = $('#comp-name');
compName.addEventListener('input', () => { comp.name = compName.value; document.title = `${comp.name} – PuppetMaster`; save(); });
compName.addEventListener('keydown', (e) => { if (e.key === 'Enter') compName.blur(); });
compName.addEventListener('change', () => { // renamed: its file takes the new name, in the same folder
  const p = showPaths.get(comp);
  if (p && showBase(p) !== showSafe(comp.name)) { showPaths.set(comp, freeShowPath(showFolder(p), comp.name, comp)); save(); }
});
/** Open a show to edit. standIn: an empty show that isn't one of the shows (under the start screen): not remembered, and the start screen stays. */
export function openComposition(c, standIn = false) {
  stopAll();
  editorFlush();
  setComp(c);
  if (!standIn) {
    remember('composition', c.id);
    try { sessionStorage.setItem(OPEN_SHOW, c.id); } catch { /* private mode */ }
    closeStart();
  }
  compName.value = c.name;
  setSelectedTrack(null);
  syncActors();
  resetStage();
  palette.render();
 
  const want = c.scenes.find((s) => s.id === settings.scene);
  selectScene(want || c.scenes[0] || null);
  renderPuppetRows(); renderTrackEdit();
  document.title = standIn ? 'PuppetMaster' : `${c.name} – PuppetMaster`;
  if (!standIn) remember('recent', [c.id, ...(settings.recent || []).filter((id) => id !== c.id)].slice(0, 6));
  renderShowPath();
  resetHistory();
}
/** A show from the server, ready to open:the one already loaded if it is (it may be newer than its file), else cleaned and added. */
function adoptShow(x) {
  const have = compositions.find((c) => c.id === x.comp.id);
  if (have) { showPaths.set(have, x.path); return have; }
  const c = x.comp;
  showStamp.set(c, x.modified);
  c.cast ||= []; c.scenes ||= []; c.tracks ||= [];
  migrateScenes(c); cleanComposition(c); clipComposition(c);
  if (!c.cast.length) c.cast.push(newPuppet('Edgar'));
  showPaths.set(c, x.path); showSaved.set(c, showKey(c));
  compositions.push(c);
  return c;
}

/** The shows on the server, by folder: to open one, or to save this one somewhere (a name of its own, in a folder of the user's own). mode: 'open' | 'save' */
function showBrowser(mode) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'lightbox shows-dlg';
    dlg.innerHTML = `<h2>${mode === 'open' ? 'Open' : 'Save as'}</h2>
      <div class="sb-bar"><nav class="sb-crumbs"></nav><button type="button" class="small sb-newf" title="Make a folder in this one">+ New folder</button></div>
      <div class="sb-list" tabindex="0"></div>
      ${mode === 'save' ? '<label class="sb-name">Name <input spellcheck="false" autocomplete="off" title="Its name. Folder/Name saves it in a folder (made if it isn\'t there)"></label>' : ''}
      <p class="lb-error" hidden></p>
      <div class="row lb-buttons"><button type="button" class="sb-cancel">Cancel</button><button type="button" class="primary sb-ok">${mode === 'open' ? 'Open' : 'Save'}</button></div>`;
    document.body.appendChild(dlg);
    const list = $('.sb-list', dlg), err = $('.lb-error', dlg), okBtn = $('.sb-ok', dlg), nameIn = $('.sb-name input', dlg);
    let data = { shows: [], folders: [] }, folder = showFolder(showPaths.get(comp) || ''), pick = null, done = false;
    const finish = (v) => { if (done) return; done = true; dlg.close(); dlg.remove(); resolve(v); };
    const say = (m) => { err.textContent = m || ''; err.hidden = !m; };
    const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
    function render() {
      const crumbs = $('.sb-crumbs', dlg), parts = folder ? folder.split('/') : [];
      crumbs.innerHTML = '';
      [['Shows', ''], ...parts.map((x, i) => [x, parts.slice(0, i + 1).join('/')])].forEach(([label, to], i) => {
        if (i) crumbs.append(' › ');
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'sb-crumb', textContent: label });
        b.onclick = () => { folder = to; pick = null; render(); };
        crumbs.appendChild(b);
      });
      const inHere = (p) => showFolder(p) === folder;
      const subs = data.folders.filter(inHere).sort((a, b) => a.localeCompare(b));
      const shows = data.shows.filter((x) => inHere(x.path)).sort((a, b) => showBase(a.path).localeCompare(showBase(b.path)));
      list.innerHTML = '';
      if (folder) {
        const up = Object.assign(document.createElement('button'), { type: 'button', className: 'sb-row sb-up', textContent: '⬑  ..' });
        up.onclick = () => { folder = showFolder(folder); pick = null; render(); };
        list.appendChild(up);
      }
      for (const f of subs) {
        const n = data.shows.filter((x) => x.path.startsWith(f + '/')).length;
        const row = Object.assign(document.createElement('button'), { type: 'button', className: 'sb-row sb-folder' });
        row.innerHTML = `<span class="sb-ico">📁</span><span class="sb-nm"></span><span class="sb-meta">${n} show${n === 1 ? '' : 's'}</span>`;
        $('.sb-nm', row).textContent = showBase(f);
        row.onclick = () => { folder = f; pick = null; render(); };
        list.appendChild(row);
      }
      for (const x of shows) {
        const live = compositions.find((c) => c.id === x.comp.id), c = live || x.comp, n = (c.scenes || []).length;
        const row = Object.assign(document.createElement('button'), { type: 'button', className: 'sb-row sb-show' + (pick === x ? ' on' : '') + (live === comp ? ' current' : '') });
        row.innerHTML = `<span class="sb-ico">🎭</span><span class="sb-nm"></span><span class="sb-meta">${n} scene${n === 1 ? '' : 's'} · ${fmtDate(c.updated || x.modified)}</span>`;
        $('.sb-nm', row).textContent = showBase(x.path) + (live === comp ? '  (open now)' : '');
        row.onclick = () => { pick = x; if (nameIn) nameIn.value = showBase(x.path); say(''); render(); };
        row.ondblclick = () => { pick = x; go(); };
        list.appendChild(row);
      }
      if (!subs.length && !shows.length) list.insertAdjacentHTML('beforeend', `<p class="hint sb-empty">${folder ? 'This folder is empty.' : 'No shows yet.'}${mode === 'save' ? ' Save here, or make a folder.' : ''}</p>`);
      okBtn.disabled = mode === 'open' && !pick;
    }
    async function load() {
      try { data = await fetchShows(); }
      catch (e) { say('The server is not answering, so its shows can\'t be listed: ' + e.message); }
      // shows open here that aren't saved yet still count (they are about to be)
      for (const c of compositions) { const p = showPaths.get(c); if (p && !data.shows.some((x) => x.comp.id === c.id)) data.shows.push({ path: p, comp: c }); }
      if (folder && !data.folders.includes(folder)) folder = '';
      render();
    }
    async function go() {
      say('');
      if (mode === 'open') { if (pick) finish({ show: pick }); return; }
      const typed = String(nameIn.value || '').replace(/\\/g, '/').split('/').map((x) => x.trim()).filter(Boolean);
      if (!typed.length) return say('Give it a name.');
      if (typed.some((x) => x.startsWith('.') || /[<>:"|?*\x00-\x1f]/.test(x))) return say('A name can\'t start with a dot or have any of < > : " | ? * in it.');
      const p = joinPath(joinPath(folder, typed.slice(0, -1).join('/')), typed[typed.length - 1]);
      const there = data.shows.find((x) => x.path.toLowerCase() === p.toLowerCase());
      if (there && there.comp.id === comp.id) return finish({ path: p, same: true });
      if (there && !(await ui.confirm(`There is already a show called "${showBase(p)}"${showFolder(p) ? ` in ${showFolder(p)}` : ''}. Replace it with this one? (The one there now goes to data/shows/.trash.)`, { title: 'Save as', ok: 'Replace', danger: true }))) return;
      finish({ path: p, replace: there || null });
    }
    $('.sb-newf', dlg).onclick = async () => {
      const name = await ui.prompt('New folder', '', { label: `In ${folder ? folder.split('/').join(' › ') : 'Shows'}`, ok: 'Make it', validate: (v) => (!v.v.trim() ? 'Give it a name.' : /[\/\\<>:"|?*]|^\./.test(v.v.trim()) ? 'A folder name can\'t start with a dot or have / \\ < > : " | ? * in it.' : null) });
      if (!name) return;
      const p = joinPath(folder, name.trim());
      try {
        const r = await fetch('/api/shows/folder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p }) });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
        if (!data.folders.includes(p)) data.folders.push(p);
        folder = p; pick = null; render();
      } catch (e) { say('The folder wasn\'t made: ' + e.message); }
    };
    okBtn.onclick = go;
    $('.sb-cancel', dlg).onclick = () => finish(null);
    if (nameIn) { nameIn.value = showSafe(comp?.name); nameIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }; }
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) finish(null); });
    dlg.showModal();
    if (nameIn) { nameIn.focus(); nameIn.select(); }
    load();
  });
}
async function openShow() {
  const got = await showBrowser('open');
  if (got?.show) openComposition(adoptShow(got.show));
}
/** Save As: a copy of this show, under the name and in the folder picked, becomes the one open (the show it came from stays as it is now). */
async function saveShowAs() {
  const got = await showBrowser('save');
  if (!got || got.same) return;
  if (got.replace) { // the show that was there goes (to the server's trash); if it's open here, it isn't any more
    const old = compositions.find((c) => c.id === got.replace.comp.id);
    if (old) setCompositions(compositions.filter((c) => c !== old));
  }
  const c = { ...structuredClone(comp), id: uid(), name: showBase(got.path), created: Date.now() };
  showPaths.set(c, got.path);
  if (got.replace) overwriteOk.add(c);
  compositions.push(c);
  openComposition(c); save();
}
function download(data, file) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
const showHere = () => showFolder(showPaths.get(comp) || ''); // (new shows go in the folder of the one open)
$('#btn-comp-menu').onclick = (e) => menuAt(e.currentTarget, [
  { label: 'New', icon: 'new', run: newShow },
  { label: 'Open…', icon: 'open', run: openShow },
  { label: 'Save as…', icon: 'saveAs', run: saveShowAs },
  { label: 'Close', icon: 'close', run: showStart }, // (it stays saved: a change not written yet still is, as it is one of the shows)
  null,
  { label: 'Recent', icon: 'recent', sub: (settings.recent || []).map((id) => compositions.find((c) => c.id === id)).filter(Boolean).slice(0, 8)
    .map((c) => ({ label: (c === comp ? '✓ ' : '\u2003') + c.name + (showFolder(showPaths.get(c) || '') ? `  — ${showFolder(showPaths.get(c))}` : ''), current: c === comp, run: () => openComposition(c) })) },
  null,
  { label: 'Duplicate this composition', icon: 'duplicate', run: () => {
    const c = { ...structuredClone(comp), id: uid(), name: comp.name + ' (copy)', created: Date.now() };
    showPaths.set(c, freeShowPath(showHere(), c.name));
    compositions.push(c); save(); openComposition(c);
  } },
  { label: 'Export…', icon: 'export', run: () => download({ edgarComposition: 1, composition: comp }, `${(comp.name || 'show').replace(/[^\w.-]+/g, '-')}.json`) },
  { label: 'Import…', icon: 'import', run: () => $('#comp-import').click() },
  null,
  { label: 'Delete this composition…', icon: 'trash', danger: true, run: async () => {
    if (!(await ui.confirm(`Delete "${comp.name}" and its scenes? Its file goes to data/shows/.trash on the server.`, { title: 'Delete composition', ok: 'Delete', danger: true }))) return;
    const gone = comp, p = showPaths.get(gone);
    setCompositions(compositions.filter((c) => c !== gone));
    if (p) fetch(`/api/shows?path=${encodeURIComponent(p)}`, { method: 'DELETE' }).catch(() => {});
    remember('recent', (settings.recent || []).filter((id) => id !== gone.id));
    save(); showStart();
  } },
]);
/** A new show (Edgar and one scene), in the folder of the one open, opened with its name ready to type. */
function newShow() {
  const c = blankShow(structuredClone(comp.cast[0]?.voice || voiceFrom(settings)));
  showPaths.set(c, freeShowPath(showHere(), c.name));
  compositions.push(c); save(); openComposition(c); compName.focus(); compName.select();
}

// ---- the start screen: pick a show to open, or start a new one (a new tab or window, and after the open show is deleted) ----
let startEl = null;
function showStart() {
  // under it: an empty stand-in, so nothing there edits a show (the deleted one included)
  openComposition(blankShow(), true);
  try { sessionStorage.removeItem(OPEN_SHOW); } catch { /* private mode */ }
  closeStart();
  for (const el of [$('.topbar'), $('#toolbar'), $('#dock')]) el.inert = true;
  startEl = document.createElement('div');
  startEl.className = 'start-screen';
  startEl.innerHTML = `<div class="start-card">
      <h1><span class="brand">PuppetMaster</span></h1>
      <div class="start-actions">
        <button type="button" class="primary st-new">+ New show</button>
        <button type="button" class="st-browse" title="The shows on the server, by folder">Browse folders…</button>
        <button type="button" class="st-import" title="Open a show exported to a .json file">Import…</button>
      </div>
      <div class="start-head"><h2>Open a show</h2><input class="st-find" type="search" placeholder="Find a show…" spellcheck="false" autocomplete="off"></div>
      <div class="start-list"></div>
    </div>`;
  document.body.appendChild(startEl);
  const list = $('.start-list', startEl), find = $('.st-find', startEl);
  const when = (c) => c.updated || showStamp.get(c) || c.created || 0;
  const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const all = [...compositions].sort((a, b) => when(b) - when(a));
  find.hidden = all.length < 7;
  function render() {
    const q = find.value.trim().toLowerCase();
    const shown = all.filter((c) => !q || `${c.name} ${showPaths.get(c) || ''}`.toLowerCase().includes(q));
    list.innerHTML = '';
    for (const c of shown) {
      const n = (c.scenes || []).length, f = showFolder(showPaths.get(c) || '');
      const row = Object.assign(document.createElement('button'), { type: 'button', className: 'st-row' });
      row.innerHTML = '<span class="sb-ico">🎭</span><span class="st-nm"><b></b><small></small></span><span class="sb-meta"></span>';
      $('b', row).textContent = c.name || 'Untitled show';
      $('small', row).textContent = f ? f.split('/').join(' / ') : '';
      $('.sb-meta', row).textContent = `${n} scene${n === 1 ? '' : 's'} · ${fmtDate(when(c))}`;
      row.onclick = () => openComposition(c);
      list.appendChild(row);
    }
    if (!shown.length) list.insertAdjacentHTML('beforeend', `<p class="hint sb-empty">${q ? 'No show has that in its name.' : 'No shows yet. Start a new one.'}</p>`);
  }
  find.oninput = render;
  find.onkeydown = (e) => { if (e.key === 'Enter') $('.st-row', list)?.click(); };
  $('.st-new', startEl).onclick = newShow;
  $('.st-browse', startEl).onclick = openShow;
  $('.st-import', startEl).onclick = () => $('#comp-import').click();
  render();
  (find.hidden ? $('.st-row', list) || $('.st-new', startEl) : find).focus();
}
function closeStart() {
  if (!startEl) return;
  startEl.remove(); startEl = null;
  for (const el of [$('.topbar'), $('#toolbar'), $('#dock')]) el.inert = false;
}
// while it is up, the editor's keys (Delete, space, F5, copy and paste…) don't reach the empty show under it
window.addEventListener('keydown', (e) => {
  if (!startEl || e.target.closest?.('dialog') || (e.target instanceof HTMLInputElement && startEl.contains(e.target))) return; // (its own find box, and a dialog over it, keep theirs)
  e.stopPropagation();
}, true);
const importIn = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/json,.json', hidden: true, id: 'comp-import' });
document.body.appendChild(importIn);
importIn.onchange = async () => {
  const f = importIn.files[0]; importIn.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    let c = data.composition;
    if (!c && Array.isArray(data.scripts)) { // an old scripts export: each script becomes a scene
      c = { name: f.name.replace(/\.json$/i, ''), cast: [structuredClone(comp.cast[0])], scenes: data.scripts.filter((s) => typeof s?.text === 'string').map((s) => newScene(s.name || 'Scene', s.text, comp.cast[0]?.id)), tracks: [] };
    }
    if (!c || !Array.isArray(c.scenes)) throw new Error('no composition in it');
    c = { cast: [], tracks: [], ...structuredClone(c), id: uid(), created: Date.now() };
    if (!c.cast.length) c.cast.push(newPuppet('Edgar'));
    migrateScenes(c); cleanComposition(c); clipComposition(c);
    if (!c.bgMigrated) { const moved = await movedBackgrounds(); if (moved) await convertBackgrounds(c, moved); clipComposition(c); } // an old show: its backgrounds become art (then its scripts become clips)
    showPaths.set(c, freeShowPath(showHere(), c.name || f.name.replace(/\.json$/i, '')));
    compositions.push(c); save(); openComposition(c);
  } catch (e) { ui.alert('That file is not a PuppetMaster composition: ' + e.message, 'Import'); }
};

// ---- hot reload: restyle in place for .css; reload for anything else, or a restarted server ----
(function hotReload() {
  if (!window.EventSource) return;
  let boot = null, pending = false;
  const es = new EventSource('/api/livereload');
  es.addEventListener('hello', (e) => { const info = JSON.parse(e.data); if (boot && info.boot !== boot) reloadSoon('server restarted'); boot = info.boot; });
  es.addEventListener('change', (e) => { const { file } = JSON.parse(e.data); if (/\.css$/i.test(file)) swapCss(file); else reloadSoon(file); });
  function swapCss(file) {
    for (const link of $$('link[rel="stylesheet"]')) {
      const url = new URL(link.href, location.href);
      if (!url.pathname.endsWith('/' + file)) continue;
      url.searchParams.set('v', Date.now());
      const next = link.cloneNode();
      next.href = url.href;
      next.onload = () => { link.remove(); layoutActors(); dock.sync(); };
      next.onerror = () => next.remove();
      link.after(next);
    }
  }
  function reloadSoon(why) { // not in the middle of a show or an open light box
    if (pending) return;
    pending = true;
    console.log(`[live] ${why} changed — reloading`);
    const tryNow = () => {
      if ($('dialog[open]') || document.body.classList.contains('presenting')) return setTimeout(tryNow, 500);
      editorFlush(); store.flush(); location.reload();
    };
    tryNow();
  }
})();
addEventListener('pagehide', () => { editorFlush(); store.flush(); clearTimeout(saveT); writeShows(true); });

// ---- [action] autocomplete in the scene editor ----
const ACTION_KINDS = { cast: 'wait for this puppet', gesture: 'gesture', pose: 'pose · held', expression: 'expression', eyes: 'eyes', other: 'release pose', pause: 'silence · 0.5s', pause2: 'silence · seconds', gaze: 'eyes · look', gazeReset: 'eyes · glance freely', mouth: 'mouth frame · held', mouthAuto: 'mouth · back to lip sync', art: 'art · fades', stage: 'stage · move', stageFx: 'stage · effect', stageScale: 'stage · size', stageReset: 'everyone home', stageEvent: 'stage · event (whole stage)' };
function allActions() {
  const seen = new Set();
  return [
    ...comp.cast.map((c) => ({ name: 'after ' + c.name, kind: 'cast' })),
    ...ACTION.gestures.map((name) => ({ name, kind: 'gesture' })),
    ...ACTION.poses.map((name) => ({ name, kind: 'pose' })),
    { name: 'pause', kind: 'pause' }, { name: 'pause 1', kind: 'pause2' }, { name: 'pause 2', kind: 'pause2' },
    { name: 'release', kind: 'other' },
    ...ACTION.expressions.map((name) => ({ name, kind: 'expression' })),
    ...ACTION.eyes.map((name) => ({ name, kind: 'eyes' })),
    ...ACTION.gaze.map((name) => ({ name, kind: name === 'lookCenter' ? 'gazeReset' : 'gaze' })),
    ...ACTION.mouths.map((name) => ({ name, kind: name === 'mouthAuto' ? 'mouthAuto' : 'mouth' })),
    ...['move', 'poof', 'fade', 'teleport'].flatMap((v) => STAGE_SPOTS.map((p) => ({ name: `${v} ${p}`, kind: v === 'move' ? 'stage' : 'stageFx' }))),
    { name: 'vanish', kind: 'stageFx' }, { name: 'appear', kind: 'stageFx' }, { name: 'beamOut', kind: 'stageFx' }, { name: 'beamIn', kind: 'stageFx' },
    ...STAGE_SPOTS.map((p) => ({ name: 'beamIn ' + p, kind: 'stageFx' })),
    ...STAGE_SPOTS.map((p) => ({ name: 'appear ' + p, kind: 'stageFx' })),
    ...['0.5', '0.75', '1', '1.5', '2'].map((n) => ({ name: 'scale ' + n, kind: 'stageScale' })),
    { name: 'grow', kind: 'stageScale' }, { name: 'shrink', kind: 'stageScale' },
    { name: 'resetScene', kind: 'stageReset' },
    { name: 'shake', kind: 'stageEvent' }, { name: 'shake 2', kind: 'stageEvent' }, { name: 'lightning', kind: 'stageEvent' }, { name: 'flash', kind: 'stageEvent' }, { name: 'zoomPunch', kind: 'stageEvent' },
    ...artNames().flatMap((n) => [{ name: 'show ' + n, kind: 'art' }, { name: 'hide ' + n, kind: 'art' }]),
  ].filter((a) => !seen.has(a.name.toLowerCase()) && seen.add(a.name.toLowerCase()));
}
export function attachAutocomplete(ta, io) {
  const menu = document.createElement('ul');
  menu.className = 'ac-menu';
  menu.setAttribute('role', 'listbox');
  menu.hidden = true;
  document.body.appendChild(menu);
  menu.addEventListener('mousedown', (e) => e.preventDefault());
  let items = [], active = 0, start = -1, matchLen = 0, lastMouse = { x: -1, y: -1 };
  const close = () => { menu.hidden = true; items = []; start = -1; };
  function render() {
    menu.innerHTML = '';
    items.forEach((a, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.className = (i === active ? 'active ' : '') + 'k-' + ACTION.kindOf(a.name.split(' ')[0]);
      li.innerHTML = '<span class="ac-name"></span><span class="ac-kind"></span>';
      li.firstChild.textContent = `[${a.name}]`;
      li.lastChild.textContent = ACTION_KINDS[a.kind];
      li.onmousemove = (e) => { if (e.screenX === lastMouse.x && e.screenY === lastMouse.y) return; lastMouse = { x: e.screenX, y: e.screenY }; if (active !== i) setActive(i, false); };
      li.onclick = () => accept(i);
      menu.appendChild(li);
    });
    menu.children[active]?.scrollIntoView({ block: 'nearest' });
  }
  function setActive(i, scroll = true) {
    active = i;
    [...menu.children].forEach((c, k) => c.classList.toggle('active', k === i));
    if (scroll) menu.children[i]?.scrollIntoView({ block: 'nearest' });
  }
  function update() {
    const before = io.before();
    const m = before?.match(/\[([A-Za-z]*(?: [\w.-]*)?)$/);
    if (!m) return close();
    const q = m[1].toLowerCase();
    const all = allActions();
    const next = [...all.filter((a) => a.name.toLowerCase().startsWith(q)), ...all.filter((a) => !a.name.toLowerCase().startsWith(q) && a.name.toLowerCase().includes(q))];
    if (!next.length) return close();
    const newStart = before.length - m[0].length;
    if (newStart !== start || next.length !== items.length) active = 0;
    start = newStart; matchLen = m[0].length; items = next;
    active = Math.min(active, items.length - 1);
    render();
    const { x, y, h } = io.caretXY();
    menu.hidden = false;
    const w = menu.offsetWidth, mh = menu.offsetHeight;
    menu.style.left = Math.max(4, Math.min(x, innerWidth - w - 8)) + 'px';
    menu.style.top = (y + h + mh + 8 > innerHeight ? y - mh - 4 : y + h + 2) + 'px';
  }
  function accept(i = active) {
    const a = items[i];
    if (!a) return;
    const after = (io.after().match(/^[\w.-]*\]\s?/) || [''])[0];
    const len = matchLen;
    close();
    io.replaceBefore(len, `[${a.name}] `, after.length);
    ta.focus();
  }
  ta.addEventListener('input', update);
  ta.addEventListener('click', update);
  ta.addEventListener('keyup', (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) update(); });
  ta.addEventListener('blur', close);
  ta.addEventListener('keydown', (e) => {
    if (e.key === ' ' && e.ctrlKey) { e.preventDefault(); io.insert('['); return update(); }
    if (menu.hidden) return;
    if (e.key === 'Escape') e.stopPropagation();
    if (e.key === 'ArrowDown') setActive((active + 1) % items.length);
    else if (e.key === 'ArrowUp') setActive((active - 1 + items.length) % items.length);
    else if (e.key === 'Enter' || e.key === 'Tab') accept();
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
  }, true);
  addEventListener('resize', close);
  ta.closest('.editor-wrap')?.addEventListener('scroll', () => { if (!menu.hidden) update(); });
  return () => { close(); menu.remove(); removeEventListener('resize', close); };
}

// ============================================ start ============================================
setDock(initDock({
  root: $('#dock'), saved: settings.layout, save: (l) => remember('layout', l), menuAt,
  locked: () => document.body.classList.contains('presenting'),
  changed: () => { layoutActors(); drawArtSel(); }, // the stage may have a new size: puppets and the art selection follow it
}));
$('#dock').classList.add('ready');
$('#btn-layout').onclick = (e) => dock.menu(e.currentTarget);
/**
 * A light box to choose an asset from: a find box, then the sections' rows; clicking one runs its pick and closes it.
 * sections: [{ title, items: [{ thumb (text or an element), name, meta, pick }], empty }]; extra: [{ label, run }] buttons by Cancel (they close it too).
 */
function pickAsset({ title, sections, extra = [] }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'lightbox pick-dlg';
  dlg.innerHTML = `<h2></h2><input class="pk-find" type="search" placeholder="Find…" spellcheck="false" autocomplete="off"><div class="pk-list"></div>
    <div class="row lb-buttons"><span class="pk-extra"></span><span class="spacer"></span><button type="button" class="pk-cancel">Cancel</button></div>`;
  $('h2', dlg).textContent = title;
  const list = $('.pk-list', dlg), find = $('.pk-find', dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  for (const sec of sections) {
    if (sections.length > 1) list.appendChild(Object.assign(document.createElement('h3'), { className: 'pk-sec', textContent: sec.title }));
    if (!sec.items.length) list.appendChild(Object.assign(document.createElement('p'), { className: 'hint pk-empty', textContent: sec.empty || 'Nothing here yet.' }));
    for (const it of sec.items) {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'pk-row' });
      b.innerHTML = '<span class="asset-thumb"></span><span class="pk-nm"><b></b><small></small></span>';
      const th = $('.asset-thumb', b);
      if (typeof it.thumb === 'string') th.textContent = it.thumb; else if (it.thumb) th.appendChild(it.thumb);
      $('b', b).textContent = it.name;
      $('small', b).textContent = it.meta || '';
      b.dataset.q = `${it.name} ${it.meta || ''}`.toLowerCase();
      b.onclick = () => { close(); it.pick(); };
      list.appendChild(b);
    }
  }
  for (const x of extra) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: x.label });
    b.onclick = () => { close(); x.run(); };
    $('.pk-extra', dlg).appendChild(b);
  }
  find.hidden = $$('.pk-row', list).length < 7;
  find.oninput = () => { const q = find.value.trim().toLowerCase(); for (const r of $$('.pk-row', list)) r.hidden = !!q && !r.dataset.q.includes(q); };
  find.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $$('.pk-row', list).find((r) => !r.hidden)?.click(); } };
  $('.pk-cancel', dlg).onclick = close;
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
  document.body.appendChild(dlg);
  dlg.showModal();
  (find.hidden ? $('.pk-row', list) || $('.pk-cancel', dlg) : find).focus();
}
/** Insert › Puppet…: one of the cast into this scene, or a new puppet into the cast (and this scene). */
function insertPuppet() {
  pickAsset({
    title: 'Insert a puppet',
    sections: [
      { title: 'In this show', empty: 'No puppets in this show yet: pick one below.', items: comp.cast.map((c) => ({ thumb: puppetThumb(c), name: c.name, meta: KIND_BLURB(c) + (laneOf(scene, c.id) ? ' · in this scene' : ''), pick: () => addPuppetToScene(c.id) })) },
      { title: 'A new puppet', items: Object.entries(PUPPET_KINDS).filter(([, k]) => k.svg || k.url).map(([id, k]) => ({ thumb: kindThumb(k), name: k.label, meta: k.about, pick: () => addPuppet(id) })) },
    ],
    extra: [{ label: 'Import a puppet…', run: () => puppetIn.click() }],
  });
}
/** Insert › Art…: a drawing, photo or video from the art library into this scene. */
function insertArt() {
  pickAsset({
    title: 'Insert art',
    sections: [{ title: 'Art', empty: 'No art yet: upload a drawing, a photo or a video.', items: artFiles.map((f) => ({
      thumb: f.kind === 'video' ? Object.assign(document.createElement('video'), { src: f.url + '#t=0.1', muted: true, playsInline: true, preload: 'metadata' }) : Object.assign(document.createElement('img'), { src: f.url, alt: '' }),
      name: f.name, meta: `${(f.file.match(/\.(\w+)$/)?.[1] || '').toUpperCase()}${f.w && f.h ? ` · ${Math.round(f.w)}×${Math.round(f.h)}` : ''}`,
      pick: () => addArt(f.file),
    })) }],
    extra: [{ label: 'Upload art…', run: () => $('#art-file').click() }],
  });
}
/** Insert › Audio…: a sound from the library, as a track that starts at this scene. */
function insertAudio() {
  pickAsset({
    title: 'Insert audio',
    sections: [{ title: 'Audio', empty: 'No sounds yet. Upload music or sound effects (MP3, WAV, OGG, M4A).', items: soundFiles.map((f) => ({
      thumb: '♪', name: f.name, meta: `${Math.max(1, Math.round(f.bytes / 1024))} KB · a track from this scene on`, pick: () => addTrack(f),
    })) }],
    extra: [{ label: 'Upload sound…', run: () => $('#audio-file-in').click() }],
  });
}
const chartItems = () => CHART_TYPES.map(([k, label]) => ({ label, run: () => addMade('chart', k) }));
const shapeItems = () => SHAPES.map(([k, label]) => ({ label, run: () => addMade('shape', k) }));
/** Runs fn when a scene is selected (everything inserted goes into it); else says so. */
const inScene = (fn) => (...a) => (scene ? fn(...a) : toast('Select a scene first.'));
$('#btn-insert-menu').onclick = inScene((e) => menuAt(e.currentTarget, [
  { label: 'Puppet…', icon: 'puppet', run: insertPuppet },
  { label: 'Art…', icon: 'art', run: insertArt },
  { label: 'Audio…', icon: 'audio', run: insertAudio },
  null,
  { label: 'Text', icon: 'text', run: () => addMade('text') },
  { label: 'Chart', icon: 'chart', sub: chartItems() },
  { label: 'Shape', icon: 'shape', sub: shapeItems() },
]));
// ---- the toolbar: its icons, the tools, insert ----
for (const b of $$('#toolbar [data-icon]')) b.innerHTML = MENU_ICONS[b.dataset.icon] || '';
$('#tool-select').onclick = () => { penTool(false); setHand(false); setDirect(false); };
$('#tool-direct').onclick = () => setDirect(true);
$('#tool-hand').onclick = () => setHand(!document.body.classList.contains('hand-on'));
$('#tb-text').onclick = inScene(() => addMade('text'));
$('#tb-shape').onclick = inScene((e) => menuAt(e.currentTarget, shapeItems()));
$('#tb-chart').onclick = inScene((e) => menuAt(e.currentTarget, chartItems()));
$('#tb-puppet').onclick = inScene(insertPuppet);
$('#tb-art').onclick = inScene(insertArt);
$('#tb-audio').onclick = inScene(insertAudio);
compName.value = comp.name;
document.title = startAtLoad ? 'PuppetMaster' : `${comp.name} – PuppetMaster`;
renderShowPath();
syncActors();
layoutActors();
for (const a of actors.values()) a.goHome();
selectScene(comp.scenes.find((s) => s.id === settings.scene) || comp.scenes[0] || null);
resetHistory(); // (the show open at load: its first change can be undone too)

saveStatus.textContent = showsUnloaded ? 'Your shows didn\'t load from the server: reload the page (nothing here is saved)' : store.online ? 'All changes saved' : 'Server offline: saving in this browser';
if (startAtLoad) showStart();
loadArt().then(convertAllBackgrounds);
loadSounds();
loadElevenVoices();
window.theatre = { lanesFromText, clipsFromScripts, playScene, tl, valueAt, valuesAt, layerOf, setProp, sampleKeys, cleanAnim, get scene() { return scene; }, selectScene, get comp() { return comp; }, actors, run, present, stopAll, resetStage, audio,
  get compositions() { return compositions; }, openComposition, showPath: (c) => showPaths.get(c), showSavedNow: (c) => showSaved.get(c) === showKey(c) };

// (var: showArt can run before this end of the file has been read)
// ---- stage looks: effects over the whole stage, a scene's own (scene.stageFx = { prop: value }; a look is on while it has a value there) ----
// They are drawn in a layer over the puppets and art (#stage-fx): grain, vignette, scanlines and rays as overlays, and the colour changes as
// a backdrop filter of what is behind it. They aren't keyframed: a scene has its look, and the next scene can have another.
export var STAGE_FX_GROUPS = [['film', 'Film look'], ['tv', 'Old TV'], ['rays', 'Light rays'], ['rain', 'Rain'], ['snow', 'Snow'], ['leaves', 'Falling leaves'], ['confetti', 'Confetti'],
  ['fog', 'Fog'], ['water', 'Underwater'], ['tod', 'Time of day'], ['letterbox', 'Letterbox'], ['bokeh', 'Bokeh lights'], ['flare', 'Lens flare'], ['dream', 'Dream']];
export var STAGE_FX_HELP = { film: 'Grain, flicker, a vignette and a faded tint, like old film', tv: 'Scanlines, a rounded glass screen and a rolling bar, like an old television', rays: 'Beams of light spilling across the stage from a window or a lamp',
  rain: 'Slanting rain streaking down, and the light a little greyer', snow: 'Snowflakes drifting down and swaying', leaves: 'Leaves or petals tumbling down on the wind',
  confetti: 'Coloured confetti fluttering down: a party, a win', fog: 'Fog drifting across, thickest near the ground', water: 'A blue-green tint, rippling light and rising bubbles',
  tod: 'The light of an hour of the day: dawn, golden afternoon, sunset or night', letterbox: 'Black bars top and bottom, like a wide cinema screen',
  bokeh: 'Soft circles of out-of-focus light floating in front', flare: 'A camera lens catching a bright light: a glow, a streak and rings', dream: 'Soft focus and a hazy glow round the edges: a dream or a memory' };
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
/** Draw the stage looks fx into host (a layer over a stage w × h px). */
function stageFxInto(host, fx, w, h) {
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
    if (v('filmGrain') > 0) {
      grainTiles ||= makeGrainTiles();
      const g = layer(`mix-blend-mode: overlay; opacity: ${(0.6 * v('filmGrain')).toFixed(3)}; background-size: ${Math.max(60, w / 6).toFixed(0)}px`);
      let last = 0;
      animate(g, (now) => { if (now - last < 42) return; last = now; g.style.backgroundImage = grainTiles[(Math.random() * 4) | 0]; g.style.backgroundPosition = `${(Math.random() * 160) | 0}px ${(Math.random() * 160) | 0}px`; });
    }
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
  tag();
  const byLook = new Map();
  for (const [g, f] of filters.list) byLook.set(g, [...(byLook.get(g) || []), f]);
  for (const [g, fs] of [...byLook].reverse()) { // (under the others: one layer per look, so each can fade by itself)
    const b = layer(`backdrop-filter: ${fs.join(' ')}; -webkit-backdrop-filter: ${fs.join(' ')}`);
    b.dataset.g = g; b._op = 1; host.prepend(b);
  }
}
/** Fade each stage look on the stage to how much of it shows in scene sc at time t (sc.lookTimes): its layers' opacity, hidden at 0. */
function applyLookTimes(sc, t = 0) {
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
function applyLookAnim(sc, t) {
  if (!hasLookAnim(sc) || typeof stageFxReady === 'undefined' || !stageFxReady || sc !== artShown) return;
  const now = performance.now();
  if (running && now - lookAnimLast < 50) return;
  lookAnimLast = now;
  applyStageFx(sc, false, t);
}
export var stageFxReady = true;
new ResizeObserver(() => applyStageFx(artShown)).observe(stageEl);
applyStageFx(artShown);
renderStageFx();
renderTimeline(); // (its stage-look rows: it was first drawn before this end of the file had been read)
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
function applyEventLook(look, cam, over, w, h) {
  const k = w / 1000;
  cam.style.transform = look && (look.dx || look.dy || look.rot || look.scale !== 1)
    ? `translate(${(look.dx * k).toFixed(2)}px, ${(look.dy * k).toFixed(2)}px) rotate(${look.rot.toFixed(3)}deg) scale(${look.scale.toFixed(4)})` : '';
  cam.style.transformOrigin = look && look.scale !== 1 ? `${look.ox}% ${look.oy}%` : '';
  if (!over) return;
  let fl = over._flash, bo = over._bolt;
  if (!fl) {
    fl = over._flash = Object.assign(document.createElement('div'), { className: 'ev-flash' });
    bo = over._bolt = document.createElementNS(SVGNS, 'svg');
    bo.setAttribute('class', 'ev-bolt');
    over.append(fl, bo);
  }
  const f = look?.flash.filter((x) => x.a > 0.003) || [];
  fl.style.opacity = f.length ? String(Math.min(1, f.reduce((a, x) => a + x.a, 0)).toFixed(3)) : '0';
  if (f.length) fl.style.background = f.reduce((a, x) => (x.a > a.a ? x : a)).color;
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
var evLast = { sc: null, t: 0 }, evRaf = 0; // (var: the stage is drawn before this end of the file has been read)
/** The stage events of scene sc at its time t (and those fired by actions), on the stage. No scene: clear them. */
export function drawStageEvents(sc, t = 0) {
  if (typeof stageEl === 'undefined' || !stageEl) return;
  if (sc) { applyLookAnim(sc, t); applyLookTimes(sc, t); }
  evLast = { sc, t, at: performance.now() };
  let over = document.getElementById('stage-events');
  const look = sc || liveEvents.length ? eventLook(eventsAt(sc, t, liveEvents, performance.now() / 1000)) : null;
  if (!over && !look) { actorsEl.style.transform = ''; return; }
  if (!over) { over = Object.assign(document.createElement('div'), { id: 'stage-events', className: 'stage-events' }); stageEl.appendChild(over); }
  applyEventLook(look, actorsEl, over, stageEl.clientWidth, stageEl.clientHeight);
  if (running && sc && sceneTok.sc === sc) for (const ev of sceneEvents(sc)) { // (thunder for the timeline's lightning, once as each strikes)
    if (ev.type !== 'lightning' || !(t >= ev.t && t < ev.t + 0.25)) continue;
    const heard = (sceneTok.thunder ||= new Set());
    if (!heard.has(ev.id)) { heard.add(ev.id); thunderSound(0.25 + seeded(ev.id)() * 0.5, ev.strength / 100); }
  }
}
/** Fire a stage event now, from an [action] (mult: × its strength). Resolves when it is over. */
export function fireStageEvent(type, mult = 1) {
  const ev = newStageEvent(type, 0, mult), x = { ev, at0: performance.now() / 1000 };
  ev.id = uid(); // (a fresh shake each time)
  liveEvents.push(x);
  if (type === 'lightning' && (running || tl.previewing)) thunderSound(0.25 + Math.random() * 0.5, ev.strength / 100);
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
/** Thunder, made on the fly: a crack, then low rumbling noise rolling away, after delay seconds. */
function thunderSound(delay = 0.4, strength = 0.8) {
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
    { note: `Add at the playhead (${fmtT(tl.t)}). It happens to the whole stage; or put [shake], [lightning], [flash] or [zoomPunch] in a line to have it on a word.` },
    ...Object.entries(STAGE_EVENTS).map(([type, d]) => ({ label: `${d.icon}  ${d.label}`, run: () => addStageEvent(type, tl.t) })),
    null,
    { label: '✨ Explore stage events…', run: () => openEffectExplorer({ tab: 'events' }) },
  ]);
}
/** A stage event of a type at t in the selected scene: added, shown on the stage, and its settings opened. */
function addStageEvent(type, t = tl.t, vals = null) {
  if (!scene) return null;
  const ev = { ...newStageEvent(type, t), ...(vals || {}) };
  ev.t = r1(Math.max(0, t));
  (scene.events ||= []).push(ev);
  stageEventsChanged();
  previewStageEvent(ev);
  toast(`${STAGE_EVENTS[type].label} at ${fmtT(ev.t)}`);
  return ev;
}
/** After a change to the selected scene's events: in time order, saved, and the ruler, the panel and the stage redrawn. */
function stageEventsChanged() {
  if (!scene) return;
  if (scene.events) { scene.events.sort((a, b) => a.t - b.t); if (!scene.events.length) delete scene.events; }
  save(); renderTimeline(); renderStageEvents(); applyPresence();
}
/** Play one stage event on the stage, in the editor (not while a scene plays). */
function previewStageEvent(ev) {
  if (running || !scene) return;
  const sc = scene, t0 = performance.now(), my = (previewStageEvent.tok = {});
  if (ev.type === 'lightning') thunderSound(0.2, ev.strength / 100);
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
/** The settings of one stage event of the selected scene, in a light box: when, how long, its own settings; see it, or take it away. */
function editStageEvent(ev) {
  $('dialog.ev-edit')?.remove();
  const d = STAGE_EVENTS[ev.type], dlg = Object.assign(document.createElement('dialog'), { className: 'lightbox ev-edit' });
  dlg.innerHTML = `<h2></h2><p class="hint"></p><div class="fxx-ctls"></div>
    <div class="row lb-buttons"><button type="button" class="ev-play">▶ See it</button><button type="button" class="ev-del danger">Remove</button><span class="spacer"></span><button type="button" class="primary ev-done">Done</button></div>`;
  $('h2', dlg).textContent = `${d.icon} ${d.label}`;
  $('.hint', dlg).textContent = d.help;
  const ctls = $('.fxx-ctls', dlg), changed = () => { save(); renderTimeline(); renderStageEvents(); applyPresence(); };
  ctls.appendChild(fxControl({ label: 'At', lim: [0, Math.max(60, Math.ceil(ev.t + 10))], step: 0.1, unit: 's', help: 'When it happens, in seconds from the start of the scene' }, ev.t, (x) => { ev.t = r1(x); scene.events.sort((a, b) => a.t - b.t); changed(); }));
  ctls.appendChild(fxControl({ label: 'Length', lim: [0.1, 10], step: 0.05, unit: 's', help: 'How long it lasts' }, ev.dur, (x) => { ev.dur = x; changed(); }));
  for (const [k, p] of Object.entries(d.props)) ctls.appendChild(fxControl(p, ev[k], (x) => { ev[k] = x; changed(); }));
  document.body.appendChild(dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  $('.ev-play', dlg).onclick = () => previewStageEvent(ev);
  $('.ev-del', dlg).onclick = () => { scene.events = sceneEvents(scene).filter((x) => x !== ev); close(); stageEventsChanged(); };
  $('.ev-done', dlg).onclick = close;
  dlg.addEventListener('mousedown', (e2) => { if (e2.target === dlg) close(); });
  dlg.showModal();
}
/** The selected scene's stage events, in the Scenes panel: each one (click it for its settings, ✕ takes it away), and + to add one. */
function renderStageEvents() {
  const box = $('#sc-events');
  if (!box) return;
  box.replaceChildren();
  const list = scene ? sceneEvents(scene) : [];
  if (!list.length) box.innerHTML = '<p class="hint">None. Shakes, lightning, flashes and zoom punches happen to the whole stage at a time you pick.</p>';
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

// ---- the effect explorer: every layer effect, transition and stage look, live on a sample, to try out and add to a layer or the scene ----
var SAMPLE_PUPPET = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 260"><ellipse cx="100" cy="250" rx="62" ry="8" fill="#000" opacity=".18"/>
  <path d="M46 150 Q30 190 40 222" stroke="#c85f1d" stroke-width="16" stroke-linecap="round" fill="none"/><path d="M154 150 Q176 120 170 88" stroke="#c85f1d" stroke-width="16" stroke-linecap="round" fill="none"/>
  <rect x="52" y="120" width="96" height="118" rx="34" fill="#ec7c23"/><rect x="70" y="150" width="60" height="44" rx="12" fill="#ffd28a"/>
  <circle cx="100" cy="78" r="52" fill="#ffcf9e"/><path d="M50 70 Q60 20 100 24 Q142 20 150 70 Q130 44 100 46 Q70 44 50 70Z" fill="#5a3a22"/>
  <circle cx="82" cy="80" r="7" fill="#2b1d12"/><circle cx="118" cy="80" r="7" fill="#2b1d12"/><circle cx="84" cy="78" r="2" fill="#fff"/><circle cx="120" cy="78" r="2" fill="#fff"/>
  <path d="M80 102 Q100 120 120 102" stroke="#2b1d12" stroke-width="5" stroke-linecap="round" fill="none"/><circle cx="68" cy="96" r="7" fill="#f59a8a" opacity=".6"/><circle cx="132" cy="96" r="7" fill="#f59a8a" opacity=".6"/></svg>`;
/** What the explorer shows effects on: the layer they are for, else a puppet on the stage, else a drawn sample. */
function explorerSample(L) {
  let n = null;
  if (L?.kind === 'puppet') n = actors.get(L.cast.id)?.svg?.cloneNode(true);
  else if (L?.kind === 'art') { const el = artEls.get(L.art.id); if (el?.tagName === 'IMG') n = el.cloneNode(true); }
  if (!n) { const t = document.createElement('div'); t.innerHTML = SAMPLE_PUPPET; n = t.firstElementChild; }
  n.removeAttribute('id');
  n.removeAttribute('class');
  n.style.cssText = 'width:100%;height:100%;display:block;object-fit:contain';
  return n;
}
export function openEffectExplorer({ L = null, tab = 'layer' } = {}) {
  $('dialog.fxx')?.remove();
  const dlg = Object.assign(document.createElement('dialog'), { className: 'lightbox fxx' });
  dlg.innerHTML = `<div class="fxx-head"><h2>Effect explorer</h2>
      <div class="fxx-tabs" role="tablist"><button type="button" data-tab="layer">Layer effects</button><button type="button" data-tab="trans">Transitions</button><button type="button" data-tab="stage">Stage looks</button><button type="button" data-tab="events">Stage events</button></div>
      <span class="spacer"></span><span class="fxx-for"></span><button type="button" class="fxx-close" title="Close (Esc)">✕</button></div>
    <div class="fxx-body"><div class="fxx-grid"></div><aside class="fxx-detail"></aside></div>`;
  document.body.appendChild(dlg);
  const name = L ? layerName(L) : null, sample = explorerSample(L), grid = $('.fxx-grid', dlg), detail = $('.fxx-detail', dlg);
  $('.fxx-for', dlg).textContent = L ? `For: ${name}` : scene ? `Stage looks go on: ${scene.name || 'this scene'}` : '';
  let views = [], raf = 0, cur = null;
  const close = () => { cancelAnimationFrame(raf); dlg.close(); dlg.remove(); };
  $('.fxx-close', dlg).onclick = close;
  dlg.addEventListener('close', () => { cancelAnimationFrame(raf); dlg.remove(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });

  /** A little stage with the sample on it. */
  function makeView(big) {
    const view = Object.assign(document.createElement('div'), { className: 'fxx-view' + (big ? ' big' : '') });
    const item = Object.assign(document.createElement('div'), { className: 'fxx-item' });
    item.appendChild(sample.cloneNode(true));
    const over = Object.assign(document.createElement('div'), { className: 'fxx-over' });
    view.append(item, over);
    return { view, item, over };
  }
  const kOf = (v) => (v.view.clientWidth || 200) / 400; // (the sample fills the little stage, so it is shown as if close up)
  /** Show the effect on a view: kind layer / trans / stage, at time now (transitions loop through In, a hold, then Out). */
  function paint(v, it, vals, now) {
    if (it.kind === 'layer') { // (a shockwave is a moment: while it is looked at, it plays round and round)
      const show = it.key === 'shock' && v.live ? { ...vals, shock: Math.round(((now / 1600) % 1) * 100) } : vals;
      v.item.style.filter = fxFilter(show, 100, v.item, kOf(v));
      v.item.style.webkitBoxReflect = fxReflect(show, kOf(v));
      if (it.key === 'reflect') Object.assign(v.item.style, { top: '3%', bottom: '40%' }); // (room under it for the reflection)
      return;
    }
    if (it.kind === 'stage') { const key = JSON.stringify(vals) + v.view.clientWidth; if (v.key !== key) { v.key = key; stageFxInto(v.over, vals, v.view.clientWidth, v.view.clientHeight); } return; }
    if (it.kind === 'event') { // (round and round while looked at; else a still of its strongest moment)
      const still = { shake: 0.12, lightning: 0.04, flash: 0.06, zoomPunch: 0.18 }[it.key] * vals.dur, at = v.live ? (now / 1000) % (vals.dur + 0.9) : still;
      applyEventLook(eventLook([{ ev: vals, at }]), v.item, v.over, v.view.clientWidth, v.view.clientHeight);
      return;
    }
    const dur = vals.dur, cyc = dur * 2 + 1.6, t = v.live ? ((now / 1000) % cyc) : dur * 0.55;
    const n = t < dur ? { type: it.key, dir: 'in', u: t / dur } : t < dur + 0.8 ? null : t < dur * 2 + 0.8 ? { type: it.key, dir: 'out', u: (t - dur - 0.8) / dur } : { type: it.key, dir: 'out', u: 1 };
    const tl = transLook(n) || {}, W = v.view.clientWidth, H = v.view.clientHeight;
    Object.assign(v.item.style, {
      opacity: String(tl.op ?? 1),
      transform: [tl.dx || tl.dy ? `translate(${((tl.dx || 0) * W).toFixed(1)}px, ${((tl.dy || 0) * H).toFixed(1)}px)` : '', tl.rot ? `rotate(${tl.rot.toFixed(1)}deg)` : '', tl.scale !== undefined ? `scale(${tl.scale.toFixed(3)})` : '', (tl.sx ?? 1) !== 1 || (tl.sy ?? 1) !== 1 ? `scale(${(tl.sx ?? 1).toFixed(3)}, ${(tl.sy ?? 1).toFixed(3)})` : ''].join(' '),
      filter: transFilter(tl, v.item, kOf(v)),
      clipPath: transClip(tl, undefined, v.item.offsetWidth, v.item.offsetHeight),
    });
  }
  const loop = (now) => { for (const x of views) if (x.v.live || x.it.kind === 'trans') paint(x.v, x.it, x.vals, now); raf = requestAnimationFrame(loop); };
  const defaults = (it) => (it.kind === 'layer' ? Object.fromEntries(fxProps(it.key).map((k) => [k, XPROPS[k].dflt]))
    : it.kind === 'stage' ? Object.fromEntries(stageFxProps(it.key).map((k) => [k, SPROPS[k].dflt])) : it.kind === 'event' ? newStageEvent(it.key, 0) : { dur: TRANS_DUR[it.key] });
  const items = {
    layer: FX_GROUPS.map(([key, label]) => ({ kind: 'layer', key, label, help: FX_GROUP_HELP[key] })),
    trans: TRANSITIONS.map(([key, label]) => ({ kind: 'trans', key, label, help: TRANS_HELP[key] })),
    stage: STAGE_FX_GROUPS.map(([key, label]) => ({ kind: 'stage', key, label, help: STAGE_FX_HELP[key] })),
    events: Object.entries(STAGE_EVENTS).map(([key, d]) => ({ kind: 'event', key, label: `${d.icon} ${d.label}`, help: d.help })),
  };
  function showTab(t) {
    tab = t;
    for (const b of $$('.fxx-tabs button', dlg)) b.classList.toggle('on', b.dataset.tab === t);
    grid.replaceChildren();
    views = [];
    for (const it of items[t]) {
      const card = Object.assign(document.createElement('button'), { type: 'button', className: 'fxx-card', title: it.help || '' });
      const v = makeView(false), vals = defaults(it);
      card.append(v.view, Object.assign(document.createElement('span'), { textContent: it.label }));
      card.onmouseenter = () => { v.live = true; };
      card.onmouseleave = () => { v.live = false; paint(v, it, vals, 0); };
      card.onclick = () => select(it, card);
      grid.appendChild(card);
      views.push({ v, it, vals });
    }
    requestAnimationFrame(() => { for (const x of views) paint(x.v, x.it, x.vals, 0); });
    select(items[t][0], grid.firstElementChild);
  }
  function select(it, card) {
    for (const c of grid.children) c.classList.toggle('on', c === card);
    views = views.filter((x) => !x.detail);
    const vals = defaults(it), v = makeView(true);
    v.live = true;
    cur = { it, vals, v };
    detail.replaceChildren();
    detail.append(Object.assign(document.createElement('h3'), { textContent: it.label }), v.view);
    if (it.help) detail.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: it.help }));
    const ctls = Object.assign(document.createElement('div'), { className: 'fxx-ctls' });
    const repaint = () => paint(v, it, vals, performance.now());
    if (it.kind === 'layer') for (const k of fxProps(it.key)) ctls.appendChild(fxControl(XPROPS[k], vals[k], (x) => { vals[k] = x; repaint(); }));
    else if (it.kind === 'stage') for (const k of stageFxProps(it.key)) ctls.appendChild(fxControl(SPROPS[k], vals[k], (x) => { vals[k] = x; repaint(); }));
    else if (it.kind === 'event') {
      ctls.appendChild(fxControl({ label: 'Length', lim: [0.1, 10], step: 0.05, unit: 's', help: 'How long it lasts' }, vals.dur, (x) => { vals.dur = x; }));
      for (const [k, p] of Object.entries(STAGE_EVENTS[it.key].props)) ctls.appendChild(fxControl(p, vals[k], (x) => { vals[k] = x; }));
    }
    else ctls.appendChild(fxControl({ label: 'Duration', lim: [0.1, 5], step: 0.1, unit: 's', help: 'How long it takes' }, vals.dur, (x) => { vals.dur = x; }));
    detail.appendChild(ctls);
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
    } else if (it.kind === 'event') {
      if (scene) btn(`Add at ${fmtT(tl.t)} in ${scene.name || 'this scene'}`, () => {
        const { id, t, type, ...rest } = vals;
        addStageEvent(it.key, tl.t, rest);
      }, true);
      const tag = `[${it.key}]`;
      btn(`Copy ${tag}`, () => { navigator.clipboard?.writeText(tag).then(() => toast(`${tag} copied: paste it into a line`), () => toast(tag)); });
      detail.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: `It goes on the scene's timeline at the playhead (move the playhead first, or drag its marker on the ruler after). Or write ${tag} in a puppet's line to have it on that word; a number after it, like [${it.key} 2], is × its strength.` }));
    } else if (scene) btn(stageFxOn(scene.stageFx, it.key) ? 'Update in this scene' : 'Use in this scene', () => {
      scene.stageFx = { ...(scene.stageFx || {}), ...vals };
      save(); applyStageFx(scene, true); renderStageFx(); toast(`${scene.name || 'This scene'}: ${it.label}`); select(it, card);
    }, true);
    if (!acts.children.length) acts.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: it.kind === 'stage' || it.kind === 'event' ? 'Select a scene to use it.' : 'Select a puppet or a piece of art, then open the explorer from its Effects, to add this to it.' }));
    detail.appendChild(acts);
    views.push({ v, it, vals, detail: true });
    requestAnimationFrame(repaint);
  }
  for (const b of $$('.fxx-tabs button', dlg)) b.onclick = () => showTab(b.dataset.tab);
  dlg.showModal();
  showTab(tab);
  raf = requestAnimationFrame(loop);
}

// Back to this page: take a newer copy of the open show (freshenShow). Added last: startup waits (the puppets load) partway through
// this file, and a focus during that wait used to reach freshenShow before `running` and `pen` existed (a ReferenceError).
document.addEventListener('visibilitychange', () => { if (!document.hidden) freshenShow(); });
window.addEventListener('focus', () => freshenShow());

// ---- preview zoom and pan ----
// The stage is laid out at zoom × the size that fits the panel (so it stays sharp and its own pixels stay true for dragging and
// drawing), centred, then moved by the pan. Presenting always shows it fitted (builder.css). The wheel or a pinch zooms about
// the pointer; Shift + wheel, a sideways swipe, the Hand tool (H), Space + drag or the middle button pans.
export const pv = { z: 1, x: 0, y: 0, space: false, over: false, drag: null };
const PV_MIN = 0.25, PV_MAX = 8;
const pvZoomSel = $('#pv-zoom-sel');
/** The stage's size at zoom 1 (fitted in the frame), and the frame's. */
function pvSizes() {
  const fw = stageFrame.clientWidth, fh = stageFrame.clientHeight, w = Math.min(fw, fh * 16 / 9);
  return { fw, fh, w, h: w * 9 / 16 };
}
function pvApply() {
  const { fw, fh, w, h } = pvSizes();
  const mx = Math.max(0, (w * pv.z - fw) / 2), my = Math.max(0, (h * pv.z - fh) / 2); // (no further than an edge of the stage reaching the frame's edge)
  pv.x = Math.min(mx, Math.max(-mx, pv.x)); pv.y = Math.min(my, Math.max(-my, pv.y));
  stageFrame.style.setProperty('--zoom', pv.z);
  stageFrame.style.setProperty('--pan-x', pv.x.toFixed(1) + 'px');
  stageFrame.style.setProperty('--pan-y', pv.y.toFixed(1) + 'px');
  const val = String(+pv.z.toFixed(3));
  let opt = [...pvZoomSel.options].find((o) => o.value === val);
  $$('option.pv-custom', pvZoomSel).forEach((o) => { if (o !== opt) o.remove(); });
  if (!opt) { opt = new Option(`${Math.round(pv.z * 100)}%`, val); opt.className = 'pv-custom'; pvZoomSel.add(opt); }
  pvZoomSel.value = val;
}
/** Zoom to z, keeping the point at (cx, cy) on screen (default: the frame's centre) where it is. */
function pvZoom(z, cx, cy) {
  z = Math.min(PV_MAX, Math.max(PV_MIN, z));
  const r = stageFrame.getBoundingClientRect();
  const dx = (cx ?? r.left + r.width / 2) - (r.left + r.width / 2), dy = (cy ?? r.top + r.height / 2) - (r.top + r.height / 2);
  pv.x = dx - (dx - pv.x) * z / pv.z; pv.y = dy - (dy - pv.y) * z / pv.z;
  pv.z = z;
  pvApply();
}
const pvStep = (dir) => { const steps = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8]; return dir > 0 ? steps.find((s) => s > pv.z + 1e-3) ?? PV_MAX : [...steps].reverse().find((s) => s < pv.z - 1e-3) ?? PV_MIN; };
const pvFit = () => { pv.x = pv.y = 0; pvZoom(1); };
$('#pv-zoom-in').onclick = () => pvZoom(pvStep(1));
$('#pv-zoom-out').onclick = () => pvZoom(pvStep(-1));
pvZoomSel.onchange = () => { if (+pvZoomSel.value === 1) pvFit(); else pvZoom(+pvZoomSel.value); pvZoomSel.blur(); }; // (blurred: so H, V and the other keys work again)
const pvLive = () => !document.body.classList.contains('presenting');
stageFrame.addEventListener('wheel', (e) => {
  if (!pvLive()) return;
  e.preventDefault();
  const k = e.deltaMode === 1 ? 16 : 1;
  if (e.shiftKey || (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaX) > Math.abs(e.deltaY))) { // Shift + wheel, or a sideways swipe: pan
    pv.x -= (e.deltaX || e.deltaY) * k; if (!e.shiftKey) pv.y -= e.deltaY * k;
    pvApply();
    return;
  }
  const d = Math.max(-50, Math.min(50, e.deltaY * k)); // the wheel (and a pinch, which comes as a wheel with ctrlKey): zoom about the pointer
  pvZoom(pv.z * Math.exp(-d * 0.006), e.clientX, e.clientY);
}, { passive: false });
stageFrame.addEventListener('pointerenter', () => { pv.over = true; });
stageFrame.addEventListener('pointerleave', () => { pv.over = false; });
const handOn = () => document.body.classList.contains('hand-on');
export const pvReady = (on) => { pv.space = on; stageFrame.classList.toggle('pan-ready', on && pvLive()); }; // (Space held; the Hand tool's cursor comes from body.hand-on)
/** The Hand tool (H): dragging the preview pans it, and nothing on the stage is picked or moved. V or the Select tool ends it. */
function setHand(on) {
  if (on && pen) penTool(false);
  if (on) document.body.classList.remove('direct-on');
  document.body.classList.toggle('hand-on', on);
  penShown();
  pvReady(pv.space);
}
document.addEventListener('keydown', (e) => {
  if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || !pvLive()) return;
  const k = e.key.toLowerCase();
  if (k === 'h') { e.preventDefault(); setHand(true); }
  else if (k === 'a' && !e.shiftKey) { e.preventDefault(); setDirect(true); }
  else if (k === 'v' && (handOn() || directOn())) { e.preventDefault(); setHand(false); setDirect(false); }
});
document.addEventListener('keydown', (e) => { // Space over the preview: the hand (before the timeline's Space, which would play)
  if (e.key !== ' ' || !pv.over || !pvLive() || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!e.repeat) pvReady(true);
}, true);
document.addEventListener('keyup', (e) => { if (e.key === ' ' && pv.space) pvReady(false); }, true);
window.addEventListener('blur', () => pvReady(false));
stageFrame.addEventListener('pointerdown', (e) => {
  if (!pvLive() || !(e.button === 1 || (e.button === 0 && (pv.space || handOn())))) return;
  e.preventDefault(); e.stopPropagation();
  pv.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: pv.x, py: pv.y };
  try { stageFrame.setPointerCapture(e.pointerId); } catch { /* (no such pointer) */ }
  stageFrame.classList.add('panning');
}, true);
stageFrame.addEventListener('pointermove', (e) => {
  if (pv.drag?.id !== e.pointerId) return;
  pv.x = pv.drag.px + e.clientX - pv.drag.x; pv.y = pv.drag.py + e.clientY - pv.drag.y;
  pvApply();
});
const pvEnd = (e) => { if (pv.drag?.id !== e.pointerId) return; pv.drag = null; stageFrame.classList.remove('panning'); };
stageFrame.addEventListener('pointerup', pvEnd);
stageFrame.addEventListener('pointercancel', pvEnd);
stageFrame.addEventListener('click', (e) => { if (pvLive() && (pv.space || handOn())) { e.stopImmediatePropagation(); e.preventDefault(); } }, true); // (a pan isn't a click on the stage)
stageFrame.addEventListener('dblclick', (e) => { if (pvLive() && (pv.space || handOn())) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
stageFrame.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); }); // (no middle-click paste or autoscroll)
stageFrame.addEventListener('mousedown', (e) => { if (e.button === 1 && pvLive()) e.preventDefault(); }, true); // (no autoscroll)
new ResizeObserver(() => pvApply()).observe(stageFrame);
pvApply();
