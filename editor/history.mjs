// Undo and redo: snapshots of the open show.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { $ } from './util.mjs';
import { clipComposition, migrateScenes } from './composition.mjs';
import { cleanComposition } from './animation.mjs';
import { embedEffects } from '../shared/custom-effects.mjs';
import { comp, compositions, pen, saveFailed, saveT, saving, scene, setCompositions, setSaveFailed, setSaveT, setSaving, setSelectedTrack } from './state.mjs';
import { applyShow, diffShow, hashOf, hashesOf, isEmpty, keysOf } from '../shared/show-merge.mjs';
import { nestsOf } from '../shared/nested.mjs';
import { store } from './store.mjs';
import { ui } from './lightbox.mjs';
import { LOCAL_SHOWS, PAGE_ID, fetchShows, freeShowPath, markSeen, noteAt, overwriteOk, save, saveStatus, showAt, showBase, showFolder, showHash, showKey, showPaths, showSaved, showStamp, showsUnloaded, toMove } from './shows.mjs';
import { adoptShow, compName, openComposition } from './shows-menu.mjs';
import { refreshStart } from './start-screen.mjs';
import { renderSoundLib, renderTrackEdit } from './library.mjs';
import { renderPuppetRows } from './voices.mjs';
import { toast } from './scenes-panel.mjs';
import { renderSceneHead, selectScene } from './layers.mjs';
import { selectLayer, selectLayers } from './timeline-select.mjs';
import { editorFlush, layerOf, palette, setPlayhead, tl } from './timeline.mjs';
import { running, stopAll, typing } from './playback.mjs';
import { resetStage, syncActors } from './stage.mjs';

// ---- undo / redo: snapshots of the open show ----
// Every change goes through save(), so that is where a step starts: the show as it was before is kept. Changes that come
// close together (a slider dragged, a keyframe moved, typing) make one step, which ends after a quiet half second.
// A step is what changed (shared/show-merge.mjs), not the whole show: undoing one leaves alone the scenes someone else has changed since.
const HISTORY_MAX = 100;
const hist = { undo: [], redo: [], base: null, open: false, t: 0, busy: false }; // undo, redo: [{ back, on }], patches that undo the step and do it again
const histSnap = () => JSON.stringify(comp);
/** Start a fresh history for the show just opened. */
export function resetHistory() { clearTimeout(hist.t); hist.undo = []; hist.redo = []; hist.open = false; hist.base = comp ? histSnap() : null; }
export function noteHistory() {
  if (hist.busy || !comp) return;
  if (hist.base == null) { hist.base = histSnap(); return; }
  hist.open = true;
  clearTimeout(hist.t);
  hist.t = setTimeout(closeHistoryStep, 500);
}
/** End the step being made: the show now is the base of the next one (a step that changed nothing after all is dropped). */
function closeHistoryStep() {
  clearTimeout(hist.t);
  if (!hist.open) return;
  hist.open = false;
  const now = histSnap();
  if (now === hist.base) return;
  const a = JSON.parse(hist.base), b = JSON.parse(now), on = diffShow(a, b);
  hist.base = now;
  if (isEmpty(on)) return;
  hist.undo.push({ back: diffShow(b, a), on });
  if (hist.undo.length > HISTORY_MAX) hist.undo.shift();
  hist.redo = [];
}
/** Put a patch into a show in place: c stays the same object, and so do its scenes that don't change. */
function patchInto(c, patch) {
  const next = applyShow(c, patch, { force: true }).comp;
  for (const k of Object.keys(c)) if (!(k in next)) delete c[k];
  Object.assign(c, next);
}
/** The open show was changed under the editor: draw it again, keeping the scene, the playhead and the selection where they still exist. */
function redrawShow() {
  const keepScene = scene?.id, keepSel = tl.sel, keepMulti = [...tl.multi], keepT = tl.t;
  compName.value = comp.name;
  setSelectedTrack(null);
  syncActors(); resetStage(); palette.render();
  selectScene(comp.scenes.find((x) => x.id === keepScene) || comp.scenes[0] || null);
  renderPuppetRows(); renderTrackEdit(); renderSoundLib();
  if (scene && scene.id === keepScene) setPlayhead(keepT);
  if (keepSel && scene && layerOf(scene, keepSel)) selectLayer(keepSel);
  else if (keepMulti.length && scene) selectLayers(keepMulti);
}
/** Undo or redo a step: put its patch into the open show. */
function stepShow(patch) {
  hist.busy = true;
  try {
    stopAll();
    patchInto(comp, patch);
    redrawShow();
    save();
  } finally { hist.busy = false; }
  hist.base = histSnap();
}
function undo() {
  if (running) return;
  editorFlush(); closeHistoryStep();
  if (!hist.undo.length) { toast('Nothing to undo.'); return; }
  const step = hist.undo.pop();
  hist.redo.push(step);
  stepShow(step.back);
}
function redo() {
  if (running) return;
  editorFlush(); closeHistoryStep();
  if (!hist.redo.length) { toast('Nothing to redo.'); return; }
  const step = hist.redo.pop();
  hist.undo.push(step);
  stepShow(step.on);
}
/** Save every show that changed here. A show the server has: only what changed (its scenes, cast members, tracks…), which the server puts into the file as it
 *  is by then, so what others do in other scenes stays. A new one: whole. (A renamed or moved show moves its file.) */
let sending = null; // { c, keys }: the items of the save on its way (a page closing then sends them once more, newer: that is no conflict)
let writing = false; // a save is on its way: what comes from the server waits for it (see syncShows)
const behind = new WeakSet(); // shows whose file has changes from elsewhere that this page hasn't taken in yet
const forced = new WeakMap(); // show → the items to save over someone else's change (the user said so: conflictIn)
export async function writeShows(keepalive = false) {
  if (!store.online) { saveStatus.textContent = 'Saved in this browser (server offline)'; return; }
  if (showsUnloaded) { saveStatus.textContent = 'Your shows didn\'t load from the server: reload the page (nothing here is saved)'; return; }
  let ok = true;
  writing = true;
  const send = async (method, url, data) => { // (only a small request may outlive the page)
    const body = JSON.stringify(data);
    return fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Page': PAGE_ID }, body, keepalive: keepalive === true && body.length < 60000 });
  };
  try {
    for (const c of [...compositions]) {
      embedEffects(c); // (it carries a copy of each custom effect it uses: shared/custom-effects.mjs)
      const key = showKey(c);
      if (showSaved.get(c) === key && !toMove(c)) continue; // (a new name was saved as it was typed, but its file takes it only once it is all typed)
      if (!showPaths.get(c)) showPaths.set(c, freeShowPath('', c.name, c));
      const p = showPaths.get(c), known = showHash.get(c), mine = JSON.parse(key);
      try {
        let r, patch = null;
        if (known && showSaved.has(c) && !overwriteOk.has(c)) {
          patch = diffShow(JSON.parse(showSaved.get(c)), mine, known);
          const to = showAt.get(c) === p ? null : p;
          if (isEmpty(patch) && !to) { showSaved.set(c, key); continue; }
          const force = [...(forced.get(c) || []), ...(sending?.c === c ? sending.keys : [])];
          sending = { c, keys: keysOf(patch) };
          c.updated = Date.now();
          r = await send('PATCH', '/api/shows', { id: c.id, patch, base: behind.has(c) ? 0 : showStamp.get(c) || 0, ...(to ? { path: to } : {}), ...(force.length ? { force } : {}) });
          if (r.status === 404 && (await r.clone().json().catch(() => ({}))).gone) { patch = null; showHash.delete(c); } // (gone there, but open or changed here: it is saved again, whole)
        }
        if (!patch) { c.updated = Date.now(); r = await send('PUT', `/api/shows?path=${encodeURIComponent(p)}${overwriteOk.has(c) ? '&overwrite=1' : ''}`, { ...mine, updated: c.updated }); }
        if (r.status === 409) {
          const why = await r.json().catch(() => ({}));
          ok = false;
          if (why.conflicts) { if (keepalive !== true) conflictIn(c, why.conflicts); continue; } // the same scene was changed somewhere else: ask
          showPaths.set(c, freeShowPath(showFolder(p), showBase(p) + ' (2)', c)); setTimeout(save, 0); continue; // (someone put a show there meanwhile: next to it)
        }
        if (!r.ok) throw new Error('the server said ' + r.status);
        const got = await r.json().catch(() => ({}));
        if (patch) {
          for (const [k, v] of Object.entries(patch.set)) known.set(k, hashOf(v));
          for (const k of patch.gone) known.delete(k);
        } else showHash.set(c, hashesOf(mine));
        showSaved.set(c, key); overwriteOk.delete(c); forced.delete(c); markSeen([c.id]);
        if (got.modified) showStamp.set(c, got.modified);
        if (got.path) { showAt.set(c, got.path); if (showPaths.get(c) === p) showPaths.set(c, got.path); }
        if (got.comp) { behind.add(c); takeIn(c, { comp: got.comp, path: got.path, modified: got.modified }); } // (others had changed it too: what they did comes back with it)
      } catch (e) { ok = false; console.warn(`[shows] "${p}" not saved:`, e.message); }
    }
  } finally { writing = false; sending = null; }
  setSaveFailed(!ok);
  saveStatus.textContent = ok ? 'All changes saved' : 'Not saved to the server yet (it will try again)';
  if (!ok) { clearTimeout(saveT); setSaveT(setTimeout(() => { setSaving(saving.then(writeShows)); }, 5000)); }
  renderShowPath();
}
/** Take into c what changed in its file from elsewhere (x: { comp, path, modified }, from the server), item by item: a scene changed there and not here is
 *  replaced, one changed here stays as it is here, and is saved, or asked about, in its turn. theirs: items to take even so. Returns what it took, or null
 *  if now is not the time (a scene is playing, a line is being drawn): then c stays behind, and freshenShow tries again. */
function takeIn(c, x, { theirs = null } = {}) {
  const open = c === comp, known = showHash.get(c);
  if (!known || !showSaved.has(c)) return null;
  if (open && !theirs && (running || pen)) { behind.add(c); return null; }
  if (open) { editorFlush(); closeHistoryStep(); }
  const raw = hashesOf(x.comp), n = structuredClone(x.comp);
  n.cast ||= []; n.scenes ||= []; n.tracks ||= []; migrateScenes(n); cleanComposition(n); clipComposition(n);
  const base = JSON.parse(showSaved.get(c)), live = JSON.parse(showKey(c));
  const patch = diffShow(base, n), mine = diffShow(base, live), here = new Set(keysOf(mine)), had = new Set((c.scenes || []).map((s) => s.id));
  const same = (k) => (k in patch.set ? k in mine.set && hashOf(mine.set[k]) === hashOf(patch.set[k]) : mine.gone.includes(k)); // (changed the same way here)
  const take = (k) => raw.get(k) !== known.get(k) && (!here.has(k) || same(k) || theirs?.includes(k));
  const refused = new Set(keysOf(patch).filter((k) => !take(k)));
  for (const k of refused) delete patch.set[k];
  patch.gone = patch.gone.filter((k) => !refused.has(k));
  if (theirs) { // (as they are there, whatever was done to them here)
    const to = diffShow(live, n);
    for (const k of theirs) if (k in to.set) patch.set[k] = to.set[k]; else if (to.gone.includes(k) && !patch.gone.includes(k)) patch.gone.push(k);
    for (const [l, o] of Object.entries(to.order)) patch.order[l] ||= { ids: o.ids, moved: false };
  }
  for (const [l, o] of Object.entries(patch.order)) if (o.moved && mine.order[l]?.moved) o.moved = false; // (put in another order here too: that one is saved)
  for (const k of new Set([...raw.keys(), ...known.keys()])) if (!refused.has(k)) { if (raw.has(k)) known.set(k, raw.get(k)); else known.delete(k); } // (what was refused stays as this page knew it: saving it then asks)
  const quiet = isEmpty(mine);
  if (!isEmpty(patch)) patchInto(c, patch);
  showSaved.set(c, quiet ? showKey(c) : JSON.stringify(applyShow(base, patch, { force: true }).comp));
  if (showPaths.get(c) === showAt.get(c)) showPaths.set(c, x.path);
  showAt.set(c, x.path); showStamp.set(c, x.modified); behind.delete(c);
  const keys = keysOf(patch), order = Object.values(patch.order).some((o) => o.moved);
  if (open && (keys.length || order)) {
    const seen = new Set(scene ? [scene.id] : []); // the scene on the stage, and those inside it
    for (const id of seen) for (const r of nestsOf(comp.scenes.find((s) => s.id === id))) seen.add(r);
    const scenesOnly = keys.every((k) => k.startsWith('scenes/') || k.startsWith('effects/'));
    if (!scenesOnly || !comp.scenes.some((s) => s.id === scene?.id) || keys.some((k) => k.startsWith('scenes/') && seen.has(k.slice(7)))) redrawShow();
    else { renderComposer(); renderSceneHead(); renderTrackEdit(); renderSoundLib(); } // (other scenes: what is being done in this one isn't disturbed)
    hist.base = histSnap(); // (not a step of this page's: undo doesn't take it back)
  }
  return { changed: keys.length > 0 || order, added: c.scenes.filter((s) => !had.has(s.id)) };
}
/** Back to this page (its tab or window shown or focused again), or told of a change: take in what was changed in the open show somewhere else. What is
 *  being done here stays (takeIn). got: the shows, already fetched (syncShows); who: who changed it, if known ('Claude'). */
let freshening = false;
const isNewer = (c, x) => x.modified > (showStamp.get(c) || 0) || (behind.has(c) && x.modified === showStamp.get(c)); // (never an older one: a fetch that a save here overtook)
export async function freshenShow(got = null, who = null) {
  const c = comp;
  if (freshening || !c || running || pen || conflictAsking || !store.online || showsUnloaded || document.hidden) return;
  freshening = true;
  try {
    if (!got) { await saving; got = await fetchShows(); }
    const x = got.shows.find((y) => y.comp.id === c.id);
    if (!x || comp !== c || !isNewer(c, x)) return;
    if (writing) { syncAgain = true; clearTimeout(syncT); syncT = setTimeout(syncShows, 250); return; } // (after the save under way)
    const took = takeIn(c, x), other = who || 'Someone elsewhere';
    if (!took?.changed) return;
    if (took.added.length) {
      const s = took.added[took.added.length - 1];
      toast(sceneNote(other, c.name, took.added), { label: took.added.length === 1 ? 'Go to it' : 'Go to the last', run: () => { const sc = comp?.scenes.find((y) => y.id === s.id); if (sc) selectScene(sc); } });
    } else toast(`${other} changed "${c.name}": what changed is shown here now.`);
  } catch { /* offline: saving will tell */ }
  finally { freshening = false; }
}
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
    await saving; // (a save on its way first)
    got = await fetchShows();
    if (writing) { syncAgain = true; byClaude ||= !!who; got = null; return; } // (one began meanwhile: again after it. See the end of this)
    const there = new Set(got.shows.map((x) => x.comp.id)), made = [], notes = [];
    let changed = false;
    for (const x of got.shows) {
      const c = compositions.find((y) => y.id === x.comp.id);
      if (!c) { made.push(adoptShow(x)); markSeen([x.comp.id]); changed = true; continue; }
      if (showAt.get(c) !== x.path) { noteAt(c, x); changed = true; } // (moved, by itself or with its folder: the next save goes to it there. Not over a new name typed here)
      if (c === comp) continue; // (freshenShow, below)
      if (!isNewer(c, x)) continue;
      const took = takeIn(c, x);
      if (took?.added.length) notes.push(sceneNote(who || 'Someone elsewhere', x.comp.name, took.added));
      if (took?.changed) changed = true;
    }
    if (made.length === 1) toast(`${who || 'Someone elsewhere'} made a new show: "${made[0].name}".`, { label: 'Open', run: () => openComposition(made[0]) });
    else if (made.length) toast(`${who || 'Someone elsewhere'} made ${made.length} new shows: ${made.map((c) => `"${c.name}"`).join(', ')}.`);
    else if (notes.length) toast(notes.join(' '));
    const gone = compositions.filter((c) => c !== comp && showPaths.get(c) && !there.has(c.id) && showSaved.get(c) === showKey(c));
    if (gone.length) { setCompositions(compositions.filter((c) => !gone.includes(c))); changed = true; }
    if (changed) { try { localStorage.setItem(LOCAL_SHOWS, JSON.stringify(compositions)); } catch { /* full */ } }
    refreshStart(got.folders); renderShowPath();
  } catch { /* offline: the next change, or a reload, brings them */ }
  finally { syncing = false; if (!got && syncAgain) { syncAgain = false; clearTimeout(syncT); syncT = setTimeout(syncShows, 250); } }
  if (got) await freshenShow(got, who);
  if (syncAgain) { syncAgain = false; clearTimeout(syncT); syncT = setTimeout(syncShows, 250); }
}
// (its listeners are added at the very end of this file, once everything it reads exists)
/** The same scene (or cast member, track…) was changed here and somewhere else: keep this one (it is saved over the other), or load the other. Only that
 *  is asked about; everything else is kept from both. keys: the items. Asked once at a time. */
let conflictAsking = null;
async function conflictIn(c, keys) {
  if (conflictAsking) return;
  conflictAsking = c;
  try {
    const nameOf = (k) => {
      const [, list, id] = /^(\w*)\/(.*)$/.exec(k) || [], x = list && c[list]?.find?.((y) => y.id === id);
      const kind = { scenes: 'the scene', cast: 'the puppet', tracks: 'the track' }[list];
      return kind ? `${kind} ${x?.name ? `"${x.name}"` : 'you deleted'}` : 'the show\'s settings';
    };
    const what = [...new Set(keys.map(nameOf))].join(', ');
    const load = await ui.confirm(`In "${c.name}", ${what} was changed here and also somewhere else (another window, or Claude).\n\nLoad the other version (what you did to it here since is dropped), or keep yours (it replaces the other)?\n\nEverything else is kept from both.`, { title: 'Changed in two places', ok: 'Load the other version', cancel: 'Keep mine' });
    if (!load) { forced.set(c, [...(forced.get(c) || []), ...keys]); save(); return; }
    await saving;
    const x = (await fetchShows()).shows.find((y) => y.comp.id === c.id);
    if (x) { if (c === comp) stopAll(); takeIn(c, x, { theirs: keys }); } else showHash.delete(c); // (the show is gone there: this one is saved again)
    save();
  } catch (e) { ui.alert('The other version could not be loaded: ' + e.message, 'Changed in two places'); }
  finally { conflictAsking = null; }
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
