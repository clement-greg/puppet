// The puppet editor: turn any SVG drawing into a cutout puppet (see docs/PUPPET_PACKAGE.md for the rig it makes).
//
// The drawing is never redrawn. You say which shapes (or layers) are which part; the editor then rebuilds the
// drawing into the rig's groups (#rig > #torso, #head > eyes, brows, mouth frames, #arm-l > #forearm-l > #hand-l …),
// keeping every shape where it was: a group that has to be taken apart passes its transform down to its shapes,
// and its colours and styles to a plain wrapper. The joints (pivots) are dots you drag. Then it is checked by the
// server, tried live with the real puppet code, and installed like an imported package.
//
// Words: a "unit" is the biggest piece of the drawing that is all one part (a layer, or a shape in one).
// Every element of the opened drawing gets data-pe="n" (its number in document order), the key for everything else.

const NS = 'http://www.w3.org/2000/svg', XLINK = 'http://www.w3.org/1999/xlink', XMLNS_NS = 'http://www.w3.org/XML/1998/namespace';
const INK = 'http://www.inkscape.org/namespaces/inkscape';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const E = window.EdgarPuppet;
const SAVE_KEY = 'edgar.puppetEditor';

// ======================= the rig's parts =======================
const SECTIONS = {
  body: { label: 'Body', c: '#8d7b6a' },
  head: { label: 'Head and face', c: '#8e5bd1' },
  mouth: { label: 'Mouth shapes', c: '#d0457a' },
  'arm-l': { label: 'Left arm (on the left of the picture)', c: '#e07a1f' },
  'arm-r': { label: 'Right arm', c: '#2c7fd1' },
  'leg-l': { label: 'Left leg', c: '#3d9a4f' },
  'leg-r': { label: 'Right leg', c: '#16928f' },
  other: { label: 'Other', c: '#a39283' },
};
const MOUTHS = [
  ['rest', 'Closed (rest)', 'M B P, and silence'], ['small', 'Slightly open', 'T D N K S'], ['AH', 'Wide open', 'A I L'], ['OH', 'Round', 'O R'],
  ['OO', 'Small round', 'U W OO'], ['EE', 'Wide, teeth showing', 'E EE'], ['FV', 'Teeth on the lip', 'F V'], ['laugh', 'Laugh', 'the happy face'],
  ['grin', 'Grin', 'the grin face'], ['frown', 'Frown', 'the sad face'], ['pout', 'Pout', 'the worried face'], ['grimace', 'Grimace', 'the angry face'],
];
/** Every part: id = its group's id in puppet.svg (body → #torso). need: a puppet must have it. hide: it starts hidden (the rig shows it). */
const ROLES = [
  { id: 'body', label: 'Body', sec: 'body', help: 'Everything that is not another part: the body, clothes, a neck…' },
  { id: 'head', label: 'Head', sec: 'head', need: true, help: 'Everything that turns and nods with the head: face, hair, ears, nose, hat' },
  { id: 'eye-l', label: 'Left eye (open)', sec: 'head', help: 'Looks around and squashes to blink' },
  { id: 'eye-l-closed', label: 'Left eye, closed', sec: 'head', hide: true, help: 'Shown instead of the open eye while it is shut' },
  { id: 'eye-r', label: 'Right eye (open)', sec: 'head' },
  { id: 'eye-r-closed', label: 'Right eye, closed', sec: 'head', hide: true },
  { id: 'brow-l', label: 'Left eyebrow', sec: 'head' },
  { id: 'brow-r', label: 'Right eyebrow', sec: 'head' },
  ...MOUTHS.map(([f, label, help]) => ({ id: 'mouth-' + f, label, help, sec: 'mouth', need: f === 'rest', hide: f !== 'rest' })),
  ...['l', 'r'].flatMap((s) => [
    { id: `arm-${s}`, label: 'Upper arm', sec: `arm-${s}`, need: true, help: 'Turns at the shoulder. If the arm is all one piece, give it the whole arm.' },
    { id: `forearm-${s}`, label: 'Forearm', sec: `arm-${s}`, help: 'Bends at the elbow' },
    { id: `hand-${s}-open`, label: 'Hand', sec: `arm-${s}`, help: 'Turns at the wrist' },
    { id: `hand-${s}-fist`, label: 'Fist', sec: `arm-${s}`, hide: true, help: 'For fist shakes (optional)' },
    { id: `hand-${s}-point`, label: 'Pointing hand', sec: `arm-${s}`, hide: true, help: 'The finger along the forearm (optional)' },
    { id: `hand-${s}-bird`, label: 'Middle-finger hand', sec: `arm-${s}`, hide: true, help: 'The middle finger along the forearm, for [flipOff] (optional; without it, the pointing hand)' },
    { id: `hand-${s}-palm`, label: 'Palm-out hand', sec: `arm-${s}`, hide: true, help: 'The open hand from the palm side, along the forearm, for [wave] and raised arms (optional; without it, the open hand)' },
    { id: `hand-${s}-clap`, label: 'Clapping hand', sec: `arm-${s}`, hide: true, help: 'The hand edge-on, along the forearm, its palm on the outer side, for [clap] (optional; without it, the open hand)' },
    { id: `hand-${s}`, label: 'Cuff (shown with every hand)', sec: `arm-${s}`, more: true },
    { id: `arm-${s}-front`, label: 'Front part (behind the body when hanging)', sec: `arm-${s}`, more: true },
    { id: `leg-${s}`, label: 'Leg', sec: `leg-${s}`, need: true, help: 'Swings at the hip' },
    { id: `foot-${s}`, label: 'Foot', sec: `leg-${s}`, help: 'Tips at the ankle' },
  ]),
  { id: 'shadow', label: 'Shadow', sec: 'other', help: 'Stays on the floor when it hops. Without one, a soft shadow is drawn.' },
  { id: 'discard', label: 'Not used', sec: 'other', help: 'Left out of the puppet: a background, guides, spare shapes' },
];
const ROLE = Object.fromEntries(ROLES.map((r) => [r.id, r]));
const roleColor = (id) => SECTIONS[ROLE[id]?.sec || 'other'].c;
const containerOf = (role) => (role === 'body' ? 'torso' : role);
/** The joints: where each is stored in puppet.svg, and which part shows it. */
const JOINTS = [
  { key: 'rig', label: 'Floor', el: 'rig', attr: 'data-pivot', help: 'The floor, between the feet: it hops and leans about this' },
  { key: 'head', label: 'Neck', el: 'head', attr: 'data-pivot', help: 'The head nods and tilts about this' },
  ...['l', 'r'].flatMap((s) => [
    { key: `arm-${s}`, label: 'Shoulder', el: `arm-${s}`, attr: 'data-pivot', side: s, sec: `arm-${s}` },
    { key: `elbow-${s}`, label: 'Elbow', el: `arm-${s}`, attr: 'data-elbow', side: s, sec: `arm-${s}` },
    { key: `wrist-${s}`, label: 'Wrist', el: `arm-${s}`, attr: 'data-wrist', side: s, sec: `arm-${s}` },
    { key: `leg-${s}`, label: 'Hip', el: `leg-${s}`, attr: 'data-pivot', side: s, sec: `leg-${s}` },
    { key: `foot-${s}`, label: 'Ankle', el: `foot-${s}`, attr: 'data-pivot', side: s, sec: `leg-${s}`, when: `foot-${s}` },
    { key: `eye-${s}`, label: 'Eye centre', el: `eye-${s}`, attr: 'data-center', side: s, sec: 'head', when: `eye-${s}` },
    { key: `brow-${s}`, label: 'Brow centre', el: `brow-${s}`, attr: 'data-center', side: s, sec: 'head', when: `brow-${s}` },
  ]),
];
const JOINT = Object.fromEntries(JOINTS.map((j) => [j.key, j]));

// elements of a drawing that are not art (they are moved to <defs>, or dropped)
const DEFS_LIKE = new Set(['defs', 'style', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'pattern', 'filter', 'marker', 'symbol', 'font', 'font-face', 'color-profile']);
const DROP = new Set(['title', 'desc', 'metadata', 'script', 'foreignObject', 'iframe', 'embed', 'object', 'audio', 'video', 'canvas', 'animate', 'animateMotion', 'animateTransform', 'set', 'discard', 'cursor', 'view']);
const GROUPS = new Set(['g', 'a', 'switch', 'svg']);
const isArt = (el) => el.namespaceURI === NS && !DEFS_LIKE.has(el.localName) && !DROP.has(el.localName);
const PRES = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'color', 'clip-rule', 'visibility', 'style', 'class'];
const GENERATED = new Set(['rig', 'torso', 'mouth', 'shadow', ...ROLES.map((r) => containerOf(r.id)), 'hand-l', 'hand-r']);

// ======================= state =======================
let doc = null;    // the opened drawing: { src (cleaned SVG text), name, from (installed id), rigged, vb, readme, manifest }
let model = null;  // what you said about it: { assign: {pe: role}, pivots: {key: [x, y]}, fixed: {key: true}, arms, shadow, keepFrame }
let srcRoot = null, artSvg = null;        // the drawing as opened (built from) | the copy on the canvas (shown, clicked)
const srcEl = new Map(), artEl = new Map(); // pe → element in each
const boxes = new Map();                    // pe → its box [x0, y0, x1, y1] in the drawing's own units (everything shown)
let units = [], byRole = new Map();        // see computeUnits()
let sel = new Set(), hover = null, lit = null;
let view = null;                            // the part of the drawing on the canvas: [x, y, w, h]
let undo = [], redo = [];
const expanded = new Set(), eyes = new Map(); // layers open in the tree | the editor's own show / hide per layer
let idTouched = false;

const pe = (el) => +el.getAttribute('data-pe');
const nameOf = (el) => el.getAttribute('data-name') || el.getAttributeNS(INK, 'label') || el.getAttribute('inkscape:label') || el.id || '';
const hiddenInFile = (el) => el.getAttribute('display') === 'none' || /(^|;)\s*display\s*:\s*none/i.test(el.getAttribute('style') || '') || el.getAttribute('visibility') === 'hidden';

// ======================= opening a drawing =======================
/** The drawing, made safe to show on this page: nothing that runs, nothing loaded from elsewhere. Returns how much was removed. */
function sanitize(root) {
  let n = 0;
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el !== root && (DROP.has(el.localName) && !['title', 'desc', 'metadata'].includes(el.localName) || (el.namespaceURI !== NS && el.namespaceURI !== XLINK))) {
      if (el.namespaceURI === NS) n++;
      el.remove(); continue;
    }
    if (['title', 'desc', 'metadata'].includes(el.localName)) { el.remove(); continue; }
    for (const a of [...el.attributes]) {
      const v = a.value.trim();
      if (/^on/i.test(a.localName)) { el.removeAttributeNode(a); n++; }
      else if (a.localName === 'href' && !(v.startsWith('#') || /^data:image\/(png|jpe?g|gif|webp);/i.test(v))) { el.removeAttributeNode(a); n++; }
      else if (/url\(\s*['"]?\s*(?!#|data:)/i.test(v)) { el.setAttribute(a.name, v.replace(/url\(\s*['"]?\s*(?!#|data:)[^)]*\)/gi, 'none')); n++; }
    }
    if (el.localName === 'style') {
      const css = el.textContent, safe = css.replace(/@import[^;]*;?/gi, '').replace(/url\(\s*['"]?\s*(?!#|data:)[^)]*\)/gi, 'none');
      if (safe !== css) { el.textContent = safe; n++; }
    }
  }
  return n;
}

async function loadSvg(text, opts = {}) {
  if (model && Object.keys(model.assign).length && !opts.restore && !(await ask(`Open ${opts.name || 'this drawing'}? The puppet you are working on is put away (it is saved only once you save it to the theatre or download it).`, { title: 'Open a drawing', ok: 'Open' }))) return false;
  // event handler attributes out before parsing (Chrome reports every one it parses against this page's CSP, although a parsed
  // document can't run them); sanitize() below is what makes the drawing safe
  let handlers = 0;
  if (!opts.restore) text = text.replace(/\s(on[a-z]+)\s*=\s*("[^"]*"|'[^']*')/gi, () => { handlers++; return ''; });
  const parsed = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = parsed.documentElement;
  if (root.localName !== 'svg' || parsed.querySelector('parsererror')) { await tell('That file is not an SVG drawing this editor can read.', 'Open a drawing'); return false; }
  const removed = opts.restore ? 0 : sanitize(root) + handlers;
  let i = 0;
  for (const el of [root, ...root.querySelectorAll('*')]) el.setAttribute('data-pe', i++);
  // its frame: the viewBox (or width and height)
  let vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb.some((v) => !Number.isFinite(v)) || vb[2] <= 0 || vb[3] <= 0) vb = [0, 0, parseFloat(root.getAttribute('width')) || 500, parseFloat(root.getAttribute('height')) || 500];
  root.setAttribute('viewBox', vb.join(' '));
  for (const a of ['width', 'height', 'x', 'y']) root.removeAttribute(a);
  const rigged = root.getAttribute('data-rig') === 'cutout';
  doc = { src: new XMLSerializer().serializeToString(root), name: opts.name || 'drawing.svg', from: opts.from || null, rigged, vb, readme: opts.readme || null, manifest: opts.manifest || null };
  mount();
  if (opts.restore) model = opts.restore;
  else {
    model = { assign: {}, pivots: {}, fixed: {}, arms: { l: {}, r: {} }, shadow: true, keepFrame: rigged };
    if (rigged) readRig(); else guessParts();
    const m = doc.manifest || {};
    setManifestFields({ name: m.name || titleCase(doc.name.replace(/\.svg$/i, '').replace(/[-_]+/g, ' ')).slice(0, 40), id: m.id || '', about: m.about || '', description: m.description || '', author: m.author || '', scale: m.defaults?.scale ?? 1, voice: m.defaults?.voice?.description || '' });
    idTouched = !!m.id;
  }
  undo = []; redo = []; sel.clear();
  expanded.clear();
  for (const c of srcRoot.children) if (isArt(c) && GROUPS.has(c.localName)) expanded.add(pe(c));
  $('#pe-empty').hidden = true;
  $('#pe-file').textContent = doc.name + (doc.from ? ` (installed as ${doc.from})` : '');
  changed({ fit: true });
  if (removed) toast(`For safety, ${removed} bit${removed > 1 ? 's' : ''} of the file (scripts, links or files from the internet) were left out.`);
  return true;
}

/** Put the opened drawing on the canvas, and measure every part of it. */
function mount() {
  srcRoot = new DOMParser().parseFromString(doc.src, 'image/svg+xml').documentElement;
  srcEl.clear(); artEl.clear(); boxes.clear(); eyes.clear();
  for (const el of [srcRoot, ...srcRoot.querySelectorAll('[data-pe]')]) srcEl.set(pe(el), el);
  artSvg?.remove();
  artSvg = document.importNode(srcRoot, true);
  artSvg.classList.add('pe-art');
  artSvg.removeAttribute('id');
  artSvg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  $('#pe-canvas').insertBefore(artSvg, $('#pe-overlay'));
  for (const el of [artSvg, ...artSvg.querySelectorAll('[data-pe]')]) artEl.set(pe(el), el);
  // boxes: measured on a copy with everything shown (hidden mouth shapes too)
  const m = document.importNode(srcRoot, true), holder = $('#pe-measure');
  holder.replaceChildren(m);
  for (const el of m.querySelectorAll('[data-pe]')) {
    if (!isArt(el) || el.closest('defs, clipPath, mask, symbol, pattern, marker')) continue;
    let b;
    try { b = el.getBBox(); } catch { continue; }
    if (!b || (!b.width && !b.height)) continue;
    const M = ctm(el);
    const pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => M.transformPoint(new DOMPoint(x, y)));
    boxes.set(pe(el), [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))]);
  }
  holder.replaceChildren();
}
/** An element's transform in the drawing's own units: its groups' transforms and its own (not the <svg>'s viewBox). */
function ctm(el, own = true) {
  const chain = [];
  for (let n = own ? el : el.parentNode; n?.nodeType === 1 && n.hasAttribute('data-pe') && n.getAttribute('data-pe') !== '0'; n = n.parentNode) chain.unshift(n);
  let M = new DOMMatrix();
  for (const n of chain) {
    const list = n.transform?.baseVal;
    if (list) for (let i = 0; i < list.numberOfItems; i++) M = M.multiply(DOMMatrix.fromMatrix(list.getItem(i).matrix));
  }
  return M;
}
const isIdentity = (M) => Math.abs(M.a - 1) < 1e-9 && Math.abs(M.b) < 1e-9 && Math.abs(M.c) < 1e-9 && Math.abs(M.d - 1) < 1e-9 && Math.abs(M.e) < 1e-9 && Math.abs(M.f) < 1e-9;

/** A puppet that is already rigged (puppet.svg): its parts are its ids, its joints its data- attributes. */
function readRig() {
  for (const el of srcRoot.querySelectorAll('[id]')) {
    const id = el.id === 'torso' ? 'body' : el.id;
    if (ROLE[id] && id !== 'discard') model.assign[pe(el)] = id;
  }
  const pt = (el, a) => { const v = (el?.getAttribute(a) || '').trim().split(/[\s,]+/).map(Number); return v.length === 2 && v.every(Number.isFinite) ? v : null; };
  for (const j of JOINTS) { const v = pt(srcRoot.querySelector('#' + j.el), j.attr); if (v) { model.pivots[j.key] = v; model.fixed[j.key] = true; } }
  for (const s of ['l', 'r']) {
    const a = srcRoot.querySelector('#arm-' + s);
    model.arms[s] = { rest: a?.getAttribute('data-rest') || '', behind: a?.getAttribute('data-behind-below') || '', trim: a?.getAttribute('data-trim-below') || '' };
  }
  model.unit = parseFloat(srcRoot.getAttribute('data-unit')) || null;
}

/** A plain drawing: guess its parts from its layer names (Illustrator, Inkscape, Figma, Character Animator…), and its sides from where they are. */
function guessParts() {
  const all = [...boxes.values()];
  if (!all.length) return;
  const cx = (Math.min(...all.map((b) => b[0])) + Math.max(...all.map((b) => b[2]))) / 2;
  const sideOf = (el) => { const b = boxes.get(pe(el)); return b && (b[0] + b[2]) / 2 > cx ? 'r' : 'l'; };
  const words = (el) => nameOf(el).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[_\-.+:#]+/g, ' ').replace(/\b\d+\b/g, ' ').replace(/\s+/g, ' ').trim();
  const VISEMES = {
    rest: ['neutral', 'rest', 'closed', 'mbp', 'bmp', 'm b p', 'm'], small: ['small', 'etc', 'cdgknstxyz', 'd', 't', 'n', 'uh'],
    AH: ['ah', 'a', 'ai', 'aei', 'a i', 'open', 'l'], OH: ['oh', 'o', 'r'], OO: ['oo', 'w oo', 'woo', 'wq', 'u', 'w', 'q'],
    EE: ['ee', 'e', 'i', 's'], FV: ['fv', 'f v', 'f', 'v'], laugh: ['laugh', 'happy'], grin: ['grin', 'smile'],
    frown: ['frown', 'sad'], pout: ['pout'], grimace: ['grimace', 'angry', 'clench'],
  };
  const viseme = (w) => {
    const k = w.replace(/\b(mouth|viseme|visemes|frame|shape|lips?)\b/g, '').replace(/\s+/g, ' ').trim();
    for (const [f, names] of Object.entries(VISEMES)) { const i = names.indexOf(k); if (i >= 0) return { f, prio: i }; if (names.indexOf(k.replace(/ /g, '')) >= 0) return { f, prio: names.indexOf(k.replace(/ /g, '')) }; }
    return null;
  };
  const hasViseme = (el) => [...el.querySelectorAll('[data-pe]')].some((c) => isArt(c) && viseme(words(c)));
  const mouthCands = [];
  const set = (el, role) => { model.assign[pe(el)] = role; };
  const walk = (el, ctx) => {
    if (!isArt(el)) return;
    const w = words(el), has = (re) => re.test(w);
    let role = null, side = ctx.side, inMouth = ctx.inMouth, inHead = ctx.inHead;
    const S = () => side || sideOf(el);
    if (inMouth) { const v = w && viseme(w); if (v) { mouthCands.push({ el, ...v }); return; } }
    if (!w) { /* no name: it goes with its layer */ }
    else if (has(/\bshadow\b/)) role = 'shadow';
    else if (has(/\b(mouth|lips|visemes?)\b/)) { if (hasViseme(el)) inMouth = true; else role = 'mouth-rest'; }
    else if (has(/\b(blink|closed|shut)\b/) && (ctx.eye || has(/\beye/))) role = `eye-${S()}-closed`;
    else if (has(/\b(eye ?brows?|brows?)\b/)) { if (!has(/\b(brows|eyebrows)\b/)) role = `brow-${S()}`; }
    else if (has(/\beye\b/) && !has(/\beyes\b/)) { role = `eye-${S()}`; }
    else if (has(/\b(head|face)\b/) && !inHead) { role = 'head'; inHead = true; }
    else if (has(/\bfist\b/)) role = `hand-${S()}-fist`;
    else if (has(/\b(bird|middle ?finger)\b/)) role = `hand-${S()}-bird`;
    else if (has(/\b(point|pointing|finger)\b/)) role = `hand-${S()}-point`;
    else if (has(/\b(hand|palm|glove|mitten)\b/)) role = `hand-${S()}-open`;
    else if (has(/\b(fore ?arm|lower arm|arm lower)\b/)) role = `forearm-${S()}`;
    else if (has(/\b(upper arm|arm upper|arm|sleeve)\b/)) role = `arm-${S()}`;
    else if (has(/\b(foot|shoe|boot|sneaker)\b/)) role = `foot-${S()}`;
    else if (has(/\b(leg|thigh|shin|trouser|pant leg)\b/)) role = `leg-${S()}`;
    else if (has(/\b(body|torso|chest|shirt)\b/) && !inHead) role = 'body';
    if (!role && hiddenInFile(el) && !inMouth) { set(el, 'discard'); return; } // a hidden layer with no part: probably a sketch or a spare
    if (role) {
      set(el, role);
      const m = role.match(/-(l|r)(-|$)/);
      if (m) side = m[1];
    }
    for (const c of el.children) walk(c, { side, inMouth, inHead: inHead || role === 'head', eye: ctx.eye || /^eye-/.test(role || '') });
  };
  for (const c of srcRoot.children) walk(c, { side: null, inMouth: false, inHead: false });
  // mouth shapes: the best-named layer for each frame; the rest are spares
  const best = {};
  for (const c of mouthCands) if (!best[c.f] || c.prio < best[c.f].prio) best[c.f] = c;
  for (const c of mouthCands) set(c.el, best[c.f] === c ? 'mouth-' + c.f : 'discard');
}

// ======================= units: which pieces of the drawing go where =======================
function computeUnits() {
  units = []; byRole = new Map();
  const below = new Map(); // pe → the parts given to anything inside it
  const partsBelow = (el) => {
    if (below.has(pe(el))) return below.get(pe(el));
    const s = new Set();
    if (GROUPS.has(el.localName)) for (const c of el.children) if (c.hasAttribute('data-pe') && isArt(c)) {
      const r = model.assign[pe(c)];
      if (r) s.add(r);
      for (const x of partsBelow(c)) s.add(x);
    }
    below.set(pe(el), s);
    return s;
  };
  const visit = (el, inherited, wrap) => {
    if (!isArt(el)) return;
    const role = model.assign[pe(el)] || inherited;
    const inner = partsBelow(el);
    if (!GROUPS.has(el.localName) || [...inner].every((r) => r === role)) {
      const u = { el, pe: pe(el), role, wrap };
      units.push(u);
      if (!byRole.has(role)) byRole.set(role, []);
      byRole.get(role).push(u);
      return;
    }
    for (const c of el.children) visit(c, role, [...wrap, el]);
  };
  for (const c of srcRoot.children) visit(c, 'body', []);
}
const effRole = (p) => { for (let el = srcEl.get(p); el && el !== srcRoot; el = el.parentNode) { const r = model.assign[pe(el)]; if (r) return r; } return 'body'; };
function boxOf(list) {
  let b = null;
  for (const u of list) { const x = boxes.get(u.pe); if (!x) continue; b = b ? [Math.min(b[0], x[0]), Math.min(b[1], x[1]), Math.max(b[2], x[2]), Math.max(b[3], x[3])] : [...x]; }
  return b;
}
const B = (...roles) => boxOf(roles.flatMap((r) => byRole.get(r) || []));
const used = (role) => (byRole.get(role) || []).length > 0;
/** A part the drawing has: shapes of its own, or a layer given to it that holds other parts (Bill's arm front holds his forearm). */
const present = (role) => used(role) || Object.values(model.assign).includes(role);

// ======================= joints: guessed from the parts, until you move them =======================
function guessJoint(key) {
  const mid = (b) => (b[0] + b[2]) / 2, w = (b) => b[2] - b[0], h = (b) => b[3] - b[1];
  const inset = (b) => Math.min(w(b), h(b) / 3) / 2;
  const lerp = (b, t) => [mid(b), b[1] + h(b) * t];
  const art = boxOf(units.filter((u) => u.role !== 'discard' && u.role !== 'shadow')) || [doc.vb[0], doc.vb[1], doc.vb[0] + doc.vb[2], doc.vb[1] + doc.vb[3]];
  const [k, s] = [key.replace(/-[lr]$/, ''), key.slice(-1)];
  if (key === 'rig') { const f = B('foot-l', 'foot-r') || B('leg-l', 'leg-r') || art; return [mid(f), Math.max(f[3], art[3] - h(art) * 0.002)]; }
  if (key === 'head') { const b = B('head', 'eye-l', 'eye-r', 'brow-l', 'brow-r', ...MOUTHS.map(([f]) => 'mouth-' + f)); return b ? [mid(b), b[3] - h(b) * 0.04] : [mid(art), art[1] + h(art) * 0.3]; }
  const up = B(`arm-${s}`), front = B(`arm-${s}-front`), fore = B(`forearm-${s}`), hand = B(`hand-${s}`, `hand-${s}-open`, `hand-${s}-fist`, `hand-${s}-point`, `hand-${s}-bird`, `hand-${s}-palm`, `hand-${s}-clap`);
  const whole = B(`arm-${s}`, `arm-${s}-front`, `forearm-${s}`, `hand-${s}`, `hand-${s}-open`, `hand-${s}-fist`, `hand-${s}-point`, `hand-${s}-bird`, `hand-${s}-palm`, `hand-${s}-clap`);
  const side = s === 'l' ? art[0] + w(art) * 0.2 : art[2] - w(art) * 0.2; // no arm yet: somewhere sensible
  if (k === 'arm') return up ? [mid(up), up[1] + inset(up)] : whole ? [mid(whole), whole[1] + inset(whole)] : [side, art[1] + h(art) * 0.45];
  if (k === 'elbow') {
    const u2 = up && (front || fore) ? up : null;
    if (u2) { const f = fore || front; return [(mid(u2) + mid(f)) / 2, (u2[3] + f[1]) / 2]; }
    return whole ? lerp(whole, 0.45) : [side, art[1] + h(art) * 0.6];
  }
  if (k === 'wrist') {
    if (fore && hand) return [(mid(fore) + mid(hand)) / 2, (fore[3] + hand[1]) / 2];
    if (hand) return [mid(hand), hand[1] + h(hand) * 0.1];
    return whole ? lerp(whole, 0.85) : [side, art[1] + h(art) * 0.72];
  }
  if (k === 'leg') { const b = B(`leg-${s}`); return b ? [mid(b), b[1] + inset(b)] : [s === 'l' ? art[0] + w(art) * 0.4 : art[2] - w(art) * 0.4, art[1] + h(art) * 0.75]; }
  if (k === 'foot') { const f = B(`foot-${s}`), l = B(`leg-${s}`); return f ? [l ? Math.min(Math.max(mid(l), f[0]), f[2]) : mid(f), f[1] + h(f) * 0.3] : [mid(art), art[3]]; }
  if (k === 'eye' || k === 'brow') { const b = B(key); return b ? [mid(b), (b[1] + b[3]) / 2] : [mid(art), art[1] + h(art) * 0.15]; }
  return [mid(art), mid(art)];
}
function updateJoints() { for (const j of JOINTS) if (!model.fixed[j.key]) model.pivots[j.key] = guessJoint(j.key).map((v) => +v.toFixed(2)); }
const jointShown = (j) => !j.when || used(j.when);

// ======================= building puppet.svg =======================
/** The rig's group that a part goes in. Some depend on what the drawing has: a hand with no forearm goes in the arm. */
function parentOf(c) {
  const s = c.match(/-(l|r)(?:-|$)/)?.[1];
  if (c === 'rig') return null;
  if (['torso', 'head', 'arm-l', 'arm-r', 'leg-l', 'leg-r'].includes(c)) return 'rig';
  if (c === 'mouth' || /^(eye|brow)-/.test(c)) return 'head';
  if (c.startsWith('mouth-')) return 'mouth';
  if (/^arm-[lr]-front$/.test(c)) return `arm-${s}`;
  if (/^forearm-/.test(c)) return present(`arm-${s}-front`) ? `arm-${s}-front` : `arm-${s}`;
  if (/^hand-[lr]$/.test(c)) return used(`forearm-${s}`) ? `forearm-${s}` : parentOf(`forearm-${s}`);
  if (/^hand-[lr]-/.test(c)) return `hand-${s}`;
  if (/^foot-/.test(c)) return `leg-${s}`;
  return 'rig';
}
// deepest first, so each group is finished before it goes in its parent
const BUILD_ORDER = [
  ...['l', 'r'].flatMap((s) => [`hand-${s}-open`, `hand-${s}-fist`, `hand-${s}-point`, `hand-${s}-bird`, `hand-${s}-palm`, `hand-${s}-clap`, `hand-${s}`, `forearm-${s}`, `arm-${s}-front`, `arm-${s}`, `foot-${s}`, `leg-${s}`]),
  ...MOUTHS.map(([f]) => 'mouth-' + f), 'mouth', 'eye-l', 'eye-l-closed', 'eye-r', 'eye-r-closed', 'brow-l', 'brow-r', 'head', 'torso', 'rig',
];
const REQUIRED = new Set(['rig', 'head', 'arm-l', 'arm-r', 'leg-l', 'leg-r']);
const fmt = (v) => String(+(+v).toFixed(2));
const P = (key) => (model.pivots[key] || [0, 0]).map(fmt).join(' ');

function frameOf() {
  if (model.keepFrame) return doc.vb;
  const art = boxOf(units.filter((u) => u.role !== 'discard' && u.role !== 'shadow'));
  if (!art) return doc.vb;
  const floor = model.pivots.rig?.[1] ?? art[3];
  const H = Math.max(floor, art[3]) - art[1], pad = H * 0.03;
  const bottom = Math.max(floor + H * 0.02, art[3] + pad * 0.3);
  return [art[0] - pad, art[1] - pad, art[2] - art[0] + 2 * pad, bottom - (art[1] - pad)].map((v) => +v.toFixed(2));
}

function build() {
  const out = document.createElementNS(NS, 'svg');
  const vb = frameOf();
  out.setAttribute('viewBox', vb.join(' '));
  out.setAttribute('data-rig', 'cutout');
  out.setAttribute('data-unit', fmt(model.keepFrame && model.unit ? model.unit : vb[3] / 483));
  out.setAttribute('role', 'img');
  out.setAttribute('aria-label', $('#m-name').value.trim() || 'Puppet');
  for (const a of PRES) if (srcRoot.hasAttribute(a)) out.setAttribute(a, srcRoot.getAttribute(a));
  // <defs>: everything that is not art (styles, gradients, clip paths…), from wherever it was
  const defs = document.createElementNS(NS, 'defs');
  const hoist = (el) => { for (const c of el.children) { if (c.namespaceURI !== NS) continue; if (DEFS_LIKE.has(c.localName)) defs.appendChild(clean(c)); else if (isArt(c)) hoist(c); } };
  hoist(srcRoot);
  if (defs.childNodes.length) out.appendChild(defs);
  // the parts
  const kids = new Map(), add = (c, key, node) => { if (!kids.has(c)) kids.set(c, []); kids.get(c).push({ key, node }); };
  for (const u of units) if (u.role !== 'discard' && u.role !== 'shadow') add(containerOf(u.role), u.pe, unitNode(u));
  const need = new Set(REQUIRED);
  for (const s of ['l', 'r']) if (used(`hand-${s}-fist`) || used(`hand-${s}-point`) || used(`hand-${s}-bird`) || used(`hand-${s}-palm`) || used(`hand-${s}-clap`)) { need.add(`hand-${s}-open`); need.add(`hand-${s}`); }
  for (const s of ['l', 'r']) if (used(`hand-${s}-open`)) need.add(`hand-${s}`);
  for (const s of ['l', 'r']) if (present(`arm-${s}-front`)) need.add(`arm-${s}-front`);
  if (MOUTHS.some(([f]) => used('mouth-' + f))) need.add('mouth');
  const groups = {};
  for (const c of BUILD_ORDER) {
    const items = (kids.get(c) || []).sort((a, b) => a.key - b.key);
    if (!items.length && !need.has(c)) continue;
    const g = document.createElementNS(NS, 'g');
    g.id = c;
    for (const it of items) g.appendChild(it.node);
    groups[c] = g;
    if (parentOf(c)) add(parentOf(c), items.length ? items[0].key : Infinity, g);
  }
  // joints and starting states
  groups.rig.setAttribute('data-pivot', P('rig'));
  groups.head.setAttribute('data-pivot', P('head'));
  for (const s of ['l', 'r']) {
    const a = groups[`arm-${s}`];
    a.setAttribute('data-pivot', P(`arm-${s}`)); a.setAttribute('data-elbow', P(`elbow-${s}`)); a.setAttribute('data-wrist', P(`wrist-${s}`));
    const x = model.arms[s] || {};
    if (x.rest?.trim()) a.setAttribute('data-rest', x.rest.trim());
    if (x.behind !== '' && x.behind != null && Number.isFinite(+x.behind)) a.setAttribute('data-behind-below', fmt(x.behind));
    if (x.trim !== '' && x.trim != null && Number.isFinite(+x.trim)) a.setAttribute('data-trim-below', fmt(x.trim));
    groups[`leg-${s}`].setAttribute('data-pivot', P(`leg-${s}`));
    if (groups[`foot-${s}`]) groups[`foot-${s}`].setAttribute('data-pivot', P(`foot-${s}`));
    for (const k of ['eye', 'brow']) if (groups[`${k}-${s}`]) groups[`${k}-${s}`].setAttribute('data-center', P(`${k}-${s}`));
  }
  for (const r of ROLES) if (r.hide && groups[containerOf(r.id)]) groups[containerOf(r.id)].setAttribute('display', 'none');
  // the shadow: first in #rig, on the floor
  if (model.shadow) {
    const sh = document.createElementNS(NS, 'ellipse');
    sh.id = 'shadow';
    const given = byRole.get('shadow')?.[0], b = given && boxes.get(given.pe);
    if (b) {
      sh.setAttribute('cx', fmt((b[0] + b[2]) / 2)); sh.setAttribute('cy', fmt((b[1] + b[3]) / 2));
      sh.setAttribute('rx', fmt((b[2] - b[0]) / 2)); sh.setAttribute('ry', fmt((b[3] - b[1]) / 2));
      const fill = given.el.getAttribute('fill');
      sh.setAttribute('fill', fill && !/url\(/.test(fill) ? fill : '#000');
      sh.setAttribute('opacity', given.el.getAttribute('opacity') || '.18');
    } else {
      const [fx, fy] = model.pivots.rig || [0, 0], feet = B('foot-l', 'foot-r', 'leg-l', 'leg-r'), art = boxOf(units.filter((u) => u.role !== 'discard'));
      const rx = Math.max(feet ? (feet[2] - feet[0]) * 0.62 : 0, art ? (art[2] - art[0]) * 0.3 : 50);
      sh.setAttribute('cx', fmt(fx)); sh.setAttribute('cy', fmt(fy)); sh.setAttribute('rx', fmt(rx)); sh.setAttribute('ry', fmt(rx * 0.09));
      sh.setAttribute('fill', '#000'); sh.setAttribute('opacity', '.15');
    }
    groups.rig.insertBefore(sh, groups.rig.firstChild);
  }
  out.appendChild(groups.rig);
  return `<!-- ${($('#m-name').value.trim() || 'A puppet').replace(/--/g, '-')}: made with Edgar's puppet editor. The rig is described in docs/PUPPET_PACKAGE.md. -->\n` + new XMLSerializer().serializeToString(out) + '\n';
}
/** A copy of one piece of the drawing for puppet.svg: where it was, looking as it did. */
function unitNode(u) {
  let node = clean(u.el, true);
  if (u.wrap.length) { // its groups were taken apart: it carries their transforms itself
    const M = ctm(u.el);
    if (isIdentity(M)) node.removeAttribute('transform');
    else node.setAttribute('transform', `matrix(${[M.a, M.b, M.c, M.d, M.e, M.f].map((v) => +v.toFixed(6)).join(' ')})`);
  }
  const toggled = ROLE[u.role]?.hide || ROLE[u.role]?.id?.startsWith('mouth-') || GENERATED.has(u.el.id);
  if (toggled) { // the rig shows and hides its group: the piece itself must not be hidden too
    node.removeAttribute('display');
    if (node.getAttribute('style')) node.setAttribute('style', node.getAttribute('style').replace(/(^|;)\s*display\s*:\s*none\s*;?/gi, '$1'));
  }
  for (const g of [...u.wrap].reverse()) { // and their colours and styles, on a plain group around it
    const keep = [...PRES, ...(isIdentity(ctm(g)) ? ['clip-path', 'mask', 'filter'] : []), ...(toggled ? [] : ['display'])].filter((a) => g.hasAttribute(a));
    if (!keep.length) continue;
    const w = document.createElementNS(NS, 'g');
    for (const a of keep) w.setAttribute(a, g.getAttribute(a));
    w.appendChild(node);
    node = w;
  }
  return node;
}
/** A clean copy: no editor marks, no other programs' attributes, no ids the rig uses itself, no <defs> (they are moved). */
function clean(el, isUnit = false) {
  const c = el.cloneNode(true);
  for (const n of [c, ...c.querySelectorAll('*')]) {
    if (isUnit && n !== c && DEFS_LIKE.has(n.localName)) { n.remove(); continue; }
    n.removeAttribute('data-pe');
    if (isUnit && n.id && GENERATED.has(n.id)) n.removeAttribute('id');
    for (const a of [...n.attributes]) {
      if (a.namespaceURI === XLINK && a.localName === 'href') { if (!n.hasAttribute('href')) n.setAttribute('href', a.value); n.removeAttributeNode(a); }
      else if (a.namespaceURI && a.namespaceURI !== XMLNS_NS && a.namespaceURI !== 'http://www.w3.org/2000/xmlns/') n.removeAttributeNode(a);
      else if (!a.namespaceURI && a.name.includes(':') && !a.name.startsWith('xml')) n.removeAttributeNode(a);
    }
  }
  return c;
}

// ======================= changes, undo, saving the work =======================
const snapshot = () => JSON.stringify({ assign: model.assign, pivots: model.pivots, fixed: model.fixed, arms: model.arms, shadow: model.shadow, keepFrame: model.keepFrame });
function change(fn) {
  undo.push(snapshot()); redo = [];
  if (undo.length > 200) undo.shift();
  fn();
  changed();
}
function restoreSnap(s) { Object.assign(model, JSON.parse(s)); changed(); }
function changed(opts = {}) {
  computeUnits();
  updateJoints();
  if (opts.fit) fitView();
  drawTree(); drawParts(); drawSelbar(); drawOverlay(); tint();
  scheduleBuild();
  saveSoon();
}
let saveTimer = 0;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ doc, model, manifest: manifestFields() })); }
    catch { setStatus('This drawing is too big to keep between visits: save it to the theatre before you close the page.', true); }
  }, 400);
}

// ======================= the layer tree =======================
function drawTree() {
  const tree = $('#pe-tree');
  const top = tree.scrollTop;
  tree.replaceChildren();
  const rows = document.createDocumentFragment();
  const row = (el, depth) => {
    const p = pe(el), a = artEl.get(p);
    const kids = GROUPS.has(el.localName) ? [...el.children].filter(isArt) : [];
    const r = document.createElement('div');
    r.className = 'pe-row' + (sel.has(p) ? ' sel' : '') + (hiddenInFile(el) ? ' hid' : '');
    r.style.paddingLeft = 4 + depth * 14 + 'px';
    r.dataset.pe = p;
    const tw = Object.assign(document.createElement('span'), { className: 'tw', textContent: kids.length ? (expanded.has(p) ? '▾' : '▸') : '' });
    const shown = eyes.has(p) ? eyes.get(p) : !hiddenInFile(el);
    const eye = Object.assign(document.createElement('span'), { className: 'eye' + (shown ? '' : ' off'), textContent: shown ? '◉' : '○', title: (shown ? 'Hide' : 'Show') + ' this layer here (the puppet is not changed)' });
    const nm = document.createElement('span');
    nm.className = 'nm';
    const n = nameOf(el);
    nm.innerHTML = n ? esc(n) : `<i>${el.localName}${kids.length ? ` (${countShapes(el)})` : ''}</i>`;
    nm.title = (n ? n + ' · ' : '') + `<${el.localName}>`;
    r.append(tw, eye, nm);
    const own = model.assign[p];
    if (own || depth === 0) {
      const role = own || effRole(p);
      const chip = Object.assign(document.createElement('span'), { className: 'chip' + (own ? '' : ' inh'), textContent: short(role), title: (own ? '' : 'From its layer: ') + longName(role) });
      chip.style.setProperty('--c', roleColor(role));
      r.appendChild(chip);
    }
    tw.onclick = (e) => { e.stopPropagation(); if (expanded.has(p)) expanded.delete(p); else expanded.add(p); drawTree(); };
    eye.onclick = (e) => { e.stopPropagation(); eyes.set(p, !shown); a.classList.toggle('pe-off', shown); a.classList.toggle('pe-on', !shown && hiddenInFile(el)); drawTree(); };
    r.onclick = (e) => { pick(p, e.shiftKey || e.metaKey || e.ctrlKey); };
    r.onpointerenter = () => { hover = p; drawOverlay(); };
    r.onpointerleave = () => { if (hover === p) { hover = null; drawOverlay(); } };
    rows.appendChild(r);
    if (kids.length && expanded.has(p)) for (const c of kids) row(c, depth + 1);
  };
  for (const c of srcRoot.children) if (isArt(c)) row(c, 0);
  tree.appendChild(rows);
  tree.scrollTop = top;
}
const countShapes = (el) => [...el.querySelectorAll('*')].filter((n) => isArt(n) && !GROUPS.has(n.localName)).length;
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const titleCase = (s) => s.replace(/\b\w/g, (m) => m.toUpperCase());
function longName(role) {
  const r = ROLE[role];
  if (!r) return role;
  const sec = r.sec.match(/^(arm|leg)-([lr])$/);
  return sec ? `${sec[2] === 'l' ? 'Left' : 'Right'} ${r.label.charAt(0).toLowerCase() + r.label.slice(1)}` : r.sec === 'mouth' ? `Mouth: ${r.label.toLowerCase()}` : r.label;
}
const short = (role) => longName(role).replace(/ \(.*\)$/, '').replace(/^Mouth: /, '👄 ');
function reveal(p) {
  for (let el = srcEl.get(p)?.parentNode; el && el !== srcRoot; el = el.parentNode) expanded.add(pe(el));
}

// ======================= selecting =======================
/** Select a layer (add: toggle it in the selection). */
function pick(p, add = false) {
  if (add) { if (sel.has(p)) sel.delete(p); else sel.add(p); }
  else { sel.clear(); sel.add(p); }
  reveal(p);
  drawTree(); drawSelbar(); drawOverlay(); drawParts();
  $(`.pe-row[data-pe="${p}"]`)?.scrollIntoView({ block: 'nearest' });
}
/** A click on the drawing: the top layer under it, or (clicked again) the next layer down inside it. */
function canvasPick(target, add) {
  const chain = [];
  for (let n = target; n && n !== artSvg; n = n.parentNode) if (n.hasAttribute?.('data-pe')) chain.unshift(n);
  const t = chain.findIndex((n) => n.localName === 'text');
  if (t >= 0) chain.length = t + 1; // a text is one piece
  if (!chain.length) { if (!add) { sel.clear(); drawTree(); drawSelbar(); drawOverlay(); drawParts(); } return; }
  const at = chain.findIndex((n) => sel.has(pe(n)));
  let n = chain[0];
  if (at >= 0) n = add ? chain[at] : chain[Math.min(at + 1, chain.length - 1)];
  else if (add && sel.size) { const d = depthOf(srcEl.get([...sel][0])); n = chain[Math.min(d, chain.length - 1)]; }
  pick(pe(n), add);
}
const depthOf = (el) => { let d = 0; for (let n = el.parentNode; n && n !== srcRoot; n = n.parentNode) d++; return d; };

function assign(role) {
  if (!sel.size) return;
  const list = [...sel];
  change(() => {
    for (const p of list) { if (role) model.assign[p] = role; else delete model.assign[p]; } // (everything in a layer without a part of its own goes with it)
  });
  toast(role ? `${list.length === 1 ? '1 layer' : list.length + ' layers'} → ${longName(role)}` : 'Back to the part of its layer');
}

function drawSelbar() {
  const bar = $('#pe-selbar');
  bar.replaceChildren();
  const what = document.createElement('span');
  what.className = 'what';
  if (!doc) return;
  if (!sel.size) { what.innerHTML = '<span class="hint" style="margin:0">Click the drawing or a layer to select it; click again to go inside a layer. ⇧ adds. Scroll to move, ⌘-scroll or pinch to zoom.</span>'; bar.appendChild(what); return; }
  const list = [...sel].map((p) => srcEl.get(p));
  const names = list.map((el) => nameOf(el) || `<${el.localName}>`);
  const roles = new Set([...sel].map((p) => model.assign[p] || ''));
  const eff = new Set([...sel].map(effRole));
  what.innerHTML = `<b>${esc(names.slice(0, 3).join(', '))}${names.length > 3 ? ` +${names.length - 3}` : ''}</b> · ` + (eff.size === 1 ? `<span style="color:${roleColor([...eff][0])}">${esc(longName([...eff][0]))}</span>${roles.has('') ? ' <span class="hint" style="margin:0">(from its layer)</span>' : ''}` : 'several parts');
  const pickRole = document.createElement('select');
  pickRole.title = 'Make it this part';
  pickRole.innerHTML = `<option value="">Make it…</option><option value="-">(the part of its layer)</option>` + Object.entries(SECTIONS).map(([k, s]) => `<optgroup label="${esc(s.label)}">${ROLES.filter((r) => r.sec === k).map((r) => `<option value="${r.id}">${esc(longName(r.id))}</option>`).join('')}</optgroup>`).join('');
  pickRole.onchange = () => { const v = pickRole.value; if (v) assign(v === '-' ? null : v); };
  const up = Object.assign(document.createElement('button'), { className: 'small', textContent: '↑ Layer around it', title: 'Select the layer it is in' });
  const parentEl = list[0].parentNode;
  up.disabled = !parentEl || parentEl === srcRoot;
  up.onclick = () => pick(pe(parentEl));
  const drop = Object.assign(document.createElement('button'), { className: 'small', textContent: 'Not used', title: 'Leave it out of the puppet (Delete)' });
  drop.onclick = () => assign('discard');
  bar.append(what, pickRole, up, drop);
}

// ======================= the parts panel =======================
function drawParts() {
  const box = $('#pe-parts');
  box.replaceChildren();
  if (!doc) { box.innerHTML = '<p class="hint">Open a drawing first.</p>'; return; }
  const partBtn = (r) => {
    const b = document.createElement('button');
    const n = (byRole.get(r.id) || []).length;
    b.className = 'pe-part' + (n ? ' has' : '') + (sel.size ? ' can' : '') + (lit === r.id ? ' lit' : '');
    b.style.setProperty('--c', roleColor(r.id));
    b.title = (r.help || '') + (sel.size ? '\nClick: give it the selected layers.' : n ? '\nClick: select its shapes.' : '');
    b.innerHTML = `<span class="lbl">${esc(r.label)}</span>` + (n ? `<span class="n">${n} layer${n > 1 ? 's' : ''}</span>` : r.need ? '<span class="st need">needed</span>' : '');
    b.onclick = () => {
      if (sel.size) return assign(r.id);
      const list = byRole.get(r.id) || [];
      sel = new Set(list.map((u) => u.pe));
      list.forEach((u) => reveal(u.pe));
      drawTree(); drawSelbar(); drawOverlay(); drawParts();
      if (list[0]) $(`.pe-row[data-pe="${list[0].pe}"]`)?.scrollIntoView({ block: 'nearest' });
    };
    b.onpointerenter = () => { lit = r.id; drawOverlay(); };
    b.onpointerleave = () => { if (lit === r.id) { lit = null; drawOverlay(); } };
    return b;
  };
  for (const [k, s] of Object.entries(SECTIONS)) {
    const h = Object.assign(document.createElement('div'), { className: 'pe-sec', textContent: s.label });
    h.style.setProperty('--c', s.c);
    box.appendChild(h);
    for (const r of ROLES.filter((x) => x.sec === k && !x.more)) box.appendChild(partBtn(r));
    const joints = JOINTS.filter((j) => (j.sec || 'body') === k && jointShown(j));
    if (joints.length) {
      const jl = document.createElement('div');
      jl.className = 'pe-joints';
      const moved = joints.filter((j) => model.fixed[j.key]);
      jl.innerHTML = `Joints: ${joints.map((j) => j.label.toLowerCase()).join(', ')}. Drag the ${k === 'body' ? '' : 'coloured '}dots on the drawing. `;
      if (moved.length) {
        const rb = Object.assign(document.createElement('button'), { className: 'small', textContent: 'Guess again', title: 'Put these joints back where the editor guesses them' });
        rb.onclick = () => change(() => moved.forEach((j) => delete model.fixed[j.key]));
        jl.appendChild(rb);
      }
      box.appendChild(jl);
    }
    if (/^arm-/.test(k)) {
      const s = k.slice(-1), d = document.createElement('details');
      d.className = 'pe-more';
      d.open = ROLES.some((r) => r.sec === k && r.more && used(r.id)) || !!(model.arms[s]?.rest || model.arms[s]?.behind || model.arms[s]?.trim);
      d.innerHTML = '<summary>More</summary>';
      for (const r of ROLES.filter((x) => x.sec === k && x.more)) d.appendChild(partBtn(r));
      const f = document.createElement('div');
      f.className = 'row';
      const fld = (key, label, title) => {
        const l = document.createElement('label');
        l.title = title;
        l.textContent = label;
        const i = document.createElement('input');
        i.value = model.arms[s]?.[key] || '';
        i.onchange = () => change(() => { model.arms[s] = { ...model.arms[s], [key]: i.value.trim() }; });
        l.appendChild(i);
        return l;
      };
      f.append(fld('rest', 'Rest pose', 'If the arm is not drawn hanging: its resting angles "upper-arm elbow-bend" (90 = straight down)'),
        fld('behind', 'Behind below', 'With a front part: it goes behind the body while the upper arm is lower than this angle'),
        fld('trim', 'Trim below', 'Its .rest-trim shapes show only while the upper arm is lower than this angle'));
      d.appendChild(f);
      box.appendChild(d);
    }
    if (k === 'other') {
      const l = document.createElement('label');
      l.className = 'check';
      l.innerHTML = `<input type="checkbox" ${model.shadow ? 'checked' : ''}> A shadow on the floor`;
      l.querySelector('input').onchange = (e) => change(() => { model.shadow = e.target.checked; });
      box.appendChild(l);
      if (doc.rigged) {
        const f = document.createElement('label');
        f.className = 'check';
        f.title = 'The drawing\'s own frame (its viewBox) sets the puppet\'s size on the stage. Untick to fit the frame to the puppet.';
        f.innerHTML = `<input type="checkbox" ${model.keepFrame ? 'checked' : ''}> Keep the drawing's frame`;
        f.querySelector('input').onchange = (e) => change(() => { model.keepFrame = e.target.checked; });
        box.appendChild(f);
      }
    }
  }
}

// ======================= the canvas =======================
function fitView() {
  const all = units.filter((u) => u.role !== 'discard').map((u) => boxes.get(u.pe)).filter(Boolean);
  let b = all.length ? [Math.min(...all.map((x) => x[0])), Math.min(...all.map((x) => x[1])), Math.max(...all.map((x) => x[2])), Math.max(...all.map((x) => x[3]))] : null;
  if (!b) b = [doc.vb[0], doc.vb[1], doc.vb[0] + doc.vb[2], doc.vb[1] + doc.vb[3]];
  const pad = Math.max(b[2] - b[0], b[3] - b[1]) * 0.06;
  view = [b[0] - pad, b[1] - pad, b[2] - b[0] + 2 * pad, b[3] - b[1] + 2 * pad];
  applyView();
}
function applyView() {
  if (!artSvg || !view) return;
  const v = view.map((x) => +x.toFixed(3)).join(' ');
  artSvg.setAttribute('viewBox', v);
  $('#pe-overlay').setAttribute('viewBox', v);
  drawOverlay();
}
/** Drawing units per screen pixel. */
function perPx() { const r = $('#pe-canvas').getBoundingClientRect(); return Math.max(view[2] / r.width, view[3] / r.height) || 1; }
function toDrawing(e) { const m = $('#pe-overlay').getScreenCTM(); return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : { x: 0, y: 0 }; }
function zoom(f, at) {
  const [x, y, w, h] = view;
  const c = at || { x: x + w / 2, y: y + h / 2 };
  view = [c.x - (c.x - x) * f, c.y - (c.y - y) * f, w * f, h * f];
  applyView();
}

function drawOverlay() {
  const ov = $('#pe-overlay');
  ov.replaceChildren();
  if (!doc || !view) return;
  const k = perPx();
  const el = (tag, attrs, parent = ov) => { const n = document.createElementNS(NS, tag); for (const [a, v] of Object.entries(attrs)) n.setAttribute(a, v); parent.appendChild(n); return n; };
  const rect = (b, attrs) => b && el('rect', { x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1], fill: 'none', 'vector-effect': 'non-scaling-stroke', ...attrs });
  // the floor
  const fy = model.pivots.rig?.[1];
  if (fy != null) el('line', { x1: view[0] - view[2], x2: view[0] + 2 * view[2], y1: fy, y2: fy, stroke: '#8a7563', 'stroke-dasharray': '6 5', 'vector-effect': 'non-scaling-stroke', opacity: '.7' });
  // the part under the pointer in the parts list
  if (lit) for (const u of byRole.get(lit) || []) rect(boxes.get(u.pe), { stroke: roleColor(lit), 'stroke-width': 2, 'stroke-dasharray': '5 3' });
  if (hover != null && !sel.has(hover)) rect(boxes.get(hover), { stroke: '#ec7c23', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' });
  for (const p of sel) rect(boxes.get(p), { stroke: '#2b6fd6', 'stroke-width': 2 });
  // bones and joints
  if (!$('#pe-show-joints').checked) return;
  const J = (key) => model.pivots[key];
  const bone = (keys, c) => { const pts = keys.map(J).filter(Boolean); if (pts.length > 1) el('polyline', { points: pts.map((p) => p.join(',')).join(' '), fill: 'none', stroke: c, 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: '.55', 'vector-effect': 'non-scaling-stroke' }); };
  for (const s of ['l', 'r']) {
    bone([`arm-${s}`, `elbow-${s}`, `wrist-${s}`], SECTIONS[`arm-${s}`].c);
    bone([`leg-${s}`, ...(used(`foot-${s}`) ? [`foot-${s}`] : [])], SECTIONS[`leg-${s}`].c);
  }
  bone(['head', 'rig'], SECTIONS.head.c);
  for (const j of JOINTS) {
    if (!jointShown(j) || !J(j.key)) continue;
    const [x, y] = J(j.key), c = SECTIONS[j.sec || (j.key === 'head' ? 'head' : 'body')].c;
    const g = el('g', { class: 'h', 'data-joint': j.key });
    const r = (j.key.startsWith('eye') || j.key.startsWith('brow') ? 5 : 7) * k;
    el('circle', { cx: x, cy: y, r: r * 1.9, fill: 'transparent' }, g);
    el('circle', { cx: x, cy: y, r, fill: model.fixed[j.key] ? c : '#fff', stroke: c, 'stroke-width': 2.5 * k }, g);
    el('line', { x1: x - r * 0.5, x2: x + r * 0.5, y1: y, y2: y, stroke: model.fixed[j.key] ? '#fff' : c, 'stroke-width': 1.5 * k }, g);
    el('line', { y1: y - r * 0.5, y2: y + r * 0.5, x1: x, x2: x, stroke: model.fixed[j.key] ? '#fff' : c, 'stroke-width': 1.5 * k }, g);
    el('title', {}, g).textContent = `${j.side ? (j.side === 'l' ? 'Left ' : 'Right ') + j.label.toLowerCase() : j.label}${j.help ? ': ' + j.help : ''}. Drag it onto the joint; double-click to guess it again.`;
    if (lit && (j.sec === ROLE[lit]?.sec)) el('text', { x: x + r * 1.6, y: y - r, fill: c, 'font-size': 11 * k, 'stroke-width': 3 * k }).textContent = j.label;
    if (drag?.key === j.key) el('text', { x: x + r * 1.6, y: y - r, fill: c, 'font-size': 12 * k, 'stroke-width': 3 * k }).textContent = (j.side ? (j.side === 'l' ? 'left ' : 'right ') : '') + j.label.toLowerCase();
  }
}
function tint() {
  const on = $('#pe-show-parts').checked;
  artSvg?.classList.toggle('tinted', on);
  for (const a of artEl.values()) a.style?.removeProperty('--tint');
  if (on) for (const u of units) artEl.get(u.pe)?.style.setProperty('--tint', u.role === 'discard' ? 'transparent' : roleColor(u.role));
}

let drag = null, press = null;
function canvasEvents() {
  const cv = $('#pe-canvas'), ov = $('#pe-overlay');
  ov.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.h');
    if (!h) return;
    e.preventDefault(); e.stopPropagation();
    const key = h.dataset.joint;
    undo.push(snapshot()); redo = [];
    drag = { key, start: toDrawing(e), from: [...model.pivots[key]], moved: false };
    // (the overlay is redrawn as it moves, so the dot under the pointer is replaced: follow the pointer on the window)
    const move = (ev) => {
      const p = toDrawing(ev);
      if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < perPx() * 2) return;
      drag.moved = true;
      model.pivots[key] = [+(drag.from[0] + p.x - drag.start.x).toFixed(2), +(drag.from[1] + p.y - drag.start.y).toFixed(2)];
      model.fixed[key] = true;
      drawOverlay();
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      const moved = drag.moved;
      drag = null;
      if (moved) changed(); else { undo.pop(); drawOverlay(); }
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  ov.addEventListener('dblclick', (e) => {
    const h = e.target.closest('.h');
    if (h) change(() => { delete model.fixed[h.dataset.joint]; });
  });
  cv.addEventListener('pointerdown', (e) => {
    if (!artSvg || e.target.closest('.h') || e.button > 1) return;
    press = { x: e.clientX, y: e.clientY, view: [...view], target: e.target, panning: e.button === 1 };
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', (e) => {
    if (drag) return;
    if (press) {
      if (!press.panning && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) press.panning = true;
      if (press.panning) { const k = perPx(); view = [press.view[0] - (e.clientX - press.x) * k, press.view[1] - (e.clientY - press.y) * k, view[2], view[3]]; applyView(); }
      return;
    }
    if (!artSvg) return;
    const t = document.elementFromPoint(e.clientX, e.clientY);
    let p = null;
    if (t && artSvg.contains(t) && t !== artSvg) {
      const chain = [];
      for (let n = t; n && n !== artSvg; n = n.parentNode) if (n.hasAttribute?.('data-pe')) chain.unshift(n);
      const at = chain.findIndex((n) => sel.has(pe(n)));
      p = chain.length ? pe(chain[at >= 0 ? Math.min(at + 1, chain.length - 1) : 0]) : null;
    }
    if (p !== hover) { hover = p; drawOverlay(); }
  });
  cv.addEventListener('pointerup', (e) => {
    if (!press) return;
    const was = press;
    press = null;
    if (!was.panning) {
      const t = document.elementFromPoint(e.clientX, e.clientY);
      canvasPick(t && artSvg.contains(t) && t !== artSvg ? t : null, e.shiftKey || e.metaKey || e.ctrlKey);
    }
  });
  cv.addEventListener('pointerleave', () => { if (hover != null) { hover = null; drawOverlay(); } });
  cv.addEventListener('wheel', (e) => {
    if (!view) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoom(Math.exp(e.deltaY * 0.01), toDrawing(e));
    else { const k = perPx(); view = [view[0] + e.deltaX * k, view[1] + e.deltaY * k, view[2], view[3]]; applyView(); }
  }, { passive: false });
  new ResizeObserver(() => drawOverlay()).observe(cv);
}

// ======================= trying it =======================
let built = null, testPuppet = null, buildTimer = 0, checkTimer = 0, lastChecked = null;
function scheduleBuild() {
  clearTimeout(buildTimer);
  buildTimer = setTimeout(() => {
    try { built = build(); } catch (e) { built = null; console.error(e); setStatus('Could not build the puppet: ' + e.message, true); return; }
    if (!$('[data-pane="try"]').hidden) mountTest();
    else testPuppet = testPuppet && (testPuppet.stale = true, testPuppet);
    clearTimeout(checkTimer);
    checkTimer = setTimeout(check, 300);
  }, 150);
}
function missing() { return ROLES.filter((r) => r.need && !used(r.id)).map((r) => longName(r.id)); }
function mountTest() {
  const host = $('#pe-test');
  testPuppet?.destroy?.();
  testPuppet = null;
  host.replaceChildren();
  const need = missing();
  if (!built || need.length) {
    host.innerHTML = `<div class="pe-none">${doc ? `To try it, it needs: ${esc(need.join(', '))}.` : 'Open a drawing first.'}</div>`;
    return;
  }
  const svg = document.importNode(new DOMParser().parseFromString(built, 'image/svg+xml').documentElement, true);
  prefixIds(svg, 't-');
  host.appendChild(svg);
  try { testPuppet = E.create(svg, { idPrefix: 't-' }); }
  catch (e) { console.error(e); host.innerHTML = `<div class="pe-none">It doesn't work yet: ${esc(e.message)}</div>`; }
}
/** Ids made unique on this page (the drawing on the canvas has the same ones). */
function prefixIds(root, p) {
  const ids = new Set();
  root.querySelectorAll('[id]').forEach((el) => { ids.add(el.id); el.id = p + el.id; });
  const fix = (v) => v.replace(/url\(#([^)]+)\)/g, (m, id) => (ids.has(id) ? `url(#${p}${id})` : m));
  for (const el of root.querySelectorAll('*')) for (const a of [...el.attributes]) {
    if ((a.name === 'href' || a.name === 'xlink:href') && a.value.startsWith('#') && ids.has(a.value.slice(1))) el.setAttribute(a.name, '#' + p + a.value.slice(1));
    else if (a.value.includes('url(#')) el.setAttribute(a.name, fix(a.value));
  }
}
function tryButtons() {
  const chips = (box, names, run) => { for (const n of names) { const b = Object.assign(document.createElement('button'), { textContent: n }); b.onclick = () => testPuppet && run(n); $(box).appendChild(b); } };
  chips('#pe-gestures', Object.keys(E.GESTURES), (n) => testPuppet.gesture(n));
  chips('#pe-faces', Object.keys(E.EXPRESSIONS), (n) => testPuppet.setExpression(n));
  chips('#pe-mouths', E.FRAMES, (n) => testPuppet.holdMouth(n, 1.2));
  $('#pe-say-go').onclick = () => testPuppet?.mime($('#pe-say').value || 'Hello!');
  $('#pe-say').onkeydown = (e) => { if (e.key === 'Enter') $('#pe-say-go').click(); };
}

// ======================= checks and saving =======================
function manifestFields() {
  return { name: $('#m-name').value.trim(), id: $('#m-id').value.trim(), about: $('#m-about').value.trim(), description: $('#m-description').value.trim(), author: $('#m-author').value.trim(), scale: +$('#m-scale').value || 1, voice: $('#m-voice').value.trim() };
}
function setManifestFields(m) {
  $('#m-name').value = m.name || ''; $('#m-id').value = m.id || slug(m.name || ''); $('#m-about').value = m.about || ''; $('#m-description').value = m.description || '';
  $('#m-author').value = m.author || ''; $('#m-scale').value = m.scale ?? 1; $('#m-voice').value = m.voice || '';
}
const slug = (s) => { let id = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 32); if (id.length < 2 || ['edgar', 'starter', 'export'].includes(id)) id = (id || 'new') + '-puppet'; return id; };
function manifest() {
  const f = manifestFields(), base = doc.manifest || {};
  return {
    ...base, format: 'edgar-puppet', formatVersion: 1, id: f.id || slug(f.name), name: f.name || 'New puppet', rig: 'cutout',
    about: f.about, description: f.description, author: f.author || undefined, version: base.version || '1.0.0',
    defaults: { ...base.defaults, scale: Math.min(3, Math.max(0.2, f.scale)), hue: base.defaults?.hue || 0, voice: { ...base.defaults?.voice, description: f.voice } },
    url: undefined, preview: undefined,
  };
}
async function check() {
  if (!built) return;
  const key = built + JSON.stringify(manifest());
  if (key === lastChecked) return;
  lastChecked = key;
  let res;
  try { res = await (await fetch('/api/puppets/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ manifest: manifest(), svg: built, from: doc.from }) })).json(); }
  catch { setStatus('The theatre\'s server is not answering: it can\'t check the puppet.', true); return; }
  if (key !== lastChecked) return;
  const list = $('#pe-checks');
  list.replaceChildren();
  const need = missing();
  const item = (t, c) => list.appendChild(Object.assign(document.createElement('li'), { className: c, textContent: t }));
  for (const n of need) item(`Needs: ${n}.`, 'bad');
  for (const p of res.problems || []) if (!need.length || !/is missing: every cutout/.test(p)) item(p, 'bad');
  for (const w of res.warnings || []) item(w, 'warn');
  const bad = need.length + (res.problems || []).filter((p) => !need.length || !/is missing: every cutout/.test(p)).length, warn = (res.warnings || []).length;
  if (!bad && !warn) item('Everything checks out.', 'ok');
  const badge = $('#pe-badge');
  badge.textContent = bad || warn || '';
  badge.className = 'pe-badge' + (bad ? '' : ' warn');
  badge.title = `${bad} problem${bad === 1 ? '' : 's'}, ${warn} note${warn === 1 ? '' : 's'}`;
  setStatus(bad ? `${bad} thing${bad > 1 ? 's' : ''} to fix before it can be saved (see Save)` : warn ? `Works · ${warn} note${warn > 1 ? 's' : ''} (see Save)` : 'Ready to save', !!bad);
}
function setStatus(t, bad = false) { const s = $('#pe-status'); s.textContent = t; s.classList.toggle('bad', bad); }

async function install(replace = false) {
  if (!built) return;
  const m = manifest();
  const r = await fetch('/api/puppets' + (replace ? '?replace=1' : ''), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ manifest: m, svg: built, from: doc.from, ...(doc.readme ? { readme: doc.readme } : {}) }) });
  const out = await r.json().catch(() => ({}));
  if (r.status === 409 && out.exists) {
    const same = doc.from === m.id;
    if (await ask(same ? `Save your changes over the installed ${out.exists.name}? Shows that use it get the new drawing.` : `${out.error} Replace it with this one? (Or change the Id to keep both.)`, { title: 'Save to the theatre', ok: 'Replace' })) return install(true);
    return;
  }
  if (!r.ok) return tell(`${out.error || 'It could not be saved.'}${out.problems?.length ? '\n\n' + out.problems.map((p) => '• ' + p).join('\n') : ''}`, 'Save to the theatre');
  doc.from = out.puppet.id;
  doc.manifest = out.puppet;
  $('#pe-file').textContent = doc.name + ` (installed as ${doc.from})`;
  saveSoon();
  try { new BroadcastChannel('edgar-puppets').postMessage({ type: 'installed', puppet: out.puppet, replaced: replace }); } catch { /* old browser */ }
  toast(`${out.puppet.name} is saved in the theatre${replace ? '' : ': add it with + Add puppet'}.`);
}
async function download(kind) {
  if (!built) return;
  const m = manifest();
  let blob;
  if (kind === 'svg') blob = new Blob([built], { type: 'image/svg+xml' });
  else {
    const r = await fetch('/api/puppets/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ manifest: m, svg: built, from: doc.from }) });
    if (!r.ok) { const e = await r.json().catch(() => ({})); return tell(`${e.error || 'It could not be packed.'}${e.problems?.length ? '\n\n' + e.problems.map((p) => '• ' + p).join('\n') : ''}`, 'Download'); }
    blob = await r.blob();
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: kind === 'svg' ? 'puppet.svg' : `${m.id}.puppet` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ======================= small pieces of UI =======================
function toast(text) {
  $('.toast')?.remove();
  const t = Object.assign(document.createElement('div'), { className: 'toast', textContent: text });
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3200);
}
function dialog(message, { title = '', ok = 'OK', cancel = 'Cancel' } = {}) {
  const d = $('#pe-dialog');
  d.querySelector('h3').textContent = title;
  d.querySelector('.pe-dialog-msg').textContent = message;
  const btns = d.querySelector('.pe-dialog-btns');
  btns.replaceChildren();
  if (cancel) btns.appendChild(Object.assign(document.createElement('button'), { value: 'cancel', textContent: cancel }));
  btns.appendChild(Object.assign(document.createElement('button'), { value: 'ok', textContent: ok, className: 'primary' }));
  d.returnValue = '';
  d.showModal();
  return new Promise((res) => d.addEventListener('close', () => res(d.returnValue === 'ok'), { once: true }));
}
const ask = (m, o) => dialog(m, o), tell = (m, title) => dialog(m, { title, cancel: null });
function menuAt(anchor, items) {
  $('.panel-menu')?.remove();
  const menu = document.createElement('ul');
  menu.className = 'panel-menu';
  for (const it of items) {
    const li = document.createElement('li');
    if (!it) { li.className = 'sep'; menu.appendChild(li); continue; }
    if (it.note) { li.className = 'note'; li.textContent = it.note; menu.appendChild(li); continue; }
    li.textContent = it.label;
    li.onclick = () => { menu.remove(); it.run(); };
    menu.appendChild(li);
  }
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = r.bottom + 4 + 'px';
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('pointerdown', off); } }), 0);
}

// ======================= opening: files, installed puppets =======================
async function openInstalled(id) {
  let list;
  try { list = await (await fetch('/api/puppets')).json(); } catch { return tell('The theatre\'s server is not answering.', 'Open a puppet'); }
  const p = list.find((x) => x.id === id);
  if (!p) return tell(`There is no installed puppet "${id}".`, 'Open a puppet');
  if (p.rig !== 'cutout') return tell(`${p.name} uses its own rig, not the cutout rig: the editor can't change it.`, 'Open a puppet');
  const svg = await (await fetch(p.url, { cache: 'no-cache' })).text();
  const readme = await fetch(`/puppets/${id}/README.md`, { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : null), () => null);
  const manifest = { ...p };
  delete manifest.url; delete manifest.preview;
  return loadSvg(svg, { name: `${p.name}'s puppet.svg`, from: id, manifest, readme });
}
async function openStarter() {
  const [svg, manifest] = await Promise.all([fetch('/docs/puppet-starter/puppet.svg').then((r) => r.text()), fetch('/docs/puppet-starter/puppet.json').then((r) => r.json())]);
  return loadSvg(svg, { name: 'Pip, the starter puppet', manifest });
}
async function openFile(file) {
  if (!/\.svg$/i.test(file.name) && file.type !== 'image/svg+xml') return tell('Open an SVG drawing (.svg). For a .puppet file, import it in the theatre, then open it here from Open a puppet.', 'Open a drawing');
  if (file.size > 10 * 1024 * 1024) return tell('That drawing is over 10 MB: too big for a puppet. Simplify it, or embed smaller pictures.', 'Open a drawing');
  return loadSvg(await file.text(), { name: file.name });
}

// ======================= start =======================
function start() {
  canvasEvents();
  tryButtons();
  const fileIn = $('#pe-file-in');
  fileIn.onchange = () => { const f = fileIn.files[0]; fileIn.value = ''; if (f) openFile(f); };
  $('#pe-open').onclick = $('#pe-open-2').onclick = () => fileIn.click();
  $('#pe-starter').onclick = openStarter;
  $('#pe-open-installed').onclick = async (e) => {
    const btn = e.currentTarget;
    let list = [];
    try { list = await (await fetch('/api/puppets')).json(); } catch { /* none */ }
    menuAt(btn, [
      ...(list.filter((p) => p.rig === 'cutout').map((p) => ({ label: `${p.name} (${p.about || p.id})`, run: () => openInstalled(p.id) }))),
      ...(list.some((p) => p.rig === 'cutout') ? [null] : []),
      { label: 'Pip, the starter puppet', run: openStarter },
    ]);
  };
  $('#pe-undo').onclick = () => { if (undo.length) { redo.push(snapshot()); restoreSnap(undo.pop()); } };
  $('#pe-redo').onclick = () => { if (redo.length) { undo.push(snapshot()); restoreSnap(redo.pop()); } };
  $('#pe-zoom-in').onclick = () => view && zoom(1 / 1.3);
  $('#pe-zoom-out').onclick = () => view && zoom(1.3);
  $('#pe-zoom-fit').onclick = () => doc && fitView();
  $('#pe-show-joints').onchange = drawOverlay;
  $('#pe-show-parts').onchange = tint;
  for (const t of $$('.pe-tab')) t.onclick = () => {
    $$('.pe-tab').forEach((x) => x.classList.toggle('active', x === t));
    $$('.pe-pane').forEach((p) => { p.hidden = p.dataset.pane !== t.dataset.tab; });
    if (t.dataset.tab === 'try' && (!testPuppet || testPuppet.stale)) mountTest();
  };
  $('#m-name').oninput = () => { if (!idTouched) $('#m-id').value = slug($('#m-name').value); saveSoon(); scheduleBuild(); };
  $('#m-id').oninput = () => { idTouched = true; saveSoon(); scheduleBuild(); };
  for (const id of ['m-about', 'm-description', 'm-author', 'm-scale', 'm-voice']) $('#' + id).oninput = () => { saveSoon(); scheduleBuild(); };
  $('#pe-install').onclick = () => install();
  $('#pe-download').onclick = () => download('puppet');
  $('#pe-download-svg').onclick = () => download('svg');
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select, dialog')) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); $(e.shiftKey ? '#pe-redo' : '#pe-undo').click(); }
    else if (e.key === 'Escape' && sel.size) { sel.clear(); drawTree(); drawSelbar(); drawOverlay(); drawParts(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size) { e.preventDefault(); assign('discard'); }
  });
  // drop a drawing anywhere
  document.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); document.body.classList.add('pe-drop'); } });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('pe-drop'); });
  document.addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('pe-drop'); const f = e.dataTransfer?.files?.[0]; if (f) openFile(f); });

  drawParts();
  const want = new URLSearchParams(location.search).get('puppet');
  if (want) history.replaceState(null, '', location.pathname); // (used once: a reload keeps the puppet in progress)
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { /* none */ }
  const resume = saved?.doc && saved.model ? loadSvg(saved.doc.src, { restore: saved.model, name: saved.doc.name, from: saved.doc.from, readme: saved.doc.readme, manifest: saved.doc.manifest }).then(() => {
    setManifestFields(saved.manifest || {});
    idTouched = !!saved.manifest?.id && saved.manifest.id !== slug(saved.manifest.name || '');
    return true;
  }) : Promise.resolve(false);
  resume.then(async (back) => {
    if (want && saved?.doc?.from !== want) await openInstalled(want); // (asks first, if there is a puppet in progress)
    else if (back) toast('Your puppet in progress is back where you left it.');
    else mountTest();
  });
}
start();
window.puppetEditor = { build: () => built, model: () => model }; // (for the console)
