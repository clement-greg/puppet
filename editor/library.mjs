// The libraries: puppet packages, sounds, uploads, old backgrounds, and the ElevenLabs audio cache.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { $, esc, uid } from './util.mjs';
import { NARRATOR } from '../shared/catalog.mjs';
import { HUES, NAMES, clipComposition, slugName, voiceFrom } from './composition.mjs';
import { coverWidth } from './draw.mjs';
import { artFiles, artListed, comp, compositions, dock, scene, selectedTrack, setSelectedTrack, setSoundFiles, soundFiles } from './state.mjs';
import { settings } from './store.mjs';
import { menuAt, setOptions, ui } from './lightbox.mjs';
import { save } from './shows.mjs';
import { PUPPET_KINDS, actors, kindFrom, kindId, layoutActors, loadPuppetKind, syncActors } from './stage.mjs';
import { audio, running } from './playback.mjs';
import { editorFlush, palette, r1, renderTimeline, sceneIndex, tl, trackMoved } from './timeline.mjs';
import { startAt, stopAt } from './track-time.mjs';
import { AUDIO_MIME, addPuppetToScene, selectScene } from './layers.mjs';
import { assetEmpty, assetRow, filterAssets, focusConfig, renderConfigHead, renderTracks, toast } from './scenes-panel.mjs';
import { loadElevenVoices, playSample, renderPuppetRows, voiceName } from './voices.mjs';
import {
  newPuppet,
} from '../app.js';
import { loadArt } from './svg-import.mjs';
import { addArt } from './svg-filters.mjs';
import { artFile, artSize, sceneLayers } from './art.mjs';
import { otherShowsWith, showSoundFiles } from './project-assets.mjs';

// ---- puppet packages: import, export, uninstall (the server checks and keeps them, see puppet-package.mjs) ----
export const puppetIn = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.puppet,.zip,.json,.svg,.md,.glb', hidden: true });
const isPuppetFile = (f) => /\.(puppet|zip)$/i.test(f.name) || /^puppet\.json$/i.test(f.name);
/**
 * Install a puppet from files: a .puppet (or .zip) package, or the files of an unpacked one (puppet.json, puppet.svg, README.md), or just a rigged
 * drawing (puppet.json is made up from its file name). It is checked on the server; its problems, if any, are shown. Then one joins the cast.
 */
async function importPuppet(files, replace = false) {
  const pack = files.find((f) => /\.(puppet|zip)$/i.test(f.name));
  const glb = files.find((f) => /\.glb$/i.test(f.name));
  let body, name = '';
  if (pack) body = pack;
  else if (glb) { // (a 3D model: a puppet by itself, called after its file)
    body = glb;
    name = glb.name.replace(/\.glb$/i, '').replace(/[-_]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
  }
  else {
    const side = (f) => /^puppet\.([a-z-]+)\.svg$/i.exec(f.name)?.[1].toLowerCase(); // (puppet.left.svg: another profile)
    const svg = files.find((f) => /\.svg$/i.test(f.name) && !side(f)), json = files.find((f) => /\.json$/i.test(f.name)), readme = files.find((f) => /\.md$/i.test(f.name));
    if (!svg) return ui.alert('A puppet is a .puppet file, its puppet.json and puppet.svg picked together, or a rigged 3D model (.glb).', 'Import puppet');
    const base = svg.name.replace(/\.svg$/i, '').replace(/^puppet$/i, json ? 'puppet' : 'new-puppet');
    const id = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 32) || 'new-puppet';
    const manifest = json ? await json.text() : { format: 'edgar-puppet', formatVersion: 1, id, name: base.replace(/[-_]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()).slice(0, 40), rig: 'cutout' };
    const drawings = Object.fromEntries(await Promise.all(files.filter(side).map(async (f) => [side(f), await f.text()])));
    body = JSON.stringify({ manifest, svg: await svg.text(), drawings, ...(readme ? { readme: await readme.text() } : {}) });
  }
  let r, out;
  try { r = await fetch('/api/puppets?' + new URLSearchParams({ ...(replace ? { replace: 1 } : {}), ...(name ? { name } : {}) }), { method: 'POST', body }); out = await r.json(); } catch (e) { return ui.alert(`The server didn't take it: ${e.message}`, 'Import puppet'); }
  if (r.status === 409 && out.exists) {
    const inUse = comp.cast.filter((c) => c.kind === out.exists.id).length;
    if (await ui.confirm(`${out.error} Replace it with this one?${inUse ? ` ${inUse} puppet${inUse > 1 ? 's' : ''} in this cast will use the new drawing.` : ''}`, { title: 'Import puppet', ok: 'Replace' })) return importPuppet(files, true);
    return;
  }
  if (!r.ok) {
    const list = (out.problems || []).map((p) => '• ' + p).join('\n');
    return ui.alert(`${out.error || 'That puppet could not be imported.'}${list ? '\n\n' + list : ''}${out.warnings?.length ? '\n\nAlso:\n' + out.warnings.map((w) => '• ' + w).join('\n') : ''}`, 'Import puppet');
  }
  const p = out.puppet;
  if (!(await puppetInstalled(p))) return;
  if (replace && comp.cast.some((c) => c.kind === p.id)) toast(`${p.name} was replaced: the puppets that use it have the new drawing.`);
  else { addPuppet(p.id); toast(`${p.name} is installed and in the cast.`); }
  if (out.warnings?.length) ui.alert(`${p.name} works, but:\n\n${out.warnings.map((w) => '• ' + w).join('\n')}`, 'Imported, with notes');
}
/** A puppet was installed (imported here, or saved from the puppet editor): load its drawing; the puppets that use it get the new one. */
async function puppetInstalled(p) {
  const k = (PUPPET_KINDS[p.id] = kindFrom(p));
  await loadPuppetKind(k);
  if (!k.svg) { ui.alert(`${p.name} was installed, but its drawing would not load in this browser (see the console).`, 'Puppets'); return false; }
  for (const [id, a] of actors) if (a.kind === p.id) { a.drop(); actors.delete(id); } // (replaced: the new drawing)
  syncActors(); layoutActors();
  return true;
}
export const openEditor = (id) => open('/puppet-editor.html' + (id ? '?puppet=' + encodeURIComponent(id) : ''), 'edgar-puppet-editor');
/** Save a cast member as a .puppet file: its drawing, and its name, colour, size and voice as the package's defaults. */
export async function exportPuppet(c) {
  const kind = kindId(c), k = PUPPET_KINDS[kind];
  let id = c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 32);
  if (id.length < 2 || id === 'edgar') id = (id || 'puppet') + '-puppet';
  const manifest = {
    ...k.manifest, format: 'edgar-puppet', formatVersion: 1, id, name: c.name,
    defaults: { ...k.manifest?.defaults, scale: c.home?.scale ?? 1, hue: c.hue || 0, voice: { ...k.manifest?.defaults?.voice, elevenVoice: c.voice?.elevenVoice || '', model: c.voice?.model || '' } },
  };
  delete manifest.url; delete manifest.preview;
  if (k.builtIn) delete manifest.profiles; // (Edgar's package is his front: only a cutout package can have other sides)
  const body = { manifest, from: kind };
  if (k.builtIn) body.svg = new XMLSerializer().serializeToString(k.front || k.svg); // (Edgar's drawing is in the page)
  try {
    const r = await fetch('/api/puppets/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error([e.error, ...(e.problems || [])].filter(Boolean).join('\n')); }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: `${id}.puppet` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`Saved ${id}.puppet: import it with + Add puppet → Import a puppet…`);
  } catch (e) { ui.alert(`${c.name} could not be exported: ${e.message}`, 'Export puppet'); }
}
/** Take an installed puppet off the server (not one the cast uses). */
export function uninstallMenu(anchor) {
  const kinds = Object.entries(PUPPET_KINDS).filter(([, k]) => !k.builtIn);
  menuAt(anchor, [{ note: 'Uninstall (puppets in use in any show stay)' }, ...kinds.map(([id, k]) => ({ label: `${k.label} (${k.about})`, danger: true, run: async () => {
    const shows = compositions.filter((x) => x.cast.some((c) => c.kind === id)).map((x) => x.name);
    if (shows.length) return ui.alert(`${k.label} is in ${shows.length === 1 ? 'the show' : 'these shows'}: ${shows.join(', ')}. Take it out of the cast first (✎ → ✕), or export it to keep a copy.`, 'Uninstall puppet');
    if (!(await ui.confirm(`Uninstall ${k.label}? Its files are deleted from the server; export it first to keep a copy.`, { title: 'Uninstall puppet', ok: 'Uninstall', danger: true }))) return;
    const r = await fetch('/api/puppets/' + id, { method: 'DELETE' });
    if (!r.ok) return ui.alert((await r.json().catch(() => ({}))).error || 'It could not be uninstalled.', 'Uninstall puppet');
    delete PUPPET_KINDS[id];
    toast(`${k.label} is uninstalled.`);
  } }))]);
}
export function addPuppet(kind) {
  const taken = new Set(comp.cast.map((c) => c.name.toLowerCase()));
  const own = slugName(PUPPET_KINDS[kind].label); // a new Bill is called Bill, if that name is free
  const voiceOnly = kind === NARRATOR;
  const name = (kind !== 'edgar' && !taken.has(own.toLowerCase()) ? own : null)
    || (voiceOnly ? Array.from({ length: taken.size + 1 }, (_, i) => `${own}-${i + 2}`).find((n) => !taken.has(n.toLowerCase())) : null)
    || NAMES.find((n) => !taken.has(n.toLowerCase())) || `Puppet-${comp.cast.length + 1}`;
  const sameKind = comp.cast.filter((c) => kindId(c) === kind), d = PUPPET_KINDS[kind].manifest?.defaults || {};
  const hue = kind !== 'edgar' && !sameKind.length ? d.hue || 0 // the first one keeps its own colours (or the package's)
    : HUES.find((h) => !sameKind.some((c) => (c.hue || 0) === h)) ?? Math.floor(Math.random() * 360);
  const usedSpots = new Set(comp.cast.map((c) => c.home?.spot));
  const spot = voiceOnly ? 'center' : ['right', 'left', 'bottomRight', 'bottomLeft', 'topRight', 'topLeft'].find((s) => !usedSpots.has(s)) || 'center';
  const voice = structuredClone(comp.cast[0]?.voice || voiceFrom(settings));
  if (d.voice?.elevenVoice) Object.assign(voice, { elevenVoice: d.voice.elevenVoice, model: d.voice.model || voice.model }); // the package's own voice
  const c = newPuppet(name, hue, { spot, scale: d.scale > 0 ? d.scale : kind === 'edgar' ? 0.7 : 1, hidden: false }, voice, kind);
  comp.cast.push(c);
  save(); syncActors(); palette.render(); renderPuppetRows();
  if (scene) addPuppetToScene(c.id); // so it shows up: a puppet is only in the scenes it has been put in
}


// ---- audio: the sound library and the selected track ----
export async function loadSounds() {
  try { const r = await fetch('/api/audio'); setSoundFiles(r.ok ? await r.json() : []); } catch { setSoundFiles([]); }
  renderSoundLib(); renderTracks(); renderTrackEdit(); renderTimeline(); // (the timeline's track rows say when a sound is missing)
}
export function renderSoundLib() {
  const ul = $('#audio-lib'), files = showSoundFiles();
  ul.innerHTML = '';
  if (!files.length) ul.appendChild(assetEmpty('No sounds yet. Upload music or sound effects (MP3, WAV, OGG, M4A).'));
  for (const f of files) {
    const uses = comp.tracks.filter((t) => t.file === f.file).length;
    ul.appendChild(assetRow({
      thumb: '♪', name: f.name,
      meta: `${Math.max(1, Math.round(f.bytes / 1024))} KB${uses ? ` · used by ${uses} track${uses === 1 ? '' : 's'}` : ''}`,
      title: `${f.name}: drag onto the timeline to add it as a track that starts where you drop it`,
      drag: [AUDIO_MIME, f.file],
      acts: [
        { text: '▶', title: 'Listen', run: (e) => playSample(f.url, e.currentTarget) },
        { text: '+ Track', title: 'Add as a track under the selected scene', run: () => addTrack(f) },
        { text: '✕', title: 'Delete from this show', cls: 'del', run: async () => {
          const on = comp.tracks.filter((t) => t.file === f.file).length, others = otherShowsWith('audio', f.file); // (now, not when the list was drawn)
          if (!(await ui.confirm(`Delete the sound "${f.name}" from this show?${on ? ` ${on === 1 ? 'The track that uses it goes' : `The ${on} tracks that use it go`} too.` : ''}${others.length ? ` It stays in ${others.join(', ')}.` : ''}`, { title: 'Delete sound', ok: 'Delete', danger: true }))) return;
          const r = await fetch('/api/audio/' + encodeURIComponent(f.file) + '?show=' + encodeURIComponent(comp.id), { method: 'DELETE' });
          if (!r.ok) return ui.alert((await r.json().catch(() => ({}))).error || 'Could not delete it.');
          if (comp.tracks.some((t) => t.file === f.file)) { comp.tracks = comp.tracks.filter((t) => t.file !== f.file); if (!comp.tracks.includes(selectedTrack)) setSelectedTrack(null); save(); }
          loadSounds();
        } },
      ],
    }));
  }
  filterAssets();
}
/** Put sound f under the scenes from the selected one to the last, starting `at` s into the selected one. quiet: leave the panels as they are (a drop on the timeline). */
export function addTrack(f, { quiet = false, at = 0 } = {}) {
  const s = scene || comp.scenes[0];
  const t = { id: uid(), name: f.name, file: f.file, from: s?.id, to: comp.scenes[comp.scenes.length - 1]?.id, volume: 0.6, loop: true, fadeIn: 1, fadeOut: 2, duck: true };
  if (at > 0.04) t.start = r1(at);
  comp.tracks.push(t);
  setSelectedTrack(t);
  save(); renderTracks(); renderTrackEdit(); renderSoundLib(); renderTimeline(); if (!quiet) focusConfig();
}
export function renderTrackEdit() {
  const box = $('#track-edit');
  const t = comp.tracks.includes(selectedTrack) ? selectedTrack : null;
  renderConfigHead();
  if (!t) { box.innerHTML = ''; return; }
  const [a, b] = audio.span(t);
  const opts = comp.scenes.map((s, i) => `<option value="${s.id}">${i + 1}. ${esc(s.name)}</option>`).join('');
  box.innerHTML = `
    <div class="track-card">
      <label>Name <input type="text" class="t-name"></label>
      <label>Sound <select class="t-file"></select></label>
      <div class="cast-grid">
        <label>From scene <select class="t-from">${opts}</select></label>
        <label>Until the end of <select class="t-to">${opts}</select></label>
        <label title="Seconds into its first scene (below 0: it starts that far into its sound). Or drag the left end of its bar in the Timeline.">Starts at (s) <input type="number" class="t-start" step="0.1"></label>
        <label title="Seconds into its last scene; empty: when that scene is over. Or drag the right end of its bar in the Timeline.">Stops at (s) <input type="number" class="t-end" min="0" step="0.1" placeholder="scene end"></label>
        <label>Volume <input type="range" class="t-vol" min="0" max="1" step="0.05"></label>
        <label>Fade in (s) <input type="number" class="t-in" min="0" max="20" step="0.5"></label>
        <label>Fade out (s) <input type="number" class="t-out" min="0" max="20" step="0.5"></label>
      </div>
      <div class="row"><button type="button" class="small t-start-ph" title="Start it where the Timeline's playhead is, in the selected scene">Start at playhead</button><button type="button" class="small t-end-ph" title="Stop it where the Timeline's playhead is, in the selected scene">Stop at playhead</button></div>
      <label class="check"><input type="checkbox" class="t-loop"> Loop until it stops</label>
      <label class="check"><input type="checkbox" class="t-duck"> Dip under dialogue</label>
      <div class="row"><button class="t-del danger-text">Remove track</button></div>
    </div>`;
  const q = (s) => $(s, box);
  q('.t-name').value = t.name;
  setOptions(q('.t-file'), showSoundFiles().map((f) => ({ value: f.file, label: f.name })).concat(soundFiles.some((f) => f.file === t.file) ? [] : [{ value: t.file, label: `${t.file} (missing)` }]), t.file);
  q('.t-from').value = comp.scenes[a]?.id; q('.t-to').value = comp.scenes[b]?.id;
  q('.t-vol').value = t.volume ?? 0.6; q('.t-in').value = t.fadeIn ?? 1; q('.t-out').value = t.fadeOut ?? 2;
  q('.t-loop').checked = !!t.loop; q('.t-duck').checked = t.duck !== false;
  q('.t-start').value = +t.start || 0; q('.t-end').value = +t.end > 0 ? +t.end : '';
  q('.t-start-ph').onclick = () => { if (!scene) return; startAt(comp.scenes, t, sceneIndex(), Math.min(tl.t, tl.cur.end - 0.1)); trackMoved(); };
  q('.t-end-ph').onclick = () => { if (!scene) return; stopAt(comp.scenes, t, sceneIndex(), tl.t); trackMoved(); };
  const upd = () => {
    if (q('.t-from').value !== t.from) q('.t-start').value = 0; // (seconds into the scene it used to start in)
    if (q('.t-to').value !== t.to) q('.t-end').value = '';
    t.name = q('.t-name').value.trim() || t.name; t.file = q('.t-file').value;
    t.from = q('.t-from').value; t.to = q('.t-to').value;
    t.volume = +q('.t-vol').value; t.fadeIn = Math.max(0, +q('.t-in').value || 0); t.fadeOut = Math.max(0, +q('.t-out').value || 0);
    t.loop = q('.t-loop').checked; t.duck = q('.t-duck').checked;
    const st = r1(+q('.t-start').value || 0), en = r1(Math.max(0, +q('.t-end').value || 0));
    if (st !== 0) t.start = st; else delete t.start;
    if (en > 0) t.end = en; else delete t.end;
    save(); renderTracks(); renderConfigHead(); audio.update(t); renderTimeline();
  };
  box.querySelectorAll('input, select').forEach((el) => el.addEventListener(el.type === 'range' ? 'input' : 'change', upd));
  q('.t-del').onclick = () => { comp.tracks = comp.tracks.filter((x) => x !== t); setSelectedTrack(null); save(); renderTracks(); renderTrackEdit(); renderSoundLib(); renderTimeline(); };
}


// ---- uploading: the buttons and dropping files from the computer use the same code ---------------------------------------------
const AUDIO_FILE = /\.(mp3|wav|ogg|m4a|aac)$/i, ART_FILE = /\.(svg|png|jpe?g|webp|gif|mp4|webm|mov|glb|gltf)$/i;
/** Which library a file from the computer belongs in: its extension, else its type. null = neither. */
const libraryOf = (f) => (AUDIO_FILE.test(f.name) || /^audio\//.test(f.type) ? 'audio' : ART_FILE.test(f.name) || /^(image|video)\/|^model\/gltf/.test(f.type) ? 'art' : null);
const uploadNote = $('#asset-upload');
/**
 * Send files to this show's sounds ('audio') or art ('art'), one at a time, with the server's checks (type, size, SVG safety).
 * Reloads the library. Returns { added: [what the server made], problems: ['name: why'] }.
 */
export async function uploadFiles(files, library) {
  const added = [], problems = [], show = comp.id; // (the show open now, even if another is opened before they are all sent)
  for (const [i, f] of files.entries()) {
    uploadNote.hidden = false;
    uploadNote.textContent = `Uploading${files.length > 1 ? ` ${i + 1} of ${files.length}` : ''}: ${f.name}…`;
    try {
      const r = await fetch(`/api/${library}?` + new URLSearchParams({ name: f.name, show }), { method: 'POST', headers: { 'Content-Type': f.type || 'application/octet-stream' }, body: f });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) problems.push(`${f.name}: ${out.error || r.status}`); else added.push(out);
    } catch (e) { problems.push(`${f.name}: ${e.message}`); }
  }
  uploadNote.hidden = true;
  await (library === 'audio' ? loadSounds() : loadArt());
  return { added, problems };
}
/**
 * Files dropped from the computer: sounds go to the sound library, pictures, videos and 3D models to the art library, anything else is
 * refused with a message. at: where they were dropped on the stage or the timeline ({ x, y } / { pos, t }): the new art is put in the
 * scene there and a sound becomes a track. Without it they are only added to the libraries.
 */
export async function importFiles(files, at = null) {
  const pkgs = files.filter(isPuppetFile);
  if (pkgs.length) { // a puppet package (or an unpacked one: its puppet.json with its drawing): it goes to the puppets, not the art
    const unpacked = pkgs.some((f) => /\.json$/i.test(f.name));
    if (unpacked) await importPuppet(files); else for (const f of pkgs) await importPuppet([f]);
    files = unpacked ? [] : files.filter((f) => !pkgs.includes(f));
    if (!files.length) return;
  }
  const sorted = { audio: [], art: [] }, problems = [];
  for (const f of files) {
    const lib = libraryOf(f);
    if (lib) sorted[lib].push(f); else problems.push(`${f.name}: not a sound (MP3, WAV, OGG, M4A, AAC), a picture (SVG, PNG, JPEG, WebP, GIF), a video (MP4, WebM, MOV) or a 3D model (GLB, glTF)`);
  }
  const sounds = await uploadFiles(sorted.audio, 'audio'), art = await uploadFiles(sorted.art, 'art');
  problems.push(...sounds.problems, ...art.problems);
  if (at && scene && !running) {
    for (const out of art.added) await addArt(out.file, at);
    for (const out of sounds.added) { const f = soundFiles.find((x) => x.file === out.file); if (f) addTrack(f, { quiet: true, at: at.t || 0 }); }
  }
  const n = sounds.added.length + art.added.length;
  if (n) toast(`Added ${n} file${n > 1 ? 's' : ''} to this show.`);
  if (problems.length) ui.alert(problems.join('\n'), 'Some files were not added');
}
export const fileDrag = (e) => e.dataTransfer?.types.includes('Files');


// ---- backgrounds used to be their own thing: [bg name] actions and scene.background. They are art now. ----------------------
// Once for each composition (comp.bgMigrated), on load and on import: every background becomes a piece of art that fills the stage
// (cover fit), at the very back of the scene, and the actions become [show …] / [hide …]. The server has moved the files from
// backgrounds/ into art/ (and says which old name went where: /api/art/migrate-backgrounds). Rules, per scene, in order:
//  - the background in force when the scene starts is its own `background`, else the one left by the scene before (a background
//    used to stay up from scene to scene until another [bg] changed it), else none. It is a full-stage piece in this scene, shown;
//  - a [bg name] that is the first thing in a lane that starts at 0 changes that starting background (and is taken out);
//  - any other [bg name] becomes [hide old] [show new] (the fades cross over, as the old backgrounds did); the new piece is in the
//    scene, hidden at the start. [bg none] is [hide old]. A [bg] that changes nothing is taken out;
//  - the same background is the same art id in every scene, so it just stays put from scene to scene (see Copy to all scenes).
const BG_TAG = /\[\s*(?:bg|background)(?:\s+([^\]\s]*))?\s*\]\s?/gi;
const hasBackgrounds = (c) => c.scenes.some((sc) => sc.background || (sc.lanes || []).some((l) => /\[\s*(?:bg|background)\b/i.test(l.text || '')));
/**
 * moved: { old background name: { name, file } } from the server. Needs the art library (artFiles) to be there. Returns how many
 * scenes changed. It works on a copy of the scenes and only puts them in (and sets bgMigrated) when it has got through all of them,
 * so a composition is never left half converted: if anything goes wrong it is untouched, and is tried again next time.
 */
export async function convertBackgrounds(c, moved) {
  if (c.bgMigrated) return 0;
  const scenes = structuredClone(c.scenes);
  const find = (name) => {
    const key = String(name || '').toLowerCase();
    return artFile(moved[key]?.file) || artFiles.find((f) => f.name === key) || null;
  };
  const named = scenes.flatMap((sc) => [sc.background, ...(sc.lanes || []).flatMap((l) => [...String(l.text || '').matchAll(BG_TAG)].map((m) => m[1]))]);
  await Promise.all([...new Set(named)].map((n) => (n && n !== 'none' ? artSize(find(n)) : null))); // so each can be sized to cover the stage
  const ids = new Map(); // art file → its id, the same in every scene
  const castIds = new Set(c.cast.map((x) => x.id));
  let cur = null, changed = 0; // cur: the background file in force
  for (const sc of scenes) {
    let start = cur ? artFile(cur) : null, edited = false; // what the scene before left up
    if (sc.background) {
      const f = sc.background === 'none' ? null : find(sc.background);
      if (f || sc.background === 'none') start = f; else console.warn(`[bg] "${sc.background}" has no file any more: scene "${sc.name}" keeps what was up`);
      edited = true;
    }
    delete sc.background;
    const lanes = (sc.lanes || []).filter((l) => castIds.has(l.who)); // (a lane with nobody to play it never ran its actions)
    const here = new Map(), made = []; // this scene's backgrounds: file → piece, and their layer keys, back to front
    const piece = (f, hidden) => {
      let p = here.get(f.file);
      if (!p) {
        const id = ids.get(f.file) || uid();
        ids.set(f.file, id);
        p = { id, file: f.file, x: 0.5, y: 0.5, w: coverWidth(f.w && f.h ? { w: f.w, h: f.h } : null), rot: 0, flip: false };
        if (hidden) p.hidden = true;
        sc.art = [...(sc.art || []), p];
        here.set(f.file, p); made.push('a:' + id);
        edited = true;
      }
      return p;
    };
    // 1. what is up when the scene starts: [bg …] first in a lane that starts at 0
    for (const l of lanes) {
      if (l.in > 0 || Array.isArray(l.clips)) continue; // (a scene with clips has no [bg …] left in it)
      l.text = String(l.text || '').replace(BG_TAG, (tag, arg, at, whole) => {
        if (whole.slice(0, at).replace(BG_TAG, '').trim()) return tag;
        const name = String(arg || 'none').toLowerCase(), f = name === 'none' ? null : find(name);
        if (name !== 'none' && !f) return tag;
        start = f; edited = true;
        return '';
      });
    }
    if (start) piece(start, false);
    cur = start ? start.file : null;
    // 2. the others become [hide old] [show new]
    for (const l of lanes) {
      if (Array.isArray(l.clips)) continue;
      l.text = String(l.text || '').replace(BG_TAG, (tag, arg) => {
        const name = String(arg || 'none').toLowerCase(), f = name === 'none' ? null : find(name);
        if (name !== 'none' && !f) { console.warn(`[bg ${name}] has no file: left as it is`); return tag; }
        edited = true;
        if ((f ? f.file : null) === cur) return '';
        const out = [];
        if (cur) out.push(`[hide ${artFile(cur).name}]`);
        if (f) { piece(f, true); out.push(`[show ${f.name}]`); }
        cur = f ? f.file : null;
        return out.join(' ') + ' ';
      });
    }
    if (made.length) sc.layers = [...made, ...sceneLayers(sc).map((L) => L.key).filter((k) => !made.includes(k))]; // beneath everything else
    if (edited) changed++;
  }
  c.scenes.splice(0, c.scenes.length, ...scenes);
  c.bgMigrated = true;
  return changed;
}
/** What the server moved out of backgrounds/ into art/ ({ old name: { name, file } }), or null if it can't say (the server is away). */
export async function movedBackgrounds() {
  if (!artListed) return null;
  try {
    const r = await fetch('/api/art/migrate-backgrounds', { method: 'POST' });
    if (!r.ok) return null;
    const moved = await r.json();
    await loadArt(); // (the art that was just moved in)
    return moved;
  } catch { return null; }
}
/** Convert the compositions that still have backgrounds in them. */
export async function convertAllBackgrounds() {
  const todo = compositions.filter((c) => !c.bgMigrated);
  const moved = todo.length ? await movedBackgrounds() : null;
  if (!moved) return;
  let n = 0;
  for (const c of todo) {
    const had = hasBackgrounds(c);
    let k = 0;
    try { k = await convertBackgrounds(c, moved); clipComposition(c); } catch (e) { console.warn(`[bg] could not convert "${c.name}" (it is left as it was, and tried again next time):`, e); continue; }
    if (had) console.info(`[bg] "${c.name}": backgrounds are art now (${k} scene${k === 1 ? '' : 's'} changed)`);
    n += k;
  }
  save();
  if (n && scene) { editorFlush(); selectScene(comp.scenes.find((x) => x.id === scene.id)); } // (the scenes were replaced by converted copies)
}


// ---- ElevenLabs audio cache: View → Audio cache ----
// Every line ElevenLabs speaks is kept on the server, so a replay costs no credits. The light box lists the cached lines; delete some
// (they are made again, and paid for, the next time they play) or all of them.
const mb = (b) => (!b ? 'empty' : b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : `${(b / 1e6).toFixed(1)} MB`);
let ttsRun = { cached: 0, paid: 0, seen: false };
const ttsLastNote = () => (!ttsRun.seen ? '' : ttsRun.paid ? `Last play: ${ttsRun.paid} characters from ElevenLabs${ttsRun.cached ? `, ${ttsRun.cached} from the cache` : ''}.` : 'Last play: all from the cache, no credits used.');
export function ttsNote(e) {
  if (e.index === 0) ttsRun = { cached: 0, paid: 0, seen: true };
  ttsRun.seen = true;
  ttsRun[e.cached ? 'cached' : 'paid'] += e.chars;
  audioCacheBox?.refresh();
}
let audioCacheBox = null; // the open light box, if any
const spokenText = (t) => String(t || '').replace(/\[[^\]]*(?:\]|$)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
async function audioCacheDialog() {
  if (audioCacheBox) return;
  loadElevenVoices().then(() => audioCacheBox?.draw()); // (for the voices' names)
  const dlg = Object.assign(document.createElement('dialog'), { className: 'lightbox audio-cache' });
  dlg.innerHTML = `<h2>Audio cache</h2>
    <p class="ac-sum lb-msg"></p>
    <div class="row ac-tools"><input type="search" class="ac-filter" placeholder="Filter by words or voice…" aria-label="Filter cached lines">
      <label class="ac-only"><input type="checkbox" class="ac-show"> Only lines in this show</label></div>
    <div class="ac-list" role="table"></div>
    <div class="row lb-buttons"><button type="button" class="danger" data-a="all">Delete all…</button><span class="grow"></span>
      <button type="button" class="danger" data-a="sel" disabled>Delete selected</button><button type="button" class="primary" data-a="close">Close</button></div>`;
  const list = $('.ac-list', dlg), filter = $('.ac-filter', dlg), onlyShow = $('.ac-show', dlg), delSel = $('[data-a="sel"]', dlg);
  let data = { entries: 0, bytes: 0, lines: [] }, picked = new Set();
  const inShow = () => {
    const texts = comp.scenes.flatMap((sc) => (sc.lanes || []).flatMap((l) => [l.text, ...(l.clips || []).filter((c) => c.kind === 'say').map((c) => c.text)])).map(spokenText).filter(Boolean);
    return (line) => { const t = spokenText(line.text); return !!t && texts.some((x) => x.includes(t)); };
  };
  const draw = () => {
    const used = inShow(), q = filter.value.trim().toLowerCase();
    const extra = [ttsLastNote(), data.hits || data.misses ? `Since the server started: ${data.hits} lines from the cache (${data.charsSaved} characters not paid for), ${data.misses} made by ElevenLabs.` : ''].filter(Boolean).join('\n');
    $('.ac-sum', dlg).textContent = (data.entries ? `${data.entries} line${data.entries === 1 ? '' : 's'}, ${mb(data.bytes)}. A cached line replays without using ElevenLabs credits; a deleted one is made again (and paid for) the next time it plays.` : 'The audio cache is empty.') + (extra ? '\n' + extra : '');
    list.innerHTML = '';
    let shown = 0;
    for (const L of data.lines) {
      const voice = voiceName(L.voiceId) || 'unknown voice', isUsed = used(L);
      if (onlyShow.checked && !isUsed) continue;
      if (q && !`${L.text} ${voice}`.toLowerCase().includes(q)) continue;
      shown++;
      const row = Object.assign(document.createElement('label'), { className: 'ac-row' });
      row.setAttribute('role', 'row');
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: picked.has(L.key) });
      box.onchange = () => { box.checked ? picked.add(L.key) : picked.delete(L.key); sync(); };
      const when = new Date(L.created);
      row.append(box,
        Object.assign(document.createElement('span'), { className: 'ac-text', textContent: L.text || '(no text recorded)', title: L.text }),
        Object.assign(document.createElement('span'), { className: 'ac-voice', textContent: voice, title: `${voiceName(L.voiceId, true) || L.voiceId}${L.modelId ? ` · ${L.modelId}` : ''}` }),
        Object.assign(document.createElement('span'), { className: 'ac-when', textContent: isNaN(when) ? '' : when.toLocaleDateString(), title: isNaN(when) ? '' : when.toLocaleString() }),
        Object.assign(document.createElement('span'), { className: 'ac-size', textContent: mb(L.bytes) }));
      if (isUsed) row.querySelector('.ac-text').prepend(Object.assign(document.createElement('i'), { className: 'ac-used', textContent: 'in this show' }));
      list.appendChild(row);
    }
    if (!shown) list.appendChild(Object.assign(document.createElement('p'), { className: 'hint ac-none', textContent: data.lines.length ? 'No cached line matches.' : 'Nothing cached yet: lines are kept here the first time they play.' }));
    sync();
  };
  const sync = () => { for (const k of picked) if (!data.lines.some((L) => L.key === k)) picked.delete(k); delSel.disabled = !picked.size; delSel.textContent = picked.size ? `Delete ${picked.size} selected` : 'Delete selected'; };
  const refresh = async () => {
    try { const r = await fetch('/api/tts/cache?list'); if (r.ok) data = await r.json(); } catch { /* no server */ }
    if (audioCacheBox) draw();
  };
  filter.oninput = draw;
  onlyShow.onchange = draw;
  $('.lb-buttons', dlg).onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') dlg.close();
    if (a === 'sel' && picked.size) {
      const keys = [...picked];
      delSel.disabled = true;
      await Promise.all(keys.map((k) => fetch(`/api/tts/cache/${k}`, { method: 'DELETE' }).catch(() => {})));
      picked.clear();
      refresh();
    }
    if (a === 'all') {
      if (!(await ui.confirm('Lines will be made again (and use credits) the next time they play.', { title: 'Delete all cached ElevenLabs audio?', ok: 'Delete', danger: true }))) return;
      await fetch('/api/tts/cache', { method: 'DELETE' });
      picked.clear(); ttsRun = { cached: 0, paid: 0, seen: false };
      refresh();
    }
  };
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { dlg.remove(); audioCacheBox = null; });
  audioCacheBox = { refresh, draw };
  document.body.appendChild(dlg);
  dlg.showModal();
  draw();
  await refresh();
  filter.focus();
}


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupLibrary1() {
  document.body.appendChild(puppetIn);
  puppetIn.onchange = () => { const files = [...puppetIn.files]; puppetIn.value = ''; if (files.length) importPuppet(files); };
  // saved from the puppet editor (another tab)
  try {
    new BroadcastChannel('edgar-puppets').onmessage = async ({ data }) => {
      if (data?.type !== 'installed' || !data.puppet?.id) return;
      const p = data.puppet, inCast = comp.cast.some((c) => c.kind === p.id);
      if (await puppetInstalled(p)) toast(inCast ? `${p.name} was saved in the puppet editor: its puppets have the new drawing.` : `${p.name} was saved in the puppet editor: add it with + Add puppet.`);
    };
  } catch { /* no BroadcastChannel: it shows after a reload */ }
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupLibrary2() {
  $('#btn-audio-upload').onclick = () => $('#audio-file-in').click();
  $('#audio-file-in').onchange = async () => {
    const files = [...$('#audio-file-in').files];
    $('#audio-file-in').value = '';
    const { problems } = await uploadFiles(files, 'audio');
    if (problems.length) ui.alert(problems.join('\n'), 'Some sounds were not added');
  };
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupLibrary3() {
  {
    // the Assets panel takes files dropped on it anywhere; the stage and the timeline (below) put them in the scene
    const panel = $('[data-panel="assets"]');
    let depth = 0;
    panel.addEventListener('dragenter', (e) => { if (fileDrag(e)) { depth++; panel.classList.add('file-drop'); } });
    panel.addEventListener('dragover', (e) => { if (fileDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    panel.addEventListener('dragleave', (e) => { if (fileDrag(e) && --depth <= 0) { depth = 0; panel.classList.remove('file-drop'); } });
    panel.addEventListener('drop', (e) => {
      if (!fileDrag(e)) return;
      e.preventDefault(); depth = 0; panel.classList.remove('file-drop');
      importFiles([...e.dataTransfer.files]);
    });
    // anywhere else on the page a dropped file does nothing (the browser would otherwise open it, and leave the editor)
    for (const type of ['dragover', 'drop']) document.addEventListener(type, (e) => { if (fileDrag(e) && !e.defaultPrevented) { e.preventDefault(); if (type === 'dragover') e.dataTransfer.dropEffect = 'none'; } });
    document.addEventListener('dragend', () => { depth = 0; panel.classList.remove('file-drop'); });
  }
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupLibrary4() {
  $('#btn-view-menu').onclick = (e) => menuAt(e.currentTarget, [
    ...dock.menuItems(),
    null, { label: 'Audio cache…', icon: 'audio', run: audioCacheDialog },
  ]);
}
