// Text effects on the stage and in the panels: a text split into lines, words and letters, each drawn as its effects have it at a time, and the
// controls for them. What the effects are, and what they do, is in shared/text-effects.mjs.

import { TEXT_BY, TEXT_FX, TEXT_GROUPS, TEXT_LIM, TEXT_ORDER, MAX_TEXT_FX, cleanTextFx, endless, hasTextFx, newTextFx, pieceLook, piecesAt, runAt, textFxEnd } from '../shared/text-effects.mjs';
import { $, colour } from './util.mjs';
import { clampR, mixColour } from './animation.mjs';
import { artAt, artEls, drawMade } from './art.mjs';
import { running } from './playback.mjs';
import { canEdit, layerName, playT, tl } from './timeline.mjs';
import { selectLayer } from './timeline-select.mjs';
import { drawArtSel } from './svg-filters.mjs';
import { saveSoon, showLayerNow } from './property-edit.mjs';
import { renderArtProps } from './svg-import.mjs';
import { fxControl } from './stage-looks.mjs';
import { toast } from './scenes-panel.mjs';
import { remember, settings } from './store.mjs';
import { openEffectExplorer } from './effect-explorer.mjs';
import { textFxDropTarget } from './effects-panel.mjs';

// ---- drawing ----
const JOINED = /[\u0590-\u0dff]/; // (scripts whose letters join or combine: a word stays whole)
const segments = (w) => (Intl.Segmenter ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(w)].map((x) => x.segment) : [...w]);
const make = (tag, cls, into) => into.appendChild(Object.assign(document.createElement(tag), { className: cls }));
/** Split a text into pieces: the whole of it, its lines, words and letters, one inside the other, so each kind can move on its own.
 *  shown: how many characters show (Reveal); the rest are there unseen, so the box keeps its size. */
export function buildTextFx(el, t, p, shown = Infinity) {
  const words = p.text || ' ', whole = JOINED.test(words), split = !whole && (shown < Infinity || p.tfx.some((x) => x.by === 'char')), glyphs = p.tfx.some((x) => /^decode/.test(x.type));
  const sets = { all: [], line: [], word: [], char: [] };
  let n = 0; // (characters so far)
  t.replaceChildren();
  t.style.direction = /[\u0590-\u08ff]/.test(words) ? 'rtl' : '';
  const all = make('div', 'tf-all', t);
  sets.all.push({ el: all, i: 0, mid: 0 });
  const lines = words.split('\n');
  if (lines.length > 1 && !lines[lines.length - 1]) lines.pop(); // (a line break at the very end draws nothing)
  for (const line of lines) {
    const row = make('div', 'tf-line', all), inLine = [];
    if (line.trim()) sets.line.push({ el: row });
    let pos = 0; // (letters so far in this line, for how far each is from its middle)
    for (const part of line.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s/.test(part)) { row.append(part); n += [...part].length; pos += part.length; continue; }
      const w = make('span', 'tf-word', row);
      sets.word.push({ el: w });
      if (!split) { w.textContent = part; w.classList.toggle('st-rest', n >= shown); n += [...part].length; continue; }
      for (const g of segments(part)) {
        const c = make('span', 'tf-char', w), o = { el: c, pos: pos++ };
        if (glyphs) { o.own = make('span', '', c); o.own.textContent = g; } else c.textContent = g;
        c.classList.toggle('st-rest', n >= shown);
        n += [...g].length;
        inLine.push(o); sets.char.push(o);
      }
    }
    if (!line) row.appendChild(document.createElement('br'));
    for (const o of inLine) o.mid = o.pos - (pos - 1) / 2;
  }
  if (!split) sets.char = sets.word; // (letters that can't be taken apart: by the word)
  for (const s of Object.values(sets)) s.forEach((o, i) => { o.i = i; });
  el._tfx = { sets, caret: null, frame: '' };
}
const num = (v, dp = 3) => +v.toFixed(dp);
/** Draw a split text as its effects have it now. p.tfxAt = { t: seconds since it came in, held: how long the scene has stood still since, live: playing (not being edited) }. */
export function frameTextFx(el, p) {
  const f = el._tfx, t = el.firstChild;
  if (!f) return;
  const { t: at, held = 0, live } = p.tfxAt, looks = new Map(); // piece → what its effects make of it
  let gone = false, caret = null;
  for (const x of p.tfx) {
    const r = runAt(x, at + (endless(x) ? held : 0)), set = f.sets[x.by], us = piecesAt(x, set.length, r.e, `${x.type}${r.run}`), smooth = endless(x) && x.gap === 0;
    let seen = false;
    set.forEach((o, i) => {
      const k = pieceLook(x, us[i], { i, mid: o.mid, e: r.e, run: r.run, smooth });
      if (!k || (k.op ?? 1) > 0.02) seen = true;
      if (!k) return;
      if (k.caret && r.on) caret = o;
      const m = looks.get(o);
      if (!m) { looks.set(o, { ...k }); return; }
      for (const n of ['x', 'y', 'rot', 'blur']) if (k[n]) m[n] = (m[n] || 0) + k[n];
      for (const n of ['sx', 'sy', 'op']) if (k[n] !== undefined) m[n] = (m[n] ?? 1) * k[n];
      for (const n of ['glow', 'glowColor', 'color', 'mix', 'bg', 'bgOp', 'glyph']) if (k[n] !== undefined) m[n] = k[n];
    });
    if (!seen && TEXT_FX[x.type].group !== 'loop') gone = true;
  }
  // in the editor a text that isn't there yet, or has gone, stays faintly, so it can still be seen and picked (as with a transition)
  const ghost = gone && !live;
  t.style.opacity = ghost ? '0.2' : '';
  const base = colour(p.color, '#ffffff'), align = p.align === 'left' ? '0' : p.align === 'right' ? '100%' : '50%', marks = [];
  for (const [by, set] of Object.entries(f.sets)) {
    if (by === 'char' && set === f.sets.word) continue;
    set.forEach((o) => {
      const k = ghost ? null : looks.get(o), s = o.el.style;
      const css = k ? {
        transform: [k.x || k.y ? `translate(${num(k.x || 0)}em, ${num(k.y || 0)}em)` : '', k.rot ? `rotate(${num(k.rot, 2)}deg)` : '', (k.sx ?? 1) !== 1 || (k.sy ?? 1) !== 1 ? `scale(${num(k.sx ?? 1)}, ${num(k.sy ?? 1)})` : ''].filter(Boolean).join(' '),
        opacity: k.op === undefined || k.op >= 1 ? '' : String(num(Math.max(0, k.op))),
        filter: [k.blur > 0.003 ? `blur(${num(k.blur)}em)` : '', k.glow > 0.003 ? `drop-shadow(0 0 ${num(k.glow / 2)}em ${k.glowColor}) drop-shadow(0 0 ${num(k.glow)}em ${k.glowColor})` : ''].filter(Boolean).join(' '),
        color: k.mix > 0.003 ? mixColour(base, k.color, Math.min(1, k.mix)) : '',
        backgroundColor: k.bgOp > 0.003 ? k.bg + Math.round(255 * k.bgOp).toString(16).padStart(2, '0') : '',
        transformOrigin: by === 'line' || by === 'all' ? `${align} 50%` : '',
      } : null;
      const key = css ? Object.values(css).join('|') : '';
      if (o.css !== key) { o.css = key; Object.assign(s, css || { transform: '', opacity: '', filter: '', color: '', backgroundColor: '', transformOrigin: '' }); }
      marks.push(key);
      if (o.own && o.glyph !== k?.glyph) { // (Decode: another character over the letter's own place)
        o.glyph = k?.glyph;
        o.own.style.visibility = o.glyph ? 'hidden' : '';
        if (o.glyph) (o.over ||= make('i', 'tf-glyph', o.el)).textContent = o.glyph; else { o.over?.remove(); o.over = null; }
      }
      if (o.own) marks.push(o.glyph);
    });
  }
  const host = ghost ? null : caret?.el;
  if (host) { if (f.caret?.parentNode !== host) host.appendChild(f.caret ||= Object.assign(document.createElement('i'), { className: 'tf-caret' })); } else f.caret?.remove();
  f.frame = `${ghost}|${host ? caret.i : ''}|${marks.join()}`; // (for a mask made of these letters: editor/masks.mjs)
}

// ---- trying one out in the editor ----
let previewing = null;
/** Play a text's effects once on the stage (of one that repeats: two rounds), without moving the playhead. */
export function previewTextFx(L, x = null) {
  const p = L.art, el = artEls.get(p.id);
  if (running || !el || !hasTextFx(p)) return;
  const list = x ? [x] : p.tfx, from = x ? x.delay : 0, end = Math.min(20, Math.max(...list.map((q) => textFxEnd({ ...q, repeat: q.repeat === 1 ? 1 : 2 }))) - from + 0.5), t0 = performance.now(), my = (previewing = {});
  const step = () => {
    if (previewing !== my) return;
    const s = (performance.now() - t0) / 1000;
    if (running || !el.isConnected || !hasTextFx(p)) { previewing = null; return; }
    if (s >= end) { previewing = null; showLayerNow(L); return; }
    const v = artAt(p, playT());
    drawMade(el, { ...p, ...v.look, tfxAt: { t: from + s, held: 0, live: true }, _w: v.w });
    requestAnimationFrame(step);
  };
  step();
}

// ---- putting one on ----
const changed = (L) => { showLayerNow(L); drawArtSel(); saveSoon(); };
/** Text effect type on text layer L, with settings of its own (default: its usual ones); L selected, so its settings show. */
export function addTextFx(L, type, vals = null) {
  if (L?.art?.type !== 'text') { toast(L ? `${layerName(L)} isn't a text: text effects go on text only.` : 'Select a text first, or drag the effect onto one.'); return false; }
  if (!canEdit(L)) { toast(`${layerName(L)} is locked.`); return false; }
  const p = L.art, list = p.tfx || [];
  if (list.length >= MAX_TEXT_FX) { toast(`A text can have ${MAX_TEXT_FX} text effects at most.`); return false; }
  const x = { ...newTextFx(type), ...(vals || {}) }, g = TEXT_FX[type].group;
  if (!vals?.delay) { // (after the text has come in; one that takes it away, as it goes or a moment later)
    const come = Math.max(0, ...list.filter((q) => TEXT_FX[q.type].group === 'in').map((q) => q.delay + q.dur));
    if (g === 'loop') x.delay = +come.toFixed(2);
    else if (g === 'out') x.delay = +clampR(p.out > 0 ? p.out - Math.max(0, +p.in || 0) - x.dur : come + 2, TEXT_LIM.delay).toFixed(2);
  }
  p.tfx = [...list, x];
  cleanTextFx(p);
  if (tl.sel !== L.key) selectLayer(L.key);
  settings.tfxOpen = true;
  changed(L); renderArtProps();
  toast(`${TEXT_FX[type].label}: on ${layerName(L)}`);
  previewTextFx(L, p.tfx[p.tfx.length - 1]);
  return true;
}

// ---- its settings ----
/** A row with a list to pick from, like fxControl's sliders. */
function pick(label, list, value, help, onInput) {
  const row = Object.assign(document.createElement('label'), { className: 'fxx-ctl', title: help }), sel = Object.assign(document.createElement('select'), { className: 'tfx-pick' });
  for (const [k, l] of list) sel.add(new Option(l, k));
  sel.value = value;
  sel.onchange = () => onInput(sel.value);
  row.append(Object.assign(document.createElement('span'), { textContent: label }), sel);
  return row;
}
/** The settings of text effect x, in box: onInput() after each change. In two parts: how it moves, and when (how often, and the intermission between). */
export function textFxControls(box, x, onInput, { delay = true } = {}) {
  const def = TEXT_FX[x.type], num = (k, label, unit, step, help, lim = TEXT_LIM[k]) => fxControl({ label, lim, step, unit, help }, x[k], (v) => { x[k] = v; onInput(); });
  const again = () => { box.replaceChildren(); textFxControls(box, x, onInput, { delay }); };
  box.append(
    pick('Moves by', TEXT_BY, x.by, 'What moves as one piece: each letter, each word, each line (where you pressed Enter), or all of it', (v) => { x.by = v; again(); onInput(); }),
  );
  if (x.by !== 'all') box.append(
    pick('Order', TEXT_ORDER, x.order, 'Which piece goes first', (v) => { x.order = v; onInput(); }),
    num('spread', 'One by one', '%', 5, '0: all the pieces together. 100: each starts as the one before it ends'),
  );
  if (def.amount) box.append(num('amount', 'Strength', '%', 5, 'How far it goes: 100 is as made'));
  if (def.color) box.append(fxControl({ label: 'Colour', type: 'color' }, x.color, (v) => { x.color = v; onInput(); }));
  const wide = (k, hi) => [TEXT_LIM[k][0], Math.max(hi, Math.ceil(x[k]))]; // (short enough for a slider to be easy to set, unless it is longer already)
  box.append(num('dur', 'Takes', 's', 0.1, 'How long one run takes, from the first piece to the last', wide('dur', 10)));
  if (delay) box.append(num('delay', 'Starts after', 's', 0.1, 'How long after the text comes in it starts the first time', wide('delay', 30)));
  const mode = x.repeat === 0 ? 'ever' : x.repeat === 1 ? 'once' : 'times';
  box.append(pick('Repeats', [['once', 'No, once only'], ['times', 'A number of times'], ['ever', 'Over and over']], mode, 'Over and over also goes on while the scene waits at a click stop, and after its end', (v) => { x.repeat = v === 'ever' ? 0 : v === 'once' ? 1 : 3; again(); onInput(); }));
  if (mode === 'once') return;
  if (mode === 'times') box.append(num('repeat', 'Times', '×', 1, 'How many times it runs in all', [2, 99]));
  box.append(num('gap', 'Intermission', 's', 0.1, 'How long the text rests between one run and the next', wide('gap', 20)));
  if (def.group !== 'loop') {
    const row = Object.assign(document.createElement('label'), { className: 'check tfx-back', title: def.group === 'in' ? 'After the intermission the text goes out the way it came, then comes in again. Off: it is gone at once, and comes in again' : 'After the intermission the text comes back the way it went, then goes again. Off: it is back at once' });
    const c = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !!x.back });
    c.onchange = () => { if (c.checked) x.back = true; else delete x.back; onInput(); };
    row.append(c, def.group === 'in' ? ' Goes out the same way before each repeat' : ' Comes back the same way before each repeat');
    box.append(row);
  }
}
/** A text's effects, in the Properties panel. */
export function textFxBox(L) {
  const p = L.art, det = document.createElement('details');
  det.className = 'props-box fx-box tfx-box'; det.open = settings.tfxOpen !== false;
  det.innerHTML = `<summary title="Effects that move the letters, words or lines one after another, once or over and over">Text effects</summary><div class="tfx-list"></div>
    <div class="fx-foot"><button type="button" class="small tfx-add" title="See every text effect on these words, live, and add one">✨ Add…</button><button type="button" class="small tfx-play" title="Play them on the stage">▶ Preview</button></div>`;
  const list = $('.tfx-list', det), all = p.tfx || [];
  if (!all.length) list.innerHTML = '<p class="hint fx-none">None yet. Add one here, or drag one from the Effects panel onto the text.</p>';
  for (const x of all) {
    const head = make('div', 'fx-head', list), ctls = make('div', 'fxx-ctls', list);
    head.innerHTML = '<b></b><span class="spacer"></span><button type="button" class="pk-reset tfx-one" title="Play this one on the stage">▶</button><button type="button" class="pk-reset fx-x" title="Take this effect off">✕</button>';
    $('b', head).textContent = TEXT_FX[x.type].label;
    head.title = TEXT_FX[x.type].help;
    $('.tfx-one', head).onclick = () => previewTextFx(L, x);
    $('.fx-x', head).onclick = () => { if (!canEdit(L)) return; p.tfx = p.tfx.filter((q) => q !== x); cleanTextFx(p); changed(L); renderArtProps(); };
    textFxControls(ctls, x, () => { if (canEdit(L)) changed(L); });
  }
  $('.tfx-add', det).onclick = () => openEffectExplorer({ L, tab: 'text' });
  $('.tfx-play', det).hidden = !all.length;
  $('.tfx-play', det).onclick = () => previewTextFx(L);
  textFxDropTarget(det, L);
  det.ontoggle = () => { if (det.open !== (settings.tfxOpen !== false)) remember('tfxOpen', det.open); };
  return det;
}

// ---- in the effect explorer: its words, on a little stage ----
/** The text the explorer shows effects on: the layer's own (its first words), or a sample. */
export function sampleText(L) {
  const p = L?.art?.type === 'text' ? L.art : null, own = (p?.text || '').trim();
  const text = !own ? 'Make your\nwords move' : own.length > 48 ? own.slice(0, 48).replace(/\s+\S*$/, '') + '…' : own;
  return { type: 'text', font: 'rounded', bold: true, align: 'center', color: '#ffffff', outline: '#1d1a17', ...(p ? { font: p.font, bold: p.bold, italic: p.italic, align: p.align, color: p.color, outline: p.outline, outlineW: p.outlineW, bg: p.bg, spacing: p.spacing } : {}), text, size: own.length > 24 ? 9 : 13 };
}
/** Draw it at a moment: round and round while it is looked at, else a still from partway through. */
export function paintSample(el, p, x, now) {
  const g = TEXT_FX[x.type].group, one = { ...x, delay: g === 'in' ? 0.3 : 0.6 };
  let t = one.delay + x.dur * (g === 'loop' ? 0.4 : 0.55);
  if (now !== null) t = endless(x) ? now / 1000 : (now / 1000) % (textFxEnd(one) + 1.2);
  drawMade(el, { ...p, tfx: [one], tfxAt: { t, held: 0, live: true } });
}
export const textFxItems = () => TEXT_GROUPS.flatMap(([g, name]) => Object.entries(TEXT_FX).filter(([, d]) => d.group === g).map(([key, d]) => ({ kind: 'text', key, label: d.label, group: name, help: d.help })));
