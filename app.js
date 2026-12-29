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
import { setupCaptions } from './editor/captions.mjs';
import { createScriptEditor, createActionPalette } from './script-editor.js';
import { renderEffectsPanel, setupEffectsPanel } from './editor/effects-panel.mjs';
import { loadCustomEffects, refreshCustomEffects, setupCustomFx, watchCustomEffects } from './editor/custom-fx.mjs';
import { setupEyedropper } from './editor/eyedropper.mjs';
import { setupSettings } from './editor/settings.mjs';
import { setShapeTool, setupShapeTools } from './editor/shape-tools.mjs';
import { initDock } from './dock.js';
import { chartSvg, newChart, CHART_TYPES, PALETTE } from './charts.js';
import {
  BLENDS, DIR_TRANSITIONS, EASES, EVENT_TAGS, FONTS, LIGHT_TYPES, LIMITS, PRIMS, SCENE_DIRS, SCENE_TRANS, SCENE_TRANS_DUR, SHAPES, SPROPS, STAGE_EVENTS, STAGE_SPOTS, TRANSITIONS, TRANS_DUR, XPROPS, isNarrator, NARRATOR, onType,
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
  TL_NAME_W, TL_RULER, activateLane, addStop, applyOff, canEdit, castOf, clipPlays, editLookTime, editorFlush, fmtT, grab, isLocked, laneOf, layerMenu, layerName, layerOf, lockAll, lookSettingCtl, menuAtPointer, palette, playT, puppetColour, r1, rawIn, removeLook, renderTimeline, runLen, sceneIndex, setPlayhead, spanIn, tl, tlRows, toggleLock,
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
  assetEmpty, assetRow, filterAssets, focusConfig, renderComposer, renderConfigHead, renderSceneTrans, renderTracks, setupScenesPanel1, setupScenesPanel2, setupScenesPanel3, setupScenesPanel4, setupScenesPanel5, showAssets, toast,
} from './editor/scenes-panel.mjs';
import {
  KIND_BLURB, kindThumb, loadElevenVoices, playSample, puppetThumb, renderPuppetRows, setupVoices, voiceName,
} from './editor/voices.mjs';
import {
  addPuppet, addTrack, convertAllBackgrounds, convertBackgrounds, fileDrag, importFiles, loadSounds, movedBackgrounds, puppetIn, renderTrackEdit, setupLibrary1, setupLibrary2, setupLibrary3, setupLibrary4, uploadFiles,
} from './editor/library.mjs';
import { setupProjectAssets, showArtFiles, showSoundFiles } from './editor/project-assets.mjs';
import {
  add3d, addMade, artAnchorEl, artAt, artEls, artFile, artName, artRotEl, artSelEl, artSize, artSizeEl, artSizes, artWrapEl, defaultArtW, drawMade, fontOptions, openFonts, penEl, reloadFonts, sceneLayers, setupArt, useFont,
} from './editor/art.mjs';
import {
  SVGNS, addArt, animate, artLook, dissolveFilter, drawArtSel, foldFilter, iceFilter, fxFilter, fxReflect, mblurFilter, meltFilter, moveLayer, pixelsFilter, placeArt, removeArt, selectArt, selectedArt, selectedPuppet, setupSvgFilters, shatterFilter, showArt, swirlFilter, threshFilter,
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
import {
  compName, openComposition, setupShowsMenu1, setupShowsMenu2,
} from './editor/shows-menu.mjs';
import { showStart } from './editor/start-screen.mjs';
import {
  STAGE_FX_GROUPS, STAGE_FX_HELP, applyLookAnim, applyLookTimes, applyStageFx, fxControl, renderStageFx, setupStageLooks, stageFxInto, stageFxOn, stageFxProps,
} from './editor/stage-looks.mjs';
import {
  addStageEvent, applyEventLook,
} from './editor/stage-events.mjs';
import {
  setupEffectExplorer,
} from './editor/effect-explorer.mjs';
import {
  setHand, setupPreviewZoom,
} from './editor/preview-zoom.mjs';


setupLightbox(); // lightbox.mjs
setupSettings(); // settings.mjs: the colour theme, and the ⚙ Settings light box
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
  if (tl.fold > 0.003 && el) f.push(`url(#${foldFilter(el, tl.fold)})`);
  if (tl.dissolve !== undefined) { if (tl.dissolve < 0.005) f.push('opacity(0)'); else if (tl.dissolve < 0.995 && el) f.push(`url(#${dissolveFilter(el, tl.dissolve)})`); }
  if (tl.pixels !== undefined) { if (tl.pixels < 0.005) f.push('opacity(0)'); else if (tl.pixels < 0.995 && el) f.push(`url(#${pixelsFilter(el, tl.pixels)})`); }
  if (tl.melt > 0.002 && el) f.push(`url(#${meltFilter(el, tl.melt)})`);
  for (const kind of ['burn', 'ink', 'brush']) if (tl[kind] !== undefined) { if (tl[kind] < 0.005) f.push('opacity(0)'); else if (tl[kind] < 0.995 && el) f.push(`url(#${threshFilter(el, kind, tl[kind])})`); }
  if (tl.swirl > 0.003 && el) f.push(`url(#${swirlFilter(el, tl.swirl)})`);
  if (tl.ice > 0.01) f.push(`url(#${iceFilter(tl.ice, k)})`);
  if (tl.shatter > 0.003 && el) f.push(`url(#${shatterFilter(el, tl.shatter)})`);
  if (tl.smear > 0.5) f.push(`url(#${mblurFilter(el, tl.smear * k, 0, 'smear')})`);
  if (tl.neon > 0.01) f.push(`saturate(${(1 + 0.6 * tl.neon).toFixed(3)}) brightness(${(1 + 0.35 * tl.neon).toFixed(3)}) drop-shadow(0 0 ${(4 * k).toFixed(1)}px rgba(255, 255, 255, ${(0.9 * tl.neon).toFixed(3)})) drop-shadow(0 0 ${(14 * k).toFixed(1)}px rgba(255, 90, 210, ${(0.7 * tl.neon).toFixed(3)}))`);
  if (tl.shade > 0.01) f.push(`brightness(${(1 - tl.shade).toFixed(3)})`);
  if (tl.blur > 0.05) f.push(`blur(${(tl.blur * k).toFixed(2)}px)`);
  if (Math.abs(tl.hue || 0) > 0.5) f.push(`hue-rotate(${tl.hue.toFixed(1)}deg) saturate(1.6)`);
  if (tl.glow > 0.01) f.push(`brightness(${(1 + 0.9 * tl.glow).toFixed(3)}) saturate(${(1 - 0.4 * tl.glow).toFixed(3)}) drop-shadow(0 0 ${(10 * k).toFixed(1)}px rgba(150, 230, 255, ${(0.95 * tl.glow).toFixed(3)}))`);
  return f.join(' ');
}
/** The value a layer's property has when it has no keys: a puppet at a spot (or home) has no x, y of its own, so its middle is worked out from its figure. */
export function staticVal(L, prop) {
  const it = L.item, d = XPROPS[prop];
  if (d) return (d.fx ? it.fx?.[prop] : d.item !== undefined ? it.items?.[d.item]?.[d.field] : it[d.field]) ?? d.dflt;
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

setupCustomFx(); // custom-fx.mjs: the custom effects (made through the MCP tools), known before the shows are checked
await loadCustomEffects();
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
setupCaptions(); // captions.mjs

setupShowsMenu1(); // shows-menu.mjs
setupProjectAssets(); // project-assets.mjs
setupShowsMenu2(); // shows-menu.mjs
// ---- hot reload: restyle in place for .css; reload for anything else, or a restarted server ----
// In production (the server's hello says prompt) nothing changes by itself: a toast offers Reload or Ignore.
(function hotReload() {
  if (!window.EventSource) return;
  let boot = null, pending = false, prompt = false, offered = null;
  const es = new EventSource('/api/livereload');
  es.addEventListener('hello', (e) => {
    const info = JSON.parse(e.data);
    prompt = !!info.prompt;
    if (boot && info.boot !== boot) update('server restarted');
    if (boot) window.dispatchEvent(new CustomEvent('pm-shows', { detail: {} })); // (connected again: a show may have changed while it wasn't)
    boot = info.boot;
  });
  es.addEventListener('shows', (e) => window.dispatchEvent(new CustomEvent('pm-shows', { detail: JSON.parse(e.data) }))); // a show changed on the server (editor/history.mjs showsChanged)
  es.addEventListener('library', (e) => { // art, sounds, fonts or custom effects added or deleted on the server (by Claude through the MCP tools, say)
    const reload = { art: loadArt, audio: loadSounds, fonts: reloadFonts, effects: refreshCustomEffects }[JSON.parse(e.data).kind];
    if (reload) reload();
  });
  es.addEventListener('change', (e) => { const { file } = JSON.parse(e.data); if (/\.css$/i.test(file) && !prompt) swapCss(file); else update(file); });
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
  const reloadNow = () => { editorFlush(); store.flush(); location.reload(); };
  const update = (why) => (prompt ? offerReload(why) : reloadSoon(why));
  function offerReload(why) { // one toast at a time; Ignore dismisses it until the next update (hidden while presenting: builder.css)
    console.log(`[live] ${why} — update available`);
    if (offered?.isConnected) return;
    offered = Object.assign(document.createElement('div'), { className: 'reload-toast', role: 'status' });
    const text = Object.assign(document.createElement('span'), { textContent: 'A new version of PuppetMaster is available.' });
    const reload = Object.assign(document.createElement('button'), { className: 'primary small', textContent: 'Reload' });
    const ignore = Object.assign(document.createElement('button'), { className: 'small', textContent: 'Ignore' });
    reload.onclick = reloadNow;
    ignore.onclick = () => { offered.remove(); offered = null; };
    offered.append(text, reload, ignore);
    document.body.appendChild(offered);
  }
  function reloadSoon(why) { // not in the middle of a show or an open light box
    if (pending) return;
    pending = true;
    console.log(`[live] ${why} changed — reloading`);
    const tryNow = () => {
      if ($('dialog[open]') || document.body.classList.contains('presenting')) return setTimeout(tryNow, 500);
      reloadNow();
    };
    tryNow();
  }
})();
addEventListener('pagehide', () => { editorFlush(); store.flush(); clearTimeout(saveT); writeShows(true); });

// ============================================ start ============================================
setDock(initDock({
  root: $('#dock'), saved: settings.layout, save: (l) => remember('layout', l), menuAt,
  locked: () => document.body.classList.contains('presenting'),
  changed: () => { layoutActors(); drawArtSel(); }, // the stage may have a new size: puppets and the art selection follow it
}));
$('#dock').classList.add('ready');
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
/** Insert › Narrator line: a new line at the playhead for the show's narrator (a voice with nothing on the stage), who is added the first time. */
function insertNarration() {
  if (running) return;
  const c = comp.cast.find(isNarrator);
  if (c) addPuppetToScene(c.id); else addPuppet(NARRATOR);
  addClip(layerOf(scene, 'p:' + comp.cast.find(isNarrator).id), 'say', tl.t);
}
/** Insert › Art…: a drawing, photo or video from the art library into this scene. */
function insertArt() {
  pickAsset({
    title: 'Insert art',
    sections: [{ title: 'Art', empty: 'No art yet: upload a drawing, a photo or a video.', items: showArtFiles().map((f) => ({
      thumb: f.kind === 'model' ? '🧊' : f.kind === 'video' ? Object.assign(document.createElement('video'), { src: f.url + '#t=0.1', muted: true, playsInline: true, preload: 'metadata' }) : Object.assign(document.createElement('img'), { src: f.url, alt: '' }),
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
    sections: [{ title: 'Audio', empty: 'No sounds yet. Upload music or sound effects (MP3, WAV, OGG, M4A).', items: showSoundFiles().map((f) => ({
      thumb: '♪', name: f.name, meta: `${Math.max(1, Math.round(f.bytes / 1024))} KB · a track from this scene on`, pick: () => addTrack(f),
    })) }],
    extra: [{ label: 'Upload sound…', run: () => $('#audio-file-in').click() }],
  });
}
const chartItems = () => CHART_TYPES.map(([k, label]) => ({ label, run: () => addMade('chart', k) }));
const shapeItems = () => SHAPES.map(([k, label]) => ({ label, run: () => addMade('shape', k) }));
/** Insert › 3D: solids, 3D text, a model from the art library, the camera and lights (like After Effects' camera and light layers). */
const items3d = () => [
  ...PRIMS.map(([k, label]) => ({ label, run: () => add3d('prim', { shape: k }) })),
  { label: '3D text', run: () => add3d('text3d') },
  { label: 'Model…', run: insertModel },
  null,
  { label: 'Camera', icon: 'camera', run: () => add3d('camera') },
  ...LIGHT_TYPES.map(([k, label]) => ({ label: `${label} light`, icon: 'light', run: () => add3d('light', { light: k }) })),
];
/** Insert › 3D › Model…: a glTF model (.glb) from the art library. */
function insertModel() {
  pickAsset({
    title: 'Insert a 3D model',
    sections: [{ title: 'Models', empty: 'No 3D models yet: upload a .glb file (or a .gltf with everything in it) to the art library.', items: showArtFiles().filter((f) => f.kind === 'model').map((f) => ({
      thumb: '🧊', name: f.name, meta: `${(f.file.match(/\.(\w+)$/)?.[1] || '').toUpperCase()} · ${Math.max(1, Math.round(f.bytes / 1024))} KB`, pick: () => add3d('model', { file: f.file }),
    })) }],
    extra: [{ label: 'Upload a model…', run: () => $('#model-file').click() }],
  });
}
/** Runs fn when a scene is selected (everything inserted goes into it); else says so. */
const inScene = (fn) => (...a) => (scene ? fn(...a) : toast('Select a scene first.'));
$('#btn-insert-menu').onclick = inScene((e) => menuAt(e.currentTarget, [
  { label: 'Puppet…', icon: 'puppet', run: insertPuppet },
  { label: 'Narrator line', icon: 'narrator', run: insertNarration },
  { label: 'Art…', icon: 'art', run: insertArt },
  { label: 'Audio…', icon: 'audio', run: insertAudio },
  null,
  { label: 'Text', icon: 'text', run: () => addMade('text') },
  { label: 'Chart', icon: 'chart', sub: chartItems() },
  { label: 'Shape', icon: 'shape', sub: shapeItems() },
  { label: '3D', icon: 'cube', sub: items3d() },
]));
// ---- the toolbar: its icons, the tools, insert ----
for (const b of $$('#toolbar [data-icon]')) b.innerHTML = MENU_ICONS[b.dataset.icon] || '';
$('#tool-select').onclick = () => { penTool(false); setHand(false); setDirect(false); setShapeTool(null); };
$('#tool-direct').onclick = () => setDirect(true);
$('#tool-hand').onclick = () => setHand(!document.body.classList.contains('hand-on'));
$('#tb-text').onclick = inScene(() => addMade('text'));
$('#tb-shape').onclick = inScene((e) => menuAt(e.currentTarget, shapeItems()));
$('#tb-chart').onclick = inScene((e) => menuAt(e.currentTarget, chartItems()));
$('#tb-3d').onclick = inScene((e) => menuAt(e.currentTarget, items3d()));
$('#tb-puppet').onclick = inScene(insertPuppet);
$('#tb-narrator').onclick = inScene(insertNarration);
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
setupStageLooks(); // stage-looks.mjs
setupEffectExplorer(); // effect-explorer.mjs
setupEffectsPanel(); // effects-panel.mjs
watchCustomEffects(() => { renderEffectsPanel(); applyStageFx(scene, true); renderSceneTrans(); }); // custom-fx.mjs: one made meanwhile shows up when the page is focused
setupEyedropper(); // eyedropper.mjs: a pipette button after every colour swatch
setupShapeTools(); // shape-tools.mjs: the Star and Polygon tools
setupPreviewZoom(); // preview-zoom.mjs
// Everything is set up: fade out the loading screen (index.html) and take it away.
{
  const loader = document.getElementById('boot-loader');
  if (loader) {
    loader.classList.add('done');
    setTimeout(() => loader.remove(), 400);
  }
}
if (window.PM_THUMBS) import('./editor/thumbs.mjs').then((m) => m.setupThumbFrame()); // (a hidden frame of the start screen: thumb-boot.js)
