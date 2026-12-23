// Zooming and panning the preview.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { $, $$ } from './util.mjs';
import { comp, pen } from './state.mjs';
import { stageOf } from '../shared/stage-size.mjs';
import { stageEl, stageFrame } from './stage.mjs';
import { typing } from './playback.mjs';
import { directOn, penShown, penTool, setDirect } from './pen.mjs';

// ---- preview zoom and pan ----
// The stage is laid out at zoom × the size that fits the panel (so it stays sharp and its own pixels stay true for dragging and
// drawing), centred, then moved by the pan. Presenting always shows it fitted (builder.css). The wheel or a pinch zooms about
// the pointer; Shift + wheel, a sideways swipe, the Hand tool (H), Space + drag or the middle button pans.
export const pv = { z: 1, x: 0, y: 0, space: false, over: false, drag: null };
const PV_MIN = 0.25, PV_MAX = 8;
const pvZoomSel = $('#pv-zoom-sel');
/** The stage's size at zoom 1 (fitted in the frame), and the frame's. */
function pvSizes() {
  const fw = stageFrame.clientWidth, fh = stageFrame.clientHeight, { aspect } = stageOf(comp), w = Math.min(fw, fh * aspect);
  return { fw, fh, w, h: w / aspect };
}
function pvApply() {
  const { fw, fh, w, h } = pvSizes();
  const mx = Math.max(0, (w * pv.z - fw) / 2), my = Math.max(0, (h * pv.z - fh) / 2); // (no further than an edge of the stage reaching the frame's edge)
  pv.x = Math.min(mx, Math.max(-mx, pv.x)); pv.y = Math.min(my, Math.max(-my, pv.y));
  stageFrame.style.setProperty('--zoom', pv.z);
  stageFrame.style.setProperty('--pan-x', pv.x.toFixed(1) + 'px');
  stageFrame.style.setProperty('--pan-y', pv.y.toFixed(1) + 'px');
  const val = String(+pv.z.toFixed(3));
  let opt = [...pvZoomSel.options].find((o) => o.value === val);
  $$('option.pv-custom', pvZoomSel).forEach((o) => { if (o !== opt) o.remove(); });
  if (!opt) { opt = new Option(`${Math.round(pv.z * 100)}%`, val); opt.className = 'pv-custom'; pvZoomSel.add(opt); }
  pvZoomSel.value = val;
}
/** Zoom to z, keeping the point at (cx, cy) on screen (default: the frame's centre) where it is. */
function pvZoom(z, cx, cy) {
  z = Math.min(PV_MAX, Math.max(PV_MIN, z));
  const r = stageFrame.getBoundingClientRect();
  const dx = (cx ?? r.left + r.width / 2) - (r.left + r.width / 2), dy = (cy ?? r.top + r.height / 2) - (r.top + r.height / 2);
  pv.x = dx - (dx - pv.x) * z / pv.z; pv.y = dy - (dy - pv.y) * z / pv.z;
  pv.z = z;
  pvApply();
}
const pvStep = (dir) => { const steps = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8]; return dir > 0 ? steps.find((s) => s > pv.z + 1e-3) ?? PV_MAX : [...steps].reverse().find((s) => s < pv.z - 1e-3) ?? PV_MIN; };
const pvFit = () => { pv.x = pv.y = 0; pvZoom(1); };
const pvLive = () => !document.body.classList.contains('presenting');
const handOn = () => document.body.classList.contains('hand-on');
export const pvReady = (on) => { pv.space = on; stageFrame.classList.toggle('pan-ready', on && pvLive()); }; // (Space held; the Hand tool's cursor comes from body.hand-on)
/** The Hand tool (H): dragging the preview pans it, and nothing on the stage is picked or moved. V or the Select tool ends it. */
export function setHand(on) {
  if (on && pen) penTool(false);
  if (on) document.body.classList.remove('direct-on');
  document.body.classList.toggle('hand-on', on);
  penShown();
  pvReady(pv.space);
}
const pvEnd = (e) => { if (pv.drag?.id !== e.pointerId) return; pv.drag = null; stageFrame.classList.remove('panning'); };


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupPreviewZoom() {
  $('#pv-zoom-in').onclick = () => pvZoom(pvStep(1));
  $('#pv-zoom-out').onclick = () => pvZoom(pvStep(-1));
  pvZoomSel.onchange = () => { if (+pvZoomSel.value === 1) pvFit(); else pvZoom(+pvZoomSel.value); pvZoomSel.blur(); }; // (blurred: so H, V and the other keys work again)
  stageFrame.addEventListener('wheel', (e) => {
    if (!pvLive()) return;
    e.preventDefault();
    const k = e.deltaMode === 1 ? 16 : 1;
    if (e.shiftKey || (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaX) > Math.abs(e.deltaY))) { // Shift + wheel, or a sideways swipe: pan
      pv.x -= (e.deltaX || e.deltaY) * k; if (!e.shiftKey) pv.y -= e.deltaY * k;
      pvApply();
      return;
    }
    const d = Math.max(-50, Math.min(50, e.deltaY * k)); // the wheel (and a pinch, which comes as a wheel with ctrlKey): zoom about the pointer
    pvZoom(pv.z * Math.exp(-d * 0.006), e.clientX, e.clientY);
  }, { passive: false });
  stageFrame.addEventListener('pointerenter', () => { pv.over = true; });
  stageFrame.addEventListener('pointerleave', () => { pv.over = false; });
  document.addEventListener('keydown', (e) => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || !pvLive()) return;
    const k = e.key.toLowerCase();
    if (k === 'h') { e.preventDefault(); setHand(true); }
    else if (k === 'a' && !e.shiftKey) { e.preventDefault(); setDirect(true); }
    else if (k === 'v' && (handOn() || directOn())) { e.preventDefault(); setHand(false); setDirect(false); }
  });
  document.addEventListener('keydown', (e) => { // Space over the preview: the hand (before the timeline's Space, which would play)
    if (e.key !== ' ' || !pv.over || !pvLive() || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) pvReady(true);
  }, true);
  document.addEventListener('keyup', (e) => { if (e.key === ' ' && pv.space) pvReady(false); }, true);
  window.addEventListener('blur', () => pvReady(false));
  stageFrame.addEventListener('pointerdown', (e) => {
    if (!pvLive() || !(e.button === 1 || (e.button === 0 && (pv.space || handOn())))) return;
    e.preventDefault(); e.stopPropagation();
    pv.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: pv.x, py: pv.y };
    try { stageFrame.setPointerCapture(e.pointerId); } catch { /* (no such pointer) */ }
    stageFrame.classList.add('panning');
  }, true);
  stageFrame.addEventListener('pointermove', (e) => {
    if (pv.drag?.id !== e.pointerId) return;
    pv.x = pv.drag.px + e.clientX - pv.drag.x; pv.y = pv.drag.py + e.clientY - pv.drag.y;
    pvApply();
  });
  stageFrame.addEventListener('pointerup', pvEnd);
  stageFrame.addEventListener('pointercancel', pvEnd);
  stageFrame.addEventListener('click', (e) => { if (pvLive() && (pv.space || handOn())) { e.stopImmediatePropagation(); e.preventDefault(); } }, true); // (a pan isn't a click on the stage)
  stageFrame.addEventListener('dblclick', (e) => { if (pvLive() && (pv.space || handOn())) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  stageFrame.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); }); // (no middle-click paste or autoscroll)
  stageFrame.addEventListener('mousedown', (e) => { if (e.button === 1 && pvLive()) e.preventDefault(); }, true); // (no autoscroll)
  const ro = new ResizeObserver(() => pvApply());
  ro.observe(stageFrame); ro.observe(stageEl); // (the stage: the show's stage size changed)
  pvApply();
}
