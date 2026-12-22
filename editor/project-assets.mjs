// The art and sounds of the open show (project). The server knows which show each file belongs to (shared/asset-projects.mjs): artFiles and soundFiles hold
// every file, so anything a show uses can be drawn, and the lists here are the ones the user picks from: this show's own.
// Also the light box that brings in assets of another show.

import { filesUsed } from '../shared/asset-projects.mjs';
import { $, uid } from './util.mjs';
import { artFiles, comp, compositions, soundFiles } from './state.mjs';
import { settings } from './store.mjs';
import { ui } from './lightbox.mjs';
import { save, showFolder, showPaths } from './shows.mjs';
import { syncActors } from './stage.mjs';
import { palette } from './timeline.mjs';
import { toast } from './scenes-panel.mjs';
import { KIND_BLURB, puppetThumb, renderPuppetRows } from './voices.mjs';
import { loadSounds } from './library.mjs';
import { loadArt } from './svg-import.mjs';
import { slugName } from './composition.mjs';

const listOf = { art: () => artFiles, audio: () => soundFiles };
/** A show's files of one kind ('art' | 'audio'): those the server says are its own, and those it uses (not saved yet, say). */
export function filesIn(c, kind) {
  const used = new Set(filesUsed(c)[kind]);
  return listOf[kind]().filter((f) => f.shows?.includes(c?.id) || used.has(f.file));
}
export const showArtFiles = () => filesIn(comp, 'art');
export const showSoundFiles = () => filesIn(comp, 'audio');
/** The names of the other shows that have a file. */
export const otherShowsWith = (kind, file) => compositions.filter((c) => c.id !== comp.id && (listOf[kind]().find((f) => f.file === file)?.shows?.includes(c.id) || filesUsed(c)[kind].includes(file))).map((c) => c.name);

/** Files of the libraries into a show as well. what: { art: [file], audio: [file] }, or { from: a show's id } for all that one has. */
async function putInShow(to, what) {
  const r = await fetch('/api/assets/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, ...what }) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || `the server said ${r.status}`);
  return out;
}
/** A copy of a show was made (duplicated, saved as): it gets all the assets of the one it came from, those no scene uses too. */
export async function copyShowAssets(from, to) {
  try { await putInShow(to.id, { from: from.id }); await Promise.all([loadArt(), loadSounds()]); }
  catch (e) { toast(`The assets "${from.name}" has but doesn't use were not copied: ${e.message}`); }
}

/** Puppets of another show's cast, into this one's: with their look, size and voice, under a name that is free here. */
function addCastCopies(list) {
  const taken = new Set(comp.cast.map((c) => c.name.toLowerCase()));
  for (const c of list) {
    let name = c.name;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = slugName(c.name).slice(0, 20) + '-' + i;
    taken.add(name.toLowerCase());
    comp.cast.push({ ...structuredClone(c), id: uid(), name });
  }
  if (!list.length) return;
  save(); syncActors(); palette.render(); renderPuppetRows();
}

const NONE = '-none-'; // the files no show has (their show was deleted, or they were never used in one)
/** Assets › Import…: pick a show, tick what to bring, and it is in this show too. The files are shared, not copied. */
export async function importAssetsDialog() {
  await Promise.all([loadArt(), loadSounds()]); // (another page may have changed what each show has)
  const to = comp, others = compositions.filter((c) => c !== to);
  const recent = settings.recent || [], rank = (c) => { const i = recent.indexOf(c.id); return i < 0 ? 999 : i; };
  others.sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name)));
  const owned = { art: new Set(compositions.flatMap((c) => filesIn(c, 'art').map((f) => f.file))), audio: new Set(compositions.flatMap((c) => filesIn(c, 'audio').map((f) => f.file))) };
  const loose = { art: artFiles.filter((f) => !owned.art.has(f.file)), audio: soundFiles.filter((f) => !owned.audio.has(f.file)) };
  const looseN = loose.art.length + loose.audio.length;
  if (!others.length && !looseN) return ui.alert('There is no other show to import from yet.', 'Import assets');

  const dlg = document.createElement('dialog');
  dlg.className = 'lightbox import-assets';
  dlg.innerHTML = `<h2>Import assets</h2>
    <label class="ia-from">From <select></select></label>
    <div class="ia-tools"><input type="search" placeholder="Filter by name…" aria-label="Filter assets" spellcheck="false" autocomplete="off"><label class="ia-all"><input type="checkbox"> Select all</label></div>
    <div class="ia-list"></div>
    <p class="lb-error" hidden></p>
    <div class="row lb-buttons"><button type="button" class="ia-cancel">Cancel</button><button type="button" class="primary ia-ok" disabled>Import</button></div>`;
  const pickShow = $('select', dlg), find = $('.ia-tools input[type=search]', dlg), all = $('.ia-all input', dlg), list = $('.ia-list', dlg), ok = $('.ia-ok', dlg), err = $('.lb-error', dlg);
  for (const c of others) { const f = showFolder(showPaths.get(c) || ''); pickShow.add(new Option(c.name + (f ? `  (${f})` : ''), c.id)); }
  if (looseN) pickShow.add(new Option(`Not in any show (${looseN})`, NONE));

  let rows = []; // [{ box, el, kind: 'cast' | 'audio' | 'art', item }]
  const shown = () => rows.filter((r) => !r.el.hidden && !r.box.disabled);
  const sync = () => {
    const n = rows.filter((r) => r.box.checked && !r.box.disabled).length, vis = shown(), on = vis.filter((r) => r.box.checked).length;
    ok.disabled = !n; ok.textContent = n ? `Import ${n}` : 'Import';
    all.disabled = !vis.length; all.checked = !!vis.length && on === vis.length; all.indeterminate = on > 0 && on < vis.length;
  };
  const filter = () => {
    const q = find.value.trim().toLowerCase();
    for (const r of rows) r.el.hidden = !!q && !r.el.dataset.q.includes(q);
    for (const h of list.querySelectorAll('h3')) h.hidden = !rows.some((r) => r.sec === h && !r.el.hidden);
    sync();
  };
  function draw() {
    rows = []; list.innerHTML = ''; err.hidden = true;
    const c = others.find((x) => x.id === pickShow.value), mine = { art: new Set(filesIn(to, 'art').map((f) => f.file)), audio: new Set(filesIn(to, 'audio').map((f) => f.file)) };
    const art = c ? filesIn(c, 'art') : loose.art, ext = (f) => (f.file.match(/\.(\w+)$/)?.[1] || '').toUpperCase();
    const section = (title, kind, items, rowOf) => {
      if (!items.length) return;
      const sec = list.appendChild(Object.assign(document.createElement('h3'), { textContent: title }));
      for (const item of items) {
        const { thumb, name, meta } = rowOf(item), have = kind !== 'cast' && mine[kind].has(item.file);
        const el = Object.assign(document.createElement('label'), { className: 'ia-row' + (have ? ' have' : '') });
        el.innerHTML = '<input type="checkbox"><span class="asset-thumb"></span><span class="asset-info"><span class="asset-name"></span><span class="asset-meta"></span></span>';
        const box = $('input', el);
        box.disabled = have; box.checked = have; box.onchange = sync;
        $('.asset-thumb', el).append(thumb);
        $('.asset-name', el).textContent = name;
        $('.asset-meta', el).textContent = have ? 'already in this show' : meta;
        el.dataset.q = `${name} ${meta}`.toLowerCase();
        list.appendChild(el);
        rows.push({ box, el, kind, item, sec });
      }
    };
    section('Puppets', 'cast', c?.cast || [], (p) => ({ thumb: puppetThumb(p), name: p.name, meta: KIND_BLURB(p) }));
    section('Audio', 'audio', c ? filesIn(c, 'audio') : loose.audio, (f) => ({ thumb: '♪', name: f.name, meta: `${Math.max(1, Math.round((f.bytes || 0) / 1024))} KB` }));
    section('Art', 'art', art.filter((f) => f.kind !== 'model'), (f) => ({
      thumb: f.kind === 'video' ? Object.assign(document.createElement('video'), { src: f.url + '#t=0.1', muted: true, playsInline: true, preload: 'metadata' }) : Object.assign(document.createElement('img'), { loading: 'lazy', src: f.url, alt: '' }),
      name: f.name, meta: `${ext(f)}${f.w && f.h ? ` · ${Math.round(f.w)}×${Math.round(f.h)}` : ''}`,
    }));
    section('3D models', 'art', art.filter((f) => f.kind === 'model'), (f) => ({ thumb: '🧊', name: f.name, meta: ext(f) }));
    if (!rows.length) list.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: 'That show has no assets.' }));
    filter();
  }
  const close = () => { dlg.close(); dlg.remove(); };
  pickShow.onchange = draw;
  find.oninput = filter;
  all.onchange = () => { const on = all.checked; for (const r of shown()) r.box.checked = on; sync(); };
  $('.ia-cancel', dlg).onclick = close;
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
  ok.onclick = async () => {
    const picked = rows.filter((r) => r.box.checked && !r.box.disabled), of = (kind) => picked.filter((r) => r.kind === kind).map((r) => r.item);
    const art = of('art').map((f) => f.file), audio = of('audio').map((f) => f.file);
    ok.disabled = true;
    try { if (art.length || audio.length) await putInShow(to.id, { art, audio }); }
    catch (e) { err.textContent = `They were not imported: ${e.message}`; err.hidden = false; sync(); return; }
    close();
    if (comp.id === to.id) addCastCopies(of('cast')); // (the show taken again from the server meanwhile is a new object with the same id)
    await Promise.all([loadArt(), loadSounds()]);
    toast(`Imported ${picked.length} asset${picked.length === 1 ? '' : 's'} into "${to.name}".`);
  };
  document.body.appendChild(dlg);
  draw();
  dlg.showModal();
  pickShow.focus();
}

/** The wiring this part of the page needs (app.js calls it). */
export function setupProjectAssets() { $('#btn-asset-import').onclick = importAssetsDialog; }
