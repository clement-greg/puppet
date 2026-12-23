// Speech bubbles and closed captions: the words a puppet says, on the stage while it says them.
// A show's setting (comp.captions = { on, style, names }); playback.mjs starts a caption for each line it speaks (captionLine) and
// clears them when the scene stops. A bubble follows the speaker's head every frame; a long line is shown a page at a time, turned by
// the puppet's 'cue' events (the word being spoken), so it keeps up with the voice and with silent rehearsal alike.

import { $ } from './util.mjs';
import { comp } from './state.mjs';
import { actors, stageEl } from './stage.mjs';
import { menuAt } from './lightbox.mjs';
import { save } from './shows.mjs';
import { running } from './playback.mjs';

export const CAPTION_STYLES = [
  { id: 'speech', label: 'Speech bubble' },
  { id: 'comic', label: 'Comic bubble' },
  { id: 'thought', label: 'Thought cloud' },
  { id: 'shout', label: 'Shout' },
  { id: 'whisper', label: 'Whisper' },
  { id: 'cc', label: 'Closed captions' },
];
/** The show's captions setting, filled in: { on, style, names (closed captions: the speaker's name before the words) }. */
export function captionsOf(c = comp) {
  const x = c?.captions || {};
  return { on: !!x.on, style: CAPTION_STYLES.some((s) => s.id === x.style) ? x.style : 'speech', names: x.names !== false };
}

/** A line's own caption (clip.caption): absent, the show's setting; 'none', no caption for it; or a style, a caption in that style even when the
 *  show's captions are off. The setting to play the clip with. */
export function clipCaptionCfg(clip, c = comp) {
  const cfg = captionsOf(c), own = clip?.caption;
  if (own === 'none') return { ...cfg, on: false };
  if (CAPTION_STYLES.some((s) => s.id === own)) return { ...cfg, on: true, style: own };
  return cfg;
}
/** The choices for a line's caption, for a menu or a select: [{ value ('' = the show's), label }]. */
export function clipCaptionChoices(c = comp) {
  const cfg = captionsOf(c);
  return [
    { value: '', label: `Show's setting (${cfg.on ? CAPTION_STYLES.find((s) => s.id === cfg.style).label.toLowerCase() : 'off'})` },
    { value: 'none', label: 'No caption' },
    ...CAPTION_STYLES.map((s) => ({ value: s.id, label: s.label })),
  ];
}
/** Set a line's caption: '' (the show's setting), 'none' or a style. */
export function setClipCaption(clip, v) {
  if (v && (v === 'none' || CAPTION_STYLES.some((s) => s.id === v))) clip.caption = v; else delete clip.caption;
}
/** A line's own caption, in words, for a tooltip ('' when it follows the show). */
export function clipCaptionNote(clip) {
  if (!clip?.caption) return '';
  return clip.caption === 'none' ? 'no caption' : (CAPTION_STYLES.find((s) => s.id === clip.caption)?.label || '').toLowerCase();
}

const PAGE = 110; // most characters on the stage at once: a longer line is shown a page (a sentence or a few) at a time
const INK = '#1d1a17';

// ---- the words as shown, in pages ----
/** raw: the line as the puppet is given it. Its [actions] and <markup> go; each page: { text, at (where it starts in raw: cues are raw positions) }. */
export function captionPages(raw) {
  let out = '';
  const idx = []; // where each shown character is in raw
  const re = /\[[^\]]*\]|<[^>]*>/g;
  let last = 0, m;
  const push = (s, from) => {
    for (let i = 0; i < s.length; i++) {
      const sp = /\s/.test(s[i]);
      if (sp && (!out || out.endsWith(' '))) continue;
      out += sp ? ' ' : s[i]; idx.push(from + i);
    }
  };
  while ((m = re.exec(raw))) { push(raw.slice(last, m.index), last); last = m.index + m[0].length; }
  push(raw.slice(last), last);
  out = out.replace(/ ([,.!?;:…])/g, (s, p) => '\u200b' + p); // ("Hi [wave] !": no space before the mark; same length, so idx still lines up)
  // sentences, then sentences put together into pages (a sentence too long for one is split between words, evenly)
  const pieces = [];
  for (const s of out.matchAll(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)\s*/g)) {
    const t = s[0];
    if (!t.trim()) continue;
    if (t.trim().length <= PAGE) { pieces.push({ from: s.index, text: t }); continue; }
    const n = Math.ceil(t.trim().length / PAGE), size = t.length / n;
    let from = 0;
    for (let k = 1; k <= n; k++) {
      let to = k === n ? t.length : t.lastIndexOf(' ', Math.round(size * k));
      if (to <= from) to = k === n ? t.length : t.indexOf(' ', Math.round(size * k)) + 1 || t.length;
      pieces.push({ from: s.index + from, text: t.slice(from, to) });
      from = to;
    }
  }
  const pages = [];
  for (const p of pieces) {
    const cur = pages[pages.length - 1];
    if (cur && (cur.text + p.text).trim().length <= PAGE) cur.text += p.text;
    else pages.push({ from: p.from, text: p.text });
  }
  return pages.map((p) => ({ text: p.text.replace(/\u200b/g, '').trim(), at: idx[p.from] ?? 0 })).filter((p) => p.text);
}

// ---- the layer on the stage ----
let layer = null, ccBox = null;
function getLayer() {
  if (!layer?.isConnected) {
    layer = Object.assign(document.createElement('div'), { className: 'captions' });
    layer.setAttribute('aria-live', 'polite');
    ccBox = Object.assign(document.createElement('div'), { className: 'cap-cc' });
    layer.appendChild(ccBox);
    stageEl.appendChild(layer);
  }
  return layer;
}

const lines = new Set(); // the captions on the stage: { actor, style, el, text, pages, page, born, ended, off, gone }
let born = 0;

/**
 * A line starts: its caption goes up (when the show's captions are on). Returns { end() } (the line is over: the caption stays a moment, then goes),
 * or null. opts.cfg: a setting to use instead of the show's (the menu's preview).
 */
export function captionLine(actor, raw, { cfg = captionsOf(), now = false } = {}) {
  if (!cfg.on) return null;
  const pages = captionPages(raw);
  if (!pages.length) return null; // (only actions: nothing said)
  for (const l of [...lines]) if (l.actor === actor) drop(l); // its line before, still up
  const L = getLayer();
  const cc = cfg.style === 'cc' || !actor || actor.voiceOnly; // (a narrator has no head for a bubble to point at)
  const l = { actor, style: cfg.style, cc, pages, page: -1, born: ++born, ended: false, key: '', shown: false };
  if (cc) {
    l.el = Object.assign(document.createElement('div'), { className: 'cap-cc-line' });
    const span = Object.assign(document.createElement('span'), { className: 'cap-cc-text' });
    if (cfg.names && actor) {
      const who = Object.assign(document.createElement('b'), { className: 'cap-who', textContent: actor.cast.name + ': ' });
      who.style.color = `hsl(${(48 + (actor.cast.hue || 0)) % 360} 95% 66%)`;
      span.appendChild(who);
    }
    l.text = span.appendChild(document.createElement('span'));
    l.el.appendChild(span);
    ccBox.appendChild(l.el);
  } else {
    l.el = Object.assign(document.createElement('div'), { className: `cap-bubble cap-${cfg.style}` });
    l.el.innerHTML = '<div class="cap-pop"><svg class="cap-shape" xmlns="http://www.w3.org/2000/svg"></svg><div class="cap-text"></div></div>';
    l.svg = l.el.querySelector('svg'); l.text = l.el.querySelector('.cap-text');
    l.el.style.visibility = 'hidden';
    L.appendChild(l.el);
  }
  setPage(l, 0);
  lines.add(l);
  // up when the puppet starts saying it (a voice can take a moment to come), or soon anyway
  const show = () => { if (l.shown || l.gone) return; l.shown = true; l.el.classList.add('in'); kick(); };
  const offs = [];
  if (actor) {
    offs.push(actor.puppet.on('start', show));
    offs.push(actor.puppet.on('cue', ({ pos }) => {
      show();
      let k = 0;
      while (k + 1 < l.pages.length && l.pages[k + 1].at <= pos) k++;
      if (k > l.page) setPage(l, k);
    }));
  }
  l.off = () => offs.forEach((f) => f());
  l.wait = setTimeout(show, actor && !now ? 1500 : 0);
  kick();
  return {
    end() {
      if (l.gone || l.ended) return;
      l.ended = true; l.off();
      if (!l.shown) return drop(l); // (stopped before it was said)
      if (l.page < l.pages.length - 1) setPage(l, l.pages.length - 1);
      l.hold = setTimeout(() => drop(l), l.cc ? 1400 : 700);
      trimCc();
    },
  };
}
function setPage(l, k) {
  l.page = k;
  l.text.textContent = l.pages[k].text;
}
function drop(l, now = false) {
  if (l.gone) return;
  l.gone = true; l.off?.(); clearTimeout(l.wait); clearTimeout(l.hold);
  lines.delete(l);
  if (now || !l.shown) { l.el.remove(); return; }
  l.el.classList.add('out');
  setTimeout(() => l.el.remove(), 260);
}
/** Closed captions: two lines on the screen at most (the oldest finished ones go first). */
function trimCc() {
  const cc = [...lines].filter((l) => l.cc).sort((a, b) => a.born - b.born);
  while (cc.length > 2) { const x = cc.find((l) => l.ended) || cc[0]; cc.splice(cc.indexOf(x), 1); drop(x); }
}
/** Every caption goes, at once (the scene stopped). */
export function clearCaptions() {
  for (const l of [...lines]) drop(l, true);
}

/** A sample of a style, said by the first puppet on the stage (the Captions menu, when nothing is playing). */
export function demoCaptions(cfg) {
  const a = [...actors.values()].find((x) => x.here && !x.hidden);
  if (!a && cfg.style !== 'cc') return;
  const words = { thought: 'Hmm… I wonder what happens next.', shout: 'Look out!', whisper: 'Psst… keep this between us.' }[cfg.style] || 'This is how my lines will look.';
  const h = captionLine(a || null, words, { cfg: { ...cfg, on: true }, now: true });
  if (h) setTimeout(() => h.end(), 2800);
}

// ---- following the speakers ----
let raf = 0;
const kick = () => { raf ||= requestAnimationFrame(layout); };
function layout() {
  raf = 0;
  if (!lines.size) return;
  const L = getLayer(), sr = stageEl.getBoundingClientRect(), SW = sr.width, SH = sr.height;
  if (!SW) { raf = requestAnimationFrame(layout); return; }
  const fpx = Math.max(11, SW * 0.021);
  L.style.setProperty('--cap-font', fpx.toFixed(1) + 'px');
  L.style.setProperty('--cc-font', Math.max(12, SW * 0.027).toFixed(1) + 'px');
  const placed = [];
  for (const l of [...lines].filter((x) => !x.cc && x.shown).sort((a, b) => a.born - b.born)) placeBubble(l, sr, fpx, placed);
  raf = requestAnimationFrame(layout);
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** The shape's reach beyond the text's box, each side (the ellipse styles are wider than the words). */
function reach(style, w, h, f) {
  switch (style) {
    case 'comic': return { x: w * 0.09 + f * 0.15, y: h * 0.18 + f * 0.15 };
    case 'thought': return { x: w * 0.08 + f * 0.6, y: h * 0.16 + f * 0.6 };
    case 'shout': return { x: w * 0.12 + f * 0.1, y: h * 0.24 + f * 0.1 };
    default: return { x: 0, y: 0 };
  }
}
function placeBubble(l, sr, f, placed) {
  const a = l.actor, el = l.el;
  l.head ||= a.svg.getElementById(`p${a.cast.id}-head`) || a.svg.getElementById(`p${a.cast.id}-face`) || a.svg;
  const hr = l.head.getBoundingClientRect();
  const seen = a.here !== false && !a.hidden && hr.width > 0 && getComputedStyle(a.wrap).opacity !== '0';
  el.style.visibility = seen ? '' : 'hidden';
  if (!seen) return;
  const SW = sr.width, SH = sr.height, m = Math.max(4, SW * 0.012);
  const w = el.offsetWidth, h = el.offsetHeight, ex = reach(l.style, w, h, f);
  const hx0 = hr.left - sr.left, hx1 = hr.right - sr.left, hy0 = hr.top - sr.top, hy1 = hr.bottom - sr.top, ax = (hx0 + hx1) / 2;
  const tail = f * (l.style === 'thought' ? 2.4 : 1.7), gap = f * 0.25;
  const minL = m + ex.x, maxL = SW - m - w - ex.x, minT = m + ex.y, maxT = SH - m - h - ex.y;
  let left, top, tipX, tipY;
  if (hy0 - gap - tail - ex.y - h >= minT) { // above the head, leaning toward the middle of the stage
    left = clamp(ax + (SW / 2 - ax) * 0.3 - w / 2, minL, maxL);
    top = hy0 - gap - tail - ex.y - h;
    tipX = ax; tipY = hy0 - gap;
  } else { // no room above (a tall puppet): beside the head, on the side toward the middle (or the side there is room on)
    const R = hx1 + gap + tail + ex.x, Lf = hx0 - gap - tail - ex.x - w;
    const right = ax < SW / 2 ? R <= maxL || Lf < minL : !(Lf >= minL) && R <= maxL;
    left = clamp(right ? R : Lf, minL, maxL);
    top = clamp(hy0 - h * 0.25, minT, maxT);
    tipX = right ? hx1 - (hx1 - hx0) * 0.08 : hx0 + (hx1 - hx0) * 0.08; tipY = hy0 + (hy1 - hy0) * 0.45;
  }
  for (const p of placed) { // (two talking at once: not on top of each other)
    if (left - ex.x < p.r && left + w + ex.x > p.l && top - ex.y < p.b && top + h + ex.y > p.t) {
      top = p.t - h - ex.y - 6;
      if (top < minT) top = p.b + ex.y + 6;
    }
  }
  top = Math.min(top, maxT);
  placed.push({ l: left - ex.x, r: left + w + ex.x, t: top - ex.y, b: top + h + ex.y });
  el.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
  const tx = tipX - left, ty = tipY - top;
  const key = `${w}|${h}|${tx.toFixed(0)}|${ty.toFixed(0)}`;
  if (key === l.key) return;
  l.key = key;
  l.el.firstChild.style.transformOrigin = `${clamp(tx, 0, w).toFixed(0)}px ${clamp(ty, 0, h).toFixed(0)}px`;
  l.svg.innerHTML = shapeSvg(l.style, w, h, tx, ty, f, l.born);
}

// ---- the shapes ----
const P = (n) => n.toFixed(1);
function roundRect(w, h, r) {
  return `M${P(r)} 0H${P(w - r)}A${P(r)} ${P(r)} 0 0 1 ${P(w)} ${P(r)}V${P(h - r)}A${P(r)} ${P(r)} 0 0 1 ${P(w - r)} ${P(h)}H${P(r)}A${P(r)} ${P(r)} 0 0 1 0 ${P(h - r)}V${P(r)}A${P(r)} ${P(r)} 0 0 1 ${P(r)} 0Z`;
}
const circle = (x, y, r) => `M${P(x - r)} ${P(y)}a${P(r)} ${P(r)} 0 1 0 ${P(2 * r)} 0a${P(r)} ${P(r)} 0 1 0 ${P(-2 * r)} 0Z`;
/** Where a tail leaves a rounded box for a tip at tx, ty: { x, y, ux, uy (along the edge) }, on the side the tip is furthest out of; null when the tip is (nearly) inside. */
function boxBase(w, h, r, bw, tx, ty, f, inset) {
  const out = [[ty - h, 'b'], [-ty, 't'], [tx - w, 'r'], [-tx, 'l']].sort((p, q) => q[0] - p[0])[0];
  if (out[0] < f * 0.4) return null;
  const along = (v, len) => (len - 2 * r > bw ? clamp(v, r + bw / 2, len - r - bw / 2) : len / 2);
  switch (out[1]) {
    case 'b': return { x: along(tx, w), y: h - inset, ux: 1, uy: 0 };
    case 't': return { x: along(tx, w), y: inset, ux: 1, uy: 0 };
    case 'r': return { x: w - inset, y: along(ty, h), ux: 0, uy: 1 };
    default: return { x: inset, y: along(ty, h), ux: 0, uy: 1 };
  }
}
/** Where a tail leaves an ellipse (centre cx, cy, radii rx, ry), toward the tip; null when the tip is (nearly) inside. */
function ellipseBase(cx, cy, rx, ry, tx, ty, f, k = 0.94) {
  const th = Math.atan2((ty - cy) / ry, (tx - cx) / rx);
  const x = cx + rx * k * Math.cos(th), y = cy + ry * k * Math.sin(th);
  if (((tx - cx) / rx) ** 2 + ((ty - cy) / ry) ** 2 < 1 || Math.hypot(tx - x, ty - y) < f * 0.6) return null;
  const ux = -rx * Math.sin(th), uy = ry * Math.cos(th), n = Math.hypot(ux, uy) || 1;
  return { x, y, ux: ux / n, uy: uy / n };
}
/** A curved wedge from a base (centre b, along b.ux, b.uy, bw wide) to the tip. */
function wedge(b, bw, tx, ty) {
  const mx = (b.x + tx) / 2, my = (b.y + ty) / 2, s = bw / 2;
  return `M${P(b.x - b.ux * s)} ${P(b.y - b.uy * s)}Q${P(mx - b.ux * bw * 0.15)} ${P(my - b.uy * bw * 0.15)} ${P(tx)} ${P(ty)}Q${P(mx + b.ux * bw * 0.2)} ${P(my + b.uy * bw * 0.2)} ${P(b.x + b.ux * s)} ${P(b.y + b.uy * s)}Z`;
}
function seeded(n) { let s = n * 9301 + 49297; return () => ((s = (s * 9301 + 49297) % 233280) / 233280); }

function shapeSvg(style, w, h, tx, ty, f, seed) {
  const cx = w / 2, cy = h / 2;
  let body = '', tailD = '', sw = Math.max(1.5, f * 0.1), dash = '';
  if (style === 'speech' || style === 'whisper') {
    const r = Math.min(h / 2, f * 0.9), bw = Math.min(f * 1.3, w * 0.3, h * 0.6);
    body = roundRect(w, h, r);
    const b = boxBase(w, h, r, bw, tx, ty, f, sw);
    if (b) tailD = wedge(b, bw, tx, ty);
    if (style === 'whisper') dash = ` stroke-dasharray="${P(f * 0.35)} ${P(f * 0.3)}"`;
  } else if (style === 'comic') {
    sw = Math.max(2, f * 0.16);
    const rx = w / 2 + w * 0.09, ry = h / 2 + h * 0.18;
    body = `M${P(cx - rx)} ${P(cy)}A${P(rx)} ${P(ry)} 0 1 0 ${P(cx + rx)} ${P(cy)}A${P(rx)} ${P(ry)} 0 1 0 ${P(cx - rx)} ${P(cy)}Z`;
    const b = ellipseBase(cx, cy, rx, ry, tx, ty, f);
    if (b) tailD = wedge(b, Math.min(f * 1.6, w * 0.3), tx, ty);
  } else if (style === 'thought') {
    const rx = w / 2 + w * 0.08, ry = h / 2 + h * 0.16;
    const per = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
    const n = Math.max(7, Math.round(per / (f * 2.1)));
    const pt = (i) => { const t = (i / n) * 2 * Math.PI - Math.PI / 2; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]; };
    let [x0, y0] = pt(0);
    body = `M${P(x0)} ${P(y0)}`;
    for (let i = 1; i <= n; i++) { const [x, y] = pt(i); const r = Math.hypot(x - x0, y - y0) * 0.6; body += `A${P(r)} ${P(r)} 0 0 1 ${P(x)} ${P(y)}`; x0 = x; y0 = y; }
    body += 'Z';
    const b = ellipseBase(cx, cy, rx, ry, tx, ty, f, 1.12);
    if (b) tailD = [[0.15, 0.5], [0.5, 0.34], [0.85, 0.2]].map(([k, r]) => circle(b.x + (tx - b.x) * k, b.y + (ty - b.y) * k, f * r)).join('');
  } else if (style === 'shout') {
    sw = Math.max(2, f * 0.13);
    const rx = w / 2 + w * 0.12, ry = h / 2 + h * 0.24, rnd = seeded(seed);
    const per = Math.PI * (rx + ry), n = Math.max(14, Math.round(per / (f * 0.9))) & ~1;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * 2 * Math.PI, k = i % 2 ? 0.86 - rnd() * 0.04 : 1 + rnd() * 0.08;
      pts.push(`${P(cx + rx * k * Math.cos(t))} ${P(cy + ry * k * Math.sin(t))}`);
    }
    body = 'M' + pts.join('L') + 'Z';
    const b = ellipseBase(cx, cy, rx, ry, tx, ty, f, 0.8);
    if (b) { // a zigzag, like a bolt
      const bw = Math.min(f * 1.4, w * 0.3), mx = (b.x + tx) / 2, my = (b.y + ty) / 2;
      const d = Math.hypot(tx - b.x, ty - b.y) || 1, dx = (tx - b.x) / d, dy = (ty - b.y) / d;
      const at = (s, back) => `${P(mx + b.ux * bw * s - dx * f * back)} ${P(my + b.uy * bw * s - dy * f * back)}`;
      tailD = `M${P(b.x - b.ux * bw / 2)} ${P(b.y - b.uy * bw / 2)}L${at(0.25, 0.1)}L${P(tx)} ${P(ty)}L${at(0.55, 0.35)}L${P(b.x + b.ux * bw / 2)} ${P(b.y + b.uy * bw / 2)}Z`;
    }
  }
  // the outline: drawn twice as thick under the white, so the body and the tail are one shape
  const parts = [body, tailD].filter(Boolean).map((d) => `<path d="${d}"/>`).join('');
  return `<g fill="none" stroke="${INK}" stroke-width="${P(sw * 2)}" stroke-linejoin="round"${dash}>${parts}</g><g fill="#fff">${parts}</g>`;
}

// ---- the toolbar's Captions menu: on or off, the style, speaker names ----
/** The button shows whether the open show has captions on. */
export function syncCaptionsButton() {
  const b = $('#tb-captions');
  if (!b) return;
  const cfg = captionsOf();
  b.classList.toggle('on', cfg.on);
  b.title = cfg.on
    ? `Captions on: ${CAPTION_STYLES.find((s) => s.id === cfg.style).label.toLowerCase()}. Click to change the style or turn them off`
    : 'Captions: show what the puppets say as speech bubbles or closed captions while the show plays';
}
function setCaptions(change, demo = false) {
  if (!comp) return;
  const cfg = { ...captionsOf(), ...change };
  comp.captions = { on: cfg.on, style: cfg.style, ...(cfg.names ? {} : { names: false }) };
  save();
  syncCaptionsButton();
  if (!cfg.on) clearCaptions();
  else if (demo && !running) demoCaptions(cfg);
}
export function setupCaptions() {
  syncCaptionsButton();
  $('#tb-captions').onclick = (e) => {
    if (!comp) return;
    const cfg = captionsOf(), tick = (on) => (on ? '✓ ' : '\u2003');
    menuAt(e.currentTarget, [
      { label: tick(cfg.on) + 'Show captions', run: () => setCaptions({ on: !cfg.on }, !cfg.on) },
      null,
      { note: 'Style' },
      ...CAPTION_STYLES.map((s) => ({ label: tick(cfg.on && cfg.style === s.id) + s.label, current: cfg.on && cfg.style === s.id, run: () => setCaptions({ on: true, style: s.id }, true) })),
      null,
      { label: tick(cfg.names) + 'Speaker names (closed captions)', run: () => setCaptions({ names: !cfg.names }, cfg.on && cfg.style === 'cc') },
    ]);
  };
}
