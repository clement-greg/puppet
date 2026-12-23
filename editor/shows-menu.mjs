// The Shows menu (rename, new, open, duplicate, export, import) and the start screen (which also deletes shows, and has the trash).
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { syncCaptionsButton } from './captions.mjs';
import { $, uid } from './util.mjs';
import { clipComposition, migrateScenes, newScene, voiceFrom } from './composition.mjs';
import { cleanComposition } from './animation.mjs';
import { comp, compositions, saving, setComp, setCompositions, setSelectedTrack } from './state.mjs';
import { remember, settings } from './store.mjs';
import { menuAt, ui } from './lightbox.mjs';
import { exportFrameMenu } from './frame-export.mjs';
import { OPEN_SHOW, PAGE_ID, blankShow, fetchShows, freeShowPath, joinPath, overwriteOk, save, showBase, showFolder, showKey, showPaths, showSafe, showSaved, showStamp } from './shows.mjs';
import { renderShowPath, resetHistory } from './history.mjs';
import { resetStage, syncActors } from './stage.mjs';
import { stopAll } from './playback.mjs';
import { editorFlush, palette } from './timeline.mjs';
import { selectScene } from './layers.mjs';
import { renderPuppetRows } from './voices.mjs';
import { convertBackgrounds, movedBackgrounds, renderSoundLib, renderTrackEdit } from './library.mjs';
import { copyShowAssets } from './project-assets.mjs';
import { toast } from './scenes-panel.mjs';
import {
  newPuppet,
} from '../app.js';

// ---- compositions: rename, new, open, duplicate, export, import ----
export const compName = $('#comp-name');
/** Open a show to edit. standIn: an empty show that isn't one of the shows (under the start screen): not remembered, and the start screen stays. */
export function openComposition(c, standIn = false) {
  stopAll();
  editorFlush();
  setComp(c);
  if (!standIn) {
    remember('composition', c.id);
    try { sessionStorage.setItem(OPEN_SHOW, c.id); } catch { /* private mode */ }
    closeStart();
  }
  compName.value = c.name;
  syncCaptionsButton();
  setSelectedTrack(null);
  syncActors();
  resetStage();
  palette.render();
 
  const want = c.scenes.find((s) => s.id === settings.scene);
  selectScene(want || c.scenes[0] || null);
  renderPuppetRows(); renderTrackEdit(); renderSoundLib(); // (the art list: selectScene)
  document.title = standIn ? 'PuppetMaster' : `${c.name} – PuppetMaster`;
  if (!standIn) remember('recent', [c.id, ...(settings.recent || []).filter((id) => id !== c.id)].slice(0, 6));
  renderShowPath();
  resetHistory();
}
/** A show from the server, ready to open:the one already loaded if it is (it may be newer than its file), else cleaned and added. */
export function adoptShow(x) {
  const have = compositions.find((c) => c.id === x.comp.id);
  if (have) { showPaths.set(have, x.path); return have; }
  const c = x.comp;
  showStamp.set(c, x.modified);
  c.cast ||= []; c.scenes ||= []; c.tracks ||= [];
  migrateScenes(c); cleanComposition(c); clipComposition(c);
  if (!c.cast.length) c.cast.push(newPuppet('Edgar'));
  showPaths.set(c, x.path); showSaved.set(c, showKey(c));
  compositions.push(c);
  return c;
}

/** The shows on the server, by folder: to open one, or to save this one somewhere (a name of its own, in a folder of the user's own). mode: 'open' | 'save' */
function showBrowser(mode) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'lightbox shows-dlg';
    dlg.innerHTML = `<h2>${mode === 'open' ? 'Open' : 'Save as'}</h2>
      <div class="sb-bar"><nav class="sb-crumbs"></nav><button type="button" class="small sb-newf" title="Make a folder in this one">+ New folder</button></div>
      <div class="sb-list" tabindex="0"></div>
      ${mode === 'save' ? '<label class="sb-name">Name <input spellcheck="false" autocomplete="off" title="Its name. Folder/Name saves it in a folder (made if it isn\'t there)"></label>' : ''}
      <p class="lb-error" hidden></p>
      <div class="row lb-buttons"><button type="button" class="sb-cancel">Cancel</button><button type="button" class="primary sb-ok">${mode === 'open' ? 'Open' : 'Save'}</button></div>`;
    document.body.appendChild(dlg);
    const list = $('.sb-list', dlg), err = $('.lb-error', dlg), okBtn = $('.sb-ok', dlg), nameIn = $('.sb-name input', dlg);
    let data = { shows: [], folders: [] }, folder = showFolder(showPaths.get(comp) || ''), pick = null, done = false;
    const finish = (v) => { if (done) return; done = true; dlg.close(); dlg.remove(); resolve(v); };
    const say = (m) => { err.textContent = m || ''; err.hidden = !m; };
    const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
    function render() {
      const crumbs = $('.sb-crumbs', dlg), parts = folder ? folder.split('/') : [];
      crumbs.innerHTML = '';
      [['Shows', ''], ...parts.map((x, i) => [x, parts.slice(0, i + 1).join('/')])].forEach(([label, to], i) => {
        if (i) crumbs.append(' › ');
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'sb-crumb', textContent: label });
        b.onclick = () => { folder = to; pick = null; render(); };
        crumbs.appendChild(b);
      });
      const inHere = (p) => showFolder(p) === folder;
      const subs = data.folders.filter(inHere).sort((a, b) => a.localeCompare(b));
      const shows = data.shows.filter((x) => inHere(x.path)).sort((a, b) => showBase(a.path).localeCompare(showBase(b.path)));
      list.innerHTML = '';
      if (folder) {
        const up = Object.assign(document.createElement('button'), { type: 'button', className: 'sb-row sb-up', textContent: '⬑  ..' });
        up.onclick = () => { folder = showFolder(folder); pick = null; render(); };
        list.appendChild(up);
      }
      for (const f of subs) {
        const n = data.shows.filter((x) => x.path.startsWith(f + '/')).length;
        const row = Object.assign(document.createElement('button'), { type: 'button', className: 'sb-row sb-folder' });
        row.innerHTML = `<span class="sb-ico">📁</span><span class="sb-nm"></span><span class="sb-meta">${n} show${n === 1 ? '' : 's'}</span>`;
        $('.sb-nm', row).textContent = showBase(f);
        row.onclick = () => { folder = f; pick = null; render(); };
        list.appendChild(row);
      }
      for (const x of shows) {
        const live = compositions.find((c) => c.id === x.comp.id), c = live || x.comp, n = (c.scenes || []).length;
        const row = Object.assign(document.createElement('button'), { type: 'button', className: 'sb-row sb-show' + (pick === x ? ' on' : '') + (live === comp ? ' current' : '') });
        row.innerHTML = `<span class="sb-ico">🎭</span><span class="sb-nm"></span><span class="sb-meta">${n} scene${n === 1 ? '' : 's'} · ${fmtDate(c.updated || x.modified)}</span>`;
        $('.sb-nm', row).textContent = showBase(x.path) + (live === comp ? '  (open now)' : '');
        row.onclick = () => { pick = x; if (nameIn) nameIn.value = showBase(x.path); say(''); render(); };
        row.ondblclick = () => { pick = x; go(); };
        list.appendChild(row);
      }
      if (!subs.length && !shows.length) list.insertAdjacentHTML('beforeend', `<p class="hint sb-empty">${folder ? 'This folder is empty.' : 'No shows yet.'}${mode === 'save' ? ' Save here, or make a folder.' : ''}</p>`);
      okBtn.disabled = mode === 'open' && !pick;
    }
    async function load() {
      try { data = await fetchShows(); }
      catch (e) { say('The server is not answering, so its shows can\'t be listed: ' + e.message); }
      // shows open here that aren't saved yet still count (they are about to be)
      for (const c of compositions) { const p = showPaths.get(c); if (p && !data.shows.some((x) => x.comp.id === c.id)) data.shows.push({ path: p, comp: c }); }
      if (folder && !data.folders.includes(folder)) folder = '';
      render();
    }
    async function go() {
      say('');
      if (mode === 'open') { if (pick) finish({ show: pick }); return; }
      const typed = String(nameIn.value || '').replace(/\\/g, '/').split('/').map((x) => x.trim()).filter(Boolean);
      if (!typed.length) return say('Give it a name.');
      if (typed.some((x) => x.startsWith('.') || /[<>:"|?*\x00-\x1f]/.test(x))) return say('A name can\'t start with a dot or have any of < > : " | ? * in it.');
      const p = joinPath(joinPath(folder, typed.slice(0, -1).join('/')), typed[typed.length - 1]);
      const there = data.shows.find((x) => x.path.toLowerCase() === p.toLowerCase());
      if (there && there.comp.id === comp.id) return finish({ path: p, same: true });
      if (there && !(await ui.confirm(`There is already a show called "${showBase(p)}"${showFolder(p) ? ` in ${showFolder(p)}` : ''}. Replace it with this one? (The one there now goes to data/shows/.trash.)`, { title: 'Save as', ok: 'Replace', danger: true }))) return;
      finish({ path: p, replace: there || null });
    }
    $('.sb-newf', dlg).onclick = async () => {
      const name = await ui.prompt('New folder', '', { label: `In ${folder ? folder.split('/').join(' › ') : 'Shows'}`, ok: 'Make it', validate: (v) => (!v.v.trim() ? 'Give it a name.' : /[\/\\<>:"|?*]|^\./.test(v.v.trim()) ? 'A folder name can\'t start with a dot or have / \\ < > : " | ? * in it.' : null) });
      if (!name) return;
      const p = joinPath(folder, name.trim());
      try {
        const r = await fetch('/api/shows/folder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p }) });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
        if (!data.folders.includes(p)) data.folders.push(p);
        folder = p; pick = null; render();
      } catch (e) { say('The folder wasn\'t made: ' + e.message); }
    };
    okBtn.onclick = go;
    $('.sb-cancel', dlg).onclick = () => finish(null);
    if (nameIn) { nameIn.value = showSafe(comp?.name); nameIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }; }
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) finish(null); });
    dlg.showModal();
    if (nameIn) { nameIn.focus(); nameIn.select(); }
    load();
  });
}
async function openShow() {
  const got = await showBrowser('open');
  if (got?.show) openComposition(adoptShow(got.show));
}
/** Save As: a copy of this show, under the name and in the folder picked, becomes the one open (the show it came from stays as it is now). */
async function saveShowAs() {
  const got = await showBrowser('save');
  if (!got || got.same) return;
  if (got.replace) { // the show that was there goes (to the server's trash); if it's open here, it isn't any more
    const old = compositions.find((c) => c.id === got.replace.comp.id);
    if (old) setCompositions(compositions.filter((c) => c !== old));
  }
  const from = comp, c = { ...structuredClone(comp), id: uid(), name: showBase(got.path), created: Date.now() };
  showPaths.set(c, got.path);
  if (got.replace) overwriteOk.add(c);
  compositions.push(c);
  openComposition(c); save();
  copyShowAssets(from, c);
}
/** Earlier versions of this show, which the server keeps as it is saved: the one picked opens as a show of its own, so nothing is replaced. */
async function showVersions() {
  const from = comp, when = (t) => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const get = async (q) => { const r = await fetch(`/api/shows/versions?id=${encodeURIComponent(from.id)}${q}`), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || r.status); return d; };
  let list;
  try { list = (await get('')).versions; } catch (e) { ui.alert('The earlier versions could not be listed: ' + e.message, 'Earlier versions'); return; }
  if (!list.length) { ui.alert('There are none yet. One is kept every ten minutes or so while the show is being changed.', 'Earlier versions'); return; }
  const at = await new Promise((resolve) => {
    const dlg = Object.assign(document.createElement('dialog'), { className: 'lightbox shows-dlg' });
    dlg.innerHTML = '<h2>Earlier versions</h2><p class="hint">The one you pick opens as a show of its own. This one stays as it is.</p><div class="sb-list" tabindex="0"></div><div class="row lb-buttons"><button type="button" class="sb-cancel">Cancel</button></div>';
    const finish = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    for (const v of list) {
      const row = Object.assign(document.createElement('button'), { type: 'button', className: 'sb-row sb-show' });
      row.innerHTML = '<span class="sb-ico">🎭</span><span class="sb-nm"></span>';
      $('.sb-nm', row).textContent = when(v.time);
      row.onclick = () => finish(v);
      $('.sb-list', dlg).appendChild(row);
    }
    $('.sb-cancel', dlg).onclick = () => finish(null);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    document.body.appendChild(dlg);
    dlg.showModal();
  });
  if (!at) return;
  try {
    const c = { cast: [], tracks: [], ...(await get(`&at=${encodeURIComponent(at.at)}`)).comp, id: uid(), created: Date.now() };
    c.name = `${c.name || 'Show'} (${when(at.time)})`;
    migrateScenes(c); cleanComposition(c); clipComposition(c);
    showPaths.set(c, freeShowPath(showFolder(showPaths.get(from) || ''), c.name));
    compositions.push(c); save(); openComposition(c);
    copyShowAssets(from, c);
  } catch (e) { ui.alert('That version could not be opened: ' + e.message, 'Earlier versions'); }
}
function download(data, file) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
const showHere = () => showFolder(showPaths.get(comp) || ''); // (new shows go in the folder of the one open)
/** A new show (Edgar and one scene), in the folder of the one open, opened with its name ready to type. */
function newShow() {
  const c = blankShow(structuredClone(comp.cast[0]?.voice || voiceFrom(settings)));
  showPaths.set(c, freeShowPath(showHere(), c.name));
  compositions.push(c); save(); openComposition(c); compName.focus(); compName.select();
}


// ---- the start screen: pick a show to open, or start a new one (a new tab or window, and after the open show is deleted) ----
let startEl = null;
export function showStart() {
  // under it: an empty stand-in, so nothing there edits a show (the deleted one included)
  openComposition(blankShow(), true);
  try { sessionStorage.removeItem(OPEN_SHOW); } catch { /* private mode */ }
  closeStart();
  for (const el of [$('.topbar'), $('#toolbar'), $('#dock')]) el.inert = true;
  startEl = document.createElement('div');
  startEl.className = 'start-screen';
  startEl.innerHTML = `<div class="start-card">
      <h1><span class="brand">PuppetMaster</span></h1>
      <div class="start-actions">
        <button type="button" class="primary st-new">+ New show</button>
        <button type="button" class="st-browse" title="The shows on the server, by folder">Browse folders…</button>
        <button type="button" class="st-import" title="Open a show exported to a .json file">Import…</button>
      </div>
      <div class="start-head"><h2>Open a show</h2><button type="button" class="small st-trash" title="Deleted shows: put one back"></button><input class="st-find" type="search" placeholder="Find a show…" spellcheck="false" autocomplete="off"></div>
      <div class="start-list"></div>
    </div>`;
  document.body.appendChild(startEl);
  const list = $('.start-list', startEl), find = $('.st-find', startEl), trashBtn = $('.st-trash', startEl);
  let trash = null; // the deleted shows, while they are what is listed
  const when = (c) => c.updated || showStamp.get(c) || c.created || 0;
  const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
  /** A line of the list: the show itself, and a button beside it. */
  function line(name, sub, meta, run, act) {
    const box = Object.assign(document.createElement('div'), { className: 'st-line' });
    const row = Object.assign(document.createElement(run ? 'button' : 'div'), { className: 'st-row' });
    if (run) { row.type = 'button'; row.onclick = run; }
    row.innerHTML = '<span class="sb-ico">🎭</span><span class="st-nm"><b></b><small></small></span><span class="sb-meta"></span>';
    $('b', row).textContent = name; $('small', row).textContent = sub; $('.sb-meta', row).textContent = meta;
    const b = Object.assign(document.createElement('button'), { type: 'button', className: act.className, title: act.title });
    b.setAttribute('aria-label', act.title);
    b.innerHTML = act.html;
    b.onclick = async () => { b.disabled = true; try { await act.run(); } finally { b.disabled = false; } };
    box.append(row, b);
    list.appendChild(box);
  }
  const scenes = (n) => `${n} scene${n === 1 ? '' : 's'}`;
  function renderTrash() {
    list.innerHTML = '';
    const q = find.value.trim().toLowerCase(), shown = trash.filter((x) => !q || x.name.toLowerCase().includes(q));
    for (const x of shown) line(x.name, '', `${scenes(x.scenes)} · deleted ${fmtDate(x.deleted)}`, null, { className: 'small st-restore', title: `Put "${x.name}" back`, html: 'Restore', run: () => restoreShow(x.file) });
    if (!shown.length) list.insertAdjacentHTML('beforeend', `<p class="hint sb-empty">${q ? 'No deleted show has that in its name.' : 'The trash is empty.'}</p>`);
  }
  async function loadTrash() {
    try { trash = (await showsCall('/api/shows/trash')).shows; } catch (e) { trash = null; ui.alert('The trash could not be listed: ' + e.message, 'Trash'); }
    render();
  }
  trashBtn.onclick = () => { if (trash) { trash = null; render(); } else loadTrash(); };
  function render() {
    $('.start-head h2', startEl).textContent = trash ? 'Trash' : 'Open a show';
    trashBtn.textContent = trash ? '← Back to shows' : 'Trash';
    if (trash) return renderTrash();
    const all = [...compositions].sort((a, b) => when(b) - when(a)); // (again each time: a show made elsewhere joins it, refreshStart)
    if (all.length >= 7) find.hidden = false;
    const q = find.value.trim().toLowerCase();
    const shown = all.filter((c) => !q || `${c.name} ${showPaths.get(c) || ''}`.toLowerCase().includes(q));
    list.innerHTML = '';
    for (const c of shown) {
      const n = (c.scenes || []).length, f = showFolder(showPaths.get(c) || '');
      const name = c.name || 'Untitled show';
      line(name, f ? f.split('/').join(' / ') : '', `${scenes(n)} · ${fmtDate(when(c))}`, () => openComposition(c), { className: 'st-del', title: `Delete "${name}"`, html: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.75 6.5v4.5M9.25 6.5v4.5"/></svg>', run: () => deleteShow(c) });
    }
    if (!shown.length) list.insertAdjacentHTML('beforeend', `<p class="hint sb-empty">${q ? 'No show has that in its name.' : 'No shows yet. Start a new one.'}</p>`);
  }
  find.hidden = compositions.length < 7;
  startEl.render = () => (trash ? loadTrash() : render());
  find.oninput = render;
  find.onkeydown = (e) => { if (e.key === 'Enter') $('.st-row', list)?.click(); };
  $('.st-new', startEl).onclick = newShow;
  $('.st-browse', startEl).onclick = openShow;
  $('.st-import', startEl).onclick = () => $('#comp-import').click();
  render();
  (find.hidden ? $('.st-row', list) || $('.st-new', startEl) : find).focus();
}
/** The start screen, if it is showing, lists the shows again (one was made, changed or deleted elsewhere). */
export function refreshStart() { startEl?.render?.(); }
function closeStart() {
  if (!startEl) return;
  startEl.remove(); startEl = null;
  for (const el of [$('.topbar'), $('#toolbar'), $('#dock')]) el.inert = false;
}
/** One of the server's show calls: its answer, or an error with what it said. */
async function showsCall(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'X-Page': PAGE_ID, ...opts.headers } }), d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `the server said ${r.status}`);
  return d;
}
/** Delete a show from the start screen: its file goes to the server's trash, where it can be put back from. */
async function deleteShow(c) {
  const name = c.name || 'Untitled show';
  if (!(await ui.confirm(`Move "${name}" to the trash? You can put it back from Trash on the start screen.`, { title: 'Delete show', ok: 'Move to trash', danger: true }))) return;
  let file = null;
  try {
    await saving; // (a save under way would write it again)
    const p = showPaths.get(c);
    if (p) file = (await showsCall(`/api/shows?path=${encodeURIComponent(p)}`, { method: 'DELETE' })).file;
  } catch (e) { ui.alert(`"${name}" was not deleted: ${e.message}`, 'Delete show'); return; }
  setCompositions(compositions.filter((x) => x !== c));
  remember('recent', (settings.recent || []).filter((id) => id !== c.id));
  save(); refreshStart();
  toast(`"${name}" is in the trash.`, file ? { label: 'Undo', run: () => restoreShow(file) } : null);
}
/** Put a show in the trash back among the shows. */
async function restoreShow(file) {
  try {
    const { path } = await showsCall('/api/shows/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file }) });
    const x = (await fetchShows()).shows.find((y) => y.path === path);
    if (x) adoptShow(x);
    save(); refreshStart();
    toast(`"${x?.comp.name || showBase(path)}" is back.`);
  } catch (e) { ui.alert('It could not be put back: ' + e.message, 'Trash'); }
}
const importIn = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/json,.json', hidden: true, id: 'comp-import' });


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupShowsMenu1() {
  compName.addEventListener('input', () => { comp.name = compName.value; document.title = `${comp.name} – PuppetMaster`; save(); });
  compName.addEventListener('keydown', (e) => { if (e.key === 'Enter') compName.blur(); });
  compName.addEventListener('change', () => { // renamed: its file takes the new name, in the same folder
    const p = showPaths.get(comp);
    if (p && showBase(p) !== showSafe(comp.name)) { showPaths.set(comp, freeShowPath(showFolder(p), comp.name, comp)); save(); }
  });
  $('#btn-comp-menu').onclick = (e) => menuAt(e.currentTarget, [
    { label: 'New', icon: 'new', run: newShow },
    { label: 'Open…', icon: 'open', run: openShow },
    { label: 'Save as…', icon: 'saveAs', run: saveShowAs },
    { label: 'Close', icon: 'close', run: showStart }, // (it stays saved: a change not written yet still is, as it is one of the shows)
    null,
    { label: 'Recent', icon: 'recent', sub: (settings.recent || []).map((id) => compositions.find((c) => c.id === id)).filter(Boolean).slice(0, 8)
      .map((c) => ({ label: (c === comp ? '✓ ' : '\u2003') + c.name + (showFolder(showPaths.get(c) || '') ? `  — ${showFolder(showPaths.get(c))}` : ''), current: c === comp, run: () => openComposition(c) })) },
    null,
    { label: 'Duplicate this composition', icon: 'duplicate', run: () => {
      const from = comp, c = { ...structuredClone(comp), id: uid(), name: comp.name + ' (copy)', created: Date.now() };
      showPaths.set(c, freeShowPath(showHere(), c.name));
      compositions.push(c); save(); openComposition(c);
      copyShowAssets(from, c);
    } },
    { label: 'Earlier versions…', icon: 'recent', run: showVersions },
    { label: 'Export show…', icon: 'export', run: () => download({ edgarComposition: 1, composition: comp }, `${(comp.name || 'show').replace(/[^\w.-]+/g, '-')}.json`) },
    { label: 'Export frame (at the playhead)', icon: 'art', sub: exportFrameMenu((e) => ui.alert(`Couldn't export the frame: ${e.message}`, 'Export frame')) },
    { label: 'Import…', icon: 'import', run: () => $('#comp-import').click() },
  ]);
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupShowsMenu2() {
  // while it is up, the editor's keys (Delete, space, F5, copy and paste…) don't reach the empty show under it
  window.addEventListener('keydown', (e) => {
    if (!startEl || e.target.closest?.('dialog') || (e.target instanceof HTMLInputElement && startEl.contains(e.target))) return; // (its own find box, and a dialog over it, keep theirs)
    e.stopPropagation();
  }, true);
  document.body.appendChild(importIn);
  importIn.onchange = async () => {
    const f = importIn.files[0]; importIn.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      let c = data.composition;
      if (!c && Array.isArray(data.scripts)) { // an old scripts export: each script becomes a scene
        c = { name: f.name.replace(/\.json$/i, ''), cast: [structuredClone(comp.cast[0])], scenes: data.scripts.filter((s) => typeof s?.text === 'string').map((s) => newScene(s.name || 'Scene', s.text, comp.cast[0]?.id)), tracks: [] };
      }
      if (!c || !Array.isArray(c.scenes)) throw new Error('no composition in it');
      c = { cast: [], tracks: [], ...structuredClone(c), id: uid(), created: Date.now() };
      if (!c.cast.length) c.cast.push(newPuppet('Edgar'));
      migrateScenes(c); cleanComposition(c); clipComposition(c);
      if (!c.bgMigrated) { const moved = await movedBackgrounds(); if (moved) await convertBackgrounds(c, moved); clipComposition(c); } // an old show: its backgrounds become art (then its scripts become clips)
      showPaths.set(c, freeShowPath(showHere(), c.name || f.name.replace(/\.json$/i, '')));
      compositions.push(c); save(); openComposition(c);
    } catch (e) { ui.alert('That file is not a PuppetMaster composition: ' + e.message, 'Import'); }
  };
}
