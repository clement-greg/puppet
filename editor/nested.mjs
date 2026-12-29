// Scenes inside scenes on the stage and in the editor (see shared/nested.mjs for what is saved).
// The scene inside is drawn in a box as big as the stage, scaled down to the layer's width, so everything in it (px effects too) looks as it does by itself.

import { $, esc, uid } from './util.mjs';
import { comp, scene } from './state.mjs';
import { artAt, artFile, sceneLayers } from './art.mjs';
import { madeKind } from './draw.mjs';
import { is3dKind } from './space3d.mjs';
import { stageEl } from './stage.mjs';
import { heldSince, running } from './playback.mjs';
import { placeArt, selectArt, showArt } from './svg-filters.mjs';
import { assetSrc } from './preload.mjs';
import { canEdit, renderTimeline, runLen, settleEnd, spanIn } from './timeline.mjs';
import { placeLayer, selectScene } from './layers.mjs';
import { save } from './shows.mjs';
import { toast } from './scenes-panel.mjs';
import { ui } from './lightbox.mjs';
import { insideOf, isNest, leftOut, nestItem, nestTime, reaches, splitOut } from '../shared/nested.mjs';

export const nestScene = (p) => comp?.scenes.find((s) => s.id === p.ref) || null;
/** How long a scene runs inside another: its run time, or on Auto until everything in it has finished. */
export function nestLen(sc) {
  if (sc.duration > 0) return +sc.duration;
  if (measuring.has(sc)) return 0.1; // (inside itself)
  measuring.add(sc);
  try { return Math.max(0.1, settleEnd(sc), ...(sc.art || []).flatMap((p) => [spanIn(p), +p.out || 0])); } finally { measuring.delete(sc); }
}
const measuring = new Set();
/** Where the scene inside is when the one it is in is at t (inner: that one is inside another itself, so its clock already runs on through click stops if it should). */
export function nestAt(p, t, inner = false) {
  const sc = nestScene(p);
  return sc ? nestTime(p, t - spanIn(p) + (p.loop && running && !inner && t >= spanIn(p) ? heldSince(spanIn(p)) : 0), nestLen(sc)) : 0;
}

/** Draw the scene inside at its time p.at, in the layer's element. */
export function drawNested(el, p) {
  const sc = nestScene(p);
  el.style.aspectRatio = `${stageEl.clientWidth || 16} / ${stageEl.clientHeight || 9}`;
  el.classList.toggle('nest-gone', !sc);
  if (!sc || insideOf(comp.scenes, sc).includes(sc)) { el.replaceChildren(); el._nest = null; return; } // (gone, or inside itself)
  let n = el._nest;
  if (!n || n.ref !== p.ref || n.box.parentNode !== el) {
    n = el._nest = { ref: p.ref, els: new Map(), box: Object.assign(document.createElement('div'), { className: 'nest-box' }) };
    el.replaceChildren(n.box);
  }
  const w = p._w ?? p.w, t = p.at ?? 0, keep = new Set();
  Object.assign(n.box.style, { width: 100 / w + '%', height: 100 / w + '%', transform: `scale(${w})` });
  sceneLayers(sc).forEach((L, i) => {
    const c = L.art;
    if (L.kind !== 'art' || is3dKind(c) || c.is3d) return;
    const made = madeKind(c), f = made ? null : artFile(c.file);
    if (!made && !f) return;
    keep.add(c.id);
    const kind = made || f.kind;
    let k = n.els.get(c.id);
    if (k && k.dataset.kind !== kind) { k.remove(); k = null; }
    if (!k) {
      k = document.createElement(made ? 'div' : f.kind === 'video' ? 'video' : 'img');
      k.className = made ? 'nest-art stage-made' : 'nest-art';
      if (f?.kind === 'video') Object.assign(k, { muted: true, loop: true, playsInline: true }); else if (!made) { k.alt = ''; k.draggable = false; }
      k.dataset.kind = kind;
      n.box.appendChild(k); n.els.set(c.id, k);
    }
    if (f && k.dataset.src !== f.url) { k.src = assetSrc(f.url); k.dataset.src = f.url; }
    const on = !c.off && !c.hidden && t >= spanIn(c) - 1e-6 && !(c.out > 0 && t >= +c.out);
    k.style.display = on ? '' : 'none';
    k.style.zIndex = String(i + 1);
    if (f?.kind === 'video') { if (on && running) { if (k.paused) k.play().catch(() => {}); } else if (!k.paused) k.pause(); }
    if (on) placeArt(k, c, t, artAt(c, t, sc));
  });
  for (const [id, k] of n.els) if (!keep.has(id)) { k.remove(); n.els.delete(id); }
}

// ---- in the editor ----
/** The scenes that can go inside this one (not itself, nor one it is inside of). */
export const nestable = (into = scene) => (comp?.scenes || []).filter((s) => into && !reaches(comp.scenes, s.id, into.id));
/** Put scene sc in the selected one, as big as the stage. */
export function addNested(sc) {
  if (!scene || running || !nestable().includes(sc)) return;
  const p = nestItem(uid(), sc, { loop: true });
  scene.art = [...(scene.art || []), p];
  placeLayer(scene, 'a:' + p.id);
  save(); showArt(scene, { fade: 200 }); renderTimeline(); selectArt(p.id);
  const out = leftOut(sc);
  toast(`"${sc.name}" plays inside this scene.${out.length ? ` Not shown there: ${out.join(', ')}.` : ''}`);
}
export const nestItems = () => {
  const list = nestable();
  return list.length ? list.map((s) => ({ label: `${comp.scenes.indexOf(s) + 1}. ${s.name}`, run: () => addNested(s) })) : [{ note: 'No other scene can go in this one' }];
};
/** Why these layers can't become a scene of their own, or ''. */
export function whyNotPrecompose(Ls) {
  if (!Ls.length || Ls.some((L) => L.kind !== 'art')) return 'Only art can go into a scene inside this one, not puppets.';
  if (Ls.some((L) => is3dKind(L.art) || L.art.is3d)) return '3D layers can\'t go into a scene inside this one.';
  if (Ls.some((L) => L.item.mask) || (scene.art || []).concat(scene.lanes || []).some((x) => Ls.some((L) => L.key === x.mask?.by))) return 'Take the masks off these layers first.';
  return Ls.every(canEdit) ? '' : 'Unlock these layers first.';
}
/** Pre-compose, as in After Effects: move these layers into a new hidden scene, which this one then shows in their place. */
export async function precompose(Ls) {
  const why = whyNotPrecompose(Ls);
  if (why) { toast(why); return; }
  const name = await ui.prompt('The new scene\'s name', Ls.length === 1 ? Ls[0].art.name || 'Inner scene' : 'Inner scene', { title: 'Move into a new scene', ok: 'Move' });
  if (!name || !scene) return;
  const { layer: p } = splitOut(comp, scene, sceneLayers(scene).map((L) => L.key), Ls.map((L) => L.art), { name, end: runLen(scene), uid });
  save(); selectScene(scene); selectArt(p.id);
}
export function openNested(p) { const s = nestScene(p); if (s && !running) selectScene(s); }
/** Its settings in the Properties panel. changed(): redraw and save. */
export function nestSettings(slot, p, L, changed) {
  const cur = nestScene(p), list = nestable(), len = cur ? +nestLen(cur).toFixed(2) : 0, out = leftOut(cur);
  slot.innerHTML = `
    <label class="mk-name">Scene <select id="mk-nest" title="The scene that plays in this layer">${cur ? '' : '<option value="">(deleted)</option>'}${list.map((s) => `<option value="${esc(s.id)}"${s === cur ? ' selected' : ''}>${comp.scenes.indexOf(s) + 1}. ${esc(s.name)}</option>`).join('')}</select></label>
    <div class="mk-row"><button type="button" class="small" id="mk-nest-open" title="Go to that scene to change it (or double-click the layer on the stage)"${cur ? '' : ' disabled'}>Open scene</button>
      <label class="check" title="At its end it starts again. It goes on while this scene waits at a click stop, and after its end"><input type="checkbox" id="mk-nest-loop"${p.loop ? ' checked' : ''}> Loop</label>
      <label title="Where each new round starts, in seconds into that scene: what comes before it plays once">from <input type="number" id="mk-nest-from" min="0" step="0.1" value="${+p.loopFrom || 0}"${p.loop ? '' : ' disabled'}> s</label></div>
    <p class="hint">${cur ? `Runs ${len} s.${out.length ? ` Not shown inside another scene: ${out.join(', ')}.` : ''}` : 'That scene was deleted: pick another.'}</p>`;
  const set = (f) => { if (canEdit(L)) { f(); changed(); } nestSettings(slot, p, L, changed); };
  $('#mk-nest', slot).onchange = (e) => set(() => { if (e.target.value) p.ref = e.target.value; });
  $('#mk-nest-open', slot).onclick = () => openNested(p);
  $('#mk-nest-loop', slot).onchange = (e) => set(() => { if (e.target.checked) p.loop = true; else { delete p.loop; delete p.loopFrom; } });
  $('#mk-nest-from', slot).onchange = (e) => set(() => { const v = Math.min(Math.max(0, +e.target.value || 0), Math.max(0, len - 0.1)); if (v) p.loopFrom = +v.toFixed(2); else delete p.loopFrom; });
}
/** A scene is about to be deleted: the scenes it plays inside of. */
export const nestedIn = (sc) => comp.scenes.filter((s) => s !== sc && (s.art || []).some((p) => isNest(p) && p.ref === sc.id));
