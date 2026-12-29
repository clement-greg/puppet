// What changed in a show, item by item, so that several editors can change one show at once.
// A show's items are its scenes, cast members, tracks and custom effects (each by its id) and its other fields (name, captions, …). A save sends only
// the items it changed (diffShow), and the server puts those into the show as its file is then (applyShow): changes to different scenes never meet.
// Each changed item comes with a hash of what it was, so a change to an item someone else has changed since is noticed (conflicts), not written over.
// Used by the server, the editor (editor/history.mjs) and the MCP tools (mcp/shows.mjs). Plain functions, nothing imported.
//
// A patch: { set: { key: value }, gone: [key], was: { key: hash or null (it wasn't there) }, order: { scenes: { ids, moved } } }
// A key: 'scenes/<id>', 'cast/<id>', 'tracks/<id>', 'effects/<id>', or '.<field>'.

const LISTS = ['scenes', 'cast', 'tracks'];
const SKIP = new Set(['id', 'updated', '__proto__']); // (never part of a change)
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** A short hash of a value's JSON (cyrb53: not for secrets, only for telling whether it changed). */
export function hashOf(v) {
  const s = JSON.stringify(v) ?? '';
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + '.' + s.length.toString(36);
}

/** Can this list be told apart by its ids (every item has one of its own)? If not it is one field, changed as a whole. */
const byId = (list) => Array.isArray(list) && list.every((x) => isMap(x) && typeof x.id === 'string' && x.id) && new Set(list.map((x) => x.id)).size === list.length;

/** A show's items: Map key → value. whole: the lists to take as one field. */
function itemsOf(comp, whole = new Set()) {
  const out = new Map();
  for (const [k, v] of Object.entries(comp || {})) {
    if (SKIP.has(k) || v === undefined) continue;
    if (LISTS.includes(k) && !whole.has(k) && byId(v)) for (const x of v) out.set(`${k}/${x.id}`, x);
    else if (k === 'effects' && isMap(v)) for (const [id, def] of Object.entries(v)) out.set(`effects/${id}`, def);
    else out.set('.' + k, v);
  }
  return out;
}
const wholeLists = (...comps) => new Set(LISTS.filter((k) => comps.some((c) => c?.[k] !== undefined && !byId(c[k]))));

/** The hash of each item of a show: Map key → hash. */
export const hashesOf = (comp) => new Map([...itemsOf(comp)].map(([k, v]) => [k, hashOf(v)]));

/** What changed from base to mine, as a patch. hashes: what the server's items were (Map key → hash), where base isn't quite as its file has it. */
export function diffShow(base, mine, hashes = null) {
  const whole = wholeLists(base, mine), a = itemsOf(base, whole), b = itemsOf(mine, whole);
  const patch = { set: {}, gone: [], was: {}, order: {} };
  const was = (k) => { patch.was[k] = hashes?.get(k) ?? (a.has(k) ? hashOf(a.get(k)) : null); };
  for (const [k, v] of b) if (!a.has(k) || JSON.stringify(a.get(k)) !== JSON.stringify(v)) { patch.set[k] = v; was(k); }
  for (const k of a.keys()) if (!b.has(k)) { patch.gone.push(k); was(k); }
  for (const l of LISTS) {
    if (whole.has(l)) continue;
    const before = (base?.[l] || []).map((x) => x.id), ids = (mine?.[l] || []).map((x) => x.id);
    const inA = new Set(before), inB = new Set(ids);
    const moved = before.filter((i) => inB.has(i)).join('\n') !== ids.filter((i) => inA.has(i)).join('\n');
    if (moved || ids.some((i) => !inA.has(i))) patch.order[l] = { ids, moved };
  }
  return patch;
}
export const isEmpty = (p) => !Object.keys(p.set).length && !p.gone.length && !Object.keys(p.order).length;
/** The keys a patch changes. */
export const keysOf = (p) => [...Object.keys(p.set), ...p.gone];

/** first, with what only second has put in where second has it: after the one before it there, or at the end if nothing of first comes after it. */
function weave(first, second) {
  const out = [...first], has = new Set(out);
  second.forEach((id, i) => {
    if (has.has(id)) return;
    let at = out.length;
    if (second.slice(i + 1).some((x) => has.has(x))) {
      at = 0;
      for (let j = i - 1; j >= 0; j--) if (has.has(second[j])) { at = out.indexOf(second[j]) + 1; break; }
    }
    out.splice(at, 0, id); has.add(id);
  });
  return out;
}

/** Is a custom effect still used by these scenes? (By its id, or by its name as a tag in a line. When in doubt, yes: a spare copy does no harm.) */
function effectUsed(scenes, id) {
  const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return squash(JSON.stringify(scenes || [])).includes(squash(id.replace(/^my-/, '')));
}

/** Put a patch into cur. Returns { comp, conflicts }: a new show (the items that didn't change are cur's own objects), or, if any of its items isn't as
 *  the patch's maker had it, comp: null and the keys of those. force: true to put them all in even so, or the keys to put in even so. */
export function applyShow(cur, patch, { force = false } = {}) {
  const set = isMap(patch?.set) ? patch.set : {}, gone = Array.isArray(patch?.gone) ? patch.gone : [], was = isMap(patch?.was) ? patch.was : {}, order = isMap(patch?.order) ? patch.order : {};
  const forced = new Set(Array.isArray(force) ? force : []);
  const whole = new Set(LISTS.filter((l) => `.${l}` in set || gone.includes(`.${l}`)));
  const items = itemsOf(cur, whole), conflicts = [];
  const check = (k, v) => {
    if (force === true || forced.has(k) || k.startsWith('effects/')) return; // (an effect is a copy of the library's: the last one is right)
    const now = items.has(k) ? hashOf(items.get(k)) : null;
    if (now !== (was[k] ?? null) && now !== (v === undefined ? null : hashOf(v))) conflicts.push(k);
  };
  for (const [k, v] of Object.entries(set)) check(k, v);
  for (const k of gone) check(k);
  const out = { ...cur };
  for (const l of LISTS) {
    if (whole.has(l)) continue; // (a field, below)
    if (cur?.[l] !== undefined && !byId(cur[l])) { // (its items can't be told apart, but the patch means some of them)
      if ([...Object.keys(set), ...gone].some((k) => k.startsWith(l + '/')) && force !== true) conflicts.push('.' + l);
      continue;
    }
    const map = new Map((cur?.[l] || []).map((x) => [x.id, x])), had = [...map.keys()];
    let touched = false;
    for (const k of gone) if (k.startsWith(l + '/')) touched = map.delete(k.slice(l.length + 1)) || touched;
    for (const [k, v] of Object.entries(set)) if (k.startsWith(l + '/')) { map.set(k.slice(l.length + 1), clone(v)); touched = true; }
    const ord = order[l], ids = Array.isArray(ord?.ids) ? [...new Set(ord.ids)].filter((i) => map.has(i)) : [];
    if (!touched && !ord) continue;
    const kept = had.filter((i) => map.has(i));
    const at = ord?.moved ? weave(ids, kept) : weave(kept, ids);
    out[l] = weave(at, [...map.keys()]).map((i) => map.get(i));
  }
  for (const [k, v] of Object.entries(set)) if (k[0] === '.' && !SKIP.has(k.slice(1))) out[k.slice(1)] = clone(v);
  for (const k of gone) if (k[0] === '.' && !SKIP.has(k.slice(1))) delete out[k.slice(1)];
  // someone put a puppet in a scene since this change took it out of the cast
  for (const k of gone) if (k.startsWith('cast/') && !(force === true || forced.has(k)) && !conflicts.includes(k)
    && (Array.isArray(out.scenes) ? out.scenes : []).some((s) => Array.isArray(s?.lanes) && s.lanes.some((x) => x?.who === k.slice(5)))) conflicts.push(k);
  const fx = isMap(cur?.effects) ? { ...cur.effects } : {};
  for (const [k, v] of Object.entries(set)) if (k.startsWith('effects/') && !SKIP.has(k.slice(8))) fx[k.slice(8)] = clone(v);
  for (const k of gone) if (k.startsWith('effects/') && !effectUsed(out.scenes, k.slice(8))) delete fx[k.slice(8)];
  if (Object.keys(fx).length) out.effects = fx; else if (isMap(cur?.effects)) delete out.effects;
  return conflicts.length ? { comp: null, conflicts } : { comp: out, conflicts };
}
