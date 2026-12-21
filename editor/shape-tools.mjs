// The Star and Polygon tools, like Illustrator's: drag on the stage from where its middle goes out to a tip. While dragging, the drag's direction
// turns it (Shift keeps it upright), ↑ / ↓ add or take away points or sides, ⌘ / Ctrl keeps a star's inner radius where it is (only the tips
// move), Alt gives a star straight shoulders, Esc lets it go. A click without dragging asks for its radius (two for a star) and points or sides.
// What it draws is an ordinary shape layer (shape 'star' or 'polygon', with points / sides and inner as properties that can be keyframed).

import { $, uid } from './util.mjs';
import { polyStarBox, polyStarPts } from './draw.mjs';
import { scene, pen } from './state.mjs';
import { save } from './shows.mjs';
import { stageEl } from './stage.mjs';
import { running } from './playback.mjs';
import { renderTimeline } from './timeline.mjs';
import { placeLayer } from './layers.mjs';
import { toast } from './scenes-panel.mjs';
import { selectArt, showArt } from './svg-filters.mjs';
import { ui } from './lightbox.mjs';
import { directOn, penShown, penTool, setDirect, stagePt } from './pen.mjs';
import { setHand } from './preview-zoom.mjs';

const MEM = 'puppetmaster.polyStar';
const mem = () => { try { return { points: 5, sides: 6, inner: 40, r1: 100, ...JSON.parse(localStorage.getItem(MEM) || '{}') }; } catch { return { points: 5, sides: 6, inner: 40, r1: 100 }; } };
const remember = (o) => { try { localStorage.setItem(MEM, JSON.stringify({ ...mem(), ...o })); } catch { /* full */ } };
const clampN = (n) => Math.min(100, Math.max(3, Math.round(n)));
/** Inner radius (share of the outer one) for a star with straight shoulders: each tip's sides line up with the next tips' but one (Alt). */
const shoulders = (n) => (n >= 5 ? Math.cos((2 * Math.PI) / n) / Math.cos(Math.PI / n) : 0.5);

let layer = null, drag = null;
/** The tool that is out: 'star', 'polygon' or null. */
export const shapeTool = () => document.body.dataset.shapeTool || null;
export function setShapeTool(kind) {
  if (kind && (!scene || running)) { toast(running ? 'Stop the show to draw.' : 'Select a scene first.'); kind = null; }
  if (kind) { // (one tool at a time)
    if (pen) penTool(false);
    if (directOn()) setDirect(false);
    if (document.body.classList.contains('hand-on')) setHand(false);
  }
  drag = null;
  if (kind) document.body.dataset.shapeTool = kind; else delete document.body.dataset.shapeTool;
  document.body.classList.toggle('shape-tool-on', !!kind);
  penShown(); // (the toolbar's buttons)
  draw();
}
/** Called by penShown: another tool came out, so this one goes; and the buttons show which is out. */
export function shapeToolShown(otherOut) {
  if (otherOut && shapeTool()) { delete document.body.dataset.shapeTool; document.body.classList.remove('shape-tool-on'); drag = null; draw(); }
  const k = shapeTool();
  $('#tool-star')?.classList.toggle('on', k === 'star');
  $('#tool-polygon')?.classList.toggle('on', k === 'polygon');
  return !!k;
}

/** The corners of what the drag would draw, in stage widths. */
function cornersOf(d) {
  const n = d.kind === 'star' ? d.points : d.sides;
  return polyStarPts(d.kind, n, d.inner).map(([x, y]) => {
    const c = Math.cos(d.rot), s = Math.sin(d.rot), X = x * d.r, Y = y * d.r;
    return { x: d.c.x + X * c - Y * s, y: d.c.y + X * s + Y * c };
  });
}
function draw() {
  if (!layer) return;
  layer.toggleAttribute('hidden', !shapeTool() || running);
  if (!drag?.moved) { layer.innerHTML = ''; return; }
  const SW = stageEl.clientWidth, SH = stageEl.clientHeight, f = (v) => +(v * SW).toFixed(2);
  layer.setAttribute('viewBox', `0 0 ${SW} ${SH}`);
  const pts = cornersOf(drag);
  const n = drag.kind === 'star' ? drag.points : drag.sides;
  layer.innerHTML = `<polygon class="st-shape" points="${pts.map((q) => f(q.x) + ',' + f(q.y)).join(' ')}"/><circle class="st-mid" cx="${f(drag.c.x)}" cy="${f(drag.c.y)}" r="2.5"/>`
    + `<text class="st-tip" x="${f(drag.at.x) + 14}" y="${f(drag.at.y) + 22}">${n} ${drag.kind === 'star' ? 'points' : 'sides'} · r ${Math.round(drag.r * 1000)}${drag.kind === 'star' ? ` / ${Math.round(drag.r * drag.inner * 1000)}` : ''}</text>`;
}
/** Update the drag from the pointer and the keys held. */
function follow(e) {
  const d = drag;
  d.at = stagePt(e);
  const dx = d.at.x - d.c.x, dy = d.at.y - d.c.y, r = Math.hypot(dx, dy);
  if (!d.moved && r * stageEl.clientWidth < 3) return;
  d.moved = true;
  const cmd = e.metaKey || e.ctrlKey;
  if (d.kind === 'star') {
    if (cmd && !d.cmd) d.innerAbs = d.inner * d.r; // (⌘ pressed: the inner radius stays where it is now)
    if (cmd && d.innerAbs > 0) d.inner = Math.min(1, Math.max(0.01, d.innerAbs / Math.max(r, 1e-6)));
    else if (e.altKey) d.inner = shoulders(d.points);
    else if (!cmd && d.cmd) d.innerAbs = 0; // (let go: the share it has now stays)
  }
  d.cmd = cmd;
  d.r = Math.max(r, 1e-4);
  d.rot = e.shiftKey ? 0 : Math.atan2(dy, dx) + Math.PI / 2; // (a tip, or a polygon's top, towards the pointer)
  draw();
}
/** Make the shape: its box round its tips, turned about the middle so the middle stays where it was drawn. */
function make({ kind, c, r, rot, points, sides, inner }) {
  if (!scene) return;
  const n = kind === 'star' ? points : sides, b = polyStarBox(kind, n), SW = stageEl.clientWidth || 1, SH = stageEl.clientHeight || 1;
  const mx = (b.x0 + b.w / 2) * r, my = (b.y0 + b.h / 2) * r, cs = Math.cos(rot), sn = Math.sin(rot);
  const R = (v, k = 5) => +v.toFixed(k);
  const p = { id: uid(), type: 'shape', shape: kind, aspect: R(b.h / b.w, 4), fill: '#e8742f', stroke: '#1d1a17', strokeW: 2,
    x: R(c.x + mx * cs - my * sn), y: R((c.y + mx * sn + my * cs) * (SW / SH)), w: R(b.w * r), rot: R((rot * 180) / Math.PI, 2), flip: false };
  if (kind === 'star') { p.points = n; p.inner = R(inner * 100, 2); } else p.sides = n;
  scene.art = [...(scene.art || []), p];
  placeLayer(scene, 'a:' + p.id);
  save();
  showArt(scene);
  renderTimeline();
  selectArt(p.id);
  remember(kind === 'star' ? { points: n, inner: p.inner, r1: Math.round(r * 1000) } : { sides: n, r1: Math.round(r * 1000) });
}
/** A click without a drag: Illustrator's dialog, the shape made with its middle where the click was. Radii in px on a 1000 px wide stage. */
async function askAt(kind, c) {
  const m = mem(), star = kind === 'star';
  const v = await ui.form({
    title: star ? 'Star' : 'Polygon',
    fields: star
      ? [{ name: 'r1', label: 'Radius 1 (to the tips)', value: m.r1 }, { name: 'r2', label: 'Radius 2 (between them)', value: Math.round((m.r1 * m.inner) / 100) }, { name: 'n', label: 'Points', value: m.points }]
      : [{ name: 'r1', label: 'Radius', value: m.r1 }, { name: 'n', label: 'Sides', value: m.sides }],
    validate: (o) => (!(+o.r1 > 0) || (star && !(+o.r2 > 0)) ? 'The radius must be more than 0.' : !(+o.n >= 3) ? `A ${kind} needs 3 ${star ? 'points' : 'sides'} at least.` : ''),
  });
  if (!v) return;
  const n = clampN(+v.n), r1 = Math.max(+v.r1, star ? +v.r2 : 0), r2 = star ? Math.min(+v.r1, +v.r2) : 0; // (Illustrator: the bigger one is the tips)
  make({ kind, c, r: r1 / 1000, rot: 0, points: n, sides: n, inner: star ? Math.max(0.01, r2 / r1) : 1 });
}

/** The wiring this part of the page needs. */
export function setupShapeTools() {
  layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  layer.setAttribute('class', 'shape-tool-layer');
  layer.setAttribute('hidden', '');
  $('#pen-layer').after(layer);
  $('#tool-star').onclick = () => setShapeTool(shapeTool() === 'star' ? null : 'star');
  $('#tool-polygon').onclick = () => setShapeTool(shapeTool() === 'polygon' ? null : 'polygon');
  layer.addEventListener('pointerdown', (e) => {
    const kind = shapeTool();
    if (!kind || e.button !== 0 || !scene || running) return;
    e.preventDefault(); e.stopPropagation();
    try { layer.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
    const m = mem(), c = stagePt(e);
    drag = { kind, c, at: c, r: 0, rot: 0, points: clampN(m.points), sides: clampN(m.sides), inner: Math.min(1, Math.max(0.01, m.inner / 100)), moved: false, id: e.pointerId, last: e };
  });
  layer.addEventListener('pointermove', (e) => { if (drag?.id === e.pointerId) { drag.last = e; follow(e); } });
  const end = (e) => {
    if (drag?.id !== e.pointerId) return;
    const d = drag;
    drag = null;
    draw();
    if (e.type === 'pointercancel') return;
    if (d.moved) make(d); else askAt(d.kind, d.c);
  };
  layer.addEventListener('pointerup', end);
  layer.addEventListener('pointercancel', end);
  document.addEventListener('keydown', (e) => { // while dragging: ↑ ↓ points or sides, Esc lets it go, and ⌘ / Alt / Shift take effect at once
    if (!shapeTool()) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (!drag) {
      if (e.key === 'Escape' || ((e.key === 'v' || e.key === 'V') && !e.metaKey && !e.ctrlKey && !e.altKey)) { e.preventDefault(); e.stopImmediatePropagation(); setShapeTool(null); }
      return;
    }
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'Escape') { drag = null; draw(); return; }
    const step = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (step) { if (drag.kind === 'star') drag.points = clampN(drag.points + step); else drag.sides = clampN(drag.sides + step); }
    follow(Object.assign(Object.create(null), { clientX: drag.last.clientX, clientY: drag.last.clientY, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey }));
  }, true);
  document.addEventListener('keyup', (e) => { if (drag?.moved && ['Shift', 'Alt', 'Meta', 'Control'].includes(e.key)) follow({ clientX: drag.last.clientX, clientY: drag.last.clientY, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey }); }, true);
}
