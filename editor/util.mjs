// Small helpers used all over the editor: waiting, ids, escaping HTML, checking a colour, a seeded random number.
// Moved out of app.js: plain functions and data, no DOM and no editor state, so they can be read and tested on their own.


// ---- small helpers ----
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---- properties and keyframes -------------------------------------------------------------------------------------------
// Art has more properties, keyframed the same way: how a text or a shape looks (its own fields), and effects (item.fx, any piece of art;
// an effect is on while it has a value there or keys). A colour's key has v: '#rrggbb', and colours fade through RGB.
// Lengths in px are on a 1000 px wide stage, so an effect looks the same at any size of the stage.
export const colour = (v, dflt = '') => (/^#[0-9a-f]{3,8}$/i.test(v || '') ? v : dflt);

// ============================================ the stage and its puppets ============================================
/** A random number source that gives the same numbers for the same seed, so a layer's smoke looks the same every time it is scrubbed or played. */
export function seeded(str) {
  let h = 2166136261;
  for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = (h + 0x6d2b79f5) | 0; let x = Math.imul(h ^ (h >>> 15), 1 | h); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

// ---- the page ----
/** The first element that matches (in root, or the page). */
export const $ = (s, root = document) => root.querySelector(s);
/** Every element that matches, as an array. */
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
