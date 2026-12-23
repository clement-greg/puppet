// Puppet packages: one file that carries a puppet from one show (or one computer) to another.
//
// A .puppet file is a zip with, at its top (or inside one folder):
//   puppet.json   the manifest: who the puppet is (see checkManifest)
//   puppet.svg    the rigged drawing (see checkSvg, and docs/PUPPET_PACKAGE.md for the whole contract)
//   puppet.glb    instead of puppet.svg, for a 3D puppet (rig "model"): a rigged glTF model, whose animations are actions (see glb-info.mjs)
//   puppet.<profile>.svg  optional: the same puppet seen from another side (left, right, back…), a rigged drawing of its own (see checkProfiles)
//   README.md     optional: notes for people
//   preview.png   optional: a picture of it
// Installed puppets live in puppets/<id>/ as those same files. No dependencies: the zip is read and written with zlib.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { checkModel } from './glb-info.mjs';
import { PROFILES } from './shared/catalog.mjs';
import { actionTaken, isBuiltInAction } from './mcp/catalog.mjs';

export const FORMAT = 'edgar-puppet';
export const FORMAT_VERSION = 1;
export const RIGS = ['cutout', 'edgar', 'model'];
export const LIMIT = { zip: 40 * 1024 * 1024, svg: 10 * 1024 * 1024, glb: 40 * 1024 * 1024, json: 64 * 1024, readme: 256 * 1024, preview: 2 * 1024 * 1024, files: 40 };
/** The drawing of a profile: puppet.svg (the front), puppet.left.svg, … */
export const profileFile = (name) => (name === 'front' ? 'puppet.svg' : `puppet.${name}.svg`);
const PROFILE_FILES = Object.keys(PROFILES).filter((n) => n !== 'front').map(profileFile);
const FILES = ['puppet.json', 'puppet.svg', ...PROFILE_FILES, 'puppet.glb', 'README.md', 'preview.png'];
const RESERVED = new Set(['edgar', 'narrator', 'starter', 'export']); // edgar and the narrator (a voice only) are built into the page; the others are API paths
// the mouth frames a puppet can have (see FRAMES in puppet.js): rest is required, the rest fall back to it
const MOUTHS = ['rest', 'small', 'AH', 'OH', 'OO', 'EE', 'FV', 'laugh', 'frown', 'pout', 'grimace', 'grin'];

const err = (msg, status = 400, extra = {}) => Object.assign(new Error(msg), { status, ...extra });

// ---- zip ------------------------------------------------------------------------------------------------------------------

/** A zip of entries [{ name, data: Buffer }], deflated. */
export function zip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const { name, data } of entries) {
    const nm = Buffer.from(name, 'utf8'), body = zlib.deflateRawSync(data), crc = zlib.crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt16LE(time, 10); head.writeUInt16LE(date, 12); head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(body.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nm.length, 26); head.writeUInt16LE(0, 28);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(time, 12); cen.writeUInt16LE(date, 14); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(body.length, 20); cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nm.length, 28); cen.writeUInt32LE(offset, 42);
    locals.push(head, nm, body);
    centrals.push(cen, nm);
    offset += head.length + nm.length + body.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** The files in a zip: Map of name → Buffer. Folders, macOS litter and anything too big or too many are refused or skipped. */
export function unzip(buf) {
  if (buf.length > LIMIT.zip) throw err('That package is too large (max 40 MB).', 413);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw err('That file is not a puppet package (not a zip).', 415);
  const count = buf.readUInt16LE(eocd + 10), cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > LIMIT.files) throw err(`That package has ${count} files in it; a puppet has at most ${FILES.length}.`, 422);
  const out = new Map();
  let p = cdOffset, total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw err('That package is damaged (its table of contents is broken).', 422);
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || name.startsWith('__MACOSX/') || path.posix.basename(name).startsWith('.')) continue;
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw err(`That package is damaged (${name}).`, 422);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    total += usize;
    const max = /\.glb$/i.test(name) ? LIMIT.glb : LIMIT.svg;
    if (usize > max || total > LIMIT.zip * 2) throw err(`${name} in the package is too large.`, 413);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) {
      try { data = zlib.inflateRawSync(raw, { maxOutputLength: max }); } catch { throw err(`${name} in the package can't be unpacked.`, 422); }
    } else throw err(`${name} in the package is packed in a way this can't read (method ${method}).`, 422);
    out.set(name, data);
  }
  // a package zipped from its folder has everything inside that folder: take it out
  const names = [...out.keys()], top = names[0]?.includes('/') ? names[0].split('/')[0] + '/' : null;
  if (top && names.every((x) => x.startsWith(top))) return new Map(names.map((x) => [x.slice(top.length), out.get(x)]));
  return out;
}

// ---- checking -------------------------------------------------------------------------------------------------------------

/** Refuse drawings that could run code or pull things in from elsewhere (a puppet's drawing goes straight into the page). */
export function svgProblem(text) {
  if (!/<svg\b/i.test(text)) return 'That file is not an SVG drawing.';
  if (/<script\b|<foreignObject\b|<iframe\b|<embed\b|<object\b/i.test(text)) return 'That SVG contains scripts or embedded content, which art can\'t have.';
  if (/\son[a-z]+\s*=/i.test(text)) return 'That SVG contains event handlers (onclick, onload…), which art can\'t have.';
  if (/javascript:/i.test(text)) return 'That SVG contains a javascript: link, which art can\'t have.';
  if (/(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/)/i.test(text)) return 'That SVG links to files on the internet; embed them in the drawing instead.';
  return null;
}

/** Every element of an SVG with an id: its tag, its attributes and the ids of the elements around it (a small scan, not a full XML parser). */
function scanSvg(text) {
  const src = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/(<style\b[^>]*>)[\s\S]*?(<\/style>)/gi, '$1$2');
  const ids = new Map(), dup = new Set(), stack = [];
  let root = null;
  for (const m of src.matchAll(/<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g)) {
    const [, close, tag, attrText, selfClose] = m;
    if (close) { const i = stack.map((x) => x.tag).lastIndexOf(tag); if (i >= 0) stack.length = i; continue; }
    const attrs = {};
    for (const a of attrText.matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1]] = a[2] ?? a[3] ?? a[4] ?? '';
    const el = { tag, attrs, parents: stack.map((x) => x.id).filter(Boolean) };
    if (!root && tag === 'svg') root = el;
    if (attrs.id) { if (ids.has(attrs.id)) dup.add(attrs.id); else ids.set(attrs.id, el); }
    if (!selfClose) stack.push({ tag, id: attrs.id });
  }
  return { root, ids, dup };
}
const nums = (v, n) => { const a = String(v ?? '').trim().split(/[\s,]+/).map(Number); return a.length === n && a.every(Number.isFinite) ? a : null; };

/**
 * Check a rigged drawing against its rig: { problems: [...], warnings: [...] }. Problems stop it being installed; warnings are things it can't do.
 * view: how it is seen (PROFILES): a side has near and far limbs and one eye, a back has no face.
 */
export function checkSvg(text, rig = 'cutout', view = 'front') {
  const problems = [], warnings = [], sides = view === 'side' ? ['near', 'far'] : ['l', 'r'], face = view !== 'back', eyes = !face ? [] : view === 'side' ? ['near'] : sides;
  if (Buffer.byteLength(text) > LIMIT.svg) return { problems: ['puppet.svg is too large (max 10 MB).'], warnings };
  const unsafe = svgProblem(text);
  if (unsafe) return { problems: [unsafe.replace('art can\'t', 'a puppet can\'t')], warnings };
  if (/@import\b|url\(\s*["']?\s*(?:https?:|\/\/)/i.test(text)) problems.push('puppet.svg loads styles or fonts from the internet (@import or url(http…)); embed them, or use system fonts.');
  const { root, ids, dup } = scanSvg(text);
  if (!root) return { problems: ['puppet.svg has no <svg> element.'], warnings };
  if (dup.size) problems.push(`These ids are used more than once (each must be unique): ${[...dup].slice(0, 12).join(', ')}.`);
  const vb = nums(root.attrs.viewBox, 4);
  if (!vb || vb[2] <= 0 || vb[3] <= 0) problems.push('The <svg> needs a viewBox="x y width height" with a positive width and height.');
  const has = (id) => ids.has(id), at = (id) => ids.get(id);
  const inside = (id, outer) => has(id) && at(id).parents.includes(outer);
  const hidden = (id) => has(id) && (at(id).attrs.display === 'none' || /(?:^|;)\s*display\s*:\s*none/i.test(at(id).attrs.style || ''));
  const point = (id, attr, need = true) => {
    if (!has(id)) return;
    if (!nums(at(id).attrs[attr], 2)) (need ? problems : warnings).push(`#${id} needs ${attr}="x y" (two numbers, in the drawing's own units).`);
  };
  if (rig === 'edgar') {
    for (const id of ['rig', 'face', 'upper-back', 'upper-front', 'mouth-rest', 'left-eye-open', 'right-eye-open']) if (!has(id)) problems.push(`The edgar rig needs #${id}. (The edgar rig is Edgar's own drawing: a new puppet should use the cutout rig.)`);
    return { problems, warnings };
  }
  if (root.attrs['data-rig'] !== 'cutout') problems.push('The <svg> needs data-rig="cutout" (the manifest says the rig is cutout).');
  const unit = parseFloat(root.attrs['data-unit']);
  if (!(unit > 0)) warnings.push(`The <svg> has no data-unit: it is taken as 1. It should be about the drawing's height in Edgar units (Edgar is 483 tall)${vb ? `, so about ${(vb[3] / 483).toFixed(2)} for this viewBox` : ''}; it scales head bobs, hops and eye movements.`);
  // the parts
  for (const id of ['rig', 'head', ...(face ? ['mouth-rest'] : []), ...sides.flatMap((x) => [`arm-${x}`, `leg-${x}`])]) if (!has(id)) problems.push(`#${id} is missing: every ${view === 'front' ? 'cutout puppet' : `${view} view`} needs it.`);
  point('rig', 'data-pivot'); point('head', 'data-pivot');
  for (const s of sides) {
    point(`arm-${s}`, 'data-pivot'); point(`arm-${s}`, 'data-elbow'); point(`arm-${s}`, 'data-wrist');
    point(`leg-${s}`, 'data-pivot');
    if (has(`arm-${s}`) && at(`arm-${s}`).attrs['data-rest'] != null && !nums(at(`arm-${s}`).attrs['data-rest'], 2)) problems.push(`#arm-${s} data-rest must be two numbers, "upper-arm-angle elbow-bend".`);
    if (!has(`forearm-${s}`)) warnings.push(`No #forearm-${s}: that elbow can't bend.`);
    else if (!inside(`forearm-${s}`, `arm-${s}`) && !inside(`forearm-${s}`, `arm-${s}-front`)) problems.push(`#forearm-${s} must be inside #arm-${s} (or its #arm-${s}-front part).`);
    if (!has(`hand-${s}`)) warnings.push(`No #hand-${s}: that hand can't turn.`);
    else if (has(`forearm-${s}`) && !inside(`hand-${s}`, `forearm-${s}`)) problems.push(`#hand-${s} must be inside #forearm-${s}.`);
    if (view === 'front' && has(`hand-${s}`) && !['open', 'fist', 'point'].some((k) => has(`hand-${s}-${k}`))) warnings.push(`#hand-${s} has no #hand-${s}-fist or #hand-${s}-point: it keeps the same shape when it points or makes a fist.`);
    for (const k of ['fist', 'point', 'bird', 'palm', 'clap']) if (has(`hand-${s}-${k}`) && !hidden(`hand-${s}-${k}`)) problems.push(`#hand-${s}-${k} must start hidden (display="none"): only the open hand shows at rest.`);
    if (!has(`foot-${s}`)) warnings.push(`No #foot-${s}: that foot can't tap or point its toe.`);
    else { point(`foot-${s}`, 'data-pivot'); if (has(`leg-${s}`) && !inside(`foot-${s}`, `leg-${s}`)) problems.push(`#foot-${s} must be inside #leg-${s}.`); }
    if (has(`shin-${s}`)) {
      point(`leg-${s}`, 'data-knee');
      if (!inside(`shin-${s}`, `leg-${s}`)) problems.push(`#shin-${s} must be inside #leg-${s}.`);
      if (has(`foot-${s}`) && !inside(`foot-${s}`, `shin-${s}`)) problems.push(`#foot-${s} must be inside #shin-${s} (it goes where the shin goes).`);
    } else if (view === 'side') warnings.push(`No #shin-${s}: that knee can't bend, so a walk looks stiff.`);
  }
  for (const s of eyes) {
    if (!has(`eye-${s}`)) warnings.push(`No #eye-${s}: it can't blink, look around or open wide.`);
    else { point(`eye-${s}`, 'data-center'); if (!has(`eye-${s}-closed`)) warnings.push(`No #eye-${s}-closed: when it blinks that eye just disappears.`); }
    if (!has(`brow-${s}`)) warnings.push(`No #brow-${s}: its expressions are weaker without eyebrows.`);
    else point(`brow-${s}`, 'data-center');
  }
  // the rig sets these groups' transforms itself: one of their own would be lost, and one on a group around them moves the drawing off its pivots
  const rigged = ['rig', 'head', 'shadow', ...sides.flatMap((x) => [`arm-${x}`, `arm-${x}-front`, `forearm-${x}`, `hand-${x}`, `leg-${x}`, `shin-${x}`, `foot-${x}`, `eye-${x}`, `brow-${x}`])];
  for (const id of rigged) if (has(id) && at(id).attrs.transform != null) problems.push(`#${id} has a transform, but the rig sets that itself (so it would be lost). Put the transform on the shapes inside it, or bake it into their coordinates.`);
  for (const id of rigged) { const outer = has(id) && at(id).parents.find((p) => !rigged.includes(p) && ids.get(p)?.attrs.transform != null); /* (a rigged one is reported above) */ if (outer) { problems.push(`#${outer} has a transform, which moves #${id} away from its pivots (they are read as drawn). Bake it into the coordinates.`); break; } }
  for (const id of ['head', ...sides.flatMap((x) => [`arm-${x}`, `leg-${x}`])]) if (has(id) && has('rig') && !inside(id, 'rig')) problems.push(`#${id} must be inside #rig (the whole figure hops, sways and leans with #rig).`);
  for (const id of ['mouth-rest', ...eyes.flatMap((x) => [`eye-${x}`, `brow-${x}`])]) if (has(id) && has('head') && !inside(id, 'head')) problems.push(`#${id} must be inside #head (it turns and bobs with the head).`);
  if (!has('shadow')) warnings.push('No #shadow: nothing stays on the floor when it hops.');
  else if (has('rig') && !inside('shadow', 'rig')) problems.push('#shadow must be inside #rig, as its first child (it is moved back down to the floor when the figure hops or leans).');
  else if (!nums(`${at('shadow').attrs.cx} ${at('shadow').attrs.cy}`, 2)) warnings.push('#shadow works best as an <ellipse> with cx and cy.');
  if (!face) return { problems, warnings }; // (seen from behind)
  // the mouth
  const missing = MOUTHS.filter((f) => f !== 'rest' && !has('mouth-' + f));
  if (missing.length) warnings.push(`Missing mouth frames (they fall back to mouth-rest, so the lip sync is flatter): ${missing.map((f) => 'mouth-' + f).join(', ')}.`);
  for (const f of MOUTHS) if (f !== 'rest' && has('mouth-' + f) && !hidden('mouth-' + f)) problems.push(`#mouth-${f} must start hidden (display="none"): only #mouth-rest shows at first.`);
  if (hidden('mouth-rest')) problems.push('#mouth-rest must not start hidden.');
  return { problems, warnings };
}

const LIMB_FIELDS = { arm: ['a', 'b', 'h'], leg: ['turn', 'knee', 'foot', 'lift'] }, BODY_FIELDS = { root: ['x', 'y', 'rot'], head: ['x', 'y', 'rot'], face: ['browY', 'browRot'] };
const HANDS = ['open', 'fist', 'point', 'bird', 'palm', 'clap'];
/** One of a profile's actions (true: the built-in one; or its own frames, see compileAction in puppet.js), checked and tidied; its problems go in problems. */
function checkAction(name, a, view, where, problems) {
  const at = `${where} action "${name}"`, bad = (msg) => { problems.push(`${at}: ${msg}`); };
  if (!/^[A-Za-z]{2,24}$/.test(name)) return bad('an action\'s name is 2 to 24 letters, like "walk" or "bigWave".');
  if (a === false || a === null) return undefined;
  if (name === 'all') return a === true ? true : bad('must be true ("all": true is every built-in action).');
  if (a === true) return isBuiltInAction(name) ? true : bad('is not a built-in action, so it needs its own frames: { "dur": 1000, "frames": [...] }.');
  if (typeof a !== 'object' || Array.isArray(a)) return bad('must be true (the built-in one) or { dur, loop, frames }.');
  if (actionTaken(name) && !isBuiltInAction(name)) return bad('that name already means something else in a clip (see get_catalog).');
  const sides = view === 'side' ? ['Near', 'Far'] : ['L', 'R'], limbs = sides.flatMap((s) => [`arm${s}`, `leg${s}`]);
  const out = {}, num = (k, lo, hi) => { if (a[k] === undefined) return; if (+a[k] >= lo && +a[k] <= hi) out[k] = +a[k]; else bad(`"${k}" must be a number from ${lo} to ${hi}.`); };
  if (a.dur === undefined) bad('needs "dur" (ms: one cycle, if it loops).');
  num('dur', 100, 60000);
  if (a.loop) { out.loop = true; num('times', 1, 100); num('stride', 0, 5); }
  if (!Array.isArray(a.frames) || !a.frames.length || a.frames.length > 60) return bad('needs "frames": 1 to 60 of { "at": 0 to 1, … }.');
  out.frames = [];
  for (const [i, f] of a.frames.entries()) {
    const in_ = `frame ${i + 1}`, o = {};
    if (!f || typeof f !== 'object' || !(+f.at >= 0 && +f.at <= 1)) { bad(`${in_} needs "at", from 0 (the start) to 1 (the end).`); continue; }
    if (a.loop && +f.at === 1) { bad(`${in_} is at 1: a loop's end is its start, so leave that frame out.`); continue; }
    if (out.frames.some((x) => x.at === +f.at)) { bad(`two frames are at ${+f.at}.`); continue; }
    o.at = +f.at;
    for (const [part, v] of Object.entries(f)) {
      if (part === 'at') continue;
      const fields = limbs.includes(part) ? LIMB_FIELDS[part.slice(0, 3)] : BODY_FIELDS[part];
      if (part === 'hand') { if (v && typeof v === 'object' && Object.entries(v).every(([k, s]) => limbs.includes(k) && k.startsWith('arm') && HANDS.includes(s))) o.hand = v; else bad(`${in_}: hand is { "${limbs[0]}": one of ${HANDS.join(', ')} }.`); continue; }
      if (!fields) { bad(`${in_} has "${part}"; from this side the parts are ${[...limbs, ...Object.keys(BODY_FIELDS), 'hand'].join(', ')}.`); continue; }
      if (!v || typeof v !== 'object' || !Object.entries(v).every(([k, x]) => fields.includes(k) && typeof x === 'number' && Math.abs(x) <= 1080)) { bad(`${in_}: ${part} is { ${fields.join(', ')} }, each a number.`); continue; }
      o[part] = { ...v };
    }
    out.frames.push(o);
  }
  return out;
}
/** The manifest's profiles: { left: { actions: { walk: {…} } }, right: { mirror: 'left' }, back: {…} }, checked and tidied; undefined if it has none. */
export function checkProfiles(profiles, rig, problems) {
  if (profiles == null) return undefined;
  if (typeof profiles !== 'object' || Array.isArray(profiles)) { problems.push('"profiles" must be an object: { "left": { "actions": { … } }, … }.'); return undefined; }
  if (!Object.keys(profiles).length) return undefined;
  if (rig !== 'cutout') { problems.push(`Only a cutout puppet can have profiles (this one's rig is "${rig}").`); return undefined; }
  const out = {};
  for (const n of Object.keys(profiles)) if (!PROFILES[n]) problems.push(`There is no profile "${n}": use ${Object.keys(PROFILES).join(', ')}.`);
  for (const [name, { view }] of Object.entries(PROFILES)) {
    const p = profiles[name], where = `Profile ${name}`;
    if (p === undefined) continue;
    if (!p || typeof p !== 'object' || Array.isArray(p)) { problems.push(`${where} must be an object: { "actions": { … } }.`); continue; }
    const o = {};
    if (p.mirror !== undefined) {
      const src = PROFILES[p.mirror];
      if (name === 'front' || p.mirror === 'front' || p.mirror === name || !profiles[p.mirror] || profiles[p.mirror].mirror !== undefined || src?.view !== view) problems.push(`${where}: "mirror" must name another profile of this puppet with a drawing of its own, seen the same way (right: { "mirror": "left" }).`);
      else o.mirror = p.mirror;
    }
    if (p.actions !== undefined) {
      if (!p.actions || typeof p.actions !== 'object' || Array.isArray(p.actions)) problems.push(`${where}: "actions" must be an object: { "walk": { "dur": 1000, "loop": true, "frames": [...] }, "wave": true }.`);
      else {
        o.actions = {};
        for (const [k, a] of Object.entries(p.actions)) { const v = checkAction(k, a, view, where, problems); if (v !== undefined) o.actions[k] = v; }
      }
    }
    out[name] = o;
  }
  return out;
}

/** A manifest, checked and tidied: { manifest, problems }. */
export function checkManifest(m) {
  const problems = [];
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { manifest: null, problems: ['puppet.json must be a JSON object.'] };
  if (m.format !== FORMAT) problems.push(`puppet.json needs "format": "${FORMAT}".`);
  if (!(+m.formatVersion >= 1)) problems.push(`puppet.json needs "formatVersion": ${FORMAT_VERSION}.`);
  else if (+m.formatVersion > FORMAT_VERSION) problems.push(`This package is format version ${m.formatVersion}; this app reads version ${FORMAT_VERSION}. Update the app.`);
  const id = String(m.id ?? '');
  if (!/^[a-z][a-z0-9-]{1,31}$/.test(id)) problems.push('"id" must be 2 to 32 lower-case letters, digits or dashes, starting with a letter (like "space-cat").');
  else if (RESERVED.has(id)) problems.push(`"id" can't be "${id}": that name is taken by the app.`);
  const name = String(m.name ?? '').trim();
  if (!name || name.length > 40) problems.push('"name" must be 1 to 40 characters (it is the puppet\'s default name in a cast).');
  else if (!/^[\p{L}\p{N}][\p{L}\p{N} .'-]*$/u.test(name)) problems.push('"name" can only have letters, digits, spaces, dots, apostrophes and dashes (it is used in [after Name]).');
  if (!RIGS.includes(m.rig)) problems.push(`"rig" must be one of: ${RIGS.join(', ')} (new puppets: "cutout"; a 3D model: "model").`);
  const str = (v, n) => (v == null ? undefined : String(v).slice(0, n));
  const d = m.defaults && typeof m.defaults === 'object' ? m.defaults : {};
  const scale = +d.scale, hue = +d.hue, voice = d.voice && typeof d.voice === 'object' ? d.voice : {};
  const manifest = {
    format: FORMAT, formatVersion: FORMAT_VERSION, id, name, rig: m.rig,
    about: str(m.about, 60) || '', description: str(m.description, 2000) || '',
    author: str(m.author, 100), license: str(m.license, 100), version: str(m.version, 20) || '1.0.0', created: str(m.created, 40),
    defaults: {
      scale: scale >= 0.2 && scale <= 3 ? scale : 1,
      hue: Number.isFinite(hue) ? ((Math.round(hue) % 360) + 360) % 360 : 0,
      voice: { elevenVoice: str(voice.elevenVoice, 64) || '', model: str(voice.model, 64) || '', description: str(voice.description, 500) || '' },
    },
  };
  const profiles = checkProfiles(m.profiles, m.rig, problems);
  if (profiles) manifest.profiles = profiles;
  if (m.rig === 'model' && m.model && typeof m.model === 'object') manifest.model = m.model; // (what the model has in it: worked out from the file when it is installed, see checkModel)
  for (const k of Object.keys(manifest)) if (manifest[k] === undefined) delete manifest[k];
  return { manifest, problems };
}

// the classes the rig itself looks for (puppet.js): never renamed
const RIG_CLASSES = new Set(['rest-trim', 'hand-open', 'hand-fist', 'hand-point', 'hand-bird', 'puppet-svg']);
/** Class names made the puppet's own (".cls-1" → ".pip-cls-1", in the <style> and in class="…"), so two drawings' styles can't clash. */
export function scopeClasses(text, id) {
  const pre = id + '-', styled = new Set();
  for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) for (const r of m[1].matchAll(/([^{}]*)\{/g)) for (const c of r[1].matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) styled.add(c[1]);
  const own = (c) => (!styled.has(c) || c.startsWith(pre) || RIG_CLASSES.has(c) ? c : pre + c); // (only the classes it styles can clash)
  text = text.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (m, open, css, close) =>
    open + css.replace(/([^{}]*)\{([^{}]*)\}/g, (r, sel, body) => (sel.trim().startsWith('@') ? r : sel.replace(/\.(-?[A-Za-z_][\w-]*)/g, (x, c) => '.' + own(c)) + '{' + body + '}')) + close);
  return text.replace(/(\sclass\s*=\s*)(["'])([^"']*)\2/g, (m, a, q, v) => a + q + v.split(/\s+/).filter(Boolean).map(own).join(' ') + q);
}

/** A whole package ({ 'puppet.json': Buffer, 'puppet.svg': Buffer, … }), checked: { manifest, files, problems, warnings }. */
export function checkPackage(files) {
  const problems = [], warnings = [];
  for (const name of files.keys()) if (!FILES.includes(name)) warnings.push(`${name} is not part of a puppet package and was left out.`);
  const rawJson = files.get('puppet.json'), rawSvg = files.get('puppet.svg'), rawGlb = files.get('puppet.glb');
  if (!rawJson) problems.push('The package has no puppet.json (the manifest).');
  if (!rawSvg && !rawGlb) problems.push('The package has no puppet.svg (the drawing) or puppet.glb (a 3D model).');
  if (!rawJson || !(rawSvg || rawGlb)) return { manifest: null, files, problems, warnings };
  if (rawJson.length > LIMIT.json) return { manifest: null, files, problems: ['puppet.json is too large.'], warnings };
  let json;
  try { json = JSON.parse(rawJson.toString('utf8').replace(/^﻿/, '')); } catch (e) { return { manifest: null, files, problems: [`puppet.json is not valid JSON: ${e.message}`], warnings }; }
  const m = checkManifest(json);
  problems.push(...m.problems);
  if (json.rig === 'model') {
    if (!rawGlb) return { manifest: m.manifest, files, problems: [...problems, 'A puppet with the "model" rig needs puppet.glb.'], warnings };
    if (rawGlb.length > LIMIT.glb) return { manifest: m.manifest, files, problems: [...problems, 'puppet.glb is too large (max 40 MB).'], warnings };
    const g = checkModel(rawGlb, json.model);
    problems.push(...g.problems); warnings.push(...g.warnings);
    if (m.manifest && g.model) m.manifest.model = g.model;
    files.delete('puppet.svg');
    return { manifest: m.manifest, files: extras(files, warnings), problems, warnings };
  }
  if (!rawSvg) return { manifest: m.manifest, files, problems: [...problems, 'The package has no puppet.svg (the drawing). For a 3D model, "rig" must be "model".'], warnings };
  files.delete('puppet.glb');
  const svgText = rawSvg.toString('utf8'), s = checkSvg(svgText, RIGS.includes(json.rig) ? json.rig : 'cutout');
  problems.push(...s.problems); warnings.push(...s.warnings);
  // a drawing's <style> rules are shared by the whole page (one copy for all the puppets of a kind), so its class names are made its own
  if (m.manifest?.id && json.rig !== 'edgar') {
    if (HARD_STYLE.test(svgText)) problems.push('puppet.svg\'s <style> has rules for whole element types (like "path { … }"); they would restyle every puppet and drawing on the page. Use classes instead.');
    const scoped = scopeClasses(svgText, m.manifest.id);
    if (scoped !== svgText) files.set('puppet.svg', Buffer.from(scoped));
  }
  checkProfileDrawings(m.manifest, files, svgText, problems, warnings);
  return { manifest: m.manifest, files: extras(files, warnings), problems, warnings };
}
const HARD_STYLE = /<style\b[^>]*>[^<]*?(?:^|[\s,}>])(?:svg|g|path|circle|rect|ellipse|line|polygon|polyline|text|\*)\s*[{,:]/i;
/** The drawings of the other profiles: each one the manifest has (and isn't another mirrored) needs its file, rigged for how it is seen and the same size as the front. */
function checkProfileDrawings(manifest, files, front, problems, warnings) {
  const size = (svg) => scanSvg(svg).root?.attrs.viewBox?.trim().split(/[\s,]+/).map(Number).join(' ');
  for (const [name, { view }] of Object.entries(PROFILES)) {
    if (name === 'front') continue;
    const file = profileFile(name), p = manifest?.profiles?.[name], raw = files.get(file);
    if (!p || p.mirror) {
      if (raw) { warnings.push(`${file} was left out: ${p ? `the ${name} profile is the ${p.mirror} one mirrored` : `puppet.json has no "${name}" in its profiles`}.`); files.delete(file); }
      continue;
    }
    if (!raw) { problems.push(`The ${name} profile has no drawing: add ${file}, or make it another one mirrored ("mirror").`); continue; }
    const text = raw.toString('utf8'), s = checkSvg(text, 'cutout', view), say = (x) => `${file}: ${x.replaceAll('puppet.svg', 'the drawing')}`;
    problems.push(...s.problems.map(say)); warnings.push(...s.warnings.map(say));
    if (size(text) !== size(front)) problems.push(`${file}: its viewBox must be the same as puppet.svg's ("${size(front)}"), with the figure as tall and its feet on the same floor, so it doesn't jump when it turns.`);
    if (HARD_STYLE.test(text)) problems.push(`${file}: its <style> has rules for whole element types (like "path { … }"); use classes instead.`);
    const scoped = scopeClasses(text, `${manifest.id}-${name}`);
    if (scoped !== text) files.set(file, Buffer.from(scoped));
    if (!Object.keys(p.actions || {}).length) warnings.push(`The ${name} profile lists no actions: seen from there it can stand, talk and turn, but does no gestures and slides when it moves.`);
  }
}
/** The optional files, left out when they are no good. */
function extras(files, warnings) {
  if (files.get('README.md')?.length > LIMIT.readme) { warnings.push('README.md is too large and was left out.'); files.delete('README.md'); }
  const png = files.get('preview.png');
  if (png && (png.length > LIMIT.preview || png.readUInt32BE(0) !== 0x89504e47)) { warnings.push('preview.png is not a PNG picture under 2 MB and was left out.'); files.delete('preview.png'); }
  return files;
}

/** Is version a later than version b? Compared number by number: '2.10.0' is later than '2.9'. */
export function laterVersion(a, b) {
  const nums = (v) => (String(v ?? '').match(/\d+/g) || []).map(Number), x = nums(a), y = nums(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
/**
 * For the blob store's restore: the folders of puppets that came with this deploy in a later version than the copy stored when one was
 * installed from the page (['puppets/bob/', …]). The same or an earlier version here: the stored copy wins, with whatever was changed in it.
 */
export async function newerPuppets(root, names, read) {
  const version = (json) => JSON.parse(json).version || '1.0.0', out = [];
  await Promise.all(names.filter((n) => /^puppets\/[^/]+\/puppet\.json$/.test(n)).map(async (n) => {
    try {
      const file = path.join(root, ...n.split('/'));
      if (fs.existsSync(file) && laterVersion(version(fs.readFileSync(file, 'utf8')), version(await read(n)))) out.push(n.slice(0, -'puppet.json'.length));
    } catch (e) { console.warn(`[puppets] could not compare ${n} with its stored copy: ${e.message}`); }
  }));
  return out.sort();
}

// ---- the installed puppets ------------------------------------------------------------------------------------------------

export function createLibrary(dir) {
  const folder = (id) => path.join(dir, id);
  /** What is installed: [{ ...manifest, url, preview?, readme? }]. A folder with a broken manifest is skipped (with a warning). */
  function list() {
    let names = [];
    try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name); } catch { return []; }
    const out = [];
    for (const id of names) {
      try {
        const f = folder(id), m = checkManifest(JSON.parse(fs.readFileSync(path.join(f, 'puppet.json'), 'utf8')));
        if (m.problems.length || m.manifest.id !== id) { console.warn(`[puppets] ${id}: ${m.problems[0] || `its id is "${m.manifest.id}", not the folder's name`}`); continue; }
        const art = m.manifest.rig === 'model' ? 'puppet.glb' : 'puppet.svg', v = Math.round(fs.statSync(path.join(f, art)).mtimeMs);
        const p = { ...m.manifest, url: `/puppets/${id}/${art}?v=${v}` };
        for (const [n, x] of Object.entries(m.manifest.profiles || {})) {
          const file = path.join(f, profileFile(n));
          if (n !== 'front' && !x.mirror && fs.existsSync(file)) (p.profileUrls ||= {})[n] = `/puppets/${id}/${profileFile(n)}?v=${Math.round(fs.statSync(file).mtimeMs)}`;
        }
        if (fs.existsSync(path.join(f, 'preview.png'))) p.preview = `/puppets/${id}/preview.png?v=${v}`;
        out.push(p);
      } catch (e) { console.warn(`[puppets] ${id}: ${e.message}`); }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  /** Put a checked package in puppets/<id>/ (replace: over one with that id). Returns its listing. */
  function install(pkg, { replace = false } = {}) {
    const { manifest, files } = pkg, f = folder(manifest.id);
    if (fs.existsSync(f) && !replace) {
      let current = null;
      try { current = JSON.parse(fs.readFileSync(path.join(f, 'puppet.json'), 'utf8')); } catch { /* broken: replace it */ }
      throw err(`A puppet called "${current?.name || manifest.id}" (${manifest.id}) is already installed.`, 409, { exists: { id: manifest.id, name: current?.name || manifest.id, version: current?.version } });
    }
    const tmp = path.join(dir, `.install-${manifest.id}-${process.pid}-${Date.now()}`);
    fs.mkdirSync(tmp, { recursive: true });
    try {
      fs.writeFileSync(path.join(tmp, 'puppet.json'), JSON.stringify(manifest, null, 2) + '\n');
      for (const k of FILES.slice(1)) if (files.get(k)) fs.writeFileSync(path.join(tmp, k), files.get(k));
      if (fs.existsSync(f)) fs.rmSync(f, { recursive: true, force: true });
      fs.renameSync(tmp, f);
    } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e; }
    return list().find((p) => p.id === manifest.id);
  }
  /** The files of an installed puppet, as a package. */
  function files(id) {
    if (!/^[a-z][a-z0-9-]{1,31}$/.test(id) || !fs.existsSync(path.join(folder(id), 'puppet.json'))) throw err(`There is no puppet "${id}".`, 404);
    const out = new Map();
    for (const k of FILES) { const p = path.join(folder(id), k); if (fs.existsSync(p)) out.set(k, fs.readFileSync(p)); }
    return out;
  }
  function remove(id) {
    if (!/^[a-z][a-z0-9-]{1,31}$/.test(id) || !fs.existsSync(folder(id))) throw err(`There is no puppet "${id}".`, 404);
    fs.rmSync(folder(id), { recursive: true, force: true });
  }
  return { list, install, files, remove };
}

/** A package file: the manifest first, then the drawing and the rest. */
export function packFiles(files) {
  return zip(FILES.filter((k) => files.get(k)).map((k) => ({ name: k, data: files.get(k) })));
}
