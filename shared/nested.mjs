// Scenes inside scenes (After Effects' precomps): a layer that shows another scene of the show. Used by the editor and the MCP tools.
//   { id, type: 'scene', ref: the scene's id, loop?: true, loopFrom?: seconds into it, …the usual x, y, w, rot, in, out, anim… }
// It starts at its own beginning when the layer comes in. loop: at its end it goes back to loopFrom (0: its start) and round again, on through click stops
// and after the end of the scene it is in. Not looping, it follows that scene's clock and stays at its last moment.

export const isNest = (p) => p?.type === 'scene';
/** The scenes shown inside a scene, as ids. */
export const nestsOf = (sc) => (sc?.art || []).filter(isNest).map((p) => p.ref);
/** Is scene `id` the scene `from`, or somewhere inside it? */
export function reaches(scenes, from, id, seen = new Set()) {
  if (from === id) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return nestsOf(scenes.find((s) => s.id === from)).some((r) => reaches(scenes, r, id, seen));
}
/** Every scene inside this one, however deep (each once). */
export function insideOf(scenes, sc, out = new Set()) {
  for (const id of nestsOf(sc)) {
    const s = scenes.find((x) => x.id === id);
    if (s && !out.has(s)) { out.add(s); insideOf(scenes, s, out); }
  }
  return [...out];
}
const KINDS_3D = ['prim', 'text3d', 'model', 'camera', 'light'];
/** What a scene has that isn't drawn while it is inside another. */
export function leftOut(sc) {
  const art = sc?.art || [];
  return [
    (sc?.lanes || []).length && 'puppets and voices',
    art.some((p) => p.is3d || KINDS_3D.includes(p.type)) && '3D layers',
    art.some((p) => p.mask) && 'masks',
    Object.keys(sc?.stageFx || {}).length && 'stage looks',
    (sc?.events || []).length && 'stage events',
    (sc?.stops || []).length && 'click stops',
  ].filter(Boolean);
}
/** Where a scene inside another is, `el` seconds after it came in. len: how long it runs. */
export function nestTime(p, el, len) {
  const from = p.loop ? Math.min(Math.max(0, +p.loopFrom || 0), Math.max(0, len - 0.1)) : 0;
  if (!p.loop || el < from) return Math.min(Math.max(0, el), len);
  return from + ((el - from) % Math.max(0.1, len - from));
}

/** The layer that shows scene sc, as big as the stage. */
export const nestItem = (id, sc, more = {}) => ({ id, type: 'scene', ref: sc.id, x: 0.5, y: 0.5, w: 1, rot: 0, flip: false, ...more });
/** Move a layer's times by d seconds. */
export function shiftTimes(it, d) {
  const by = (v) => +(+v + d).toFixed(3);
  if (it.in) { it.in = by(it.in); if (!it.in) delete it.in; } else if (d > 0) it.in = d;
  if (it.out > 0) it.out = by(it.out);
  for (const ks of Object.values(it.anim || {})) for (const k of ks) k.t = by(k.t);
  if (it.loopKeys) it.loopKeys.at = by(it.loopKeys.at);
}
/** Move pieces of art (items) of scene sc into a new hidden scene after it (and after those already made from it), which sc then shows in their place, from when the first of them came in.
 *  order: sc's layer keys, back to front. end: when sc ends. Returns { inner, layer }. */
export function splitOut(comp, sc, order, items, { name, end, uid }) {
  const keys = new Set(items.map((a) => 'a:' + a.id)), mine = order.filter((k) => keys.has(k));
  const start = Math.max(0, Math.min(...items.map((a) => +a.in || 0)));
  const inner = { id: uid(), name: String(name).slice(0, 80), lanes: [], art: items, layers: mine, duration: Math.max(0.1, +(end - start).toFixed(2)), hidden: true, trigger: { type: 'click', delay: 2 }, tl: 1 };
  for (const it of items) shiftTimes(it, -start);
  const layer = nestItem(uid(), inner, { name: inner.name.slice(0, 40), ...(start ? { in: +start.toFixed(3) } : {}) });
  sc.art = sc.art.filter((a) => !items.includes(a)).concat(layer);
  const front = mine[mine.length - 1];
  sc.layers = order.map((k) => (k === front ? 'a:' + layer.id : k)).filter((k) => !keys.has(k));
  let at = comp.scenes.indexOf(sc) + 1;
  const inside = nestsOf(sc);
  while (comp.scenes[at]?.hidden && inside.includes(comp.scenes[at].id)) at++; // (after the ones made before it, so they are listed in the order they were made)
  comp.scenes.splice(at, 0, inner);
  return { inner, layer };
}
