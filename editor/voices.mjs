// The cast and the voice picker: your voices and ElevenLabs' library, searched together.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { PROFILES, STAGE_SPOTS, isNarrator } from '../shared/catalog.mjs';
import { kindProfiles } from './model-actions.mjs';
import { $, $$ } from './util.mjs';
import { slugName, voiceFrom } from './composition.mjs';
import { comp, scene } from './state.mjs';
import { ACTION } from './actions.mjs';
import { store } from './store.mjs';
import { setOptions, ui } from './lightbox.mjs';
import { save } from './shows.mjs';
import { PUPPET_KINDS, actors, kindId, layoutActors, prefixIds, syncActors } from './stage.mjs';
import { running, speakAs } from './playback.mjs';
import { editorFlush, laneOf, palette, puppetColour, renderTimeline, tl } from './timeline.mjs';
import { renderDetail } from './timeline-select.mjs';
import { PUPPET_MIME, addPuppetToScene } from './layers.mjs';
import { assetRow, filterAssets, renderComposer, toast } from './scenes-panel.mjs';
import { addPuppet, exportPuppet, openEditor, puppetIn, uninstallMenu } from './library.mjs';
import { puppetPreview } from './puppet-preview.mjs';

// ---- cast ----
export let elevenVoices = null, elevenNote = '', elevenDefault = ''; // [{ id, name, meta, find, preview }] | the .env voice
const previews = {};
const customVoices = () => store.get('customVoices', []) || [];
export async function loadElevenVoices(force = false) {
  if (elevenVoices && !force) return;
  try {
    const st = await fetch('/api/tts/status').then((r) => r.json());
    if (!st.configured) { elevenNote = 'ElevenLabs is not set up: add ELEVENLABS_API_KEY to .env and restart the server. Until then the puppets act their lines out silently.'; elevenVoices = []; return; }
    elevenDefault = st.voiceId || '';
    elevenNote = '';
    const vr = await fetch('/api/voices');
    const list = vr.ok ? await vr.json() : [];
    if (!vr.ok) {
      const err = (await vr.json().catch(() => ({}))).error || '';
      elevenNote = /voices_read|permission/i.test(err)
        ? 'This API key can only speak: it lacks the "Voices" permission, so it can\'t list or add voices. Paste a voice ID in the voice list instead.'
        : `Couldn't list ElevenLabs voices: ${err}`;
    }
    const mine = new Set();
    elevenVoices = list.map((v) => {
      mine.add(v.id);
      if (v.preview) previews[v.id] = v.preview;
      const meta = voiceMeta(v);
      return { id: v.id, name: v.name, meta: [v.category && v.category !== 'premade' ? v.category : '', meta].filter(Boolean).join(' · '), find: `${v.name} ${meta} ${v.category || ''}`.toLowerCase(), preview: v.preview, gender: v.gender, age: v.age, useCase: v.useCase, language: v.language };
    });
    for (const c of customVoices()) if (!mine.has(c.id)) elevenVoices.push({ id: c.id, name: c.name, meta: 'pasted ID', find: `${c.name} ${c.id}`.toLowerCase() });
  } catch { elevenNote = 'Start the page with "node server.mjs" to use ElevenLabs.'; elevenVoices = []; }
  finally { $('#eleven-status').textContent = elevenNote; refreshVoicePickers(); }
}
const voiceMeta = (v) => [v.gender, (v.age || '').replace(/_/g, ' '), v.accent, v.language && v.language !== 'en' ? LANGS.find(([c]) => c === v.language)?.[1] || v.language : '', USE_CASES.find(([, k]) => k === v.useCase)?.[0] || (v.useCase || '').replace(/_/g, ' '), v.description].filter(Boolean).join(' · ');
// the voice list's filters (as on elevenlabs.io): they stay as you left them
const USE_CASES = [['Conversational', 'conversational'], ['Narration', 'narrative_story'], ['Characters', 'characters_animation'], ['Social media', 'social_media'], ['Educational', 'informative_educational'], ['Advertisement', 'advertisement'], ['Entertainment', 'entertainment_tv']];
const LANGS = [['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch'], ['pl', 'Polish'], ['sv', 'Swedish'], ['da', 'Danish'], ['no', 'Norwegian'], ['fi', 'Finnish'], ['cs', 'Czech'], ['ro', 'Romanian'], ['hu', 'Hungarian'], ['el', 'Greek'], ['ru', 'Russian'], ['uk', 'Ukrainian'], ['tr', 'Turkish'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['ta', 'Tamil'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'], ['id', 'Indonesian'], ['ms', 'Malay'], ['vi', 'Vietnamese'], ['fil', 'Filipino']];
const vlFilters = { use: '', lang: '', gender: '', age: '', quality: '', sort: 'trending' };
/** A voice's name, for a label: "Roger", from "Roger - Laid-Back, Casual, Resonant". */
export function voiceName(id, long = false) {
  if (!id) return '';
  const v = elevenVoices?.find((x) => x.id === id);
  return v ? (long ? v.name : v.name.split(/ [-–] /)[0]) : id.slice(0, 8) + '…';
}


// ---- the voice picker: your voices and ElevenLabs' library, searched together ----
const pickers = new Set(); // open buttons, relabelled when the voice list arrives
/**
 * A button that shows a voice and opens a searchable list to change it.
 * value: the voice id ('' = inherit). inherit: () => ({ label, id }), what '' means (the puppet's voice, or the .env default).
 * onPick(id): '' for inherit.
 */
export function voicePicker({ value = '', inherit, onPick, title = 'Choose a voice', disabled = false }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'small voice-pick';
  btn.disabled = disabled;
  btn._value = value;
  btn._label = () => {
    const inh = inherit();
    btn.textContent = (btn._value ? voiceName(btn._value) : `${inh.label}${inh.id ? ': ' + voiceName(inh.id) : ''}`) + ' ▾';
    btn.title = `${title}\n${btn._value ? voiceName(btn._value, true) : inh.label + (inh.id ? ': ' + voiceName(inh.id, true) : '')}`;
    btn.classList.toggle('own', !!btn._value);
  };
  btn._label();
  pickers.add(btn);
  btn.onclick = () => openVoiceList(btn, { inherit, onPick: (id) => { btn._value = id; btn._label(); onPick(id); } });
  loadElevenVoices();
  return btn;
}
function refreshVoicePickers() { for (const b of pickers) { if (!b.isConnected) pickers.delete(b); else b._label(); } }
function openVoiceList(anchor, { inherit, onPick }) {
  $('.voice-list')?.remove();
  const box = document.createElement('div');
  box.className = 'voice-list';
  box.innerHTML = `
    <div class="vl-search"><input type="search" placeholder="Search voices: name, accent, style (e.g. british narrator)" spellcheck="false">
      <button type="button" class="small vl-ftoggle" title="Language, gender, age, quality">Filters</button>
      <select class="vl-sort" title="Order of the library's voices"><option value="trending">Trending</option><option value="usage_character_count_1y">Most used</option><option value="created_date">Newest</option></select></div>
    <div class="vl-chips">${USE_CASES.map(([l, k]) => `<button type="button" class="vl-chip" data-use="${k}">${l}</button>`).join('')}</div>
    <div class="vl-filters" hidden>
      <label>Language <select class="vl-lang"><option value="">Any</option>${LANGS.map(([c, n]) => `<option value="${c}">${n}</option>`).join('')}</select></label>
      ${[['gender', 'Gender', [['male', 'Male'], ['female', 'Female'], ['neutral', 'Neutral']]], ['age', 'Age', [['young', 'Young'], ['middle_aged', 'Middle aged'], ['old', 'Old']]], ['quality', 'Quality', [['high_quality', 'Studio']]]]
        .map(([k, l, opts]) => `<div class="vl-seg-row"><span>${l}</span><span class="vl-seg" data-f="${k}">${opts.map(([v, t]) => `<button type="button" data-v="${v}">${t}</button>`).join('')}<button type="button" data-v="">Any</button></span></div>`).join('')}
      <button type="button" class="small vl-clear">✕ Clear all filters</button>
    </div>
    <div class="vl-body"><div class="vl-sec vl-sec-mine">Your voices</div><ul class="vl-mine"></ul><div class="vl-sec">ElevenLabs voice library <span class="hint"></span></div><ul class="vl-lib"></ul><button type="button" class="small vl-more" hidden>More from the library</button></div>
    <div class="vl-foot"><input class="vl-id" placeholder="…or paste a voice ID" spellcheck="false"><button type="button" class="small vl-use">Use</button></div>`;
  (anchor.closest('dialog') || document.body).appendChild(box); // (inside an open light box, or it would be behind it)
  const q = $('input[type=search]', box), mineUl = $('.vl-mine', box), libUl = $('.vl-lib', box), more = $('.vl-more', box);
  const close = () => { box.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true); };
  const outside = (e) => { if (!box.contains(e.target) && e.target !== anchor) close(); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); } };
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc, true); });
  const pick = (id) => { close(); onPick(id); };
  const row = (v, { lib = false, current = false } = {}) => {
    const li = document.createElement('li');
    li.className = current ? 'cur' : '';
    li.innerHTML = `<button type="button" class="play" title="Play a sample">▶</button><div class="info"><div class="name"></div><div class="meta"></div></div>${lib ? '<button type="button" class="small add">Add &amp; use</button>' : ''}`;
    $('.name', li).textContent = v.name + (current ? '  ✓' : '');
    $('.meta', li).textContent = v.meta || '';
    const play = $('.play', li);
    play.disabled = !v.preview;
    play.onclick = (e) => { e.stopPropagation(); playSample(v.preview, play); };
    if (!lib) li.onclick = () => pick(v.id);
    else $('.add', li).onclick = async (e) => {
      const b = e.currentTarget;
      b.disabled = true; b.textContent = 'Adding…';
      const res = await fetch('/api/voices/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ownerId: v.ownerId, voiceId: v.id, name: v.name }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { b.disabled = false; b.textContent = 'Add & use'; $('.vl-sec .hint', box).textContent = /voices_write/i.test(out.error || '') ? 'This API key can\'t add voices: in ElevenLabs → API keys, edit the key and set "Voices" to Write (or paste the voice ID below if it\'s already yours).' : out.error || 'Could not add it'; return; }
      if (v.preview) previews[out.id] = v.preview;
      await loadElevenVoices(true);
      toast(`"${v.name.split(/ [-–] /)[0]}" is added to your ElevenLabs voices.`);
      pick(out.id);
    };
    return li;
  };
  const drawMine = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean), f = vlFilters;
    const filtered = !!(f.use || f.lang || f.gender || f.age);
    mineUl.replaceChildren();
    const inh = inherit();
    if (!words.length && !filtered) mineUl.appendChild(row({ name: inh.label + (inh.id ? ': ' + voiceName(inh.id) : ''), meta: elevenVoices?.find((x) => x.id === inh.id)?.meta || '', preview: previews[inh.id] }, { current: !anchor._value })).onclick = () => pick('');
    // (a voice without a label for something isn't ruled out by it: most premade voices are multilingual, for one)
    const fits = (v) => (!f.use || v.useCase === f.use) && (!f.gender || v.gender === f.gender) && (!f.age || v.age === f.age) && (!f.lang || !v.language || v.language === f.lang);
    const list = (elevenVoices || []).filter((v) => words.every((w) => v.find.includes(w)) && fits(v));
    for (const v of list) mineUl.appendChild(row(v, { current: anchor._value === v.id }));
    $('.vl-sec-mine', box).textContent = `Your voices (${list.length}${list.length !== (elevenVoices || []).length ? ' of ' + (elevenVoices || []).length : ''})`;
    if (!list.length && (words.length || filtered)) mineUl.appendChild(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'None of your voices match: see the library below.' }));
    if (elevenNote && !elevenVoices?.length) mineUl.appendChild(Object.assign(document.createElement('li'), { className: 'empty', textContent: elevenNote }));
  };
  let page = 0, libT = 0, seq = 0;
  const searchLib = async (next = false) => {
    page = next ? page + 1 : 0;
    const my = ++seq;
    const params = new URLSearchParams({ page });
    if (q.value.trim()) params.set('search', q.value.trim());
    const f = vlFilters;
    for (const [k, v] of [['use_cases', f.use], ['language', f.lang], ['gender', f.gender], ['age', f.age], ['category', f.quality], ['sort', f.sort]]) if (v) params.set(k, v);
    if (!next) { libUl.replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'Searching…' })); more.hidden = true; }
    let data, ok;
    try { const r = await fetch('/api/voice-library?' + params); ok = r.ok; data = await r.json(); } catch { ok = false; data = {}; }
    if (my !== seq || !box.isConnected) return;
    if (!next) libUl.replaceChildren();
    if (!ok) { libUl.appendChild(Object.assign(document.createElement('li'), { className: 'empty', textContent: /voices_read|permission/i.test(data.error || '') ? 'This API key can\'t browse the library (it needs the ElevenLabs "Voices" permission).' : data.error || 'The library search failed.' })); return; }
    const mine = new Set((elevenVoices || []).map((v) => v.id));
    for (const v of data.voices) {
      if (mine.has(v.id)) continue;
      libUl.appendChild(row({ ...v, meta: voiceMeta(v) }, { lib: true }));
    }
    if (!libUl.children.length) libUl.appendChild(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'No more voices found in the library.' }));
    more.hidden = !data.hasMore;
  };
  $('.vl-sec .hint', box).textContent = '"Add & use" saves it to your ElevenLabs account (one voice slot).';
  q.oninput = () => { drawMine(); clearTimeout(libT); libT = setTimeout(() => searchLib(), 450); };
  // the filters
  const sync = () => {
    for (const c of $$('.vl-chip', box)) c.classList.toggle('on', c.dataset.use === vlFilters.use);
    for (const seg of $$('.vl-seg', box)) for (const b of $$('button', seg)) b.classList.toggle('on', b.dataset.v === vlFilters[seg.dataset.f]);
    $('.vl-lang', box).value = vlFilters.lang;
    $('.vl-sort', box).value = vlFilters.sort;
    const n = ['lang', 'gender', 'age', 'quality'].filter((k) => vlFilters[k]).length;
    $('.vl-ftoggle', box).textContent = n ? `Filters · ${n}` : 'Filters';
    $('.vl-ftoggle', box).classList.toggle('active', !!n);
  };
  const refilter = () => { sync(); drawMine(); searchLib(); };
  for (const c of $$('.vl-chip', box)) c.onclick = () => { vlFilters.use = vlFilters.use === c.dataset.use ? '' : c.dataset.use; refilter(); };
  for (const seg of $$('.vl-seg', box)) for (const b of $$('button', seg)) b.onclick = () => { vlFilters[seg.dataset.f] = b.dataset.v; refilter(); };
  $('.vl-lang', box).onchange = (e) => { vlFilters.lang = e.target.value; refilter(); };
  $('.vl-sort', box).onchange = (e) => { vlFilters.sort = e.target.value; searchLib(); };
  $('.vl-ftoggle', box).onclick = () => { $('.vl-filters', box).hidden = !$('.vl-filters', box).hidden; };
  $('.vl-clear', box).onclick = () => { Object.assign(vlFilters, { use: '', lang: '', gender: '', age: '', quality: '' }); refilter(); };
  sync();
  more.onclick = () => searchLib(true);
  $('.vl-use', box).onclick = async () => {
    const id = $('.vl-id', box).value.trim();
    if (!/^[A-Za-z0-9]{10,}$/.test(id)) { $('.vl-id', box).setCustomValidity('That doesn\'t look like an ElevenLabs voice ID'); $('.vl-id', box).reportValidity(); return; }
    store.set('customVoices', [...customVoices().filter((c) => c.id !== id), { id, name: id.slice(0, 8) + '…' }]);
    await loadElevenVoices(true);
    pick(id);
  };
  $('.vl-id', box).oninput = (e) => e.target.setCustomValidity('');
  drawMine(); searchLib();
  // place it under the button, inside the window
  const r = anchor.getBoundingClientRect(), w = Math.min(440, innerWidth - 16);
  box.style.width = w + 'px';
  box.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  const below = innerHeight - r.bottom - 12, above = r.top - 12;
  if (below >= 320 || below >= above) { box.style.top = r.bottom + 4 + 'px'; box.style.maxHeight = Math.max(240, below) + 'px'; }
  else { box.style.bottom = innerHeight - r.top + 4 + 'px'; box.style.maxHeight = above + 'px'; }
  q.focus();
}

let sample = null;
export function playSample(url, btn) {
  if (sample) { sample.audio.pause(); if (sample.btn) sample.btn.textContent = '▶'; }
  if (!url || sample?.url === url) { sample = null; return; }
  const au = new Audio(url);
  sample = { audio: au, url, btn };
  if (btn) btn.textContent = '■';
  au.onended = () => { if (btn) btn.textContent = '▶'; sample = null; };
  au.play().catch(() => { if (btn) btn.textContent = '▶'; });
}

/** A 3D puppet's picture: its preview.png, or drawn from its model (it comes in when the model has loaded). */
function modelPicture(k) {
  const img = Object.assign(document.createElement('img'), { alt: '', draggable: false });
  if (k.manifest.preview) img.src = k.manifest.preview; else k.thumb?.().then((src) => { if (src) img.src = src; });
  return img;
}
/** A picture of a puppet kind's drawing (an <img>), or 🎭 when it has none. The blob URL for a drawing kept in the page is made once per kind. */
export function kindThumb(k) {
  if (k.voiceOnly) return '🎙';
  if (!k.url && !k.thumbSrc && k.svg) {
    const svg = k.svg instanceof Element ? new XMLSerializer().serializeToString(k.front || k.svg) : k.svg; // (Edgar's drawing is in the page)
    k.thumbSrc = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  }
  if (k.manifest?.rig === 'model') return modelPicture(k);
  const src = k.url || k.thumbSrc;
  return src ? Object.assign(document.createElement('img'), { src, alt: '' }) : '🎭';
}
/** A cast member's thumbnail: its drawing in its own colour, or a dot of its colour when its kind has no drawing. */
export function puppetThumb(c) {
  if (isNarrator(c)) return Object.assign(document.createElement('span'), { className: 'voice-thumb', textContent: '🎙' });
  const k = PUPPET_KINDS[kindId(c)], img = k && kindThumb(k);
  if (img instanceof Element) { if (c.hue) img.style.filter = `hue-rotate(${c.hue}deg)`; return img; }
  const dot = document.createElement('i'); dot.className = 'tile-dot'; dot.style.background = puppetColour(c); return dot;
}
export const KIND_BLURB = (c) => PUPPET_KINDS[kindId(c)]?.label || '';
export function renderPuppetRows() {
  const ul = $('#puppet-list');
  ul.innerHTML = '';
  for (const c of comp.cast) {
    const inScene = scene && laneOf(scene, c.id);
    ul.appendChild(assetRow({
      thumb: puppetThumb(c), name: c.name, meta: KIND_BLURB(c) + (inScene ? ' · in this scene' : ''),
      title: isNarrator(c) ? `${c.name}: a voice only. Click to put it in this scene, or drag it onto the timeline` : `${c.name}: click to put it in this scene, or drag it onto the stage or the timeline (where it lands on the time line is when it comes in)`,
      drag: [PUPPET_MIME, c.id], run: () => addPuppetToScene(c.id),
      acts: [{ text: '✎', title: `Edit ${c.name}: name, colour, voice, home…`, run: () => editPuppet(c) }],
    }));
  }
  filterAssets();
}
/** The puppet's settings: a light box, changes apply as you make them. It also holds the ElevenLabs voice library. */
let castBox = null; // { c, card, dlg, preview }: the open light box (preview: the live puppet beside the settings; a narrator has none)
function editPuppet(c) {
  if (castBox) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'lightbox puppet-box';
  const head = Object.assign(document.createElement('h2'), { textContent: c.name });
  const card = castCard(c, head);
  const row = Object.assign(document.createElement('div'), { className: 'row lb-buttons' });
  const done = Object.assign(document.createElement('button'), { type: 'button', className: 'primary', textContent: 'Done' });
  row.appendChild(done);
  const preview = isNarrator(c) ? null : puppetPreview(c);
  const main = Object.assign(document.createElement('div'), { className: 'pb-main' });
  main.append(head, card, $('#eleven-status'), row);
  if (preview) { dlg.classList.add('with-preview'); dlg.append(preview.el); }
  dlg.append(main);
  document.body.appendChild(dlg);
  castBox = { c, card, dlg, preview };
  const close = () => { if (dlg.open) dlg.close(); };
  done.onclick = close;
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => { // the voice library goes back to its shelf
    $('#voice-host').append($('#eleven-status'));
    preview?.destroy();
    castBox = null; dlg.remove();
  });
  dlg.showModal();
  $('.cast-name', card).focus();
  $('.cast-name', card).select();
  loadElevenVoices();
}
function castCard(c, title) {
  const v = c.voice ||= voiceFrom();
  const card = document.createElement('div');
  card.className = 'cast-card';
  card.dataset.id = c.id;
  card.innerHTML = `
    <div class="cast-head">
      <span class="cast-swatch" title="Colour"></span>
      <input type="text" class="cast-name" spellcheck="false" title="Name (used in [as Name])">
      <button class="small cast-test" title="Hear this puppet's voice">▶ Voice</button>
      <button class="small cast-rig" title="Open this puppet's drawing in the puppet editor: its parts and joints">Edit drawing…</button>
      <button class="small cast-export" title="Save this puppet as a .puppet file (its drawing, colour, size and voice) to use in another show or on another computer">Export…</button>
      <button class="small cast-del" title="Remove from the cast">✕</button>
    </div>
    <label>Colour <input type="range" class="cast-hue" min="0" max="359" step="1"></label>
    <div class="cast-grid">
      <label class="span2">Puppet <select class="c-kind"></select></label>
      <label class="v-eleven">Voice <span class="v-pick-host"></span></label>
      <label class="v-eleven">Model <select class="v-model">
        <option value="">Default (from .env)</option>
        <option value="eleven_turbo_v2_5">Turbo v2.5 · 0.5 credit/char</option>
        <option value="eleven_flash_v2_5">Flash v2.5 · fastest</option>
        <option value="eleven_multilingual_v2">Multilingual v2 · richest</option>
      </select></label>
      <label>Home <select class="h-spot"></select></label>
      <label title="Which side of it we usually see. Each scene can start it another way, and [turn left] in a clip turns it">Facing <select class="h-profile"></select></label>
      <label>Size <input type="number" class="h-scale" min="0.2" max="3" step="0.05"></label>
    </div>
    <label class="check"><input type="checkbox" class="h-hidden"> Starts off stage (bring it on with [appear] or [beamIn])</label>`;
  const q = (s) => $(s, card);
  q('.cast-swatch').style.filter = `hue-rotate(${c.hue || 0}deg)`;
  q('.cast-name').value = c.name;
  setOptions(q('.c-kind'), Object.entries(PUPPET_KINDS).filter(([, k]) => k.svg && !k.voiceOnly).map(([id, k]) => ({ value: id, label: `${k.label} (${k.about})` })), kindId(c));
  q('.c-kind').onchange = () => { c.kind = q('.c-kind').value; facing(); save(); syncActors(); layoutActors(); actors.get(c.id)?.goHome(); renderPuppetRows(); castBox?.preview?.rebuild(); };
  q('.cast-hue').value = c.hue || 0;
  q('.v-model').value = v.model || '';
  setOptions(q('.h-spot'), STAGE_SPOTS.map((s) => ({ value: s, label: ACTION.label('', s) })), c.home?.spot || 'center');
  const facing = () => {
    const sides = kindProfiles.get(c.kind) || [];
    setOptions(q('.h-profile'), (sides.length ? sides : ['front']).map((n) => ({ value: n, label: PROFILES[n].label })), sides.includes(c.home?.profile) ? c.home.profile : 'front');
    q('.h-profile').closest('label').hidden = !sides.length;
  };
  facing();
  q('.h-scale').value = c.home?.scale ?? 1;
  q('.h-hidden').checked = !!c.home?.hidden;
  q('.cast-del').disabled = comp.cast.length < 2;
  q('.cast-hue').oninput = () => { c.hue = +q('.cast-hue').value; q('.cast-swatch').style.filter = `hue-rotate(${c.hue}deg)`; actors.get(c.id)?.applyLook(); castBox?.preview?.look(); save(); };
  q('.cast-hue').onchange = () => { renderTimeline(); renderPuppetRows(); };
  q('.cast-name').onchange = () => { renamePuppet(c, q('.cast-name')); title.textContent = c.name; };
  q('.cast-name').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); q('.cast-name').blur(); } };
  q('.v-pick-host').appendChild(voicePicker({
    value: v.elevenVoice || '', title: `${c.name}'s voice: lines use it unless they choose their own`,
    inherit: () => ({ label: 'Default', id: elevenDefault }),
    onPick: (id) => { v.elevenVoice = id; save(); renderTimeline(); },
  }));
  q('.v-model').onchange = () => { v.model = q('.v-model').value; save(); };
  const home = () => { c.home = { spot: q('.h-spot').value, scale: Math.min(3, Math.max(0.2, parseFloat(q('.h-scale').value) || 1)), hidden: q('.h-hidden').checked, ...(q('.h-profile').value !== 'front' ? { profile: q('.h-profile').value } : {}) }; save(); if (!running) actors.get(c.id)?.goHome(); renderTimeline(); };
  q('.h-spot').onchange = home; q('.h-scale').onchange = home; q('.h-hidden').onchange = home;
  q('.h-profile').onchange = () => { home(); castBox?.preview?.face(q('.h-profile').value); };
  q('.cast-test').onclick = (e) => {
    const a = actors.get(c.id);
    if (previews[v.elevenVoice]) return playSample(previews[v.elevenVoice], e.currentTarget);
    if (a) speakAs(a, isNarrator(c) ? 'Once upon a time, there was a puppet show.' : `[wave] Hi, I'm ${c.name}.`);
  };
  q('.cast-export').onclick = () => exportPuppet(c);
  q('.cast-rig').hidden = PUPPET_KINDS[kindId(c)]?.manifest?.rig !== 'cutout';
  q('.cast-rig').onclick = () => openEditor(kindId(c));
  q('.cast-del').onclick = async () => {
    editorFlush();
    if (comp.scenes.some((s) => s.lanes.some((l) => l.who === c.id && l.locked))) return ui.alert(`${c.name} has a locked layer. Unlock it first (select it in the timeline and press L).`, 'Remove puppet');
    const used = comp.scenes.filter((s) => s.lanes.some((l) => l.who === c.id && l.clips?.some((k) => k.text.trim()))).length;
    if (!(await ui.confirm(`Remove ${c.name} from the cast?${used ? ` It has lines or actions in ${used} scene${used === 1 ? '' : 's'}; those are deleted.` : ''}`, { title: 'Remove puppet', ok: 'Remove', danger: true }))) return;
    comp.cast = comp.cast.filter((x) => x !== c);
    for (const s of comp.scenes) s.lanes = s.lanes.filter((l) => l.who !== c.id);
    if (tl.sel === 'p:' + c.id) tl.sel = null;
    save(); syncActors(); palette.render(); renderTimeline(); renderDetail(); renderPuppetRows(); renderComposer();
    castBox?.dlg.close();
  };
  if (isNarrator(c)) { // (no drawing and no place on the stage: its name, colour on the timeline and voice are all there is)
    for (const s of ['.c-kind', '.h-spot', '.h-profile', '.h-scale', '.h-hidden']) q(s).closest('label').remove();
    q('.cast-rig').remove(); q('.cast-export').remove();
  }
  return card;
}
function renamePuppet(c, input) {
  const name = slugName(input.value);
  if (!name) { input.value = c.name; return; }
  if (comp.cast.some((x) => x !== c && x.name.toLowerCase() === name.toLowerCase())) { ui.alert(`There's already a puppet called ${name}.`, 'Rename'); input.value = c.name; return; }
  const old = c.name;
  c.name = name;
  input.value = name;
  // the scenes' [after Old] become [after New]
  editorFlush();
  const re = new RegExp(`\\[(after|as)([ :]+)${old.replace(/[.]/g, '\\.')}(\\s*)\\]`, 'gi');
  for (const s of comp.scenes) for (const l of s.lanes) for (const k of l.clips || []) k.text = k.text.replace(re, `[$1$2${name}$3]`);
  save(); palette.render(); renderTimeline(); renderDetail(); renderPuppetRows(); renderComposer();
  actors.get(c.id)?.svg.setAttribute('aria-label', name);
}
/** A picture of a kind of puppet: its preview.png, else its drawing (an installed one as a picture, Edgar copied from the page). */
function kindPreview(k) {
  if (k.voiceOnly) return Object.assign(document.createElement('span'), { className: 'voice-pic', textContent: '🎙' });
  if (k.manifest?.rig === 'model') return modelPicture(k);
  if (k.manifest?.preview || k.url) return Object.assign(document.createElement('img'), { src: k.manifest?.preview || k.url, alt: '', loading: 'lazy', draggable: false });
  const svg = (k.front || k.svg).cloneNode(true);
  svg.querySelector('defs')?.remove(); // (the shared ones are in the page)
  prefixIds(svg, 'pk-');
  svg.removeAttribute('id'); svg.removeAttribute('width'); svg.removeAttribute('height');
  return svg;
}
/** + Add puppet: a light box of the installed puppets, with pictures; click one to add it to the cast. The other ways to get a puppet are below. */
function puppetPicker() {
  const kinds = Object.entries(PUPPET_KINDS).filter(([, k]) => k.svg);
  const dlg = document.createElement('dialog');
  dlg.className = 'lightbox puppet-picker';
  dlg.innerHTML = `<div class="pp-head"><h2>Add a puppet</h2><input type="search" class="pp-filter" placeholder="Filter by name…" aria-label="Filter puppets"></div>
    <div class="pp-grid" role="list"></div><p class="pp-none hint" hidden>No puppet matches.</p>
    <div class="row pp-foot"><button type="button" class="small" data-a="import" title="Install a .puppet file, or a rigged 3D model (.glb)">Import a puppet…</button>
      <button type="button" class="small" data-a="editor" title="Rig a drawing in the puppet editor">Make from a drawing…</button>
      <button type="button" class="small" data-a="guide" title="How to make a puppet package, for you and AI">Guide for you and AI</button>
      <button type="button" class="small" data-a="starter" title="A puppet package to copy">Starter puppet</button>
      ${kinds.some(([, k]) => !k.builtIn) ? '<button type="button" class="small" data-a="uninstall">Uninstall…</button>' : ''}
      <span class="grow"></span><button type="button" data-a="close">Cancel</button></div>`;
  const grid = $('.pp-grid', dlg), filter = $('.pp-filter', dlg);
  const close = () => { if (dlg.open) dlg.close(); };
  for (const [id, k] of kinds) {
    const n = comp.cast.filter((c) => kindId(c) === id).length;
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'pp-card', title: k.manifest?.description || `${k.label} (${k.about})` });
    b.setAttribute('role', 'listitem');
    b.dataset.find = `${k.label} ${k.about}`.toLowerCase();
    const pic = Object.assign(document.createElement('div'), { className: 'pp-pic' });
    pic.appendChild(kindPreview(k));
    b.append(pic, Object.assign(document.createElement('b'), { textContent: k.label }), Object.assign(document.createElement('span'), { textContent: k.about }));
    if (n) b.appendChild(Object.assign(document.createElement('i'), { className: 'pp-in', textContent: `${n} in cast` }));
    b.onclick = () => { close(); addPuppet(id); };
    grid.appendChild(b);
  }
  filter.oninput = () => {
    const q = filter.value.trim().toLowerCase();
    let shown = 0;
    for (const b of grid.children) shown += !(b.hidden = !!q && !b.dataset.find.includes(q));
    $('.pp-none', dlg).hidden = !!shown;
  };
  filter.onkeydown = (e) => { if (e.key === 'Enter') [...grid.children].find((b) => !b.hidden)?.click(); };
  const acts = {
    import: () => puppetIn.click(),
    editor: () => openEditor(),
    guide: () => open('/docs/PUPPET_PACKAGE.md', '_blank', 'noopener'),
    starter: () => { location.href = '/api/puppets/starter'; },
    uninstall: () => uninstallMenu($('#btn-cast-add')),
    close: () => {},
  };
  $('.pp-foot', dlg).onclick = (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) { close(); acts[a](); } };
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.appendChild(dlg);
  dlg.showModal();
  filter.focus();
}


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupVoices() {
  $('#btn-cast-add').onclick = () => puppetPicker();
}
