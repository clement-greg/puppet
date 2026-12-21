// Custom effects in the editor: the library's (GET /api/effects) and those the open shows carry (comp.effects), known to the editor's own
// tables (the Effects panel's groups, the transition picker's groups, the stage looks) as well as the shared catalog's (shared/custom-effects.mjs).
// They are fetched again when the page is focused, so an effect an AI has just made through the MCP tools shows up without a reload.

import { SCENE_TRANS, STAGE_EVENTS, TRANSITIONS } from '../shared/catalog.mjs';
import { CUSTOM, carriedEffects, onCustomEffects, registerCustomEffects } from '../shared/custom-effects.mjs';
import { FX_GROUPS, FX_GROUP_HELP, SCENE_TRANS_HELP, SCENE_TRANS_ICON, TRANS_GROUPS, TRANS_HELP } from './animation.mjs';
import { STAGE_FX_GROUPS, STAGE_FX_HELP } from './stage-looks.mjs';
import { compositions } from './state.mjs';

export const MINE = '★ Mine';
const star = (name) => `★ ${name}`;
const drop = (list, id) => { const i = list.findIndex(([k]) => k === id); if (i >= 0) list.splice(i, 1); };

/** Keep the editor's own tables in step as custom effects are registered and taken away. Call before the shows load. */
export function setupCustomFx() {
  onCustomEffects({
    add(def) {
      const help = def.help || def.name;
      if (def.kind === 'layer') { drop(FX_GROUPS, def.id); FX_GROUPS.push([def.id, star(def.name)]); FX_GROUP_HELP[def.id] = help; }
      if (def.kind === 'look') { drop(STAGE_FX_GROUPS, def.id); STAGE_FX_GROUPS.push([def.id, star(def.name)]); STAGE_FX_HELP[def.id] = help; }
      if (def.kind === 'transition') {
        TRANS_HELP[def.id] = help;
        const tr = TRANSITIONS.find(([k]) => k === def.id); if (tr) tr[1] = star(def.name);
        let g = TRANS_GROUPS.find(([k]) => k === MINE);
        if (!g) TRANS_GROUPS.push((g = [MINE, []]));
        if (!g[1].includes(def.id)) g[1].push(def.id);
      }
      if (def.kind === 'event' && STAGE_EVENTS[def.id]) STAGE_EVENTS[def.id].label = star(def.name);
      if (def.kind === 'scene') {
        const st = SCENE_TRANS.find(([k]) => k === def.id); if (st) st[1] = star(def.name);
        SCENE_TRANS_ICON[def.id] = def.icon || '✦'; SCENE_TRANS_HELP[def.id] = help;
      }
    },
    remove(id, def) {
      if (def.kind === 'layer') { drop(FX_GROUPS, id); delete FX_GROUP_HELP[id]; }
      if (def.kind === 'look') { drop(STAGE_FX_GROUPS, id); delete STAGE_FX_HELP[id]; }
      if (def.kind === 'scene') { delete SCENE_TRANS_ICON[id]; delete SCENE_TRANS_HELP[id]; }
      if (def.kind === 'transition') {
        delete TRANS_HELP[id];
        const g = TRANS_GROUPS.find(([k]) => k === MINE);
        if (g) { g[1] = g[1].filter((k) => k !== id); if (!g[1].length) TRANS_GROUPS.splice(TRANS_GROUPS.indexOf(g), 1); }
      }
    },
  });
}

let library = [];
/** Fetch the library's custom effects and make them (and those the loaded shows carry) the ones known. Returns true if anything changed. */
export async function loadCustomEffects() {
  try {
    const r = await fetch('/api/effects');
    if (r.ok) library = (await r.json()).effects || [];
  } catch { /* offline: keep what we had */ }
  const before = JSON.stringify([...CUSTOM.keys()].map((k) => [k, CUSTOM.get(k).def]));
  const { bad } = registerCustomEffects(library, (compositions || []).flatMap(carriedEffects));
  for (const b of bad) console.warn(`[effects] custom effect ${b.id} left out: ${b.error}`);
  return JSON.stringify([...CUSTOM.keys()].map((k) => [k, CUSTOM.get(k).def])) !== before;
}
const changed = [];
const tellChanged = () => { for (const f of changed) f(); };
/** Fetch them again whenever the page is focused; onChange() when the set changed (to redraw what shows them), here or after an edit. */
export function watchCustomEffects(onChange) {
  changed.push(onChange);
  let busy = false;
  window.addEventListener('focus', async () => {
    if (busy || preview) return; // (not while one is being edited: its draft is what is registered)
    busy = true;
    try { if (await loadCustomEffects()) onChange(); } finally { busy = false; }
  });
}

/** Fetch them again now (the server said the library changed) and redraw what shows them if the set changed. */
export async function refreshCustomEffects() {
  if (preview) return; // (not while one is being edited: its draft is what is registered)
  if (await loadCustomEffects()) tellChanged();
}

// ---- editing and deleting them (the effect explorer's ★ effects) ----
/** The library's copy of an effect (null: it is only in a show that uses it). */
export const libraryEffect = (id) => library.find((d) => d.id === id) || null;
let preview = null;
/** Show a draft (checked) in place of the effect it edits, everywhere, until restoreEffects() or a save. */
export function previewEffect(def) {
  preview = def;
  registerCustomEffects([def, ...library.filter((d) => d.id !== def.id)], (compositions || []).flatMap(carriedEffects));
}
/** Back to the saved effects after a preview. */
export function restoreEffects() {
  if (!preview) return;
  preview = null;
  registerCustomEffects(library, (compositions || []).flatMap(carriedEffects));
  tellChanged();
}
async function call(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `The server said ${r.status}`);
  return data;
}
/** Save an effect to the library (replacing the one with its id, unless isNew: then one with its id is an error) and make it the one known.
 *  Returns the definition as stored. */
export async function saveEffect(def, { isNew = false } = {}) {
  const { effect } = await call('PUT', `/api/effects${isNew ? '' : '?overwrite=1'}`, def);
  preview = null;
  library = [effect, ...library.filter((d) => d.id !== effect.id)];
  await loadCustomEffects();
  tellChanged();
  return effect;
}
/** Take an effect out of the library. Shows that use it keep their own copy (and it stays known, from them, while one is loaded). */
export async function deleteEffect(id) {
  await call('DELETE', `/api/effects/${encodeURIComponent(id)}`);
  library = library.filter((d) => d.id !== id);
  await loadCustomEffects();
  tellChanged();
}
