// The [actions] 3D puppets have of their own: their models' animations (see glb-info.mjs). A small file of its own: the clip estimates, the [action] lists
// and the stage all read it.

import { comp } from './state.mjs';

export const modelClips = new Map(); // puppet kind → [{ action, clip, dur (s) }]
/** The own actions of the 3D puppets in the cast, each once: [{ action, dur }]. */
export function modelActions() {
  const out = new Map();
  for (const c of comp?.cast || []) for (const k of modelClips.get(c.kind) || []) if (!out.has(k.action.toLowerCase())) out.set(k.action.toLowerCase(), k);
  return [...out.values()];
}
