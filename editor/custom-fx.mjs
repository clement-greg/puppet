// Custom effects in the editor: the library's (GET /api/effects) and those the open shows carry (comp.effects), known to the editor's own
// tables (the Effects panel's groups, the transition picker's groups, the stage looks) as well as the shared catalog's (shared/custom-effects.mjs).
// They are fetched again when the page is focused, so an effect an AI has just made through the MCP tools shows up without a reload.

import { STAGE_EVENTS, TRANSITIONS } from '../shared/catalog.mjs';
import { CUSTOM, carriedEffects, onCustomEffects, registerCustomEffects } from '../shared/custom-effects.mjs';
import { FX_GROUPS, FX_GROUP_HELP, TRANS_GROUPS, TRANS_HELP } from './animation.mjs';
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
    },
    remove(id, def) {
      if (def.kind === 'layer') { drop(FX_GROUPS, id); delete FX_GROUP_HELP[id]; }
      if (def.kind === 'look') { drop(STAGE_FX_GROUPS, id); delete STAGE_FX_HELP[id]; }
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
/** Fetch them again whenever the page is focused; onChange() when the set changed (to redraw what shows them). */
export function watchCustomEffects(onChange) {
  let busy = false;
  window.addEventListener('focus', async () => {
    if (busy) return;
    busy = true;
    try { if (await loadCustomEffects()) onChange(); } finally { busy = false; }
  });
}
