// Undo and redo: snapshots of the open show.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { $ } from './util.mjs';
import { clipComposition, migrateScenes } from './composition.mjs';
import { cleanComposition } from './animation.mjs';
import { embedEffects } from '../shared/custom-effects.mjs';
import { comp, compositions, pen, saveFailed, saveT, saving, scene, setCompositions, setSaveFailed, setSaveT, setSaving, setSelectedTrack } from './state.mjs';
import { store } from './store.mjs';
import { ui } from './lightbox.mjs';
import { LOCAL_SHOWS, PAGE_ID, fetchShows, freeShowPath, markSeen, overwriteOk, save, saveStatus, showBase, showFolder, showKey, showPaths, showSaved, showStamp, showsUnloaded } from './shows.mjs';
import { adoptShow, compName, openComposition } from './shows-menu.mjs';
import { refreshStart } from './start-screen.mjs';
import { renderSoundLib, renderTrackEdit } from './library.mjs';
import { renderPuppetRows } from './voices.mjs';
import { toast } from './scenes-panel.mjs';
import { selectScene } from './layers.mjs';
import { selectLayer, selectLayers } from './timeline-select.mjs';
import { editorFlush, layerOf, palette, setPlayhead, tl } from './timeline.mjs';
import { running, stopAll, typing } from './playback.mjs';
import { resetStage, syncActors } from './stage.mjs';

// ---- undo / redo: snapshots of the open show ----
// Every change goes through save(), so that is where a step starts: the show as it was before is kept. Changes that come
// close together (a slider dragged, a keyframe moved, typing) make one step, which ends after a quiet half second.
const HISTORY_MAX = 100;
const hist = { undo: [], redo: [], base: null, open: false, t: 0, busy: false };
const histSnap = () => JSON.stringify(comp);
/** Start a fresh history for the show just opened. */
export function resetHistory() { clearTimeout(hist.t); hist.undo = []; hist.redo = []; hist.open = false; hist.base = comp ? histSnap() : null; }
export function noteHistory() {
  if (hist.busy || !comp) return;
  if (hist.base == null) { hist.base = histSnap(); return; }
  if (!hist.open) { hist.undo.push(hist.base); if (hist.undo.length > HISTORY_MAX) hist.undo.shift(); hist.redo = []; hist.open = true; }
  clearTimeout(hist.t);
  hist.t = setTimeout(closeHistoryStep, 500);
}
/** End the step being made: the show now is the base of the next one (a step that changed nothing after all is dropped). */
function closeHistoryStep() {
  clearTimeout(hist.t);
  if (!hist.open) return;
  hist.open = false;
  const now = histSnap();
  if (hist.undo[hist.undo.length - 1] === now) hist.undo.pop();
  hist.base = now;
}
/** Put the open show back as a snapshot has it, keeping the scene, the playhead and the selection where they still exist. */
function restoreSnap(s) {
  const keepScene = scene?.id, keepSel = tl.sel, keepMulti = [...tl.multi], keepT = tl.t;
  hist.busy = true;
  try {
    stopAll();
    for (const k of Object.keys(comp)) delete comp[k];
    Object.assign(comp, JSON.parse(s));
    compName.value = comp.name;
    setSelectedTrack(null);
    syncActors(); resetStage(); palette.render();
    selectScene(comp.scenes.find((x) => x.id === keepScene) || comp.scenes[0] || null);
    renderPuppetRows(); renderTrackEdit(); renderSoundLib();
    if (scene) setPlayhead(keepT);
    if (keepSel && scene && layerOf(scene, keepSel)) selectLayer(keepSel);
    else if (keepMulti.length && scene) selectLayers(keepMulti);
    save();
  } finally { hist.busy = false; }
  hist.base = s;
}
function undo() {
  if (running) return;
  editorFlush(); closeHistoryStep();
  if (!hist.undo.length) { toast('Nothing to undo.'); return; }
  hist.redo.push(hist.base);
  restoreSnap(hist.undo.pop());
}
function redo() {
  if (running) return;
  editorFlush(); closeHistoryStep();
  if (!hist.redo.length) { toast('Nothing to redo.'); return; }
  hist.undo.push(hist.base);
  restoreSnap(hist.redo.pop());
}
/** Write every show whose file is out of date, each to its path (a renamed or moved show moves its file). */
export async function writeShows(keepalive = false) {
  if (!store.online) { saveStatus.textContent = 'Saved in this browser (server offline)'; return; }
  if (showsUnloaded) { saveStatus.textContent = 'Your shows didn\'t load from the server: reload the page (nothing here is saved)'; return; }
  let ok = true;
  for (const c of compositions) {
    embedEffects(c); // (it carries a copy of each custom effect it uses: shared/custom-effects.mjs)
    const key = showKey(c);
    if (showSaved.get(c) === key) continue;
    c.updated = Date.now();
    const body = JSON.stringify(c);
    if (!showPaths.get(c)) showPaths.set(c, freeShowPath('', c.name, c));
    const p = showPaths.get(c);
    try {
      const base = showStamp.get(c) || 0;
      const r = await fetch(`/api/shows?path=${encodeURIComponent(p)}${overwriteOk.has(c) ? '&overwrite=1' : ''}${base ? '&base=' + base : ''}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Page': PAGE_ID }, body, keepalive: keepalive && body.length < 60000 });
      if (r.status === 409) {
        const why = await r.json().catch(() => ({}));
        if (why.stale) { ok = false; if (!keepalive) staleShow(c); continue; } // saved in another window since this one loaded it: ask
        showPaths.set(c, freeShowPath(showFolder(p), showBase(p) + ' (2)', c)); ok = false; setTimeout(save, 0); continue; // (someone put a show there meanwhile: next to it)
      }
      if (!r.ok) throw new Error('the server said ' + r.status);
      const got = await r.json().catch(() => ({}));
      showSaved.set(c, key); overwriteOk.delete(c); if (got.modified) showStamp.set(c, got.modified); markSeen([c.id]);
    } catch (e) { ok = false; console.warn(`[shows] "${p}" not saved:`, e.message); }
  }
  setSaveFailed(!ok);
  saveStatus.textContent = ok ? 'All changes saved' : 'Not saved to the server yet (it will try again)';
  if (!ok) { clearTimeout(saveT); setSaveT(setTimeout(() => { setSaving(saving.then(writeShows)); }, 5000)); }
  renderShowPath();
}
/** Take the server's copy of a show (x: from fetchShows) in place of this page's c. */
function replaceShow(c, x) {
  const i = compositions.indexOf(c), n = x.comp;
  n.cast ||= []; n.scenes ||= []; n.tracks ||= []; migrateScenes(n); cleanComposition(n); clipComposition(n);
  showPaths.set(n, x.path); showStamp.set(n, x.modified); showSaved.set(n, showKey(n));
  if (i >= 0) compositions[i] = n; else compositions.push(n);
  if (comp === c) openComposition(n);
}
/** Back to this page (its tab or window shown or focused again): if the open show was saved somewhere else meanwhile and nothing here is waiting to
 *  be saved, quietly take that version, so the next change here doesn't run into it. (With changes here too, saving asks, as before.) */
let freshening = false, missed = false; // missed: it couldn't be looked at while a scene was playing, so it is when that stops (playbackStopped)
/*  got: the shows, already fetched (syncShows); who: who changed it, if known ('Claude'). */
export async function freshenShow(got = null, who = null) {
  const c = comp;
  if (running) { missed = true; return; }
  if (freshening || !c || pen || staleAsking || !store.online || showsUnloaded || document.hidden) return;
  if (showSaved.get(c) !== showKey(c) || saveFailed) return; // (changes here not saved yet)
  freshening = true;
  try {
    const x = (got || await fetchShows()).shows.find((y) => y.comp.id === c.id);
    const base = showStamp.get(c) || 0;
    if (running) { missed = true; return; } // (played since)
    if (!x || !base || !(x.modified > base + 1) || comp !== c || showSaved.get(c) !== showKey(c)) return;
    if (showKey(x.comp) === showKey(c)) { showStamp.set(c, x.modified); return; } // (the same show: just its time)
    const added = addedScenes(c, x.comp);
    replaceShow(c, x);
    if (added.length) {
      const s = added[added.length - 1];
      toast(sceneNote(who || 'Someone elsewhere', c.name, added), { label: added.length === 1 ? 'Go to it' : 'Go to the last', run: () => { const sc = comp?.scenes.find((y) => y.id === s.id); if (sc) selectScene(sc); } });
    } else toast(who ? `${who} changed "${c.name}": this is now that version.` : `"${c.name}" was changed elsewhere (another window, or Claude): this is now that version.`);
  } catch { /* offline: saving will tell */ }
  finally { freshening = false; }
}
/** Nothing is playing any more (playback.mjs, event: pm-stopped): take what changed elsewhere meanwhile. A moment later, as playing something
 *  stops what was playing first. */
export function playbackStopped() {
  setTimeout(() => { if (!missed || running) return; missed = false; freshenShow(); }, 0);
}
/** The scenes in n that o doesn't have (by id). */
const addedScenes = (o, n) => { const had = new Set((o.scenes || []).map((s) => s.id)); return (n.scenes || []).filter((s) => !had.has(s.id)); };
const sceneNote = (who, show, added) => (added.length === 1 ? `${who} added the scene "${added[0].name}" to "${show}".` : `${who} added ${added.length} scenes to "${show}".`);
/** A show changed on the server, not from this page (the MCP tools, another window): the server says so on /api/livereload (event: shows).
 *  The open show is freshened as above (when nothing here is waiting to be saved); a new show joins the list; another show with nothing
 *  unsaved here takes the server's copy; one deleted there (and not open here) leaves. Several changes close together are fetched once. */
let syncT = 0, syncing = false, syncAgain = false, byClaude = false;
export function showsChanged(info) {
  if (info?.from && info.from === PAGE_ID) return; // (this page's own save)
  if (info?.from === 'mcp') byClaude = true; // (the MCP tools: mcp/api.mjs)
  clearTimeout(syncT);
  syncT = setTimeout(syncShows, 250);
}
async function syncShows() {
  if (syncing) { syncAgain = true; return; }
  if (!compositions || !store.online || showsUnloaded) return;
  syncing = true;
  const who = byClaude ? 'Claude' : null; byClaude = false;
  let got = null;
  try {
    got = await fetchShows();
    const there = new Set(got.shows.map((x) => x.comp.id)), made = [], notes = [];
    let changed = false;
    for (const x of got.shows) {
      const c = compositions.find((y) => y.id === x.comp.id);
      if (!c) { made.push(adoptShow(x)); markSeen([x.comp.id]); changed = true; continue; }
      if (showPaths.get(c) !== x.path && (x.comp.name === c.name || showSaved.get(c) === showKey(c))) { showPaths.set(c, x.path); changed = true; } // (moved, by itself or with its folder: the next save goes to it there. Not over a new name typed here)
      if (c === comp) continue; // (freshenShow, below)
      const base = showStamp.get(c) || 0;
      if (!(x.modified > base + 1) || showSaved.get(c) !== showKey(c)) continue;
      const added = addedScenes(c, x.comp);
      if (added.length) notes.push(sceneNote(who || 'Someone elsewhere', x.comp.name, added));
      replaceShow(c, x); changed = true;
    }
    if (made.length === 1) toast(`${who || 'Someone elsewhere'} made a new show: "${made[0].name}".`, { label: 'Open', run: () => openComposition(made[0]) });
    else if (made.length) toast(`${who || 'Someone elsewhere'} made ${made.length} new shows: ${made.map((c) => `"${c.name}"`).join(', ')}.`);
    else if (notes.length) toast(notes.join(' '));
    const gone = compositions.filter((c) => c !== comp && showPaths.get(c) && !there.has(c.id) && showSaved.get(c) === showKey(c));
    if (gone.length) { setCompositions(compositions.filter((c) => !gone.includes(c))); changed = true; }
    if (changed) { try { localStorage.setItem(LOCAL_SHOWS, JSON.stringify(compositions)); } catch { /* full */ } }
    refreshStart(got.folders); renderShowPath();
  } catch { /* offline: the next change, or a reload, brings them */ }
  finally { syncing = false; }
  if (got) await freshenShow(got, who);
  if (syncAgain) { syncAgain = false; syncShows(); }
}
// (its listeners are added at the very end of this file, once everything it reads exists)
/** A show was saved in another window or tab after this one loaded it: load that version, or keep this one (which then replaces it). Asked once at a time. */
let staleAsking = null;
async function staleShow(c) {
  if (staleAsking) return;
  staleAsking = c;
  try {
    const load = await ui.confirm(`"${c.name}" was changed in another window or tab after this one opened it.\n\nLoad that version (what you did to it here since is dropped), or keep this one (it replaces the other)?`, { title: 'Changed somewhere else', ok: 'Load the other version', cancel: 'Keep this one' });
    if (!load) { showStamp.delete(c); save(); return; } // (no base: it overwrites)
    const x = (await fetchShows()).shows.find((y) => y.comp.id === c.id);
    if (!x) { showStamp.delete(c); save(); return; } // (gone there: this one is saved again)
    replaceShow(c, x);
    saveStatus.textContent = 'All changes saved';
  } catch (e) { ui.alert('The other version could not be loaded: ' + e.message, 'Changed somewhere else'); }
  finally { staleAsking = null; }
}
export function renderShowPath() {
  const p = comp && showPaths.get(comp), f = showFolder(p || '');
  const el = $('#comp-folder');
  if (!el) return;
  el.textContent = f ? f.split('/').join(' / ') + ' /' : '';
  el.hidden = !f;
  $('#comp-name').title = p ? `Saved on the server as data/shows/${p}.json. Type to rename it.` : 'Composition name';
}


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupHistory() {
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || typing(e) || document.body.classList.contains('presenting')) return; // (in a text field: its own undo)
    const k = e.key.toLowerCase();
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (k === 'y' && e.ctrlKey && !e.metaKey) { e.preventDefault(); redo(); }
  });
}
