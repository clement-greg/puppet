// Edgar's dock: the builder's panels (Preview, Timeline, Script, Properties, Actions, Assets, Scenes) in a tree of rows and columns that can be
// re-docked by dragging a panel's title bar, split with draggable splitters, grouped as tabs, collapsed and hidden.
//
//   layout = { v: 1, hidden: [panel ids], tree }      tree = split { t: 's', dir: 'row'|'col', kids, w }
//                                                              | group { t: 'g', panels, active, collapsed?, w }   (w: share of the parent)
//
// The panels' own DOM never moves: each stays in .dock-layer and is positioned over an empty slot in the skeleton
// (headers, splitters, slots) that this file renders. So video backgrounds, script editors, scroll positions and the
// full-screen stage are untouched by docking. The tree functions at the top are pure (dock.js has no side effects on import).

export const TITLES = { preview: 'Preview', timeline: 'Timeline', script: 'Script', properties: 'Properties', actions: 'Actions', assets: 'Assets', scenes: 'Scenes', effects: 'Effects' };
const IDS = Object.keys(TITLES);
const SPOT = { properties: ['top', 'actions'], preview: ['top', 'timeline'], timeline: ['bottom', 'preview'], assets: ['top', 'scenes'], scenes: ['bottom', 'assets'] }; // where a hidden panel comes back: beside this one (else at the workspace's edge)
const TAB_WITH = { script: 'actions', actions: 'script', effects: 'assets' }; // ... or as a tab in this one's group
const ROOT_SPOT = { preview: 'top', timeline: 'bottom', script: 'right', properties: 'right', actions: 'right', assets: 'left', scenes: 'left', effects: 'left' };
const WIDE = { script: 400 }; // px a panel gets along the workspace edge when it comes back, and when its splitter is double-clicked
const ADDED = ['script', 'properties', 'actions', 'assets', 'effects']; // panels newer than saved layouts: a saved layout without them gets them at their default spot
const RETIRED = ['inspector']; // panels there are no more: taken out of a saved layout, which otherwise stays as it was

// ---- the tree ----
const grp = (panels, w) => ({ t: 'g', panels, active: panels[0], w });
// Assets (and Effects, tabs) over Scenes on the left; Preview over Timeline in the middle; Properties over Script and Actions (tabs, Actions in front) on the right.
export const defaultLayout = () => ({ v: 1, hidden: [], tree: { t: 's', dir: 'row', w: 1, kids: [
  { t: 's', dir: 'col', w: .225, pref: 360, kids: [grp(['assets', 'effects'], .5), grp(['scenes'], .5)] },
  { t: 's', dir: 'col', w: .525, kids: [grp(['preview'], .5), grp(['timeline'], .5)] },
  { t: 's', dir: 'col', w: .25, pref: WIDE.script, kids: [grp(['properties'], .5), { ...grp(['script', 'actions'], .5), active: 'actions' }] },
] } });
const each = (n, f, parent = null) => { f(n, parent); if (n.t === 's') n.kids.forEach((k) => each(k, f, n)); };
export const groupOf = (L, id) => { let r = null; if (L.tree) each(L.tree, (n) => { if (n.t === 'g' && n.panels.includes(id)) r = n; }); return r; };
export const parentOf = (L, node) => { let r = null; if (L.tree) each(L.tree, (n) => { if (n.t === 's' && n.kids.includes(node)) r = n; }); return r; };

function norm(n) { // drop empty groups, lone-child splits and same-direction nesting; weights sum to 1
  if (n.t === 'g') return n.panels.length ? n : null;
  let kids = n.kids.map(norm).filter(Boolean);
  if (!kids.length) return null;
  if (kids.length === 1) { kids[0].w = n.w; return kids[0]; }
  kids = kids.flatMap((k) => { if (k.t !== 's' || k.dir !== n.dir) return [k]; const sum = k.kids.reduce((a, c) => a + c.w, 0); return k.kids.map((c) => { c.w = k.w * c.w / sum; return c; }); });
  const sum = kids.reduce((a, k) => a + k.w, 0);
  kids.forEach((k) => { k.w /= sum; });
  n.kids = kids;
  return n;
}
export function normalize(L) {
  L.tree = L.tree ? norm(L.tree) : null;
  if (L.tree) { L.tree.w = 1; if (L.tree.t === 'g') delete L.tree.collapsed; }
  return L;
}
function retire(L) { // drop RETIRED panels, and any group or split they leave empty
  L.hidden = L.hidden.filter((id) => !RETIRED.includes(id));
  const prune = (n) => {
    if (!n || typeof n !== 'object') return n;
    if (n.t === 'g' && Array.isArray(n.panels)) {
      n.panels = n.panels.filter((id) => !RETIRED.includes(id));
      if (!n.panels.length) return null;
      if (!n.panels.includes(n.active)) n.active = n.panels[0];
      return n;
    }
    if (n.t === 's' && Array.isArray(n.kids)) { n.kids = n.kids.map(prune).filter(Boolean); return n.kids.length ? n : null; }
    return n;
  };
  L.tree = prune(L.tree);
  return L;
}
/** The saved layout if it is whole and sane (every panel exactly once, in the tree or hidden; panels added since it was saved are put at their default spot), else null. `width`: the workspace's width in px. */
export function validate(L, width) {
  try {
    if (!L || L.v !== 1 || !Array.isArray(L.hidden)) return null;
    L = retire(JSON.parse(JSON.stringify(L)));
    const seen = new Set();
    let count = 0;
    const take = (id) => { if (!IDS.includes(id) || seen.has(id)) throw 0; seen.add(id); };
    const walk = (n, depth) => {
      if (!n || typeof n !== 'object' || depth > 6 || ++count > 30 || !(n.w > 0) || !isFinite(n.w)) throw 0;
      if (n.t === 'g') { if (!Array.isArray(n.panels) || !n.panels.length) throw 0; n.panels.forEach(take); if (!n.panels.includes(n.active)) throw 0; }
      else if (n.t === 's') { if (!['row', 'col'].includes(n.dir) || !Array.isArray(n.kids) || !n.kids.length) throw 0; n.kids.forEach((k) => walk(k, depth + 1)); }
      else throw 0;
    };
    if (L.tree) walk(L.tree, 0);
    L.hidden.forEach(take);
    const late = IDS.filter((id) => !seen.has(id));
    if (late.some((id) => !ADDED.includes(id))) return null;
    const pref = (n) => (n.pref > 0 && isFinite(n.pref) ? { pref: +n.pref } : {});
    const clone = (n) => n.t === 'g'
      ? { t: 'g', panels: [...n.panels], active: n.active, w: +n.w, ...(n.collapsed === true ? { collapsed: true } : {}), ...pref(n) }
      : { t: 's', dir: n.dir, w: +n.w, kids: n.kids.map(clone), ...pref(n) };
    const out = normalize({ v: 1, hidden: [...L.hidden], tree: L.tree ? clone(L.tree) : null });
    for (const id of late) showPanel(out, id, width, true);
    return out;
  } catch { return null; }
}
export function detach(L, id) {
  L.hidden = L.hidden.filter((x) => x !== id);
  const g = groupOf(L, id);
  if (g) { g.panels = g.panels.filter((p) => p !== id); if (g.active === id) g.active = g.panels[0]; }
  return normalize(L);
}
/** Move a panel. target: { kind: 'tab', g, index } | { kind: 'edge', g, edge } (split that group) | { kind: 'root', edge } (the workspace's edge). */
export function dockPanel(L, id, tg) {
  if (tg.kind === 'tab' && tg.g.panels.includes(id)) { const o = tg.g.panels.indexOf(id); if (o < tg.index) tg.index--; }
  detach(L, id);
  const ng = grp([id], .3);
  if (tg.kind === 'tab') {
    const g = tg.g;
    g.panels.splice(Math.max(0, Math.min(tg.index ?? g.panels.length, g.panels.length)), 0, id);
    g.active = id; delete g.collapsed;
  } else {
    const dir = tg.edge === 'left' || tg.edge === 'right' ? 'row' : 'col', before = tg.edge === 'left' || tg.edge === 'top';
    if (tg.kind === 'root') {
      const r = L.tree;
      if (!r) { ng.w = 1; L.tree = ng; }
      else if (r.t === 's' && r.dir === dir) { ng.w = .24; if (before) r.kids.unshift(ng); else r.kids.push(ng); }
      else { ng.w = .25; r.w = .75; L.tree = { t: 's', dir, w: 1, kids: before ? [ng, r] : [r, ng] }; }
    } else {
      const g = tg.g, p = parentOf(L, g);
      if (p && p.dir === dir) { g.w /= 2; ng.w = g.w; p.kids.splice(p.kids.indexOf(g) + (before ? 0 : 1), 0, ng); }
      else { const s = { t: 's', dir, w: g.w, kids: before ? [ng, g] : [g, ng] }; g.w = ng.w = .5; if (p) p.kids[p.kids.indexOf(g)] = s; else L.tree = s; }
    }
  }
  return normalize(L);
}
export function hidePanel(L, id) { detach(L, id); L.hidden.push(id); return L; }
/** Bring a hidden panel back to its place. width: the workspace's px width; quiet: a panel that joins a tab group stays behind the tab that is in front. */
export function showPanel(L, id, width, quiet = false) {
  const [edge, ref] = SPOT[id] || [], g = ref && groupOf(L, ref), tg = groupOf(L, TAB_WITH[id]), front = tg?.active;
  dockPanel(L, id, tg ? { kind: 'tab', g: tg, index: 0 } : g ? { kind: 'edge', g, edge } : { kind: 'root', edge: ROOT_SPOT[id] });
  if (tg && quiet) tg.active = front;
  const ng = groupOf(L, id), p = ng && parentOf(L, ng), px = WIDE[id];
  if (px && p && p.dir === 'row' && width > px * 2) { // give it its width, not a share of the others
    ng.pref = px;
    ng.w = px / (width - px) * p.kids.reduce((a, k) => a + (k === ng ? 0 : k.w), 0);
    normalize(L);
  }
  return L;
}

// ---- the DOM ----
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const HEAD = 34, RAIL = 30, SPL = 6, MIN = { w: 160, h: 90 }, FIX = { w: RAIL, h: HEAD };
function minOf(n, dim) { // the least room a node needs along w / h
  if (n.t === 'g') return MIN[dim];
  const along = (n.dir === 'row') === (dim === 'w');
  const ks = n.kids.map((k) => (k.t === 'g' && k.collapsed && along ? FIX[dim] : minOf(k, dim)));
  return along ? ks.reduce((a, b) => a + b, 0) + SPL * (ks.length - 1) : Math.max(...ks);
}
const ARROW = { row: ['◂', '▸'], col: ['▴', '▾'] }; // pointing the way a panel folds away: [first child, the rest]

/**
 * root: .dock (holds .dock-tree and .dock-layer with the panels). saved: the stored layout (any junk is fine).
 * save(layout) stores it; menuAt(anchor, items) opens a menu; locked() is true while presenting; changed() runs after every re-dock.
 */
export function initDock({ root, saved, save, menuAt, locked = () => false, changed = () => {} }) {
  const treeEl = root.querySelector('.dock-tree'), layer = root.querySelector('.dock-layer');
  const panelEl = Object.fromEntries(IDS.map((id) => [id, layer.querySelector(`[data-panel="${id}"]`)]));
  const hint = el('div', 'dock-drop'); hint.hidden = true; root.appendChild(hint);
  let L = validate(saved, root.clientWidth) || defaultLayout();
  let groupEls = new Map(), slots = new Map();
  const slotRO = new ResizeObserver(() => sync());

  const persist = () => save(JSON.parse(JSON.stringify({ v: 1, hidden: L.hidden, tree: L.tree })));
  const commit = () => { render(); persist(); changed(); };

  function sync() { // put each panel over its slot
    const R = root.getBoundingClientRect(), shown = new Set();
    for (const [g, slot] of slots) {
      if (!slot) continue;
      const r = slot.getBoundingClientRect();
      for (const id of g.panels) {
        const p = panelEl[id];
        shown.add(id);
        p.classList.remove('off');
        p.classList.toggle('bg', id !== g.active);
        const css = `${Math.round(r.left - R.left)}px ${Math.round(r.top - R.top)}px ${Math.round(r.width)}px ${Math.round(r.height)}px`;
        if (p.dataset.rect !== css) { p.dataset.rect = css; const [l, t, w, h] = css.split(' '); Object.assign(p.style, { left: l, top: t, width: w, height: h }); }
      }
    }
    for (const id of IDS) if (!shown.has(id)) panelEl[id].classList.add('off');
  }

  function render() {
    groupEls = new Map(); slots = new Map(); slotRO.disconnect();
    treeEl.replaceChildren(L.tree ? build(L.tree, null) : el('div', 'dock-empty', 'Every panel is hidden. Bring them back from the Layout menu.'));
    sync();
  }
  function build(n, parent) {
    const e = n.t === 'g' ? buildGroup(n, parent) : buildSplit(n);
    if (parent) {
      const folded = n.t === 'g' && n.collapsed, row = parent.dir === 'row';
      e.style.flex = folded ? 'none' : `${n.w * 1000} 1 0px`;
      if (folded) e.style[row ? 'width' : 'height'] = (row ? RAIL : HEAD) + 'px';
      if (!(folded && row)) e.style.minWidth = minOf(n, 'w') + 'px';
      if (!(folded && !row)) e.style.minHeight = minOf(n, 'h') + 'px';
    } else e.style.flex = '1 1 0';
    return e;
  }
  function buildSplit(n) {
    const e = el('div', 'dock-split d-' + n.dir), els = [];
    n.kids.forEach((k, i) => {
      const c = build(k, n);
      if (i) e.appendChild(gutter(n, i, els));
      e.appendChild(c); els.push(c);
    });
    return e;
  }
  function gutter(p, i, els) { // between kids i-1 and i
    const a = p.kids[i - 1], b = p.kids[i], g = el('div', 'dock-gutter d-' + p.dir), row = p.dir === 'row';
    const folded = (n) => n.t === 'g' && n.collapsed;
    if (folded(a) || folded(b)) g.classList.add('off');
    g.title = 'Drag to resize · double-click to reset';
    const px = (e) => (row ? e.getBoundingClientRect().width : e.getBoundingClientRect().height);
    const apply = (ea, eb, na, tot) => { const ws = a.w + b.w; a.w = ws * na / tot; b.w = ws - a.w; ea.style.flexGrow = a.w * 1000; eb.style.flexGrow = b.w * 1000; sync(); };
    g.addEventListener('pointerdown', (e) => {
      if (e.button || locked()) return;
      e.preventDefault(); try { g.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ } g.classList.add('drag'); document.body.classList.add('dock-dragging');
      const ea = els[i - 1], eb = ea.nextSibling.nextSibling, A = px(ea), tot = A + px(eb), p0 = row ? e.clientX : e.clientY;
      const lo = minOf(a, row ? 'w' : 'h'), hi = tot - minOf(b, row ? 'w' : 'h');
      const move = (ev) => apply(ea, eb, Math.max(lo, Math.min(hi, A + (row ? ev.clientX : ev.clientY) - p0)), tot);
      const up = () => { g.removeEventListener('pointermove', move); g.classList.remove('drag'); document.body.classList.remove('dock-dragging'); persist(); changed(); };
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', up, { once: true });
      g.addEventListener('pointercancel', up, { once: true });
    });
    g.addEventListener('dblclick', () => { // back to the size the layout was made with (else half and half)
      if (locked()) return;
      const ea = els[i - 1], eb = ea.nextSibling.nextSibling, tot = px(ea) + px(eb);
      const na = a.pref ? a.pref : b.pref ? tot - b.pref : tot / 2;
      apply(ea, eb, Math.max(minOf(a, row ? 'w' : 'h'), Math.min(tot - minOf(b, row ? 'w' : 'h'), na)), tot);
      persist(); changed();
    });
    return g;
  }
  function buildGroup(g, parent) {
    const e = el('div', 'dock-group' + (g.collapsed ? ' collapsed' : '')), row = parent?.dir === 'row';
    const rail = g.collapsed && row, head = el('div', 'dock-head' + (rail ? ' rail' : ''));
    const open = (id) => { if (g.active === id && !g.collapsed) return; g.active = id; delete g.collapsed; commit(); };
    // tabs: dragging one re-docks that panel; just clicking one shows it (and unfolds the group)
    const tabs = el('div', 'dock-tabs');
    for (const id of g.panels) {
      const t = el('div', 'dock-tab' + (id === g.active ? ' active' : ''), TITLES[id]);
      t.dataset.id = id;
      t.addEventListener('pointerdown', (ev) => startDrag(ev, id, () => open(id)));
      tabs.appendChild(t);
    }
    head.appendChild(tabs);
    head.addEventListener('pointerdown', (ev) => { if (ev.target === head || ev.target === tabs) startDrag(ev, g.active, () => { if (g.collapsed) open(g.active); }); });
    const more = el('button', 'dock-btn', '⋯'); more.title = 'Dock, hide…';
    more.onclick = () => { if (!locked()) menuAt(more, panelMenu(g.active)); };
    head.appendChild(more);
    const close = el('button', 'dock-btn dock-close', '×'); close.title = `Close ${TITLES[g.active]} (bring it back from the Layout menu)`;
    close.onclick = () => { if (!locked()) { hidePanel(L, g.active); commit(); } };
    head.appendChild(close);
    const sibs = parent ? parent.kids : [], last = parent && parent.kids[parent.kids.length - 1] === g;
    const canFold = parent && (g.collapsed || sibs.some((s) => s !== g && !(s.t === 'g' && s.collapsed)));
    if (canFold) {
      const pair = ARROW[parent.dir], toward = last ? pair[1] : pair[0], back = last ? pair[0] : pair[1];
      const c = el('button', 'dock-btn dock-fold', g.collapsed ? back : toward);
      c.title = g.collapsed ? 'Expand' : 'Collapse to the edge';
      c.onclick = () => { if (locked()) return; if (g.collapsed) delete g.collapsed; else g.collapsed = true; commit(); };
      head.appendChild(c);
    }
    e.appendChild(head);
    groupEls.set(g, e);
    if (g.collapsed) slots.set(g, null);
    else { const s = el('div', 'dock-slot'); e.appendChild(s); slots.set(g, s); slotRO.observe(s); }
    return e;
  }

  // ---- menus ----
  const dockTo = (id, edge) => { dockPanel(L, id, { kind: 'root', edge }); commit(); };
  const panelMenu = (id) => [
    { label: 'Dock left', run: () => dockTo(id, 'left') }, { label: 'Dock right', run: () => dockTo(id, 'right') },
    { label: 'Dock top', run: () => dockTo(id, 'top') }, { label: 'Dock bottom', run: () => dockTo(id, 'bottom') },
    null, { label: `Hide ${TITLES[id]}`, run: () => { hidePanel(L, id); commit(); } },
  ];
  const layoutMenu = () => [
    { note: 'Panels: click to show or close' },
    ...IDS.map((id) => ({ label: (L.hidden.includes(id) ? '  ' : '✓ ') + TITLES[id], run: () => api.toggle(id) })),
    null, { label: 'Reset layout', run: () => api.reset() },
    null, { note: "Drag a panel's title onto the top or bottom half of another panel to stack them, onto its sides to put them side by side, or onto its middle (or its title) to make tabs." },
  ];

  // ---- dragging a panel by its title ----
  function startDrag(e, id, click) {
    if (e.button !== 0 || locked()) return;
    const sx = e.clientX, sy = e.clientY, cap = e.currentTarget;
    let live = false, tg = null, ghost = null;
    try { cap.setPointerCapture(e.pointerId); } catch { /* gone */ }
    const end = () => { cap.removeEventListener('pointermove', move); cap.removeEventListener('pointerup', up); cap.removeEventListener('pointercancel', cancel); removeEventListener('keydown', key, true); ghost?.remove(); hint.hidden = true; document.body.classList.remove('dock-dragging'); };
    const move = (ev) => {
      if (!live) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        live = true; document.body.classList.add('dock-dragging');
        ghost = el('div', 'dock-ghost', TITLES[id]); document.body.appendChild(ghost);
      }
      ghost.style.left = ev.clientX + 12 + 'px'; ghost.style.top = ev.clientY + 12 + 'px';
      tg = hit(ev.clientX, ev.clientY, id);
      showHint(tg);
    };
    const up = () => { end(); if (!live) return click?.(); if (tg) { dockPanel(L, id, tg); commit(); } };
    const cancel = () => end();
    const key = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); tg = null; end(); } };
    cap.addEventListener('pointermove', move);
    cap.addEventListener('pointerup', up);
    cap.addEventListener('pointercancel', cancel);
    addEventListener('keydown', key, true);
  }
  /**
   * Where a dragged panel would land, for the pointer at x, y. The outer 14 px of the workspace: that edge of the window. Over another panel:
   * its title bar makes a tab group; its body is cut into a middle (a tab) and four wedges (split it: the new panel goes above, below, left
   * or right of it, taking half). A folded title bar: its top half stacks the panel above it, the bottom half below it.
   */
  function hit(x, y, id) {
    const R = root.getBoundingClientRect();
    if (x < R.left || x > R.right || y < R.top || y > R.bottom) return null;
    const dl = x - R.left, dr = R.right - x, dt = y - R.top, db = R.bottom - y, m = Math.min(dl, dr, dt, db);
    if (m < 14) { const edge = m === dl ? 'left' : m === dr ? 'right' : m === dt ? 'top' : 'bottom'; return { kind: 'root', edge, label: `Dock at the ${edge} edge of the window` }; }
    for (const [g, ge] of groupEls) {
      const r = ge.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      if (g.panels.length === 1 && g.panels[0] === id) return null; // itself
      const head = ge.querySelector('.dock-head'), hr = head.getBoundingClientRect(), rail = head.classList.contains('rail'), name = TITLES[g.active];
      const asTab = () => {
        const tabs = [...ge.querySelectorAll('.dock-tab')];
        let index = g.panels.length;
        if (y < hr.bottom || rail) { index = 0; tabs.forEach((t, k) => { const b = t.getBoundingClientRect(); if ((rail ? y : x) > (rail ? b.top + b.height / 2 : b.left + b.width / 2)) index = k + 1; }); } // on the title bar: between the tabs
        return { kind: 'tab', g, index, rect: r, label: `Add as a tab with ${name}` };
      };
      const split = (edge) => ({ kind: 'edge', g, edge, rect: r, label: { left: `Dock left of ${name}`, right: `Dock right of ${name}`, top: `Dock above ${name}`, bottom: `Dock below ${name}` }[edge] });
      if (g.collapsed) return rail ? asTab() : split(y < r.top + r.height / 2 ? 'top' : 'bottom');
      if (y < hr.bottom) return asTab();
      const bh = r.bottom - hr.bottom, u = (x - r.left) / r.width - .5, v = (y - hr.bottom) / bh - .5;
      if (Math.abs(u) < .2 && Math.abs(v) < .2) return asTab();
      return split(Math.abs(u) > Math.abs(v) ? (u < 0 ? 'left' : 'right') : (v < 0 ? 'top' : 'bottom'));
    }
    return null;
  }
  function showHint(tg) {
    if (!tg) { hint.hidden = true; return; }
    const R = root.getBoundingClientRect();
    let r = tg.rect || R, x = r.left, y = r.top, w = r.width, h = r.height;
    if (tg.kind === 'root') { const e = tg.edge, v = e === 'left' || e === 'right'; w = v ? R.width * .28 : R.width; h = v ? R.height : R.height * .3; x = e === 'right' ? R.right - w : R.left; y = e === 'bottom' ? R.bottom - h : R.top; }
    else if (tg.kind === 'edge') { const e = tg.edge; if (e === 'left' || e === 'right') { w /= 2; if (e === 'right') x += w; } else { h /= 2; if (e === 'bottom') y += h; } }
    hint.className = 'dock-drop ' + tg.kind;
    hint.replaceChildren(...(tg.label ? [el('span', 'dock-drop-label', tg.label)] : []));
    Object.assign(hint.style, { left: x - R.left + 'px', top: y - R.top + 'px', width: w + 'px', height: h + 'px' });
    hint.hidden = false;
  }

  const api = {
    sync, render,
    layout: () => L,
    isShown: (id) => !L.hidden.includes(id),
    /** Make a panel visible: shown, unfolded and the front tab. */
    reveal(id) {
      if (locked()) return;
      let again = false;
      if (L.hidden.includes(id)) { showPanel(L, id, root.clientWidth); again = true; }
      const g = groupOf(L, id);
      if (g && (g.collapsed || g.active !== id)) { delete g.collapsed; g.active = id; again = true; }
      if (again) commit();
    },
    /** Bring a panel's tab to the front of its group (a hidden or collapsed panel is left as it is). */
    front(id) {
      const g = groupOf(L, id);
      if (locked() || !g || g.collapsed || g.active === id) return;
      g.active = id; commit();
    },
    toggle(id) { if (locked()) return; if (L.hidden.includes(id)) showPanel(L, id, root.clientWidth); else hidePanel(L, id); commit(); },
    reset() { if (locked()) return; L = defaultLayout(); commit(); },
    menu: (anchor) => { if (!locked()) menuAt(anchor, layoutMenu()); },
  };
  new ResizeObserver(() => { sync(); changed(); }).observe(root);
  render();
  return api;
}
