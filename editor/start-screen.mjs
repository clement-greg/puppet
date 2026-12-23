// The start screen: the last shows used, and under them the shows on the server as files in folders (open, select, drag, cut, copy, paste,
// rename, delete to the trash, undo). Shown in a new tab or window, and when the open show is closed.

import { $, uid } from './util.mjs';
import { compositions, saveT, saving, setCompositions, setSaving } from './state.mjs';
import { remember, settings } from './store.mjs';
import { menuAt, ui } from './lightbox.mjs';
import { OPEN_SHOW, PAGE_ID, blankShow, fetchShows, freeShowPath, joinPath, save, saveStatus, showBase, showFolder, showPaths, showSafe, showStamp } from './shows.mjs';
import { writeShows } from './history.mjs';
import { copyShowAssets } from './project-assets.mjs';
import { toast } from './scenes-panel.mjs';
import { drawThumbs, stopThumbs, thumbUrl } from './thumbs.mjs';
import { adoptShow, newShow, openComposition } from './shows-menu.mjs';

const MIME = 'application/x-puppetmaster-shows';
const mac = /Mac|iP(hone|ad)/.test(navigator.platform);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
const when = (c) => c.updated || showStamp.get(c) || c.created || 0;
const inside = (p, folder) => p.startsWith(folder + '/');
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
/** A show's name as a file: its own, or the file's where they differ ("Untitled show (2)"). */
const fileName = (c) => { const b = showBase(showPaths.get(c) || ''); return !b || b === showSafe(c.name) ? c.name || 'Untitled show' : b; };

let startEl = null;
let folder = ''; // the one listed
let folders = []; // every folder on the server
let trash = null; // the deleted shows, while they are what is listed
let items = []; // what is listed: { key, folder: true | false, path, name, c }
let selected = new Set(), anchor = null, active = null; // keys: what is picked, where a Shift+click range starts, and the one the arrow keys move from
let sort = { by: 'name', down: false };
let clip = null; // cut or copied: { cut, items: [{ folder, path, id }] }
let undos = []; // [{ label, run }]
let renaming = null, dragged = null, typed = '', typedAt = 0;

export const startUp = () => !!startEl;
/** The folder being looked at: where a new or imported show goes. */
export const startFolder = () => (trash ? '' : folder);
/** One of the server's show calls: its answer, or an error with what it said. */
async function call(url, body) {
  const r = await fetch('/api/shows' + url, { headers: { 'X-Page': PAGE_ID, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `the server said ${r.status}`);
  return d;
}
/** Write what is waiting to be saved first: a save under way knows only a show's old place, and would put it back there. */
async function settle() { clearTimeout(saveT); setSaving(saving.then(() => writeShows())); await saving; }
const errorsOf = (list) => { if (list?.length) ui.alert(list.join('\n'), 'Not all of it worked'); };

// ---- what is there ----
function setFolders(list) {
  const all = new Set(list);
  for (const c of compositions) for (let f = showFolder(showPaths.get(c) || ''); f; f = showFolder(f)) all.add(f); // (and those of shows not saved yet)
  folders = [...all];
  while (folder && !all.has(folder)) folder = showFolder(folder);
}
async function loadFolders() { try { setFolders((await call('/folder')).folders); } catch { setFolders(folders); } render(); }
const folderItem = (path) => ({ key: 'f:' + path, folder: true, path, name: showBase(path) });
const showItem = (c) => ({ key: 's:' + c.id, folder: false, path: showPaths.get(c) || '', name: fileName(c), c });
const showsIn = (f) => compositions.filter((c) => inside(showPaths.get(c) || '', f));
const newest = (it) => (it.folder ? Math.max(0, ...showsIn(it.path).map(when)) : when(it.c));
const size = (it) => (it.folder ? showsIn(it.path).length : (it.c.scenes || []).length);
function listed() {
  const q = $('.st-find', startEl).value.trim().toLowerCase();
  const here = (p) => (q ? showBase(p).toLowerCase().includes(q) && (!folder || inside(p, folder)) : showFolder(p) === folder);
  const order = (a, b) => ((sort.by === 'name' ? byName(a, b) : (sort.by === 'date' ? newest : size)(a) - (sort.by === 'date' ? newest : size)(b)) || byName(a, b)) * (sort.down ? -1 : 1);
  return [...folders.filter(here).map(folderItem).sort(order),
    ...compositions.map(showItem).filter((x) => (q ? here(x.path) || (x.name.toLowerCase().includes(q) && (!folder || inside(x.path, folder))) : here(x.path))).sort(order)];
}
const picked = () => items.filter((x) => selected.has(x.key));
/** Those not inside a folder that is also among them (it takes them along). */
const tops = (list) => list.filter((x) => !list.some((y) => y.folder && y !== x && inside(x.path, y.path)));
const say = (list) => (list.length === 1 ? `"${list[0].name || showBase(list[0].path)}"` : plural(list.length, 'item'));

// ---- changes to it ----
function undoable(label, run) { undos.push({ label, run }); if (undos.length > 50) undos.shift(); }
async function undo() {
  const u = undos.pop();
  if (!u) { toast('Nothing to undo.'); return; }
  try { await u.run(); toast(`Undone: ${u.label}.`); } catch (e) { ui.alert('That could not be undone: ' + e.message, 'Undo'); }
}
const undoButton = (u) => ({ label: 'Undo', run: () => { if (undos.at(-1) === u) undo(); else if (undos.includes(u)) { undos.splice(undos.indexOf(u), 1); undos.push(u); undo(); } } });
/** Move or rename on the server: moves [{ from, to, folder }], whole paths. Answers those that were, as they ended up. */
async function moveOnServer(moves) {
  await settle();
  const { moved, errors } = await call('/move', { items: moves });
  for (const m of moved) {
    const at = (p) => (m.folder ? (p === m.from ? m.to : inside(p, m.from) ? m.to + p.slice(m.from.length) : p) : p);
    for (const c of compositions) { const p = showPaths.get(c) || ''; if (m.folder ? inside(p, m.from) : p === m.from) showPaths.set(c, m.folder ? at(p) : m.to); }
    folders = folders.map(at);
    folder = at(folder);
    if (m.folder) selected = new Set([...selected].map((k) => (k === 'f:' + m.from ? 'f:' + m.to : k)));
    if (clip) for (const x of clip.items) x.path = m.folder ? at(x.path) : x.path === m.from ? m.to : x.path;
  }
  errorsOf(errors);
  await loadFolders();
  return moved;
}
const backOf = (moved) => moved.map((m) => ({ from: m.to, to: m.from, folder: m.folder })).reverse();
/** Can these go in that folder? Not where they are already, and a folder not into itself. */
const movable = (list, to) => tops(list).filter((x) => showFolder(x.path) !== to && !(x.folder && (x.path === to || inside(to, x.path))));
async function moveTo(list, to) {
  const go = movable(list, to);
  if (!go.length) return;
  try {
    const moved = await moveOnServer(go.map((x) => ({ from: x.path, to: joinPath(to, showBase(x.path)), folder: x.folder })));
    if (!moved.length) return;
    if (to === folder) { // (pasted here: they are what is picked now)
      const ids = go.filter((x) => !x.folder).map((x) => 's:' + (x.c?.id || x.id));
      selected = new Set([...ids, ...moved.filter((m) => m.folder).map((m) => 'f:' + m.to)]); active = anchor = [...selected][0]; render();
    }
    undoable(`move ${say(go)}`, () => moveOnServer(backOf(moved)));
    const other = moved.length === 1 && showBase(moved[0].to) !== showBase(moved[0].from) ? ` as "${showBase(moved[0].to)}", as that name was taken` : '';
    toast(`Moved ${say(go)} to ${to ? `"${showBase(to)}"` : 'Shows'}${other}.`, undoButton(undos.at(-1)));
  } catch (e) { ui.alert('Not moved: ' + e.message, 'Move'); }
}
async function copyTo(list, to) {
  const made = [], madeFolders = [];
  const copy = (c, at) => {
    const same = at === showFolder(showPaths.get(c) || ''), n = { ...structuredClone(c), id: uid(), name: (c.name || 'Untitled show') + (same ? ' (copy)' : ''), created: Date.now(), updated: Date.now() };
    showPaths.set(n, freeShowPath(at, n.name));
    compositions.push(n); made.push([c, n]);
    return 's:' + n.id;
  };
  try {
    const keys = [];
    for (const x of tops(list)) {
      if (!x.folder) { const c = compositions.find((y) => y.id === x.id); if (c) keys.push(copy(c, to)); continue; }
      const from = showsIn(x.path).map((c) => [c, showFolder(showPaths.get(c))]), subs = folders.filter((f) => inside(f, x.path)); // (as they are now: the copy may land inside)
      const root = freeFolder(to, showBase(x.path) + (showFolder(x.path) === to ? ' (copy)' : ''));
      for (const f of [root, ...subs.map((s) => root + s.slice(x.path.length))]) { await call('/folder', { path: f }); madeFolders.push(f); folders.push(f); }
      for (const [c, at] of from) copy(c, root + at.slice(x.path.length));
      keys.push('f:' + root);
    }
    if (!keys.length) { toast('What was copied is not there any more.'); return; }
    save(); await settle();
    selected = new Set(keys); active = anchor = keys[0];
    await loadFolders();
    undoable(`copy ${say(list)}`, () => trashThem(made.map(([, n]) => n), madeFolders));
    toast(`Copied ${say(list)}.`, undoButton(undos.at(-1)));
    for (const [c, n] of made) await copyShowAssets(c, n);
  } catch (e) { await loadFolders(); ui.alert('Not all of it was copied: ' + e.message, 'Copy'); }
}
/** Shows and folders to the server's trash: { files, folders }, to put them back with. */
async function trashThem(shows, dirs) {
  await settle();
  const paths = shows.filter((c) => !dirs.some((f) => inside(showPaths.get(c) || '', f))).map((c) => showPaths.get(c)).filter(Boolean);
  const top = dirs.filter((f) => !dirs.some((g) => inside(f, g)));
  const out = await call('/trash', { shows: paths, folders: top });
  const got = await fetchShows(), there = new Set(got.shows.map((x) => x.comp.id));
  const gone = compositions.filter((c) => !there.has(c.id) && (shows.includes(c) || top.some((f) => inside(showPaths.get(c) || '', f))));
  setCompositions(compositions.filter((c) => !gone.includes(c)));
  remember('recent', (settings.recent || []).filter((id) => !gone.some((c) => c.id === id)));
  save();
  setFolders(got.folders); render();
  errorsOf(out.errors);
  return { files: out.files, folders: out.folders };
}
let deleting = false;
async function deleteItems(list) {
  if (deleting) return;
  deleting = true;
  try { await deleteThem(list); } finally { deleting = false; }
}
async function deleteThem(list) {
  const go = tops(list), dirs = go.filter((x) => x.folder).map((x) => x.path), shows = go.filter((x) => !x.folder).map((x) => x.c);
  if (!go.length) return;
  const n = shows.length + dirs.reduce((a, f) => a + showsIn(f).length, 0);
  if (n > 1 && !(await ui.confirm(`Move ${say(go)}${dirs.length ? ` (${plural(n, 'show')})` : ''} to the trash? You can put ${go.length === 1 ? 'it' : 'them'} back from Trash.`, { title: 'Delete', ok: 'Move to trash', danger: true }))) return;
  const at = items.findIndex((x) => x.key === go[0].key);
  try {
    const got = await trashThem(shows, dirs);
    const next = items[Math.min(Math.max(at, 0), items.length - 1)];
    selected = new Set(next ? [next.key] : []); active = anchor = next?.key || null;
    render();
    if (!got.files.length && !got.folders.length) return;
    undoable(`delete ${say(go)}`, () => restore(got));
    toast(`${go.length === 1 ? say(go) + ' is' : plural(go.length, 'item') + ' are'} in the trash.`, undoButton(undos.at(-1)));
  } catch (e) { ui.alert('Not deleted: ' + e.message, 'Delete'); await loadFolders(); }
}
/** Put shows in the trash back ({ files, folders }: trashThem's answer). */
async function restore(what) {
  const { shows } = await call('/restore', what), got = await fetchShows();
  const back = shows.map((s) => got.shows.find((x) => x.path === s.path)).filter(Boolean).map(adoptShow);
  save();
  setFolders(got.folders);
  if (trash) await loadTrash(); else { selected = new Set(back.map((c) => 's:' + c.id)); render(); }
  return back;
}
const freeFolder = (at, name) => { const has = new Set(folders.map((f) => f.toLowerCase())); for (let i = 1; ; i++) { const p = joinPath(at, name + (i > 1 ? ` (${i})` : '')); if (!has.has(p.toLowerCase())) return p; } };
/** A new folder here, its name ready to type; the items given (if any) go in it. */
async function newFolder(list = []) {
  try {
    const p = freeFolder(folder, 'New folder');
    $('.st-find', startEl).value = '';
    await call('/folder', { path: p });
    folders.push(p);
    if (list.length) await moveTo(list, p); else undoable('new folder', () => trashThem([], [p]));
    pick('f:' + p); render(); rename();
  } catch (e) { ui.alert('The folder was not made: ' + e.message, 'New folder'); }
}
/** Type a new name in the row itself. */
function rename() {
  const it = items.find((x) => x.key === active && selected.has(x.key)) || picked()[0], b = it && rowOf(it.key)?.querySelector('b');
  if (!b) return;
  const input = Object.assign(document.createElement('input'), { className: 'fb-rename', value: it.name, spellcheck: false, autocomplete: 'off' });
  input.setAttribute('aria-label', 'New name');
  let done = false;
  const finish = async (keep) => {
    if (done) return;
    done = true; renaming = null;
    const name = input.value.trim();
    render(); focusList();
    if (!keep || !name || name === it.name) return;
    if (/[<>:"|?*\/\\\x00-\x1f]|^\./.test(name) || name.length > 100) { ui.alert('A name can\'t start with a dot, have / \\ < > : " | ? * in it, or be longer than 100 letters.', 'Rename'); return; }
    const to = joinPath(showFolder(it.path), name);
    const taken = (p) => p !== it.path && p.toLowerCase() === to.toLowerCase() && to.toLowerCase() !== it.path.toLowerCase();
    if (it.folder ? folders.some(taken) : compositions.some((c) => taken(showPaths.get(c) || ''))) { ui.alert(`There is already ${it.folder ? 'a folder' : 'a show'} called "${name}" here.`, 'Rename'); return; }
    try {
      if (it.folder) {
        const moved = await moveOnServer([{ from: it.path, to, folder: true }]);
        if (moved.length) undoable(`rename "${it.name}"`, () => moveOnServer(backOf(moved)));
      } else {
        const was = it.c.name, set = async (n, p) => { const c = compositions.find((x) => x.id === it.c.id); if (!c) throw new Error('it is not there any more'); c.name = n; showPaths.set(c, p); save(); render(); await settle(); };
        await set(name, to);
        undoable(`rename "${it.name}"`, () => set(was, it.path));
      }
    } catch (e) { ui.alert('Not renamed: ' + e.message, 'Rename'); }
  };
  renaming = input;
  input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } };
  input.onblur = () => finish(true);
  for (const ev of ['pointerdown', 'click', 'dblclick']) input.addEventListener(ev, (e) => e.stopPropagation());
  b.replaceWith(input);
  rowOf(it.key).draggable = false;
  input.focus(); input.select();
}
function cutOrCopy(cut, list = picked()) {
  if (!list.length) return;
  clip = { cut, items: tops(list).map((x) => ({ folder: x.folder, path: x.path, id: x.c?.id, name: x.name })) };
  render();
  toast(`${cut ? 'Cut' : 'Copied'} ${say(clip.items)}: go to a folder and paste.`);
}
async function paste(to = folder) {
  if (!clip) return;
  const { cut, items: list } = clip;
  if (!cut) return copyTo(list, to);
  clip = null;
  if (!movable(list, to).length) render();
  await moveTo(list, to);
}

// ---- picking ----
const list = () => $('.start-list', startEl);
const rowOf = (key) => [...list().querySelectorAll('.st-row[data-key]')].find((r) => r.dataset.key === key);
const focusList = () => list().focus({ preventScroll: true });
function pick(key, { add = false, range = false } = {}) {
  if (range && anchor) {
    const a = items.findIndex((x) => x.key === anchor), b = items.findIndex((x) => x.key === key), span = items.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.key);
    selected = new Set(add ? [...selected, ...span] : span);
  } else if (add) { if (selected.has(key)) selected.delete(key); else selected.add(key); anchor = key; }
  else { selected = new Set([key]); anchor = key; }
  active = key;
  paint();
}
/** Show what is picked, without drawing the list again (a double-click or a drag needs its row to stay). */
function paint() {
  const cut = clip?.cut ? new Set(clip.items.map((x) => (x.folder ? 'f:' + x.path : 's:' + x.id))) : new Set();
  for (const r of list().querySelectorAll('.st-row[data-key]')) {
    const on = selected.has(r.dataset.key);
    r.classList.toggle('on', on); r.classList.toggle('active', r.dataset.key === active); r.classList.toggle('cut', cut.has(r.dataset.key));
    r.setAttribute('aria-selected', on);
  }
  const at = active && rowOf(active);
  if (at) list().setAttribute('aria-activedescendant', at.id); else list().removeAttribute('aria-activedescendant');
  const foot = $('.fb-foot', startEl), sel = picked();
  foot.hidden = !!trash;
  $('.fb-count', foot).textContent = sel.length ? `${sel.length} selected` : plural(items.length, 'item');
  $('.fb-acts', foot).innerHTML = '';
  const act = (label, run, title) => { const b = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: label, title }); b.onclick = run; $('.fb-acts', foot).appendChild(b); };
  const k = mac ? '⌘' : 'Ctrl+';
  if (sel.length === 1) { act('Open', () => open(sel[0]), 'Enter, or double-click'); act('Rename', rename, 'F2'); }
  if (sel.length) { act('Cut', () => cutOrCopy(true), `${k}X`); act('Copy', () => cutOrCopy(false), `${k}C`); act('Delete', () => deleteItems(sel), 'Delete'); }
  if (clip) act(`Paste ${say(clip.items)}`, () => paste(), `${k}V`);
}
function open(it) { if (it.folder) goTo(it.path); else openComposition(it.c); }
function goTo(f, sel = null) { trash = null; folder = f; $('.st-find', startEl).value = ''; selected = new Set(sel ? [sel] : []); active = anchor = sel; render(); focusList(); }
function goUp() { if (trash) goTo(folder); else if (folder) goTo(showFolder(folder), 'f:' + folder); }

function menu(e, it) {
  e.preventDefault(); e.stopPropagation();
  if (it && !selected.has(it.key)) pick(it.key);
  if (!it) { selected.clear(); paint(); }
  const sel = it ? picked() : [], into = sel.length === 1 && sel[0].folder ? sel[0] : null, x = e.clientX, y = e.clientY;
  const pasteItem = clip && { label: into ? `Paste into "${into.name}"` : 'Paste', icon: 'import', run: () => paste(into ? into.path : folder) };
  menuAt({ getBoundingClientRect: () => ({ left: x, right: x, top: y, bottom: y }) }, it ? [
    sel.length === 1 && { label: 'Open', icon: 'open', run: () => open(sel[0]) },
    sel.length === 1 && { label: 'Rename', icon: 'text', run: rename },
    sel.length === 1 && showFolder(it.path) !== folder && { label: 'Show in its folder', icon: 'open', run: () => goTo(showFolder(it.path), it.key) },
    sel.length === 1 && null,
    { label: 'Cut', icon: 'close', run: () => cutOrCopy(true, sel) },
    { label: 'Copy', icon: 'duplicate', run: () => cutOrCopy(false, sel) },
    pasteItem || false,
    { label: 'Duplicate', icon: 'duplicate', run: () => copyTo(sel.map((s) => ({ ...s, id: s.c?.id })), showFolder(sel[0].path)) },
    { label: 'Put in a new folder', icon: 'new', run: () => newFolder(sel) },
    null,
    { label: 'Delete', icon: 'trash', danger: true, run: () => deleteItems(sel) },
  ].filter((m) => m !== false) : [
    { label: 'New folder', icon: 'open', run: () => newFolder() },
    { label: 'New show', icon: 'new', run: newShow },
    ...(clip ? [pasteItem] : []),
    ...(items.length ? [{ label: 'Select all', icon: 'select', run: () => { selected = new Set(items.map((s) => s.key)); paint(); focusList(); } }] : []),
    ...(undos.length ? [null, { label: `Undo ${undos.at(-1).label}`, icon: 'reset', run: undo }] : []),
  ]);
}

// ---- dragging ----
function dragFrom(row, of) {
  row.draggable = true;
  row.addEventListener('dragstart', (e) => {
    dragged = of();
    e.dataTransfer.setData(MIME, '1');
    e.dataTransfer.effectAllowed = 'move';
    const g = Object.assign(document.createElement('div'), { className: 'fb-ghost', textContent: dragged.length === 1 ? `${dragged[0].folder ? '📁' : '🎭'} ${dragged[0].name}` : plural(dragged.length, 'item') });
    document.body.appendChild(g);
    e.dataTransfer.setDragImage(g, -12, -8);
    setTimeout(() => { g.remove(); startEl?.classList.add('dragging'); }, 0);
  });
  row.addEventListener('dragend', endDrag);
}
function endDrag() { dragged = null; startEl?.classList.remove('dragging'); for (const n of startEl?.querySelectorAll('.drop') || []) n.classList.remove('drop'); }
/** What is dragged can be dropped on this: ok(items) says whether, run(items) does it. */
function dropOn(node, ok, run) {
  const over = (e) => { if (!dragged || !ok(dragged)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; node.classList.add('drop'); };
  node.addEventListener('dragenter', over);
  node.addEventListener('dragover', over);
  node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('drop'); });
  node.addEventListener('drop', (e) => { if (!dragged || !ok(dragged)) return; e.preventDefault(); e.stopPropagation(); const what = dragged; endDrag(); run(what); });
}
const dropInto = (node, path) => dropOn(node, (what) => movable(what, path).length > 0, (what) => moveTo(what, path));
/** Drag over empty space to pick what the box touches. */
function marquee(e) {
  const box = list();
  if (e.button || trash || e.pointerType === 'touch' || e.target.closest('.st-row, button, input') || e.offsetX > box.clientWidth) return;
  e.preventDefault(); focusList();
  const before = e.metaKey || e.ctrlKey || e.shiftKey ? new Set(selected) : new Set(), r0 = box.getBoundingClientRect(), x0 = e.clientX - r0.left, y0 = e.clientY - r0.top + box.scrollTop;
  selected = new Set(before); paint();
  const m = Object.assign(document.createElement('div'), { className: 'fb-marquee' });
  const move = (ev) => {
    if (!m.parentNode) { if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return; box.appendChild(m); }
    const r = box.getBoundingClientRect(), x = Math.max(0, Math.min(ev.clientX - r.left, box.clientWidth)), y = Math.max(0, Math.min(ev.clientY - r.top, box.clientHeight)) + box.scrollTop;
    if (ev.clientY > r.bottom - 12) box.scrollTop += 10; else if (ev.clientY < r.top + 12) box.scrollTop -= 10;
    const top = Math.min(y, y0), bottom = Math.max(y, y0);
    Object.assign(m.style, { left: Math.min(x, x0) + 'px', top: top + 'px', width: Math.abs(x - x0) + 'px', height: bottom - top + 'px' });
    selected = new Set(before);
    for (const row of box.querySelectorAll('.st-row[data-key]')) if (row.offsetTop < bottom && row.offsetTop + row.offsetHeight > top) selected.add(row.dataset.key);
    active = anchor = [...selected].at(-1) || null;
    paint();
  };
  const up = () => { m.remove(); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
}

// ---- keys ----
/** A key pressed while the start screen is up (setupShowsMenu2: none of them reach the editor under it). */
export function startKey(e) {
  const menuUp = $('.panel-menu');
  if (menuUp) { if (e.key === 'Escape') { e.preventDefault(); menuUp.remove(); } return; }
  const cmd = mac ? e.metaKey : e.ctrlKey, k = e.key, low = k.toLowerCase(), take = () => { e.preventDefault(); return true; };
  if (cmd && low === 'z' && !e.shiftKey) { take(); undo(); return; }
  if (k === 'Backspace' && !mac && !cmd || (e.altKey || cmd) && k === 'ArrowUp') { // (a Mac's Delete key is Backspace: it deletes, below)
    take(); goUp(); return;
  }
  if (trash) return;
  const sel = picked(), i = items.findIndex((x) => x.key === active);
  if (cmd && low === 'a') { take(); selected = new Set(items.map((x) => x.key)); paint(); }
  else if (cmd && low === 'x') { take(); cutOrCopy(true); }
  else if (cmd && low === 'c') { if (sel.length) { take(); cutOrCopy(false); } }
  else if (cmd && low === 'v') { take(); paste(); }
  else if (k === 'Delete' || k === 'Backspace') { take(); if (!e.repeat) deleteItems(sel); } // (held down, it doesn't go on to the next one)
  else if (k === 'F2') { take(); rename(); }
  else if (k === 'Escape') { take(); if (clip) clip = null; else selected.clear(); paint(); }
  else if (cmd && k === 'ArrowDown') { take(); if (sel.length === 1) open(sel[0]); }
  else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(k) && items.length) {
    take();
    const to = k === 'Home' ? 0 : k === 'End' ? items.length - 1 : i < 0 ? (k === 'ArrowDown' ? 0 : items.length - 1) : Math.max(0, Math.min(items.length - 1, i + (k === 'ArrowDown' ? 1 : -1)));
    pick(items[to].key, { range: e.shiftKey }); rowOf(items[to].key).scrollIntoView({ block: 'nearest' }); focusList();
  } else if (e.target.closest?.('button')) return; // (Enter and Space press the button)
  else if (k === 'Enter') { if (sel.length === 1) { take(); open(sel[0]); } }
  else if (k.length === 1 && !cmd && !e.ctrlKey && !e.altKey && !e.metaKey) { // type the start of a name to go to it
    take();
    typed = Date.now() - typedAt > 800 ? low : typed + low; typedAt = Date.now();
    const it = items.find((x) => x.name.toLowerCase().startsWith(typed));
    if (it) { pick(it.key); rowOf(it.key).scrollIntoView({ block: 'nearest' }); }
  }
}

// ---- drawing it ----
/** A row or a card: its icon, name, a line under it, and what is at its end. */
function fill(node, icon, name, sub, ...ends) {
  node.innerHTML = '<span class="sb-ico"></span><span class="st-nm"><b></b><small></small></span>' + ends.map(() => '<span class="sb-meta"></span>').join('');
  $('.sb-ico', node).textContent = icon; $('b', node).textContent = name; $('small', node).textContent = sub;
  node.querySelectorAll('.sb-meta').forEach((m, i) => { m.textContent = ends[i]; });
  return node;
}
/** A show's picture in place of its icon, once there is one. */
function picture(node, c) {
  const src = thumbUrl(c), ico = $('.sb-ico', node);
  if (!src) return node;
  const img = Object.assign(document.createElement('img'), { src, alt: '', draggable: false, decoding: 'async' });
  img.onerror = () => { ico.classList.remove('pic'); ico.textContent = '🎭'; };
  ico.classList.add('pic'); ico.replaceChildren(img);
  return node;
}
/** The pictures that are missing or out of date, drawn while the start screen is up; each shows as soon as it is ready. */
function pictures() {
  drawThumbs({ settle: async () => { if (saveStatus.textContent === 'Saving…') await settle(); }, order: (list) => [...list].sort((a, b) => when(b) - when(a)), onNew: () => {
    if (!startEl) return;
    const by = new Map(compositions.map((c) => ['s:' + c.id, c]));
    for (const n of startEl.querySelectorAll('.st-row[data-key^="s:"], .fb-card')) { const c = by.get(n.dataset.key), u = c && thumbUrl(c); if (u && $('.sb-ico img', n)?.getAttribute('src') !== u) picture(n, c); }
  } });
}
function renderRecent() {
  const box = $('.fb-recent', startEl), last = [...compositions].sort((a, b) => when(b) - when(a)).slice(0, 3);
  $('.fb-recent-head', startEl).hidden = box.hidden = !last.length;
  box.innerHTML = '';
  for (const c of last) {
    const it = showItem(c), f = showFolder(it.path);
    const card = fill(Object.assign(document.createElement('button'), { type: 'button', className: 'fb-card', title: `Open "${it.name}"` }), '🎭', it.name, `${f ? showBase(f) + ' · ' : ''}${plural((c.scenes || []).length, 'scene')}`, fmtDate(when(c)));
    card.dataset.key = it.key;
    picture(card, c);
    card.onclick = () => openComposition(c);
    dragFrom(card, () => [it]);
    box.appendChild(card);
  }
}
function crumbs() {
  const nav = $('.fb-crumbs', startEl), parts = folder ? folder.split('/') : [];
  nav.innerHTML = '';
  if (trash) { nav.append('Trash'); return; }
  [['Shows', ''], ...parts.map((x, i) => [x, parts.slice(0, i + 1).join('/')])].forEach(([label, to], i) => {
    if (i) nav.append(' › ');
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'fb-crumb', textContent: label });
    b.onclick = () => goTo(to);
    dropInto(b, to);
    nav.appendChild(b);
  });
}
function renderTrash() {
  const box = list(), q = $('.st-find', startEl).value.trim().toLowerCase(), shown = trash.filter((x) => !q || x.name.toLowerCase().includes(q));
  items = [];
  for (const x of shown) {
    const row = fill(Object.assign(document.createElement('div'), { className: 'st-row in-trash' }), '🎭', x.name, '', `${plural(x.scenes, 'scene')} · deleted ${fmtDate(x.deleted)}`);
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'small st-restore', textContent: 'Restore', title: `Put "${x.name}" back` });
    b.onclick = async () => { b.disabled = true; try { await restore({ files: [x.file] }); toast(`"${x.name}" is back.`); } catch (e) { b.disabled = false; ui.alert('It could not be put back: ' + e.message, 'Trash'); } };
    row.appendChild(b); box.appendChild(row);
  }
  if (!shown.length) box.insertAdjacentHTML('beforeend', `<p class="hint sb-empty">${q ? 'No deleted show has that in its name.' : 'The trash is empty.'}</p>`);
}
async function loadTrash() {
  try { trash = (await call('/trash')).shows; } catch (e) { trash = null; ui.alert('The trash could not be listed: ' + e.message, 'Trash'); }
  render();
}
function render() {
  if (!startEl || renaming) return; // (a name being typed: drawn again once it is done)
  const box = list(), at = box.scrollTop, q = $('.st-find', startEl).value.trim();
  renderRecent(); crumbs();
  $('.st-trash', startEl).textContent = trash ? '← Back to shows' : '🗑 Trash';
  $('.fb-newf', startEl).hidden = !!trash;
  $('.fb-cols', startEl).hidden = !!trash;
  for (const b of startEl.querySelectorAll('.fb-cols button')) { const on = b.dataset.by === sort.by; b.classList.toggle('on', on); $('i', b).textContent = on ? (sort.down ? '▾' : '▴') : ''; }
  box.innerHTML = '';
  if (trash) { renderTrash(); paint(); return; }
  items = listed();
  selected = new Set([...selected].filter((k) => items.some((x) => x.key === k)));
  if (folder && !q) {
    const up = fill(Object.assign(document.createElement('div'), { className: 'st-row fb-up', title: 'Up a folder' }), '⬑', '..', '');
    up.onclick = goUp;
    dropInto(up, showFolder(folder));
    box.appendChild(up);
  }
  items.forEach((it, i) => {
    const n = size(it), row = fill(Object.assign(document.createElement('div'), { className: 'st-row', id: 'fb-row-' + i }), it.folder ? '📁' : '🎭', it.name, q ? showFolder(it.path).split('/').join(' › ') : '', plural(n, it.folder ? 'show' : 'scene'), fmtDate(newest(it)));
    row.dataset.key = it.key;
    if (it.c) picture(row, it.c);
    row.setAttribute('role', 'option');
    const more = Object.assign(document.createElement('button'), { type: 'button', className: 'fb-more', title: 'More', tabIndex: -1, innerHTML: '⋯' });
    more.setAttribute('aria-label', `More for "${it.name}"`);
    more.onclick = (e) => { const r = more.getBoundingClientRect(); menu({ preventDefault() {}, stopPropagation() { e.stopPropagation(); }, clientX: r.left, clientY: r.bottom }, it); };
    more.ondblclick = (e) => e.stopPropagation();
    row.appendChild(more);
    let late = false; // it was one of several picked: a click (not a drag) leaves just it
    row.onpointerdown = (e) => {
      late = false;
      if (e.button || e.target.closest('.fb-more') || e.pointerType === 'touch') return;
      const add = mac ? e.metaKey : e.ctrlKey;
      if (add || e.shiftKey) pick(it.key, { add, range: e.shiftKey });
      else if (selected.has(it.key)) late = true;
      else pick(it.key);
      focusList();
    };
    row.onclick = (e) => { if (e.pointerType === 'touch') open(it); else if (late) pick(it.key); };
    row.ondblclick = (e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) open(it); };
    row.oncontextmenu = (e) => menu(e, it);
    dragFrom(row, () => { if (!selected.has(it.key)) pick(it.key); return picked(); });
    if (it.folder) dropInto(row, it.path);
    box.appendChild(row);
  });
  if (!items.length) box.insertAdjacentHTML('beforeend', `<p class="hint sb-empty">${q ? 'Nothing here has that in its name.' : folder ? 'This folder is empty. Drag shows onto it, or cut and paste them here.' : 'No shows yet. Start a new one.'}</p>`);
  box.scrollTop = at;
  paint();
}

/** The start screen, over the editor. */
export function showStart() {
  // under it: an empty stand-in, so nothing there edits a show (a deleted one included)
  openComposition(blankShow(), true);
  try { sessionStorage.removeItem(OPEN_SHOW); } catch { /* private mode */ }
  closeStart();
  trash = null; selected = new Set(); active = anchor = null; undos = []; clip = null;
  for (const el of [$('.topbar'), $('#toolbar'), $('#dock')]) el.inert = true;
  startEl = document.createElement('div');
  startEl.className = 'start-screen';
  startEl.innerHTML = `<div class="start-card">
      <h1><span class="brand">PuppetMaster</span></h1>
      <div class="start-actions">
        <button type="button" class="primary st-new" title="A new show, in the folder below">+ New show</button>
        <button type="button" class="st-import" title="Open a show exported to a .json file">Import…</button>
      </div>
      <h2 class="fb-recent-head">Recent</h2>
      <div class="fb-recent"></div>
      <div class="start-head"><nav class="fb-crumbs" aria-label="Folder"></nav><input class="st-find" type="search" placeholder="Find a show…" spellcheck="false" autocomplete="off">
        <button type="button" class="small fb-newf" title="Make a folder in this one">+ New folder</button><button type="button" class="small st-trash" title="Deleted shows: put one back. Drop shows here to delete them"></button></div>
      <div class="fb-box">
        <div class="fb-cols"><button type="button" data-by="name">Name <i></i></button><button type="button" data-by="size">Size <i></i></button><button type="button" data-by="date">Changed <i></i></button></div>
        <div class="start-list" tabindex="0" role="listbox" aria-multiselectable="true" aria-label="Shows and folders"></div>
        <div class="fb-foot"><span class="fb-count" aria-live="polite"></span><span class="fb-acts"></span></div>
      </div>
    </div>`;
  document.body.appendChild(startEl);
  const find = $('.st-find', startEl), trashBtn = $('.st-trash', startEl);
  find.oninput = () => { selected.clear(); render(); };
  find.onkeydown = (e) => {
    if (e.key === 'Enter' && items[0]) open(items.find((x) => !x.folder) || items[0]);
    else if (e.key === 'ArrowDown' && items[0]) { e.preventDefault(); pick(items[0].key); focusList(); }
    else if (e.key === 'Escape') { e.preventDefault(); find.value = ''; render(); focusList(); }
  };
  $('.st-new', startEl).onclick = newShow;
  $('.st-import', startEl).onclick = () => $('#comp-import').click();
  $('.fb-newf', startEl).onclick = () => newFolder();
  trashBtn.onclick = () => { if (trash) goTo(folder); else { selected.clear(); find.value = ''; loadTrash(); } };
  dropOn(trashBtn, () => !trash, deleteItems);
  for (const b of startEl.querySelectorAll('.fb-cols button')) b.onclick = () => { const by = b.dataset.by; sort = { by, down: sort.by === by ? !sort.down : by !== 'name' }; render(); };
  const box = list();
  box.addEventListener('pointerdown', marquee);
  box.addEventListener('contextmenu', (e) => { if (!trash && !e.target.closest('.st-row')) menu(e, null); });
  dropOn(box, (what) => !trash && !$('.st-find', startEl).value && movable(what, folder).length > 0, (what) => moveTo(what, folder)); // (from a recent card)
  setFolders(folders);
  render(); loadFolders();
  focusList();
  pictures();
}
/** The start screen, if it is showing, lists the shows again (one was made, changed, moved or deleted elsewhere). list: the folders, if they were just fetched. */
export function refreshStart(all = null) {
  if (!startEl) return;
  if (all) setFolders(all);
  if (trash) loadTrash(); else render();
  pictures();
}
export function closeStart() {
  if (!startEl) return;
  $('.panel-menu')?.remove();
  stopThumbs();
  startEl.remove(); startEl = null; renaming = null; dragged = null;
  for (const el of [$('.topbar'), $('#toolbar'), $('#dock')]) el.inert = false;
}
