// Shows as files on the server (data/shows/<folders…>/<name>.json), with a copy in this browser for when the server is away.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { $, uid } from './util.mjs';
import { clipComposition, migrateScenes, newScene, voiceFrom } from './composition.mjs';
import { cleanComposition } from './animation.mjs';
import { comp, compositions, saveT, saving, setComp, setCompositions, setSaveT, setSaving } from './state.mjs';
import { settings, store } from './store.mjs';
import {
  newPuppet,
} from '../app.js';
import { hashesOf } from '../shared/show-merge.mjs';
import { noteHistory, writeShows } from './history.mjs';

// ---- shows: each composition is a file on the server, data/shows/<folders…>/<name>.json; a copy of them all stays in this browser for when the server is away ----
export const showPaths = new WeakMap(); // composition → its path on the server: 'Folder/Sub/Name' (no .json)
export const showSaved = new WeakMap(); // composition → the JSON its file holds, so only what changed is written
export const showStamp = new WeakMap(); // composition → the time of its file when loaded or last saved here (a file saved since, by another page, isn't overwritten without asking)
export const showHash = new WeakMap(); // composition → Map item → hash: what each scene, cast member, track… is in its file, as far as this page knows (shared/show-merge.mjs)
export const showAt = new WeakMap(); // composition → the path its file is at, as far as this page knows (showPaths: where it should be)
/** x (from the server: { path, comp, modified }) as its file has it. Call it before the show is migrated and cleaned. */
export function noteFile(c, x) { showPaths.set(c, x.path); showAt.set(c, x.path); showStamp.set(c, x.modified); showHash.set(c, hashesOf(x.comp)); }
export const LOCAL_SHOWS = 'edgar.compositions';
export const showFolder = (p) => (p && p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const showBase = (p) => (p ? p.slice(p.lastIndexOf('/') + 1) : '');
export const showSafe = (name) => String(name || '').replace(/[\/\\<>:"|?*\x00-\x1f]+/g, '-').replace(/^[.\s]+/, '').trim().slice(0, 100) || 'Untitled show';
/** What a show is called in a list: its own name. A file with a number after it ("Untitled show (2)", as the name was taken) shows that too, to tell them apart. */
export function showTitle(c, p = showPaths.get(c)) {
  const b = showBase(p || ''), n = showSafe(c.name);
  return b.startsWith(n + ' (') && /^ \(\d+\)$/.test(b.slice(n.length)) ? b : c.name || b || 'Untitled show';
}
/** Is its file still to be renamed or moved to where it should be? (Its content can be saved already: the name is, as it is typed.) */
export const toMove = (c) => !!showAt.get(c) && showAt.get(c) !== showPaths.get(c);
/** Its file is at x.path on the server now (x: from fetchShows). A rename made here that isn't saved yet stays. */
export function noteAt(c, x) {
  if (x.modified < (showStamp.get(c) || 0)) return; // (fetched before the last save here)
  if (!toMove(c)) showPaths.set(c, x.path);
  showAt.set(c, x.path);
}
export const joinPath = (folder, name) => (folder ? folder + '/' : '') + name;
/** A path in a folder that no other open show has: the name, or "name (2)", … (the server checks again) */
export function freeShowPath(folder, name, except = null) {
  const taken = new Set(compositions.filter((c) => c !== except).map((c) => (showPaths.get(c) || '').toLowerCase()));
  for (let i = 1; ; i++) { const p = joinPath(folder, showSafe(name) + (i > 1 ? ` (${i})` : '')); if (!taken.has(p.toLowerCase())) return p; }
}
/** This page, to the server: a show it saves is sent back to the open pages tagged with this (event: shows), so it knows the change is its own. */
export const PAGE_ID = uid();
export async function fetchShows() {
  const r = await fetch('/api/shows');
  if (!r.ok) throw new Error('the server said ' + r.status);
  return r.json();
}
// the server answered but the shows didn't come (it is restarting, say): no show is written from this page until it is reloaded,
// so a stand-in (this browser's copy, or a new first show) can never land on the server next to the real ones
export let showsUnloaded = false, trashedShows = new Set();
let browserCopy = null;
// the ids of every show this browser has seen on the server (kept, never trimmed): one of those missing from the server was deleted there, not lost
const LOCAL_SEEN = 'puppetmaster.showsSeen';
function readSeen() { try { const v = JSON.parse(localStorage.getItem(LOCAL_SEEN)); return Array.isArray(v) ? v : []; } catch { return []; } }
export function markSeen(ids) { const all = new Set(readSeen()); const n = all.size; for (const id of ids) if (id) all.add(id); if (all.size !== n) try { localStorage.setItem(LOCAL_SEEN, JSON.stringify([...all])); } catch { /* full */ } }
/** A new, empty show: Edgar and one scene. */
export function blankShow(voice = voiceFrom(settings)) {
  const ed = newPuppet('Edgar', 0, { spot: 'center', scale: 1, hidden: false }, voice);
  return { id: uid(), name: 'Untitled show', cast: [ed], scenes: [newScene('Scene 1', '', ed.id)], tracks: [], created: Date.now() };
}
// the show open in this tab (kept for the tab, in sessionStorage): a reload opens it again; a new tab or window, or no show open, starts at the start screen
export const OPEN_SHOW = 'puppetmaster.openShow';
const openInTab = (() => { try { return sessionStorage.getItem(OPEN_SHOW); } catch { return null; } })();
export let startAtLoad = true; // no show of this tab's to open again: the start screen shows (set in setupShows)

export const saveStatus = $('#save-status');
export const overwriteOk = new WeakSet(); // shows the user said may replace what is at their path (Save As over another show)
/** A show as its content, for telling whether it changed (its updated time aside). */
export function showKey(c) { const { updated, ...rest } = c; return JSON.stringify(rest); } // (a declaration: the shows are loaded above this line)
export function save() {
  noteHistory();
  try { localStorage.setItem(LOCAL_SHOWS, JSON.stringify(compositions)); } catch { /* full */ }
  saveStatus.textContent = 'Saving…';
  clearTimeout(saveT);
  setSaveT(setTimeout(() => { setSaving(saving.then(writeShows)); }, 400));
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export async function setupShows() {
  if (store.online) {
    for (let i = 0; i < 12 && !compositions; i++) { // (a restart takes a second or two)
      try { const got = await fetchShows(); trashedShows = new Set(got.trashed || []); setCompositions(got.shows.map((x) => { noteFile(x.comp, x); return x.comp; })); }
      catch (e) { if (i === 11) { console.warn('[shows] not loaded from the server:', e.message); showsUnloaded = true; } else await new Promise((r) => setTimeout(r, 500)); }
    }
  }
  try { browserCopy = JSON.parse(localStorage.getItem(LOCAL_SHOWS)); } catch { /* none */ }
  if (!compositions) setCompositions(browserCopy); // the server is away (or didn't send the shows): this browser's copy
  else if (Array.isArray(browserCopy) && !showsUnloaded) { // shows this browser has that the server never had (made while it was away): they come back, and get files
    // not one the server has had (seen here before) or has in its trash: that was deleted, or moved by another page
    const seen = new Set(readSeen());
    const back = browserCopy.filter((c) => c && c.id && Array.isArray(c.scenes) && !compositions.some((x) => x.id === c.id) && !seen.has(c.id) && !trashedShows.has(c.id));
    if (back.length) { compositions.push(...back); console.info(`[shows] ${back.length} show(s) only in this browser, saved to the server now:`, back.map((c) => c.name)); }
  }
  if (!Array.isArray(compositions)) setCompositions([]);
  if (!compositions.length && (store.get('scripts') || []).length) {
    // a browser from before shows: its saved scripts become the scenes of a first composition (the scripts themselves stay saved too)
    const scripts = store.get('scripts');
    const edgar = newPuppet('Edgar', 0, { spot: 'center', scale: 1, hidden: false }, voiceFrom(scripts[0] || settings));
    const scenes = scripts.map((sc) => newScene(sc.name, sc.text, edgar.id));
    setCompositions([{ id: uid(), name: 'My first show', cast: [edgar], scenes, tracks: [], created: Date.now() }]);
  }
  setComp(compositions.find((c) => c.id === openInTab) || null);
  startAtLoad = !comp;
  if (!comp) setComp(blankShow()); // a stand-in under the start screen: not one of the shows, so never saved
  for (const c of compositions) { c.cast ||= []; c.scenes ||= []; c.tracks ||= []; migrateScenes(c); cleanComposition(c); clipComposition(c); }
  for (const c of compositions) if (showPaths.get(c)) showSaved.set(c, showKey(c)); // (as its file has it: written again only once it changes here)
  markSeen(compositions.filter((c) => showPaths.get(c)).map((c) => c.id));
  if (compositions.some((c) => !showPaths.get(c))) setTimeout(() => save(), 0); // (a first show, or shows from this browser's copy: they get files)
}
