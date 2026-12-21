// Align and distribute, as in Illustrator: several selected layers lined up by their edges or centres, spread out evenly, or spaced evenly,
// against the selection's own bounds or the stage. Each layer is measured by its outline as drawn now (turned and scaled as it is), and moved by its
// position (at the playhead: a keyframed position gets a key there). Locked layers count towards the bounds but stay where they are; layers in 3D are left out.
// Aligned to a key object (one of them, clicked on the stage: it gets a thick outline), that one stays put and the others line up with it; then the
// spacing field sets the exact gap Distribute Spacing leaves between them (px of a 1920 × 1080 stage, whatever size the preview is drawn at).

import { remember, settings } from './store.mjs';
import { stageEl } from './stage.mjs';
import { running } from './playback.mjs';
import { canEdit, tl } from './timeline.mjs';
import { setProp } from './property-edit.mjs';
import { boxPoint, drawArtSel, layerBox } from './svg-filters.mjs';
import { is3dLayer } from './space3d.mjs';
import { valueAt } from '../app.js';

const R = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="currentColor"/>`;
const V = (x) => `<path d="M${x} 1.5v17" stroke="currentColor" stroke-width="1.3"/>`;
const H = (y) => `<path d="M1.5 ${y}h17" stroke="currentColor" stroke-width="1.3"/>`;
const svg = (s) => `<svg viewBox="0 0 20 20">${s}</svg>`;

/** [key, help, icon] */
export const ALIGN = [
  ['left', 'Align left edges', svg(V(2.5) + R(4, 4, 12, 4) + R(4, 11, 7, 4))],
  ['hcenter', 'Align horizontal centres', svg(V(10) + R(4, 4, 12, 4) + R(6.5, 11, 7, 4))],
  ['right', 'Align right edges', svg(V(17.5) + R(4, 4, 12, 4) + R(9, 11, 7, 4))],
  ['top', 'Align top edges', svg(H(2.5) + R(4, 4, 4, 12) + R(11, 4, 4, 7))],
  ['vcenter', 'Align vertical centres', svg(H(10) + R(4, 4, 4, 12) + R(11, 6.5, 4, 7))],
  ['bottom', 'Align bottom edges', svg(H(17.5) + R(4, 4, 4, 12) + R(11, 9, 4, 7))],
];
export const DISTRIBUTE = [
  ['top', 'Distribute top edges evenly', svg(H(3) + H(10) + H(17) + R(5, 4, 10, 3) + R(7, 11, 6, 3))],
  ['vcenter', 'Distribute vertical centres evenly', svg(H(5.5) + H(14.5) + R(5, 4, 10, 3) + R(7, 13, 6, 3))],
  ['bottom', 'Distribute bottom edges evenly', svg(H(3) + H(10) + H(17) + R(5, 6, 10, 3) + R(7, 13, 6, 3))],
  ['left', 'Distribute left edges evenly', svg(V(3) + V(10) + V(17) + R(4, 5, 3, 10) + R(11, 7, 3, 6))],
  ['hcenter', 'Distribute horizontal centres evenly', svg(V(5.5) + V(14.5) + R(4, 5, 3, 10) + R(13, 7, 3, 6))],
  ['right', 'Distribute right edges evenly', svg(V(3) + V(10) + V(17) + R(6, 5, 3, 10) + R(13, 7, 3, 6))],
];
export const SPACING = [
  ['vspace', 'Make the vertical gaps between them equal', svg(R(4, 2, 12, 4) + R(6, 14, 8, 4) + '<path d="M10 7.5v5M8 7.5h4M8 12.5h4" stroke="currentColor" stroke-width="1.2" fill="none"/>')],
  ['hspace', 'Make the horizontal gaps between them equal', svg(R(2, 4, 4, 12) + R(14, 6, 4, 8) + '<path d="M7.5 10h5M7.5 8v4M12.5 8v4" stroke="currentColor" stroke-width="1.2" fill="none"/>')],
];
export const ALIGN_TO = [
  ['selection', 'Align to the selection', svg('<rect x="3.5" y="3.5" width="13" height="13" fill="none" stroke="currentColor" stroke-dasharray="2 2"/>' + R(8.5, 8.5, 3, 3))],
  ['key', 'Align to a key object: click one of them on the stage to make it the one that stays put', svg('<rect x="2.5" y="2.5" width="15" height="15" fill="none" stroke="currentColor" stroke-dasharray="2 2"/><rect x="7" y="7" width="7" height="7" fill="none" stroke="currentColor" stroke-width="2"/>')],
  ['stage', 'Align to the stage', svg('<rect x="2.5" y="4.5" width="15" height="11" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/>' + R(7, 8, 6, 4))],
];

/** Where it lines up against: 'selection' or 'stage' (kept between visits). */
export const alignTo = () => (['stage', 'key'].includes(settings.alignTo) ? settings.alignTo : 'selection');
export function setAlignTo(v) { remember('alignTo', v); }
/** The gap Distribute Spacing leaves with a key object, in px of a 1920-wide stage. */
export const STAGE_PX = 1920;
export const alignGap = () => (Number.isFinite(+settings.alignGap) ? +settings.alignGap : 0);
let keyPick = null;
/** The key object (a layer key) while aligning to one: the one clicked, else the last one ⌘/Ctrl-clicked into the selection, else the front one. */
export function alignKey() {
  if (alignTo() !== 'key' || tl.multi.size < 2) return null;
  if (keyPick && tl.multi.has(keyPick)) return keyPick;
  if (tl.anchor && tl.multi.has(tl.anchor)) return tl.anchor;
  return [...tl.multi][0];
}
export function setAlignKey(k) { keyPick = k; }

/** The selected layers that can be lined up, each with its outline on the stage (px): [{ L, l, t, r, b, w, h }]. */
function measured(many) {
  const out = [];
  for (const L of many) {
    if (is3dLayer(L)) continue;
    const bx = layerBox(L);
    if (!bx) continue;
    const ps = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => boxPoint(bx, u, v)), xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
    const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
    out.push({ L, l, t, r, b, w: r - l, h: b - t });
  }
  return out;
}
/** What can be done with these layers, or why not: { items, why, canDistribute }. */
export function alignState(many) {
  const items = measured(many), to = alignTo();
  const movable = items.filter((o) => canEdit(o.L));
  if (running) return { items, why: ' ', canDistribute: false, canSpace: false };
  if (!movable.length) return { items, canSpace: false, why: items.length ? 'They are all locked: unlock them first (L).' : 'None of them can be lined up (hidden, or in 3D).', canDistribute: false };
  if (to !== 'stage' && items.length < 2) return { items, why: 'Select two or more layers that are shown and not in 3D.', canDistribute: false, canSpace: false };
  if (to === 'key' && !items.some((o) => o.L.key === alignKey())) return { items, why: 'The key object is hidden or in 3D: click another of them on the stage.', canDistribute: false, canSpace: false };
  return { items, why: '', canDistribute: items.length >= (to === 'stage' ? 2 : 3), canSpace: items.length >= (to === 'selection' ? 3 : 2) };
}

const edge = (o, k) => ({ left: o.l, right: o.r, hcenter: (o.l + o.r) / 2, top: o.t, bottom: o.b, vcenter: (o.t + o.b) / 2 })[k];
const isX = (k) => k === 'left' || k === 'right' || k === 'hcenter';
function moveBy(o, dx, dy) {
  if (!canEdit(o.L) || o.L.key === alignKey() || (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01)) return;
  const SW = stageEl.clientWidth || 1, SH = stageEl.clientHeight || 1, p = valueAt(o.L, 'pos', tl.t);
  setProp(o.L, 'pos', { x: +(p.x + dx / SW).toFixed(4), y: +(p.y + dy / SH).toFixed(4) });
}
function refBox(items) {
  const key = items.find((o) => o.L.key === alignKey());
  if (key) return key;
  if (alignTo() === 'stage') { const W = stageEl.clientWidth, Hh = stageEl.clientHeight; return { l: 0, t: 0, r: W, b: Hh, w: W, h: Hh }; }
  const l = Math.min(...items.map((o) => o.l)), t = Math.min(...items.map((o) => o.t)), r = Math.max(...items.map((o) => o.r)), b = Math.max(...items.map((o) => o.b));
  return { l, t, r, b, w: r - l, h: b - t };
}
const done = () => drawArtSel();

/** Line them up: 'left', 'hcenter', 'right', 'top', 'vcenter' or 'bottom'. */
export function align(many, k) {
  const { items, why } = alignState(many);
  if (why) return;
  const ref = refBox(items), to = edge(ref, k);
  for (const o of items) { const d = to - edge(o, k); moveBy(o, isX(k) ? d : 0, isX(k) ? 0 : d); }
  done();
}
/** Spread an edge (or the centres) out evenly: the two outermost stay put (against the stage: go to its sides), the rest go evenly between. */
export function distribute(many, k) {
  const { items, why, canDistribute } = alignState(many);
  if (why || !canDistribute) return;
  const x = isX(k), sorted = [...items].sort((a, b) => edge(a, k) - edge(b, k)), n = sorted.length;
  let a = edge(sorted[0], k), z = edge(sorted[n - 1], k);
  if (alignTo() === 'stage') { // the first against the near side of the stage, the last against the far side
    const S = x ? stageEl.clientWidth : stageEl.clientHeight, f = sorted[0], g = sorted[n - 1];
    a = edge(f, k) - (x ? f.l : f.t); z = S - ((x ? g.r : g.b) - edge(g, k));
  }
  const ds = sorted.map((o, i) => a + ((z - a) * i) / (n - 1) - edge(o, k));
  const ki = sorted.findIndex((o) => o.L.key === alignKey()), shift = ki < 0 ? 0 : ds[ki]; // (a key object stays put: the rest move round it)
  sorted.forEach((o, i) => { const d = ds[i] - shift; moveBy(o, x ? d : 0, x ? 0 : d); });
  done();
}
/** Make the gaps between them equal, across ('hspace') or down ('vspace'), within their own span (or the stage's). */
export function space(many, k) {
  const { items, why, canSpace } = alignState(many);
  if (why || !canSpace) return;
  const x = k === 'hspace', lo = (o) => (x ? o.l : o.t), size = (o) => (x ? o.w : o.h);
  const sorted = [...items].sort((a, b) => lo(a) - lo(b)), n = sorted.length;
  const ki = sorted.findIndex((o) => o.L.key === alignKey());
  if (ki >= 0) { // with a key object: the gap is the spacing field's, laid out from the key both ways
    const g = (alignGap() * stageEl.clientWidth) / STAGE_PX;
    for (let i = ki + 1, at = lo(sorted[ki]) + size(sorted[ki]) + g; i < n; at += size(sorted[i]) + g, i++) { const d = at - lo(sorted[i]); moveBy(sorted[i], x ? d : 0, x ? 0 : d); }
    for (let i = ki - 1, end = lo(sorted[ki]) - g; i >= 0; end -= size(sorted[i]) + g, i--) { const d = end - size(sorted[i]) - lo(sorted[i]); moveBy(sorted[i], x ? d : 0, x ? 0 : d); }
    done();
    return;
  }
  const ref = refBox(items), start = x ? ref.l : ref.t, span = x ? ref.w : ref.h;
  const gap = (span - sorted.reduce((s, o) => s + size(o), 0)) / (alignTo() === 'stage' ? n + 1 : n - 1);
  let at = start + (alignTo() === 'stage' ? gap : 0);
  for (const o of sorted) { const d = at - lo(o); moveBy(o, x ? d : 0, x ? 0 : d); at += size(o) + gap; }
  done();
}

/** The Align section of the Properties panel while several layers are selected. rerender: draws the panel again (after Align To changes). */
export function alignSection(many, rerender) {
  const st = alignState(many), to = alignTo();
  const btns = (list, kind) => list.map(([k, help, icon]) => `<button type="button" class="al-btn" data-${kind}="${k}" title="${help}" aria-label="${help}">${icon}</button>`).join('');
  const sec = document.createElement('div');
  sec.className = 'align-panel';
  sec.innerHTML = `<h5>Align objects</h5><div class="al-row">${btns(ALIGN, 'al')}</div>
    <h5>Distribute objects</h5><div class="al-row">${btns(DISTRIBUTE, 'dist')}</div>
    <div class="al-split"><div><h5>Distribute spacing</h5><div class="al-row">${btns(SPACING, 'sp')}<label class="al-gap" title="The gap between them, with a key object (px of a 1920 × 1080 stage)"><input type="number" step="1" aria-label="Spacing in px"><span>px</span></label></div></div>
    <div><h5>Align to</h5><div class="al-row" role="radiogroup">${ALIGN_TO.map(([k, help, icon]) => `<button type="button" class="al-btn${k === to ? ' active' : ''}" data-to="${k}" role="radio" aria-checked="${k === to}" title="${help}" aria-label="${help}">${icon}</button>`).join('')}</div></div></div>
    <p class="hint"></p>`;
  for (const b of sec.querySelectorAll('[data-al]')) { b.disabled = !!st.why; b.onclick = () => align(many, b.dataset.al); }
  for (const b of sec.querySelectorAll('[data-dist]')) { b.disabled = !!st.why || !st.canDistribute; b.onclick = () => distribute(many, b.dataset.dist); }
  for (const b of sec.querySelectorAll('[data-sp]')) { b.disabled = !!st.why || !st.canSpace; b.onclick = () => space(many, b.dataset.sp); }
  for (const b of sec.querySelectorAll('[data-to]')) { b.disabled = running; b.onclick = () => { setAlignTo(b.dataset.to); rerender(); drawArtSel(); }; }
  const gap = sec.querySelector('.al-gap input');
  gap.value = alignGap(); gap.disabled = to !== 'key' || running;
  gap.closest('label').title = to === 'key' ? 'The gap Distribute Spacing leaves between them (px of a 1920 × 1080 stage)' : 'Align to a key object to set the gap';
  gap.onchange = () => { const v = Math.round(+gap.value); remember('alignGap', Number.isFinite(v) ? v : 0); gap.value = alignGap(); };
  const hint = st.why.trim() || (to === 'key' ? 'Click one of them on the stage to make it the key object (thick outline): it stays put and the others line up with it.'
    : !st.canDistribute ? (to === 'stage' ? 'Distributing needs two or more of them.' : 'Distributing needs three or more of them (or align to the stage or a key object).') : '');
  const p = sec.querySelector('.hint');
  p.textContent = hint; p.hidden = !hint;
  return sec;
}
