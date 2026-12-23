// The [actions] puppets have of their own: a 3D model's animations (see glb-info.mjs), or those written in a drawn puppet's manifest for its profiles
// (see docs/PUPPET_PACKAGE.md); and which profiles each kind of puppet has. A small file of its own: the clip estimates, the [action] lists
// and the stage all read it.

import { PROFILES } from '../shared/catalog.mjs';
import { comp } from './state.mjs';

export const modelClips = new Map(); // puppet kind → [{ action, clip, dur (s) }]
export const kindProfiles = new Map(); // puppet kind → ['front', 'left', …], for those with more than a front
/** The profiles the cast's puppets can turn to, each once. */
export const castProfiles = () => { const all = (comp?.cast || []).map((c) => kindProfiles.get(c.kind) || []); return Object.keys(PROFILES).filter((n) => all.some((l) => l.includes(n))); };
/** The own actions of the puppets in the cast, each once: [{ action, dur }]. */
export function modelActions() {
  const out = new Map();
  for (const c of comp?.cast || []) for (const k of modelClips.get(c.kind) || []) if (!out.has(k.action.toLowerCase())) out.set(k.action.toLowerCase(), k);
  return [...out.values()];
}
