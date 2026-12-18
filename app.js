// Edgar puppet theatre: build a composition out of scenes, preview it, then present it full screen.
//
//   composition  = a cast of puppets + an ordered list of scenes + audio tracks
//   scene        = a timeline: one lane per puppet in it (its dialogue and [actions]) and pieces of art, each in the
//                  scene from an `in` to an `out` time, in a stacking order, and a trigger that says how the show
//                  moves on afterwards; [after Name] in a lane waits for that puppet to finish
//   cast         = puppets on the stage, each with a name, colour, ElevenLabs voice and home spot
//   track        = a sound file that plays under a run of scenes (from one scene to another)
//
// The page is a builder (preview, timeline, script, actions, scenes) in dockable panels (dock.js). Present puts the same stage full screen.
import { createScriptEditor, createActionPalette } from './script-editor.js';
import { initDock } from './dock.js';
import { chartSvg, newChart, CHART_TYPES, PALETTE } from './charts.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---- stage geometry and the action catalog ------------------------------------------------------------------
const STAGE_SPOTS = ['topLeft', 'topCenter', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottomCenter', 'bottomRight'];
const STAGE_MOVES = { move: 'walk', walk: 'walk', glide: 'walk', poof: 'poof', fade: 'fade', teleport: 'beam', beam: 'beam', transport: 'beam', jumpto: 'instant', instant: 'instant' };
const SPOT_ARROWS = { topLeft: '↖', topCenter: '↑', topRight: '↗', left: '←', center: '●', right: '→', bottomLeft: '↙', bottomCenter: '↓', bottomRight: '↘' };
let soundFiles = [];   // [{ name, file, url }] from the server
let comp = null;       // the composition being edited

const ACTION = (() => {
  const keys = (o) => Object.keys(o);
  const lower = (list) => new Set(list.map((x) => x.toLowerCase()));
  const gestures = keys(EdgarPuppet.GESTURES), poses = keys(EdgarPuppet.POSES), expressions = keys(EdgarPuppet.EXPRESSIONS);
  const eyes = ['open', 'half', 'closed', 'blink', 'wink'];
  const gaze = ['lookLeft', 'lookRight', 'lookUp', 'lookDown', 'lookCenter'];
  const mouths = [...EdgarPuppet.FRAMES.map((f) => 'mouth' + f[0].toUpperCase() + f.slice(1)), 'mouthAuto'];
  const stageVerbs = ['move', 'poof', 'fade', 'teleport', 'jumpTo', 'vanish', 'appear', 'beamOut', 'beamIn', 'scale', 'grow', 'shrink', 'resetScene', 'shake', 'lightning', 'flash', 'zoomPunch'];
  const stageOther = lower(['vanish', 'disappear', 'appear', 'reappear', 'beamOut', 'beamIn', 'scale', 'size', 'grow', 'bigger', 'shrink', 'smaller', 'resetScene', 'reset', 'shake', 'lightning', 'flash', 'zoomPunch', 'punch']);
  const G = lower([...gestures, ...poses, 'release']), F = lower([...expressions, ...eyes, ...gaze, ...mouths]);
  const words = (x) => String(x).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  const castNames = () => (comp?.cast || []).map((c) => c.name);
  function kindOf(name) {
    const n = String(name).toLowerCase();
    if (n === 'as' || n === 'after') return 'cast';
    if (n === 'pause') return 'pause';
    if (n === 'show' || n === 'hide' || n === 'bg' || n === 'background') return 'art';
    if (STAGE_MOVES[n] || stageOther.has(n)) return 'stage';
    if (G.has(n)) return 'gesture';
    if (F.has(n) || n.startsWith('mouth')) return 'face';
    return 'other';
  }
  function label(name, arg) {
    if (!name) return STAGE_SPOTS.includes(arg) ? `${SPOT_ARROWS[arg]} ${words(arg)}` : arg;
    const n = name.toLowerCase();
    if (n === 'after') return arg ? `after ${arg}` : 'after…';
    if (n === 'as') return arg ? `${arg}:` : 'speaker';
    if (n === 'pause') return arg ? `pause ${arg}s` : 'pause';
    if (n === 'show' || n === 'hide') return arg ? `${n}: ${arg}` : `${n} art`;
    if (n === 'scale' || n === 'size') return arg ? `size ×${arg}` : 'size';
    if (['shake', 'lightning', 'flash', 'zoompunch', 'punch'].includes(n)) return words(name) + (arg ? ` ×${arg}` : '');
    if (STAGE_SPOTS.includes(arg)) return `${words(name)} ${SPOT_ARROWS[arg]} ${words(arg)}`;
    return words(name) + (arg ? ' ' + arg : '');
  }
  function argFor(verb) {
    const n = String(verb).toLowerCase();
    if (n === 'as' || n === 'after') return { type: 'choice', options: castNames().map((c) => ({ value: c, label: c })) };
    if (n === 'pause') return { type: 'number', min: 0, max: 30, step: 0.5, placeholder: '0.5', label: 'seconds' };
    if (STAGE_MOVES[n]) return { type: 'choice', options: STAGE_SPOTS };
    if (['appear', 'reappear', 'beamin'].includes(n)) return { type: 'choice', options: STAGE_SPOTS, optional: true, optionalLabel: 'where it was' };
    if (n === 'scale' || n === 'size') return { type: 'number', min: 0.2, max: 3, step: 0.05, placeholder: '1', label: '× normal' };
    if (['shake', 'lightning', 'flash', 'zoompunch', 'punch'].includes(n)) return { type: 'number', min: 0.2, max: 3, step: 0.1, placeholder: '1', label: '× strength' };
    if (n === 'show' || n === 'hide') return { type: 'choice', options: artNames() };
    return null;
  }
  const verbGroups = () => [
    { label: 'Cast', verbs: ['after'] },
    { label: 'Gestures', verbs: gestures }, { label: 'Poses (held)', verbs: [...poses, 'release'] },
    { label: 'Expression', verbs: expressions }, { label: 'Eyes', verbs: [...eyes, ...gaze] }, { label: 'Mouth', verbs: mouths },
    { label: 'Stage', verbs: stageVerbs }, { label: 'Art', verbs: ['show', 'hide'] }, { label: 'Timing', verbs: ['pause'] },
  ];
  const T = (list) => list.map((x) => `[${x}]`);
  const paletteGroups = [
    { id: 'gesture', kind: 'gesture', label: 'Gestures', items: () => [{ title: 'Gestures', items: T(gestures) }, { title: 'Poses (held until released)', items: T([...poses, 'release']) }] },
    { id: 'face', kind: 'face', label: 'Face', items: () => [{ title: 'Expression', items: T(expressions) }, { title: 'Eyes', items: T([...eyes, ...gaze]) }, { title: 'Mouth (held)', items: T(mouths) }] },
    { id: 'stage', kind: 'stage', label: 'Stage', spotPicker: true, items: ({ spot }) => [
      { title: 'Go to the chosen spot', items: [`[move ${spot}]`, `[poof ${spot}]`, `[fade ${spot}]`, `[teleport ${spot}]`, `[jumpTo ${spot}]`] },
      { title: 'Disappear and appear', items: ['[vanish]', `[appear ${spot}]`, '[beamOut]', `[beamIn ${spot}]`] },
      { title: 'Size', items: T(['scale 0.5', 'scale 0.75', 'scale 1', 'scale 1.5', 'grow', 'shrink']) },
      { title: 'Everyone', items: ['[resetScene]'] },
      { title: 'Stage events (the whole stage, on this word)', items: ['[shake]', '[shake 2]', '[lightning]', '[flash]', '[zoomPunch]'] },
    ] },
    { id: 'pause', kind: 'pause', label: 'Timing', items: () => [{ title: 'Silence', items: T(['pause', 'pause 1', 'pause 2', 'pause 3', 'pause 5']) }] },
  ];
  return { gestures, poses, expressions, eyes, gaze, mouths, kindOf, label, argFor, verbGroups, paletteGroups };
})();

// ---- light box: in-page alert / confirm / prompt -------------------------------------------------------------
function setOptions(sel, options, keep = sel.value) {
  sel.innerHTML = '';
  for (const o of options) sel.add(new Option(o.label, o.value));
  sel.value = options.some((o) => o.value === keep) ? keep : options[0]?.value ?? '';
}
function openDialog({ title = '', message = '', fields = [], ok = 'OK', cancel = 'Cancel', danger = false, validate } = {}) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'lightbox';
    const form = document.createElement('form');
    form.method = 'dialog';
    if (title) form.appendChild(Object.assign(document.createElement('h2'), { textContent: title }));
    if (message) form.appendChild(Object.assign(document.createElement('p'), { className: 'lb-msg', textContent: message }));
    const inputs = {};
    for (const f of fields) {
      const label = Object.assign(document.createElement('label'), { textContent: f.label || '' });
      const el = document.createElement(f.options ? 'select' : f.multiline ? 'textarea' : 'input');
      if (f.options) setOptions(el, f.options, f.value); else el.value = f.value ?? '';
      if (f.multiline) el.rows = f.rows || 7;
      if (f.readonly) el.readOnly = true;
      el.name = f.name;
      label.appendChild(el);
      form.appendChild(label);
      inputs[f.name] = el;
    }
    const err = Object.assign(document.createElement('p'), { className: 'lb-error', hidden: true });
    form.appendChild(err);
    const row = Object.assign(document.createElement('div'), { className: 'row lb-buttons' });
    if (cancel) row.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: cancel, onclick: () => finish(null) }));
    const okBtn = Object.assign(document.createElement('button'), { type: 'submit', textContent: ok, className: danger ? 'danger' : 'primary' });
    row.appendChild(okBtn);
    form.appendChild(row);
    dlg.appendChild(form);
    document.body.appendChild(dlg);
    let done = false;
    function finish(result) { if (done) return; done = true; dlg.close(); dlg.remove(); resolve(result); }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const values = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
      const problem = validate?.(values);
      if (problem) { err.textContent = problem; err.hidden = false; return; }
      finish(values);
    });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) finish(null); });
    dlg.showModal();
    const first = fields.find((f) => !f.readonly);
    (first ? inputs[first.name] : okBtn).focus();
    if (first && !first.multiline && !first.options) inputs[first.name].select();
  });
}
// menu icons: 16 × 16 line drawings in the text's colour (a danger item's is red too)
const MENU_ICONS = Object.fromEntries(Object.entries({
  open: '<path d="M1.5 4.5v8h11l2-5.5H4.2L2.5 12.5"/><path d="M1.5 4.5V3h4l1.5 1.5h5V7"/>',
  saveAs: '<path d="M2.5 2.5h9l2 2v9h-11z"/><path d="M5 2.5v3.5h5V2.5"/><rect x="5" y="9" width="6" height="4.5"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  recent: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>',
  new: '<path d="M3.5 1.5h6l3 3v10h-9z"/><path d="M9.5 1.5v3h3M8 7.5v4.5M5.75 9.75h4.5"/>',
  duplicate: '<rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"/>',
  export: '<path d="M8 10V2M5 4.8L8 1.8l3 3M2.5 9.5v4h11v-4"/>',
  import: '<path d="M8 2v8M5 7l3 3 3-3M2.5 9.5v4h11v-4"/>',
  select: '<path d="M3.5 1.75v11.5l3-3 2 4.5 2-.9-2-4.4h4.25z" fill="currentColor" stroke-width="1"/>',
  direct: '<path d="M3.5 1.75v11.5l3-3 2 4.5 2-.9-2-4.4h4.25z" fill="#fff" stroke-width="1.1"/>',
  hand: '<path d="M5 8.5V3.25a1 1 0 0 1 2 0V7.5M7 7V2.25a1 1 0 0 1 2 0V7M9 7V3a1 1 0 0 1 2 0v4.5M11 7.5V5a1 1 0 0 1 2 0v4.5c0 3-1.75 5-4.5 5H8c-1.75 0-2.75-.75-3.75-2.25L2.5 9.6a1 1 0 0 1 1.6-1.2L5 9.5"/>',
  pen: '<path d="M8 1.5l5 5.5-2.5 6.5h-5L3 7z"/><circle cx="8" cy="8.5" r="1.25"/><path d="M8 1.5v5.75M5.5 13.5h5v1.5h-5z"/>',
  play: '<path d="M4.5 2.5v11l9-5.5z" fill="currentColor"/>',
  playFrom: '<path d="M2.5 2.5v11"/><path d="M5.5 2.5v11l8-5.5z" fill="currentColor"/>',
  stop: '<rect x="3.5" y="3.5" width="9" height="9" rx="1" fill="currentColor"/>',
  reset: '<path d="M2.75 8a5.25 5.25 0 1 0 1.6-3.8"/><path d="M2.5 1.75v3h3"/>',
  puppet: '<circle cx="8" cy="5" r="3"/><path d="M3 14.5c0-3 2.2-5 5-5s5 2 5 5M8 2V.5"/>',
  art: '<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><circle cx="5.5" cy="6.25" r="1.25"/><path d="M2 12l3.75-3.5 2.75 2.5 2-2 3.5 3.25"/>',
  audio: '<path d="M6 12.5V3l7.5-1.5V11"/><circle cx="4.25" cy="12.5" r="1.75"/><circle cx="11.75" cy="11" r="1.75"/>',
  text: '<path d="M3 3.5V2.5h10v1M8 2.5v11M6 13.5h4"/>',
  chart: '<path d="M2 13.5h12M4 13.5V8M7 13.5V4M10 13.5V9.5M13 13.5V6"/>',
  shape: '<rect x="1.75" y="1.75" width="7" height="7" rx="1"/><circle cx="10.5" cy="10.5" r="3.75"/>',
  trash: '<path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.75 6.5v4.5M9.25 6.5v4.5"/>',
}).map(([k, d]) => [k, `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`]));
const ui = {
  alert: (message, title = '') => openDialog({ title, message, cancel: null }),
  confirm: async (message, opts = {}) => !!(await openDialog({ message, ...opts })),
  prompt: async (title, value, opts = {}) => (await openDialog({ title, fields: [{ name: 'v', label: opts.label || '', value }], ...opts }))?.v ?? null,
};
/** A small menu under a button. items: [{ label, run, danger, icon }], { label, sub: [items] } (a submenu, opened by pointing at it or clicking it), or null for a separator.
 *  icon: a name from MENU_ICONS (once one item of a list has an icon, the others leave room for one, so the labels line up). */
function menuAt(anchor, items) {
  $('.panel-menu')?.remove();
  const menu = document.createElement('ul');
  menu.className = 'panel-menu';
  const fill = (ul, list) => {
    const icons = list.some((it) => it?.icon);
    for (const it of list) {
      if (!it) { ul.appendChild(Object.assign(document.createElement('li'), { className: 'sep' })); continue; }
      const li = document.createElement('li');
      if (it.note) { li.className = 'note'; li.textContent = it.note; ul.appendChild(li); continue; } // a line of help, not a choice
      li.textContent = it.label;
      if (icons) li.insertAdjacentHTML('afterbegin', `<span class="mi-ico">${MENU_ICONS[it.icon] || ''}</span>`);
      if (it.danger) li.className = 'danger';
      if (it.current) li.className = 'current';
      if (it.sub) {
        li.classList.add('has-sub');
        const sub = Object.assign(document.createElement('ul'), { className: 'panel-menu sub' });
        if (it.sub.length) fill(sub, it.sub); else sub.innerHTML = '<li class="note">Nothing yet</li>';
        li.appendChild(sub);
        const open = () => { // beside it, kept on the screen
          li.classList.add('open');
          const r = li.getBoundingClientRect();
          sub.style.left = (r.right + sub.offsetWidth + 6 > innerWidth ? r.left - sub.offsetWidth - 2 : r.right + 2) + 'px';
          sub.style.top = Math.max(8, Math.min(r.top - 4, innerHeight - sub.offsetHeight - 8)) + 'px';
        };
        li.onmouseenter = open;
        li.onmouseleave = () => li.classList.remove('open');
        li.onclick = (e) => { if (!sub.contains(e.target)) open(); };
      } else li.onclick = (e) => { e.stopPropagation(); menu.remove(); it.run(); };
      ul.appendChild(li);
    }
  };
  fill(menu, items);
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 8) + 'px';
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('pointerdown', off); } }), 0);
}

// ---- saved data: on the server (data/*.json), with a copy in this browser for when the server is away -------------
const store = await (async () => {
  const LOCAL = { settings: 'edgar.settings', scripts: 'edgar.scripts', customVoices: 'edgar.customVoices' }; // (compositions are files of their own: see shows)
  const readLocal = (k) => { try { return JSON.parse(localStorage.getItem(LOCAL[k])); } catch { return null; } };
  let server = null;
  try { const r = await fetch('/api/store'); if (r.ok) server = await r.json(); } catch { /* offline */ }
  const data = {};
  for (const k of Object.keys(LOCAL)) data[k] = server ? server[k] ?? null : readLocal(k);
  let timers = {};
  const patches = {};
  const push = (k, keepalive = false) => {
    const body = patches[k] ? JSON.stringify(patches[k]) : JSON.stringify(data[k] ?? null);
    const method = patches[k] ? 'PATCH' : 'PUT';
    delete patches[k];
    return fetch('/api/store/' + k, { method, headers: { 'Content-Type': 'application/json' }, body, keepalive }).catch(() => {});
  };
  const local = (k) => { try { localStorage.setItem(LOCAL[k], JSON.stringify(data[k])); } catch { /* full */ } };
  return {
    online: !!server,
    get: (k, fallback) => data[k] ?? fallback,
    set(k, v) {
      data[k] = v; delete patches[k]; local(k);
      if (!server) return;
      clearTimeout(timers[k]);
      timers[k] = setTimeout(() => { delete timers[k]; push(k); }, 400);
    },
    patch(k, part) {
      data[k] = { ...(data[k] || {}), ...part }; local(k);
      if (!server) return;
      patches[k] = { ...(patches[k] || {}), ...Object.fromEntries(Object.entries(part).map(([key, v]) => [key, v === undefined ? null : v])) };
      clearTimeout(timers[k]);
      timers[k] = setTimeout(() => { delete timers[k]; push(k); }, 300);
    },
    pending: () => Object.keys(timers).length > 0,
    flush() { for (const k of Object.keys(timers)) { clearTimeout(timers[k]); push(k, true); } timers = {}; },
  };
})();
window.edgarStore = store;
const settings = { ...(store.get('settings') || {}) };
function remember(key, value) { settings[key] = value; store.patch('settings', { [key]: value }); }

// ---- compositions -----------------------------------------------------------------------------------------------
const HUES = [0, 200, 110, 285, 45, 330, 160];
const NAMES = ['Edgar', 'Edna', 'Otto', 'Mabel', 'Ezra', 'Elsie', 'Felix'];
const slugName = (s) => String(s || '').trim().replace(/\s+/g, '-').replace(/[^\w.-]/g, '').slice(0, 24);
const voiceFrom = (o = {}) => ({ engine: 'elevenlabs', elevenVoice: o.elevenVoice || '', model: o.model || '', rate: +o.rate || 1 });
const newPuppet = (name, hue = 0, home = { spot: 'center', scale: 1, hidden: false }, voice = voiceFrom(settings), kind = 'edgar') => ({ id: uid(), name, kind, hue, voice, home });
// A scene is one lane per puppet. Every lane starts when the scene starts, so puppets can talk and act at once;
// [after Name] in a lane waits until that puppet finishes what it is doing (to take turns).
// A puppet is in a scene when the scene has a lane for it. lane.in / lane.out (and art.in / art.out) are seconds from the
// scene's start (in defaults to 0, out to the end of the scene); scene.duration is the run time, absent = Auto (it lasts
// until its scripts finish). tl: 1 marks a scene that has been through the timeline migration.
const newScene = (name, text = '', who = null) => { const sc = { id: uid(), name, lanes: [{ id: uid(), who, text }], trigger: { type: 'click', delay: 2 }, tl: 1 }; clipsFromScripts(sc, []); return sc; };
/** Old scenes were one text where [as Name] handed the lines to a puppet: make lanes that take turns the same way. */
function lanesFromText(text, cast) {
  text = String(text || '');
  const byName = (n) => cast.find((c) => c.name.toLowerCase() === String(n).toLowerCase());
  const segs = [];
  let who = cast[0]?.id ?? null, last = 0;
  const push = (t) => { if (!t.trim()) return; const prev = segs[segs.length - 1]; if (prev && prev.who === who) prev.text += t; else segs.push({ who, text: t }); };
  for (const m of text.matchAll(/\[as[ :]+([\w.-]+)\s*\]\s*/gi)) {
    push(text.slice(last, m.index));
    const c = byName(m[1]);
    if (c) who = c.id;
    last = m.index + m[0].length;
  }
  push(text.slice(last));
  if (!segs.length) return [{ id: uid(), who: cast[0]?.id ?? null, text: '' }];
  const lanes = [];
  segs.forEach((sg, i) => {
    let lane = lanes.find((l) => l.who === sg.who);
    if (!lane) lanes.push((lane = { id: uid(), who: sg.who, text: '' }));
    const prev = segs[i - 1];
    const wait = prev ? `[after ${cast.find((c) => c.id === prev.who)?.name}] ` : '';
    lane.text += (lane.text && !/\s$/.test(lane.text) ? ' ' : '') + wait + sg.text.trim();
  });
  return lanes;
}
function migrateScenes(c) {
  for (const s of c.scenes) {
    if (!Array.isArray(s.lanes)) { s.lanes = lanesFromText(s.text, c.cast); delete s.text; }
    for (const l of s.lanes) { l.id ||= uid(); if (!Array.isArray(l.clips)) l.text = String(l.text || ''); if (!c.cast.some((x) => x.id === l.who)) l.who = c.cast.find((x) => !s.lanes.some((o) => o.who === x.id))?.id ?? null; }
    if (!s.tl) { // before the timeline every puppet was in every scene: give each one a (maybe empty) lane, so old shows look the same
      s.tl = 1;
      s.lanes = s.lanes.filter((l) => l.who || String(l.text || '').trim() || l.clips?.length);
      for (const x of c.cast) if (!s.lanes.some((l) => l.who === x.id)) s.lanes.push({ id: uid(), who: x.id, text: '' });
    }
  }
}

// ---- clips: what a puppet says and does, placed on the timeline ---------------------------------------------------------
// lane.clips = [{ id, kind: 'say' | 'act', t, text, voice?, len?, lenH? }], t in seconds from the scene's start. voice: an ElevenLabs voice id for
// this line only (else the puppet's own voice). A dialog clip ('say') is a line: words, with
// [actions] in it if you like; an action clip ('act') is actions only, like [wave + kick] [shrug]. While its puppet is in the scene (from its in to
// its out) each clip starts at its time: a line cuts off the line before it if that is still talking, and actions play alongside the lines.
// len / lenH: how long it took the last time it played all the way through, and a hash of the text it had then (so an edit makes it an estimate again).
// Scenes from before clips had one script per puppet (lane.text) that ran from its in, with [after Name] to take turns: clipsFromScripts turns each
// sentence into a clip, at the time it would have been spoken.
// (These are function declarations: they run while the compositions load, before the rest of the file.)
function textHash(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return h; }
function wordCount(text) { return String(text).replace(/\[[^\]]*(?:\]|$)/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; }
function pauseSecs(text) { let n = 0; for (const m of String(text).matchAll(/\[pause(?:[ :]+([\d.]+))?\s*\]/gi)) n += Math.min(10, parseFloat(m[1]) || 0.5); return n; }
/** How long an action takes, about: a gesture its length, a walk a second or so, the rest a moment. */
function actPartSecs(name) {
  const n = String(name).toLowerCase(), G = EdgarPuppet.GESTURES, k = Object.keys(G).find((x) => x.toLowerCase() === n);
  if (k) return (G[k].dur || 1000) / 1000;
  if (STAGE_MOVES[n]) return STAGE_MOVES[n] === 'instant' ? 0.1 : 1.2;
  return 0.2;
}
/** About how long a clip takes: a line ~0.38 s a word plus its pauses; actions one after another (a group, its longest). */
function clipEstimate(c) {
  if (c.kind !== 'act') return Math.max(0.4, pauseSecs(c.text) + wordCount(c.text) * 0.38);
  let n = pauseSecs(c.text);
  for (const m of String(c.text).matchAll(/\[([^\]]*)\]/g)) {
    const parts = m[1].split('+').map((x) => x.trim().split(/[ :]+/)[0]).filter(Boolean);
    if (parts.length && parts[0].toLowerCase() !== 'pause') n += Math.max(...parts.map(actPartSecs));
  }
  return Math.max(0.4, n);
}
/** [seconds the clip runs, is that an estimate?]: measured the last time it played, or guessed. */
/** What a clip's measured length depends on: its text, and its own voice if it has one (another voice speaks at another pace). */
function clipHash(c) { return textHash(c.voice ? c.text + '\u0001' + c.voice : c.text); }
function clipSecs(c) { return c.len > 0 && c.lenH === clipHash(c) ? [c.len, false] : [clipEstimate(c), true]; }
/** A script cut into sentences; actions between two sentences go with the one after (or, at the end, make a piece of their own). */
function sentencesOf(text) {
  const out = [];
  for (const piece of String(text).split(/(?<=[.!?…]+["'”’)]*)\s+/)) {
    const p = piece.trim();
    if (!p) continue;
    const last = out.length - 1;
    if (last >= 0 && !wordCount(out[last])) out[last] += ' ' + p; else out.push(p);
  }
  return out;
}
/** Give the lanes that still have a script (lane.text) clips: one per sentence (a piece with no words: actions), each at the time it would have
 *  started when the lanes ran from their ins and took turns with [after Name] (from the words, or scaled to the length last measured). */
function clipsFromScripts(sc, cast) {
  const todo = (sc.lanes || []).filter((l) => !Array.isArray(l.clips));
  if (!todo.length) return;
  const byName = (n) => cast.find((c) => c.name.toLowerCase() === String(n).toLowerCase());
  const st = todo.map((l) => {
    const text = String(l.text || '');
    const parts = splitAfter(text).map((p) => (p.after ? p : { items: sentencesOf(p.text).map((x) => ({ kind: wordCount(x) ? 'say' : 'act', text: x })) }));
    const total = parts.flatMap((p) => p.items || []).reduce((a, it) => a + clipEstimate(it), 0);
    const ratio = l.len > 0 && l.lenH === textHash(text) && total > 0 ? Math.min(2, Math.max(0.5, l.len / total)) : 1;
    return { l, parts, i: 0, t: Math.max(0, +l.in || 0), ratio, wait: null, done: false, clips: [] };
  });
  const reached = (s) => { for (const o of st) if (o.wait === s.l.who) { o.wait = null; o.t = Math.max(o.t, s.t); } }; // s stopped: whoever waits for it goes on
  for (let guard = 0; guard < 100000; guard++) {
    const live = st.filter((x) => !x.done && x.wait == null);
    if (!live.length) { // all waiting for each other: they go on together
      const stuck = st.filter((x) => x.wait != null);
      if (!stuck.length) break;
      const t = Math.max(...stuck.map((x) => x.t));
      for (const x of stuck) { x.wait = null; x.t = t; }
      continue;
    }
    const s = live.reduce((a, b) => (b.t < a.t ? b : a)); // the earliest goes next
    const p = s.parts[s.i++];
    if (!p) { s.done = true; reached(s); continue; }
    if (p.after) {
      reached(s);
      const c = byName(p.after), o = c && c.id !== s.l.who && st.find((x) => x.l.who === c.id);
      if (o && !o.done) s.wait = o.l.who;
      continue;
    }
    for (const it of p.items) { s.clips.push({ id: uid(), kind: it.kind, t: Math.round(s.t * 10) / 10, text: it.text }); s.t += clipEstimate(it) * s.ratio; }
  }
  for (const s of st) { s.l.clips = s.clips; delete s.l.text; delete s.l.len; delete s.l.lenH; }
}
/** A lane's clips, checked: junk dropped, sorted by time. */
function cleanClips(l) {
  l.clips = (Array.isArray(l.clips) ? l.clips : []).filter((c) => c && typeof c === 'object' && Number.isFinite(+c.t) && typeof c.text === 'string');
  for (const c of l.clips) {
    c.id ||= uid(); c.t = Math.max(0, Math.round(+c.t * 1000) / 1000); if (c.kind !== 'act') c.kind = 'say';
    if (!(c.len > 0)) { delete c.len; delete c.lenH; }
  }
  l.clips.sort((a, b) => a.t - b.t);
}
/** Turn a composition's scripts into clips: after its backgrounds are converted (that reads [bg …] in the scripts), so an old show waits for that. */
function clipComposition(c) {
  const bg = c.scenes.some((s) => s.background || (s.lanes || []).some((l) => /\[\s*(?:bg|background)\b/i.test(l.text || '')));
  if (!c.bgMigrated && bg) return;
  for (const s of c.scenes) { clipsFromScripts(s, c.cast); for (const l of s.lanes || []) cleanClips(l); }
}

// ---- properties and keyframes -------------------------------------------------------------------------------------------
// A layer (a puppet's lane or a piece of art) has four properties: position (its middle, as fractions of the stage), scale, rotation (degrees)
// and opacity (percent). Each is its static value (the fields the layer always had: art x, y, w, rot; lane x, y, spot, scale; and the new rot and
// opacity, absent = upright / 100) until it has keyframes: item.anim[prop] = [{ t, x, y | v, ease }] sorted by t (seconds from the scene's start).
// Before the first key it holds the first value, after the last it holds the last, between two it eases from the key the segment starts at.
// valueAt is the one place this is worked out: playback, scrubbing, the handles and every readout ask it.
const PROPS = ['pos', 'scale', 'rot', 'opacity'];
const GLIDE = 0.6; // seconds: art that is in the scene before glides to where the next scene starts it (the .6s of the CSS transition)
const PROP_LABEL = { pos: 'Position', scale: 'Scale', rot: 'Rotation', opacity: 'Opacity' };
const EASES = { linear: (u) => u, in: (u) => u * u, out: (u) => 1 - (1 - u) * (1 - u), inout: (u) => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u)), hold: (u) => (u < 1 ? 0 : 1) };
const EASE_LABEL = { linear: 'Linear', in: 'Ease in', out: 'Ease out', inout: 'Ease in-out', hold: 'Hold' };
// Art has more properties, keyframed the same way: how a text or a shape looks (its own fields), and effects (item.fx, any piece of art;
// an effect is on while it has a value there or keys). A colour's key has v: '#rrggbb', and colours fade through RGB.
// Lengths in px are on a 1000 px wide stage, so an effect looks the same at any size of the stage.
const colour = (v, dflt = '') => (/^#[0-9a-f]{3,8}$/i.test(v || '') ? v : dflt);
const PXH = ' (px on a 1000 px wide stage)';
const XPROPS = {
  fill: { label: 'Fill', type: 'color', field: 'fill', dflt: '#e8742f', on: ['shape', 'path'], optional: true, help: 'The colour inside the shape (a drawn line is filled as if its ends were joined)' },
  stroke: { label: 'Line', type: 'color', field: 'stroke', dflt: '#1d1a17', on: ['shape', 'path'], optional: true, help: 'The colour of the line' },
  strokeW: { label: 'Line width', type: 'num', field: 'strokeW', dflt: 2, lim: [0, 20], step: 0.5, unit: '', on: 'shape', help: 'How thick the line is, in hundredths of the shape\'s width' },
  pts: { label: 'Path', type: 'pts', field: 'pts', dflt: [], on: ['path', 'vector'], help: 'The line\'s points. Start the stopwatch, move the playhead, then edit the points (double-click the line) and a keyframe of the whole shape is set there: the points move from one shape to the next' },
  lineW: { label: 'Line width', type: 'num', field: 'strokeW', dflt: 6, lim: [0, 200], step: 0.5, unit: 'px', on: 'path', help: 'How thick the line is' + ' (px on a 1000 px wide stage; scaling the drawing doesn\'t change it)' },
  trimStart: { label: 'Trim start', type: 'num', field: 'trimStart', dflt: 0, lim: [0, 100], step: 0.5, unit: '%', on: ['path', 'vector'], help: 'Where the visible part of the line begins, as a percent of its length. Keyframe it (with Trim end) to make the line draw on or wipe away' },
  trimEnd: { label: 'Trim end', type: 'num', field: 'trimEnd', dflt: 100, lim: [0, 100], step: 0.5, unit: '%', on: ['path', 'vector'], help: 'Where the visible part of the line ends, as a percent of its length. Keyframe it from 0 to 100 to draw the line on' },
  trimOffset: { label: 'Trim offset', type: 'num', field: 'trimOffset', dflt: 0, lim: [-10000, 10000], step: 1, unit: '%', on: ['path', 'vector'], help: 'Slides the visible part along the line (100 is once along it; it wraps round). Animate it to send a dash travelling along the path' },
  dashOffset: { label: 'Dash offset', type: 'num', field: 'dashOffset', dflt: 0, lim: [-100000, 100000], step: 0.5, unit: '', on: ['path', 'vector'], help: 'Slides the dashes along the line, in line widths. Animate it for marching ants' },
  color: { label: 'Colour', type: 'color', field: 'color', dflt: '#ffffff', on: 'text', help: 'The colour of the letters' },
  size: { label: 'Size', type: 'num', field: 'size', dflt: 12, lim: [1, 80], step: 0.5, unit: '', on: 'text', help: 'How tall the letters are, as a percent of the box\'s width (Scale makes the whole box bigger or smaller)' },
  outline: { label: 'Outline', type: 'color', field: 'outline', dflt: '#1d1a17', on: 'text', optional: true, help: 'A border round the letters, so they read on any picture' },
  bg: { label: 'Box', type: 'color', field: 'bg', dflt: '#ffffff', on: 'text', optional: true, help: 'A coloured box behind the words' },
  spacing: { label: 'Spacing', type: 'num', field: 'spacing', dflt: 0, lim: [-20, 150], step: 1, unit: '%', on: 'text', help: 'Room between the letters, as a percent of their size. Animate it to spread a title out' },
  grow: { label: 'Grow', type: 'num', field: 'grow', dflt: 100, lim: [0, 100], step: 1, unit: '%', on: 'chart', help: 'How much of the chart is there: bars rise, a line draws itself, a pie sweeps round. Keyframe it from 0 to 100 to time it yourself (it then takes the place of Grow in)' },
  round: { label: 'Roundness', type: 'num', field: 'round', dflt: 0, lim: [0, 100], step: 1, unit: '%', on: 'chart', help: 'How rounded the ends of the bars are (bar and stacked bar charts, flat or 3D): 0 is square, 100 is fully round' },
  depth: { label: 'Depth', type: 'num', field: 'depth', dflt: 100, lim: [0, 400], step: 5, unit: '%', on: 'chart', d3: true, help: 'How deep the 3D chart is: 100 is the usual depth, 0 flat, 200 twice as deep. Only for 3D charts' },
  cardBg: { label: 'Background', type: 'color', field: 'bg', dflt: '#ffffff', on: 'chart', optional: true, help: 'The card behind the chart. Untick for none: the chart sits straight on the stage' },
  cardAlpha: { label: 'Background opacity', type: 'num', field: 'bgAlpha', dflt: 100, lim: [0, 100], step: 1, unit: '%', on: 'chart', help: 'How solid the background is: 100 is solid, less lets the stage show through' },
  cardBorder: { label: 'Border', type: 'color', field: 'border', dflt: '#1d1a17', on: 'chart', optional: true, help: 'A line round the card. Untick for none' },
  cardBorderW: { label: 'Border width', type: 'num', field: 'borderW', dflt: 1, lim: [0, 20], step: 0.5, unit: '', on: 'chart', help: 'How thick the border is, in hundredths of the chart\'s width' },
  reveal: { label: 'Reveal', type: 'num', field: 'reveal', dflt: 100, lim: [0, 100], step: 1, unit: '%', on: 'text', help: 'How much of the text shows, letter by letter. Keyframe it from 0 to 100 to type it out' },
  scaleY: { label: 'Scale Y', type: 'num', field: 'scaleY', dflt: 100, lim: [-300, 300], step: 1, unit: '%', dim: true, help: 'How tall it is, apart from its width (Scale X): a percentage, like Scale. Negative flips it upside down. 🔗 on Scale links the two again' },
  shadowColor: { label: 'Colour', type: 'color', fx: 'shadow', dflt: '#000000', help: 'The shadow\'s colour' },
  shadowAlpha: { label: 'Strength', type: 'num', fx: 'shadow', dflt: 55, lim: [0, 100], step: 1, unit: '%', help: 'How dark the shadow is' },
  shadowBlur: { label: 'Softness', type: 'num', fx: 'shadow', dflt: 12, lim: [0, 200], step: 1, unit: 'px', help: 'How blurred the shadow\'s edge is' + PXH },
  shadowX: { label: 'Offset X', type: 'num', fx: 'shadow', dflt: 8, lim: [-400, 400], step: 1, unit: 'px', help: 'How far right the shadow falls (left if negative)' + PXH },
  shadowY: { label: 'Offset Y', type: 'num', fx: 'shadow', dflt: 10, lim: [-400, 400], step: 1, unit: 'px', help: 'How far down the shadow falls (up if negative)' + PXH },
  glowColor: { label: 'Colour', type: 'color', fx: 'glow', dflt: '#ffd76a', help: 'The glow\'s colour' },
  glow: { label: 'Size', type: 'num', fx: 'glow', dflt: 18, lim: [0, 300], step: 1, unit: 'px', help: 'How far the glow spreads' + PXH },
  blur: { label: 'Blur', type: 'num', fx: 'blur', dflt: 6, lim: [0, 200], step: 0.5, unit: 'px', help: 'Out of focus: animate it to bring something into focus, or to fade it into the distance' + PXH },
  brightness: { label: 'Brightness', type: 'num', fx: 'brightness', dflt: 130, lim: [0, 400], step: 1, unit: '%', help: '100 is as it is; less is darker (0 is black), more is brighter' },
  contrast: { label: 'Contrast', type: 'num', fx: 'contrast', dflt: 130, lim: [0, 400], step: 1, unit: '%', help: '100 is as it is; less is flatter, more is punchier' },
  saturate: { label: 'Saturation', type: 'num', fx: 'saturate', dflt: 160, lim: [0, 500], step: 1, unit: '%', help: '100 is as it is; 0 is grey, more is more vivid' },
  hue: { label: 'Hue shift', type: 'num', fx: 'hue', dflt: 90, lim: [-3600, 3600], step: 1, unit: '°', help: 'Turns every colour round the colour wheel. Animate it past 360 for a rainbow cycle' },
  grayscale: { label: 'Greyscale', type: 'num', fx: 'grayscale', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'Drains the colour: 100 is black and white' },
  sepia: { label: 'Sepia', type: 'num', fx: 'sepia', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'An old-photo brown tint' },
  invert: { label: 'Invert', type: 'num', fx: 'invert', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'A photo negative: 100 is fully inverted, 50 is grey' },
  boil: { label: 'Wobble', type: 'num', fx: 'boil', dflt: 3, lim: [0, 40], step: 0.5, unit: 'px', help: 'How far the lines wander: a hand-drawn look, as if each frame were traced again. 2 to 4 is subtle' + PXH },
  boilSize: { label: 'Wiggle size', type: 'num', fx: 'boil', dflt: 30, lim: [4, 400], step: 1, unit: 'px', help: 'How long each kink in the line is: small is jittery, large is a slow wave' + PXH },
  stickerColor: { label: 'Colour', type: 'color', fx: 'sticker', dflt: '#ffffff', help: 'The outline\'s colour' },
  sticker: { label: 'Width', type: 'num', fx: 'sticker', dflt: 6, lim: [0, 60], step: 0.5, unit: 'px', help: 'How thick the outline round the whole shape is: a die-cut sticker look that stands out on a busy background' + PXH },
  spotX: { label: 'X', type: 'num', fx: 'spot', dflt: 50, lim: [-50, 150], step: 0.5, unit: '%', help: 'Where the middle of the pool of light is, across this layer: 0 is its left edge, 100 its right. Keyframe it to follow a puppet' },
  spotY: { label: 'Y', type: 'num', fx: 'spot', dflt: 45, lim: [-50, 150], step: 0.5, unit: '%', help: 'Where the middle of the pool of light is, down this layer: 0 is its top, 100 its bottom' },
  spotSize: { label: 'Size', type: 'num', fx: 'spot', dflt: 25, lim: [1, 150], step: 0.5, unit: '%', help: 'How wide the pool of light is: its radius, as a percent of this layer\'s width' },
  spotSoft: { label: 'Softness', type: 'num', fx: 'spot', dflt: 50, lim: [0, 100], step: 1, unit: '%', help: 'How gradual the edge of the pool is: 0 is a hard theatre spot, 100 a gentle glow' },
  spotDark: { label: 'Darkness', type: 'num', fx: 'spot', dflt: 70, lim: [0, 100], step: 1, unit: '%', help: 'How dark it is outside the pool: 0 is no change, 100 is black. Use it on the background, so the scene goes dark round the light' },
  spotColor: { label: 'Colour', type: 'color', fx: 'spot', dflt: '#fff4dc', help: 'The colour of the light: warm white for a stage spot, blue for moonlight' },
  ripple: { label: 'Strength', type: 'num', fx: 'ripple', dflt: 6, lim: [0, 80], step: 0.5, unit: 'px', help: 'How far the picture wavers: a little for heat haze, more for underwater or a dream' + PXH },
  rippleSize: { label: 'Wave size', type: 'num', fx: 'ripple', dflt: 60, lim: [5, 600], step: 1, unit: 'px', help: 'How big the swirls are: small shimmers, large rolls' + PXH },
  rippleSpeed: { label: 'Speed', type: 'num', fx: 'ripple', dflt: 1, lim: [0.1, 6], step: 0.1, unit: '×', help: 'How fast it flows' },
  shock: { label: 'Progress', type: 'num', fx: 'shock', dflt: 40, lim: [0, 100], step: 1, unit: '%', help: 'How far the ring has spread: keyframe it from 0 to 100 for a blast, an impact or a spell' },
  shockX: { label: 'X', type: 'num', fx: 'shock', dflt: 50, lim: [-50, 150], step: 0.5, unit: '%', help: 'Where it starts, across this layer: 0 is its left edge, 100 its right' },
  shockY: { label: 'Y', type: 'num', fx: 'shock', dflt: 50, lim: [-50, 150], step: 0.5, unit: '%', help: 'Where it starts, down this layer: 0 is its top, 100 its bottom' },
  shockSize: { label: 'Reach', type: 'num', fx: 'shock', dflt: 60, lim: [5, 200], step: 1, unit: '%', help: 'How far the ring goes by 100%, as a percent of the layer\'s size' },
  shockStrength: { label: 'Strength', type: 'num', fx: 'shock', dflt: 20, lim: [0, 120], step: 1, unit: 'px', help: 'How hard the ring bends what is under it (it fades as it spreads)' + PXH },
  mblur: { label: 'Length', type: 'num', fx: 'mblur', dflt: 24, lim: [0, 300], step: 1, unit: 'px', help: 'How far it smears: animate it with a fast move, then back to 0' + PXH },
  mblurAngle: { label: 'Angle', type: 'num', fx: 'mblur', dflt: 0, lim: [-360, 360], step: 1, unit: '°', help: 'Which way it smears: 0 is across, 90 up and down' },
  toon: { label: 'Levels', type: 'num', fx: 'toon', dflt: 4, lim: [2, 12], step: 1, unit: '', help: 'How many flat steps each colour is cut into: 2 or 3 is a poster, 5 or 6 a gentle cartoon look' },
  duo: { label: 'Amount', type: 'num', fx: 'duo', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far the colours are swapped for the two tones' },
  duoDark: { label: 'Darks', type: 'color', fx: 'duo', dflt: '#1f2a5c', help: 'The colour the darks become' },
  duoLight: { label: 'Lights', type: 'color', fx: 'duo', dflt: '#ffd98a', help: 'The colour the lights become' },
  halftone: { label: 'Dot size', type: 'num', fx: 'halftone', dflt: 8, lim: [3, 60], step: 0.5, unit: 'px', help: 'How far apart the printed dots are' + PXH },
  pixel: { label: 'Block size', type: 'num', fx: 'pixel', dflt: 8, lim: [2, 120], step: 1, unit: 'px', help: 'How big the pixels are. Animate it up and down for a retro-game moment' + PXH },
  holo: { label: 'Strength', type: 'num', fx: 'holo', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How much it looks like a flickering hologram' },
  holoColor: { label: 'Colour', type: 'color', fx: 'holo', dflt: '#5ff2ff', help: 'The hologram\'s tint' },
  silhouette: { label: 'Amount', type: 'num', fx: 'silhouette', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is filled in with one colour: keyframe it for a reveal, or a figure stepping out of the shadows' },
  silColor: { label: 'Colour', type: 'color', fx: 'silhouette', dflt: '#1d1a17', help: 'The silhouette\'s colour' },
  texture: { label: 'Strength', type: 'num', fx: 'texture', dflt: 45, lim: [0, 100], step: 1, unit: '%', help: 'How strongly the grain shows' },
  textureSize: { label: 'Grain', type: 'num', fx: 'texture', dflt: 3, lim: [0.5, 40], step: 0.5, unit: 'px', help: 'How coarse it is: small is paper, larger is felt' + PXH },
  bevel: { label: 'Depth', type: 'num', fx: 'bevel', dflt: 5, lim: [0, 40], step: 0.5, unit: 'px', help: 'How far in from the edges it is rounded and lit' + PXH },
  bevelAngle: { label: 'Light from', type: 'num', fx: 'bevel', dflt: 315, lim: [-360, 360], step: 1, unit: '°', help: 'Where the light comes from: 0 is above, 90 the right, 270 the left' },
  rim: { label: 'Width', type: 'num', fx: 'rim', dflt: 4, lim: [0, 40], step: 0.5, unit: 'px', help: 'How thick the lit edge is' + PXH },
  rimAngle: { label: 'Light from', type: 'num', fx: 'rim', dflt: 45, lim: [-360, 360], step: 1, unit: '°', help: 'Where the light comes from: 0 is above, 90 the right, 270 the left. Keyframe it to follow a spotlight' },
  rimColor: { label: 'Colour', type: 'color', fx: 'rim', dflt: '#fff1c2', help: 'The colour of the light' },
  boilRate: { label: 'Rate', type: 'num', fx: 'boil', dflt: 8, lim: [1, 30], step: 1, unit: 'fps', help: 'How many times a second the lines are traced again (animators boil at about 8 to 12)' },
  rgb: { label: 'Split', type: 'num', fx: 'rgb', dflt: 6, lim: [0, 80], step: 0.5, unit: 'px', help: 'How far the red and blue are pulled apart from the green: a little for a lens or a cheap screen, more for a glitch. Animate it for a hit' + PXH },
  rgbAngle: { label: 'Angle', type: 'num', fx: 'rgb', dflt: 0, lim: [-360, 360], step: 1, unit: '°', help: 'Which way they are pulled apart: 0 is across, 90 up and down' },
  overlay: { label: 'Amount', type: 'num', fx: 'overlay', dflt: 70, lim: [0, 100], step: 1, unit: '%', help: 'How strongly the colour covers it' },
  overlayColor: { label: 'Colour', type: 'color', fx: 'overlay', dflt: '#ff6a3d', help: 'The colour at the start of the gradient' },
  overlayColor2: { label: 'Colour 2', type: 'color', fx: 'overlay', dflt: '#7a3dff', help: 'The colour at the end of the gradient: make it the same as Colour for one flat tint' },
  overlayAngle: { label: 'Angle', type: 'num', fx: 'overlay', dflt: 90, lim: [-360, 360], step: 1, unit: '°', help: 'Which way the gradient runs: 0 is bottom to top, 90 left to right' },
  overlayShade: { label: 'Keep shading', type: 'num', fx: 'overlay', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: '100 keeps its lights and darks under the colour (a tint); 0 fills it flat' },
  reflect: { label: 'Strength', type: 'num', fx: 'reflect', dflt: 40, lim: [0, 100], step: 1, unit: '%', help: 'How clear the mirror image is. It hangs under the layer, so give it room: art or a puppet standing above the bottom of the stage' },
  reflectLen: { label: 'Length', type: 'num', fx: 'reflect', dflt: 45, lim: [5, 100], step: 1, unit: '%', help: 'How much of it the reflection shows before it fades away, as a percent of its height' },
  reflectGap: { label: 'Gap', type: 'num', fx: 'reflect', dflt: 0, lim: [-400, 400], step: 1, unit: 'px', help: 'Space between it and its reflection (negative pulls the reflection up)' + PXH },
  long: { label: 'Length', type: 'num', fx: 'long', dflt: 60, lim: [0, 400], step: 1, unit: 'px', help: 'How far the solid shadow reaches: a flat-design long shadow, or a figure\'s shadow stretched by a low sun' + PXH },
  longAngle: { label: 'Falls towards', type: 'num', fx: 'long', dflt: 135, lim: [-360, 360], step: 1, unit: '°', help: 'Which way the shadow falls: 0 is up, 90 right, 180 down, 270 left' },
  longColor: { label: 'Colour', type: 'color', fx: 'long', dflt: '#000000', help: 'The shadow\'s colour' },
  longAlpha: { label: 'Strength', type: 'num', fx: 'long', dflt: 35, lim: [0, 100], step: 1, unit: '%', help: 'How dark the shadow is' },
  echo: { label: 'Copies', type: 'num', fx: 'echo', dflt: 4, lim: [1, 10], step: 1, unit: '', help: 'How many ghost copies trail behind it' },
  echoGap: { label: 'Spacing', type: 'num', fx: 'echo', dflt: 18, lim: [0, 200], step: 1, unit: 'px', help: 'How far apart the copies are: animate it up as it moves fast, back to 0 as it stops' + PXH },
  echoAngle: { label: 'Trails towards', type: 'num', fx: 'echo', dflt: 270, lim: [-360, 360], step: 1, unit: '°', help: 'Which way the trail goes: behind where it is heading (0 is up, 90 right, 180 down, 270 left)' },
  echoFade: { label: 'Fade', type: 'num', fx: 'echo', dflt: 50, lim: [0, 95], step: 1, unit: '%', help: 'How much fainter each copy is than the one in front' },
  jitter: { label: 'Amount', type: 'num', fx: 'jitter', dflt: 3, lim: [0, 60], step: 0.5, unit: 'px', help: 'How far it shivers: cold, scared, angry, or a buzzing machine' + PXH },
  jitterRate: { label: 'Rate', type: 'num', fx: 'jitter', dflt: 14, lim: [1, 30], step: 1, unit: 'fps', help: 'How many times a second it jumps' },
  sketch: { label: 'Amount', type: 'num', fx: 'sketch', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is turned into an ink drawing on paper' },
  sketchLine: { label: 'Lines', type: 'num', fx: 'sketch', dflt: 60, lim: [0, 100], step: 1, unit: '%', help: 'How strongly the edges are inked' },
  sketchInk: { label: 'Ink', type: 'color', fx: 'sketch', dflt: '#2a2620', help: 'The colour of the lines' },
};
const FX_GROUPS = [['shadow', 'Drop shadow'], ['glow', 'Glow'], ['blur', 'Blur'], ['brightness', 'Brightness'], ['contrast', 'Contrast'], ['saturate', 'Saturation'], ['hue', 'Hue shift'], ['grayscale', 'Greyscale'], ['sepia', 'Sepia'], ['invert', 'Invert'], ['boil', 'Boiling line'], ['sticker', 'Sticker outline'], ['spot', 'Spotlight'],
  ['texture', 'Felt / paper texture'], ['silhouette', 'Silhouette'], ['ripple', 'Ripple / heat haze'], ['rim', 'Rim light'], ['toon', 'Toon'], ['duo', 'Duotone'],
  ['bevel', 'Emboss / bevel'], ['pixel', 'Pixelate'], ['halftone', 'Halftone dots'], ['holo', 'Hologram'], ['mblur', 'Motion blur'], ['shock', 'Shockwave'],
  ['rgb', 'RGB split'], ['overlay', 'Colour overlay'], ['reflect', 'Reflection'], ['long', 'Long shadow'], ['echo', 'Echo trail'], ['jitter', 'Jitter'], ['sketch', 'Ink sketch']];
/** What each effect does, in a line (the effect explorer shows it). */
const FX_GROUP_HELP = {
  shadow: 'A shadow under it, as if it stood in front of the stage', glow: 'A soft halo of light round its edge', blur: 'Out of focus',
  brightness: 'Lighter or darker', contrast: 'Flatter or punchier', saturate: 'Greyer or more vivid colours', hue: 'Every colour turned round the colour wheel',
  grayscale: 'Black and white', sepia: 'An old-photo brown tint', invert: 'A photo negative',
  boil: 'Lines that wobble as if traced again every frame: a hand-drawn look', sticker: 'A solid outline round the whole shape, like a die-cut sticker',
  spot: 'A pool of light, with the rest dimmed: best on art behind the action', texture: 'A paper or felt grain pressed into the colours: a handmade look',
  silhouette: 'Filled in with one colour: shadow puppets, mystery reveals, backlit entrances', ripple: 'A flowing waver: heat haze, underwater, a dream',
  rim: 'A bright edge on one side, as if lit from behind', toon: 'Colours cut into a few flat steps: a poster or cartoon look',
  duo: 'The lights and darks swapped for two colours: night, sunset or a flashback', bevel: 'Raised edges lit from one side, like clay or carved wood',
  pixel: 'Big square pixels: a retro game, or something censored', halftone: 'Printed dots, like a newspaper or an old comic',
  holo: 'A flickering, scanlined projection', mblur: 'Smeared along a line, as if moving fast', shock: 'A ring of bent space spreading out: an impact, a blast, a spell',
  rgb: 'Red and blue pulled apart, like a cheap lens or a glitching screen', overlay: 'Tinted with a colour or a gradient, keeping its shading',
  reflect: 'A fading mirror image underneath: a shiny floor, ice or water', long: 'A solid shadow stretched out to one side: flat design, or a low sun',
  echo: 'Ghost copies trailing behind: speed, a dash, a dream', jitter: 'A nervous shiver: cold, fear, rage, or a rattling machine',
  sketch: 'Inked edges on paper, like a pencil-and-ink drawing',
};
/** Does a look property belong to this kind of art? (on: a kind, or a list of kinds) */
const onType = (d, type) => (Array.isArray(d.on) ? d.on.includes(type) : d.on === type);
const fxProps = (g) => Object.keys(XPROPS).filter((k) => XPROPS[k].fx === g);
const BLENDS = [['', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Colour dodge'], ['color-burn', 'Colour burn'], ['soft-light', 'Soft light'], ['difference', 'Difference'], ['luminosity', 'Luminosity']];
const keysOf = (item, prop) => item?.anim?.[prop] || [];
const isAnimated = (item, prop) => keysOf(item, prop).length > 0;
const hasAnim = (item) => Object.keys(item?.anim || {}).some((p) => isAnimated(item, p));
/** Is this effect on (it has a value, or keys)? */
const fxOn = (item, g) => fxProps(g).some((k) => item?.fx?.[k] !== undefined || isAnimated(item, k));
/** The properties a layer has: the four, then (art) how a text or a shape looks, then the effects that are on (any layer, puppets too). */
const propsFor = (L) => [...basicProps(L), ...Object.keys(XPROPS).filter((k) => { const d = XPROPS[k]; return d.dim ? false : d.on ? L.kind === 'art' && onType(d, L.art.type) && (!d.d3 || !!L.art.d3) : fxOn(L.item, d.fx); })];
/**
 * A layer's anchor point (item.anchor = { x, y }, fractions of its box: 0, 0 the top left, 1, 1 the bottom right; absent, the middle). Like an
 * anchor point in a motion-graphics program: the layer's position is where its anchor sits on the stage, and it turns, scales and flips about it.
 * It may lie outside the box (-1 to 2), so a layer can swing round a point beside it. Not keyframed.
 */
const ANCHOR_LIM = [-1, 2];
const anchorOf = (item) => ({ x: Number.isFinite(item?.anchor?.x) ? item.anchor.x : 0.5, y: Number.isFinite(item?.anchor?.y) ? item.anchor.y : 0.5 });
/** Keep a layer's anchor in range and rounded; the middle is no anchor at all. */
function cleanAnchor(item) {
  const a = item?.anchor;
  if (!a || typeof a !== 'object' || !Number.isFinite(+a.x) || !Number.isFinite(+a.y)) { if (item) delete item.anchor; return; }
  const R = (v) => +Math.max(ANCHOR_LIM[0], Math.min(ANCHOR_LIM[1], +v)).toFixed(4), x = R(a.x), y = R(a.y);
  if (x === 0.5 && y === 0.5) delete item.anchor; else item.anchor = { x, y };
}
/** Is a layer's scale split into X and Y (Scale Y has a value or keys)? Linked, Y is the same as X. */
const scaleSplit = (item) => item?.scaleY !== undefined || isAnimated(item, 'scaleY');
/** The four properties, with Scale Y after Scale when the two are split. */
const basicProps = (L) => (scaleSplit(L.item) ? ['pos', 'scale', 'scaleY', 'rot', 'opacity'] : PROPS);
/** Its rows in the timeline, unfolded: the four (and Scale Y), and any other property that has keys. */
const rowProps = (L) => propsFor(L).filter((k) => basicProps(L).includes(k) || isAnimated(L.item, k));
/**
 * Its scale at time t as X and Y (signed fractions: -1 is flipped at full size). size: the size it is laid out at (positive, its place and, for art,
 * its width); fx, fy: what is left over, drawn as a CSS scale about its middle (1, 1 when it is linked and not flipped).
 * A puppet's size is kept in its range (puppets are laid out at 0.2 to 3); art's is the larger of the two.
 */
function scaleAt(L, t) {
  const x = valueAt(L, 'scale', t), y = scaleSplit(L.item) ? valueAt(L, 'scaleY', t) / 100 : x;
  const size = L.kind === 'art' ? Math.max(Math.abs(x), Math.abs(y), 1e-4) : Math.min(3, Math.max(0.2, Math.abs(x)));
  return { x, y, size, fx: x / size, fy: y / size };
}
/** A scale value kept in range with its sign (negative flips). */
const cleanScale = (v, [lo, hi]) => { v = Number.isFinite(+v) ? +v : 1; return roundTo((v < 0 ? -1 : 1) * clampR(Math.abs(v), [lo, hi]), 4); };
/** A layer's effects at time t: { prop: value } for each effect setting that is on. */
function fxAt(L, t) {
  const fx = {};
  for (const [k, d] of Object.entries(XPROPS)) if (d.fx && (L.item.fx?.[k] !== undefined || isAnimated(L.item, k))) fx[k] = valueAt(L, k, t);
  return fx;
}

// ---- transitions: effects any layer (a puppet or a piece of art) can have as it comes in and as it goes ----
// item.trans = { in: { type, dur }, out: { type, dur } }. An In transition starts at the layer's In; an Out transition ends at its Out (or at the
// end of a scene with a set length). Like the properties they are worked out from the scene's clock, so the editor scrubs through them and a
// scene plays them the same every time. Puff of smoke and Transporter beam also draw on the stage around the layer (see drawTransFx).
const TRANSITIONS = [['fade', 'Fade'], ['smoke', 'Puff of smoke'], ['beam', 'Transporter beam'], ['pop', 'Pop'], ['blur', 'Blur'], ['wipe', 'Wipe'],
  ['rise', 'Rise'], ['zoom', 'Zoom'], ['fly-left', 'Fly (left)'], ['fly-right', 'Fly (right)'], ['fly-top', 'Fly (top)'], ['fly-bottom', 'Fly (bottom)'],
  ['drop', 'Drop and bounce'], ['spin', 'Spin'], ['flip', 'Flip'], ['boing', 'Boing'], ['wipe-up', 'Wipe up'], ['wipe-down', 'Wipe down'], ['iris', 'Iris'],
  ['sparkle', 'Magic sparkles'], ['glitch', 'Glitch'], ['dissolve', 'Dissolve'], ['melt', 'Melt'], ['pixels', 'Pixel burst'],
  ['slam', 'Slam'], ['zip-left', 'Zip (left)'], ['zip-right', 'Zip (right)'], ['neon', 'Neon flicker'], ['swirl', 'Swirl'], ['burn', 'Burn'], ['ink', 'Ink blot'], ['shatter', 'Shatter']];
/** The transitions in groups, for the pickers. */
const TRANS_GROUPS = [['Simple', ['fade', 'pop', 'blur', 'rise', 'zoom']], ['Moves', ['fly-left', 'fly-right', 'fly-top', 'fly-bottom', 'drop', 'spin', 'flip', 'boing', 'slam', 'zip-left', 'zip-right']],
  ['Wipes', ['wipe', 'wipe-up', 'wipe-down', 'iris', 'ink']], ['Magic', ['smoke', 'beam', 'sparkle', 'glitch', 'dissolve', 'melt', 'pixels', 'neon', 'swirl', 'burn', 'shatter']]];
const TRANS_DUR = { fade: 0.6, smoke: 0.9, beam: 1.6, pop: 0.5, blur: 0.8, wipe: 0.8, rise: 0.7, zoom: 0.6, 'fly-left': 0.8, 'fly-right': 0.8, 'fly-top': 0.8, 'fly-bottom': 0.8,
  drop: 1.1, spin: 0.9, flip: 0.7, boing: 0.9, 'wipe-up': 0.8, 'wipe-down': 0.8, iris: 0.8, sparkle: 1.2, glitch: 0.7, dissolve: 1.4, melt: 1.6, pixels: 1,
  slam: 0.7, 'zip-left': 0.6, 'zip-right': 0.6, neon: 1.2, swirl: 1, burn: 1.6, ink: 1.2, shatter: 1.1 };
// ---- scene transitions (like a slide show's): how a scene comes in from the one before it ----
// sc.transition = { type, dur (seconds), dir (where the new scene comes from: right, left, bottom, top) }. When the show moves on to a scene, a still
// copy of the stage as it was (stageSnapshot) is laid over or under it, and the two are animated: the old one fades, slides or is wiped away, or the
// new one slides, wipes or opens in. The new scene's clock starts once its transition has finished. Presenting, the first scene comes in from black.
const SCENE_TRANS = [['none', 'None'], ['fade', 'Fade'], ['black', 'Fade through black'], ['push', 'Push'], ['wipe', 'Wipe'], ['split', 'Split'], ['reveal', 'Reveal'], ['cover', 'Cover'], ['shape', 'Shape'], ['bars', 'Random bars'], ['zoom', 'Zoom'],
  ['clock', 'Clock wipe'], ['page', 'Page turn'], ['whip', 'Whip pan'], ['glitch', 'Glitch cut'], ['ink', 'Ink spread']];
const SCENE_TRANS_ICON = { none: '⊘', fade: '◐', black: '●', push: '⇤', wipe: '▧', split: '⇹', reveal: '↤', cover: '↦', shape: '◯', bars: '☰', zoom: '⤢', clock: '◔', page: '❐', whip: '⇶', glitch: '▚', ink: '✺' };
const SCENE_TRANS_HELP = {
  none: 'No transition: art that is in both scenes glides to its new place, the rest fades', fade: 'The new scene fades in over the old one',
  black: 'The old scene fades to black, then the new one fades up', push: 'The new scene pushes the old one off the stage',
  wipe: 'The new scene is wiped across the old one', split: 'The new scene opens out from the middle', reveal: 'The old scene slides away, uncovering the new one',
  cover: 'The new scene slides in over the old one', shape: 'The new scene opens in a circle from the middle', bars: 'The old scene breaks up in random bars',
  zoom: 'The old scene zooms towards you and fades as the new one settles in',
  clock: 'The new scene sweeps round like the hand of a clock', page: 'The old scene turns over like the page of a book',
  whip: 'A fast, blurred pan from the old scene to the new one', glitch: 'The old scene breaks up like a bad video signal',
  ink: 'The new scene spreads over the old one in blots of ink',
};
const SCENE_TRANS_DUR = { fade: 0.7, black: 1, push: 0.8, wipe: 1, split: 1, reveal: 1, cover: 0.8, shape: 1.2, bars: 1, zoom: 0.8, clock: 1.2, page: 1.1, whip: 0.5, glitch: 0.8, ink: 1.4 };
const SCENE_DIRS = [['right', 'From the right'], ['left', 'From the left'], ['bottom', 'From the bottom'], ['top', 'From the top']];
const transHasDir = (type) => ['push', 'wipe', 'reveal', 'cover', 'whip'].includes(type);
// ---- stage events: moments that happen to the whole stage, a shake, a flash of lightning, a punch of the camera ----
// sc.events = [{ id, t (seconds), type, dur, ...its settings }], placed on the scene's timeline (a marker on the ruler); or fired from a line by an
// [action] of the same name ([shake], [lightning 2]: a number is × its strength). Like the properties they are worked out from the scene's clock
// (eventLook), so the editor scrubs through them. They move the puppets and art (as a camera would), not the stage looks over them.
const STAGE_EVENTS = {
  shake: { label: 'Camera shake', icon: '〰', dur: 0.8, help: 'The stage shakes and settles: an impact, a stomp, an earthquake', props: {
    strength: { label: 'Strength', dflt: 18, lim: [1, 120], unit: 'px', help: 'How far it shakes (px on a 1000 px wide stage)' },
    speed: { label: 'Speed', dflt: 16, lim: [2, 40], unit: 'Hz', help: 'How fast it shakes: low rolls, high rattles' } } },
  lightning: { label: 'Lightning', icon: '⚡', dur: 1, help: 'A bolt of lightning and a flickering flash of light, with a roll of thunder', props: {
    x: { label: 'Bolt X', dflt: 68, lim: [0, 100], unit: '%', help: 'Where the bolt strikes, across the stage' },
    strength: { label: 'Strength', dflt: 80, lim: [0, 100], unit: '%', help: 'How bright the flash is' },
    color: { label: 'Colour', type: 'color', dflt: '#dfe8ff', help: 'The colour of the light' } } },
  flash: { label: 'Flash', icon: '✷', dur: 0.5, help: 'The stage flashes a colour and fades back: a camera, a blast, a spell, a hit', props: {
    strength: { label: 'Strength', dflt: 85, lim: [0, 100], unit: '%', help: 'How strong the flash is' },
    color: { label: 'Colour', type: 'color', dflt: '#ffffff', help: 'The colour it flashes: white, red for a hit, gold for magic' } } },
  zoomPunch: { label: 'Zoom punch', icon: '⤢', dur: 0.6, help: 'The camera punches in fast and eases back: a punchline, a shock, a reveal', props: {
    amount: { label: 'Amount', dflt: 18, lim: [2, 100], unit: '%', help: 'How far it zooms in' },
    x: { label: 'Towards X', dflt: 50, lim: [0, 100], unit: '%', help: 'Where it zooms towards, across the stage' },
    y: { label: 'Towards Y', dflt: 45, lim: [0, 100], unit: '%', help: 'Where it zooms towards, down the stage' } } },
};
/** The [action] names that fire a stage event (lower case) → its type. */
const EVENT_TAGS = { shake: 'shake', lightning: 'lightning', flash: 'flash', zoompunch: 'zoomPunch', punch: 'zoomPunch' };
/** A new stage event of a type at t, with its usual settings (times mult for its strength). */
function newStageEvent(type, t = 0, mult = 1) {
  const d = STAGE_EVENTS[type], ev = { id: uid(), t: Math.round(Math.max(0, t) * 10) / 10, type, dur: d.dur };
  for (const [k, p] of Object.entries(d.props)) ev[k] = p.dflt;
  if (mult !== 1) for (const k of ['strength', 'amount']) if (d.props[k]) ev[k] = Math.min(d.props[k].lim[1], Math.max(d.props[k].lim[0], Math.round(ev[k] * mult)));
  return ev;
}
/** A scene's stage events, checked and in time order. */
function cleanEvents(sc) {
  const list = (Array.isArray(sc.events) ? sc.events : []).filter((x) => x && STAGE_EVENTS[x.type] && Number.isFinite(+x.t) && +x.t >= 0).map((x) => {
    const d = STAGE_EVENTS[x.type], ev = { id: typeof x.id === 'string' && x.id ? x.id : uid(), t: Math.round(+x.t * 10) / 10, type: x.type,
      dur: Math.round(Math.min(10, Math.max(0.1, +x.dur > 0 ? +x.dur : d.dur)) * 100) / 100 };
    for (const [k, p] of Object.entries(d.props)) ev[k] = p.type === 'color' ? (/^#[0-9a-f]{6}$/i.test(x[k] || '') ? x[k] : p.dflt) : Number.isFinite(+x[k]) ? Math.min(p.lim[1], Math.max(p.lim[0], +x[k])) : p.dflt;
    return ev;
  }).sort((a, b) => a.t - b.t);
  if (list.length) sc.events = list; else delete sc.events;
  return list;
}
const sceneEvents = (sc) => (Array.isArray(sc?.events) ? sc.events : []);
/**
 * What the stage events do at a moment: list [{ ev, at (seconds into it) }] → { dx, dy (px on a 1000 px stage), rot (degrees), scale, ox, oy (% of
 * the stage: where it zooms towards), flash: [{ color, a }], bolts: [{ ev, a }] }, or null when none is playing.
 */
function eventLook(list) {
  let out = null;
  for (const { ev, at } of list) {
    if (!(at >= 0 && at < ev.dur)) continue;
    out ||= { dx: 0, dy: 0, rot: 0, scale: 1, ox: 50, oy: 50, flash: [], bolts: [] };
    const u = at / ev.dur, r = seeded(ev.id), p = Array.from({ length: 5 }, () => r() * Math.PI * 2);
    if (ev.type === 'shake') {
      const dec = (1 - u) ** 2, w = 2 * Math.PI * ev.speed * at;
      out.dx += ev.strength * dec * (0.65 * Math.sin(w + p[0]) + 0.35 * Math.sin(w * 1.73 + p[1]));
      out.dy += ev.strength * dec * (0.65 * Math.sin(w * 1.13 + p[2]) + 0.35 * Math.sin(w * 2.11 + p[3]));
      out.rot += ev.strength * 0.035 * dec * Math.sin(w * 0.9 + p[4]);
    } else if (ev.type === 'zoomPunch') {
      const e = u < 0.18 ? EASES.out(u / 0.18) : 1 - EASES.inout((u - 0.18) / 0.82);
      out.scale *= 1 + (ev.amount / 100) * e; out.ox = ev.x; out.oy = ev.y;
    } else if (ev.type === 'flash') {
      out.flash.push({ color: ev.color, a: (ev.strength / 100) * (at < 0.05 ? at / 0.05 : (1 - u) ** 1.6) });
    } else if (ev.type === 'lightning') {
      const a = lerpPts([[0, 0], [0.03, 1], [0.09, 0.12], [0.15, 0.95], [0.21, 0.3], [0.28, 0.8], [0.45, 0.25], [1, 0]], u);
      out.flash.push({ color: ev.color, a: a * (ev.strength / 100) * 0.85 });
      if (u < 0.42 && a > 0.45) out.bolts.push({ ev, a });
    }
  }
  return out;
}
/** A scene's events playing at time t (and any fired by actions: live, [{ ev, at0 }] against now in seconds). */
const eventsAt = (sc, t, live = [], now = 0) => [...sceneEvents(sc).map((ev) => ({ ev, at: t - ev.t })), ...live.map((x) => ({ ev: x.ev, at: now - x.at0 }))];
/** Events fired by [actions] while a scene plays: [{ ev, at0 (performance.now in seconds when it fired) }]. */
const liveEvents = [];
/** When a scene's last stage event is over. */
const eventsEnd = (sc) => Math.max(0, ...sceneEvents(sc).map((ev) => ev.t + ev.dur));
/** When a stage look is on in a scene: sc.lookTimes[g] = { in?, out?, fadeIn?, fadeOut? } in seconds. With none it is on for the whole scene.
 *  A look that starts after 0 fades in over 1 s, and one that stops fades out over the 1 s before, unless its fades say otherwise. */
const LOOK_FADE = 1;
function lookSpan(sc, g) {
  const o = sc?.lookTimes?.[g] || {}, a = Math.max(0, +o.in || 0), b = +o.out > a ? +o.out : null;
  return { a, b, fi: Math.max(0, +(o.fadeIn ?? (a > 0 ? LOOK_FADE : 0)) || 0), fo: b == null ? 0 : Math.max(0, +(o.fadeOut ?? LOOK_FADE) || 0) };
}
/** How much of stage look g shows in scene sc at time t: 0 (off) to 1. */
function lookLevel(sc, g, t) {
  const { a, b, fi, fo } = lookSpan(sc, g);
  let k = fi > 0 ? Math.min(1, Math.max(0, (t - a) / fi)) : t >= a - 1e-6 ? 1 : 0;
  if (b != null) k = Math.min(k, fo > 0 ? Math.min(1, Math.max(0, (b - t) / fo)) : t < b ? 1 : 0);
  return k;
}
const hasLookTimes = (sc) => !!sc?.lookTimes && Object.keys(sc.lookTimes).length > 0;
/** A scene's look times, checked (looks that aren't on are left to the editor and the MCP, which take their times away with them). */
function cleanLookTimes(sc) {
  const out = {}, num = (v, hi) => (v != null && Number.isFinite(+v) && +v >= 0 ? Math.round(Math.min(hi, +v) * 10) / 10 : null);
  for (const [g, o] of Object.entries(sc.lookTimes && typeof sc.lookTimes === 'object' ? sc.lookTimes : {})) {
    if (!o || typeof o !== 'object' || !/^\w+$/.test(g)) continue;
    const x = {}, i = num(o.in, 3600), u = num(o.out, 3600), fi = num(o.fadeIn, 30), fo = num(o.fadeOut, 30);
    if (i > 0) x.in = i;
    if (u > (x.in || 0)) x.out = u;
    if (fi != null) x.fadeIn = fi;
    if (fo != null) x.fadeOut = fo;
    if (x.in || x.out || x.fadeIn || x.fadeOut != null) out[g] = x;
  }
  if (Object.keys(out).length) sc.lookTimes = out; else delete sc.lookTimes;
}
/** Stage-look settings with keyframes: sc.lookAnim = { setting: [{ t, v (a number or '#rrggbb'), ease }] }, sorted. A setting with none has its value
 *  in sc.stageFx all through the scene (the value there is also kept for a keyframed one: it is what is left when its stopwatch is turned off). */
const lookKeys = (sc, k) => sc?.lookAnim?.[k] || [];
const hasLookAnim = (sc) => !!sc?.lookAnim && Object.keys(sc.lookAnim).length > 0;
function cleanLookAnim(sc) {
  const out = {};
  for (const [k, ks] of Object.entries(sc.lookAnim && typeof sc.lookAnim === 'object' ? sc.lookAnim : {})) {
    if (!/^\w+$/.test(k) || !Array.isArray(ks)) continue;
    const byT = new Map();
    for (const x of ks) {
      if (!x || !Number.isFinite(+x.t) || +x.t < 0 || +x.t > 36000) continue;
      const v = typeof x.v === 'string' ? (/^#[0-9a-f]{6}$/i.test(x.v) ? x.v : null) : x.v != null && Number.isFinite(+x.v) ? Math.round(+x.v * 100) / 100 : null;
      if (v == null) continue;
      const t = Math.round(+x.t * 1000) / 1000;
      byT.set(t, { t, v, ease: EASES[x.ease] ? x.ease : 'inout' });
    }
    const list = [...byT.values()].sort((a, b) => a.t - b.t);
    if (list.length) out[k] = list;
  }
  if (Object.keys(out).length) sc.lookAnim = out; else delete sc.lookAnim;
}
/** A scene's stage-look settings at time t: its stageFx, with each keyframed setting (of a look that is on) at its value then. */
function lookFxAt(sc, t) {
  const fx = sc?.stageFx;
  if (!fx || !hasLookAnim(sc)) return fx || {};
  const out = { ...fx };
  for (const [k, ks] of Object.entries(sc.lookAnim)) if (k in fx && ks.length) out[k] = sampleKeys(k, ks, t);
  return out;
}
const lookAnimEnd = (sc) => Math.max(0, ...Object.values(sc?.lookAnim || {}).map((ks) => ks[ks.length - 1]?.t || 0));
/** When the last stage look that stops has stopped. */
const lookTimesEnd = (sc) => Math.max(0, ...Object.values(sc?.lookTimes || {}).map((o) => +o.out || 0));
/** A scene's transition in, or null for none. */
const sceneTrans = (sc) => (SCENE_TRANS_DUR[sc?.transition?.type] ? sc.transition : null);

const TRANS_HELP = {
  fade: 'Fades in or out', smoke: 'Pops in or out behind a cloud of smoke', beam: 'Shimmers in or out in a transporter beam, with its sound',
  pop: 'Springs up from nothing, or shrinks away', blur: 'Comes into focus, or goes out of it', wipe: 'Revealed from the left, or wiped away to the right',
  rise: 'Drifts up into place as it fades in, or drifts up and fades away', zoom: 'Comes in from big (as if from in front of the stage) to its size, or swells and fades away',
  'fly-left': 'Flies in from off the left of the stage, or off to the left', 'fly-right': 'Flies in from off the right of the stage, or off to the right',
  'fly-top': 'Flies down from above the stage, or up and away', 'fly-bottom': 'Flies up from below the stage, or down and away',
  drop: 'Falls in from above and bounces to a stop, or hops and falls off the bottom', spin: 'Spins in from nothing, or spins away to nothing',
  flip: 'Turns round like a card to face you, or turns away edge-on', boing: 'Springs in with a squash and stretch, or squashes down and springs away',
  'wipe-up': 'Revealed from the bottom up, or wiped away from the bottom up', 'wipe-down': 'Revealed from the top down, or wiped away from the top down',
  iris: 'Opens out in a circle from its middle, or closes in to its middle', sparkle: 'Appears or vanishes in a burst of twinkling stars',
  glitch: 'Flickers in or out like a bad video signal: jumps, colour shifts and flashes',
  dissolve: 'Burns in or away through ragged holes with a glowing ember edge',
  melt: 'Drips down into a puddle and is gone, or drips back up into shape', pixels: 'Builds up from scattered big pixels, or breaks up into them',
  slam: 'Slams down from in front of the stage with a squash, or lifts off and flies at you', 'zip-left': 'Zips in from the left with speed lines, or zips off to the left',
  'zip-right': 'Zips in from the right with speed lines, or zips off to the right', neon: 'Flickers on like a neon sign warming up, or sputters out',
  swirl: 'Spins out of a whirlpool, or is sucked down into one', burn: 'Burns away from the bottom up with a charred, glowing edge, or un-burns into place',
  ink: 'Spreads out from its middle like an ink blot, or shrinks back into one', shatter: 'Flies together from shards, or shatters like glass and falls away',
};
/** Where a layer's Out transition ends: its Out, or the end of a scene with a set length (null: it has no known end). */
const transEnd = (item, sc) => (item.out > 0 ? +item.out : sc?.duration > 0 ? +sc.duration : null);
/** The transition playing on a layer at time t: { type, dur, dir: 'in' | 'out', start, u (0 to 1 through it) }, or null. */
function transNow(item, t, sc = artShown) {
  const tr = item?.trans;
  if (!tr) return null;
  const a = +item.in || 0, b = tr.out ? transEnd(item, sc) : null;
  if (tr.in && t >= a - 1e-6 && t < a + tr.in.dur) return { ...tr.in, dir: 'in', start: a, u: Math.max(0, (t - a) / tr.in.dur) };
  if (tr.out && b != null && t >= b - tr.out.dur && (t < b || running)) return { ...tr.out, dir: 'out', start: b - tr.out.dur, u: Math.min(1, (t - (b - tr.out.dur)) / tr.out.dur) }; // (while playing it stays gone after; in the editor it is a ghost there)
  return null;
}
const ramp = (u, a, b) => Math.max(0, Math.min(1, (u - a) / (b - a)));
/** Piecewise-linear [[at, value], …] at u. */
const lerpPts = (pts, u) => { for (let i = 1; i < pts.length; i++) if (u <= pts[i][0]) { const [a, x] = pts[i - 1], [b, y] = pts[i]; return x + (y - x) * ramp(u, a, b); } return pts[pts.length - 1][1]; };
/** Damped bounce: 0 to 1, landing three times (a ball dropped). */
const bounceOut = (u) => { const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75; if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375; return n * (u -= 2.625 / d) * u + 0.984375; };
/** Springy: overshoots 1 and settles. */
const elasticOut = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : 2 ** (-10 * u) * Math.sin((u * 10 - 0.75) * (2 * Math.PI / 3)) + 1);
/** Noise that jumps (for the glitch): -1 to 1, the same at the same u. */
const jumpy = (u, salt) => { const x = Math.sin(Math.floor(u * 24) * 127.1 + salt * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
/** What a transition does to the layer at that moment: { op (times its opacity), scale (times its size), blur (px on a 1000 px stage), glow (0 to 1),
 *  wipe: [left, right, top, bottom] (fractions cut off), dx / dy (moved, in stage widths / heights), rot (degrees more), sx / sy (squashed or turned:
 *  times its width / height), iris (0 to 1: a circle from its middle, 1 shows it all), hue (degrees of colour shift) }. */
function transLook(n) {
  if (!n) return null;
  const u = n.u, have = n.dir === 'in' ? u : 1 - u, comes = n.dir === 'in'; // how much of it is there
  const fly = (e) => (comes ? 1 - EASES.out(u) : EASES.in(u)) * e; // off-stage by e at the far end
  switch (n.type) {
    case 'rise': { const e = EASES.out(have); return { op: e, dy: (comes ? 1 : -1) * 0.08 * (1 - e) }; }
    case 'zoom': { const e = EASES.out(have); return { op: e, scale: 1 + 1.6 * (1 - e) }; }
    case 'fly-left': return { dx: -fly(1.25) };
    case 'fly-right': return { dx: fly(1.25) };
    case 'fly-top': return { dy: -fly(1.25) };
    case 'fly-bottom': return { dy: fly(1.25) };
    case 'drop': return comes ? { dy: -1.25 * (1 - bounceOut(u)) } : { dy: u < 0.25 ? -0.06 * Math.sin((u / 0.25) * Math.PI / 2) : -0.06 + 1.35 * ((u - 0.25) / 0.75) ** 2 };
    case 'spin': { const e = EASES.out(have); return { op: ramp(have, 0, 0.3), scale: Math.max(0.001, e), rot: (comes ? -1 : 1) * 360 * (1 - e) }; }
    case 'flip': { const e = EASES.inout(have); return { sx: Math.max(0.001, e), op: ramp(have, 0, 0.15) }; }
    case 'boing': {
      if (comes) { const s = Math.max(0.001, elasticOut(u)), w = Math.sin(u * Math.PI * 3) * (1 - u) * 0.3; return { scale: s, sx: 1 + w, sy: 1 - w }; }
      const sq = ramp(u, 0, 0.35), go = ramp(u, 0.35, 1); // squash down, then spring up and away to nothing
      return go > 0 ? { sx: 1 - 0.2 * Math.sin(go * Math.PI), sy: 1 + 0.4 * Math.sin(go * Math.PI), scale: Math.max(0.001, 1 - EASES.in(go)), dy: -0.15 * EASES.out(go) }
        : { sx: 1 + 0.3 * sq, sy: 1 - 0.4 * sq };
    }
    case 'wipe-up': { const e = EASES.inout(u); return { wipe: comes ? [0, 0, 1 - e, 0] : [0, 0, 0, e] }; }
    case 'wipe-down': { const e = EASES.inout(u); return { wipe: comes ? [0, 0, 0, 1 - e] : [0, 0, e, 0] }; }
    case 'iris': return { iris: EASES.inout(have) };
    case 'sparkle': return { op: comes ? ramp(u, 0.25, 0.6) : 1 - ramp(u, 0.3, 0.65), glow: Math.sin(Math.PI * ramp(u, 0.15, 0.85)) * 0.8 };
    case 'glitch': {
      const left = 1 - have, on = have > 0.98 || (jumpy(u, 1) + 1) / 2 < have * 1.15; // flashes on more and more often
      return { op: on ? 1 : 0.08, dx: left > 0.01 ? jumpy(u, 2) * 0.05 * left : 0, hue: left > 0.01 ? jumpy(u, 3) * 140 * left : 0, sx: 1 + (left > 0.01 ? jumpy(u, 4) * 0.12 * left : 0) };
    }
    case 'dissolve': return { dissolve: EASES.inout(have) };
    case 'melt': { const m = 1 - EASES.inout(have); return { melt: m, op: 1 - ramp(m, 0.6, 1), sy: 1 - 0.25 * m * m, dy: 0.05 * m }; }
    case 'pixels': return { pixels: EASES.inout(have) };
    case 'slam': {
      if (comes) {
        if (u < 0.5) { const e = EASES.in(u / 0.5); return { op: ramp(u, 0, 0.15), scale: 3.2 - 2.2 * e, blur: 10 * (1 - e) }; }
        const d = (u - 0.5) / 0.5, w = Math.sin(d * Math.PI * 2) * (1 - d) * 0.22; // the squash at the landing, wobbling out
        return { sx: 1 + w, sy: 1 - w };
      }
      if (u < 0.3) { const q = Math.sin((u / 0.3) * Math.PI / 2); return { sx: 1 + 0.14 * q, sy: 1 - 0.14 * q }; }
      const g = EASES.in((u - 0.3) / 0.7);
      return { scale: 1 + 2.4 * g, op: 1 - ramp(g, 0.3, 1), blur: 14 * g };
    }
    case 'zip-left': case 'zip-right': {
      const s = n.type === 'zip-left' ? -1 : 1;
      if (comes) { const f = (1 - u) ** 3; return { dx: s * 1.3 * f, sx: 1 + 0.9 * f, sy: 1 - 0.25 * f, smear: 160 * f }; }
      if (u < 0.25) { const q = Math.sin((u / 0.25) * Math.PI / 2); return { dx: -s * 0.025 * q, sx: 1 - 0.08 * q }; } // a wind-up, then gone
      const f = ((u - 0.25) / 0.75) ** 2;
      return { dx: s * 1.3 * f, sx: 1 + 0.9 * Math.min(1, f * 3), sy: 1 - 0.25 * Math.min(1, f * 3), smear: 160 * Math.min(1, f * 3) };
    }
    case 'neon': {
      const on = lerpPts([[0, 0], [0.08, 0], [0.1, 0.85], [0.14, 0.05], [0.3, 0.05], [0.32, 0.95], [0.38, 0.15], [0.46, 0.15], [0.5, 1], [0.56, 0.4], [0.6, 1], [1, 1]], have);
      return { op: on, neon: on * lerpPts([[0, 1], [0.6, 1], [1, 0]], have) };
    }
    case 'swirl': { const e = EASES.inout(have); return { swirl: 1 - e, op: ramp(have, 0, 0.35), scale: Math.max(0.001, 0.35 + 0.65 * e), rot: (comes ? -1 : 1) * 120 * (1 - e) }; }
    case 'burn': return { burn: comes ? EASES.inout(u) : 1 - EASES.in(u) };
    case 'ink': return { ink: EASES.inout(have) };
    case 'shatter': { const s = comes ? 1 - EASES.out(u) : EASES.in(u); return { shatter: s, op: 1 - ramp(s, 0.65, 1) }; }
    case 'fade': return { op: EASES.inout(have) };
    case 'pop': { const e = EASES.out(have); return { op: ramp(have, 0, 0.35), scale: Math.max(0.001, e + Math.sin(Math.PI * e) * 0.18) }; }
    case 'blur': return { op: EASES.out(have), blur: (1 - EASES.out(have)) * 40 };
    case 'wipe': { const e = EASES.inout(u); return { wipe: n.dir === 'in' ? [0, 1 - e] : [e, 0] }; }
    case 'smoke': return { op: n.dir === 'in' ? ramp(u, 0.38, 0.58) : 1 - ramp(u, 0.22, 0.38) };
    case 'beam': { // the column comes up, then the figure flickers (as the beam effect always did) and glows
      const s = ramp(u, 0.15, 0.85);
      return n.dir === 'out'
        ? { op: lerpPts([[0, 1], [0.3, 1], [0.5, 0.45], [0.58, 0.85], [0.72, 0.25], [0.8, 0.55], [1, 0]], s), glow: lerpPts([[0, 0], [0.3, 1], [1, 1]], s) }
        : { op: lerpPts([[0, 0], [0.25, 0.5], [0.35, 0.2], [0.5, 0.75], [0.6, 0.45], [0.75, 1], [1, 1]], s), glow: lerpPts([[0, 1], [0.75, 1], [1, 0]], s) };
    }
  }
  return null;
}
/** The clip-path of a transition's wipe or iris, for a box whose drawn part is the fractions f = { x0, x1, y0, y1 } of it (art: all of it), w × h px. */
function transClip(tr, f = { x0: 0, x1: 1, y0: 0, y1: 1 }, w = 1, h = 1) {
  if (tr.iris !== undefined) {
    const cx = (f.x0 + f.x1) / 2 * w, cy = (f.y0 + f.y1) / 2 * h, r = tr.iris * 0.52 * Math.hypot((f.x1 - f.x0) * w, (f.y1 - f.y0) * h);
    return `circle(${r.toFixed(2)}px at ${cx.toFixed(2)}px ${cy.toFixed(2)}px)`;
  }
  if (!tr.wipe) return '';
  const [l = 0, r = 0, t = 0, b = 0] = tr.wipe, fw = f.x1 - f.x0, fh = f.y1 - f.y0, pc = (v) => (v * 100).toFixed(2) + '%';
  return `inset(${t ? pc(f.y0 + t * fh) : 0} ${r ? pc(1 - f.x1 + r * fw) : 0} ${b ? pc(1 - f.y1 + b * fh) : 0} ${l ? pc(f.x0 + l * fw) : 0})`; // (an edge not wiped isn't cut: hair or a hat may stick out of the figure's box)
}
/** The extra CSS filter a transition adds (blur, the beam's glow, a dissolve: el is the element it is for). */
function transFilter(tl, el = null, kk = null) {
  if (!tl) return '';
  const f = [], k = kk ?? (stageEl.clientWidth || 1000) / 1000;
  if (tl.dissolve !== undefined) { if (tl.dissolve < 0.005) f.push('opacity(0)'); else if (tl.dissolve < 0.995 && el) f.push(`url(#${dissolveFilter(el, tl.dissolve)})`); }
  if (tl.pixels !== undefined) { if (tl.pixels < 0.005) f.push('opacity(0)'); else if (tl.pixels < 0.995 && el) f.push(`url(#${pixelsFilter(el, tl.pixels)})`); }
  if (tl.melt > 0.002 && el) f.push(`url(#${meltFilter(el, tl.melt)})`);
  for (const kind of ['burn', 'ink']) if (tl[kind] !== undefined) { if (tl[kind] < 0.005) f.push('opacity(0)'); else if (tl[kind] < 0.995 && el) f.push(`url(#${threshFilter(el, kind, tl[kind])})`); }
  if (tl.swirl > 0.003 && el) f.push(`url(#${swirlFilter(el, tl.swirl)})`);
  if (tl.shatter > 0.003 && el) f.push(`url(#${shatterFilter(el, tl.shatter)})`);
  if (tl.smear > 0.5) f.push(`url(#${mblurFilter(el, tl.smear * k, 0, 'smear')})`);
  if (tl.neon > 0.01) f.push(`saturate(${(1 + 0.6 * tl.neon).toFixed(3)}) brightness(${(1 + 0.35 * tl.neon).toFixed(3)}) drop-shadow(0 0 ${(4 * k).toFixed(1)}px rgba(255, 255, 255, ${(0.9 * tl.neon).toFixed(3)})) drop-shadow(0 0 ${(14 * k).toFixed(1)}px rgba(255, 90, 210, ${(0.7 * tl.neon).toFixed(3)}))`);
  if (tl.blur > 0.05) f.push(`blur(${(tl.blur * k).toFixed(2)}px)`);
  if (Math.abs(tl.hue || 0) > 0.5) f.push(`hue-rotate(${tl.hue.toFixed(1)}deg) saturate(1.6)`);
  if (tl.glow > 0.01) f.push(`brightness(${(1 + 0.9 * tl.glow).toFixed(3)}) saturate(${(1 - 0.4 * tl.glow).toFixed(3)}) drop-shadow(0 0 ${(10 * k).toFixed(1)}px rgba(150, 230, 255, ${(0.95 * tl.glow).toFixed(3)}))`);
  return f.join(' ');
}
/** A saved transition checked: { type, dur } or nothing. */
function cleanTrans(item) {
  const tr = item.trans;
  if (!tr || typeof tr !== 'object') { delete item.trans; return; }
  for (const d of Object.keys(tr)) {
    const x = tr[d];
    if (!['in', 'out'].includes(d) || !x || !TRANS_DUR[x.type]) { delete tr[d]; continue; }
    tr[d] = { type: x.type, dur: roundTo(clampR(Number.isFinite(+x.dur) && +x.dur > 0 ? +x.dur : TRANS_DUR[x.type], [0.1, 10]), 2) };
  }
  if (!Object.keys(tr).length) delete item.trans;
}
/** A layer's saved effects checked (any layer). */
function cleanFx(p) {
  if (p.fx && typeof p.fx === 'object') { for (const k of Object.keys(p.fx)) if (!XPROPS[k]?.fx) delete p.fx[k]; else p.fx[k] = cleanVal({ kind: 'art', item: p }, k, p.fx[k]); if (!Object.keys(p.fx).length) delete p.fx; } else delete p.fx;
  if (p.blend && !BLENDS.some(([b]) => b === p.blend)) delete p.blend;
  cleanTrans(p);
}
const hex2 = (c) => { c = c.slice(1); if (c.length <= 4) c = [...c].map((x) => x + x).join(''); return [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) || 0); };
const mixColour = (a, b, e) => { const A = hex2(a), B = hex2(b); return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * e).toString(16).padStart(2, '0')).join(''); };
const keyVal = (prop, k) => (prop === 'pos' ? { x: k.x, y: k.y } : k.v);
/** A drawn line's points part of the way (e, 0 to 1) from one shape to another. A missing handle is its point; shapes with a different number of
 *  points don't morph: the first holds until the second. */
function morphPts(A, B, e) {
  if (isNested(A) || isNested(B)) return isNested(A) && isNested(B) && A.length === B.length ? A.map((a, i) => morphPts(a, B[i], e)) : e < 1 ? A : B; // (a group: each sub-path)
  if (!Array.isArray(B) || B.length !== A.length) return e < 1 ? A : B;
  const L = (a, b) => a + (b - a) * e;
  return A.map((p, i) => {
    const q = B[i], o = { x: L(p.x, q.x), y: L(p.y, q.y) };
    if (p.ix !== undefined || q.ix !== undefined) { o.ix = L(p.ix ?? p.x, q.ix ?? q.x); o.iy = L(p.iy ?? p.y, q.iy ?? q.y); }
    if (p.ox !== undefined || q.ox !== undefined) { o.ox = L(p.ox ?? p.x, q.ox ?? q.x); o.oy = L(p.oy ?? p.y, q.oy ?? q.y); }
    if (e < 0.5 ? p.s : q.s) o.s = 1;
    return o;
  });
}
/** A Path value checked and copied: a line's points, or a group's list of sub-paths. */
function cleanShape(v) { return isNested(v) ? v.map(cleanPts) : cleanPts(v); }
/** Points checked and copied (each key has a list of its own). */
function cleanPts(arr) {
  const num = (v) => Number.isFinite(+v) && Math.abs(+v) < 1e4, R = (v) => +(+v).toFixed(5);
  return (Array.isArray(arr) ? arr : []).filter((q) => q && num(q.x) && num(q.y)).slice(0, 2000).map((q) => {
    const o = { x: R(q.x), y: R(q.y) };
    if (num(q.ix) && num(q.iy)) { o.ix = R(q.ix); o.iy = R(q.iy); }
    if (num(q.ox) && num(q.oy)) { o.ox = R(q.ox); o.oy = R(q.oy); }
    if (q.s && (o.ix !== undefined || o.ox !== undefined)) o.s = 1;
    return o;
  });
}
/** The keyed value at time t, or null with no keys. */
function sampleKeys(prop, keys, t) {
  if (!keys?.length) return null;
  const n = keys.length;
  if (t >= keys[n - 1].t) return keyVal(prop, keys[n - 1]);
  if (t <= keys[0].t) return keyVal(prop, keys[0]);
  const i = keys.findIndex((k) => k.t > t) - 1, a = keys[i], b = keys[i + 1];
  const e = (EASES[a.ease] || EASES.inout)((t - a.t) / (b.t - a.t));
  if (typeof a.v === 'string') return mixColour(a.v, typeof b.v === 'string' ? b.v : a.v, e);
  if (Array.isArray(a.v)) return morphPts(a.v, b.v, e);
  return prop === 'pos' ? { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e } : a.v + (b.v - a.v) * e;
}
/** The value a layer's property has when it has no keys: a puppet at a spot (or home) has no x, y of its own, so its middle is worked out from its figure. */
function staticVal(L, prop) {
  const it = L.item, d = XPROPS[prop];
  if (d) return (d.fx ? it.fx?.[prop] : it[d.field]) ?? d.dflt;
  if (prop === 'rot') return it.rot || 0;
  if (prop === 'opacity') return it.opacity ?? 100;
  if (L.kind === 'art') return prop === 'pos' ? { x: it.x, y: it.y } : it.w;
  const scale = it.scale ? +it.scale : L.cast.home?.scale ?? 1;
  if (prop === 'scale') return scale;
  if (Number.isFinite(it.x) && Number.isFinite(it.y)) return { x: it.x, y: it.y };
  return actors.get(L.cast.id)?.centreOf(it.spot || L.cast.home?.spot || 'center', scale, anchorOf(it)) || { x: 0.5, y: 0.5 };
}
const valueAt = (L, prop, t) => sampleKeys(prop, keysOf(L.item, prop), t) ?? staticVal(L, prop);
/** What a layer's properties are at time t: { pos, scale, rot, opacity }. */
const valuesAt = (L, t) => Object.fromEntries(PROPS.map((p) => [p, valueAt(L, p, t)]));
/** What the puppet is told at time t: pos and scale only when keyframed (else the stage directions and the lane's place rule), rot and opacity always. */
const puppetProps = (L, t) => {
  const ks = sampleKeys('scale', keysOf(L.item, 'scale'), t), sc = scaleAt(L, t);
  return { pos: sampleKeys('pos', keysOf(L.item, 'pos'), t), scale: ks == null ? null : Math.min(3, Math.max(0.2, Math.abs(ks))), rot: valueAt(L, 'rot', t), opacity: valueAt(L, 'opacity', t),
    sx: sc.fx, sy: sc.fy, anchor: anchorOf(L.item), fx: fxAt(L, t), blend: L.item.blend || '', tr: editorLook(transLook(transNow(L.item, t))) };
};
/** In the editor a layer in the middle of a transition stays faintly there, so it can still be seen and picked. */
const editorLook = (tl) => (!tl || running ? tl : { ...tl, ...(tl.op !== undefined ? { op: Math.max(0.2, tl.op) } : {}), ...(tl.dissolve !== undefined ? { dissolve: Math.max(0.2, tl.dissolve) } : {}), ...(tl.pixels !== undefined ? { pixels: Math.max(0.2, tl.pixels) } : {}) });
/** Does this layer change over time by itself (keys, a transition)? */
const moves = (item) => hasAnim(item) || !!item?.trans;
const LIMITS = { x: [-0.25, 1.25], y: [-0.25, 1.25], rot: [-3600, 3600], opacity: [0, 100] };
const limitsOf = (L, prop) => (prop === 'scale' ? (L.kind === 'art' ? [0.02, 3] : [0.2, 3]) : LIMITS[prop]);
const clampR = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
const DP = { x: 4, y: 4, v: 4 };
const roundTo = (v, dp) => +v.toFixed(dp);
/** A value in range, and rounded to what is worth saving. */
function cleanVal(L, prop, v) {
  const d = XPROPS[prop];
  if (d?.type === 'pts') return cleanShape(v);
  if (d) return d.type === 'color' ? colour(v, d.dflt) : roundTo(clampR(Number.isFinite(+v) ? +v : d.dflt, d.lim), 2);
  if (prop === 'pos') return { x: roundTo(clampR(v.x, LIMITS.x), 4), y: roundTo(clampR(v.y, LIMITS.y), 4) };
  if (prop === 'scale') return cleanScale(v, limitsOf(L, prop));
  return roundTo(clampR(v, limitsOf(L, prop)), prop === 'rot' || prop === 'opacity' ? 2 : 4);
}
/** A saved anim object checked and tidied (on load and import): no junk, in range, sorted by time, one key to a moment. Returns the item. */
function cleanAnim(item, kind) {
  const anim = item.anim;
  if (!anim || typeof anim !== 'object') { delete item.anim; return item; }
  const lim = (p) => (p === 'scale' ? (kind === 'art' ? [0.02, 3] : [0.2, 3]) : LIMITS[p]);
  for (const prop of Object.keys(anim)) {
    if (!(PROPS.includes(prop) || (XPROPS[prop] && (kind === 'art' || XPROPS[prop].fx || XPROPS[prop].dim))) || !Array.isArray(anim[prop])) { delete anim[prop]; continue; }
    const d = XPROPS[prop];
    const byT = new Map();
    for (const k of anim[prop]) {
      const t = k?.t;
      if (!Number.isFinite(t) || t < 0 || t > 36000) continue;
      const ease = EASES[k.ease] ? k.ease : 'inout', T = roundTo(t, 3);
      if (d?.type === 'color') { if (colour(k.v)) byT.set(T, { t: T, v: k.v, ease }); }
      else if (d?.type === 'pts') { const v = cleanShape(k.v); if (ptCount(v) >= 2) byT.set(T, { t: T, v, ease }); }
      else if (d) { if (Number.isFinite(k.v)) byT.set(T, { t: T, v: roundTo(clampR(k.v, d.lim), 2), ease }); }
      else if (prop === 'pos') { if (Number.isFinite(k.x) && Number.isFinite(k.y)) byT.set(T, { t: T, x: roundTo(clampR(k.x, LIMITS.x), 4), y: roundTo(clampR(k.y, LIMITS.y), 4), ease }); }
      else if (Number.isFinite(k.v)) byT.set(T, { t: T, v: prop === 'scale' ? cleanScale(k.v, lim(prop)) : roundTo(clampR(k.v, lim(prop)), 4), ease });
    }
    const list = [...byT.values()].sort((a, b) => a.t - b.t);
    if (list.length) anim[prop] = list; else delete anim[prop];
  }
  if (!Object.keys(anim).length) delete item.anim;
  return item;
}
/** A scene's click stops, checked and in time order: [{ id, t (seconds), key ('' for a click or → / Space / Enter / PageDown, or one key) }]. */
function cleanStops(sc) {
  const list = (Array.isArray(sc.stops) ? sc.stops : []).filter((x) => x && Number.isFinite(+x.t) && +x.t >= 0)
    .map((x) => ({ id: typeof x.id === 'string' && x.id ? x.id : uid(), t: Math.round(+x.t * 10) / 10, // (not r1: this runs while the page loads, before it is set up)
      ...(typeof x.key === 'string' && x.key.length === 1 ? { key: x.key.toLowerCase() } : {}) }))
    .sort((a, b) => a.t - b.t).filter((x, i, all) => !i || x.t > all[i - 1].t); // (one stop at a time)
  if (list.length) sc.stops = list; else delete sc.stops;
  return list;
}
const sceneStops = (sc) => (Array.isArray(sc.stops) ? sc.stops : []);
/** All the saved layers of a composition, checked. */
function cleanComposition(c) {
  for (const s of c.scenes) {
    cleanSceneTrans(s);
    cleanStops(s);
    cleanEvents(s);
    cleanLookTimes(s);
    cleanLookAnim(s);
    for (const l of s.lanes || []) { if (l.off !== true) delete l.off; cleanAnim(l, 'puppet'); cleanFx(l); if (l.scaleY !== undefined && !Number.isFinite(+l.scaleY)) delete l.scaleY; if (!Number.isFinite(l.rot)) delete l.rot; if (!(l.opacity >= 0 && l.opacity < 100)) delete l.opacity; cleanAnchor(l); }
    for (const p of s.art || []) {
      if (p.off !== true) delete p.off;
      cleanAnim(p, 'art'); if (!(p.opacity >= 0 && p.opacity < 100)) delete p.opacity; cleanAnchor(p);
      cleanFx(p);
      if (p.type === 'path') cleanPath(p);
      if (p.type === 'vector') cleanVector(p);
      if (p.type === 'chart') { // (the data as the editor expects it)
        p.labels = (Array.isArray(p.labels) ? p.labels : []).slice(0, 40).map((l) => String(l ?? '').slice(0, 60));
        p.series = (Array.isArray(p.series) ? p.series : []).filter((x) => x && typeof x === 'object').slice(0, 10).map((x) => ({ ...x, name: String(x.name ?? '').slice(0, 60), values: p.labels.map((_, j) => (Number.isFinite(+x.values?.[j]) ? +x.values[j] : 0)) }));
        if (!p.series.length) p.series = [{ name: 'Series 1', values: p.labels.map(() => 0) }];
      }
    }
  }
}

// ---- shows: each composition is a file on the server, data/shows/<folders…>/<name>.json; a copy of them all stays in this browser for when the server is away ----
const showPaths = new WeakMap(); // composition → its path on the server: 'Folder/Sub/Name' (no .json)
const showSaved = new WeakMap(); // composition → the JSON its file holds, so only what changed is written
const showStamp = new WeakMap(); // composition → the time of its file when loaded or last saved here (a file saved since, by another page, isn't overwritten without asking)
const LOCAL_SHOWS = 'edgar.compositions';
const showFolder = (p) => (p && p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const showBase = (p) => (p ? p.slice(p.lastIndexOf('/') + 1) : '');
const showSafe = (name) => String(name || '').replace(/[\/\\<>:"|?*\x00-\x1f]+/g, '-').replace(/^[.\s]+/, '').trim().slice(0, 100) || 'Untitled show';
const joinPath = (folder, name) => (folder ? folder + '/' : '') + name;
/** A path in a folder that no other open show has: the name, or "name (2)", … (the server checks again) */
function freeShowPath(folder, name, except = null) {
  const taken = new Set(compositions.filter((c) => c !== except).map((c) => (showPaths.get(c) || '').toLowerCase()));
  for (let i = 1; ; i++) { const p = joinPath(folder, showSafe(name) + (i > 1 ? ` (${i})` : '')); if (!taken.has(p.toLowerCase())) return p; }
}
async function fetchShows() {
  const r = await fetch('/api/shows');
  if (!r.ok) throw new Error('the server said ' + r.status);
  return r.json();
}
let compositions = null;
// the server answered but the shows didn't come (it is restarting, say): no show is written from this page until it is reloaded,
// so a stand-in (this browser's copy, or a new first show) can never land on the server next to the real ones
let showsUnloaded = false, trashedShows = new Set();
if (store.online) {
  for (let i = 0; i < 12 && !compositions; i++) { // (a restart takes a second or two)
    try { const got = await fetchShows(); trashedShows = new Set(got.trashed || []); compositions = got.shows.map((x) => { showPaths.set(x.comp, x.path); showStamp.set(x.comp, x.modified); return x.comp; }); }
    catch (e) { if (i === 11) { console.warn('[shows] not loaded from the server:', e.message); showsUnloaded = true; } else await new Promise((r) => setTimeout(r, 500)); }
  }
}
let browserCopy = null;
// the ids of every show this browser has seen on the server (kept, never trimmed): one of those missing from the server was deleted there, not lost
const LOCAL_SEEN = 'puppetmaster.showsSeen';
function readSeen() { try { const v = JSON.parse(localStorage.getItem(LOCAL_SEEN)); return Array.isArray(v) ? v : []; } catch { return []; } }
function markSeen(ids) { const all = new Set(readSeen()); const n = all.size; for (const id of ids) if (id) all.add(id); if (all.size !== n) try { localStorage.setItem(LOCAL_SEEN, JSON.stringify([...all])); } catch { /* full */ } }
try { browserCopy = JSON.parse(localStorage.getItem(LOCAL_SHOWS)); } catch { /* none */ }
if (!compositions) compositions = browserCopy; // the server is away (or didn't send the shows): this browser's copy
else if (Array.isArray(browserCopy) && !showsUnloaded) { // shows this browser has that the server never had (made while it was away): they come back, and get files
  // not one the server has had (seen here before) or has in its trash: that was deleted, or moved by another page
  const seen = new Set(readSeen());
  const back = browserCopy.filter((c) => c && c.id && Array.isArray(c.scenes) && !compositions.some((x) => x.id === c.id) && !seen.has(c.id) && !trashedShows.has(c.id));
  if (back.length) { compositions.push(...back); console.info(`[shows] ${back.length} show(s) only in this browser, saved to the server now:`, back.map((c) => c.name)); }
}
if (!Array.isArray(compositions)) compositions = [];
if (!compositions.length && (store.get('scripts') || []).length) {
  // a browser from before shows: its saved scripts become the scenes of a first composition (the scripts themselves stay saved too)
  const scripts = store.get('scripts');
  const edgar = newPuppet('Edgar', 0, { spot: 'center', scale: 1, hidden: false }, voiceFrom(scripts[0] || settings));
  const scenes = scripts.map((sc) => newScene(sc.name, sc.text, edgar.id));
  compositions = [{ id: uid(), name: 'My first show', cast: [edgar], scenes, tracks: [], created: Date.now() }];
}
/** A new, empty show: Edgar and one scene. */
function blankShow(voice = voiceFrom(settings)) {
  const ed = newPuppet('Edgar', 0, { spot: 'center', scale: 1, hidden: false }, voice);
  return { id: uid(), name: 'Untitled show', cast: [ed], scenes: [newScene('Scene 1', '', ed.id)], tracks: [], created: Date.now() };
}
// the show open in this tab (kept for the tab, in sessionStorage): a reload opens it again; a new tab or window, or no show open, starts at the start screen
const OPEN_SHOW = 'puppetmaster.openShow';
const openInTab = (() => { try { return sessionStorage.getItem(OPEN_SHOW); } catch { return null; } })();
comp = compositions.find((c) => c.id === openInTab) || null;
const startAtLoad = !comp;
if (!comp) comp = blankShow(); // a stand-in under the start screen: not one of the shows, so never saved
for (const c of compositions) { c.cast ||= []; c.scenes ||= []; c.tracks ||= []; migrateScenes(c); cleanComposition(c); clipComposition(c); }
for (const c of compositions) if (showPaths.get(c)) showSaved.set(c, showKey(c)); // (as its file has it: written again only once it changes here)
markSeen(compositions.filter((c) => showPaths.get(c)).map((c) => c.id));
if (compositions.some((c) => !showPaths.get(c))) setTimeout(() => save(), 0); // (a first show, or shows from this browser's copy: they get files)

const saveStatus = $('#save-status');
let saveT = 0, saving = Promise.resolve(), saveFailed = false;
const overwriteOk = new WeakSet(); // shows the user said may replace what is at their path (Save As over another show)
/** A show as its content, for telling whether it changed (its updated time aside). */
function showKey(c) { const { updated, ...rest } = c; return JSON.stringify(rest); } // (a declaration: the shows are loaded above this line)
function save() {
  noteHistory();
  try { localStorage.setItem(LOCAL_SHOWS, JSON.stringify(compositions)); } catch { /* full */ }
  saveStatus.textContent = 'Saving…';
  clearTimeout(saveT);
  saveT = setTimeout(() => { saving = saving.then(writeShows); }, 400);
}
// ---- undo / redo: snapshots of the open show ----
// Every change goes through save(), so that is where a step starts: the show as it was before is kept. Changes that come
// close together (a slider dragged, a keyframe moved, typing) make one step, which ends after a quiet half second.
const HISTORY_MAX = 100;
const hist = { undo: [], redo: [], base: null, open: false, t: 0, busy: false };
const histSnap = () => JSON.stringify(comp);
/** Start a fresh history for the show just opened. */
function resetHistory() { clearTimeout(hist.t); hist.undo = []; hist.redo = []; hist.open = false; hist.base = comp ? histSnap() : null; }
function noteHistory() {
  if (hist.busy || !comp) return;
  if (hist.base == null) { hist.base = histSnap(); return; }
  if (!hist.open) { hist.undo.push(hist.base); if (hist.undo.length > HISTORY_MAX) hist.undo.shift(); hist.redo = []; hist.open = true; }
  clearTimeout(hist.t);
  hist.t = setTimeout(closeHistoryStep, 500);
}
/** End the step being made: the show now is the base of the next one (a step that changed nothing after all is dropped). */
function closeHistoryStep() {
  clearTimeout(hist.t);
  if (!hist.open) return;
  hist.open = false;
  const now = histSnap();
  if (hist.undo[hist.undo.length - 1] === now) hist.undo.pop();
  hist.base = now;
}
/** Put the open show back as a snapshot has it, keeping the scene, the playhead and the selection where they still exist. */
function restoreSnap(s) {
  const keepScene = scene?.id, keepSel = tl.sel, keepMulti = [...tl.multi], keepT = tl.t;
  hist.busy = true;
  try {
    stopAll();
    for (const k of Object.keys(comp)) delete comp[k];
    Object.assign(comp, JSON.parse(s));
    compName.value = comp.name;
    selectedTrack = null;
    syncActors(); resetStage(); palette.render();
    selectScene(comp.scenes.find((x) => x.id === keepScene) || comp.scenes[0] || null);
    renderPuppetRows(); renderTrackEdit();
    if (scene) setPlayhead(keepT);
    if (keepSel && scene && layerOf(scene, keepSel)) selectLayer(keepSel);
    else if (keepMulti.length && scene) selectLayers(keepMulti);
    save();
  } finally { hist.busy = false; }
  hist.base = s;
}
function undo() {
  if (running) return;
  editorFlush(); closeHistoryStep();
  if (!hist.undo.length) { toast('Nothing to undo.'); return; }
  hist.redo.push(hist.base);
  restoreSnap(hist.undo.pop());
}
function redo() {
  if (running) return;
  editorFlush(); closeHistoryStep();
  if (!hist.redo.length) { toast('Nothing to redo.'); return; }
  hist.undo.push(hist.base);
  restoreSnap(hist.redo.pop());
}
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || typing(e) || document.body.classList.contains('presenting')) return; // (in a text field: its own undo)
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (k === 'y' && e.ctrlKey && !e.metaKey) { e.preventDefault(); redo(); }
});
/** Write every show whose file is out of date, each to its path (a renamed or moved show moves its file). */
async function writeShows(keepalive = false) {
  if (!store.online) { saveStatus.textContent = 'Saved in this browser (server offline)'; return; }
  if (showsUnloaded) { saveStatus.textContent = 'Your shows didn\'t load from the server: reload the page (nothing here is saved)'; return; }
  let ok = true;
  for (const c of compositions) {
    const key = showKey(c);
    if (showSaved.get(c) === key) continue;
    c.updated = Date.now();
    const body = JSON.stringify(c);
    if (!showPaths.get(c)) showPaths.set(c, freeShowPath('', c.name, c));
    const p = showPaths.get(c);
    try {
      const base = showStamp.get(c) || 0;
      const r = await fetch(`/api/shows?path=${encodeURIComponent(p)}${overwriteOk.has(c) ? '&overwrite=1' : ''}${base ? '&base=' + base : ''}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, keepalive: keepalive && body.length < 60000 });
      if (r.status === 409) {
        const why = await r.json().catch(() => ({}));
        if (why.stale) { ok = false; if (!keepalive) staleShow(c); continue; } // saved in another window since this one loaded it: ask
        showPaths.set(c, freeShowPath(showFolder(p), showBase(p) + ' (2)', c)); ok = false; setTimeout(save, 0); continue; // (someone put a show there meanwhile: next to it)
      }
      if (!r.ok) throw new Error('the server said ' + r.status);
      const got = await r.json().catch(() => ({}));
      showSaved.set(c, key); overwriteOk.delete(c); if (got.modified) showStamp.set(c, got.modified); markSeen([c.id]);
    } catch (e) { ok = false; console.warn(`[shows] "${p}" not saved:`, e.message); }
  }
  saveFailed = !ok;
  saveStatus.textContent = ok ? 'All changes saved' : 'Not saved to the server yet (it will try again)';
  if (!ok) { clearTimeout(saveT); saveT = setTimeout(() => { saving = saving.then(writeShows); }, 5000); }
  renderShowPath();
}
/** Take the server's copy of a show (x: from fetchShows) in place of this page's c. */
function replaceShow(c, x) {
  const i = compositions.indexOf(c), n = x.comp;
  n.cast ||= []; n.scenes ||= []; n.tracks ||= []; migrateScenes(n); cleanComposition(n); clipComposition(n);
  showPaths.set(n, x.path); showStamp.set(n, x.modified); showSaved.set(n, showKey(n));
  if (i >= 0) compositions[i] = n; else compositions.push(n);
  if (comp === c) openComposition(n);
}
/** Back to this page (its tab or window shown or focused again): if the open show was saved somewhere else meanwhile and nothing here is waiting to
 *  be saved, quietly take that version, so the next change here doesn't run into it. (With changes here too, saving asks, as before.) */
let freshening = false;
async function freshenShow() {
  const c = comp;
  if (freshening || !c || running || pen || staleAsking || !store.online || showsUnloaded || document.hidden) return;
  if (showSaved.get(c) !== showKey(c) || saveFailed) return; // (changes here not saved yet)
  freshening = true;
  try {
    const x = (await fetchShows()).shows.find((y) => y.comp.id === c.id);
    const base = showStamp.get(c) || 0;
    if (!x || !base || !(x.modified > base + 1) || comp !== c || showSaved.get(c) !== showKey(c) || running) return;
    if (showKey(x.comp) === showKey(c)) { showStamp.set(c, x.modified); return; } // (the same show: just its time)
    replaceShow(c, x);
    toast(`"${c.name}" was changed in another window or tab: this is now that version.`);
  } catch { /* offline: saving will tell */ }
  finally { freshening = false; }
}
// (its listeners are added at the very end of this file, once everything it reads exists)
/** A show was saved in another window or tab after this one loaded it: load that version, or keep this one (which then replaces it). Asked once at a time. */
let staleAsking = null;
async function staleShow(c) {
  if (staleAsking) return;
  staleAsking = c;
  try {
    const load = await ui.confirm(`"${c.name}" was changed in another window or tab after this one opened it.\n\nLoad that version (what you did to it here since is dropped), or keep this one (it replaces the other)?`, { title: 'Changed somewhere else', ok: 'Load the other version', cancel: 'Keep this one' });
    if (!load) { showStamp.delete(c); save(); return; } // (no base: it overwrites)
    const x = (await fetchShows()).shows.find((y) => y.comp.id === c.id);
    if (!x) { showStamp.delete(c); save(); return; } // (gone there: this one is saved again)
    replaceShow(c, x);
    saveStatus.textContent = 'All changes saved';
  } catch (e) { ui.alert('The other version could not be loaded: ' + e.message, 'Changed somewhere else'); }
  finally { staleAsking = null; }
}
function renderShowPath() {
  const p = comp && showPaths.get(comp), f = showFolder(p || '');
  const el = $('#comp-folder');
  if (!el) return;
  el.textContent = f ? f.split('/').join(' / ') + ' /' : '';
  el.hidden = !f;
  $('#comp-name').title = p ? `Saved on the server as data/shows/${p}.json. Type to rename it.` : 'Composition name';
}

// ============================================ the stage and its puppets ============================================
const stageEl = $('#stage'), stageFrame = $('#stage-frame'), actorsEl = $('#actors');
const TEMPLATE_SVG = $('#puppet-template').content.firstElementChild;
// the art's shared styles and gradients live once, in a hidden SVG; each puppet copy gets its own ids for the rest
const artHolder = (() => {
  const holder = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  holder.setAttribute('width', '0'); holder.setAttribute('height', '0');
  holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  holder.setAttribute('aria-hidden', 'true');
  holder.appendChild(TEMPLATE_SVG.querySelector('defs').cloneNode(true));
  document.body.prepend(holder);
  return holder;
})();

// The puppets a cast member can be (its cast.kind). Edgar's drawing is in the page; the others are installed puppet packages, puppets/<id>/ on the
// server (see puppet-package.mjs and docs/PUPPET_PACKAGE.md), each a manifest and a rigged drawing. A drawing with data-rig="cutout" on its <svg> is a
// cut-out puppet (rigid parts on pivots, see puppet.js).
const PUPPET_KINDS = {
  edgar: { label: 'Edgar', about: 'letter puppet', svg: TEMPLATE_SVG, builtIn: true, manifest: { id: 'edgar', name: 'Edgar', rig: 'edgar', about: 'letter puppet', description: 'The letter puppet: rubber-hose arms and legs that bend, and a big mouth.', defaults: { scale: 0.7, hue: 0 } } },
};
const kindFrom = (p) => ({ label: p.name, about: p.about || `${p.rig} puppet`, url: p.url, manifest: p });
try {
  const r = await fetch('/api/puppets', { cache: 'no-cache' });
  if (r.ok) for (const p of await r.json()) if (p.id !== 'edgar') PUPPET_KINDS[p.id] = kindFrom(p);
} catch (e) { console.warn('[puppets] could not list the installed puppets:', e.message); }
async function loadPuppetKind(k) {
  try {
    const r = await fetch(k.url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const doc = new DOMParser().parseFromString(await r.text(), 'image/svg+xml');
    const svg = doc.documentElement;
    if (svg.nodeName !== 'svg') throw new Error('not an SVG');
    svg.removeAttribute('id');
    svg.classList.add('puppet-svg');
    // its <style> goes to the shared holder once (each copy loses its own, like Edgar's)
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    svg.querySelectorAll('style').forEach((st) => defs.appendChild(document.importNode(st, true)));
    artHolder.appendChild(defs);
    k.svg = document.importNode(svg, true);
  } catch (e) { console.warn(`[puppets] couldn't load ${k.url}:`, e.message); }
}
await Promise.all(Object.values(PUPPET_KINDS).filter((k) => k.url).map(loadPuppetKind));
const kindId = (c) => (PUPPET_KINDS[c.kind]?.svg ? c.kind : 'edgar');
function prefixIds(root, p) {
  root.querySelectorAll('style').forEach((s) => s.remove()); // shared, see above
  const ids = new Set();
  root.querySelectorAll('[id]').forEach((el) => { ids.add(el.id); el.id = p + el.id; });
  const fix = (v) => v.replace(/url\(#([^)]+)\)/g, (m, id) => (ids.has(id) ? `url(#${p}${id})` : m));
  for (const el of root.querySelectorAll('*')) {
    for (const a of [...el.attributes]) {
      if ((a.name === 'href' || a.name === 'xlink:href') && a.value.startsWith('#') && ids.has(a.value.slice(1))) el.setAttribute(a.name, '#' + p + a.value.slice(1));
      else if (a.value.includes('url(#')) el.setAttribute(a.name, fix(a.value));
    }
  }
}

const actors = new Map(); // cast id → actor
const effects = new Set(); // stage effects still running (a scene ends after they finish)
function trackEffect(p) { const q = Promise.resolve(p).catch(() => {}); effects.add(q); q.finally(() => effects.delete(q)); return p; }

let audioCtx = null;
const ac = () => { audioCtx ||= new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume?.(); return audioCtx; };

/** A puppet on the stage: the EdgarPuppet plus where it stands, and the stage directions that move it. */
function makeActor(cast) {
  const prefix = 'p' + cast.id + '-';
  const kind = kindId(cast);
  const svg = PUPPET_KINDS[kind].svg.cloneNode(true);
  const VIEWBOX = svg.viewBox.baseVal;
  prefixIds(svg, prefix);
  svg.setAttribute('aria-label', cast.name);
  const wrap = document.createElement('div');
  wrap.className = 'actor';
  const holder = document.createElement('div'); // between the wrapper (moves, and the poof / fade / beam effects) and the svg (presence): the rotation and opacity properties
  holder.className = 'actor-holder';
  holder.appendChild(svg);
  wrap.appendChild(holder);
  actorsEl.appendChild(wrap);
  const puppet = EdgarPuppet.create(svg, { idPrefix: prefix });
  const a = { cast, kind, vb: VIEWBOX, wrap, holder, svg, puppet, over: null, st: { spot: 'center', scale: 1, hidden: false, away: 0 } };
  const st = a.st;
  let cur = { x: 0, y: 0, s: 1 }, token = 0, figure = null, walking = false;
  // what the properties (see Properties and keyframes) drive: pos { x, y } (where the figure's anchor point is, as fractions of the stage: its middle
  // unless the lane moves the anchor) and scale override the spot and size the stage directions work with; rot and opacity are the holder's. null: not
  // driven, the stage directions rule. anchor: the lane's anchor point, in fractions of the drawn figure (see anchorOf); it turns and scales about it.
  const drive = { pos: null, scale: null, rot: 0, opacity: 100, anchor: { x: 0.5, y: 0.5 } };
  const S = () => drive.scale ?? st.scale;
  const clampScale = (v) => { v = parseFloat(v); return Number.isFinite(v) ? Math.min(3, Math.max(0.2, v)) : 1; };
  const ALIASES = { top: 'topCenter', bottom: 'bottomCenter', middle: 'center', home: 'center', centre: 'center', mid: 'center',
    upperleft: 'topLeft', upperright: 'topRight', lowerleft: 'bottomLeft', lowerright: 'bottomRight',
    centerleft: 'left', leftcenter: 'left', centerright: 'right', rightcenter: 'right', topmiddle: 'topCenter', bottommiddle: 'bottomCenter' };
  /** One of the nine spots (by any of its names), or a free place { x, y }: where the middle of the figure goes, as fractions of the stage. */
  const spotName = (arg) => {
    if (arg && typeof arg === 'object') return Number.isFinite(arg.x) && Number.isFinite(arg.y) ? { x: arg.x, y: arg.y } : null;
    const k = String(arg || '').replace(/[-_\s]/g, '').toLowerCase();
    return STAGE_SPOTS.find((n) => n.toLowerCase() === k) || ALIASES[k] || null;
  };

  // the drawn figure (body, limbs, shadow) as a fraction of the SVG box, so "left" puts the puppet at the edge, not its margin
  function figureBox() {
    if (figure) return figure;
    let b;
    try { b = svg.getBBox(); } catch { b = null; }
    if (!b || !b.width) b = { x: VIEWBOX.x, y: VIEWBOX.y, width: VIEWBOX.width, height: VIEWBOX.height };
    figure = { x0: (b.x - VIEWBOX.x) / VIEWBOX.width, x1: (b.x + b.width - VIEWBOX.x) / VIEWBOX.width, y0: (b.y - VIEWBOX.y) / VIEWBOX.height, y1: (b.y + b.height - VIEWBOX.y) / VIEWBOX.height };
    return figure;
  }
  /** translate (px from the stage centre) and scale that put the figure at a spot */
  function target(spot, s, A = drive.anchor) { // (a free place puts the anchor point there; the nine spots put the figure's edges or middle)
    const W = wrap.clientWidth, H = wrap.clientHeight, SW = stageEl.clientWidth, SH = stageEl.clientHeight;
    if (!W || !H) return { x: 0, y: 0, s };
    const f = figureBox(), m = Math.max(4, Math.min(SW, SH) * 0.03);
    const fx0 = s * (f.x0 - 0.5) * W, fx1 = s * (f.x1 - 0.5) * W, fy0 = s * (f.y0 - 0.5) * H, fy1 = s * (f.y1 - 0.5) * H;
    if (typeof spot === 'object') return { x: spot.x * SW - SW / 2 - (fx0 + (fx1 - fx0) * A.x), y: spot.y * SH - SH / 2 - (fy0 + (fy1 - fy0) * A.y), s };
    const col = /Left$|^left$/.test(spot) ? 'l' : /Right$|^right$/.test(spot) ? 'r' : 'c';
    const row = /^top/.test(spot) ? 't' : /^bottom/.test(spot) ? 'b' : 'm';
    const x = col === 'l' ? -SW / 2 + m - fx0 : col === 'r' ? SW / 2 - m - fx1 : -(fx0 + fx1) / 2;
    const y = row === 't' ? -SH / 2 + m - fy0 : row === 'b' ? SH / 2 - m - fy1 : -(fy0 + fy1) / 2;
    return { x, y, s };
  }
  function place(t, ms = 0, ease = 'cubic-bezier(.45,.05,.35,1)') {
    if (drive.scale) t = { ...t, s: drive.scale };
    if (drive.pos) t = target(drive.pos, t.s);
    wrap.style.transition = ms ? `transform ${ms}ms ${ease}` : 'none';
    wrap.style.transform = `translate(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px) scale(${t.s})`;
    cur = t;
  }
  function freeze() { // stop a walk or resize where the puppet is on screen now
    const tf = getComputedStyle(wrap).transform;
    const m = new DOMMatrixReadOnly(tf === 'none' ? undefined : tf);
    place({ x: m.e, y: m.f, s: Math.hypot(m.a, m.b) || cur.s });
    if (walking) { walking = false; if (puppet._gesture?.name === 'march') { puppet._gesture.resolve(false); puppet._gesture = null; } }
  }
  const show = (on, ms = 150) => {
    wrap.style.transition = (wrap.style.transition && wrap.style.transition !== 'none' ? wrap.style.transition + ', ' : '') + `opacity ${ms}ms ease`;
    wrap.style.opacity = on ? '' : '0';
    if (on) offstage(false);
  };
  /** The drawn figure on the stage (px), upright: its middle cx, cy, its size w, h, and its anchor point px, py (ax, ay: in fractions of the figure). */
  function figRect(t, A = drive.anchor) {
    const W = wrap.clientWidth, H = wrap.clientHeight, f = figureBox();
    const at = (u, v) => ({ x: stageEl.clientWidth / 2 + t.x + (f.x0 + (f.x1 - f.x0) * u - 0.5) * W * t.s, y: stageEl.clientHeight / 2 + t.y + (f.y0 + (f.y1 - f.y0) * v - 0.5) * H * t.s });
    const c = at(0.5, 0.5), p = at(A.x, A.y);
    return { w: (f.x1 - f.x0) * W * t.s, h: (f.y1 - f.y0) * H * t.s, cx: c.x, cy: c.y, px: p.x, py: p.y, ax: A.x, ay: A.y };
  }
  function smoke(t) {
    const cloud = document.createElement('div');
    cloud.className = 'smoke';
    stageEl.appendChild(cloud);
    const { longest } = smokeCloud(cloud, figRect(t), Math.random);
    setTimeout(() => cloud.remove(), longest + 50);
  }
  function beam(t, ms = 1500, dir = 'out') {
    beamSound(ms, dir);
    const host = document.createElement('div');
    stageEl.appendChild(host);
    beamColumn(host, figRect(t), ms, Math.random);
    setTimeout(() => host.remove(), ms + 900);
  }
  function shimmer(dir, ms) {
    const glow = 'brightness(1.9) saturate(.6) drop-shadow(0 0 10px rgba(150, 230, 255, .95))';
    const frames = dir === 'out'
      ? [{ opacity: 1, filter: 'none' }, { opacity: 1, filter: glow, offset: 0.3 }, { opacity: 0.45, offset: 0.5 }, { opacity: 0.85, offset: 0.58 }, { opacity: 0.25, offset: 0.72 }, { opacity: 0.55, offset: 0.8 }, { opacity: 0, filter: glow }]
      : [{ opacity: 0, filter: glow }, { opacity: 0.5, offset: 0.25 }, { opacity: 0.2, offset: 0.35 }, { opacity: 0.75, offset: 0.5 }, { opacity: 0.45, offset: 0.6 }, { opacity: 1, filter: glow, offset: 0.75 }, { opacity: 1, filter: 'none' }];
    return wrap.animate(frames, { duration: ms, easing: 'linear', fill: 'forwards' });
  }

  async function moveTo(spotArg, how = 'walk', { scale } = {}) {
    const spot = spotName(spotArg) || (spotArg == null ? st.spot : null);
    if (!spot) { console.warn(`[stage] ${cast.name}: unknown spot`, spotArg); return; }
    const my = ++token;
    st.spot = spot;
    if (scale != null) st.scale = clampScale(scale);
    const t = target(spot, S());
    if (how === 'instant') { place(t); if (st.hidden) { st.hidden = false; show(true, 0); } return; }
    if (how === 'walk' && !st.hidden && drive.pos) { place(t); return; } // keyframed position: it is where the keys say, a walk has nowhere to go
    if (how === 'walk' && !st.hidden) {
      const dist = Math.hypot(t.x - cur.x, t.y - cur.y);
      const ms = Math.round(Math.min(2600, 500 + dist * 1.6 * (800 / Math.max(300, stageEl.clientHeight))));
      if (dist > 20 && !puppet._gesture) { walking = true; puppet.gesture('march', { duration: ms }).then(() => { walking = false; }, () => {}); }
      place(t, ms);
      await wait(ms);
      if (my === token && (drive.pos || drive.scale)) place(target(drive.pos || st.spot, S()));
      return;
    }
    st.away++; // until it reappears, a [scale] only changes the size it comes back at
    try { await (how === 'beam' ? beamTo(my) : swapTo(my, how)); } finally { st.away--; }
  }
  async function swapTo(my, how) {
    const out = how === 'poof' ? 230 : 0, fadeMs = how === 'poof' ? 120 : 350;
    if (!st.hidden) {
      freeze();
      if (how === 'poof') smoke(cur);
      await wait(out); if (my !== token) return;
      show(false, fadeMs); await wait(fadeMs + 60); if (my !== token) return;
    }
    place(target(st.spot, S()));
    await wait(how === 'poof' ? 220 : 60); if (my !== token) return;
    if (how === 'poof') smoke(cur);
    await wait(how === 'poof' ? 180 : 0); if (my !== token) return;
    st.hidden = false;
    show(true, how === 'poof' ? 160 : 350);
    await wait(how === 'poof' ? 220 : 360);
  }
  async function beamOut(my) {
    if (st.hidden) return true;
    freeze();
    beam(cur, 1500);
    await wait(250); if (my !== token) return false;
    const an = shimmer('out', 1000);
    await wait(1000);
    wrap.style.transition = 'none'; wrap.style.opacity = '0'; an.cancel();
    st.hidden = true;
    return my === token;
  }
  async function beamIn(my) {
    place(target(st.spot, S()));
    wrap.style.opacity = '0';
    beam(cur, 1500, 'in');
    await wait(300); if (my !== token) return;
    const an = shimmer('in', 1000);
    await wait(1000);
    wrap.style.transition = 'none'; wrap.style.opacity = ''; an.cancel();
    st.hidden = false;
    await wait(250);
  }
  async function beamTo(my) { if (!(await beamOut(my))) return; await wait(250); if (my !== token) return; await beamIn(my); }
  async function vanish(how = 'poof') {
    const my = ++token;
    if (how === 'beam') { await beamOut(my); return; }
    if (st.hidden) return;
    freeze();
    if (how === 'poof') { smoke(cur); await wait(230); if (my !== token) return; }
    st.hidden = true;
    show(false, how === 'poof' ? 120 : 350);
    await wait(how === 'poof' ? 160 : 380);
  }
  function setScale(v, ms = 600) {
    st.scale = clampScale(v);
    if (st.hidden || st.away) return;
    place(target(st.spot, S()), ms);
  }
  /** Straight to its home spot and size (or hidden, if it starts off stage). a.over: this scene's own place and size for it (the lane's). */
  function goHome({ show = false } = {}) { // show: arrives on stage even if it starts off stage
    ++token; st.away = 0;
    freeze();
    const h = cast.home || {}, o = a.over || {};
    a.overOn = !!a.over;
    st.spot = spotName(o.pos) || spotName(o.spot ?? h.spot) || 'center';
    st.scale = clampScale(o.scale ?? h.scale ?? 1);
    st.hidden = show ? false : !!h.hidden;
    wrap.getAnimations().forEach((an) => an.cancel());
    place(target(st.spot, S()));
    wrap.style.transition = 'none';
    wrap.style.opacity = st.hidden ? '0' : '';
    offstage(st.hidden);
  }
  /** Starts off stage: the editor shows it as a faint, outlined ghost (CSS, only while nothing plays), so it can be found and placed. */
  function offstage(on) {
    wrap.classList.toggle('offstage', on);
    wrap.title = on ? `${cast.name} starts off stage: [appear] or [beamIn] brings them on (Edit ${cast.name}… to change)` : '';
  }
  /** Whether it is in the scene right now: 'on', a faint 'ghost' (the editor shows it outside its in / out) or 'off'. It has
   *  a layer of its own (the svg's opacity), apart from the wrapper's, which the poof, fade and beam effects use. */
  let level = 'on';
  function setPresence(lv, ms = 0) {
    level = lv;
    svg.style.transition = ms ? `opacity ${ms}ms ease` : 'none';
    if (ms) void svg.getBoundingClientRect(); // so the fade starts from where it is
    svg.style.opacity = lv === 'on' ? '' : lv === 'ghost' ? '0.28' : '0';
    wrap.style.pointerEvents = lv === 'off' ? 'none' : '';
  }
  function relayout() { figure = null; if (!st.away) place(target(st.spot, S())); }
  /** Properties at this moment (from the editor's playhead, or the scene's clock while it plays): { pos, scale, rot, opacity, fx, blend, tr }.
   *  pos and scale only when keyframed; fx: its effects; tr: what a transition does to it now (see transLook). */
  function setProps(p = {}) {
    const pos = p.pos ? { x: p.pos.x, y: p.pos.y } : null, sc = p.scale > 0 ? p.scale : null, rot = +p.rot || 0, tr = p.tr || {};
    const op = (p.opacity ?? 100) * (tr.op ?? 1), k = tr.scale ?? 1, A = p.anchor || { x: 0.5, y: 0.5 };
    const moved = pos?.x !== drive.pos?.x || pos?.y !== drive.pos?.y || sc !== drive.scale || A.x !== drive.anchor.x || A.y !== drive.anchor.y;
    drive.pos = pos; drive.scale = sc; drive.anchor = { x: A.x, y: A.y };
    if (moved && !st.away && !walking) place(target(pos || st.spot, S()));
    drive.opacity = op; holder.style.opacity = op < 100 ? String(Math.max(0, op) / 100) : '';
    drive.rot = rot;
    const sx = p.sx ?? 1, sy = p.sy ?? 1; // (Scale X and Y apart, or flipped: see scaleAt)
    drive.sx = sx; drive.sy = sy;
    const f = figureBox(); // (the pivot is the anchor point, in the drawn figure)
    holder.style.transformOrigin = `${(f.x0 + (f.x1 - f.x0) * A.x) * 100}% ${(f.y0 + (f.y1 - f.y0) * A.y) * 100}%`;
    let mv = '';
    if (tr.dx || tr.dy) { // (moved in stage px; the holder sits in the scaled wrap, so in its own px)
      const ws = wrap.getBoundingClientRect().width / (wrap.offsetWidth || 1) || 1, sr = stageEl.getBoundingClientRect(), z = stageEl.clientWidth / (sr.width || 1);
      mv = `translate(${((tr.dx || 0) * stageEl.clientWidth / z / ws).toFixed(2)}px, ${((tr.dy || 0) * stageEl.clientHeight / z / ws).toFixed(2)}px)`;
    }
    const tsx = tr.sx ?? 1, tsy = tr.sy ?? 1, trot = rot + (tr.rot || 0);
    holder.style.transform = [mv, trot ? `rotate(${trot.toFixed(2)}deg)` : '', k !== 1 ? `scale(${k.toFixed(4)})` : '', tsx !== 1 || tsy !== 1 ? `scale(${tsx.toFixed(4)}, ${tsy.toFixed(4)})` : '', sx !== 1 || sy !== 1 ? `scale(${sx.toFixed(4)}, ${sy.toFixed(4)})` : ''].filter(Boolean).join(' ');
    holder.style.filter = [fxFilter(p.fx || {}, 100, holder), transFilter(tr, holder)].filter(Boolean).join(' ');
    holder.style.mixBlendMode = p.blend || '';
    holder.style.clipPath = transClip(tr, f, holder.offsetWidth, holder.offsetHeight);
    holder.style.webkitBoxReflect = fxReflect(p.fx, null, (1 - f.y1) * holder.offsetHeight); // (mirrored at the figure's feet, not the bottom of its box)
  }
  /** Where the figure's anchor point is (fractions of the stage; its middle by default) at one of the spots (or a free place) and a size. */
  function centreOf(spotArg, s, A = drive.anchor) {
    const r = figRect(target(spotName(spotArg) || 'center', s, A), A);
    return { x: r.px / stageEl.clientWidth, y: r.py / stageEl.clientHeight };
  }
  function applyLook() { svg.style.filter = cast.hue ? `hue-rotate(${cast.hue}deg)` : ''; }

  // [actions] this puppet reaches in its lines
  const holdFor = (p) => trackEffect(p);
  puppet.on('tag', (name, arg) => {
    const n = name.toLowerCase();
    if (STAGE_MOVES[n]) { const p = moveTo(arg ?? 'center', STAGE_MOVES[n]); STAGE_MOVES[n] === 'walk' || STAGE_MOVES[n] === 'instant' ? trackEffect(p) : holdFor(p); }
    else if (n === 'scale' || n === 'size') setScale(arg ?? 1);
    else if (n === 'grow' || n === 'bigger') setScale(st.scale * (parseFloat(arg) || 1.25));
    else if (n === 'shrink' || n === 'smaller') setScale(st.scale / (parseFloat(arg) || 1.25));
    else if (n === 'vanish' || n === 'disappear') holdFor(vanish('poof'));
    else if (n === 'appear' || n === 'reappear') holdFor(moveTo(arg ?? st.spot, 'poof'));
    else if (n === 'beamout') holdFor(vanish('beam'));
    else if (n === 'beamin') holdFor(moveTo(arg ?? st.spot, 'beam'));
    else if (n === 'bg' || n === 'background') console.warn(`[${name}${arg ? ' ' + arg : ''}] backgrounds are art now: put the picture in the scene, send it to the back, and use [show …] / [hide …]`);
    else if (n === 'show' || n === 'hide') setArtVisible(arg, n === 'show');
    else if (n === 'resetscene' || n === 'reset') resetStage({ animate: true });
    else if (EVENT_TAGS[n]) holdFor(fireStageEvent(EVENT_TAGS[n], parseFloat(arg) > 0 ? Math.min(3, Math.max(0.2, parseFloat(arg))) : 1));
  });
  puppet.on('tts', (e) => ttsNote(e));
  puppet.on('error', (e) => console.warn(`[voice] ${cast.name}:`, e?.message || e));

  Object.defineProperties(a, Object.getOwnPropertyDescriptors({ moveTo, vanish, setScale, goHome, setPresence, relayout, applyLook, spotName, setProps, centreOf, get drive() { return drive; }, get here() { return level === 'on'; }, get spot() { return st.spot; }, get scale() { return st.scale; }, get hidden() { return st.hidden; }, box: () => figRect(cur) }));
  applyLook();
  return a;
}

/** Make the stage match the cast: add new puppets, drop removed ones, refresh colours. */
function syncActors() {
  for (const [id, a] of actors) if (!comp.cast.includes(a.cast)) { a.puppet.stop(); a.wrap.remove(); actors.delete(id); }
  for (const c of comp.cast) {
    let a = actors.get(c.id);
    if (a && (a.cast !== c || a.kind !== kindId(c))) { a.puppet.stop(); a.wrap.remove(); actors.delete(c.id); a = null; }
    if (!a) { a = makeActor(c); actors.set(c.id, a); layoutActors(); a.goHome(); }
    a.cast = c; a.applyLook();
  }
  if (artShown) showArt(artShown); // puppets take their place in the layers
}
function layoutActors() {
  const SW = stageEl.clientWidth, SH = stageEl.clientHeight;
  if (!SW || !SH) return;
  const h = SH * 0.92;
  for (const a of actors.values()) {
    const w = h * a.vb.width / a.vb.height;
    Object.assign(a.wrap.style, { width: w + 'px', height: h + 'px', left: (SW - w) / 2 + 'px', top: (SH - h) / 2 + 'px' });
    a.relayout();
  }
}
new ResizeObserver(() => layoutActors()).observe(stageEl);

function resetLook(a) {
  a.puppet.resetRig();
  a.puppet.setExpression('neutral');
  a.puppet.setEyes('auto');
  a.puppet.lookAt(null);
  a.puppet.holdMouth(null);
}
/**
 * Where a puppet starts in the scene it is in: the lane's own place and size where it has them (lane.x, lane.y: where the middle of
 * the figure is, as fractions of the stage; or lane.spot, one of the nine; lane.scale), else the cast member's home.
 */
const laneOver = (lane) => {
  if (!lane) return null;
  const o = {}, kp = sampleKeys('pos', lane.anim?.pos, 0), ks = sampleKeys('scale', lane.anim?.scale, 0); // (keyframed: where the keys put it at the start)
  if (ks) o.scale = Math.abs(ks); else if (lane.scale) o.scale = Math.abs(+lane.scale); // (its size; a negative scale flips it, see scaleAt)
  if (kp) o.pos = kp; else if (Number.isFinite(lane.x) && Number.isFinite(lane.y)) o.pos = { x: lane.x, y: lane.y }; else if (lane.spot) o.spot = lane.spot;
  return Object.keys(o).length ? o : null;
};

/** { spot, scale, hidden } this puppet starts the scene it is in with (spot: a name, or { x, y }). */
function homeOf(a) {
  const h = a.cast.home || {}, o = a.over || {};
  return { spot: o.pos || a.spotName(o.spot ?? h.spot) || 'center', scale: o.scale ?? h.scale ?? 1, hidden: !!h.hidden };
}
const sameSpot = (p, q) => (typeof p === 'object' && typeof q === 'object' ? Math.abs(p.x - q.x) < 0.002 && Math.abs(p.y - q.y) < 0.002 : p === q);
/**
 * Tell the puppets what the scene gives them (lane overrides). In the editor, a puppet whose place is overridden (or was, in the
 * scene before) is put there; a show with no overrides is left exactly as it was.
 */
function syncOver(sc, { place = false } = {}) {
  for (const a of actors.values()) {
    const o = laneOver(laneOf(sc, a.cast.id));
    a.over = o;
    if (place && !running && (o || a.overOn)) a.goHome(); // (a.overOn: it was put where a lane said, so it has to be put back)
  }
}
/** Everyone home, neutral and still. animate: puppets that aren't home fade there. */
function resetStage({ animate = false } = {}) {
  for (const a of actors.values()) {
    if (!animate) a.puppet.stop();
    resetLook(a);
    const h = homeOf(a);
    const atHome = sameSpot(a.spot, h.spot) && Math.abs(a.scale - h.scale) < 0.01 && a.hidden === !!h.hidden;
    if (!animate) a.goHome();
    else if (!atHome) trackEffect(h.hidden ? a.vanish('fade') : a.moveTo(h.spot, 'fade', { scale: h.scale }));
  }
  if (!animate) applyPresence();
}

/** A cloud of smoke puffs round a figure (r: { cx, cy, w, h } in px, in the host's coordinates). Returns its animations and how long they last (ms). */
function smokeCloud(host, r, random) {
  const fw = r.w, fh = r.h, rand = (lo, hi) => lo + random() * (hi - lo), anims = [];
  const size = Math.min(Math.max(fw, fh * 0.75), Math.max(fh * 1.4, Math.sqrt(fw * fh))); // (a wide, short thing, a title say, gets smaller puffs along it)
  let longest = 0;
  for (let i = 0; i < 22; i++) {
    const puff = document.createElement('span');
    const d = rand(0.32, 0.55) * size;
    const px = r.cx + rand(-0.45, 0.45) * fw, py = r.cy + rand(-0.2, 0.5) * fh;
    Object.assign(puff.style, { width: d + 'px', height: d + 'px', left: px - d / 2 + 'px', top: py - d / 2 + 'px' });
    host.appendChild(puff);
    const dur = rand(900, 1400), delay = rand(0, 180), rise = rand(0.35, 0.7) * Math.max(fh, size * 0.8), drift = rand(-0.2, 0.2) * fw;
    longest = Math.max(longest, dur + delay);
    anims.push(puff.animate([
      { transform: 'translate(0,0) scale(.15)', opacity: 0 },
      { transform: `translate(${drift * 0.3}px, ${-rise * 0.2}px) scale(1)`, opacity: 0.95, offset: 0.22 },
      { transform: `translate(${drift}px, ${-rise}px) scale(1.45)`, opacity: 0 },
    ], { duration: dur, delay, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' }));
  }
  return { anims, longest };
}
/** Twinkling stars over and round a figure, for ms (and a little after): they swirl in, flash and fade. Returns their animations. */
function sparkleBurst(host, r, ms, random) {
  const rand = (lo, hi) => lo + random() * (hi - lo), anims = [], size = Math.max(10, Math.min(r.w, r.h) * 0.16), colours = ['#fff6c2', '#ffd76a', '#ffffff', '#c9f0ff', '#ffc2f0'];
  for (let i = 0; i < 34; i++) {
    const star = document.createElement('span');
    const d = rand(0.35, 1) * size, ang = rand(0, Math.PI * 2), rad = rand(0.15, 0.62);
    const ex = r.cx + Math.cos(ang) * rad * r.w, ey = r.cy + Math.sin(ang) * rad * r.h; // where it twinkles
    Object.assign(star.style, { width: d + 'px', height: d + 'px', left: ex - d / 2 + 'px', top: ey - d / 2 + 'px', color: colours[i % colours.length] });
    star.textContent = '✦';
    star.style.fontSize = d + 'px';
    host.appendChild(star);
    const delay = rand(0, ms * 0.55), dur = rand(ms * 0.35, ms * 0.6) + 250, swirl = rand(-0.25, 0.25) * r.w, spin = rand(-180, 180);
    anims.push(star.animate([
      { transform: `translate(${swirl}px, ${rand(0.05, 0.2) * r.h}px) scale(0) rotate(0deg)`, opacity: 0 },
      { transform: `translate(${swirl * 0.3}px, 0) scale(1.25) rotate(${spin * 0.5}deg)`, opacity: 1, offset: 0.35 },
      { transform: `translate(0, ${-rand(0.03, 0.12) * r.h}px) scale(0) rotate(${spin}deg)`, opacity: 0 },
    ], { duration: dur, delay, easing: 'ease-out', fill: 'both' }));
  }
  return { anims };
}
/** Speed lines across the stage at a figure's height, for a zip: side -1 is the left, 1 the right; going in, they rush towards the figure's place. */
function speedLines(host, r, ms, side, dir, random) {
  const rand = (lo, hi) => lo + random() * (hi - lo), anims = [], W = stageEl.clientWidth || 1000, go = dir === 'in' ? -side : side; // (the way they travel)
  for (let i = 0; i < 16; i++) {
    const ln = document.createElement('span'), lw = rand(0.12, 0.35) * W, y = r.cy + rand(-0.45, 0.45) * r.h;
    Object.assign(ln.style, { width: lw + 'px', height: Math.max(1.5, rand(1, 3.5) * (W / 1000)) + 'px', top: y + 'px', left: (go > 0 ? -lw : W) + 'px' });
    host.appendChild(ln);
    const delay = dir === 'in' ? rand(0, ms * 0.5) : rand(ms * 0.25, ms * 0.7), dur = rand(220, 420);
    anims.push(ln.animate([{ transform: 'translateX(0)', opacity: 0 }, { opacity: 0.9, offset: 0.25 }, { transform: `translateX(${go * (W + lw)}px)`, opacity: 0 }],
      { duration: dur, delay, easing: 'linear', fill: 'both' }));
  }
  return { anims };
}
/** A transporter beam column with rising sparkles over a figure, lasting ms. Returns its animations. */
function beamColumn(host, r, ms, random) {
  const el = document.createElement('div');
  el.className = 'beam';
  const bw = r.w * 0.95, bh = r.h * 1.12, rand = (lo, hi) => lo + random() * (hi - lo);
  Object.assign(el.style, { left: r.cx - bw / 2 + 'px', top: r.cy - bh / 2 + 'px', width: bw + 'px', height: bh + 'px' });
  el.innerHTML = '<div class="beam-col"></div><div class="beam-scan"></div>';
  host.appendChild(el);
  const anims = [
    el.animate([{ opacity: 0, transform: 'scaleX(.15)' }, { opacity: 1, transform: 'scaleX(1)', offset: 0.2 }, { opacity: 1, transform: 'scaleX(1)', offset: 0.75 }, { opacity: 0, transform: 'scaleX(.3)' }],
      { duration: ms, easing: 'ease-in-out', fill: 'both' }),
    el.querySelector('.beam-scan').animate([{ backgroundPosition: '0 0' }, { backgroundPosition: `0 ${-bh}px` }], { duration: ms, easing: 'linear' }),
  ];
  const k = Math.max(0.6, bh / 1.12 / (stageEl.clientHeight * 0.85 || 1));
  for (let i = 0; i < 110; i++) {
    const sp = document.createElement('span');
    const d = rand(2, 5) * k;
    Object.assign(sp.style, { width: d + 'px', height: d + 'px', left: rand(0.08, 0.92) * bw + 'px', top: rand(0.05, 0.98) * bh + 'px' });
    el.appendChild(sp);
    const dur = rand(350, 750), delay = rand(0.1, 0.8) * ms - dur / 2;
    anims.push(sp.animate([{ opacity: 0, transform: 'translateY(0) scale(.4)' }, { opacity: 1, transform: `translateY(${-rand(6, 24)}px) scale(1.3)`, offset: 0.4 }, { opacity: 0, transform: `translateY(${-rand(26, 50)}px) scale(.5)` }],
      { duration: dur, delay: Math.max(0, delay), easing: 'ease-out', fill: 'both' }));
  }
  return { anims };
}
/** A random number source that gives the same numbers for the same seed, so a layer's smoke looks the same every time it is scrubbed or played. */
function seeded(str) {
  let h = 2166136261;
  for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = (h + 0x6d2b79f5) | 0; let x = Math.imul(h ^ (h >>> 15), 1 | h); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
/** Where a layer is drawn on the stage now: { cx, cy, w, h } in stage px, or null. */
function layerRect(L) {
  if (L.kind === 'puppet') { const a = actors.get(L.cast.id); return a && a.here ? a.box() : null; }
  const el = artEls.get(L.art.id);
  if (!el || el.hidden) return null;
  const S = stageEl.getBoundingClientRect(), b = el.getBoundingClientRect(), k = stageEl.clientWidth / (S.width || 1);
  return b.width ? { cx: (b.left + b.width / 2 - S.left) * k, cy: (b.top + b.height / 2 - S.top) * k, w: b.width * k, h: b.height * k } : null;
}
/**
 * The smoke and beams of the transitions playing at time t in a scene, drawn on the stage. They are paused animations set to the moment, so the
 * editor scrubs through them; while a scene plays the beam's sound starts with it. Pass no scene to clear them.
 */
const transFx = new Map(); // layer + which transition → { sig, host, anims }
function drawTransFx(sc, t = 0) {
  const want = new Set();
  for (const L of sc ? sceneLayers(sc) : []) {
    const tr = L.item.trans;
    if (!tr) continue;
    for (const dir of ['in', 'out']) {
      const x = tr[dir];
      if (!x || !['smoke', 'beam', 'sparkle', 'zip-left', 'zip-right'].includes(x.type)) continue;
      const zip = x.type.startsWith('zip');
      const start = dir === 'in' ? rawIn(L.item) : (transEnd(L.item, sc) ?? NaN) - x.dur;
      const at = t - start, len = x.type === 'smoke' ? 1.7 : x.type === 'sparkle' ? x.dur + 0.6 : zip ? x.dur + 0.35 : x.dur + 0.9;
      if (!(at >= 0 && at < len)) continue;
      const r = layerRect(L);
      if (!r) continue;
      const key = L.key + dir, sig = [x.type, x.dur, start, ...(zip ? [r.cy, r.h] : [r.cx, r.cy, r.w, r.h]).map((v) => Math.round(v / 3))].join(); // (a zip's figure moves: its lines keep to its height)
      want.add(key);
      let o = transFx.get(key);
      if (o && o.sig !== sig) { o.host.remove(); o = null; }
      if (!o) {
        const host = document.createElement('div');
        host.className = 'trans-fx' + (x.type === 'smoke' ? ' smoke' : x.type === 'sparkle' ? ' sparkle' : zip ? ' zip' : '');
        stageEl.appendChild(host);
        const made = x.type === 'smoke' ? smokeCloud(host, r, seeded(key + start)) : x.type === 'sparkle' ? sparkleBurst(host, r, x.dur * 1000, seeded(key + start))
          : zip ? speedLines(host, r, x.dur * 1000, x.type === 'zip-left' ? -1 : 1, dir, seeded(key + start)) : beamColumn(host, r, x.dur * 1000, seeded(key + start));
        made.anims.forEach((an) => an.pause());
        o = { sig, host, anims: made.anims };
        transFx.set(key, o);
        if (x.type === 'beam' && (running || tl.previewing) && at < 0.2) beamSound(x.dur * 1000, dir);
      }
      for (const an of o.anims) an.currentTime = at * 1000;
    }
  }
  for (const [k, o] of transFx) if (!want.has(k)) { o.host.remove(); transFx.delete(k); }
}

/** A saved scene transition checked. */
function cleanSceneTrans(sc) {
  const x = sc.transition;
  if (!x || !SCENE_TRANS_DUR[x.type]) { delete sc.transition; return; }
  sc.transition = { type: x.type, dur: roundTo(clampR(+x.dur > 0 ? +x.dur : SCENE_TRANS_DUR[x.type], [0.1, 10]), 2), ...(transHasDir(x.type) ? { dir: SCENE_DIRS.some(([d]) => d === x.dir) ? x.dir : 'right' } : {}) };
}
/** A still copy of what the stage shows now (or black), to lay over the stage while a transition plays. Canvases and video frames are copied as pictures. */
function stageSnapshot(black = false) {
  const g = document.createElement('div');
  g.className = 'scene-ghost';
  g.style.background = black ? '#000' : getComputedStyle(stageEl).backgroundColor;
  if (black) return g;
  const c = actorsEl.cloneNode(true);
  c.removeAttribute('id');
  const src = actorsEl.querySelectorAll('canvas, video'), dst = c.querySelectorAll('canvas, video');
  src.forEach((v, i) => {
    const d = dst[i];
    try {
      if (v.tagName === 'CANVAS') { d.getContext('2d').drawImage(v, 0, 0); return; }
      const cv = document.createElement('canvas');
      cv.width = v.videoWidth || 2; cv.height = v.videoHeight || 2;
      cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
      cv.className = d.className; cv.style.cssText = d.style.cssText;
      d.replaceWith(cv);
    } catch { /* (a frame that can't be copied is left blank) */ }
  });
  g.appendChild(c);
  return g;
}
let sceneTransEnd = null; // finishes the transition playing now at once
function endSceneTrans() { sceneTransEnd?.(); }
/** Play a scene transition: ghost (from stageSnapshot) is the old scene, already on the stage; the new scene is on the stage under it. Resolves when it is over. */
function playSceneTrans(tr, ghost) {
  endSceneTrans();
  const ms = tr.dur * 1000, ease = 'cubic-bezier(.45,.05,.35,1)', N = actorsEl, type = tr.type, dir = tr.dir || 'right';
  const off = { right: '100%, 0', left: '-100%, 0', bottom: '0, 100%', top: '0, -100%' }[dir], away = { right: '-100%, 0', left: '100%, 0', bottom: '0, -100%', top: '0, 100%' }[dir];
  const below = ['wipe', 'split', 'cover', 'shape', 'clock', 'ink'].includes(type); // the new scene comes in over the old
  if (!stageEl.contains(ghost)) stageEl.appendChild(ghost);
  ghost.classList.toggle('below', below);
  if (below || ['push', 'zoom', 'whip'].includes(type)) N.style.background = getComputedStyle(stageEl).backgroundColor; // (so the old scene doesn't show through the new one's gaps)
  const anims = [], opt = { duration: ms, easing: ease, fill: 'both' }, extra = [];
  let raf = 0;
  if (type === 'fade') anims.push(ghost.animate([{ opacity: 1 }, { opacity: 0 }], { ...opt, easing: 'ease-in-out' }));
  else if (type === 'black') {
    const blk = Object.assign(document.createElement('div'), { className: 'scene-ghost' });
    blk.style.background = '#000';
    stageEl.appendChild(blk); extra.push(blk);
    anims.push(blk.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }], { ...opt, easing: 'ease-in-out' }),
      ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], opt));
  } else if (type === 'push') anims.push(ghost.animate([{ transform: 'none' }, { transform: `translate(${away})` }], opt), N.animate([{ transform: `translate(${off})` }, { transform: 'none' }], opt));
  else if (type === 'reveal') anims.push(ghost.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${away})`, opacity: 0.6 }], opt));
  else if (type === 'cover') anims.push(N.animate([{ transform: `translate(${off})` }, { transform: 'none' }], opt));
  else if (type === 'wipe') {
    const from = { right: 'inset(0 0 0 100%)', left: 'inset(0 100% 0 0)', bottom: 'inset(100% 0 0 0)', top: 'inset(0 0 100% 0)' }[dir];
    anims.push(N.animate([{ clipPath: from }, { clipPath: 'inset(0 0 0 0)' }], { ...opt, easing: 'ease-in-out' }));
  } else if (type === 'split') anims.push(N.animate([{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0% 0 0%)' }], opt));
  else if (type === 'shape') anims.push(N.animate([{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(75% at 50% 50%)' }], { ...opt, easing: 'ease-in' }));
  else if (type === 'zoom') anims.push(ghost.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.35)', opacity: 0 }], opt), N.animate([{ transform: 'scale(.85)' }, { transform: 'none' }], opt));
  else if (type === 'whip') {
    const b = Math.max(8, stageEl.clientWidth * 0.04).toFixed(0), wopt = { ...opt, easing: 'cubic-bezier(.75,0,.25,1)' };
    anims.push(ghost.animate([{ transform: 'none', filter: 'blur(0)' }, { transform: `translate(${away})`, filter: `blur(${b}px)` }], wopt),
      N.animate([{ transform: `translate(${off})`, filter: `blur(${b}px)` }, { transform: 'none', filter: 'blur(0)' }], wopt));
  } else if (type === 'page') { // the old scene, as a page, turns over its left edge, shading as it goes
    const shade = Object.assign(document.createElement('div'), { className: 'scene-ghost' });
    shade.style.background = 'linear-gradient(90deg, rgba(0,0,0,.05), rgba(0,0,0,.55))';
    ghost.appendChild(shade);
    ghost.style.transformOrigin = 'left center'; ghost.style.backfaceVisibility = 'hidden';
    anims.push(ghost.animate([{ transform: 'perspective(2200px) rotateY(0deg)' }, { transform: 'perspective(2200px) rotateY(-100deg)' }], { ...opt, easing: 'cubic-bezier(.5,0,.6,1)' }),
      shade.animate([{ opacity: 0 }, { opacity: 1 }], opt),
      N.animate([{ filter: 'brightness(.55)' }, { filter: 'brightness(1)' }], opt));
  }
  return new Promise((done) => {
    const finish = () => {
      if (sceneTransEnd !== finish) return;
      sceneTransEnd = null; cancelAnimationFrame(raf);
      anims.forEach((an) => an.cancel());
      ghost.remove(); extra.forEach((x) => x.remove());
      N.style.background = ''; N.style.maskImage = N.style.webkitMaskImage = ''; N.style.filter = '';
      done();
    };
    sceneTransEnd = finish;
    if (type === 'bars') { // horizontal bars of the old scene drop out in a random order
      const n = 28, order = [...Array(n).keys()], rand = seeded('bars' + performance.now());
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      const t0 = performance.now();
      const step = () => {
        const u = (performance.now() - t0) / ms;
        if (u >= 1) { finish(); return; }
        const W = stageEl.clientWidth, H = stageEl.clientHeight, gone = new Set(order.slice(0, Math.floor(u * n)));
        let d = '';
        for (let i = 0; i < n; i++) if (!gone.has(i)) d += `M0 ${(i * H) / n}H${W}V${((i + 1) * H) / n + 0.5}H0Z`;
        ghost.style.clipPath = d ? `path('${d}')` : 'inset(50%)';
        raf = requestAnimationFrame(step);
      };
      step();
    } else if (['clock', 'ink', 'glitch'].includes(type)) { // drawn frame by frame: a mask on the new scene, or the old one broken up
      const t0 = performance.now(), rand = seeded(type + Math.round(t0)), W = stageEl.clientWidth, H = stageEl.clientHeight, diag = Math.hypot(W, H);
      const blots = type === 'ink' ? Array.from({ length: 9 }, (_, i) => ({ x: i ? rand() * W : W / 2, y: i ? rand() * H : H / 2, at: i ? rand() * 0.5 : 0, span: i ? 0.45 : 0.98, r: (i ? 0.12 + rand() * 0.2 : 0.62) * diag,
        drops: Array.from({ length: 5 }, () => ({ a: rand() * Math.PI * 2, d: 0.6 + rand() * 0.7, s: 0.05 + rand() * 0.08 })) })) : [];
      const setMask = (m) => { N.style.maskImage = N.style.webkitMaskImage = m; };
      const step = () => {
        const u = (performance.now() - t0) / ms;
        if (u >= 1) { finish(); return; }
        if (type === 'clock') { const d = (EASES.inout(u) * 360).toFixed(2); setMask(`conic-gradient(from 0deg at 50% 50%, #000 ${d}deg, transparent ${d}deg)`); }
        else if (type === 'ink') {
          const g = [];
          for (const b of blots) {
            const e = EASES.inout(ramp(u, b.at, b.at + b.span)), R = b.r * e;
            if (R < 1) continue;
            g.push(`radial-gradient(circle at ${b.x.toFixed(0)}px ${b.y.toFixed(0)}px, #000 ${R.toFixed(1)}px, transparent ${(R + 2).toFixed(1)}px)`);
            for (const dp of b.drops) { const rr = dp.s * b.r * e; g.push(`radial-gradient(circle at ${(b.x + Math.cos(dp.a) * dp.d * R).toFixed(0)}px ${(b.y + Math.sin(dp.a) * dp.d * R).toFixed(0)}px, #000 ${rr.toFixed(1)}px, transparent ${(rr + 1.5).toFixed(1)}px)`); }
          }
          setMask(g.length ? g.join(', ') : 'linear-gradient(transparent, transparent)');
        } else { // glitch: the old scene jumps, splits into bands and shifts colour, more and more of it gone
          const fr = Math.floor(u * 30), gone = EASES.in(Math.min(1, u / 0.8)), j = (s) => jumpy(fr / 30, s);
          if ((j(9) + 1) / 2 < gone || u > 0.8) { ghost.style.opacity = '0'; } else {
            let d = '';
            for (let i = 0; i < 12; i++) if ((jumpy(fr / 30 + i, 5) + 1) / 2 > gone * 0.8) { const y0 = (i * H) / 12; d += `M${(j(i) * 0.06 * W).toFixed(0)} ${y0}h${W}v${H / 12 + 0.5}h${-W}Z`; }
            Object.assign(ghost.style, { opacity: '1', clipPath: d ? `path('${d}')` : 'inset(50%)', transform: `translateX(${(j(2) * 0.04 * W).toFixed(1)}px)`, filter: `hue-rotate(${(j(3) * 160).toFixed(0)}deg) saturate(1.8)` });
          }
          N.style.filter = u < 0.85 && (j(4) + 1) / 2 > 0.7 ? `hue-rotate(${(j(6) * 90).toFixed(0)}deg) contrast(1.4)` : '';
        }
        raf = requestAnimationFrame(step);
      };
      step();
    } else Promise.all(anims.map((an) => an.finished)).then(finish, finish);
  });
}

/** Transporter sound, made on the fly: a pulsing, rising shimmer, an upward noise swish and sparkle pings. */
function beamSound(ms, dir) {
  try {
    const ctx = ac(), t0 = ctx.currentTime + 0.02, dur = ms / 1000, end = t0 + dur;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t0);
    out.gain.linearRampToValueAtTime(0.16, t0 + 0.25);
    out.gain.setValueAtTime(0.16, end - 0.45);
    out.gain.linearRampToValueAtTime(0, end);
    const trem = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
    trem.gain.value = 0.6; lfo.frequency.value = 21; depth.gain.value = 0.4;
    lfo.connect(depth).connect(trem.gain);
    trem.connect(out).connect(ctx.destination);
    const rise = dir === 'in' ? 1.08 : 1.04, nodes = [lfo];
    [[880, 0.22], [1318.5, 0.16], [1760, 0.11], [2637, 0.07], [3520, 0.04]].forEach(([f, g], i) => {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(f * rise, end);
      o.detune.value = i % 2 ? 6 : -6; og.gain.value = g;
      o.connect(og).connect(trem); nodes.push(o);
    });
    const len = Math.ceil(ctx.sampleRate * (dur + 0.2)), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), ng = ctx.createGain();
    noise.buffer = buf; bp.type = 'bandpass'; bp.Q.value = 6;
    bp.frequency.setValueAtTime(1200, t0); bp.frequency.exponentialRampToValueAtTime(5200, end);
    ng.gain.value = 0.3;
    noise.connect(bp).connect(ng).connect(out); nodes.push(noise);
    for (let i = 0; i < 16; i++) {
      const at = t0 + 0.15 + Math.random() * (dur - 0.4), o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 3000 + Math.random() * 3500;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.05, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
      o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.14);
    }
    for (const n of nodes) { n.start(t0); n.stop(end + 0.05); }
  } catch (e) { console.warn('[stage] no transporter sound:', e.message); }
}

// ============================================ playing scenes and the show ============================================
let runToken = 0;          // bumps when everything stops
let sceneTok = { alive: false };  // the scene playing now: { alive, done, t0 (performance.now at its start), sleepers, sc, end }
let running = null;        // { present, index } while a run is going
const artLive = new Map(); // art id → shown? while scenes play ([show …] / [hide …]); empty in the editor
const mimeMode = () => $('#mime-mode').checked;

/** A lane's text in parts: what the puppet says and does, and [after Name] waits in between. */
function splitAfter(text) {
  const parts = [];
  let last = 0;
  for (const m of String(text).matchAll(/\[after[ :]+([\w.-]+)\s*\]\s*/gi)) {
    if (text.slice(last, m.index).trim()) parts.push({ text: text.slice(last, m.index), start: last });
    parts.push({ after: m[1] });
    last = m.index + m[0].length;
  }
  if (String(text).slice(last).trim()) parts.push({ text: String(text).slice(last), start: last });
  return parts;
}
function speakAs(actor, text, opts = {}) {
  const v = actor.cast.voice || {};
  if (mimeMode()) return actor.puppet.mime(text, { rate: v.rate ?? 1, ...opts });
  // ElevenLabs; if it isn't set up or fails, the puppet acts the line out silently
  return actor.puppet.speakElevenLabs(text, { voice: v.elevenVoice || undefined, model: v.model || undefined, rate: v.rate ?? 1, ...opts });
}
/** Sleep until `t` seconds into the scene: true when it gets there, false when the scene was stopped (or is over) first.
 *  While the clock is held at a click stop, sleepers for later times wait for it to go on (holdScene / releaseScene). */
function sleepUntil(tok, t) {
  if (!tok.alive || tok.done) return Promise.resolve(false);
  if (tok.now() >= t - 1e-6) return Promise.resolve(true);
  return new Promise((res) => {
    let h = 0;
    const finish = (v) => { clearTimeout(h); tok.sleepers.delete(wake); tok.held.delete(check); res(v); };
    const wake = () => finish(false);
    const check = () => {
      h = 0;
      if (!tok.alive || tok.done) return finish(false);
      if (tok.now() >= t - 1e-6) return finish(true);
      if (tok.frozen != null) { tok.held.add(check); return; } // (held: releaseScene checks again)
      h = setTimeout(check, Math.max(4, (t - tok.now()) * 1000));
    };
    tok.sleepers.add(wake);
    check();
  });
}
/** Hold the scene's clock at `t` (a click stop): keyframes, art coming and going and clips timed after it wait; what is playing finishes. */
function holdScene(tok, t) { tok.frozen = t; tok.holds++; }
/** The clock goes on from where it was held. */
function releaseScene(tok) {
  if (tok.frozen == null) return;
  tok.t0 = performance.now() - tok.frozen * 1000;
  tok.frozen = null;
  for (const f of [...tok.held]) { tok.held.delete(f); f(); }
}
// a scene held at a click stop: what lets it go on. { key: '' (a click, or → / Space / Enter / PageDown) or one key, go }
let stopWaiter = null, stopLeft = 0; // stopLeft: when the last stop was let go (a double click doesn't skip the scene too)
/** Wait at a click stop: true when the click (or key) comes, false when the scene is stopped first. */
function waitAtStop(tok, stop) {
  return new Promise((res) => {
    const wake = () => { if (stopWaiter?.tok === tok) stopWaiter = null; tok.sleepers.delete(wake); res(false); };
    tok.sleepers.add(wake);
    stopWaiter = { tok, key: stop.key || '', go: () => { stopWaiter = null; stopLeft = performance.now(); tok.sleepers.delete(wake); res(true); } };
  });
}
const stopHint = (key) => (key ? `press ${keyLabel(key)} to go on` : 'click or → to go on');
const keyLabel = (k) => (k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k);
/** A puppet comes on stage (from the timeline, or when the scene starts and it isn't there): home, neutral, fading in (or as its In transition brings it). */
function enterPuppet(a, show, lane, cut = false) { // cut: no fade (a scene transition brings it in)
  resetLook(a);
  a.setPresence('off');
  a.goHome({ show });
  a.setPresence('on', cut || lane?.trans?.in ? 0 : 400);
}
/**
 * Play one scene: its timeline. Each puppet's lane starts at its `in` (the puppet comes on) and is cut at its `out`;
 * art comes and goes at its in / out. [after Name] waits for that puppet's next stop: the end of what it is doing (it
 * reaches an [after …] of its own, or the end of its lane). If it has finished already, no wait. With a run time the
 * scene ends exactly then; on Auto, once everything has finished (and not before the last in / out).
 * Resolves true when the scene finished by itself, false when stopped or skipped.
 */
async function playScene(sc, { intro = null } = {}) { // intro: a scene transition playing; the scene waits at its start until it is over
  const tok = (sceneTok = { alive: true, done: false, t0: performance.now() + (intro ? 1e9 : 0), sleepers: new Set(), held: new Set(), frozen: null, holds: 0, sc, ahead: 0, early: 0, // ahead: click stops not reached yet; early: clicks that came before them
    now: () => (tok.frozen != null ? tok.frozen : Math.max(0, (performance.now() - tok.t0) / 1000)) });
  unfollowAll();
  const fixed = sc.duration > 0 ? +sc.duration : 0;
  const upto = (t) => sleepUntil(tok, t);
  const laneList = (sc.lanes || []).filter((l) => actors.get(l.who));
  const ctls = new Map(laneList.map((l) => [l, { cut: false }]));
  let measured = false;
  // the properties: at the start each puppet gets its (keyframed or static) rotation and opacity, and from then on the scene's clock drives whatever is keyframed
  const lays = sceneLayers(sc);
  for (const a of actors.values()) { const L = lays.find((x) => x.key === 'p:' + a.cast.id); a.setProps(L ? puppetProps(L, 0) : {}); applyHabits(a, L?.item); }
  const frame = (t) => {
    for (const L of lays) {
      if (!moves(L.item) && !growsIn(L.art)) continue;
      if (L.kind === 'puppet') { actors.get(L.cast.id)?.setProps(puppetProps(L, t)); continue; }
      const el = artEls.get(L.art.id);
      if (!el) continue;
      const v = artAt(L.art, t), pv = el._prev, g = pv && t < GLIDE ? EASES.inout(t / GLIDE) : 1; // the first moments glide in from where it was (as art that doesn't animate does)
      el.style.transition = 'opacity .4s ease'; // (the frames move it, not a CSS transition)
      placeArt(el, L.art, t, g < 1 ? { ...v, x: pv.x + (v.x - pv.x) * g, y: pv.y + (v.y - pv.y) * g, w: pv.w + (v.w - pv.w) * g, rot: pv.rot + (v.rot - pv.rot) * g } : v);
    }
    drawTransFx(sc, t);
    drawStageEvents(sc, t);
  };
  const animated = lays.some((L) => moves(L.item) || growsIn(L.art)) || sceneEvents(sc).length > 0 || hasLookTimes(sc) || hasLookAnim(sc);
  const tick = () => { if (!tok.alive || tok.done) return; frame(fixed ? Math.min(tok.now(), fixed) : tok.now()); requestAnimationFrame(tick); };
  if (animated) requestAnimationFrame(tick);
  // who is on stage when it starts: no lane, gone; in at 0, stays as it is if it is there, or comes on; in later, gone until then
  for (const a of actors.values()) {
    const lane = laneOf(sc, a.cast.id), seen = a.here && !a.hidden;
    if (!lane || spanIn(lane) > 0) a.setPresence('off', seen && !intro ? 400 : 0);
    else if (!seen) enterPuppet(a, false, lane, !!intro || rawIn(lane) < 0); // (in before 0: it is already there, no fade)
    else if (a.over && !(sameSpot(a.spot, homeOf(a).spot) && Math.abs(a.scale - homeOf(a).scale) < 0.01)) a.moveTo(homeOf(a).spot, intro ? 'instant' : 'walk', { scale: homeOf(a).scale }); // already on stage: it goes to the place this scene gives it (after a transition, it is there already)
  }
  if (intro) { await intro; if (!tok.alive) return false; tok.t0 = performance.now(); } // (the clock starts once the scene is in)
  // click stops: at each the clock holds until a click or key (like a click in a PowerPoint slide)
  const stops = sceneStops(sc).filter((x) => !fixed || x.t < fixed);
  tok.ahead = stops.filter((x) => !x.key).length;
  (async () => {
    for (const st of stops) {
      if (!(await upto(st.t))) return;
      if (!st.key) tok.ahead--;
      if (!st.key && tok.early > 0) { tok.early--; continue; } // clicked for it before it came: the scene doesn't stop here
      holdScene(tok, st.t);
      const hud = $('#hud-wait');
      hud.textContent = stopHint(st.key); hud.hidden = false; markStop(st.id);
      const ok = await waitAtStop(tok, st);
      hud.hidden = true; markStop(null);
      if (!ok || !tok.alive) return;
      releaseScene(tok);
    }
  })();
  // art that comes and goes
  const cutAt = (x) => (x.out > 0 && (!fixed || x.out < fixed) ? +x.out : Infinity);
  for (const p of sc.art || []) {
    if (spanIn(p) > 0 && (!fixed || p.in < fixed)) upto(spanIn(p)).then((ok) => ok && setArtLive(p, true));
    if (cutAt(p) < Infinity) upto(cutAt(p)).then((ok) => ok && setArtLive(p, false));
  }
  /** One puppet's clips, each at its time while the puppet is in the scene: one line at a time (the next one cuts off a line still talking),
   *  actions alongside. A clip that plays all the way through is measured, so its length on the timeline is the real one. */
  async function runClips(lane, ctl) {
    const a = actors.get(lane.who), dead = () => !tok.alive || ctl.cut;
    const from = spanIn(lane), to = lane.out > 0 ? +lane.out : Infinity;
    const clips = (lane.clips || []).filter((c) => c.text.trim() && c.t >= from - 1e-6 && c.t < to && (!fixed || c.t < fixed));
    let line = null; // the line being spoken
    const measure = (c, began, holds) => { if (tok.holds !== holds) return; c.len = +(tok.now() - began).toFixed(1); c.lenH = clipHash(c); measured = true; }; // (not across a click stop: the clock stood still)
    await Promise.all(clips.map(async (c) => {
      if (!(await upto(c.t)) || dead()) return;
      const text = c.text.replace(/\[after[ :]+[\w.-]+\s*\]\s*/gi, ''), began = tok.now(), holds = tok.holds; // ([after …] means nothing on a timeline)
      if (c.kind === 'act') { if ((await a.puppet.act(text)) && !dead()) measure(c, began, holds); return; }
      const me = (line = {});
      // highlight the word or action being performed, when the Script panel shows this clip
      const off = a.puppet.on('cue', (cue) => { const x = laneEds.find((e) => e.clip === c); if (line === me && tok.alive && x && x.ed.value === c.text) x.ed.follow(cue); });
      try { await speakAs(a, text, { keepActions: true, ...(c.voice ? { voice: c.voice } : {}) }); } finally { off(); }
      if (line === me && !dead()) { line = null; measure(c, began, holds); }
    }));
    if (!dead()) await a.puppet.actionsDone();
  }
  async function driveLane(lane) {
    const a = actors.get(lane.who), ctl = ctls.get(lane);
    try {
      if (spanIn(lane) > 0) { if (!(await upto(spanIn(lane)))) return; enterPuppet(a, true, lane); }
      const out = cutAt(lane);
      if (out < Infinity) upto(out).then((ok) => { if (!ok) return; ctl.cut = true; a.puppet.stop(); a.setPresence('off', lane.trans?.out ? 0 : 350); });
      await runClips(lane, ctl);
    } finally { ctl.done = true; }
  }
  try {
    const results = Promise.all(laneList.map(driveLane));
    if (fixed) {
      if (!(await upto(fixed))) return false;
      for (const [l, ctl] of ctls) if (!ctl.done) { ctl.cut = true; actors.get(l.who).puppet.stop(); } // still talking or acting: that's the end
      tok.end = tok.now(); tok.done = true; [...tok.sleepers].forEach((f) => f());
      await results;
      return true;
    }
    await results;
    if (!tok.alive) return false;
    // never before the last time anything comes or goes
    const last = Math.max(0, ...laneList.flatMap((l) => [spanIn(l), l.out > 0 ? +l.out : 0]), ...(sc.art || []).flatMap((p) => [spanIn(p), p.out > 0 ? +p.out : 0]));
    if (!(await upto(Math.max(last, settleEnd(sc))))) return false;
    // let moves and effects started by its last actions finish (at most a few seconds)
    await Promise.race([Promise.allSettled([...effects]), wait(4000)]);
    return tok.alive;
  } finally {
    tok.end ??= tok.now();
    tok.done = true; [...tok.sleepers].forEach((f) => f());
    if (animated && tok.alive) frame(fixed ? Math.min(tok.end, fixed) : tok.end); // the last moment
    if (measured) { save(); if (sc === scene) renderTimeline(); }
  }
}
function stopScene() { liveEvents.length = 0; drawStageEvents(null); stopWaiter = null; markStop(null); sceneTok.alive = false; sceneTok.sleepers?.forEach((f) => f()); sceneTok.sleepers?.clear(); unfollowAll(); for (const a of actors.values()) a.puppet.stop(); }

// user input while a run is going: next / prev
let inputWaiter = null;
const nextInput = () => new Promise((r) => { inputWaiter = r; });
function sendInput(dir) {
  if (dir === 'next' && stopWaiter && sceneTok === stopWaiter.tok) { if (!stopWaiter.key) stopWaiter.go(); return; } // at a click stop (one waiting for its key ignores the rest)
  if (dir === 'next' && performance.now() - stopLeft < 500) return; // (the second click of a double click that let a stop go)
  if (dir === 'next' && sceneTok.alive && !sceneTok.done && sceneTok.early < sceneTok.ahead) { sceneTok.early++; return; } // a click before the next click stop came: it lets that stop go, not the whole scene
  const w = inputWaiter; inputWaiter = null; w?.(dir);
}

function stopAll() {
  runToken++;
  endSceneTrans();
  stopScene();
  sendInput('stop');
  audio.stopAll(0.4);
  running = null;
  document.body.classList.remove('running');
  if (artLive.size) { artLive.clear(); if (artShown) showArt(artShown); }
  applyPresence();
  $('#hud-wait').hidden = true;
  $('#show-end').hidden = true;
  markPlaying(-1);
}

/** Play scenes from `start` to the end, moving on by each scene's trigger (or a click / arrow key). */
/** loop (with only): the scene plays again from its start each time it ends, until it is stopped. */
async function run(start, { present = false, only = false, loop = false } = {}) {
  stopAll();
  const token = ++runToken;
  running = { present, index: start, loop: only && loop };
  document.body.classList.add('running');
  if (!tl.raf) tl.raf = requestAnimationFrame(tlTick);
  if (!only) { syncOver(comp.scenes[start]); resetStage(); }
  let i = start, last = null; // last: the scene on the stage before (a transition comes in from it; presenting, the first comes in from black)
  for (;;) {
  while (token === runToken && i >= 0 && i < comp.scenes.length) {
    const sc = comp.scenes[i];
    running.index = i;
    endSceneTrans();
    const tr = sceneTrans(sc), ghost = tr && sc !== last && (last || present) ? stageSnapshot(!last) : null; // (a still of the scene before, taken before anything changes)
    if (ghost) stageEl.appendChild(ghost);
    last = sc;
    if (!present && scene !== sc) selectScene(sc); // the editor follows the run
    showArt(sc, ghost ? { live: true, jump: true } : { fade: 400, live: true });
    markPlaying(i);
    $('#hud-pos').textContent = `${i + 1} / ${comp.scenes.length}`;
    audio.enter(i);
    const input = nextInput(), began = performance.now();
    let begin = null;
    const played = playScene(sc, { intro: ghost ? new Promise((r) => { begin = r; }) : null });
    if (ghost) playSceneTrans(tr, ghost).then(begin);
    const how = await Promise.race([played.then((ok) => (ok ? 'done' : 'stopped')), input]);
    if (token !== runToken) return;
    if (running.loop && (how === 'done' || how === 'stopped')) { // once more, from the start (a scene with nothing in it doesn't spin)
      stopScene();
      if (performance.now() - began < 300) { await wait(300); if (token !== runToken) return; }
      continue;
    }
    let go = how;
    if (how === 'done') {
      if (only) break;
      const t = sc.trigger || { type: 'click' };
      if (t.type === 'auto') go = 'next';
      else if (t.type === 'delay') go = await Promise.race([wait(Math.max(0, +t.delay || 0) * 1000).then(() => 'next'), input]);
      else { $('#hud-wait').textContent = 'click or → for the next scene'; $('#hud-wait').hidden = false; go = await input; $('#hud-wait').hidden = true; }
      if (token !== runToken) return;
    } else if (how === 'stopped') { // stopped from inside (another puppet took over the line, …): treat as skipped
      if (only) break;
      go = 'next';
    } else stopScene();
    if (go === 'stop') return;
    if (only) break;
    i = go === 'prev' ? Math.max(0, i - 1) : i + 1;
  }
  if (token !== runToken) return;
  audio.stopAll(only ? 0.8 : 2);
  markPlaying(-1);
  if (present) {
    $('#show-end').hidden = false;
    const r = await nextInput();
    if (token !== runToken || r === 'stop') return;
    $('#show-end').hidden = true;
    if (r === 'prev' && comp.scenes.length) { i = comp.scenes.length - 1; continue; } // back from the end screen to the last scene
    exitPresent();
    return;
  }
  break;
  }
  running = null;
  document.body.classList.remove('running');
  artLive.clear();
  if (artShown) showArt(artShown);
}

// presenting: the stage full screen (or filling the window if the browser won't go full screen)
async function present(from = 0) {
  if (!comp.scenes.length) return;
  editorFlush();
  document.body.classList.add('presenting');
  // some embedded browsers never answer a full-screen request: after a moment, fill the window instead
  const fs = stageFrame.requestFullscreen ? stageFrame.requestFullscreen({ navigationUI: 'hide' }).then(() => true, () => false) : Promise.resolve(false);
  const ok = await Promise.race([fs, wait(700).then(() => false)]);
  if (!document.body.classList.contains('presenting')) return; // Esc while waiting
  if (!ok && !document.fullscreenElement) document.body.classList.add('fake-fullscreen');
  layoutActors();
  run(from, { present: true });
}
function exitPresent() {
  if (!document.body.classList.contains('presenting')) return;
  stopAll();
  document.body.classList.remove('presenting', 'fake-fullscreen');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  showArt(scene);
  requestAnimationFrame(layoutActors);
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) exitPresent(); });

const typing = (e) => e.target.closest?.('input, textarea, select, [contenteditable="true"]');
/** Space plays (on a loop) or stops the selected scene while the Timeline panel is the one last clicked. */
let inTimeline = false;
document.addEventListener('pointerdown', (e) => { inTimeline = !!e.target.closest?.('[data-panel="timeline"]'); }, true);
const timelineSpace = (e) => e.key === ' ' && inTimeline && !typing(e) && !e.metaKey && !e.ctrlKey && !e.altKey;
document.addEventListener('keydown', (e) => {
  if (e.key === 'F5') { e.preventDefault(); present(e.shiftKey ? sceneIndex() : 0); return; }
  if (e.key === 'Escape' && document.body.classList.contains('presenting')) { e.preventDefault(); exitPresent(); return; }
  if (!running) return;
  if (e.key === 'Escape') { e.preventDefault(); running.present ? exitPresent() : stopAll(); return; }
  if (!running.present && typing(e)) return;
  if (!running.present && timelineSpace(e)) { e.preventDefault(); e.stopImmediatePropagation(); stopAll(); return; } // (the editor's keys, below, would start it again)
  if (stopWaiter?.key && sceneTok === stopWaiter.tok && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === stopWaiter.key) { e.preventDefault(); stopWaiter.go(); return; } // the key a click stop waits for
  if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(e.key)) { e.preventDefault(); sendInput('next'); }
  else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(e.key)) { e.preventDefault(); sendInput('prev'); }
});
stageFrame.addEventListener('click', () => { if (running && !running.only) sendInput('next'); });
stageFrame.addEventListener('contextmenu', (e) => { if (running?.present) { e.preventDefault(); sendInput('prev'); } });

// ---- audio tracks ----------------------------------------------------------------------------------------------
const audio = (() => {
  const live = new Map(); // track id → { el, gain, t }
  const spent = new Set(); // tracks that don't loop and have played to the end of their sound: not again until the show stops
  const sceneAt = (id) => comp.scenes.findIndex((s) => s.id === id);
  function span(t) {
    let a = sceneAt(t.from), b = sceneAt(t.to);
    if (a < 0) a = 0;
    if (b < 0) b = comp.scenes.length - 1;
    return a <= b ? [a, b] : [b, a];
  }
  function start(t, from = 0) { // from: seconds into its sound
    const f = soundFiles.find((x) => x.file === t.file);
    if (!f) { console.warn(`[audio] "${t.name}": its sound file is gone`); return; }
    const ctx = ac();
    const el = new Audio(f.url);
    el.loop = !!t.loop;
    const g = ctx.createGain();
    g.gain.value = 0;
    ctx.createMediaElementSource(el).connect(g).connect(ctx.destination);
    if (from > 0.05) { // (a start before its first scene's: it is that far in already)
      const seek = () => { const d = el.duration; el.currentTime = Number.isFinite(d) && d > 0 ? (el.loop ? from % d : Math.min(from, d)) : from; };
      if (el.readyState >= 1) seek(); else el.addEventListener('loadedmetadata', seek, { once: true });
    }
    el.play().catch((e) => console.warn('[audio]', e.message));
    const L = { el, g, t, level: 1 };
    live.set(t.id, L);
    ramp(L, Math.max(0.05, +t.fadeIn || 0));
    el.onended = () => { if (live.get(t.id) === L) { live.delete(t.id); spent.add(t.id); } };
  }
  function ramp(L, secs) {
    const ctx = ac(), now = ctx.currentTime, to = Math.max(0, Math.min(1, L.t.volume ?? 0.6)) * L.level;
    L.g.gain.cancelScheduledValues(now);
    L.g.gain.setValueAtTime(L.g.gain.value, now);
    L.g.gain.linearRampToValueAtTime(to, now + secs);
  }
  function stop(id, fade) {
    const L = live.get(id);
    if (!L) return;
    live.delete(id);
    const ctx = ac(), now = ctx.currentTime;
    L.g.gain.cancelScheduledValues(now);
    L.g.gain.setValueAtTime(L.g.gain.value, now);
    L.g.gain.linearRampToValueAtTime(0, now + Math.max(0.05, fade));
    setTimeout(() => { L.el.pause(); L.el.removeAttribute('src'); L.el.load(); }, Math.max(0.05, fade) * 1000 + 80);
  }
  /** Should track t be playing at `time` seconds into scene i? It starts `start` s into its first scene and stops `end` s into its last
   *  (no end: when that scene is over). */
  function want(t, i, time) {
    const [a, b] = span(t);
    if (i < a || i > b) return false;
    if (i === a && time < (+t.start || 0)) return false;
    return !(i === b && +t.end > 0 && time >= +t.end);
  }
  /** Start the tracks that should be playing now, fade out the ones that should not. */
  function sync(i, time) {
    for (const t of comp.tracks) {
      const on = want(t, i, time) && !spent.has(t.id);
      if (on && !live.has(t.id)) start(t, i === span(t)[0] && +t.start < 0 ? time - +t.start : 0);
      else if (!on && live.has(t.id)) stop(t.id, +t.fadeOut || 1.5);
    }
    for (const id of [...live.keys()]) if (!comp.tracks.some((t) => t.id === id)) stop(id, 0.3);
  }
  /** Scene i is starting (its clock at 0); the tick below follows its clock from there. */
  function enter(i) { sync(i, 0); }
  function stopAll(fade = 0.5) { spent.clear(); for (const id of [...live.keys()]) stop(id, live.get(id).t.fadeOut ? Math.min(fade, +live.get(id).t.fadeOut) : fade); }
  /** A track's settings changed while it plays. */
  function update(t) { const L = live.get(t.id); if (L) { L.t = t; L.el.loop = !!t.loop; ramp(L, 0.2); } }
  // dip tracks under dialogue
  let speaking = false;
  setInterval(() => {
    if (running && sceneTok.alive && sceneTok.sc === comp.scenes[running.index]) sync(running.index, sceneTok.now()); // a track's start / end inside a scene
    const now = [...actors.values()].some((a) => a.puppet._speaking) && !mimeMode();
    if (now === speaking) return;
    speaking = now;
    for (const L of live.values()) { L.level = speaking && L.t.duck !== false ? 0.3 : 1; ramp(L, speaking ? 0.25 : 0.8); }
  }, 100);
  return { enter, stopAll, update, span, live };
})();

// ============================================ the builder ============================================
// ---- scene editor: a timeline (the scene explorer, one bar per layer) and the details of the selected layer ----
let scene = null;
const sceneIndex = () => Math.max(0, comp.scenes.indexOf(scene));
const castOf = (id) => comp.cast.find((c) => c.id === id);
let laneEds = [];   // the script editor on screen, the selected puppet's: { lane, ed, el, dispose }
let activeLane = null;
const unfollowAll = () => laneEds.forEach((x) => x.ed.unfollow());
const palette = createActionPalette($('#palette'), {
  catalog: ACTION,
  groups: ACTION.paletteGroups,
  spots: STAGE_SPOTS,
  spotIcons: SPOT_ARROWS,
  initial: settings.palette || { tab: 'gesture' },
  onState: (st) => remember('palette', { tab: st.tab, spot: st.spot }),
  onInsert: (raw) => { // into the clip being edited; with none, a new action clip at the playhead
    const x = activeLane || laneEds[0], L = tl.sel && scene ? layerOf(scene, tl.sel) : null;
    if (x?.clip) { if (!canEdit(L)) return; x.ed.focus(); x.ed.insertTag(raw); return; }
    if (L?.kind === 'puppet') addClip(L, 'act', tl.t, raw);
  },
  onPreview: (raw) => { // try it on the selected puppet, on the preview; nothing is saved
    const a = tl.sel?.startsWith('p:') ? actors.get(tl.sel.slice(2)) : null;
    if (!a) return;
    if (sceneTok?.alive && !sceneTok.done) { toast('Stop the scene to preview an action.'); return; }
    a.puppet.act(raw);
  },
});
let loadingScene = false, cardT = 0;
function editorFlush() {
  let changed = false;
  for (const x of laneEds) if (x.clip && x.clip.text !== x.ed.value) { x.clip.text = x.ed.value; changed = true; }
  if (changed) save();
}
function setActiveLane(x) {
  activeLane = x;
  laneEds.forEach((o) => o.el.classList.toggle('active', o === x));
}

// timeline state: t = the playhead the editor shows, now = scene time while a scene plays, pps = pixels per second (0: fit)
const tl = { t: 0, sel: null, clip: null, fit: 0, pps: +settings.tlZoom || 0, cur: { end: 5, view: 8, pps: 40 }, raf: 0, open: new Set(), keys: new Map(), multi: new Set(), anchor: null }; // multi: the layers selected when there are several (then sel is null); anchor: where a Shift-click selects from; open: layers unfolded to their properties; keys: the selected keyframes (key → { L, prop }); clip: the selected clip of the selected puppet
const TL_NAME_W = 262, TL_ROW = 28, TL_PROP = 24, TL_CLIP = 26, TL_RULER = 26;
/** The time the stage and the readouts show: the playhead, or the clock of the scene that plays. */
const playT = () => (running ? tl.live ?? 0 : tl.t);
const r1 = (v) => Math.round(v * 10) / 10;
const grab = (el, e) => { try { el.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ } }; // pointer events follow the pointer out of the element
const fmtT = (t) => { const d = Math.round(Math.max(0, t) * 10); return `${Math.floor(d / 600)}:${((d % 600) / 10).toFixed(1).padStart(4, '0')}`; };
const laneOf = (sc, castId) => sc?.lanes?.find((l) => l.who === castId);
const spanIn = (x) => Math.max(0, +x.in || 0);
/** Its in as set: below 0 when it starts before the scene does (the part before 0 is cut off, so it is already partway through). */
const rawIn = (x) => +x.in || 0;
const spanOut = (x, end) => (x.out > 0 ? Math.min(+x.out, end) : end);
/** Clips that play: something in them, while the puppet is in the scene (from its in, before its out). */
const clipPlays = (l, c) => !!c.text.trim() && c.t >= spanIn(l) - 1e-6 && !(l.out > 0 && c.t >= +l.out);
/** When a puppet's last clip ends, from the clips' lengths. */
function laneEnd(l) {
  let t = spanIn(l);
  for (const c of l.clips || []) if (clipPlays(l, c)) t = Math.max(t, c.t + clipSecs(c)[0]);
  return t;
}
/** The length of a scene on Auto: the latest thing that comes or goes, or the end of the longest script. */
function autoLen(sc) {
  let t = 0;
  for (const l of sc.lanes || []) if (castOf(l.who)) t = Math.max(t, spanIn(l), +l.out || 0, l.out > 0 ? 0 : laneEnd(l));
  for (const p of sc.art || []) t = Math.max(t, spanIn(p), +p.out || 0);
  return r1(t);
}
/** When everything in a scene that plays out by itself has finished: In transitions, a chart growing in, the last keyframe. An Auto scene
 *  waits for these, or it would end (and its frames stop) at once when nothing is said, leaving a chart flat and a text mid-entrance. */
function settleEnd(sc) {
  let t = 0;
  const items = [...(sc.lanes || []).filter((l) => castOf(l.who)), ...(sc.art || [])];
  for (const x of items) {
    if (x.off) continue;
    if (x.trans?.in?.dur > 0) t = Math.max(t, spanIn(x) + +x.trans.in.dur);
    for (const ks of Object.values(x.anim || {})) for (const k of ks || []) if (k.t > t) t = +k.t;
    if (growsIn(x)) t = Math.max(t, spanIn(x) + (x.build ?? 1.5));
  }
  return Math.max(t, eventsEnd(sc), lookTimesEnd(sc), lookAnimEnd(sc));
}
const runLen = (sc) => (sc.duration > 0 ? +sc.duration : Math.max(5, autoLen(sc)));

const layerOf = (sc, key) => sceneLayers(sc).find((x) => x.key === key) || null;
/** Locked layers (item.locked, saved on the lane or the piece of art) can be selected, scrubbed and played, but nothing in the editor changes them. Every path that
 *  changes a layer asks canEdit first (and the controls are disabled in a .locked fieldset, so a new one can't forget). */
const isLocked = (L) => !!L?.item?.locked;
const canEdit = (L) => !running && !!L && !L.item.locked;
const EYE_ON = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z"/><circle cx="8" cy="8" r="2"/></svg>', EYE_OFF = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" opacity=".35"/><path d="M2 2l12 12"/></svg>';
/** A layer's visibility switch (like After Effects' eye): off, it isn't drawn at all, in the editor or the show (item.off). Its keyframes, its place in
 *  the stack and its lines are kept; a puppet that is switched off still speaks. */
function toggleOff(L) {
  if (!L || running) return;
  if (L.item.off) delete L.item.off; else L.item.off = true;
  save(); showArt(scene); renderTimeline(); drawArtSel();
}
/** A layer's right-click menu (its row in the timeline, or the layer on the stage). at: the element to show it by. */
function layerMenu(L, at) {
  if (!L || running) return;
  const art = L.kind === 'art' ? L.art : null, svg = art && /\.svg$/i.test(art.file || '');
  menuAt(at, [
    { note: layerName(L) },
    { label: L.item.off ? 'Show layer' : 'Hide layer', run: () => toggleOff(L) },
    { label: L.item.locked ? 'Unlock' : 'Lock', run: () => toggleLock(L) },
    ...(art && ['path', 'vector'].includes(art.type) ? [{ label: 'Edit points', run: () => editPoints(art.id) }] : []),
    ...(svg ? [null, { label: 'Create shapes from vector layer', run: () => shapesFromVector(art.id) }] : []),
    null,
    { label: 'Take out of this scene', danger: true, run: () => removeLayer(L) },
  ]);
}
/** A menu at the pointer: a stand-in element to place it by. */
function menuAtPointer(e, open) {
  const pin = Object.assign(document.createElement('span'), { style: `position:fixed;left:${e.clientX}px;top:${e.clientY}px;width:1px;height:1px;` });
  document.body.appendChild(pin);
  open(pin);
  setTimeout(() => pin.remove(), 0);
}
/** Switched-off puppets of a scene aren't drawn (art does it in artLook). */
function applyOff(sc) { for (const a of actors.values()) a.wrap.classList.toggle('layer-off', !!laneOf(sc, a.cast.id)?.off); }
function toggleLock(L) {
  if (!L || running) return;
  if (L.item.locked) delete L.item.locked; else { L.item.locked = true; for (const [k, o] of tl.keys) if (o.L.item === L.item) tl.keys.delete(k); }
  save(); renderTimeline(); renderDetail(); drawArtSel();
}
/** Lock or unlock every layer of the scene. */
function lockAll(on) {
  if (!scene || running) return;
  for (const L of sceneLayers(scene)) if (on) { L.item.locked = true; } else delete L.item.locked;
  tl.keys.clear(); save(); renderTimeline(); renderDetail(); drawArtSel();
}
/** The selected scene's layers in the explorer: front first. */
const tlRows = () => sceneLayers(scene).reverse();
const tlItem = (L) => L.item;
const layerName = (L) => (L.kind === 'art' ? artName(L.art) : L.cast.name);
const puppetColour = (c) => `hsl(${25 + (c.hue || 0)} 78% 52%)`;

function renderTlHead() {
  const sc = scene, auto = !(sc?.duration > 0);
  $('#tl-duration').disabled = $('#tl-auto').disabled = !sc;
  if (document.activeElement !== $('#tl-duration')) $('#tl-duration').value = sc ? +runLen(sc).toFixed(1) : '';
  $('#tl-auto').checked = auto;
  $('#tl-duration').classList.toggle('auto', auto);
  $('#tl-zoom').value = Math.round(tl.cur.pps);
}
function updatePlayhead(t, follow = false) {
  const { pps, end } = tl.cur, x = t * pps;
  const line = $('.tl-line'), head = $('.tl-ph');
  if (line) line.style.left = x + 'px';
  if (head) head.style.left = x + 'px';
  $('#tl-timecode').textContent = `${fmtT(t)} / ${fmtT(end)}`;
  const sc = $('#tl-scroll');
  if (follow && (x + TL_NAME_W > sc.scrollLeft + sc.clientWidth - 20 || x + TL_NAME_W < sc.scrollLeft + TL_NAME_W)) sc.scrollLeft = Math.max(0, x - 60);
}
/** Redraw the whole timeline panel's grid. */
function renderTimeline() {
  const sc = scene, grid = $('#tl-grid'), scroll = $('#tl-scroll');
  const keep = { l: scroll.scrollLeft, t: scroll.scrollTop };
  grid.innerHTML = '';
  if (!sc) { tl.cur = { end: 5, view: 8, pps: 40 }; renderTlHead(); grid.innerHTML = '<p class="hint" style="margin:10px">No scene yet: add one with + Scene below.</p>'; return; }
  const end = runLen(sc), view = Math.ceil(end + Math.max(3, end * 0.15));
  const avail = Math.max(200, scroll.clientWidth - TL_NAME_W - 6);
  const pps = tl.pps || (tl.fit ||= Math.min(120, Math.max(10, avail / view))); // fitting is done once, so the scale doesn't jump while you edit
  tl.cur = { end, view, pps };
  pruneMulti();
  const rows = tlRows();
  const lines = rows.flatMap((L) => [{ L }, ...(L.kind === 'puppet' && tl.open.has(L.key) ? CLIP_ROWS.map((clip) => ({ L, clip })) : []), ...(tl.open.has(L.key) ? rowProps(L).map((prop) => ({ L, prop })) : [])]); // every row of the grid: a layer, then when it is unfolded a puppet's dialog and actions, and its properties
  const el = (cls, parent = grid, tag = 'div') => { const e = document.createElement(tag); e.className = cls; parent.appendChild(e); return e; };
  const tracks = sceneTracks(sc), body = Math.max(lines.length, 1); // the show's audio tracks that play under this scene: rows under the layers
  const looks = scenesLooks(sc).flatMap(([g, label]) => [{ g, label }, ...(tl.open.has('look:' + g) ? stageFxProps(g).map((k) => ({ g, k })) : [])]); // its stage looks: a row each (unfolded: a row for each setting), between the layers and the audio
  grid.style.gridTemplateColumns = `${TL_NAME_W}px ${Math.ceil(view * pps)}px`;
  grid.style.gridTemplateRows = `${TL_RULER}px ${lines.length ? lines.map((l) => (l.prop ? TL_PROP : l.clip ? TL_CLIP : TL_ROW) + 'px').join(' ') : TL_ROW + 'px'}${looks.map((x) => ` ${x.k ? TL_PROP : TL_ROW}px`).join('')}${tracks.map(() => ` ${TL_ROW}px`).join('')}`;
  // the ruler: ticks at a step that suits the zoom, m:ss labels, the end of the run (drag it), the playhead's handle
  const corner = el('tl-corner');
  corner.textContent = rows.length ? `${rows.length} layer${rows.length === 1 ? '' : 's'}, front to back` : '';
  corner.title = 'Click ▸ on a layer to unfold its properties (position, scale, rotation, opacity) and animate them with keyframes';
  const ruler = el('tl-ruler');
  ruler.title = 'Click or drag to move the playhead';
  const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  const major = STEPS.find((s) => s * pps >= 64) || 600, minor = [5, 4, 2].map((n) => major / n).find((s) => s * pps >= 9);
  const tickCss = [`rgba(60, 30, 0, .22) 0 1px, transparent 1px ${major * pps}px`];
  if (minor) tickCss.push(`rgba(60, 30, 0, .07) 0 1px, transparent 1px ${minor * pps}px`);
  for (let k = 0; k * major <= view + 1e-6; k++) {
    const t = k * major;
    if (k && (view - t) * pps < 36) break; // a label this close to the end would stick out past the grid and make it scroll
    const tick = el('tl-tick', ruler);
    tick.style.left = t * pps + 'px';
    tick.textContent = major < 1 ? t.toFixed(1) + 's' : `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
  }
  const endMark = el('tl-end', ruler);
  endMark.style.left = end * pps + 'px';
  endMark.title = sc.duration > 0 ? 'Run time: drag to change' : 'The scene is on Auto: it ends when its scripts finish. Drag to set a run time.';
  el('tl-ph', ruler).style.left = tl.t * pps + 'px';
  endMark.addEventListener('pointerdown', (e) => endDrag(e, endMark));
  for (const st of sceneStops(sc)) {
    const m = el('tl-stop' + (st.key ? ' keyed' : ''), ruler);
    m.dataset.stop = st.id;
    m.style.left = st.t * pps + 'px';
    m.textContent = st.key ? keyLabel(st.key) : '';
    m.title = `Click stop at ${fmtT(st.t)}: the scene holds here until ${st.key ? `${keyLabel(st.key)} is pressed` : 'a click (or →, Space, Enter)'}. Drag to move it; click it for choices.`;
    m.addEventListener('pointerdown', (e) => stopDrag(e, m, st));
  }
  for (const ev of sceneEvents(sc)) { // stage events: a band on the ruler from when each starts to when it is over
    const d = STAGE_EVENTS[ev.type], m = el('tl-ev tl-ev-' + ev.type, ruler);
    m.dataset.ev = ev.id;
    Object.assign(m.style, { left: ev.t * pps + 'px', width: Math.max(16, ev.dur * pps) + 'px' });
    m.textContent = d.icon;
    m.title = `${d.label} at ${fmtT(ev.t)} for ${ev.dur}s: ${d.help}. Drag to move it; click it to change it or see it.`;
    m.addEventListener('pointerdown', (e) => evDrag(e, m, ev));
  }
  ruler.addEventListener('pointerdown', (e) => { if (e.target === ruler || e.target.classList.contains('tl-tick')) scrub(e, ruler); });
  ruler.addEventListener('dblclick', (e) => { if (e.target === ruler || e.target.classList.contains('tl-tick')) addStop(timeAtX(e, ruler)); });
  // one row per layer: the explorer cell, and the bar in the time area
  if (!rows.length) {
    const nm = el('tl-name tl-empty'), tr = el('tl-track');
    nm.textContent = 'Nothing here yet'; nm.style.gridArea = '2 / 1';
    tr.textContent = 'Drag puppets and art here from Assets'; tr.style.gridArea = '2 / 2';
  }
  lines.forEach(({ L, prop, clip }, i) => {
    const sel = isPicked(L.key) ? ' sel' : '', art = L.kind === 'art', item = L.item;
    if (clip) { // a puppet's dialog or actions: its clips on the time grid
      const nm = el('tl-name tl-prop tl-clipname' + sel + (item.locked ? ' locked' : '')), tr = el(`tl-track tl-ctrack ${clip}` + sel + (item.locked ? ' locked' : ''));
      nm.style.gridArea = `${i + 2} / 1`; tr.style.gridArea = `${i + 2} / 2`;
      nm.dataset.key = tr.dataset.key = L.key; tr.dataset.clip = clip;
      nm.innerHTML = `<span class="tl-cliplabel">${clip === 'say' ? '💬 Dialog' : '✋ Actions'}</span><button class="tl-addclip" title="${clip === 'say' ? 'A new line' : 'New actions'} at the playhead">+</button>`;
      $('.tl-addclip', nm).onclick = (e) => { e.stopPropagation(); addClip(L, clip, tl.t); };
      nm.onclick = (e) => { if (!e.target.closest('button')) { selectLayer(L.key); selectClip(null); } };
      tr.title = clip === 'say' ? `Double-click to add a line for ${L.cast.name} at that time` : `Double-click to add actions for ${L.cast.name} at that time, or drop an action here from the Actions panel`;
      tr.style.backgroundImage = tickCss.map((g) => `repeating-linear-gradient(90deg, ${g})`).join(', ');
      tr.addEventListener('pointerdown', (e) => { if (e.target === tr && e.button === 0) { selectLayer(L.key); selectClip(null); } });
      tr.addEventListener('dblclick', (e) => { if (e.target === tr) addClip(L, clip, timeAtX(e, tr)); });
      clipDropZone(tr, L);
      drawClips(tr, L, clip);
      return;
    }
    if (prop) { // one of the layer's properties: the stopwatch, its value at the playhead and its keyframes
      const nm = el('tl-name tl-prop' + sel + (item.locked ? ' locked' : '')), tr = el('tl-track tl-ptrack' + sel + (item.locked ? ' locked' : ''));
      nm.style.gridArea = `${i + 2} / 1`; tr.style.gridArea = `${i + 2} / 2`;
      nm.dataset.key = tr.dataset.key = L.key; tr.dataset.prop = prop;
      nm.append(...propControl(L, prop));
      tr.style.backgroundImage = tickCss.map((g) => `repeating-linear-gradient(90deg, ${g})`).join(', ');
      tr.addEventListener('pointerdown', (e) => marquee(e, tr, L)); // drag across the rows to select keyframes; a click selects the layer
      drawKeys(tr, L, prop);
      return;
    }
    const nm = el('tl-name' + sel + (item.locked ? ' locked' : '') + (item.off ? ' off' : ''));
    nm.style.gridArea = `${i + 2} / 1`;
    nm.dataset.key = L.key; nm.draggable = !item.locked;
    nm.title = art ? 'Click to select; click the name again (or double-click it) to rename it. Drag to change what is in front of what.' : 'Click to select. Drag to change what is in front of what. (A puppet goes by the name its lines use.)';
    nm.innerHTML = `<button class="tl-twirl" title="${L.kind === 'puppet' ? 'Show or hide its Dialog and Actions rows and its properties (position, scale, rotation, opacity) and their keyframes' : 'Show or hide its properties and their keyframes'}">${tl.open.has(L.key) ? '▾' : '▸'}</button><span class="tl-grab">⠿</span><button class="tl-eye" title="Show / hide this layer (not drawn in the editor or the show while it is off)">${item.off ? EYE_OFF : EYE_ON}</button><button class="tl-lock" title="Lock / unlock this layer (L)">${item.locked ? '🔒' : '🔓'}</button><span class="tl-thumb"></span><span class="tl-label"></span><i class="tl-hasanim" title="Has keyframes" ${hasAnim(item) ? '' : 'hidden'}>◆</i><button class="tl-x" title="Take it out of this scene">✕</button>`;
    $('.tl-twirl', nm).onclick = (e) => { e.stopPropagation(); if (tl.open.has(L.key)) tl.open.delete(L.key); else tl.open.add(L.key); renderTimeline(); };
    $('.tl-lock', nm).onclick = (e) => { e.stopPropagation(); if (tl.multi.has(L.key)) lockMany(multiLayers(), !L.item.locked); else toggleLock(L); }; // (on one of several selected: all of them)
    $('.tl-eye', nm).onclick = (e) => { e.stopPropagation(); if (tl.multi.has(L.key)) hideMany(multiLayers(), !L.item.off); else toggleOff(L); };
    const thumb = $('.tl-thumb', nm);
    if (art && L.art.type === 'text') { thumb.innerHTML = '<b class="tl-T">T</b>'; thumb.firstChild.style.color = colour(L.art.color, '#333'); }
    else if (art && L.art.type === 'chart') thumb.innerHTML = '<b class="tl-T">📊</b>';
    else if (art && L.art.type === 'shape') thumb.innerHTML = shapeSvg({ ...L.art, strokeW: Math.max(4, L.art.strokeW || 0) });
    else if (art && L.art.type === 'vector') thumb.innerHTML = vectorSvg({ ...L.art, trimStart: 0, trimEnd: 100 }, { hit: false, thumb: true });
    else if (art && L.art.type === 'path') thumb.innerHTML = pathSvg({ ...L.art, trimStart: 0, trimEnd: 100, arrowS: '', arrowE: '', dash: null }, { sw: 7, hit: false });
    else if (art) { const f = artFile(L.art.file); if (f?.kind === 'video') thumb.textContent = '▶'; else { thumb.innerHTML = '<img alt="">'; if (f) thumb.firstChild.src = f.url; } }
    else thumb.replaceChildren(puppetThumb(L.cast));
    $('.tl-label', nm).textContent = layerName(L);
    if (art && !madeKind(L.art) && !artFile(L.art.file)) $('.tl-label', nm).insertAdjacentHTML('beforeend', ' <small>(file deleted)</small>');
    else if (art && L.art.hidden) $('.tl-label', nm).insertAdjacentHTML('beforeend', ' <small>starts hidden</small>');
    else if (!art && L.cast?.home?.hidden) $('.tl-label', nm).insertAdjacentHTML('beforeend', ' <small>starts off stage</small>');
    nm.onclick = (e) => {
      if (e.target.closest('.tl-x, .tl-twirl, .tl-lock, .tl-eye, .tl-rename')) return;
      if (e.shiftKey || e.metaKey || e.ctrlKey) { pickLayer(e, L.key); return; } // Shift: a range, ⌘/Ctrl: one more or one less
      if (art && e.target.closest('.tl-label') && tl.sel === L.key && e.detail === 1) { renameLayer(L, nm); return; } // (the name of the layer already selected)
      selectLayer(L.key);
    };
    if (art) nm.ondblclick = (e) => { if (e.target.closest('.tl-label')) renameLayer(L, nm); };
    nm.oncontextmenu = (e) => { e.preventDefault(); if (tl.multi.has(L.key)) { menuAtPointer(e, (pin) => multiMenu(pin)); return; } if (tl.sel !== L.key) selectLayer(L.key); menuAtPointer(e, (pin) => layerMenu(L, pin)); };
    $('.tl-x', nm).onclick = (e) => { e.stopPropagation(); removeLayer(L); };
    const tr = el('tl-track' + sel + (item.locked ? ' locked' : ''));
    tr.style.gridArea = `${i + 2} / 2`;
    tr.dataset.key = L.key;
    tr.style.backgroundImage = tickCss.map((g) => `repeating-linear-gradient(90deg, ${g})`).join(', ');
    tr.addEventListener('pointerdown', (e) => layerMarquee(e, tr, L)); // a click selects the layer; a drag selects the layers whose bars it touches
    drawBar(tr, L, item);
  });
  looks.forEach((x, i) => (x.k ? drawLookPropRow(el, x.g, x.k, body + i + 2, tickCss) : drawLookRow(el, x.g, x.label, body + i + 2, tickCss)));
  tracks.forEach((t, k) => drawTrackRow(el, t, body + looks.length + k + 2, tickCss));
  refreshKeySel();
  const over = el('tl-over'); // the part after the end of the run, and the playhead's line
  over.style.gridRow = `2 / ${body + looks.length + tracks.length + 2}`;
  el('tl-shade', over).style.left = end * pps + 'px';
  el('tl-line', over).style.left = tl.t * pps + 'px';
  for (const st of sceneStops(sc)) { const ln = el('tl-stopline', over); ln.dataset.stop = st.id; ln.style.left = st.t * pps + 'px'; }
  renderTlHead();
  updatePlayhead(running ? tl.live ?? 0 : tl.t);
  scroll.scrollLeft = keep.l; scroll.scrollTop = keep.t;
}
/** One layer's bar: where it is in the scene. */
function drawBar(tr, L, item) {
  const { end, pps } = tl.cur, a = rawIn(item), b = Math.max(a, item.out > 0 ? +item.out : end); // (as set: past either end of the scene, the track cuts it off)
  const bar = document.createElement('div');
  bar.className = 'tl-bar ' + L.kind + (isPicked(L.key) ? ' sel' : '') + (a < 0 ? ' cut-l' : '') + (b > end + 1e-6 ? ' cut-r' : '');
  bar.dataset.key = L.key;
  bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
  if (L.kind === 'puppet') bar.style.setProperty('--bar', puppetColour(L.cast));
  bar.innerHTML = '<i class="tl-grip l"></i><span class="tl-bar-label"></span><i class="tl-grip r"></i>';
  $('.tl-bar-label', bar).textContent = layerName(L);
  let tip = `${layerName(L)}: in at ${a < 0 ? `${fmtT(-a)} before the start (cut off)` : fmtT(a)}, ${item.out > 0 ? `out at ${fmtT(b)}${b > end + 1e-6 ? ' (after the end: cut off)' : ''}` : 'until the end'}`;
  for (const dir of ['in', 'out']) { // its transitions, as ramps at the ends
    const x = item.trans?.[dir], e = dir === 'out' ? transEnd(item, scene) : a;
    if (!x || e == null) continue;
    const r = document.createElement('i');
    r.className = 'tl-trans ' + dir;
    r.style.width = Math.min(b - a, x.dur) * pps + 'px';
    bar.appendChild(r);
    tip += `\n${dir === 'in' ? 'In' : 'Out'}: ${TRANSITIONS.find(([k]) => k === x.type)[1]}, ${x.dur} s`;
  }
  bar.title = tip;
  bar.addEventListener('pointerdown', (e) => barDrag(e, bar, L, item));
  if (L.kind === 'puppet' && !tl.open.has(L.key)) for (const c of item.clips || []) { // folded: a tick on the bar for each line and each action, so you can still see where they are
    const m = document.createElement('i');
    m.className = 'tl-bar-clip ' + c.kind;
    m.style.left = (c.t - a) * pps + 'px';
    bar.appendChild(m);
  }
  tr.appendChild(bar);
}
/** Drag a bar: the body moves it, its edges change the in or the out. Snaps to 0.1 s. It may hang off either end of the scene
 *  (in before 0, out after the end): that part is cut off. Some of it always stays inside the run, so it can be grabbed again. */
function barDrag(e, bar, L, item) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  if (e.shiftKey || e.metaKey || e.ctrlKey) { pickLayer(e, L.key); return; }
  if (tl.multi.has(L.key)) { manyBarDrag(e, bar, L); return; }
  if (tl.sel !== L.key) selectLayer(L.key);
  if (!canEdit(L)) return;
  const { end, view, pps } = tl.cur, fixed = scene.duration > 0, lim = fixed ? end : view;
  const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'move';
  const a0 = rawIn(item), b0 = Math.max(a0, item.out > 0 ? +item.out : end), x0 = e.clientX, outDefault = !(item.out > 0);
  const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  grab(bar, e);
  let changed = false;
  const move = (ev) => {
    const dx = (ev.clientX - x0) / pps;
    let a = a0, b = b0;
    if (mode === 'l') a = clampTo(r1(a0 + dx), -3600, Math.min(b0, lim) - 0.1);
    else if (mode === 'r') b = clampTo(r1(b0 + dx), Math.max(a0, 0) + 0.1, 3600);
    else { const len = b0 - a0; a = clampTo(r1(a0 + dx), 0.1 - len, lim - 0.1); b = r1(a + len); }
    if (a === rawIn(item) && b === Math.max(a, item.out > 0 ? +item.out : end)) return;
    changed = true;
    if (Math.abs(a) > 0.04) item.in = r1(a); else delete item.in;
    if (fixed ? Math.abs(b - end) < 0.04 : outDefault && Math.abs(b - b0) < 0.04) delete item.out; else item.out = r1(b);
    bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
    syncSpanFields(item);
    applyPresence();
  };
  const up = () => {
    bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
    if (changed) { save(); renderTimeline(); renderComposer(); }
  };
  bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
}
/** The stage looks that are on in scene sc: [[group, label]] ([] before the end of the file, where they are listed, has been read). */
function scenesLooks(sc) {
  return typeof stageFxReady !== 'undefined' && stageFxReady && sc?.stageFx ? STAGE_FX_GROUPS.filter(([g]) => stageFxOn(sc.stageFx, g)) : [];
}
/** A row for one of the scene's stage looks: its name, and a bar from when it starts to when it stops, with its fades as ramps at the ends. */
function drawLookRow(el, g, label, row, tickCss) {
  const nm = el('tl-name tl-look'), tr = el('tl-track tl-ltrack');
  nm.style.gridArea = `${row} / 1`; tr.style.gridArea = `${row} / 2`;
  const open = tl.open.has('look:' + g), animated = stageFxProps(g).some((k) => lookKeys(scene, k).length);
  nm.innerHTML = `<button class="tl-twirl" title="Show or hide its settings, to animate them with keyframes">${open ? '▾' : '▸'}</button><span class="tl-thumb"><b class="tl-T">☁</b></span><span class="tl-label"></span><i class="tl-hasanim" title="Has keyframes" ${animated ? '' : 'hidden'}>◆</i><button class="tl-x" title="Take this look off">✕</button>`;
  $('.tl-label', nm).textContent = label;
  $('.tl-twirl', nm).onclick = (e) => { e.stopPropagation(); if (open) tl.open.delete('look:' + g); else tl.open.add('look:' + g); renderTimeline(); };
  nm.title = `Stage look: ${label}, over the whole stage. Click for when it starts and stops, its fades and its settings. Drag its bar's ends to change when it starts and stops.`;
  nm.onclick = (e) => { if (!e.target.closest('.tl-x, .tl-twirl')) editLookTime(g); };
  $('.tl-x', nm).onclick = (e) => { e.stopPropagation(); removeLook(g); };
  tr.style.backgroundImage = tickCss.map((c) => `repeating-linear-gradient(90deg, ${c})`).join(', ');
  const { end, pps } = tl.cur, { a, b: b0, fi, fo } = lookSpan(scene, g), b = Math.max(a + 0.1, b0 ?? end), bar = document.createElement('div');
  bar.className = 'tl-bar look' + (b0 != null && b0 > end + 1e-6 ? ' cut-r' : '');
  bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
  bar.innerHTML = '<i class="tl-grip l"></i><span class="tl-bar-label"></span><i class="tl-grip r"></i>';
  $('.tl-bar-label', bar).textContent = `☁ ${label}`;
  for (const [dir, f] of [['in', fi], ['out', fo]]) if (f > 0) {
    const r = document.createElement('i');
    r.className = 'tl-trans ' + dir;
    r.style.width = Math.min(b - a, f) * pps + 'px';
    bar.appendChild(r);
  }
  bar.title = `${label}: ${a > 0 ? `starts at ${fmtT(a)}${fi > 0 ? `, fading in over ${fi} s` : ''}` : fi > 0 ? `fades in over ${fi} s from the start` : 'on from the start'}, ${b0 != null ? `stops at ${fmtT(b0)}${fo > 0 ? ` (fading out over ${fo} s before)` : ''}` : 'until the end'}.`
    + '\nDrag its ends to change when it starts and stops, its middle to move it; click it for its fades and settings.';
  bar.addEventListener('pointerdown', (e) => lookDrag(e, bar, g));
  tr.appendChild(bar);
}
/** One setting of a stage look, unfolded on the timeline: its stopwatch, its value at the playhead, ◀ ◆ ▶, and its keyframes. */
function drawLookPropRow(el, g, k, row, tickCss) {
  const d = SPROPS[k], nm = el('tl-name tl-prop tl-lookprop'), tr = el('tl-track tl-ptrack tl-lookkeys');
  nm.style.gridArea = `${row} / 1`; tr.style.gridArea = `${row} / 2`;
  nm.append(...lookPropControl(k));
  tr.style.backgroundImage = tickCss.map((c) => `repeating-linear-gradient(90deg, ${c})`).join(', ');
  tr.title = `${d.label}: double-click to put a keyframe there`;
  tr.addEventListener('dblclick', (e) => { if (e.target !== tr || running) return; const t = timeAtX(e, tr); putLookKey(k, t, lookValAt(scene, k, t)); lookAnimChanged(); });
  const { end, pps } = tl.cur, ks = lookKeys(scene, k);
  ks.forEach((a, i) => {
    const b = ks[i + 1];
    if (!b) return;
    const seg = document.createElement('i');
    seg.className = 'tl-seg' + (a.ease === 'hold' ? ' hold' : '') + (a.t >= end ? ' beyond' : '');
    seg.style.left = a.t * pps + 'px'; seg.style.width = Math.max(0, b.t - a.t) * pps + 'px';
    tr.appendChild(seg);
  });
  for (const key of ks) {
    const m = document.createElement('i');
    m.className = `tl-key e-${key.ease || 'inout'}` + (key.t > end + 1e-6 ? ' beyond' : '');
    m.style.left = key.t * pps + 'px';
    m.title = `${d.label}: ${d.type === 'color' ? key.v : `${+(+key.v).toFixed(2)}${d.unit ?? '%'}`} at ${fmtT(key.t)}, ${EASE_LABEL[key.ease || 'inout'].toLowerCase()} after it.\nDrag to move it; click to go to it; right-click for how it changes, or to delete it`;
    m.addEventListener('pointerdown', (e) => lookKeyDrag(e, m, k, key));
    m.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); lookKeyMenu(m, k, key); });
    tr.appendChild(m);
  }
}
/** A stage-look setting's controls, for its row on the timeline: ⏱ (keyframes on or off), its name, its value at the playhead (changing it with the
 *  stopwatch on sets a keyframe at the playhead), and ◀ ◆ ▶ (the keyframe before, a keyframe here or not, the keyframe after). Kept in step with the playhead. */
function lookPropControl(k) {
  const d = SPROPS[k], isCol = d.type === 'color', mk = (tag, cls, text, title = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text, title, ...(tag === 'button' ? { type: 'button' } : {}) });
  const watch = mk('button', 'pk-watch', '⏱', `Stopwatch: animate ${d.label.toLowerCase()}. On, changing it at a time sets a keyframe there; off, it is the same all through the scene`);
  const label = mk('span', 'pk-label', d.label, d.help || ''), vals = mk('span', 'pk-vals');
  const inp = Object.assign(document.createElement('input'), isCol ? { type: 'color', className: 'pk-colour', title: d.help || '' } : { type: 'number', step: d.step || 1, min: d.lim[0], max: d.lim[1], title: d.help || '' });
  vals.append(inp, mk('span', 'pk-unit', isCol ? '' : d.unit ?? '%'));
  const { nav, sync: syncNav } = lookKeyNav(k);
  const sync = () => {
    if (!scene?.stageFx) return;
    const v = lookValAt(scene, k, playT()), ks = lookKeys(scene, k);
    if (document.activeElement !== inp || isCol) inp.value = isCol ? v : +(+v).toFixed((d.step || 1) < 1 ? 2 : 0);
    inp.disabled = watch.disabled = running;
    watch.classList.toggle('on', ks.length > 0);
    syncNav();
  };
  const clampV = (x) => Math.min(d.lim[1], Math.max(d.lim[0], x));
  watch.onclick = () => toggleLookAnim(k);
  if (isCol) inp.oninput = () => setLookVal(k, inp.value);
  else {
    inp.onchange = () => { const x = parseFloat(inp.value); if (Number.isFinite(x)) setLookVal(k, clampV(x)); sync(); };
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') inp.blur();
      else if (e.key === 'Escape') { e.stopPropagation(); sync(); inp.blur(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { // (the step, ×10 with Shift; never the layer's nudge)
        e.preventDefault(); e.stopPropagation();
        const x = parseFloat(inp.value);
        if (Number.isFinite(x)) { const v = clampV(x + (e.key === 'ArrowUp' ? 1 : -1) * (d.step || 1) * (e.shiftKey ? 10 : 1)); inp.value = v; setLookVal(k, v); }
      }
    };
  }
  propViews.add({ el: watch, sync });
  sync();
  return [watch, label, vals, nav];
}
/** ◀ ◆ ▶ for stage-look setting k: go to the keyframe before, put a keyframe at the playhead (or take out the one there), go to the keyframe after.
 *  Returns { nav, sync }: sync keeps it in step with the playhead. */
function lookKeyNav(k) {
  const mk = (cls, text, title) => Object.assign(document.createElement('button'), { type: 'button', className: cls, textContent: text, title });
  const nav = Object.assign(document.createElement('span'), { className: 'pk-nav' }), prev = mk('pk-prev', '◀', 'Previous keyframe'), add = mk('pk-add', '◆', 'Add a keyframe at the playhead (with the value it has now); on a keyframe, takes it out'), next = mk('pk-next', '▶', 'Next keyframe');
  nav.append(prev, add, next);
  const sync = () => {
    if (!scene?.stageFx) return;
    const t = playT(), ks = lookKeys(scene, k);
    add.disabled = running;
    add.classList.toggle('on', ks.some((x) => Math.abs(x.t - t) < KEY_EPS));
    prev.disabled = running || !ks.some((x) => x.t < t - 0.005); next.disabled = running || !ks.some((x) => x.t > t + 0.005);
  };
  add.onclick = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!scene?.stageFx || running) return;
    const ks = lookKeys(scene, k), here = ks.find((x) => Math.abs(x.t - tl.t) < KEY_EPS);
    if (here) { scene.lookAnim[k] = ks.filter((x) => x !== here); if (!scene.lookAnim[k].length) scene.stageFx[k] = here.v; cleanLookAnim(scene); } else putLookKey(k, tl.t, lookValAt(scene, k, tl.t));
    lookAnimChanged();
  };
  const jump = (e, dir) => { e.preventDefault(); e.stopPropagation(); const t = tl.t, ks = lookKeys(scene, k), to = dir < 0 ? ks.filter((x) => x.t < t - 0.005).pop() : ks.find((x) => x.t > t + 0.005); if (to) { setPlayhead(to.t, true); syncProps(); } };
  prev.onclick = (e) => jump(e, -1); next.onclick = (e) => jump(e, 1);
  return { nav, sync };
}
/** Drag a stage-look keyframe along its row (snaps to 0.05 s); a click without a drag moves the playhead to it. */
function lookKeyDrag(e, m, k, key) {
  if (e.button !== 0 || running) return;
  e.preventDefault(); e.stopPropagation();
  const { view, pps } = tl.cur, x0 = e.clientX, t0 = key.t;
  let moved = false;
  grab(m, e);
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientX - x0) < 3) return;
    moved = true;
    const t = Math.max(0, Math.min(view, Math.round((t0 + (ev.clientX - x0) / pps) * 20) / 20));
    if (lookKeys(scene, k).some((x) => x !== key && Math.abs(x.t - t) < 0.01)) return; // (one keyframe to a moment)
    key.t = t; m.style.left = t * pps + 'px';
    scene.lookAnim[k].sort((a, b) => a.t - b.t);
    applyStageFx(scene, false, tl.t); applyPresence();
  };
  const up = () => {
    m.removeEventListener('pointermove', move); m.removeEventListener('pointerup', up); m.removeEventListener('pointercancel', up);
    if (moved) lookAnimChanged(); else setPlayhead(key.t);
  };
  m.addEventListener('pointermove', move); m.addEventListener('pointerup', up); m.addEventListener('pointercancel', up);
}
/** A stage-look keyframe's menu: how it changes after it, or delete it. */
function lookKeyMenu(anchor, k, key) {
  if (running) return;
  menuAt(anchor, [
    { note: `${SPROPS[k].label} at ${fmtT(key.t)}: how it changes after it` },
    ...Object.keys(EASES).map((id) => ({ label: EASE_LABEL[id], current: id === (key.ease || 'inout'), run: () => { key.ease = id; lookAnimChanged(); } })),
    null,
    { label: 'Delete keyframe', danger: true, run: () => { const rest = lookKeys(scene, k).filter((x) => x !== key); scene.lookAnim[k] = rest; if (!rest.length) scene.stageFx[k] = key.v; cleanLookAnim(scene); lookAnimChanged(); } },
  ]);
}
/** The value of stage-look setting k in scene sc at time t. */
function lookValAt(sc, k, t) { return sampleKeys(k, lookKeys(sc, k), t) ?? sval(sc?.stageFx, k); }
/** A keyframe for setting k of the selected scene at t (replacing one there). */
function putLookKey(k, t, v, ease) {
  const ks = [...lookKeys(scene, k)], i = ks.findIndex((x) => Math.abs(x.t - t) < KEY_EPS), key = { t: Math.round(Math.max(0, t) * 1000) / 1000, v, ease: ease || (i >= 0 ? ks[i].ease : 'inout') };
  if (i >= 0) ks[i] = key; else ks.push(key);
  ks.sort((a, b) => a.t - b.t);
  scene.lookAnim = { ...(scene.lookAnim || {}), [k]: ks };
}
/** Set stage-look setting k of the selected scene to v: with its stopwatch on, as a keyframe at the playhead; off, for the whole scene. */
function setLookVal(k, v) {
  if (!scene?.stageFx || running) return;
  if (lookKeys(scene, k).length) { putLookKey(k, tl.t, v); lookAnimChanged(); return; }
  scene.stageFx[k] = v;
  save(); applyStageFx(scene, false, tl.t); syncProps();
}
/** The stopwatch of setting k: on, it gets a keyframe at the playhead with the value it has there; off, its keyframes go and it keeps the value at the playhead. */
function toggleLookAnim(k) {
  if (!scene?.stageFx || running) return;
  const v = lookValAt(scene, k, tl.t);
  if (lookKeys(scene, k).length) { scene.stageFx[k] = v; delete scene.lookAnim[k]; cleanLookAnim(scene); } else putLookKey(k, tl.t, v);
  lookAnimChanged();
}
/** After a change to the selected scene's look keyframes: saved, and the stage, the timeline and the controls redrawn. */
function lookAnimChanged() { save(); applyStageFx(scene, true, tl.t); renderTimeline(); syncProps(); }
/** A stage-look setting as a slider (or colour) with a stopwatch, for the look's light box and the Scenes panel: it shows the value at the playhead,
 *  and with the stopwatch on, a change sets a keyframe there. Kept in step with the playhead. */
function lookSettingCtl(k) {
  const d = SPROPS[k], row = fxControl(d, lookValAt(scene, k, tl.t), (x) => setLookVal(k, x));
  const w = Object.assign(document.createElement('span'), { className: 'pk-watch lk-watch', textContent: '⏱', role: 'button', tabIndex: 0, title: `Stopwatch: animate ${d.label.toLowerCase()} with keyframes (they show on the timeline: unfold the look's row). On, a change sets a keyframe at the playhead` });
  const toggle = (e) => { e.preventDefault(); e.stopPropagation(); toggleLookAnim(k); };
  w.addEventListener('click', toggle);
  w.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') toggle(e); });
  const { nav, sync: syncNav } = lookKeyNav(k);
  row.classList.add('lk-anim'); row.prepend(w); row.append(nav);
  const ins = [...row.querySelectorAll('input')];
  const sync = () => {
    if (!scene?.stageFx) return;
    const v = lookValAt(scene, k, playT());
    for (const i of ins) if (document.activeElement !== i) i.value = d.type === 'color' ? v : +(+v).toFixed((d.step || 1) < 1 ? 2 : 0);
    w.classList.toggle('on', lookKeys(scene, k).length > 0);
    syncNav();
  };
  propViews.add({ el: w, sync });
  sync();
  return row;
}
/** Drag a stage look's bar: its ends set when it starts and stops, its middle moves it. Snaps to 0.1 s. A click (no drag) opens its settings. */
function lookDrag(e, bar, g) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  if (running) return;
  const { end, view, pps } = tl.cur, s0 = lookSpan(scene, g), a0 = s0.a, b0 = Math.max(a0 + 0.1, s0.b ?? end), x0 = e.clientX;
  const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'move';
  const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  grab(bar, e);
  let moved = false;
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientX - x0) < 4) return;
    moved = true;
    const dx = (ev.clientX - x0) / pps;
    let a = a0, b = b0;
    if (mode === 'l') a = clampTo(r1(a0 + dx), 0, b0 - 0.1);
    else if (mode === 'r') b = clampTo(r1(b0 + dx), a0 + 0.1, view);
    else { const len = b0 - a0; a = clampTo(r1(a0 + dx), 0, view - len); b = r1(a + len); }
    setLookSpan(g, a, b);
    bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
    applyPresence();
  };
  const up = () => {
    bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
    if (moved) lookTimesChanged(); else editLookTime(g);
  };
  bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
}
/** Set when stage look g starts (a) and stops (b) in the selected scene: 0 is the start, the scene's end is "until the end" (not saved). */
function setLookSpan(g, a, b) {
  const o = { ...(scene.lookTimes?.[g] || {}) }, end = runLen(scene);
  if (a > 0.04) o.in = r1(a); else delete o.in;
  if (b != null && Math.abs(b - end) >= 0.04) o.out = r1(b); else delete o.out;
  scene.lookTimes = { ...(scene.lookTimes || {}), [g]: o };
  cleanLookTimes(scene);
}
/** After a change to when the selected scene's looks are on: saved, and the timeline, the Scenes panel and the stage redrawn. */
function lookTimesChanged() { save(); renderTimeline(); renderStageFx(); applyPresence(); }
/** Take stage look g off the selected scene (its settings and its times). */
function removeLook(g) {
  if (!scene?.stageFx || running) return;
  for (const k of stageFxProps(g)) delete scene.stageFx[k];
  if (!Object.keys(scene.stageFx).length) delete scene.stageFx;
  if (scene.lookTimes) { delete scene.lookTimes[g]; cleanLookTimes(scene); }
  if (scene.lookAnim) { for (const k of stageFxProps(g)) delete scene.lookAnim[k]; cleanLookAnim(scene); }
  save(); applyStageFx(scene, true); renderStageFx(); renderTimeline(); applyPresence();
}
/** Put stage look g on the selected scene with its defaults, starting at time t (0: from the start). */
function addLook(g, t = 0) {
  if (!scene || running) return;
  scene.stageFx ||= {};
  for (const k of stageFxProps(g)) if (scene.stageFx[k] === undefined) scene.stageFx[k] = SPROPS[k].dflt;
  if (t > 0.04) setLookSpan(g, t, lookSpan(scene, g).b);
  save(); applyStageFx(scene, true); renderStageFx(); renderTimeline(); applyPresence();
}
/** The ☁ Stage look menu on the timeline: a look to start at the playhead, or one already on to start or stop there. */
function lookMenu(anchor) {
  if (!scene) { toast('Select a scene first.'); return; }
  const on = scenesLooks(scene), t = tl.t;
  menuAt(anchor, [
    { note: `Over the whole stage, from the playhead (${fmtT(t)}). Drag its bar's ends on the timeline to change when it starts and stops; click it for its fades and settings.` },
    ...STAGE_FX_GROUPS.filter(([g]) => !on.some(([h]) => h === g)).map(([g, label]) => ({ label, run: () => addLook(g, t) })),
    ...(on.length ? [null, { note: 'Already on' }] : []),
    ...on.flatMap(([g, label]) => [
      { label: `${label}: start it here`, run: () => { setLookSpan(g, t, lookSpan(scene, g).b); lookTimesChanged(); } },
      { label: `${label}: stop it here`, run: () => { const a = lookSpan(scene, g).a; if (t <= a + 0.05) { toast(`${label} starts at ${fmtT(a)}: stop it after that.`); return; } setLookSpan(g, a, t); lookTimesChanged(); } },
    ]),
    null,
    { label: '✨ Explore stage looks…', run: () => openEffectExplorer({ tab: 'stage' }) },
  ]);
}
/** When stage look g is on in the selected scene, its fades, and its settings, in a light box. */
function editLookTime(g) {
  if (!scene || running) return;
  $('dialog.ev-edit')?.remove();
  const label = STAGE_FX_GROUPS.find(([h]) => h === g)?.[1] || g, dlg = Object.assign(document.createElement('dialog'), { className: 'lightbox ev-edit' });
  dlg.innerHTML = `<h2></h2><p class="hint"></p><h4>When</h4><div class="fxx-ctls lk-when"></div><h4>Settings <small>⏱ animates one · ◆ keys it at the playhead</small><small class="lk-at"></small></h4><div class="fxx-ctls lk-set"></div>
    <div class="row lb-buttons"><button type="button" class="lk-all" title="On from the start to the end, with no fades">Whole scene</button><button type="button" class="lk-del danger">Take it off</button><span class="spacer"></span><button type="button" class="primary ev-done">Done</button></div>`;
  $('h2', dlg).textContent = `☁ ${label}`;
  $('.hint', dlg).textContent = STAGE_FX_HELP[g] || '';
  const when = $('.lk-when', dlg), set = $('.lk-set', dlg), end = runLen(scene), top = Math.max(Math.ceil(tl.cur.view || end + 3), Math.ceil(lookSpan(scene, g).b ?? 0));
  const drawWhen = () => {
    when.replaceChildren();
    const sp = lookSpan(scene, g), o = () => ({ ...(scene.lookTimes?.[g] || {}) }), put = (x) => { scene.lookTimes = { ...(scene.lookTimes || {}), [g]: x }; cleanLookTimes(scene); lookTimesChanged(); };
    when.appendChild(fxControl({ label: 'Starts at', lim: [0, top], step: 0.1, unit: 's', help: 'When it starts, in seconds from the start of the scene: 0 for from the start' }, sp.a, (x) => { setLookSpan(g, x, lookSpan(scene, g).b); lookTimesChanged(); }));
    when.appendChild(fxControl({ label: 'Fade in', lim: [0, 10], step: 0.1, unit: 's', help: 'How long it takes to come in, from when it starts: 0 to cut straight in' }, sp.fi, (x) => put({ ...o(), fadeIn: x })));
    when.appendChild(fxControl({ label: 'Stops at', lim: [0, top], step: 0.1, unit: 's', help: `When it has gone, in seconds from the start of the scene. At the scene's end (${fmtT(end)}) it stays on until the end` }, sp.b ?? end, (x) => { setLookSpan(g, lookSpan(scene, g).a, Math.max(x, lookSpan(scene, g).a + 0.1)); lookTimesChanged(); }));
    when.appendChild(fxControl({ label: 'Fade out', lim: [0, 10], step: 0.1, unit: 's', help: 'How long it takes to go, before it stops: 0 to cut straight out. (With no stop it stays to the end.)' }, +(scene.lookTimes?.[g]?.fadeOut ?? LOOK_FADE), (x) => put({ ...o(), fadeOut: x })));
  };
  drawWhen();
  for (const k of stageFxProps(g)) set.appendChild(lookSettingCtl(k));
  const at = $('.lk-at', dlg), syncAt = () => { at.textContent = `at ${fmtT(playT())}`; };
  propViews.add({ el: at, sync: syncAt });
  syncAt();
  document.body.appendChild(dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  $('.lk-all', dlg).onclick = () => { if (scene.lookTimes) { delete scene.lookTimes[g]; cleanLookTimes(scene); } lookTimesChanged(); drawWhen(); };
  $('.lk-del', dlg).onclick = () => { close(); removeLook(g); };
  $('.ev-done', dlg).onclick = close;
  dlg.addEventListener('mousedown', (e2) => { if (e2.target === dlg) close(); });
  dlg.showModal();
}
/** The show's audio tracks that play under scene sc. */
function sceneTracks(sc) {
  const i = comp.scenes.indexOf(sc);
  return comp.tracks.filter((t) => { const [a, b] = audio.span(t); return i >= a && i <= b; });
}
/** Where track t plays in the scene on the timeline: [a, b] in seconds, and whether it comes in from the scene before / goes on into the next. */
function trackSpan(t) {
  const i = sceneIndex(), [ai, bi] = audio.span(t), { end } = tl.cur;
  const a = i === ai ? Math.min(+t.start || 0, end) : 0; // (start below 0: it starts partway into its sound)
  const b = i === bi && +t.end > 0 ? +t.end : end; // (an end after the scene's: cut off when the scene ends)
  return { a, b: Math.max(a, b), first: i === ai, last: i === bi };
}
const selectTrack = (t) => { selectedTrack = t; renderTracks(); renderTrackEdit(); focusConfig(); renderTimeline(); };
/** A row for an audio track under the layers: its name, and a bar from where it starts to where it stops in this scene. */
function drawTrackRow(el, t, row, tickCss) {
  const sel = t === selectedTrack ? ' sel' : '', missing = !soundFiles.some((f) => f.file === t.file);
  const nm = el('tl-name tl-audio' + sel), tr = el('tl-track tl-atrack' + sel);
  nm.style.gridArea = `${row} / 1`; tr.style.gridArea = `${row} / 2`;
  const { a, b, first, last } = trackSpan(t), [ai, bi] = audio.span(t);
  nm.innerHTML = '<span class="tl-thumb"><b class="tl-T">♪</b></span><span class="tl-label"></span>';
  $('.tl-label', nm).textContent = t.name;
  if (missing) $('.tl-label', nm).insertAdjacentHTML('beforeend', ' <small>(sound deleted)</small>');
  else if (!first || !last) $('.tl-label', nm).insertAdjacentHTML('beforeend', ` <small>scenes ${ai + 1}–${bi + 1}</small>`);
  nm.title = `Audio track "${t.name}": plays under scene${ai === bi ? ` ${ai + 1}` : `s ${ai + 1} to ${bi + 1}`}. Click for its settings; drag its bar's ends to set when it starts and stops.`;
  nm.onclick = () => selectTrack(t);
  tr.style.backgroundImage = tickCss.map((g) => `repeating-linear-gradient(90deg, ${g})`).join(', ');
  tr.onclick = (e) => { if (e.target === tr) selectTrack(t); };
  const { pps } = tl.cur, bar = document.createElement('div');
  bar.className = 'tl-bar audio' + (t === selectedTrack ? ' sel' : '') + (first ? '' : ' cont-l') + (last ? '' : ' cont-r') + (missing ? ' missing' : '') + (a < 0 ? ' cut-l' : '') + (b > tl.cur.end + 1e-6 ? ' cut-r' : '');
  bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
  bar.innerHTML = `${first ? '<i class="tl-grip l"></i>' : ''}<span class="tl-bar-label"></span>${last ? '<i class="tl-grip r"></i>' : ''}`;
  $('.tl-bar-label', bar).textContent = `♪ ${t.name}${t.loop ? ' ⟳' : ''}`;
  bar.title = `${t.name}: ${first ? (a < 0 ? `starts ${fmtT(-a)} into its sound` : `starts at ${fmtT(a)}`) : `on from scene ${ai + 1}`}, ${last ? (+t.end > 0 ? (b > tl.cur.end + 1e-6 ? 'plays until the scene is over (its end is after it: cut off)' : `stops at ${fmtT(b)}`) : 'plays until the scene is over') : `goes on into scene ${sceneIndex() + 2}`}`
    + (first || last ? '\nDrag its ends to change when it starts and stops' : '') + (first && last ? ', its middle to move it' : '');
  bar.addEventListener('pointerdown', (e) => trackDrag(e, bar, t));
  tr.appendChild(bar);
}
/** Drag a track's bar: its left end is when it starts in its first scene, its right end when it stops in its last (at the scene's end: when it
 *  is over). Its middle moves it, when it starts and stops in this scene. Snaps to 0.1 s. It may hang off either end: before 0 it starts
 *  partway into its sound, after the end it is cut off when the scene ends. */
function trackDrag(e, bar, t) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  if (t !== selectedTrack) { selectedTrack = t; renderTracks(); renderTrackEdit(); bar.classList.add('sel'); }
  const { first, last, a: a0, b: b0 } = trackSpan(t), { end, pps } = tl.cur;
  const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : first && last ? 'move' : null;
  if (!mode) return;
  const x0 = e.clientX, clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  grab(bar, e);
  let changed = false;
  const move = (ev) => {
    const dx = (ev.clientX - x0) / pps;
    let a = a0, b = b0;
    if (mode === 'l') a = clampTo(r1(a0 + dx), -3600, Math.min(last ? b0 : end, end) - 0.1);
    else if (mode === 'r') b = clampTo(r1(b0 + dx), Math.max(first ? a0 : 0, 0) + 0.1, 3600);
    else { const len = b0 - a0; a = clampTo(r1(a0 + dx), 0.1 - len, end - 0.1); b = r1(a + len); }
    changed = true;
    if (mode !== 'r') { if (Math.abs(a) > 0.04) t.start = r1(a); else delete t.start; }
    if (mode !== 'l') { if (Math.abs(b - end) < 0.04) delete t.end; else t.end = r1(b); }
    bar.style.left = a * pps + 'px'; bar.style.width = Math.max(4, (b - a) * pps) + 'px';
  };
  const up = () => {
    bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
    if (changed) save();
    renderTrackEdit(); renderTimeline();
  };
  bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
}
/** The in / out boxes in the details follow a bar being dragged. */
function syncSpanFields(item) {
  const i = $('#tl-in'), o = $('#tl-out');
  if (i && document.activeElement !== i) i.value = rawIn(item);
  if (o && document.activeElement !== o) o.value = item.out > 0 ? +item.out : '';
}
/** Drag the end marker on the ruler: sets the run time. */
function endDrag(e, mark) {
  if (e.button !== 0 || running) return;
  e.preventDefault(); e.stopPropagation();
  const { view, pps } = tl.cur, x0 = mark.parentNode.getBoundingClientRect().left;
  grab(mark, e);
  const move = (ev) => {
    const d = Math.max(0.5, Math.min(view, r1((ev.clientX - x0) / pps)));
    scene.duration = d;
    mark.style.left = d * pps + 'px';
    const shade = $('.tl-shade'); if (shade) shade.style.left = d * pps + 'px';
    $('#tl-duration').value = d; $('#tl-auto').checked = false; $('#tl-duration').classList.remove('auto');
    tl.cur.end = d; updatePlayhead(tl.t);
  };
  const up = () => { mark.removeEventListener('pointermove', move); mark.removeEventListener('pointerup', up); mark.removeEventListener('pointercancel', up); save(); renderTimeline(); renderSceneHead(); renderComposer(); applyPresence(); };
  mark.addEventListener('pointermove', move); mark.addEventListener('pointerup', up); mark.addEventListener('pointercancel', up);
}
/** A click stop's marker: drag it along the ruler, or click it (without moving) for its menu. */
function stopDrag(e, mark, st) {
  if (e.button !== 0 || running) return;
  e.preventDefault(); e.stopPropagation();
  const { view, pps } = tl.cur, x0 = mark.parentNode.getBoundingClientRect().left, sx = e.clientX;
  let moved = false;
  grab(mark, e);
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientX - sx) < 4) return;
    moved = true;
    st.t = Math.max(0, Math.min(view, r1((ev.clientX - x0) / pps)));
    mark.style.left = st.t * pps + 'px';
    const ln = $(`.tl-stopline[data-stop="${st.id}"]`); if (ln) ln.style.left = st.t * pps + 'px';
  };
  const up = () => {
    mark.removeEventListener('pointermove', move); mark.removeEventListener('pointerup', up); mark.removeEventListener('pointercancel', up);
    if (moved) { cleanStops(scene); save(); renderTimeline(); renderComposer(); return; }
    stopMenu(mark, st);
  };
  mark.addEventListener('pointermove', move); mark.addEventListener('pointerup', up); mark.addEventListener('pointercancel', up);
}
function stopMenu(mark, st) {
  const set = (key) => { if (key) st.key = key; else delete st.key; cleanStops(scene); save(); renderTimeline(); };
  menuAt(mark, [
    { note: `Click stop at ${fmtT(st.t)}. The scene holds here; anything timed later waits.` },
    { label: (st.key ? '\u2003' : '✓ ') + 'Go on with a click (or →, Space, Enter)', current: !st.key, run: () => set('') },
    { label: (st.key ? `✓ Go on with a key: ${keyLabel(st.key)}` : '\u2003Go on with a key…') + (st.key ? '  (change…)' : ''), current: !!st.key, run: async () => {
      const k = await askStopKey(st.key);
      if (k) set(k);
    } },
    null,
    { label: 'Move the playhead here', run: () => setPlayhead(st.t) },
    { label: 'Remove this stop', danger: true, run: () => { scene.stops = sceneStops(scene).filter((x) => x !== st); cleanStops(scene); save(); renderTimeline(); renderComposer(); } },
  ]);
}
/** Ask for the key a click stop waits for: the next key pressed (Escape cancels). */
function askStopKey(cur) {
  return new Promise((res) => {
    const d = document.createElement('dialog');
    d.className = 'lightbox key-ask';
    d.innerHTML = `<h2>Press a key</h2><p class="lb-msg">Press the key that lets the scene go on from this stop${cur ? ` (now ${keyLabel(cur)})` : ''}.</p><p class="hint">A letter, a number or a symbol. Escape cancels.</p><div class="row lb-buttons"><button type="button">Cancel</button></div>`;
    document.body.appendChild(d);
    const done = (k) => { document.removeEventListener('keydown', key, true); d.close(); d.remove(); res(k); };
    const key = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || ['Shift', 'Meta', 'Control', 'Alt', 'CapsLock', 'Tab'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') return done(null);
      if (e.key.length !== 1 || e.key === ' ') { $('.hint', d).textContent = 'That key moves a show on anyway: pick a letter, a number or a symbol. Escape cancels.'; return; }
      done(e.key.toLowerCase());
    };
    document.addEventListener('keydown', key, true);
    $('button', d).onclick = () => done(null);
    d.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
    d.showModal();
  });
}
/** A click stop at `t` (seconds) in the selected scene. */
function addStop(t) {
  if (!scene) return;
  t = r1(Math.max(0, t));
  if (sceneStops(scene).some((x) => Math.abs(x.t - t) < 0.05)) { toast('There is a click stop there already.'); return; }
  scene.stops = [...sceneStops(scene), { id: uid(), t }];
  cleanStops(scene); save(); renderTimeline(); renderComposer();
  toast(`Click stop at ${fmtT(t)}: playing, the scene holds there until a click or →.`);
}
/** Show which stop the scene is held at (or none). */
function markStop(id) { $$('.tl-stop, .tl-stopline').forEach((x) => x.classList.toggle('waiting', !!id && x.dataset.stop === id)); }
/** Click or drag on the ruler: move the playhead, and the stage shows what is in the scene at that time. */
function scrub(e, ruler) {
  if (e.button !== 0 || running) return;
  e.preventDefault();
  const x0 = ruler.getBoundingClientRect().left;
  grab(ruler, e);
  const at = (ev) => setPlayhead(Math.max(0, Math.min(tl.cur.view, r1((ev.clientX - x0) / tl.cur.pps))));
  at(e);
  const up = () => { ruler.removeEventListener('pointermove', at); ruler.removeEventListener('pointerup', up); ruler.removeEventListener('pointercancel', up); };
  ruler.addEventListener('pointermove', at); ruler.addEventListener('pointerup', up); ruler.addEventListener('pointercancel', up);
}
function setPlayhead(t, follow = false) {
  tl.t = t;
  updatePlayhead(t, follow);
  applyPresence();
  drawArtSel(); syncProps(); // (the handles and the readouts show the properties at the playhead)
}
/** While a scene plays the playhead follows its clock. */
function tlTick() {
  tl.raf = 0;
  if (!running) { tl.live = null; updatePlayhead(tl.t); syncProps(); drawArtSel(); return; }
  const tok = sceneTok;
  tl.live = tok.sc === scene && tok.t0 ? (tok.end ?? tok.now()) : 0;
  updatePlayhead(tl.live, true);
  syncProps();
  tl.raf = requestAnimationFrame(tlTick);
}

// ---- the property rows: stopwatch, readout, keyframes ----
const propViews = new Set(); // every property control on screen (the timeline's rows and the Script panel's), kept in step by syncProps
function syncProps() { for (const v of propViews) { if (!v.el.isConnected) propViews.delete(v); else v.sync(); } }
const toUI = (prop, v) => (Array.isArray(v) ? [`${ptCount(v)} points`] : typeof v === 'string' ? [v] : prop === 'pos' ? [v.x * 100, v.y * 100] : prop === 'scale' ? [v * 100] : [v]);
const fromUI = (prop, n) => (typeof n[0] === 'string' ? n[0] : prop === 'pos' ? { x: n[0] / 100, y: n[1] / 100 } : prop === 'scale' ? n[0] / 100 : n[0]);
const PROP_UNIT = { pos: '%', scale: '%', rot: '°', opacity: '%' };
const PROP_HELP = {
  pos: 'Where its anchor point is (its middle, unless you move the anchor), as a percentage of the stage: X from the left edge (0) to the right (100), Y from the top (0) to the bottom (100)',
  scale: 'How big it is: a puppet, a percentage of its normal size; a piece of art, a percentage of the stage width',
  rot: 'Turn in degrees, clockwise. It turns about its anchor point (its middle, unless you move it); 360 is a full turn',
  opacity: 'How see-through: 100 is solid, 0 invisible. It works with [show] / [hide], the fades and the In / Out transitions under Effects',
};
for (const [k, d] of Object.entries(XPROPS)) { PROP_LABEL[k] = (d.fx && fxProps(d.fx).length > 1 ? FX_GROUPS.find(([g]) => g === d.fx)[1] + ' ' + d.label.toLowerCase() : d.label); PROP_UNIT[k] = d.unit || ''; PROP_HELP[k] = d.help; }
/**
 * The controls of one property of a layer, as a list of elements: the stopwatch (on: it is animated), its name, its value at the playhead (type to
 * change it), ◀ ◆ ▶ (previous key, key here, next key), and with reset: ↺. The same in the timeline and in the Script panel.
 */
function propControl(L, prop, { reset = false, label: shown } = {}) {
  const it = L.item, def = XPROPS[prop], isCol = def?.type === 'color', n = prop === 'pos' ? 2 : def?.type === 'pts' ? 0 : 1;
  if (def?.type === 'pts') reset = false;
  const mk = (tag, cls, text, title = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text, title, ...(tag === 'button' ? { type: 'button' } : {}) });
  const watch = mk('button', 'pk-watch', '⏱', `Stopwatch: animate ${PROP_LABEL[prop].toLowerCase()}. On, changing the value at a time sets a keyframe there; off, the value is the same all through the scene`);
  const label = mk('span', 'pk-label', shown || (prop === 'scale' && scaleSplit(it) ? 'Scale X' : PROP_LABEL[prop]), PROP_HELP[prop]);
  const vals = mk('span', 'pk-vals'), inputs = [];
  for (let i = 0; i < n; i++) {
    if (n > 1) vals.appendChild(mk('span', 'pk-xy', 'XY'[i]));
    const inp = Object.assign(document.createElement('input'), isCol ? { type: 'color', className: 'pk-colour', title: PROP_HELP[prop] } : { type: 'number', step: def?.step ?? (prop === 'rot' ? 1 : prop === 'pos' ? 0.5 : 1), title: PROP_HELP[prop] });
    inputs.push(inp); vals.appendChild(inp);
  }
  vals.appendChild(mk('span', 'pk-unit', PROP_UNIT[prop]));
  const count = def?.type === 'pts' ? vals.insertBefore(mk('span', 'pk-count', ''), vals.firstChild) : null;
  if (prop === 'scale') { // 🔗: Scale X and Y together, or apart (Scale Y gets a row of its own)
    const split = scaleSplit(it), link = mk('button', 'pk-link' + (split ? ' off' : ''), '🔗', split ? 'Scale X and Y are apart: click to link them again (Scale Y then follows Scale X, and its keyframes go)' : 'Scale X and Y are linked: click to set them apart, to stretch it or flip it along one axis');
    link.onclick = () => toggleScaleLink(L);
    vals.appendChild(link);
  }
  const nav = mk('span', 'pk-nav'), prev = mk('button', 'pk-prev', '◀', 'Previous keyframe'), add = mk('button', 'pk-add', '◆', 'Add a keyframe at the playhead (with the value it has now); on a keyframe, takes it out'), next = mk('button', 'pk-next', '▶', 'Next keyframe');
  nav.append(prev, add, next);
  const rst = reset ? mk('button', 'pk-reset', '↺', `Reset ${PROP_LABEL[prop].toLowerCase()}`) : null;
  const sync = () => {
    const t = playT(), v = toUI(prop, valueAt(L, prop, t)), anim = isAnimated(it, prop), ks = keysOf(it, prop), lock = !canEdit(L);
    if (count) count.textContent = v[0];
    inputs.forEach((inp, i) => { if (document.activeElement !== inp || isCol) inp.value = isCol ? v[i] : +v[i].toFixed(def?.step < 1 ? 1 : 1); inp.disabled = lock; });
    watch.classList.toggle('on', anim); watch.disabled = add.disabled = lock;
    add.classList.toggle('on', !!keyAt(it, prop, t));
    prev.disabled = !ks.some((k) => k.t < t - 0.005); next.disabled = !ks.some((k) => k.t > t + 0.005);
    if (rst) { rst.style.visibility = isDefault(L, prop) ? 'hidden' : ''; rst.disabled = lock; } // (hidden, it keeps its place, so the rows line up)
  };
  watch.onclick = () => toggleAnimated(L, prop);
  add.onclick = () => toggleKeyHere(L, prop);
  prev.onclick = () => jumpKey(L, prop, -1); next.onclick = () => jumpKey(L, prop, 1);
  if (rst) rst.onclick = () => resetProp(L, prop);
  const step = +inputs[0]?.step || 1, places = (String(step).split('.')[1] || '').length + 1;
  const rnd = (x) => +x.toFixed(places);
  const nudgeBy = (e) => step * (e.shiftKey ? 10 : e.altKey || e.metaKey || e.ctrlKey ? 0.1 : 1); // Shift: ×10, Alt / ⌘: ×0.1
  /** Set the value with input i at v (the others as they show). A new keyframe redraws the timeline, and with it this
   *  box: the focus goes to the box that takes its place, so the arrow keys keep working on it (not on the layer). */
  const commit = (i, v, nums = inputs.map((x) => parseFloat(x.value))) => {
    nums = [...nums]; nums[i] = rnd(v);
    if (!nums.every(Number.isFinite)) { sync(); return; }
    const inp = inputs[i], had = document.activeElement === inp, where = inp.closest('.tl-prop') ? 'tl' : 'panel';
    inp.value = nums[i];
    setProp(L, prop, fromUI(prop, nums));
    if (had && !inp.isConnected) {
      const twin = [...document.querySelectorAll(`input[data-pk="${CSS.escape(`${L.key}|${prop}|${i}`)}"]`)].find((x) => (x.closest('.tl-prop') ? 'tl' : 'panel') === where);
      twin?.focus();
    }
  };
  inputs.forEach((inp, i) => {
    if (isCol) { inp.oninput = inp.onchange = () => setProp(L, prop, inp.value); return; }
    inp.dataset.pk = `${L.key}|${prop}|${i}`;
    inp.onchange = () => commit(i, parseFloat(inp.value));
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') inp.blur();
      else if (e.key === 'Escape') { e.stopPropagation(); sync(); inp.blur(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { // (ours, not the browser's: the step, ×10 with Shift, and never the layer's nudge)
        e.preventDefault(); e.stopPropagation();
        const v = parseFloat(inp.value);
        if (Number.isFinite(v)) commit(i, v + (e.key === 'ArrowUp' ? 1 : -1) * nudgeBy(e));
      }
    };
    // Drag across the box to scrub its value, as in After Effects: right is up, left is down (Shift ×10, Alt ×0.1). A click without a drag types in it.
    inp.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || inp.disabled || document.activeElement === inp) return; // (in the box already: select text as usual)
      e.preventDefault();
      const x0 = e.clientX, start = inputs.map((x) => parseFloat(x.value)), v0 = start[i];
      let moved = false, lastX = x0, v = v0;
      const move = (ev) => {
        if (!moved && Math.abs(ev.clientX - x0) < 3) return;
        if (!moved) { moved = true; document.body.classList.add('pk-scrubbing'); }
        v += (ev.clientX - lastX) * nudgeBy(ev); lastX = ev.clientX;
        if (Number.isFinite(v)) commit(i, v, start);
      };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
        document.body.classList.remove('pk-scrubbing');
        if (!moved) { inp.focus(); inp.select(); }
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    });
  });
  propViews.add({ el: watch, sync });
  sync();
  return [watch, label, vals, nav, ...(rst ? [rst] : [])];
}
/** The Properties block of the Script panel: the four properties of a layer, and what is the same for puppets and art. */
function propsBlock(L) {
  const box = document.createElement('div');
  box.className = 'props';
  for (const prop of basicProps(L)) { const row = document.createElement('div'); row.className = 'prop-row'; row.append(...propControl(L, prop, { reset: true })); box.appendChild(row); }
  box.appendChild(anchorRow(L));
  return box;
}
/** The Anchor row: the point of the layer it turns and scales about, and that its position puts on the stage. Nine quick points, or X and Y as
 *  percentages of its box (outside 0 to 100 is outside it). Changing it leaves the layer where it is. Not keyframed. */
function anchorRow(L) {
  const help = 'Anchor point: the point it turns, scales and flips about, and that its position puts on the stage. X and Y are percentages of its box (0, 0 the top left; 50, 50 the middle). Changing it leaves it where it is. On the stage, drag the ⊕ in the outline';
  const mk = (tag, cls, text, title = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text, title, ...(tag === 'button' ? { type: 'button' } : {}) });
  const row = mk('div', 'prop-row anchor-row'), pad = mk('span', 'pk-watch', ''), label = mk('span', 'pk-label', 'Anchor', help), vals = mk('span', 'pk-vals'), grid = mk('span', 'anchor-grid');
  pad.style.visibility = 'hidden';
  const spots = [];
  for (const y of [0, 0.5, 1]) for (const x of [0, 0.5, 1]) {
    const b = mk('button', '', '', `Anchor at the ${{ 0: 'top', 0.5: 'middle', 1: 'bottom' }[y]}${x === 0.5 ? '' : x === 0 ? ' left' : ' right'}`);
    b.onclick = () => { setAnchor(L, { x, y }); sync(); };
    spots.push({ b, x, y }); grid.appendChild(b);
  }
  const inputs = [0, 1].map((i) => {
    const inp = Object.assign(document.createElement('input'), { type: 'number', step: 1, title: help });
    inp.onchange = () => { const n = parseFloat(inp.value); if (!Number.isFinite(n)) return sync(); const A = anchorOf(L.item); setAnchor(L, i ? { x: A.x, y: n / 100 } : { x: n / 100, y: A.y }); sync(); };
    return inp;
  });
  vals.append(grid, mk('span', 'pk-xy', 'X'), inputs[0], mk('span', 'pk-xy', 'Y'), inputs[1], mk('span', 'pk-unit', '%'));
  const rst = mk('button', 'pk-reset', '↺', 'Anchor in the middle again');
  rst.onclick = () => { setAnchor(L, { x: 0.5, y: 0.5 }); sync(); };
  const sync = () => {
    const A = anchorOf(L.item), lock = !canEdit(L);
    inputs.forEach((inp, i) => { if (document.activeElement !== inp) inp.value = +((i ? A.y : A.x) * 100).toFixed(1); inp.disabled = lock; });
    for (const o of spots) { o.b.classList.toggle('on', Math.abs(o.x - A.x) < 1e-4 && Math.abs(o.y - A.y) < 1e-4); o.b.disabled = lock; }
    rst.hidden = !L.item.anchor; rst.disabled = lock;
  };
  row.append(pad, label, vals, rst);
  propViews.add({ el: row, sync });
  sync();
  return row;
}
/** Link Scale X and Y (Y follows X; its value and keyframes go), or set them apart (Y starts where X is at the playhead). */
async function toggleScaleLink(L) {
  if (!canEdit(L) || !scene) return;
  const it = L.item;
  if (scaleSplit(it)) {
    const n = keysOf(it, 'scaleY').length;
    if (n && !(await ui.confirm(`Linking takes out the ${n} Scale Y keyframe${n > 1 ? 's' : ''}: Y follows Scale X again.`, { title: 'Link Scale X and Y', ok: 'Link' }))) return;
    delete it.scaleY;
    if (it.anim) { delete it.anim.scaleY; if (!Object.keys(it.anim).length) delete it.anim; }
    for (const [k, o] of tl.keys) if (o.L.item === it && o.prop === 'scaleY') tl.keys.delete(k);
  } else it.scaleY = roundTo(valueAt(L, 'scale', tl.t) * 100, 2);
  propChanged(L, { keys: true });
  if (L.kind === 'art') renderArtProps(); else renderDetail();
}

// ---- clips on the time grid: a puppet's lines and actions ----
const CLIP_ROWS = ['say', 'act'];
/** The time under the pointer in a track. */
const timeAtX = (e, tr) => Math.max(0, Math.min(tl.cur.view, r1((e.clientX - tr.getBoundingClientRect().left) / tl.cur.pps)));
/** What a clip shows on its bar: a line's words, or the actions. */
const clipLabel = (c) => (c.kind === 'act' ? [...c.text.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1].trim()).join(' › ') : clean(c.text)) || '(empty)';
const clipLane = (c) => scene?.lanes?.find((l) => l.clips?.includes(c)) || null;
/** Draw a puppet's lines (or actions) into its row: each at its time, as long as it runs; red where it is cut off. */
function drawClips(tr, L, kind) {
  tr.querySelectorAll('.tl-clip, .tl-clip-over').forEach((n) => n.remove());
  const { end, pps } = tl.cur, lane = L.item, to = lane.out > 0 ? Math.min(+lane.out, end) : end;
  const clips = (lane.clips || []).filter((c) => c.kind === kind);
  clips.forEach((c, i) => {
    const [secs, est] = clipSecs(c), plays = clipPlays(lane, c) && c.t < end;
    let stop = to, why = lane.out > 0 && lane.out < end ? `${L.cast.name} leaves` : 'the scene ends';
    const nx = kind === 'say' && clips.slice(i + 1).find((o) => o.text.trim());
    if (nx && nx.t < stop) { stop = nx.t; why = 'the next line starts'; }
    const d = document.createElement('div');
    d.className = `tl-clip ${kind}` + (est ? ' est' : '') + (plays ? '' : ' off') + (tl.clip === c ? ' sel' : '');
    d._c = c;
    d.style.left = c.t * pps + 'px'; d.style.width = Math.max(10, secs * pps) + 'px';
    d.style.setProperty('--bar', puppetColour(L.cast));
    d.appendChild(Object.assign(document.createElement('span'), { className: 'tl-clip-label', textContent: (c.voice ? '🎙 ' : '') + clipLabel(c) }));
    let tip = `${kind === 'say' ? 'Line' : 'Actions'} at ${fmtT(c.t)}: ${clipLabel(c)}${c.voice ? `\nVoice: ${voiceName(c.voice, true)} (its own; ${L.cast.name}'s is ${voiceName(L.cast.voice?.elevenVoice) || 'the default'})` : ''}\nRuns ${secs.toFixed(1)} s${est ? ' (an estimate: play the scene to measure it)' : ' (measured the last time it played)'}`;
    if (!plays && c.text.trim()) tip += `\n${L.cast.name} isn't in the scene then, so it won't play`;
    else if (plays && c.t + secs > stop + 0.05) {
      const over = document.createElement('i');
      over.className = 'tl-clip-over';
      over.style.left = stop * pps + 'px'; over.style.width = (c.t + secs - stop) * pps + 'px';
      over.title = `${(c.t + secs - stop).toFixed(1)} s of it is cut off: ${why}`;
      tr.appendChild(over);
      tip += `\n${(c.t + secs - stop).toFixed(1)} s of it is cut off: ${why}`;
    }
    d.title = tip + '\nClick to edit it in the Script panel, drag to move it, right-click for more, Delete removes it';
    d.addEventListener('pointerdown', (e) => clipDown(e, L, c, d));
    d.addEventListener('dblclick', (e) => { e.stopPropagation(); focusClipEditor(); });
    d.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); selectClip(L, c); clipMenu(d, L, c); });
    tr.appendChild(d);
  });
}
function refreshClipSel() { for (const d of $$('#tl-grid .tl-clip')) d.classList.toggle('sel', d._c === tl.clip); }
/** Select a clip (null: none): its text opens in the Script panel. A clip left empty is taken out when it is no longer selected. */
function selectClip(L, c) {
  if (L && tl.sel !== L.key) selectLayer(L.key);
  if (tl.clip === (c || null)) return;
  editorFlush();
  const prev = tl.clip;
  tl.clip = c || null;
  if (c && L && !tl.open.has(L.key)) { tl.open.add(L.key); renderTimeline(); } // (its rows are folded away: unfold them to show it)
  if (prev && !prev.text.trim()) dropClip(prev);
  refreshClipSel();
  renderDetail();
}
/** Take an (empty) clip out quietly. */
function dropClip(c) {
  const lane = clipLane(c);
  if (!lane) return;
  lane.clips = lane.clips.filter((x) => x !== c);
  $$('#tl-grid .tl-clip').find((d) => d._c === c)?.remove();
  save();
}
/** A new line or actions for a puppet at time t (text: what is in it), selected, with its text ready to type. */
function addClip(L, kind, t, text = '') {
  if (!canEdit(L)) return;
  editorFlush();
  const c = { id: uid(), kind, t: Math.max(0, r1(t)), text: text ? text + ' ' : '' };
  tl.open.add(L.key);
  L.item.clips = [...(L.item.clips || []), c].sort((a, b) => a.t - b.t);
  if (text) save();
  renderTimeline();
  selectClip(L, c);
  if (text) renderComposer(); else focusClipEditor();
}
function deleteClip(c) {
  const lane = clipLane(c), L = lane && layerOf(scene, 'p:' + lane.who);
  if (!canEdit(L)) return;
  lane.clips = lane.clips.filter((x) => x !== c);
  if (tl.clip === c) tl.clip = null;
  save(); renderTimeline(); renderDetail(); renderComposer();
}
function focusClipEditor() { dock?.front('script'); const x = laneEds.find((o) => o.clip); if (x && !x.ed.readOnly) x.ed.focus(); }
/** Pointer down on a clip: select it; dragging moves it in time (snaps to 0.1 s). */
function clipDown(e, L, c, d) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  selectClip(L, c);
  if (running || !canEdit(L)) return;
  const x0 = e.clientX, t0 = c.t, { pps, view } = tl.cur;
  let moved = false;
  grab(d, e);
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientX - x0) < 3) return;
    moved = true;
    c.t = Math.max(0, Math.min(view, r1(t0 + (ev.clientX - x0) / pps)));
    d.style.left = c.t * pps + 'px'; d.classList.add('dragging');
    const f = $('#clip-t'); if (f && document.activeElement !== f) f.value = c.t;
  };
  const up = () => {
    d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', up); d.removeEventListener('pointercancel', up);
    if (!moved) return;
    L.item.clips.sort((a, b) => a.t - b.t);
    save(); renderTimeline(); renderComposer();
  };
  d.addEventListener('pointermove', move); d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
}
function clipMenu(anchor, L, c) {
  const can = canEdit(L);
  menuAt(anchor, [
    { note: `${c.kind === 'say' ? 'Line' : 'Actions'} at ${fmtT(c.t)}` },
    { label: 'Edit in the Script panel', run: focusClipEditor },
    ...(can ? [
      { label: 'Move to the playhead', run: () => { c.t = r1(tl.t); L.item.clips.sort((a, b) => a.t - b.t); save(); renderTimeline(); renderDetail(); } },
      { label: 'Duplicate after it', run: () => { const copy = { id: uid(), kind: c.kind, t: r1(c.t + clipSecs(c)[0] + 0.2), text: c.text, ...(c.voice ? { voice: c.voice } : {}) }; L.item.clips = [...L.item.clips, copy].sort((a, b) => a.t - b.t); save(); renderTimeline(); selectClip(L, copy); renderComposer(); } },
      null,
      { label: 'Delete', danger: true, run: () => deleteClip(c) },
    ] : []),
  ]);
}
/** An action dragged from the Actions panel onto a puppet's rows: onto action clip, it is added to it; elsewhere, new actions at that time. */
function clipDropZone(tr, L) {
  const TAG = 'application/x-edgar-tag';
  tr.addEventListener('dragover', (e) => {
    if (running || !canEdit(L) || ![...e.dataTransfer.types].includes(TAG)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
    tr.classList.add('tag-drop');
  });
  tr.addEventListener('dragleave', (e) => { if (!tr.contains(e.relatedTarget)) tr.classList.remove('tag-drop'); });
  tr.addEventListener('drop', (e) => {
    tr.classList.remove('tag-drop');
    const raw = e.dataTransfer.getData(TAG);
    if (!raw || running || !canEdit(L)) return;
    e.preventDefault(); e.stopPropagation();
    const onto = e.target.closest?.('.tl-clip.act')?._c;
    if (onto) { onto.text = onto.text.trimEnd() + ' ' + raw + ' '; save(); renderTimeline(); tl.clip = null; selectClip(L, onto); renderComposer(); return; }
    addClip(L, 'act', timeAtX(e, tr), raw);
  });
}

// ---- keyframes on the time grid: diamonds, and the segments between them ----
const keyTitle = (prop, k) => `${PROP_LABEL[prop]} at ${fmtT(k.t)}: ${toUI(prop, keyVal(prop, k)).map((x) => (typeof x === 'number' ? +x.toFixed(1) : x)).join(', ')}${PROP_UNIT[prop]}\nThe change after it is ${EASE_LABEL[k.ease || 'inout'].toLowerCase()}. Click to select, drag to move it in time, Shift-click to add to the selection (or drag a box around keyframes from an empty spot), double-click or right-click for easing, Delete removes`;
/** Draw a property row's keyframes into its track. */
function drawKeys(tr, L, prop) {
  tr.innerHTML = '';
  const { end, pps } = tl.cur, ks = keysOf(L.item, prop);
  ks.forEach((k, i) => {
    const nx = ks[i + 1];
    if (!nx) return;
    const seg = document.createElement('i');
    seg.className = 'tl-seg' + (k.ease === 'hold' ? ' hold' : '') + (k.t >= end ? ' beyond' : '');
    seg._a = k; seg._b = nx;
    seg.style.left = k.t * pps + 'px'; seg.style.width = Math.max(0, nx.t - k.t) * pps + 'px';
    tr.appendChild(seg);
  });
  for (const k of ks) {
    const d = document.createElement('i');
    d.className = `tl-key e-${k.ease || 'inout'}` + (k.t > end + 1e-6 ? ' beyond' : '');
    d._k = k; d._L = L; d._prop = prop; d.title = keyTitle(prop, k) + (k.t > end + 1e-6 ? '\nAfter the end of the scene: it will not play' : '');
    d.style.left = k.t * pps + 'px';
    d.addEventListener('pointerdown', (e) => keyDown(e, L, prop, k));
    d.addEventListener('dblclick', (e) => { e.stopPropagation(); if (!tl.keys.has(k)) selectKey(L, prop, k, false); easeMenu(d); });
    d.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); if (!tl.keys.has(k)) selectKey(L, prop, k, false); easeMenu(d); });
    tr.appendChild(d);
  }
  refreshKeySel(tr);
}
/** Show which keyframes are selected (and light the segments between two selected ones). */
function refreshKeySel(root = $('#tl-grid')) {
  for (const d of root.querySelectorAll('.tl-key')) d.classList.toggle('sel', tl.keys.has(d._k));
  for (const g of root.querySelectorAll('.tl-seg')) g.classList.toggle('sel', tl.keys.has(g._a) && tl.keys.has(g._b));
}
function selectKey(L, prop, k, add) {
  if (tl.sel !== L.key) selectLayer(L.key);
  if (add) { if (tl.keys.has(k)) tl.keys.delete(k); else tl.keys.set(k, { L, prop }); } else { tl.keys.clear(); tl.keys.set(k, { L, prop }); }
  refreshKeySel();
}
/** Pointer down on the empty part of a property row: drag a box over the time grid to select the keyframes in it (across rows and layers; Shift or ⌘
 * adds to the selection). A click without a drag selects the row's layer and drops the selected keyframes. */
function marquee(e, tr, L) {
  if (e.button !== 0 || e.target !== tr) return;
  e.preventDefault();
  const grid = $('#tl-grid'), scroll = $('#tl-scroll'), add = e.shiftKey || e.metaKey || e.ctrlKey;
  const base = add ? new Map(tl.keys) : new Map(), x0 = e.clientX, y0 = e.clientY;
  const g0 = grid.getBoundingClientRect(), sx0 = x0 - g0.left, sy0 = y0 - g0.top; // the start, in the grid's own coordinates (it scrolls)
  let box = null, last = null;
  const update = (ev) => {
    const g = grid.getBoundingClientRect();
    const x1 = Math.max(TL_NAME_W, Math.min(g.width, ev.clientX - g.left)), y1 = Math.max(TL_RULER, Math.min(g.height, ev.clientY - g.top));
    const l = Math.min(sx0, x1), t = Math.min(sy0, y1), w = Math.abs(x1 - sx0), h = Math.abs(y1 - sy0);
    Object.assign(box.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px' });
    tl.keys.clear(); for (const [k, o] of base) tl.keys.set(k, o);
    for (const d of grid.querySelectorAll('.tl-key')) {
      const r = d.getBoundingClientRect(), cx = r.left + r.width / 2 - g.left, cy = r.top + r.height / 2 - g.top;
      if (cx < l - 4 || cx > l + w + 4 || cy < t - 4 || cy > t + h + 4) continue;
      if (add && base.has(d._k)) tl.keys.delete(d._k); else tl.keys.set(d._k, { L: d._L, prop: d._prop });
    }
    refreshKeySel();
  };
  const move = (ev) => {
    last = ev;
    if (!box) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      box = document.createElement('div'); box.className = 'tl-marquee'; grid.appendChild(box);
    }
    // near an edge of the scrolling area, it scrolls
    const r = scroll.getBoundingClientRect(), edge = 24;
    const dx = ev.clientX < r.left + TL_NAME_W + edge ? -12 : ev.clientX > r.right - edge ? 12 : 0, dy = ev.clientY < r.top + TL_RULER + edge ? -12 : ev.clientY > r.bottom - edge ? 12 : 0;
    if (dx || dy) { scroll.scrollLeft += dx; scroll.scrollTop += dy; }
    update(ev);
  };
  const onScroll = () => { if (box && last) update(last); };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); scroll.removeEventListener('scroll', onScroll);
    if (box) { box.remove(); const first = selectedKeys()[0]; if (first && !selectedKeys().some((o) => o.L.key === tl.sel)) { const keep = [...tl.keys]; selectLayer(first.L.key); for (const [k, o] of keep) tl.keys.set(k, o); } refreshKeySel(); return; } // (changing layers drops the selected keys: keep them)
    selectLayer(L.key); if (!add) tl.keys.clear(); refreshKeySel(); // just a click
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); scroll.addEventListener('scroll', onScroll);
}
/** Pointer down on a diamond: select it; dragging moves the selected keys in time (snaps to 0.1 s, stays between the keys that don't move and inside the run). */
function keyDown(e, L, prop, k) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  if (!tl.keys.has(k) || e.shiftKey) selectKey(L, prop, k, e.shiftKey); else if (tl.sel !== L.key) selectLayer(L.key);
  if (running || !canEdit(L)) return;
  const { end, pps } = tl.cur, x0 = e.clientX, moving = selectedKeys().filter((o) => canEdit(o.L)).map((o) => {
    const arr = keysOf(o.L.item, o.prop), i = arr.indexOf(o.k), pv = arr[i - 1], nx = arr[i + 1];
    return { ...o, t0: o.k.t, lo: pv && !tl.keys.has(pv) ? pv.t + 0.1 : 0, hi: nx && !tl.keys.has(nx) ? nx.t - 0.1 : Math.max(end, o.k.t) };
  });
  const anchor = moving.find((o) => o.k === k);
  if (!anchor) return;
  const lo = Math.max(...moving.map((o) => o.lo - o.t0)), hi = Math.min(...moving.map((o) => o.hi - o.t0));
  let moved = false;
  const move = (ev) => {
    if (Math.abs(ev.clientX - x0) < 3 && !moved) return;
    let dt = r1(anchor.t0 + (ev.clientX - x0) / pps) - anchor.t0;
    dt = lo <= hi ? Math.max(lo, Math.min(hi, dt)) : 0;
    moved = true;
    for (const o of moving) o.k.t = roundTo(o.t0 + dt, 3);
    for (const o of moving) { const tr = $(`#tl-grid .tl-ptrack[data-key="${o.L.key}"][data-prop="${o.prop}"]`); if (tr) drawKeys(tr, o.L, o.prop); }
    for (const L2 of new Set(moving.map((o) => o.L))) showLayerNow(L2);
    drawArtSel(); syncProps();
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    if (moved) { saveSoon(); renderTimeline(); }
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
/** The easing of the selected keyframes (the change that starts at each), or take them out. */
function easeMenu(anchor) {
  const sel = selectedKeys().filter((o) => canEdit(o.L));
  if (!sel.length) return;
  const same = sel.every((o) => (o.k.ease || 'inout') === (sel[0].k.ease || 'inout')) ? sel[0].k.ease || 'inout' : null;
  menuAt(anchor, [
    { note: `${sel.length > 1 ? sel.length + ' keyframes' : 'Keyframe'}: how it changes after ${sel.length > 1 ? 'each' : 'it'}` },
    ...Object.keys(EASES).map((id) => ({ label: EASE_LABEL[id], current: id === same, run: () => { for (const o of sel) o.k.ease = id; saveSoon(); renderTimeline(); } })),
    null,
    { label: `Copy${sel.length > 1 ? ` ${sel.length} keyframes` : ''}  (⌘C)`, run: () => copyKeys() },
    { label: 'Cut  (⌘X)', run: () => copyKeys({ cut: true }) },
    ...(keyClip ? [{ label: `Paste at the playhead  (⌘V)`, run: () => pasteKeys() }] : []),
    null,
    { label: sel.length > 1 ? 'Delete keyframes' : 'Delete keyframe', danger: true, run: () => deleteKeys(sel) },
  ]);
}
// ---- copying and pasting keyframes: ⌘C / ⌘X the selected ones, ⌘V puts them at the playhead, keeping their timing (the earliest at the playhead) ----
// Copied from one layer, they go onto the selected layer (any layer, in any scene: the properties it has; a Path shape onto another line too).
// Copied from several, each goes back onto its own layer, where the scene has it. A keyframe already at a pasted time is replaced.
let keyClip = null; // { from: [layer keys], items: [{ layer, prop, dt, val, ease }] }
function copyKeys({ cut = false } = {}) {
  const sel = selectedKeys();
  if (!sel.length) return false;
  const t0 = Math.min(...sel.map((o) => o.k.t));
  keyClip = { from: [...new Set(sel.map((o) => o.L.key))], items: sel.map((o) => ({ layer: o.L.key, prop: o.prop, dt: roundTo(o.k.t - t0, 3), val: structuredClone(keyVal(o.prop, o.k)), ease: o.k.ease || 'inout' })) };
  if (cut) deleteKeys(sel.filter((o) => canEdit(o.L)));
  toast(`${cut ? 'Cut' : 'Copied'} ${sel.length} keyframe${sel.length > 1 ? 's' : ''}. Move the playhead (and select a layer) and press ⌘V to paste.`);
  return true;
}
/** Can a layer have this property keyframed? */
const takesProp = (L, prop) => PROPS.includes(prop) || prop === 'scaleY' || (XPROPS[prop] && (XPROPS[prop].fx || (L.kind === 'art' && onType(XPROPS[prop], L.art.type))));
function pasteKeys() {
  if (!keyClip || !scene) return false;
  const one = keyClip.from.length === 1, target = one ? (tl.sel && layerOf(scene, tl.sel)) : null;
  if (one && !target) { toast('Select a layer to paste the keyframes onto.'); return true; }
  const pasted = new Map(), skipped = new Set();
  tl.keys.clear();
  for (const it of keyClip.items) {
    const L = one ? target : layerOf(scene, it.layer);
    if (!L || !canEdit(L)) continue;
    if (!takesProp(L, it.prop) || (it.prop === 'pts' && isNested(it.val) !== (L.art?.type === 'vector'))) { skipped.add(PROP_LABEL[it.prop]); continue; }
    const k = putKey(L, it.prop, tl.t + it.dt, cleanVal(L, it.prop, it.val));
    k.ease = it.ease;
    tl.keys.set(k, { L, prop: it.prop });
    pasted.set(L.key, L);
    tl.open.add(L.key);
  }
  for (const L of pasted.values()) { showLayerNow(L); if (L.kind === 'art' && L.art.type === 'path') rememberPenStyle(L.art); }
  drawArtSel(); syncProps(); renderTimeline(); saveSoon();
  renderDetail(); // (a pasted effect or a newly animated property shows in its Properties)
  const n = tl.keys.size;
  toast(n ? `Pasted ${n} keyframe${n > 1 ? 's' : ''} at ${fmtT(tl.t)}${skipped.size ? ` (not ${[...skipped].join(', ').toLowerCase()}: this layer doesn't have ${skipped.size > 1 ? 'them' : 'it'})` : ''}.`
    : skipped.size ? `This layer doesn't have ${[...skipped].join(', ').toLowerCase()}.` : 'Nothing pasted: those layers aren\'t in this scene.');
  return true;
}
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || running || typing(e) || pen) return;
  if (!window.getSelection()?.isCollapsed) return; // (text selected on the page: the browser copies that)
  const key = e.key.toLowerCase();
  if ((key === 'c' || key === 'x') && tl.keys.size) { if (copyKeys({ cut: key === 'x' })) e.preventDefault(); }
  else if (key === 'v' && keyClip) { if (pasteKeys()) e.preventDefault(); }
});

// ---- the selected layer ----
/** Select a layer by its key ('p:<cast id>' or 'a:<art id>'): a puppet shows its script, art its properties. */
/** Rename a piece of art in place, in its row of the timeline: Enter or clicking away keeps it, Escape doesn't, empty goes back to its own name. */
function renameLayer(L, nm) {
  if (L.kind !== 'art' || !canEdit(L) || $('.tl-rename', nm)) return;
  const label = $('.tl-label', nm), p = L.art;
  const inp = Object.assign(document.createElement('input'), { className: 'tl-rename', value: artName(p), placeholder: artDefaultName(p), spellcheck: false,
    title: 'Its name in the timeline, and what [show …] and [hide …] call it in a puppet\'s actions. Enter to keep, Escape to cancel; empty goes back to its own name' });
  label.hidden = true; label.after(inp);
  nm.draggable = false; // (so the text can be selected with the mouse)
  inp.focus(); inp.select();
  let done = false;
  const finish = (keep) => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (keep && v !== artName(p)) { if (v && v !== artDefaultName(p)) p.name = v; else delete p.name; saveSoon(); }
    inp.remove(); label.hidden = false; nm.draggable = !L.item.locked;
    renderTimeline(); renderArtProps();
  };
  inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); };
  inp.onblur = () => finish(true);
  for (const ev of ['click', 'dblclick', 'mousedown', 'pointerdown']) inp.addEventListener(ev, (e) => e.stopPropagation());
}

function selectLayer(key) {
  const L = key && layerOf(scene, key);
  if (L) tl.anchor = key;
  tl.multi.clear(); // (drawArtSel, below, takes their outlines off the stage)
  if (tl.sel !== (L ? key : null)) {
    tl.keys.clear(); refreshKeySel();
    editorFlush();
    const c = tl.clip; tl.clip = null;
    if (c && !c.text.trim()) dropClip(c);
  }
  tl.sel = L ? key : null;
  if (L) { dock?.front('script'); dock?.front('properties'); } // if these panels are tabs behind another, bring them forward
  artSel = L?.kind === 'art' ? L.art.id : null;
  drawArtSel();
  syncSel();
  renderDetail();
}
function syncSel(picked = isPicked) {
  $$('#tl-grid [data-key]').forEach((n) => n.classList.toggle('sel', picked(n.dataset.key)));
  $$('#tl-grid .tl-bar').forEach((n) => n.classList.toggle('sel', picked(n.dataset.key)));
}
/* ---- several layers at once (the timeline): tl.multi holds their keys, two or more, and tl.sel is null then, so what works on the selected layer
 * leaves them alone. A click selects one (as before), ⌘/Ctrl-click adds or takes away one, Shift-click selects from the last one clicked (tl.anchor) down
 * or up to this one, and a drag on the empty part of the layer rows selects the layers whose bars it touches. Dragging a bar of one of them moves them all
 * in time; the eye and the lock on one of their rows, L, the arrows and Delete act on all of them; the Properties panel says how many there are. */
const selKeys = () => (tl.multi.size ? [...tl.multi] : tl.sel ? [tl.sel] : []);
const isPicked = (key) => tl.sel === key || tl.multi.has(key);
const multiLayers = () => (scene ? [...tl.multi].map((k) => layerOf(scene, k)).filter(Boolean) : []);
/** Select these layers: none or one (as a click does), or several. */
function selectLayers(keys) {
  keys = [...new Set(keys)].filter((k) => scene && layerOf(scene, k));
  if (keys.length < 2) { selectLayer(keys[0] || null); return; }
  const anchor = tl.anchor;
  if (tl.sel || tl.multi.size) selectLayer(null); // (lets the one layer go as usual: its keyframes, its clip, its script)
  tl.multi = new Set(keys); tl.anchor = anchor;
  syncSel(); renderDetail(); drawArtSel();
}
/** A click on a layer's row or bar with Shift, ⌘ or Ctrl held. */
function pickLayer(e, key) {
  const add = e.metaKey || e.ctrlKey;
  if (e.shiftKey) {
    const order = tlRows().map((L) => L.key), a = order.indexOf(tl.anchor ?? tl.sel), b = order.indexOf(key);
    if (a < 0 || b < 0) { selectLayer(key); return; }
    const range = order.slice(Math.min(a, b), Math.max(a, b) + 1);
    selectLayers(add ? [...selKeys(), ...range] : range);
    return;
  }
  const cur = selKeys();
  selectLayers(cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]);
  if (tl.multi.size) tl.anchor = key;
}
/** Layers that went away (taken out, undone) leave the selection; one left is just selected. (Called while the timeline is drawn.) */
function pruneMulti() {
  if (!tl.multi.size) return;
  for (const k of tl.multi) if (!scene || !layerOf(scene, k)) tl.multi.delete(k);
  if (tl.multi.size < 2) { const k = [...tl.multi][0] || null; tl.multi.clear(); queueMicrotask(() => selectLayer(k)); }
}
/** Pointer down on the empty part of a layer's row: a click selects the layer (with Shift / ⌘ as pickLayer does); a drag draws a box, and the layers whose
 * bars it touches are selected (added to the selection with Shift / ⌘ / Ctrl). */
function layerMarquee(e, tr, L) {
  if (e.button !== 0 || e.target !== tr) return;
  e.preventDefault();
  const grid = $('#tl-grid'), scroll = $('#tl-scroll'), add = e.shiftKey || e.metaKey || e.ctrlKey, base = add ? selKeys() : [];
  const x0 = e.clientX, y0 = e.clientY, g0 = grid.getBoundingClientRect(), sx0 = x0 - g0.left, sy0 = y0 - g0.top;
  let box = null, last = null, picked = new Set(base);
  const update = (ev) => {
    const g = grid.getBoundingClientRect();
    const x1 = Math.max(TL_NAME_W, Math.min(g.width, ev.clientX - g.left)), y1 = Math.max(TL_RULER, Math.min(g.height, ev.clientY - g.top));
    const l = Math.min(sx0, x1), t = Math.min(sy0, y1), w = Math.abs(x1 - sx0), h = Math.abs(y1 - sy0);
    Object.assign(box.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px' });
    picked = new Set(base);
    for (const b of grid.querySelectorAll('.tl-bar')) {
      const r = b.getBoundingClientRect(), bl = r.left - g.left, bt = r.top - g.top;
      if (bl > l + w || bl + r.width < l || bt > t + h || bt + r.height < t) continue;
      picked.add(b.dataset.key);
    }
    syncSel((k) => picked.has(k));
  };
  const move = (ev) => {
    last = ev;
    if (!box) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      box = document.createElement('div'); box.className = 'tl-marquee'; grid.appendChild(box);
    }
    const r = scroll.getBoundingClientRect(), edge = 24; // near an edge of the scrolling area, it scrolls
    const dx = ev.clientX < r.left + TL_NAME_W + edge ? -12 : ev.clientX > r.right - edge ? 12 : 0, dy = ev.clientY < r.top + TL_RULER + edge ? -12 : ev.clientY > r.bottom - edge ? 12 : 0;
    if (dx || dy) { scroll.scrollLeft += dx; scroll.scrollTop += dy; }
    update(ev);
  };
  const onScroll = () => { if (box && last) update(last); };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); scroll.removeEventListener('scroll', onScroll);
    if (box) { box.remove(); const keys = tlRows().map((x) => x.key).filter((k) => picked.has(k)); selectLayers(keys); return; } // (in the explorer's order)
    if (add) pickLayer(e, L.key); else selectLayer(L.key); // just a click
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); scroll.addEventListener('scroll', onScroll);
}
/** Drag the bar of one of several selected layers: the body moves them all in time, an edge moves all their ins (or outs) by as much. Locked ones stay.
 * A click without a drag selects just that layer. */
function manyBarDrag(e, bar, L) {
  const { end, view, pps } = tl.cur, fixed = scene.duration > 0, lim = fixed ? end : view;
  const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'move', x0 = e.clientX;
  const moving = multiLayers().filter(canEdit).map((M) => { const a0 = rawIn(M.item); return { M, item: M.item, a0, b0: Math.max(a0, M.item.out > 0 ? +M.item.out : end), outDefault: !(M.item.out > 0) }; });
  let lo = -Infinity, hi = Infinity; // how far they may go together
  for (const o of moving) {
    if (mode === 'l') { lo = Math.max(lo, -3600 - o.a0); hi = Math.min(hi, Math.min(o.b0, lim) - 0.1 - o.a0); }
    else if (mode === 'r') { lo = Math.max(lo, Math.max(o.a0, 0) + 0.1 - o.b0); hi = Math.min(hi, 3600 - o.b0); }
    else { lo = Math.max(lo, 0.1 - (o.b0 - o.a0) - o.a0); hi = Math.min(hi, lim - 0.1 - o.a0); }
  }
  grab(bar, e);
  let changed = false, moved = false;
  const move = (ev) => {
    if (!moved && Math.abs(ev.clientX - x0) < 3) return;
    moved = true;
    const d = lo <= hi ? Math.max(lo, Math.min(hi, r1((ev.clientX - x0) / pps))) : 0;
    for (const o of moving) {
      let a = o.a0, b = o.b0;
      if (mode === 'l') a = r1(o.a0 + d); else if (mode === 'r') b = r1(o.b0 + d); else { a = r1(o.a0 + d); b = r1(o.b0 + d); }
      if (a === rawIn(o.item) && b === Math.max(a, o.item.out > 0 ? +o.item.out : end)) continue;
      changed = true;
      if (Math.abs(a) > 0.04) o.item.in = a; else delete o.item.in;
      if (fixed ? Math.abs(b - end) < 0.04 : o.outDefault && Math.abs(b - o.b0) < 0.04) delete o.item.out; else o.item.out = b;
      const el = $(`#tl-grid .tl-bar[data-key="${o.M.key}"]`);
      if (el) { el.style.left = a * pps + 'px'; el.style.width = Math.max(4, (b - a) * pps) + 'px'; }
    }
    applyPresence();
  };
  const up = () => {
    bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
    if (changed) { save(); renderTimeline(); renderComposer(); }
    else if (!moved) selectLayer(L.key);
  };
  bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
}
/** Show (on false) or hide (on true) these layers. */
function hideMany(Ls, on) {
  if (running || !Ls.length) return;
  for (const L of Ls) if (on) L.item.off = true; else delete L.item.off;
  save(); showArt(scene); renderTimeline(); renderDetail(); drawArtSel();
}
function lockMany(Ls, on) {
  if (running || !Ls.length) return;
  for (const L of Ls) if (on) { L.item.locked = true; for (const [k, o] of tl.keys) if (o.L.item === L.item) tl.keys.delete(k); } else delete L.item.locked;
  save(); renderTimeline(); renderDetail(); drawArtSel();
}
/** Take these layers out of the scene (not the locked ones). Asks first if a puppet among them has lines or actions here. */
async function removeMany(Ls) {
  if (!scene || running) return;
  editorFlush();
  const go = Ls.filter(canEdit), kept = Ls.length - go.length, sc = scene;
  if (!go.length) { toast('They are locked: unlock them first (L).'); return; }
  const talk = go.filter((L) => L.kind === 'puppet' && laneOf(sc, L.cast.id)?.clips?.some((c) => c.text.trim()));
  if (talk.length && !(await ui.confirm(`Take ${go.length} layers out of this scene? ${talk.map((L) => L.cast.name).join(', ')} ${talk.length === 1 ? 'has' : 'have'} lines or actions here; those are deleted.`, { title: 'Remove from scene', ok: 'Remove', danger: true }))) return;
  if (scene !== sc) return;
  const keys = new Set(go.map((L) => L.key));
  sc.art = (sc.art || []).filter((p) => !keys.has('a:' + p.id));
  sc.lanes = sc.lanes.filter((l) => !keys.has('p:' + l.who));
  sc.layers = (sc.layers || []).filter((k) => !keys.has(k));
  for (const k of keys) tl.multi.delete(k);
  if (tl.multi.size < 2) { const k = [...tl.multi][0] || null; tl.multi.clear(); tl.sel = k; artSel = k?.startsWith('a:') ? k.slice(2) : null; }
  save(); showArt(sc); renderTimeline(); renderDetail(); renderComposer(); drawArtSel();
  if (kept) toast(`${kept} locked layer${kept === 1 ? ' was' : 's were'} kept.`);
}
/** The right-click menu of a row of several selected layers. */
function multiMenu(at) {
  const many = multiLayers();
  if (!many.length || running) return;
  const off = many.every((L) => L.item.off), locked = many.every(isLocked);
  menuAt(at, [
    { note: `${many.length} layers` },
    { label: off ? 'Show layers' : 'Hide layers', run: () => hideMany(many, !off) },
    { label: locked ? 'Unlock' : 'Lock', run: () => lockMany(many, !locked) },
    null,
    { label: 'Take out of this scene', danger: true, run: () => removeMany(many) },
  ]);
}
/** The Properties panel while several layers are selected: how many, which, and what can be done to all of them. */
function renderMultiProps(many) {
  const box = $('#layer-props'), off = many.every((L) => L.item.off), locked = many.every(isLocked);
  box.innerHTML = `<div class="multi-props"><h4>${many.length} layers selected</h4><ul></ul><div class="multi-acts"><button class="small" data-a="off"></button><button class="small" data-a="lock"></button><button class="small danger-text" data-a="x">Take out of scene</button></div><p class="hint">Drag one of their bars to move them all in time; the arrow keys nudge them on the stage (Shift: further); L locks them; Delete takes them out. ⌘/Ctrl-click a layer to add or drop it, Shift-click to select a range.</p></div>`;
  const ul = $('ul', box);
  for (const L of tlRows().filter((x) => tl.multi.has(x.key))) {
    const li = document.createElement('li');
    li.textContent = layerName(L) + (L.item.locked ? ' 🔒' : '') + (L.item.off ? ' (hidden)' : '');
    li.title = 'Select just this one';
    li.onclick = () => selectLayer(L.key);
    ul.appendChild(li);
  }
  const b = (a) => $(`[data-a="${a}"]`, box);
  b('off').textContent = off ? 'Show all' : 'Hide all'; b('off').onclick = () => hideMany(many, !off);
  b('lock').textContent = locked ? 'Unlock all' : 'Lock all'; b('lock').onclick = () => lockMany(many, !locked);
  b('x').onclick = () => removeMany(many);
  b('x').disabled = locked || running; b('off').disabled = b('lock').disabled = running;
}
/** On the stage, an outline (no handles) round each of several selected layers. */
function drawMultiSel() {
  const els = (drawMultiSel.els ||= []); // (kept on the function: drawArtSel can run before this part of the file has)
  const many = running ? [] : multiLayers(), SW = stageEl.clientWidth, SH = stageEl.clientHeight;
  const boxes = [];
  for (const L of many) {
    if (L.item.off || (L.kind === 'art' && artShown !== scene)) continue;
    const b = layerBox(L);
    if (b) boxes.push({ ...b, lock: isLocked(L) });
  }
  while (els.length < boxes.length) { const d = document.createElement('div'); d.className = 'art-sel multi-sel'; artSelEl.after(d); els.push(d); }
  els.forEach((d, i) => {
    const b = boxes[i];
    d.hidden = !b;
    if (!b) return;
    d.classList.toggle('locked', b.lock);
    Object.assign(d.style, { left: b.cx + 'px', top: b.cy + 'px', width: b.w + 'px', height: b.h + 'px', transform: `translate(-50%, -50%) rotate(${b.rot}deg)` });
  });
}

/** Draw the details of the selected layer: a puppet's script in the Script panel, its properties (or a piece of art's) in the Properties panel. */
function renderDetail() {
  editorFlush();
  for (const x of laneEds) x.dispose();
  laneEds = []; activeLane = null;
  const box = $('#lanes'), L = tl.sel && scene ? layerOf(scene, tl.sel) : null;
  box.innerHTML = '';
  $('#layer-props').innerHTML = '';
  const many = scene && !L ? multiLayers() : [];
  if (many.length > 1) {
    $('#props-hint').hidden = $('#palette').hidden = $('#art-props').hidden = true;
    $('#tl-hint').hidden = false; $('#tl-hint').textContent = `${many.length} layers are selected. Select just one of them to script it.`;
    renderMultiProps(many);
    return;
  }
  $('#props-hint').hidden = !!L;
  $('#palette').hidden = L?.kind !== 'puppet';
  $('#tl-hint').hidden = L?.kind === 'puppet';
  $('#tl-hint').textContent = !scene ? '' : L?.kind === 'art' ? 'A piece of art has no script: place and size it in the Properties panel.' : tlRows().length ? 'Select a puppet in the scene explorer to script what it says and does, or a piece of art to place and size it.' : 'Drag puppets and art into the scene from Assets, then select one to work on it.';
  if (L?.kind === 'art') { renderArtProps(); return; }
  $('#art-props').hidden = true;
  if (L?.kind === 'puppet') mountLane(box, $('#layer-props'), laneOf(scene, L.cast.id), L.cast);
}
/** A Properties box (it folds, and stays folded) with a layer's four properties in it. */
function propsBox(L, extra) {
  const det = document.createElement('details');
  det.className = 'props-box'; det.open = settings.propsOpen !== false;
  det.innerHTML = '<summary title="Position, scale, rotation and opacity. The stopwatch makes one animate: then each change at the playhead sets a keyframe">Properties</summary>';
  det.appendChild(propsBlock(L));
  if (extra) det.appendChild(extra);
  det.ontoggle = () => { if (det.open !== (settings.propsOpen !== false)) remember('propsOpen', det.open); };
  return det;
}
/** What only a puppet has besides the four properties: one of the nine spots as its place, and back to the cast's home. */
function puppetExtras(L) {
  const lane = L.item, c = L.cast, el = document.createElement('div');
  el.className = 'prop-extra';
  el.innerHTML = `<label class="tl-field" title="Where it stands when the scene starts: its home, one of the nine spots, or a free place (dragged on the stage, or typed as Position). Not while its position is animated">Place <select id="pl-spot"></select></label>
    <button type="button" class="small" id="pl-reset" title="Back to the cast member's home spot and size in this scene (taking out the position and scale keyframes, if it has any)">Reset to home</button>`;
  const spot = $('#pl-spot', el), reset = $('#pl-reset', el);
  setOptions(spot, [{ value: '', label: 'Home' }, ...STAGE_SPOTS.map((n) => ({ value: n, label: ACTION.label('', n) })), { value: 'custom', label: 'Custom' }], '');
  const sync = () => {
    const custom = Number.isFinite(lane.x) && Number.isFinite(lane.y), anim = isAnimated(lane, 'pos');
    spot.value = anim || custom ? 'custom' : lane.spot || '';
    spot.disabled = anim || !canEdit(L);
    reset.hidden = !(lane.scale || custom || lane.spot || anim || isAnimated(lane, 'scale'));
  };
  spot.onchange = () => {
    if (!canEdit(L) || isAnimated(lane, 'pos')) return sync();
    if (spot.value === 'custom') return setProp(L, 'pos', valueAt(L, 'pos', tl.t));
    delete lane.x; delete lane.y;
    if (spot.value) lane.spot = spot.value; else delete lane.spot;
    const a = actors.get(c.id);
    if (a) { a.over = laneOver(lane); a.overOn = !!a.over; }
    propChanged(L);
  };
  reset.onclick = async () => {
    if (!canEdit(L)) return;
    const n = keysOf(lane, 'pos').length + keysOf(lane, 'scale').length;
    if (n && !(await ui.confirm(`Back to home also takes out the ${n} position and scale keyframe${n > 1 ? 's' : ''} of ${c.name} in this scene.`, { title: 'Reset to home', ok: 'Reset', danger: true }))) return;
    delete lane.x; delete lane.y; delete lane.spot; delete lane.scale;
    for (const p of ['pos', 'scale']) if (lane.anim) delete lane.anim[p];
    if (lane.anim && !Object.keys(lane.anim).length) delete lane.anim;
    for (const [k, o] of tl.keys) if (o.L.item === lane && (o.prop === 'pos' || o.prop === 'scale')) tl.keys.delete(k);
    const a = actors.get(c.id);
    if (a) a.over = null;
    if (a && !running) a.goHome();
    propChanged(L, { keys: true });
  };
  propViews.add({ el: spot, sync });
  sync();
  return el;
}
/** The selected puppet: in the Script panel the selected clip's text (or, with none selected, a list of its clips); in the Properties panel its time
 *  in the scene and its properties. */
function mountLane(box, pbox, lane, c) {
  const clip = tl.clip && lane.clips?.includes(tl.clip) ? tl.clip : null;
  const el = document.createElement('div');
  el.className = 'lane';
  el.innerHTML = `
    <div class="lane-head">
      <span class="cast-swatch"></span><b class="lane-who"></b>
      <span class="lane-note"></span>
      ${clip ? `<label class="tl-field" title="When it starts, in seconds from the start of the scene">At <input type="number" id="clip-t" min="0" step="0.1"> s</label>
      <span class="tl-field clip-voice" ${clip.kind === 'say' ? '' : 'hidden'}>Voice </span>
      <button type="button" class="small clip-del" title="Delete this clip (Delete)">✕</button>` : ''}
    </div>
    ${clip ? '<div class="editor-wrap lane-wrap"><div class="lane-script"></div></div>' : '<div class="clip-list"></div>'}`;
  const pel = document.createElement('div'); // its time in the scene and its properties, in the Properties panel
  pel.className = 'lane-props';
  pel.innerHTML = `
    <div class="lane-head">
      <span class="cast-swatch"></span><b class="lane-who"></b>
      <label class="tl-field" title="When it comes on stage, in seconds from the start of the scene (below 0: before the scene starts, so it is already partway in)">In <input type="number" id="tl-in" step="0.1"> s</label>
      <label class="tl-field" title="When it leaves (cut mid-sentence if a clip is still running). Empty: it stays to the end of the scene">Out <input type="number" id="tl-out" min="0" step="0.1" placeholder="end"> s</label>
    </div>
    <div class="lock-note" hidden>🔒 Locked: its script and properties can't be changed. Unlock it in the timeline (L).</div>`;
  for (const q of [el, pel]) {
    $('.cast-swatch', q).style.filter = `hue-rotate(${c.hue || 0}deg)`;
    $('.lane-who', q).textContent = c.name;
  }
  const setSpanField = () => {
    if (!canEdit(layerOf(scene, 'p:' + c.id))) return;
    const a = parseFloat($('#tl-in', pel).value) || 0, o = parseFloat($('#tl-out', pel).value);
    if (a !== 0) lane.in = r1(a); else delete lane.in;
    if (o > a) lane.out = r1(o); else delete lane.out;
    save(); renderTimeline(); renderComposer(); applyPresence();
  };
  $('#tl-in', pel).value = rawIn(lane); $('#tl-out', pel).value = lane.out > 0 ? +lane.out : '';
  $('#tl-in', pel).onchange = setSpanField; $('#tl-out', pel).onchange = setSpanField;
  const L = layerOf(scene, 'p:' + c.id), lock = isLocked(L);
  if (lock) $$('#tl-in, #tl-out', pel).forEach((n) => { n.disabled = true; });
  $('.lock-note', pel).hidden = !lock;
  const props = document.createElement('fieldset'); // (a locked layer's controls are all disabled with it)
  props.className = 'lock-fs'; props.disabled = lock;
  props.appendChild(propsBox(L, puppetExtras(L)));
  props.appendChild(habitsBox(L));
  props.appendChild(effectsBox(L));
  pel.appendChild(props);
  pbox.appendChild(pel);
  if (!clip) { // no clip selected: its clips, in time order, to pick one; and ways to make one
    $('.lane-note', el).textContent = `${(lane.clips || []).length} clip${(lane.clips || []).length === 1 ? '' : 's'}`;
    const list = $('.clip-list', el);
    list.innerHTML = `<div class="clip-add"><button type="button" class="small" data-k="say">+ Line at the playhead</button><button type="button" class="small" data-k="act">+ Actions at the playhead</button></div>
      <p class="hint">Click a clip in the timeline to edit it. Double-click the 💬 Dialog or ✋ Actions row to add one at that time, or drag an action from the Actions panel onto the Actions row.</p>`;
    for (const b of $$('.clip-add button', list)) { b.disabled = lock; b.onclick = () => addClip(L, b.dataset.k, tl.t); }
    for (const k of lane.clips || []) {
      const row = document.createElement('button');
      row.type = 'button'; row.className = 'clip-row ' + k.kind + (clipPlays(lane, k) ? '' : ' off');
      row.innerHTML = `<span class="clip-at"></span><span class="clip-ic">${k.kind === 'say' ? '💬' : '✋'}</span><span class="clip-txt"></span>`;
      $('.clip-at', row).textContent = fmtT(k.t); $('.clip-txt', row).textContent = (k.voice ? '🎙 ' : '') + clipLabel(k);
      row.onclick = () => { setPlayhead(k.t); selectClip(L, k); };
      list.appendChild(row);
    }
    box.appendChild(el);
    return;
  }
  $('.lane-note', el).textContent = clip.kind === 'say' ? '💬 Line' : '✋ Actions';
  const at = $('#clip-t', el);
  at.value = clip.t; at.disabled = lock;
  at.onchange = () => { if (!canEdit(L)) return; clip.t = Math.max(0, r1(parseFloat(at.value) || 0)); at.value = clip.t; lane.clips.sort((x, y) => x.t - y.t); save(); renderTimeline(); renderComposer(); };
  $('.clip-del', el).disabled = lock;
  $('.clip-del', el).onclick = () => deleteClip(clip);
  $('.clip-voice', el).appendChild(voicePicker({
    value: clip.voice || '', disabled: lock, title: 'The voice of this line: the puppet\'s own, or another one for just this line',
    inherit: () => ({ label: `${c.name}'s voice`, id: c.voice?.elevenVoice || elevenDefault }),
    onPick: (id) => { if (!canEdit(L)) return; if (id) clip.voice = id; else delete clip.voice; save(); renderTimeline(); renderComposer(); },
  }));
  const ed = createScriptEditor($('.lane-script', el), {
    catalog: ACTION,
    placeholder: clip.kind === 'say' ? `What ${c.name} says, starting at ${fmtT(clip.t)}. Type [ for actions in the line.` : `What ${c.name} does at ${fmtT(clip.t)}: drag or click actions in from the Actions panel, or type [. Words make it a line.`,
  });
  loadingScene = true;
  try { ed.value = clip.text; } finally { loadingScene = false; }
  ed.readOnly = lock; // (a locked layer's clips can be read and played, not changed)
  const x = { lane, clip, ed, el, dispose: null };
  let barsT = 0;
  ed.el.addEventListener('input', () => {
    if (loadingScene) return;
    clip.text = ed.value;
    if (clip.kind === 'act' && wordCount(clip.text)) { clip.kind = 'say'; $('.lane-note', el).textContent = '💬 Line'; $('.clip-voice', el).hidden = false; } // words: it is a line now
    save();
    clearTimeout(cardT); cardT = setTimeout(renderComposer, 250);
    clearTimeout(barsT); barsT = setTimeout(() => { if (laneEds.includes(x)) renderTimeline(); }, 400); // its bar follows the words
  });
  for (const ev of ['focusin', 'pointerdown', 'keydown']) el.addEventListener(ev, () => { if (activeLane !== x) setActiveLane(x); });
  const offAc = attachAutocomplete(ed.el, ed.autocomplete);
  x.dispose = () => { clearTimeout(barsT); offAc(); ed.destroy(); pel.remove(); };
  laneEds.push(x);
  box.appendChild(el);
  setActiveLane(x);
}

// ---- layers: add, remove and reorder (the order is scene.layers, back to front) ----
/** Put a layer at a place in the order: `pos` = { key, before } relative to a row in the explorer (front is up), or in front. */
function placeLayer(sc, key, pos) {
  const disp = sceneLayers(sc).map((L) => L.key).reverse().filter((k) => k !== key); // front first
  const i = pos ? disp.indexOf(pos.key) : -1;
  disp.splice(i < 0 ? (pos ? disp.length : 0) : pos.before ? i : i + 1, 0, key);
  sc.layers = disp.reverse();
}
function addPuppetToScene(castId, { pos, t } = {}) {
  const c = castOf(castId);
  if (!scene || !c || running) return;
  editorFlush();
  if (!laneOf(scene, c.id)) {
    const lane = { id: uid(), who: c.id, clips: [] };
    if (t > 0.04) lane.in = r1(t);
    scene.lanes.push(lane);
    placeLayer(scene, 'p:' + c.id, pos);
    save(); renderComposer();
  }
  showArt(scene); renderTimeline(); selectLayer('p:' + c.id);
}
async function removeLayer(L) {
  if (!scene || !canEdit(L)) return;
  if (L.kind === 'art') return removeArt(L.art.id);
  editorFlush();
  const lane = laneOf(scene, L.cast.id);
  if (lane?.clips?.some((c) => c.text.trim()) && !(await ui.confirm(`Take ${L.cast.name} out of this scene? Its lines and actions here are deleted.`, { title: 'Remove from scene', ok: 'Remove', danger: true }))) return;
  scene.lanes = scene.lanes.filter((l) => l !== lane);
  scene.layers = (scene.layers || []).filter((k) => k !== L.key);
  if (tl.sel === L.key) tl.sel = null;
  save(); showArt(scene); renderTimeline(); renderDetail(); renderComposer();
}
/** Drag and drop in the timeline: rows reorder; a drawing or a puppet from the library comes in at that place (and time). */
const LAYER_MIME = 'application/x-edgar-layer', PUPPET_MIME = 'application/x-edgar-puppet', AUDIO_MIME = 'application/x-edgar-audio';
const dropClear = () => $$('#tl-grid .drop-before, #tl-grid .drop-after, #timeline.drop').forEach((n) => n.classList.remove('drop-before', 'drop-after', 'drop'));
function dropTarget(e) { // the row under the pointer, and whether it is the upper half (a property row counts as the end of its layer's block)
  const cell = e.target.closest?.('#tl-grid [data-key]');
  if (!cell) return null;
  const r = cell.getBoundingClientRect(), prop = ['tl-prop', 'tl-ptrack', 'tl-ctrack'].some((k) => cell.classList.contains(k)); // (a puppet's clip rows too)
  return { key: cell.dataset.key, before: !prop && e.clientY < r.top + r.height / 2, cell, prop };
}
/** The cells that show where a drop will go: the layer's row, or the last of its property rows. */
function dropCells(d) {
  const all = [...d.cell.parentNode.querySelectorAll(`[data-key="${d.key}"]`)], layer = all.filter((n) => !['tl-prop', 'tl-ptrack', 'tl-ctrack'].some((k) => n.classList.contains(k)));
  return d.prop ? all.slice(-2) : layer;
}
{
  const grid = $('#tl-grid');
  const kinds = (e) => { const t = [...e.dataTransfer.types]; return { layer: t.includes(LAYER_MIME), art: t.includes(ART_MIME), puppet: t.includes(PUPPET_MIME), audio: t.includes(AUDIO_MIME), files: t.includes('Files') }; };
  const any = (k) => k.layer || k.art || k.puppet || k.audio || k.files;
  /** The time under the pointer, from the time area (over the names column, or anywhere else: the start). */
  const dropTime = (e) => {
    if (e.target.closest?.('.tl-name, .tl-corner')) return 0;
    const x = e.clientX - grid.getBoundingClientRect().left - TL_NAME_W;
    return x > 0 ? Math.min(Math.max(0, tl.cur.end - 0.1), r1(x / tl.cur.pps)) : 0;
  };
  grid.addEventListener('dragstart', (e) => {
    const n = e.target.closest?.('.tl-name[data-key]');
    if (!n || !canEdit(layerOf(scene, n.dataset.key))) { e.preventDefault(); return; }
    e.dataTransfer.setData(LAYER_MIME, n.dataset.key); e.dataTransfer.effectAllowed = 'move';
    n.classList.add('dragging');
  });
  grid.addEventListener('dragend', () => { dropClear(); $$('#tl-grid .dragging').forEach((n) => n.classList.remove('dragging')); });
  $('#timeline').addEventListener('dragover', (e) => {
    const k = kinds(e);
    if (running || !any(k) || (k.layer && !grid.contains(e.target))) return;
    e.preventDefault(); e.dataTransfer.dropEffect = k.layer ? 'move' : 'copy';
    dropClear();
    const d = k.audio ? null : dropTarget(e); // a sound belongs to the show, not to a row
    if (d) dropCells(d).forEach((n) => n.classList.add(d.before ? 'drop-before' : 'drop-after'));
    else if (!k.layer) $('#timeline').classList.add('drop');
  });
  $('#timeline').addEventListener('dragleave', (e) => { if (!$('#timeline').contains(e.relatedTarget)) dropClear(); });
  $('#timeline').addEventListener('drop', (e) => {
    const k = kinds(e), d = dropTarget(e);
    dropClear();
    if (running || !scene || !any(k)) return;
    e.preventDefault(); e.stopPropagation();
    if (k.files) { // from the computer: the art goes in the scene here (and the sound becomes a track)
      const files = [...e.dataTransfer.files], at = d ? { key: d.key, before: d.before } : null;
      importFiles(files, { pos: at, t: dropTime(e) });
      return;
    }
    if (k.audio) { // tracks belong to the show and play under whole scenes: it starts at this scene
      const f = soundFiles.find((x) => x.file === e.dataTransfer.getData(AUDIO_MIME));
      if (f) { addTrack(f, { quiet: true }); toast(`Added "${f.name}" as a track from scene ${sceneIndex() + 1}. Tracks play under whole scenes: drag the ends of its bar in the Scenes panel.`); }
      return;
    }
    const rows = tlRows(), last = rows[rows.length - 1]?.key;
    const pos = d ? { key: d.key, before: d.before } : k.layer ? last && { key: last, before: false } : null; // empty space: the back (a reorder) or the front (new)
    const t = k.layer ? 0 : dropTime(e); // in the time area, it comes in at that time
    if (k.layer) {
      const key = e.dataTransfer.getData(LAYER_MIME);
      if (!key || !pos || pos.key === key || !canEdit(layerOf(scene, key))) return;
      placeLayer(scene, key, pos);
      save(); showArt(scene); renderTimeline();
    } else if (k.puppet) addPuppetToScene(e.dataTransfer.getData(PUPPET_MIME), { pos, t });
    else addArt(e.dataTransfer.getData(ART_MIME), { pos, t });
  });
}
// ---- the run time, zoom ----
$('#tl-duration').addEventListener('input', () => {
  if (!scene) return;
  const v = parseFloat($('#tl-duration').value);
  if (!(v > 0)) return;
  scene.duration = Math.min(3600, Math.max(0.5, v));
  $('#tl-auto').checked = false; $('#tl-duration').classList.remove('auto');
  save(); renderComposer(); clearTimeout(tl.durT); tl.durT = setTimeout(() => { renderTimeline(); applyPresence(); }, 350);
});
$('#tl-duration').addEventListener('change', () => { renderTimeline(); });
$('#tl-auto').addEventListener('change', (e) => {
  if (!scene) return;
  if (e.target.checked) delete scene.duration; else scene.duration = Math.max(1, +runLen(scene).toFixed(1));
  save(); renderTimeline(); renderComposer(); applyPresence();
});
$('#tl-zoom').addEventListener('input', (e) => { tl.pps = +e.target.value; remember('tlZoom', tl.pps); renderTimeline(); });
$('#btn-tl-stop').onclick = () => addStop(tl.t);
$('#btn-tl-ev').onclick = (e) => stageEventMenu(e.currentTarget);
$('#btn-tl-look').onclick = (e) => lookMenu(e.currentTarget);
$('#btn-tl-fit').onclick = () => { tl.pps = tl.fit = 0; remember('tlZoom', 0); renderTimeline(); };
$('#btn-tl-lock').onclick = (e) => menuAt(e.currentTarget, [{ label: '🔒 Lock all layers', run: () => lockAll(true) }, { label: '🔓 Unlock all layers', run: () => lockAll(false) }]);
new ResizeObserver(() => { if (!tl.pps && scene) { clearTimeout(tl.fitT); tl.fitT = setTimeout(() => { tl.fit = 0; renderTimeline(); }, 120); } }).observe($('#tl-scroll'));

/** The editor's view of the scene at the playhead: who is in it (faint when they are out of their in / out) and the art. */
function applyPresence(sc = scene, t = tl.t) {
  if (running) return;
  sc = comp.scenes.includes(sc) ? sc : null;
  for (const a of actors.values()) {
    const lane = laneOf(sc, a.cast.id);
    a.setPresence(!sc ? 'on' : !lane ? 'off' : t >= spanIn(lane) - 1e-6 && (!(lane.out > 0) || t < lane.out) ? 'on' : 'ghost');
  }
  for (const [id, el] of artEls) { const p = artShown?.art?.find((q) => q.id === id); if (p) { artLook(el, p); placeArt(el, p, t); } }
  drawStageEvents(sc, t);
  for (const a of actors.values()) { // what the properties make of each puppet at this time
    const lane = laneOf(sc, a.cast.id);
    a.setProps(lane ? puppetProps({ kind: 'puppet', cast: a.cast, item: lane }, t) : {});
    applyHabits(a, lane);
  }
  drawTransFx(sc && sc === artShown ? sc : null, t);
}

function selectScene(s) {
  editorFlush();
  if (tl.clip && !tl.clip.text.trim()) dropClip(tl.clip); // (a new clip left empty)
  scene = s || comp.scenes[0] || null;
  tl.t = 0; tl.sel = null; tl.multi.clear(); tl.anchor = null; tl.clip = null; tl.fit = 0; artSel = null; tl.keys.clear(); selectedTrack = null; // (the Scenes panel shows the scene's settings, not a track's)
  $('#scene-name').value = scene ? scene.name : '';
  $('#scene-name').disabled = !scene;
  remember('scene', scene?.id || null);
  if (!running) { artLive.clear(); showArt(scene); syncOver(scene, { place: true }); }
  renderTimeline();
  renderDetail();
  renderSceneHead();
  renderTrigger();
  renderSceneTrans();
  renderComposer();
  renderArtPanel();
  renderTrackEdit();
}
function triggerText(t = { type: 'click' }) {
  return t.type === 'auto' ? 'then automatically' : t.type === 'delay' ? `then after ${+t.delay || 0}s` : 'then on click';
}
function renderSceneHead() {
  $('#scene-num').textContent = scene ? `Scene ${sceneIndex() + 1}` : 'No scenes yet';
  $('#scene-trigger-badge').textContent = scene ? triggerText(scene.trigger) : '';
}
$('#scene-name').addEventListener('input', () => { if (!scene) return; scene.name = $('#scene-name').value; save(); renderConfigHead(); clearTimeout(cardT); cardT = setTimeout(renderComposer, 150); });
$('#scene-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); (activeLane || laneEds[0])?.ed.focus(); } });
$('#scene-trigger-badge').onclick = () => focusConfig();

// ---- trigger (the selected scene's settings in the Scenes panel) ----
function renderTrigger() {
  const t = scene?.trigger || { type: 'click', delay: 2 };
  $$('#trigger-pick input[name=trigger]').forEach((r) => { r.checked = r.value === t.type; r.disabled = !scene; });
  $('#trigger-delay').value = t.delay ?? 2;
}
$('#trigger-pick').addEventListener('change', (e) => {
  if (!scene) return;
  const type = $('#trigger-pick input[name=trigger]:checked')?.value || 'click';
  scene.trigger = { type, delay: Math.max(0, parseFloat($('#trigger-delay').value) || 0) };
  if (e.target.id === 'trigger-delay') { scene.trigger.type = 'delay'; renderTrigger(); }
  save(); renderSceneHead(); renderComposer();
});
$('#trigger-delay').addEventListener('input', (e) => $('#trigger-pick').dispatchEvent(new Event('change', { bubbles: true })) || e);

// ---- the transition into the selected scene (in the Scenes panel) ----
const transPick = $('#sc-trans-pick');
for (const [k, label] of SCENE_TRANS) {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.k = k; b.title = SCENE_TRANS_HELP[k]; b.setAttribute('role', 'radio');
  b.innerHTML = `<span class="st-ic">${SCENE_TRANS_ICON[k]}</span><span class="st-l">${label}</span>`;
  b.onclick = () => {
    if (!scene) return;
    if (k === 'none') delete scene.transition;
    else scene.transition = { type: k, dur: scene.transition?.type === k ? scene.transition.dur : SCENE_TRANS_DUR[k], dir: scene.transition?.dir };
    cleanSceneTrans(scene);
    save(); renderSceneTrans(); renderComposer();
    if (k !== 'none') previewSceneTrans(scene);
  };
  transPick.appendChild(b);
}
$('#sc-trans-dir').innerHTML = SCENE_DIRS.map(([d, l]) => `<option value="${d}">${l}</option>`).join('');
function renderSceneTrans() {
  const x = sceneTrans(scene), type = x?.type || 'none';
  for (const b of transPick.children) { b.classList.toggle('on', b.dataset.k === type); b.setAttribute('aria-checked', b.dataset.k === type); b.disabled = !scene; }
  $('#sc-trans-opts').hidden = !x;
  $('#sc-trans-dir').hidden = !x || !transHasDir(x.type);
  if (x) { $('#sc-trans-dir').value = x.dir || 'right'; $('#sc-trans-dur').value = x.dur; }
  renderStageFx();
}
$('#sc-trans-dir').onchange = (e) => { const x = sceneTrans(scene); if (!x) return; x.dir = e.target.value; save(); previewSceneTrans(scene); };
$('#sc-trans-dur').onchange = (e) => { const x = sceneTrans(scene); if (!x) return; x.dur = +e.target.value; cleanSceneTrans(scene); save(); renderSceneTrans(); renderComposer(); };
$('#sc-trans-play').onclick = () => previewSceneTrans(scene);
$('#sc-trans-all').onclick = () => {
  const x = sceneTrans(scene);
  if (!x) return;
  for (const s of comp.scenes) s.transition = { ...x };
  save(); renderComposer();
  toast(`Every scene now comes in with ${SCENE_TRANS.find(([k]) => k === x.type)[1]}`);
};
/** Show a scene's transition on the stage in the editor: from the scene before (as it is near its end), or from black for the first. */
function previewSceneTrans(sc) {
  const x = sceneTrans(sc);
  if (!x || running || sc !== scene) return;
  const prev = comp.scenes[comp.scenes.indexOf(sc) - 1];
  endSceneTrans();
  let ghost;
  if (prev) {
    const t = prev.duration > 0 ? Math.max(0, prev.duration - 0.6) : 0;
    showArt(prev); syncOver(prev, { place: true }); applyPresence(prev, t);
    for (const [id, el] of artEls) { const p = prev.art?.find((q) => q.id === id); if (p) placeArt(el, p, t); }
    ghost = stageSnapshot();
    showArt(sc); syncOver(sc, { place: true }); applyPresence();
  } else ghost = stageSnapshot(true);
  for (const n of actorsEl.querySelectorAll('.stage-art')) if (!artEls.has(n.dataset.id)) n.remove(); // (the scene before's art, still fading out)
  for (const el of artEls.values()) el.style.transition = 'none';
  stageEl.appendChild(ghost);
  playSceneTrans(x, ghost).then(() => { for (const el of artEls.values()) el.style.transition = ''; });
}

// ---- scenes: add, duplicate, delete, reorder ----
function addScene(after = scene) {
  const s = newScene(`Scene ${comp.scenes.length + 1}`, '', comp.cast[0]?.id ?? null);
  const at = after ? comp.scenes.indexOf(after) + 1 : comp.scenes.length;
  comp.scenes.splice(at, 0, s);
  save(); selectScene(s);
  $('#scene-name').focus(); $('#scene-name').select();
}
function duplicateScene(s = scene) {
  if (!s) return;
  const copy = { ...structuredClone(s), id: uid(), name: s.name + ' (copy)' };
  comp.scenes.splice(comp.scenes.indexOf(s) + 1, 0, copy);
  save(); selectScene(copy);
}
async function deleteScene(s = scene) {
  if (!s) return;
  if (!(await ui.confirm(`Delete the scene "${s.name}"?`, { title: 'Delete scene', ok: 'Delete', danger: true }))) return;
  const k = comp.scenes.indexOf(s);
  // tracks that started or ended on it move to its neighbour
  const nb = comp.scenes[k + 1] || comp.scenes[k - 1];
  for (const t of comp.tracks) { if (t.from === s.id) { t.from = nb?.id; delete t.start; } if (t.to === s.id) { t.to = (comp.scenes[k - 1] || nb)?.id; delete t.end; } }
  comp.scenes.splice(k, 1);
  save();
  selectScene(comp.scenes[Math.min(k, comp.scenes.length - 1)] || null);
}
$('#btn-scene-add').onclick = () => addScene();
$('#btn-scene-dup').onclick = () => duplicateScene();
$('#btn-scene-del').onclick = () => deleteScene();

// ---- the composer: scenes in order, and audio tracks under the scenes they span ----
// cards run along a row when the panel is wide (docked top / bottom) and down a column when it is narrow (docked left / right)
const CARD_W = 168, CARD_H = 92, composerEl = $('#composer');
let vert = false;
const geo = () => (vert ? { len: CARD_H, gap: 8 } : { len: CARD_W, gap: 14 });
function detectOrientation() { const w = composerEl.clientWidth; if (w) vert = vert ? w < 580 : w < 520; }
new ResizeObserver(() => { const was = vert; detectOrientation(); if (vert !== was) renderComposer(); }).observe(composerEl);
const clean = (text) => String(text).replace(/\[[^\]]*\]\s*/g, '').replace(/\s+/g, ' ').trim();
/** A scene's words for its card: its lines in time order (with who says them when more than one puppet talks). */
const preview = (s) => {
  const lines = (s.lanes || []).flatMap((l) => (l.clips || []).filter((c) => c.kind === 'say' && clean(c.text)).map((c) => ({ t: c.t, who: l.who, text: clean(c.text) }))).sort((a, b) => a.t - b.t);
  const many = new Set(lines.map((x) => x.who)).size > 1;
  return lines.map((x) => (many ? `${castOf(x.who)?.name || '?'}: ` : '') + x.text).join(' · ');
};
let playingIndex = -1, selectedTrack = null, dock = null; // dock: the panel layout (see start, at the end)
function markPlaying(i) { playingIndex = i; $$('.scene-card').forEach((c, k) => c.classList.toggle('playing', k === i)); }

function renderComposer() {
  const row = $('#scene-row');
  row.innerHTML = '';
  detectOrientation();
  composerEl.classList.toggle('vert', vert);
  composerEl.style.setProperty('--card-w', CARD_W + 'px');
  composerEl.style.setProperty('--card-h', CARD_H + 'px');
  composerEl.style.setProperty('--gap', geo().gap + 'px');
  const before = (e, r) => (vert ? e.clientY < r.top + r.height / 2 : e.clientX < r.left + r.width / 2);
  comp.scenes.forEach((s, i) => {
    const card = document.createElement('div');
    card.className = 'scene-card' + (s === scene ? ' active' : '') + (i === playingIndex ? ' playing' : '');
    card.draggable = true;
    card.dataset.i = i;
    const t = s.trigger || { type: 'click' };
    const trig = t.type === 'auto' ? '⏵ auto' : t.type === 'delay' ? `⏱ ${+t.delay || 0}s` : '🖱 click';
    card.innerHTML = `<div class="sc-top"><span class="sc-num">${i + 1}</span><span class="sc-name"></span></div><div class="sc-text"></div><div class="sc-trig"></div>`;
    $('.sc-name', card).textContent = s.name || 'Untitled';
    $('.sc-text', card).textContent = preview(s) || '(actions only)';
    const st = sceneTrans(s);
    const nStops = sceneStops(s).length;
    $('.sc-trig', card).textContent = (st ? '✦ ' : '') + trig + (s.duration > 0 ? ` · ${+(+s.duration).toFixed(1)}s` : '') + (nStops ? ` · ⏸ ${nStops}` : '');
    if (st) card.dataset.trans = SCENE_TRANS.find(([k]) => k === st.type)[1];
    $('.sc-trig', card).title = 'How the show moves on after this scene: click to change it';
    card.title = `${s.name}\n${st ? `comes in with ${card.dataset.trans} (${st.dur} s), ` : ''}${s.duration > 0 ? `runs ${+(+s.duration).toFixed(1)} s, ` : ''}${nStops ? `holds at ${nStops} click stop${nStops === 1 ? '' : 's'}, ` : ''}${triggerText(t)}`;
    card.onclick = () => { if (s !== scene) selectScene(s); else if (selectedTrack) { selectedTrack = null; renderTracks(); renderTrackEdit(); } }; // (a card brings back the scene's settings)
    $('.sc-trig', card).onclick = (e) => { e.stopPropagation(); if (s !== scene) selectScene(s); else selectedTrack = null; renderTracks(); renderTrackEdit(); focusConfig(); };
    card.ondblclick = () => { $('#scene-name').focus(); $('#scene-name').select(); };
    card.oncontextmenu = (e) => { e.preventDefault(); selectScene(s); menuAt(card, [
      { label: 'Play this scene', run: () => run(i, { only: true }) },
      { label: 'Present from here', run: () => present(i) },
      null,
      { label: 'New scene after this', run: () => addScene(s) },
      { label: 'Duplicate', run: () => duplicateScene(s) },
      { label: 'Delete…', danger: true, run: () => deleteScene(s) },
    ]); };
    // drag to reorder
    card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-edgar-scene', String(i)); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
    card.addEventListener('dragend', () => { card.classList.remove('dragging'); $$('.scene-card').forEach((c) => c.classList.remove('drop-before', 'drop-after')); });
    card.addEventListener('dragover', (e) => {
      if (![...e.dataTransfer.types].includes('application/x-edgar-scene')) return;
      e.preventDefault();
      const r = card.getBoundingClientRect(), bf = before(e, r);
      $$('.scene-card').forEach((c) => c.classList.remove('drop-before', 'drop-after'));
      card.classList.add(bf ? 'drop-before' : 'drop-after');
    });
    card.addEventListener('drop', (e) => {
      const from = +e.dataTransfer.getData('application/x-edgar-scene');
      if (!Number.isFinite(from)) return;
      e.preventDefault();
      const r = card.getBoundingClientRect();
      let to = i + (before(e, r) ? 0 : 1);
      const [moved] = comp.scenes.splice(from, 1);
      if (from < to) to--;
      comp.scenes.splice(to, 0, moved);
      save(); renderComposer(); renderSceneHead();
    });
    row.appendChild(card);
  });
  const add = document.createElement('button');
  add.className = 'scene-add';
  add.textContent = '+';
  add.title = 'Add a scene at the end';
  add.onclick = () => addScene(comp.scenes[comp.scenes.length - 1]);
  row.appendChild(add);
  renderTracks();
}

function renderTracks() {
  const lanes = $('#track-lanes');
  lanes.innerHTML = '';
  const n = comp.scenes.length, { len, gap } = geo(), step = len + gap;
  const [at, along, coord] = vert ? ['top', 'height', 'clientY'] : ['left', 'width', 'clientX'];
  for (const t of comp.tracks) {
    const lane = document.createElement('div');
    lane.className = 'track-lane';
    lane.style[along] = Math.max(1, n) * step - gap + 'px';
    const bar = document.createElement('div');
    bar.className = 'track-bar' + (t === selectedTrack ? ' active' : '') + (soundFiles.some((f) => f.file === t.file) ? '' : ' missing');
    const place = ([a, b]) => { bar.style[at] = a * step + 'px'; bar.style[along] = (b - a + 1) * step - gap + 'px'; };
    place(n ? audio.span(t) : [0, 0]);
    bar.innerHTML = `<span class="grip l" title="Drag: the scene it starts at"></span><span class="tb-name"></span><span class="grip r" title="Drag: the scene it ends after"></span>`;
    $('.tb-name', bar).textContent = `♪ ${t.name}${t.loop ? ' ⟳' : ''}`;
    bar.title = `${t.name}: plays from scene ${audio.span(t)[0] + 1} to scene ${audio.span(t)[1] + 1}`;
    bar.onclick = (e) => { if (!e.target.classList.contains('grip')) { selectedTrack = t; renderTracks(); renderTrackEdit(); setConfigOpen(true); renderTimeline(); } };
    for (const side of ['l', 'r']) {
      const grip = $('.grip.' + side, bar);
      grip.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        grip.setPointerCapture(e.pointerId);
        const laneX = lane.getBoundingClientRect()[at];
        const move = (ev) => {
          const k = Math.max(0, Math.min(n - 1, Math.floor((ev[coord] - laneX + gap / 2) / step)));
          let [a, b] = audio.span(t);
          if (side === 'l') a = Math.min(k, b); else b = Math.max(k, a);
          t.from = comp.scenes[a]?.id; t.to = comp.scenes[b]?.id;
          place([a, b]);
        };
        const up = () => { grip.removeEventListener('pointermove', move); save(); renderTracks(); renderTrackEdit(); renderTimeline(); };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', up, { once: true });
      });
    }
    lane.appendChild(bar);
    lanes.appendChild(lane);
  }
  if (!comp.tracks.length) lanes.innerHTML = '<div class="lane-empty" title="Add music or sound that plays under a run of scenes">No audio tracks. "+ Track" adds music or sound that plays under a run of scenes.</div>';
}

// ---- the selected scene's (or audio track's) settings, pinned under the scene cards in the Scenes panel ----
let cfgOpen = settings.sceneCfgOpen !== false;
function setConfigOpen(on) {
  cfgOpen = on;
  $('#scene-config').classList.toggle('folded', !on);
  $('#sc-cfg-fold span').textContent = on ? '▾' : '▸';
  remember('sceneCfgOpen', on);
}
/** The block's title, and which of its two forms shows: the scene's, or the selected track's (✕ goes back). */
function renderConfigHead() {
  const t = comp.tracks.includes(selectedTrack) ? selectedTrack : null;
  $('#sc-cfg-title').textContent = t ? `Track: ${t.name}` : scene ? `Scene ${sceneIndex() + 1}: ${scene.name || 'Untitled'}` : 'No scene yet';
  $('#scene-cfg').hidden = !!t; $('#track-edit').hidden = !t; $('#sc-cfg-back').hidden = !t;
  $$('#scene-cfg button, #scene-cfg input').forEach((n) => { n.disabled = !scene; });
}
/** Show the settings (unfolded) where the scenes and tracks are drawn: bring the Scenes panel forward, and put the cursor in the form. */
function focusConfig() {
  dock?.reveal('scenes');
  setConfigOpen(true);
  requestAnimationFrame(() => {
    $('#scene-config').scrollIntoView({ block: 'nearest' });
    (selectedTrack ? $('#track-edit .t-name') : $('#trigger-pick input:checked') || $('#trigger-pick input'))?.focus();
  });
}
$('#sc-cfg-fold').onclick = () => setConfigOpen(!cfgOpen);
$('#sc-cfg-back').onclick = () => { selectedTrack = null; renderTracks(); renderTrackEdit(); };
setConfigOpen(cfgOpen);
/** Bring the Assets panel forward, with one of its lists unfolded. */
function showAssets(group, reveal = true) {
  if (reveal) dock?.reveal('assets');
  const g = $(`.asset-group[data-group="${group}"]`);
  if (g) { setFolded(g, false); g.scrollIntoView({ block: 'nearest' }); }
}
const assetFolds = { ...(settings.assetFolds || {}) };
function setFolded(g, folded) {
  g.classList.toggle('folded', folded);
  $('.asset-fold span', g).textContent = folded ? '▸' : '▾';
  if (folded) assetFolds[g.dataset.group] = true; else delete assetFolds[g.dataset.group];
  remember('assetFolds', { ...assetFolds });
}
$$('.asset-group').forEach((g) => {
  $('.asset-fold', g).onclick = () => setFolded(g, !g.classList.contains('folded'));
  if (assetFolds[g.dataset.group]) { g.classList.add('folded'); $('.asset-fold span', g).textContent = '▸'; }
});
/**
 * One row of the Assets list: a thumbnail, a name and a line of detail, and buttons on the right. The whole row drags (drag: [mime, value]).
 * thumb: a node or text. acts: [{ text, title, run }].
 */
function assetRow({ thumb, name, meta = '', title = '', drag, run, acts = [], active = false }) {
  const li = document.createElement('li');
  li.className = 'asset-row' + (active ? ' active' : '');
  li.title = title; li.dataset.q = `${name} ${meta}`.toLowerCase();
  li.innerHTML = '<span class="asset-thumb"></span><span class="asset-info"><span class="asset-name"></span><span class="asset-meta"></span></span><span class="asset-acts"></span>';
  const th = $('.asset-thumb', li);
  if (typeof thumb === 'string') th.textContent = thumb; else if (thumb) th.appendChild(thumb);
  $('.asset-name', li).textContent = name;
  $('.asset-meta', li).textContent = meta;
  for (const a of acts) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'small asset-act ' + (a.cls || ''), textContent: a.text, title: a.title || '' });
    b.onclick = (e) => { e.stopPropagation(); a.run(e); };
    $('.asset-acts', li).appendChild(b);
  }
  if (drag) { li.draggable = true; li.ondragstart = (e) => { e.dataTransfer.setData(drag[0], drag[1]); e.dataTransfer.effectAllowed = 'copy'; }; }
  if (run) { li.tabIndex = 0; li.onclick = run; li.onkeydown = (e) => { if (e.target === li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); run(e); } }; }
  return li;
}
const assetEmpty = (text) => Object.assign(document.createElement('li'), { className: 'asset-empty', textContent: text });
/** The filter box hides the rows that don't match, in every list. */
function filterAssets() {
  const q = $('#asset-filter').value.trim().toLowerCase();
  for (const n of $$('#asset-list .asset-row')) n.hidden = !!q && !n.dataset.q.includes(q);
}
$('#asset-filter').addEventListener('input', filterAssets);
/** A short message that fades by itself. */
function toast(text) {
  $('.toast')?.remove();
  const t = Object.assign(document.createElement('div'), { className: 'toast', textContent: text });
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('out'), 4200);
  setTimeout(() => t.remove(), 4800);
}

// ---- cast ----
let elevenVoices = null, elevenNote = '', elevenDefault = ''; // [{ id, name, meta, find, preview }] | the .env voice
const previews = {};
const customVoices = () => store.get('customVoices', []) || [];
async function loadElevenVoices(force = false) {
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
function voiceName(id, long = false) {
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
function voicePicker({ value = '', inherit, onPick, title = 'Choose a voice', disabled = false }) {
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
function playSample(url, btn) {
  if (sample) { sample.audio.pause(); if (sample.btn) sample.btn.textContent = '▶'; }
  if (!url || sample?.url === url) { sample = null; return; }
  const au = new Audio(url);
  sample = { audio: au, url, btn };
  if (btn) btn.textContent = '■';
  au.onended = () => { if (btn) btn.textContent = '▶'; sample = null; };
  au.play().catch(() => { if (btn) btn.textContent = '▶'; });
}

/** A picture of a puppet kind's drawing (an <img>), or 🎭 when it has none. The blob URL for a drawing kept in the page is made once per kind. */
function kindThumb(k) {
  if (!k.url && !k.thumbSrc && k.svg) {
    const svg = k.svg instanceof Element ? new XMLSerializer().serializeToString(k.svg) : k.svg; // (Edgar's drawing is in the page)
    k.thumbSrc = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  }
  const src = k.url || k.thumbSrc;
  return src ? Object.assign(document.createElement('img'), { src, alt: '' }) : '🎭';
}
/** A cast member's thumbnail: its drawing in its own colour, or a dot of its colour when its kind has no drawing. */
function puppetThumb(c) {
  const k = PUPPET_KINDS[kindId(c)], img = k && kindThumb(k);
  if (img instanceof Element) { if (c.hue) img.style.filter = `hue-rotate(${c.hue}deg)`; return img; }
  const dot = document.createElement('i'); dot.className = 'tile-dot'; dot.style.background = puppetColour(c); return dot;
}
const KIND_BLURB = (c) => PUPPET_KINDS[kindId(c)]?.label || '';
function renderPuppetRows() {
  const ul = $('#puppet-list');
  ul.innerHTML = '';
  for (const c of comp.cast) {
    const inScene = scene && laneOf(scene, c.id);
    ul.appendChild(assetRow({
      thumb: puppetThumb(c), name: c.name, meta: KIND_BLURB(c) + (inScene ? ' · in this scene' : ''),
      title: `${c.name}: click to put it in this scene, or drag it onto the stage or the timeline (where it lands on the time line is when it comes in)`,
      drag: [PUPPET_MIME, c.id], run: () => addPuppetToScene(c.id),
      acts: [{ text: '✎', title: `Edit ${c.name}: name, colour, voice, home…`, run: () => editPuppet(c) }],
    }));
  }
  filterAssets();
}
/** The puppet's settings: a light box, changes apply as you make them. It also holds the ElevenLabs voice library. */
let castBox = null; // { c, card, fill }: the open light box
function editPuppet(c) {
  if (castBox) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'lightbox puppet-box';
  const head = Object.assign(document.createElement('h2'), { textContent: c.name });
  const card = castCard(c, head);
  const row = Object.assign(document.createElement('div'), { className: 'row lb-buttons' });
  const done = Object.assign(document.createElement('button'), { type: 'button', className: 'primary', textContent: 'Done' });
  row.appendChild(done);
  dlg.append(head, card, $('#eleven-status'), row);
  document.body.appendChild(dlg);
  castBox = { c, card, dlg };
  const close = () => { if (dlg.open) dlg.close(); };
  done.onclick = close;
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => { // the voice library goes back to its shelf
    $('#voice-host').append($('#eleven-status'));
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
      <label>Size <input type="number" class="h-scale" min="0.2" max="3" step="0.05"></label>
    </div>
    <label class="check"><input type="checkbox" class="h-hidden"> Starts off stage (bring it on with [appear] or [beamIn])</label>`;
  const q = (s) => $(s, card);
  q('.cast-swatch').style.filter = `hue-rotate(${c.hue || 0}deg)`;
  q('.cast-name').value = c.name;
  setOptions(q('.c-kind'), Object.entries(PUPPET_KINDS).filter(([, k]) => k.svg).map(([id, k]) => ({ value: id, label: `${k.label} (${k.about})` })), kindId(c));
  q('.c-kind').onchange = () => { c.kind = q('.c-kind').value; save(); syncActors(); layoutActors(); actors.get(c.id)?.goHome(); renderPuppetRows(); };
  q('.cast-hue').value = c.hue || 0;
  q('.v-model').value = v.model || '';
  setOptions(q('.h-spot'), STAGE_SPOTS.map((s) => ({ value: s, label: ACTION.label('', s) })), c.home?.spot || 'center');
  q('.h-scale').value = c.home?.scale ?? 1;
  q('.h-hidden').checked = !!c.home?.hidden;
  q('.cast-del').disabled = comp.cast.length < 2;
  q('.cast-hue').oninput = () => { c.hue = +q('.cast-hue').value; q('.cast-swatch').style.filter = `hue-rotate(${c.hue}deg)`; actors.get(c.id)?.applyLook(); save(); };
  q('.cast-hue').onchange = () => { renderTimeline(); renderPuppetRows(); };
  q('.cast-name').onchange = () => { renamePuppet(c, q('.cast-name')); title.textContent = c.name; };
  q('.cast-name').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); q('.cast-name').blur(); } };
  q('.v-pick-host').appendChild(voicePicker({
    value: v.elevenVoice || '', title: `${c.name}'s voice: lines use it unless they choose their own`,
    inherit: () => ({ label: 'Default', id: elevenDefault }),
    onPick: (id) => { v.elevenVoice = id; save(); renderTimeline(); },
  }));
  q('.v-model').onchange = () => { v.model = q('.v-model').value; save(); };
  const home = () => { c.home = { spot: q('.h-spot').value, scale: Math.min(3, Math.max(0.2, parseFloat(q('.h-scale').value) || 1)), hidden: q('.h-hidden').checked }; save(); if (!running) actors.get(c.id)?.goHome(); renderTimeline(); };
  q('.h-spot').onchange = home; q('.h-scale').onchange = home; q('.h-hidden').onchange = home;
  q('.cast-test').onclick = (e) => {
    const a = actors.get(c.id);
    if (previews[v.elevenVoice]) return playSample(previews[v.elevenVoice], e.currentTarget);
    if (a) speakAs(a, `[wave] Hi, I'm ${c.name}.`);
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
$('#btn-cast-add').onclick = () => puppetPicker();
/** A picture of a kind of puppet: its preview.png, else its drawing (an installed one as a picture, Edgar copied from the page). */
function kindPreview(k) {
  if (k.manifest?.preview || k.url) return Object.assign(document.createElement('img'), { src: k.manifest?.preview || k.url, alt: '', loading: 'lazy', draggable: false });
  const svg = k.svg.cloneNode(true);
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
    <div class="row pp-foot"><button type="button" class="small" data-a="import" title="Install a .puppet file">Import a puppet…</button>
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

// ---- puppet packages: import, export, uninstall (the server checks and keeps them, see puppet-package.mjs) ----
const puppetIn = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.puppet,.zip,.json,.svg,.md', hidden: true });
document.body.appendChild(puppetIn);
puppetIn.onchange = () => { const files = [...puppetIn.files]; puppetIn.value = ''; if (files.length) importPuppet(files); };
const isPuppetFile = (f) => /\.(puppet|zip)$/i.test(f.name) || /^puppet\.json$/i.test(f.name);
/**
 * Install a puppet from files: a .puppet (or .zip) package, or the files of an unpacked one (puppet.json, puppet.svg, README.md), or just a rigged
 * drawing (puppet.json is made up from its file name). It is checked on the server; its problems, if any, are shown. Then one joins the cast.
 */
async function importPuppet(files, replace = false) {
  const pack = files.find((f) => /\.(puppet|zip)$/i.test(f.name));
  let body;
  if (pack) body = pack;
  else {
    const svg = files.find((f) => /\.svg$/i.test(f.name)), json = files.find((f) => /\.json$/i.test(f.name)), readme = files.find((f) => /\.md$/i.test(f.name));
    if (!svg) return ui.alert('A puppet is a .puppet file, or its puppet.json and puppet.svg picked together.', 'Import puppet');
    const base = svg.name.replace(/\.svg$/i, '').replace(/^puppet$/i, json ? 'puppet' : 'new-puppet');
    const id = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 32) || 'new-puppet';
    const manifest = json ? await json.text() : { format: 'edgar-puppet', formatVersion: 1, id, name: base.replace(/[-_]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()).slice(0, 40), rig: 'cutout' };
    body = JSON.stringify({ manifest, svg: await svg.text(), ...(readme ? { readme: await readme.text() } : {}) });
  }
  let r, out;
  try { r = await fetch('/api/puppets' + (replace ? '?replace=1' : ''), { method: 'POST', body }); out = await r.json(); } catch (e) { return ui.alert(`The server didn't take it: ${e.message}`, 'Import puppet'); }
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
  for (const [id, a] of actors) if (a.kind === p.id) { a.puppet.destroy?.(); a.wrap.remove(); actors.delete(id); } // (replaced: the new drawing)
  syncActors(); layoutActors();
  return true;
}
// saved from the puppet editor (another tab)
try {
  new BroadcastChannel('edgar-puppets').onmessage = async ({ data }) => {
    if (data?.type !== 'installed' || !data.puppet?.id) return;
    const p = data.puppet, inCast = comp.cast.some((c) => c.kind === p.id);
    if (await puppetInstalled(p)) toast(inCast ? `${p.name} was saved in the puppet editor: its puppets have the new drawing.` : `${p.name} was saved in the puppet editor: add it with + Add puppet.`);
  };
} catch { /* no BroadcastChannel: it shows after a reload */ }
const openEditor = (id) => open('/puppet-editor.html' + (id ? '?puppet=' + encodeURIComponent(id) : ''), 'edgar-puppet-editor');
/** Save a cast member as a .puppet file: its drawing, and its name, colour, size and voice as the package's defaults. */
async function exportPuppet(c) {
  const kind = kindId(c), k = PUPPET_KINDS[kind];
  let id = c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 32);
  if (id.length < 2 || id === 'edgar') id = (id || 'puppet') + '-puppet';
  const manifest = {
    ...k.manifest, format: 'edgar-puppet', formatVersion: 1, id, name: c.name,
    defaults: { ...k.manifest?.defaults, scale: c.home?.scale ?? 1, hue: c.hue || 0, voice: { ...k.manifest?.defaults?.voice, elevenVoice: c.voice?.elevenVoice || '', model: c.voice?.model || '' } },
  };
  delete manifest.url; delete manifest.preview;
  const body = { manifest, from: kind };
  if (k.builtIn) body.svg = new XMLSerializer().serializeToString(k.svg); // (Edgar's drawing is in the page)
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
function uninstallMenu(anchor) {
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
function addPuppet(kind) {
  const taken = new Set(comp.cast.map((c) => c.name.toLowerCase()));
  const own = slugName(PUPPET_KINDS[kind].label); // a new Bill is called Bill, if that name is free
  const name = (kind !== 'edgar' && !taken.has(own.toLowerCase()) ? own : null)
    || NAMES.find((n) => !taken.has(n.toLowerCase())) || `Puppet-${comp.cast.length + 1}`;
  const sameKind = comp.cast.filter((c) => kindId(c) === kind), d = PUPPET_KINDS[kind].manifest?.defaults || {};
  const hue = kind !== 'edgar' && !sameKind.length ? d.hue || 0 // the first one keeps its own colours (or the package's)
    : HUES.find((h) => !sameKind.some((c) => (c.hue || 0) === h)) ?? Math.floor(Math.random() * 360);
  const usedSpots = new Set(comp.cast.map((c) => c.home?.spot));
  const spot = ['right', 'left', 'bottomRight', 'bottomLeft', 'topRight', 'topLeft'].find((s) => !usedSpots.has(s)) || 'center';
  const voice = structuredClone(comp.cast[0]?.voice || voiceFrom(settings));
  if (d.voice?.elevenVoice) Object.assign(voice, { elevenVoice: d.voice.elevenVoice, model: d.voice.model || voice.model }); // the package's own voice
  const c = newPuppet(name, hue, { spot, scale: d.scale > 0 ? d.scale : kind === 'edgar' ? 0.7 : 1, hidden: false }, voice, kind);
  comp.cast.push(c);
  save(); syncActors(); palette.render(); renderPuppetRows();
  if (scene) addPuppetToScene(c.id); // so it shows up: a puppet is only in the scenes it has been put in
}

// ---- audio: the sound library and the selected track ----
async function loadSounds() {
  try { const r = await fetch('/api/audio'); soundFiles = r.ok ? await r.json() : []; } catch { soundFiles = []; }
  renderSoundLib(); renderTracks(); renderTrackEdit(); renderTimeline(); // (the timeline's track rows say when a sound is missing)
}
function renderSoundLib() {
  const ul = $('#audio-lib');
  ul.innerHTML = '';
  if (!soundFiles.length) ul.appendChild(assetEmpty('No sounds yet. Upload music or sound effects (MP3, WAV, OGG, M4A).'));
  for (const f of soundFiles) {
    const uses = compositions.flatMap((c) => c.tracks).filter((t) => t.file === f.file).length;
    ul.appendChild(assetRow({
      thumb: '♪', name: f.name,
      meta: `${Math.max(1, Math.round(f.bytes / 1024))} KB${uses ? ` · used by ${uses} track${uses === 1 ? '' : 's'}` : ''}`,
      title: `${f.name}: drag onto the timeline to add it as a track (it plays under whole scenes)`,
      drag: [AUDIO_MIME, f.file],
      acts: [
        { text: '▶', title: 'Listen', run: (e) => playSample(f.url, e.currentTarget) },
        { text: '+ Track', title: 'Add as a track under the selected scene', run: () => addTrack(f) },
        { text: '✕', title: 'Delete the file', cls: 'del', run: async () => {
          if (!(await ui.confirm(`Delete the sound "${f.name}"?${uses ? ' Tracks that use it will be silent.' : ''}`, { title: 'Delete sound', ok: 'Delete', danger: true }))) return;
          const r = await fetch('/api/audio/' + encodeURIComponent(f.file), { method: 'DELETE' });
          if (!r.ok) return ui.alert((await r.json().catch(() => ({}))).error || 'Could not delete it.');
          loadSounds();
        } },
      ],
    }));
  }
  filterAssets();
}
function addTrack(f, { quiet = false } = {}) { // quiet: leave the panels as they are (a drop on the timeline)
  const s = scene || comp.scenes[0];
  const t = { id: uid(), name: f.name, file: f.file, from: s?.id, to: comp.scenes[comp.scenes.length - 1]?.id, volume: 0.6, loop: true, fadeIn: 1, fadeOut: 2, duck: true };
  comp.tracks.push(t);
  selectedTrack = t;
  save(); renderTracks(); renderTrackEdit(); renderSoundLib(); renderTimeline(); if (!quiet) focusConfig();
}
function renderTrackEdit() {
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
      <label class="check"><input type="checkbox" class="t-loop"> Loop until its last scene ends</label>
      <label class="check"><input type="checkbox" class="t-duck"> Dip under dialogue</label>
      <div class="row"><button class="t-del danger-text">Remove track</button></div>
    </div>`;
  const q = (s) => $(s, box);
  q('.t-name').value = t.name;
  setOptions(q('.t-file'), soundFiles.map((f) => ({ value: f.file, label: f.name })).concat(soundFiles.some((f) => f.file === t.file) ? [] : [{ value: t.file, label: `${t.file} (missing)` }]), t.file);
  q('.t-from').value = comp.scenes[a]?.id; q('.t-to').value = comp.scenes[b]?.id;
  q('.t-vol').value = t.volume ?? 0.6; q('.t-in').value = t.fadeIn ?? 1; q('.t-out').value = t.fadeOut ?? 2;
  q('.t-loop').checked = !!t.loop; q('.t-duck').checked = t.duck !== false;
  q('.t-start').value = +t.start || 0; q('.t-end').value = +t.end > 0 ? +t.end : '';
  const upd = () => {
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
  q('.t-del').onclick = () => { comp.tracks = comp.tracks.filter((x) => x !== t); selectedTrack = null; save(); renderTracks(); renderTrackEdit(); renderSoundLib(); renderTimeline(); };
}
$('#btn-audio-upload').onclick = () => $('#audio-file-in').click();
$('#audio-file-in').onchange = async () => {
  const files = [...$('#audio-file-in').files];
  $('#audio-file-in').value = '';
  const { problems } = await uploadFiles(files, 'audio');
  if (problems.length) ui.alert(problems.join('\n'), 'Some sounds were not added');
};
$('#btn-track-add').onclick = (e) => {
  if (!soundFiles.length) { showAssets('audio'); $('#btn-audio-upload').click(); return; }
  menuAt(e.currentTarget, [
    ...soundFiles.map((f) => ({ label: `♪ ${f.name}`, run: () => addTrack(f) })),
    null,
    { label: 'Upload a sound file…', run: () => { showAssets('audio'); $('#btn-audio-upload').click(); } },
  ]);
};

// ---- scene art: drawings, photos and videos placed on the stage, layered with the puppets -----------------------
// scene.art    = [{ id, file, x, y, w, rot, flip, hidden?, in?, out? }]  x, y: centre as a fraction of the stage; w: width as a fraction of it
//                A background is just a piece of art at the back that fills the stage. A video plays muted and looped while it is shown.
// scene.layers = ['p:<cast id>' | 'a:<art id>', …] back to front. Puppets or art missing from it go in front.
//                A puppet is a layer only when the scene has a lane for it.
let artFiles = [];            // [{ name, file, kind: 'image' | 'video', url, w, h }] from the server (w, h: natural size, once known)
let artListed = false;        // did the list come from the server? (an empty one from a server that is away isn't the library)
let artShown = null;          // the scene whose art is on the stage
let artSel = null;            // the selected piece (an id in artShown.art)
let pen = null;               // the pen tool: { mode: 'draw', pts (stage widths), closed, hover, drag } | { mode: 'edit', id, sel (a point's index) } (see penTool)
const penEl = $('#pen-layer'); // its overlay on the stage
const artEls = new Map();     // art id → <img> (or <video>) on the stage
const artSelEl = $('#art-sel'), artSizeEl = $('#art-size'), artRotEl = $('#art-rot'), artWrapEl = $('#art-wrap'), artAnchorEl = $('#art-anchor'); // the outline, and its two handles (laid over the stage, kept inside it)
const artFile = (file) => artFiles.find((f) => f.file === file);
const artName = (p) => p.name || artDefaultName(p);
/** What a piece of art is called when it has no name of its own: a text's words, the kind of shape or chart, a picture's file. */
const artDefaultName = (p) => (madeKind(p) ? madeLabel(p) : artFile(p.file)?.name || String(p.file || 'art').replace(/\.[^.]+$/, ''));

// ---- text and shapes: art the editor draws itself (no file), placed, layered and animated like any other piece ----
// scene.art may also hold
//   { id, type: 'text', text, font, size, color, bold?, italic?, align, outline?, bg?, name?, …the usual x, y, w, rot, in, out, anim… }
//       size: the letters' height as a percent of the box's width, so the text grows and shrinks with the box (scale)
//   { id, type: 'shape', shape, aspect, fill?, stroke?, strokeW, name?, … }
//       aspect: height / width; strokeW: the line's width in hundredths of the shape's; no fill / stroke = none
// name: what [show …] / [hide …] call it (without one: the first line of the text, or the shape's name).
/** A text's box width, as a multiple of its scale: where its lines wrap, without changing how big the letters are (p.box, absent = 1). */
const boxOf = (p) => (p?.type === 'text' && p.box > 0 ? Math.min(20, Math.max(0.05, +p.box)) : 1);
const madeKind = (p) => (['text', 'shape', 'chart', 'path', 'vector'].includes(p?.type) ? p.type : null);
/** Does a chart grow in by itself when it comes on (while the scene plays)? (Not when its Grow is keyframed: then the keys say.) */
const growsIn = (p) => p?.type === 'chart' && (p.build ?? 1.5) > 0 && !isAnimated(p, 'grow');
const FONTS = [['sans', 'Sans', 'system-ui, -apple-system, "Segoe UI", sans-serif'], ['rounded', 'Rounded', '"Arial Rounded MT Bold", "Nunito", system-ui, sans-serif'],
  ['serif', 'Serif', 'Georgia, "Times New Roman", serif'], ['hand', 'Handwritten', '"Chalkboard SE", "Comic Sans MS", "Marker Felt", cursive'],
  ['typewriter', 'Typewriter', '"American Typewriter", "Courier New", monospace'], ['poster', 'Poster', 'Impact, "Arial Black", sans-serif']];
const SHAPES = [['rect', 'Rectangle', 0.6], ['round', 'Rounded rectangle', 0.6], ['ellipse', 'Ellipse', 0.65], ['triangle', 'Triangle', 0.87], ['star', 'Star', 0.95],
  ['heart', 'Heart', 0.9], ['arrow', 'Arrow', 0.5], ['bubble', 'Speech bubble', 0.7]];
const madeLabel = (p) => (p.type === 'vector' ? 'Shapes' : p.type === 'path' ? (p.closed ? 'Drawn shape' : 'Line') : p.type === 'chart' ? p.title || `${CHART_TYPES.find(([k]) => k === p.chart)?.[1] || 'Bar'} chart` : p.type === 'text' ? String(p.text || '').split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 32) || 'Text' : SHAPES.find(([k]) => k === p.shape)?.[1] || 'Shape');
/** A shape's drawing: an SVG as wide as its box (100 units), as tall as its aspect says. */
function shapeSvg(p) {
  const W = 100, H = Math.max(2, 100 * (p.aspect > 0 ? p.aspect : 0.6)), stroke = colour(p.stroke), fill = colour(p.fill);
  const sw = stroke ? Math.min(20, Math.max(0, +p.strokeW || 0)) : 0, s = sw / 2;
  const X = (u) => +(s + u * (W - 2 * s)).toFixed(2), Y = (v) => +(s + v * (H - 2 * s)).toFixed(2), P = (u, v) => `${X(u)} ${Y(v)}`;
  const poly = (a) => `<polygon points="${a.map(([u, v]) => X(u) + ',' + Y(v)).join(' ')}"/>`;
  let body;
  switch (p.shape) {
    case 'ellipse': body = `<ellipse cx="${W / 2}" cy="${H / 2}" rx="${W / 2 - s}" ry="${H / 2 - s}"/>`; break;
    case 'triangle': body = poly([[0.5, 0], [1, 1], [0, 1]]); break;
    case 'arrow': body = poly([[0, 0.3], [0.6, 0.3], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.7], [0, 0.7]]); break;
    case 'star': body = poly(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.2 : 0.5; return [0.5 + r * Math.cos(a), 0.53 + r * 1.06 * Math.sin(a)]; })); break;
    case 'heart': body = `<path d="M${P(0.5, 0.27)} C${P(0.5, 0)} ${P(0, 0)} ${P(0, 0.32)} C${P(0, 0.62)} ${P(0.4, 0.78)} ${P(0.5, 1)} C${P(0.6, 0.78)} ${P(1, 0.62)} ${P(1, 0.32)} C${P(1, 0)} ${P(0.5, 0)} ${P(0.5, 0.27)} Z"/>`; break;
    case 'bubble': {
      const b = 0.76, r = Math.min(W, H * b) * 0.22, ru = r / (W - 2 * s), rv = r / (H - 2 * s);
      body = `<path d="M${P(ru, 0)} L${P(1 - ru, 0)} Q${P(1, 0)} ${P(1, rv)} L${P(1, b - rv)} Q${P(1, b)} ${P(1 - ru, b)} L${P(0.42, b)} L${P(0.2, 1)} L${P(0.27, b)} L${P(ru, b)} Q${P(0, b)} ${P(0, b - rv)} L${P(0, rv)} Q${P(0, 0)} ${P(ru, 0)} Z"/>`;
      break;
    }
    default: { const rx = p.shape === 'round' ? Math.min(W, H) * 0.18 : 0; body = `<rect x="${s}" y="${s}" width="${W - sw}" height="${H - sw}" rx="${rx}"/>`; }
  }
  return `<svg viewBox="0 0 ${W} ${+H.toFixed(2)}" xmlns="http://www.w3.org/2000/svg" fill="${fill || 'none'}" stroke="${stroke || 'none'}" stroke-width="${sw}" stroke-linejoin="round">${body}</svg>`;
}
// ---- drawn lines (the pen tool): art the editor draws from points, like a shape ----
//   { id, type: 'path', pts: [{ x, y, ix?, iy?, ox?, oy?, s? }], closed?, aspect, stroke?, strokeW, fill?, dash?, cap?, join?, arrowS?, arrowE?,
//     trimStart?, trimEnd?, trimOffset?, dashOffset?, …the usual x, y, w, rot, in, out, anim… }
//   pts: the anchor points in the drawing's box, in widths of the box (x 0 to 1, y 0 to aspect); ix, iy / ox, oy: the handle into and out of a
//   point (absent: none, a corner); s: a smooth point (dragging one handle turns the other with it). strokeW: px on a 1000 px wide stage, whatever
//   the drawing's scale. dash: [dash, gap, …] in line widths (absent: solid). cap: butt | round | square; join: miter | round | bevel;
//   arrowS / arrowE: what the start and the end of the (trimmed) line wear: arrow | tri | dot | bar. Trim start / end / offset: percent of its length.
const DASHES = [['solid', 'Solid', null], ['dash', 'Dashed', [4, 2]], ['long', 'Long dash', [9, 3]], ['dot', 'Dotted', [0, 2]], ['dashdot', 'Dash-dot', [6, 2, 0, 2]]];
const CAPS = [['round', 'Round'], ['butt', 'Flat'], ['square', 'Square']];
const JOINS = [['round', 'Round'], ['miter', 'Sharp'], ['bevel', 'Bevel']];
const ENDS = [['', 'None'], ['arrow', 'Arrow'], ['tri', 'Triangle'], ['dot', 'Dot'], ['bar', 'Bar']];
const dashKind = (p) => (!Array.isArray(p.dash) || !p.dash.length ? 'solid' : DASHES.find(([, , d]) => d && d.length === p.dash.length && d.every((v, i) => v === p.dash[i]))?.[0] || 'custom');
/** The segments of a path: [{ i, j, a, b, c, d }] (a cubic from point i to point j; b, c its handles, the anchors themselves where there are none). */
function pathSegs(pts, closed) {
  const out = [], n = pts?.length || 0;
  for (let i = 0; i < n - 1 + (closed && n > 2 ? 1 : 0); i++) {
    const j = (i + 1) % n, P = pts[i], Q = pts[j];
    out.push({ i, j, a: [P.x, P.y], b: [P.ox ?? P.x, P.oy ?? P.y], c: [Q.ix ?? Q.x, Q.iy ?? Q.y], d: [Q.x, Q.y], line: P.ox === undefined && Q.ix === undefined });
  }
  return out;
}
const bez = (s, t) => { const u = 1 - t, A = u * u * u, B = 3 * u * u * t, C = 3 * u * t * t, D = t * t * t; return [A * s.a[0] + B * s.b[0] + C * s.c[0] + D * s.d[0], A * s.a[1] + B * s.b[1] + C * s.c[1] + D * s.d[1]]; };
/** The SVG path data, k units to a width of the box. */
function pathD(pts, closed, k = 100) {
  if (!pts?.length) return '';
  const f = (v) => +(v * k).toFixed(3), segs = pathSegs(pts, closed);
  return `M${f(pts[0].x)} ${f(pts[0].y)}` + segs.map((s) => (s.line ? ` L${f(s.d[0])} ${f(s.d[1])}` : ` C${f(s.b[0])} ${f(s.b[1])} ${f(s.c[0])} ${f(s.c[1])} ${f(s.d[0])} ${f(s.d[1])}`)).join('') + (closed && pts.length > 2 ? ' Z' : '');
}
/** The path as a line of short straight pieces: [{ x, y, l (length so far), seg, t }]. Lengths in widths of the box. */
function pathPoly(pts, closed) {
  const out = [];
  if (!pts?.length) return out;
  out.push({ x: pts[0].x, y: pts[0].y, l: 0, seg: 0, t: 0 });
  pathSegs(pts, closed).forEach((s, si) => {
    const N = s.line ? 1 : 32;
    for (let k = 1; k <= N; k++) { const [x, y] = bez(s, k / N), q = out[out.length - 1]; out.push({ x, y, l: q.l + Math.hypot(x - q.x, y - q.y), seg: si, t: k / N }); }
  });
  return out;
}
/** Where the line is at a length along it, and which way it goes there (radians). */
function polyAt(poly, l) {
  let i = 1;
  while (i < poly.length - 1 && poly[i].l < l) i++;
  const a = poly[i - 1], b = poly[i], u = b.l > a.l ? Math.min(1, Math.max(0, (l - a.l) / (b.l - a.l))) : 0;
  let k = i; while (k < poly.length - 1 && Math.hypot(poly[k].x - poly[k - 1].x, poly[k].y - poly[k - 1].y) < 1e-9) k++; // (a direction even at a cusp)
  const p = poly[k - 1], q = poly[k];
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, ang: Math.atan2(q.y - p.y, q.x - p.x) };
}
/** The visible stretches of a line of length L after trimming: [[from, to], …] in path order, and the length where the visible part starts and ends. */
function trimSpans(L, p) {
  let s = Math.min(100, Math.max(0, p.trimStart ?? 0)), e = Math.min(100, Math.max(0, p.trimEnd ?? 100));
  if (s > e) [s, e] = [e, s];
  if (e - s >= 100 - 1e-6) return { spans: [[0, L]], from: 0, to: L, full: true };
  if (e - s <= 1e-6 || L <= 0) return { spans: [], full: false };
  const a = ((((s + (p.trimOffset || 0)) / 100) % 1) + 1) % 1 * L, b = a + ((e - s) / 100) * L;
  return b <= L + 1e-9 ? { spans: [[a, Math.min(L, b)]], from: a, to: Math.min(L, b) } : { spans: [[0, b - L], [a, L]], from: a, to: b - L };
}
/** One stroked sub-path, trimmed, dashed and with its ends: SVG markup in box units (100 to the box's width). o: { stroke, sw (units), cap, join,
 *  dash (line widths), dashOffset (line widths), trimStart, trimEnd, trimOffset, arrowS, arrowE, so (opacity) }. */
function strokeSvg(pts, closed, o) {
  const { stroke, sw } = o, cap = CAPS.some(([k]) => k === o.cap) ? o.cap : 'round', join = JOINS.some(([k]) => k === o.join) ? o.join : 'round';
  if (!stroke || !(sw > 0) || !(pts?.length > 1)) return '';
  const d = pathD(pts, closed), op = o.so < 1 ? ` stroke-opacity="${+o.so.toFixed(3)}"` : '';
  const poly = pathPoly(pts.map((q) => ({ ...q, x: q.x * 100, y: q.y * 100, ...(q.ix !== undefined ? { ix: q.ix * 100, iy: q.iy * 100 } : {}), ...(q.ox !== undefined ? { ox: q.ox * 100, oy: q.oy * 100 } : {}) })), closed);
  const L = poly[poly.length - 1].l, tr = trimSpans(L, o);
  // the dashes, in units, as on stretches of the line ([from, to]), and what of them the trim leaves
  let pat = Array.isArray(o.dash) && o.dash.length && o.dash.some((v) => v > 0) ? o.dash.map((v) => Math.max(0, +v || 0) * sw) : null;
  if (pat && cap === 'butt') pat = pat.map((v, i) => (i % 2 === 0 && v === 0 ? sw : v)); // (a dot is a dash with no length: it needs a round or square end to show)
  let on = tr.spans;
  if (pat && tr.spans.length) {
    const per = pat.reduce((a, b) => a + b, 0) * (pat.length % 2 ? 2 : 1), seq = pat.length % 2 ? [...pat, ...pat] : pat;
    const dashes = [];
    let x = -((((o.dashOffset || 0) * sw) % per) + per) % per;
    for (let n = 0; x <= L && n < 20000; n++) { for (let i = 0; i < seq.length; i += 2) { dashes.push([x, x + seq[i]]); x += seq[i] + seq[i + 1]; } }
    on = [];
    for (const [a, b] of tr.spans) for (const [c, e] of dashes) { const lo = Math.max(a, c), hi = Math.min(b, e); if (hi > lo || (c === e && c >= a && c <= b)) on.push([lo, hi]); }
    on.sort((m, n) => m[0] - n[0]);
  }
  let da = '';
  if (!tr.full || pat) {
    if (on.length) { const arr = []; on.forEach(([a, b], i) => arr.push(b - a, (on[i + 1]?.[0] ?? a + 2 * L + 10) - b)); da = ` stroke-dasharray="${arr.map((v) => +v.toFixed(3)).join(' ')}" stroke-dashoffset="${+(-on[0][0]).toFixed(3)}"`; }
    else return ''; // (trimmed away)
  }
  let out = `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${+sw.toFixed(3)}" stroke-linecap="${cap}" stroke-linejoin="${join}"${op}${da}/>`;
  // the ends: an arrow, a triangle, a dot or a bar where the visible part starts and ends
  const end = (kind, at, back) => {
    if (!kind || !ENDS.some(([k]) => k === kind)) return '';
    const q = polyAt(poly, at), ang = q.ang + (back ? Math.PI : 0), z = sw * 3.2, c = Math.cos(ang), s = Math.sin(ang);
    const P = (u, v) => `${+(q.x + u * c - v * s).toFixed(3)},${+(q.y + u * s + v * c).toFixed(3)}`;
    if (kind === 'arrow') return `<polyline points="${P(-z, -z * 0.75)} ${P(0, 0)} ${P(-z, z * 0.75)}" fill="none" stroke="${stroke}" stroke-width="${+sw.toFixed(3)}" stroke-linecap="${cap}" stroke-linejoin="${join}"${op}/>`;
    if (kind === 'tri') return `<polygon points="${P(sw * 0.6, 0)} ${P(-z * 1.1, -z * 0.6)} ${P(-z * 1.1, z * 0.6)}" fill="${stroke}" stroke="${stroke}" stroke-width="${+(sw * 0.4).toFixed(3)}" stroke-linejoin="round"${op}/>`;
    if (kind === 'dot') return `<circle cx="${+q.x.toFixed(3)}" cy="${+q.y.toFixed(3)}" r="${+(sw * 1.6).toFixed(3)}" fill="${stroke}"${op}/>`;
    return `<polyline points="${P(0, -z * 0.8)} ${P(0, z * 0.8)}" fill="none" stroke="${stroke}" stroke-width="${+sw.toFixed(3)}" stroke-linecap="${cap}"${op}/>`;
  };
  if (tr.spans.length) out += end(o.arrowS, tr.from, true) + end(o.arrowE, tr.to, false);
  return out;
}
const hitW = (w) => (14 * 0.1) / Math.max(1e-4, Math.abs(w) || 1); // (14 px on a 1000 px stage, in box units)
/** A line's drawing: an SVG as wide as its box (100 units), as tall as its aspect says. w: the box's width now, as a fraction of the stage (so the
 *  line is the same thickness at any scale); sw: the line's width in box units instead (thumbnails). */
function pathSvg(p, { w = p.w, sw: swU, hit = true } = {}) {
  const A = Math.max(0.001, +p.aspect || 0.5), H = 100 * A, fill = colour(p.fill), d = pathD(p.pts, p.closed);
  const sw = swU ?? (Math.max(0, +p.strokeW || 0) * 0.1) / Math.max(1e-4, Math.abs(w) || 1);
  let body = fill ? `<path d="${d}" fill="${fill}" stroke="none"${hit ? ' pointer-events="visibleFill"' : ''}/>` : '';
  body += strokeSvg(p.pts, p.closed, { ...p, stroke: colour(p.stroke), sw });
  if (hit) body += `<path d="${d}" fill="none" stroke="transparent" stroke-width="${+Math.max(sw, hitW(w)).toFixed(3)}" pointer-events="stroke"/>`; // (a line is picked by its line, not its box)
  return `<svg viewBox="0 0 100 ${+H.toFixed(3)}" xmlns="http://www.w3.org/2000/svg" pointer-events="none">${body}</svg>`;
}
// ---- shapes made from a vector layer (an SVG drawing): one layer, many shapes, like an After Effects shape layer made from an Illustrator file ----
//   { id, type: 'vector', pts: [[points], …] (one list per sub-path, as a line's pts), cl: [closed?, …], items: [{ subs: [sub-path indices], fill?,
//     fo? (fill opacity), rule? ('evenodd'), stroke?, so?, sw (line width in box units: 100 = the box's width; it scales with the layer), cap?, join?,
//     dash? (line widths) }, …] back to front, aspect, trimStart?, trimEnd?, trimOffset?, dashOffset?, …the usual x, y, w, rot, in, out, anim… }
//   Its Path property (anim.pts) keys a whole set of sub-paths; trim applies to every stroked sub-path at once.
/** A line's or a group's points as a list of sub-paths [{ pts, closed }]. v: a value of its Path property (the shape at some time). */
const subsOf = (p, v = p.pts) => (p.type === 'vector' ? (v || []).map((pts, i) => ({ pts, closed: !!p.cl?.[i] })) : [{ pts: v || [], closed: !!p.closed }]);
const fromSubs = (p, subs) => (p.type === 'vector' ? subs.map((s) => s.pts) : subs[0].pts);
function ptCount(v) { return Array.isArray(v?.[0]) ? v.reduce((n, a) => n + a.length, 0) : v?.length || 0; }
function isNested(v) { return Array.isArray(v?.[0]); } // (function declarations: shows are checked as the page loads, before this point)
function vectorSvg(p, { w = p.w, hit = true, thumb = false } = {}) {
  const A = Math.max(0.001, +p.aspect || 0.5), H = 100 * A, subs = subsOf(p);
  let body = '';
  for (const it of p.items || []) {
    const ss = (it.subs || []).map((i) => subs[i]).filter((s) => s?.pts.length);
    if (!ss.length) continue;
    const d = ss.map((s) => pathD(s.pts, s.closed)).join(' '), fill = colour(it.fill), stroke = colour(it.stroke);
    if (fill) body += `<path d="${d}" fill="${fill}" fill-rule="${it.rule === 'evenodd' ? 'evenodd' : 'nonzero'}"${it.fo < 1 ? ` fill-opacity="${+it.fo.toFixed(3)}"` : ''} stroke="none"${hit ? ' pointer-events="visibleFill"' : ''}/>`;
    if (stroke && it.sw > 0) for (const s of ss) body += strokeSvg(s.pts, s.closed, { ...(thumb ? {} : p), stroke, sw: thumb ? Math.max(it.sw, 3) : it.sw, cap: it.cap || 'butt', join: it.join || 'miter', dash: thumb ? null : it.dash, so: it.so });
    if (hit) body += `<path d="${d}" fill="none" stroke="transparent" stroke-width="${+Math.max(it.sw || 0, hitW(w)).toFixed(3)}" pointer-events="stroke"/>`;
  }
  return `<svg viewBox="0 0 100 ${+H.toFixed(3)}" xmlns="http://www.w3.org/2000/svg" pointer-events="none">${body}</svg>`;
}
/** A group's shapes kept sensible (on load and import). */
function cleanVector(p) {
  p.pts = (Array.isArray(p.pts) ? p.pts : []).slice(0, 5000).map(cleanPts);
  p.cl = p.pts.map((_, i) => !!p.cl?.[i]);
  const n = p.pts.length, num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
  p.items = (Array.isArray(p.items) ? p.items : []).filter((it) => it && typeof it === 'object').slice(0, 5000).map((it) => {
    const o = { subs: (Array.isArray(it.subs) ? it.subs : []).filter((i) => Number.isInteger(i) && i >= 0 && i < n) };
    if (colour(it.fill)) o.fill = it.fill;
    if (colour(it.stroke)) o.stroke = it.stroke;
    o.sw = num(it.sw, 0, 100, 0);
    if (it.fo !== undefined) o.fo = num(it.fo, 0, 1, 1);
    if (it.so !== undefined) o.so = num(it.so, 0, 1, 1);
    if (it.rule === 'evenodd') o.rule = 'evenodd';
    if (['butt', 'round', 'square'].includes(it.cap)) o.cap = it.cap;
    if (['miter', 'round', 'bevel'].includes(it.join)) o.join = it.join;
    if (Array.isArray(it.dash) && it.dash.length && it.dash.every((v) => Number.isFinite(+v) && +v >= 0)) o.dash = it.dash.slice(0, 8).map((v) => Math.min(200, +v));
    return o;
  }).filter((it) => it.subs.length);
  if (!(p.aspect > 0)) p.aspect = 0.5;
}
/** A drawn line's points kept sensible (on load and import). */
function cleanPath(p) {
  p.pts = cleanPts(p.pts);
  if (!(p.aspect > 0)) p.aspect = 0.5;
  if (!Array.isArray(p.dash) || !p.dash.every((v) => Number.isFinite(+v) && +v >= 0)) delete p.dash; else p.dash = p.dash.slice(0, 8).map((v) => Math.min(200, +v));
  if (p.closed !== true) delete p.closed;
}
/** Draw a text or a shape into its element on the stage (again, after a change). */
function drawMade(el, p) {
  const sig = p.type === 'chart' ? JSON.stringify({ ...p, anim: 0, x: 0, y: 0, w: 0, rot: 0, fx: 0, trans: 0, blend: 0, in: 0, out: 0, name: 0, locked: 0, hidden: 0 }) : JSON.stringify([p.type, p.text, p.font, p.align, p.bold, p.italic, p.shape, p.aspect, p.box, ...Object.values(XPROPS).filter((d) => onType(d, p.type)).map((d) => p[d.field])]);
  if (p.type === 'vector') {
    const ps = JSON.stringify([p.pts, p.cl, p.items, p.aspect, p.trimStart, p.trimEnd, p.trimOffset, p.dashOffset, +(p._w ?? p.w).toFixed(4)]);
    if (el._sig !== ps) { el._sig = ps; el.innerHTML = vectorSvg(p, { w: p._w ?? p.w }); }
    return;
  }
  if (p.type === 'path') { // (its line's thickness depends on how big it is drawn)
    const ps = JSON.stringify([p.pts, p.closed, p.aspect, p.dash, p.cap, p.join, p.arrowS, p.arrowE, +(p._w ?? p.w).toFixed(4), ...Object.values(XPROPS).filter((d) => onType(d, 'path')).map((d) => p[d.field])]);
    if (el._sig !== ps) { el._sig = ps; el.innerHTML = pathSvg(p, { w: p._w ?? p.w }); }
    return;
  }
  if (el._sig === sig) return; // (unchanged: nothing to redraw, as most frames)
  el._sig = sig;
  if (p.type === 'shape') { el.innerHTML = shapeSvg(p); return; }
  if (p.type === 'chart') { el.innerHTML = chartSvg(p, Math.max(0, Math.min(100, p.grow ?? 100)) / 100); return; }
  let t = el.firstChild;
  if (!t || t.className !== 'st-text') { el.replaceChildren(); t = el.appendChild(Object.assign(document.createElement('div'), { className: 'st-text' })); }
  const words = p.text || ' ', chars = [...words], rev = p.reveal ?? 100;
  if (rev >= 100) t.textContent = words;
  else { const n = Math.round((chars.length * Math.max(0, rev)) / 100); t.replaceChildren(chars.slice(0, n).join(''), Object.assign(document.createElement('span'), { className: 'st-rest', textContent: chars.slice(n).join('') })); } // (the rest is there, unseen, so the box keeps its size)
  t.style.letterSpacing = p.spacing ? p.spacing / 100 + 'em' : '';
  const o = colour(p.outline), bg = colour(p.bg);
  Object.assign(t.style, {
    fontFamily: fontStack(p.font), fontSize: (p.size > 0 ? p.size : 12) / boxOf(p) + 'cqw', color: colour(p.color, '#ffffff'),
    fontWeight: p.bold ? '700' : '400', fontStyle: p.italic ? 'italic' : 'normal', textAlign: ['left', 'right'].includes(p.align) ? p.align : 'center',
    textShadow: o ? [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([x, y]) => `${x * 0.05}em ${y * 0.05}em 0 ${o}`).join(', ') : '',
    background: bg, padding: bg ? '0.25em 0.45em' : '0', borderRadius: bg ? '0.35em' : '0',
  });
}
/** Put a new text or shape in the scene, in front, and select it. */
function addMade(type, shape = 'round') {
  if (!scene) return;
  const p = type === 'chart' ? { id: uid(), type, ...newChart(shape), bg: '#ffffff', build: 1.5, x: 0.5, y: 0.45, w: 0.45, rot: 0, flip: false }
    : type === 'text'
    ? { id: uid(), type, text: 'Your text here', font: 'rounded', size: 12, color: '#ffffff', bold: true, align: 'center', outline: '#1d1a17', x: 0.5, y: 0.2, w: 0.5, rot: 0, flip: false }
    : { id: uid(), type, shape, aspect: SHAPES.find(([k]) => k === shape)?.[2] ?? 0.6, fill: shape === 'bubble' ? '#ffffff' : '#e8742f', stroke: '#1d1a17', strokeW: 2, x: 0.5, y: 0.5, w: 0.22, rot: 0, flip: false };
  scene.art = [...(scene.art || []), p];
  placeLayer(scene, 'a:' + p.id);
  save();
  showArt(scene, { fade: 200 });
  renderTimeline();
  selectArt(p.id);
  if (type === 'text') setTimeout(() => $('#mk-text')?.select(), 50);
}
// ---- fonts: the six built in, and the ones in fonts/ (added from Google Fonts, or uploaded). A text's font is a built-in key or 'f:<family>'.
let fontList = []; // [{ family, source, category?, faces: [{ file, weight, style, range? }] }] from /api/fonts
const FONT_FALLBACK = { Serif: 'Georgia, serif', Handwriting: 'cursive', Monospace: 'monospace' };
function fontStack(key) {
  if (!key?.startsWith('f:')) return (FONTS.find(([k]) => k === key) || FONTS[0])[2];
  const fam = key.slice(2).replace(/["\\]/g, ''), f = fontList.find((x) => x.family === fam);
  return `"${fam}", ${FONT_FALLBACK[f?.category] || 'system-ui, sans-serif'}`;
}
const fontOptions = () => [...FONTS.map(([k, l]) => [k, l]), ...fontList.map((f) => ['f:' + f.family, f.family])];
/** Load a font now (it loads by itself when text uses it; this redraws the outline once it has). */
const useFont = (key) => { if (key?.startsWith('f:')) document.fonts.load(`16px "${key.slice(2)}"`).then(() => drawArtSel(), () => {}); };
document.fonts.addEventListener('loadingdone', () => drawArtSel());
async function loadFonts() {
  try { const r = await fetch('/api/fonts'); fontList = r.ok ? await r.json() : []; } catch { fontList = []; }
  const fmt = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' };
  let style = $('#font-faces');
  if (!style) style = document.head.appendChild(Object.assign(document.createElement('style'), { id: 'font-faces' }));
  style.textContent = fontList.flatMap((f) => f.faces.map((x) => `@font-face { font-family: "${f.family.replace(/["\\]/g, '')}"; src: url("/fonts/${encodeURIComponent(x.file)}") format("${fmt[x.file.split('.').pop()] || 'woff2'}"); font-weight: ${+x.weight || 400}; font-style: ${x.style === 'italic' ? 'italic' : 'normal'}; font-display: swap;${x.range && /^[U+0-9A-Fa-f\-, ?]+$/.test(x.range) ? ` unicode-range: ${x.range};` : ''} }`)).join('\n');
}
loadFonts();
/** The font browser: your fonts, Google Fonts to add (they are downloaded to fonts/, then work offline), and uploading font files. onPick(key) uses one. */
function openFonts(onPick) {
  const dlg = document.createElement('dialog');
  dlg.className = 'lightbox font-box';
  dlg.innerHTML = `<h2>Fonts</h2>
    <div class="fb-sec">Your fonts</div><ul class="fb-list fb-mine"></ul>
    <div class="fb-sec">Google Fonts <span class="hint">free fonts, downloaded to this computer when you add one</span></div>
    <div class="fb-search"><input type="search" placeholder="Search Google Fonts…" spellcheck="false">
      <select title="Kind of font"><option value="">All kinds</option><option>Sans Serif</option><option>Serif</option><option>Display</option><option>Handwriting</option><option>Monospace</option></select></div>
    <ul class="fb-list fb-google"></ul><button type="button" class="small fb-more" hidden>More</button>
    <div class="row lb-buttons"><button type="button" class="fb-upload" title="TTF, OTF, WOFF or WOFF2. The file's name names the font; Bold or Italic in it makes it the bold or italic of that family">Upload font files…</button>
      <input type="file" accept=".ttf,.otf,.woff,.woff2,font/*" multiple hidden><span class="spacer"></span><button type="button" class="primary fb-done">Done</button></div>`;
  document.body.appendChild(dlg);
  const mine = $('.fb-mine', dlg), list = $('.fb-google', dlg), q = $('input[type=search]', dlg), cat = $('select', dlg), more = $('.fb-more', dlg), file = $('input[type=file]', dlg);
  const close = () => { if (dlg.open) dlg.close(); };
  const pick = (key) => { close(); onPick?.(key); };
  const row = (family, sample, meta, buttons) => {
    const li = document.createElement('li');
    li.innerHTML = '<span class="fb-sample"></span><span class="fb-meta"></span><span class="fb-acts"></span>';
    $('.fb-sample', li).textContent = family; $('.fb-sample', li).style.fontFamily = sample;
    $('.fb-meta', li).textContent = meta;
    for (const [text, title, run, cls] of buttons) $('.fb-acts', li).appendChild(Object.assign(document.createElement('button'), { type: 'button', className: 'small ' + (cls || ''), textContent: text, title, onclick: run }));
    return li;
  };
  const drawMine = () => {
    mine.replaceChildren();
    if (!fontList.length) mine.appendChild(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'None yet: add one from Google Fonts below, or upload a font file.' }));
    for (const f of fontList) mine.appendChild(row(f.family, fontStack('f:' + f.family), f.source === 'google' ? `Google Fonts · ${f.category || ''}` : 'Uploaded', [
      ...(onPick ? [['Use', 'Use this font for the text', () => pick('f:' + f.family), 'primary']] : []),
      ['✕', 'Remove this font from this computer', async () => {
        const uses = compositions.flatMap((c) => c.scenes).flatMap((sc) => sc.art || []).filter((p) => p.font === 'f:' + f.family).length;
        if (!(await ui.confirm(`Remove the font "${f.family}"?${uses ? ` ${uses} text${uses > 1 ? 's use' : ' uses'} it; ${uses > 1 ? 'they' : 'it'} will show in a standard font instead.` : ''}`, { title: 'Remove font', ok: 'Remove', danger: true }))) return;
        await fetch('/api/fonts/' + encodeURIComponent(f.family), { method: 'DELETE' });
        await loadFonts(); drawMine(); search(); renderArtProps();
      }, 'del'],
    ]));
  };
  const previewed = new Set();
  const preview = (family) => {
    const name = 'pv ' + family;
    if (!previewed.has(family)) { previewed.add(family); const ff = new FontFace(name, `url("/api/fonts/preview?family=${encodeURIComponent(family)}")`); document.fonts.add(ff); ff.load().catch(() => {}); }
    return `"${name}", system-ui`;
  };
  let page = 0, seq = 0, timer = 0;
  const search = async (next = false) => {
    page = next ? page + 1 : 0;
    const my = ++seq, params = new URLSearchParams({ page });
    if (q.value.trim()) params.set('search', q.value.trim());
    if (cat.value) params.set('category', cat.value);
    if (!next) { list.replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'Loading…' })); more.hidden = true; }
    let d;
    try { const r = await fetch('/api/fonts/google?' + params); d = await r.json(); if (!r.ok) throw new Error(d.error); } catch (e) { if (my === seq) list.replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: `Couldn't reach Google Fonts${e.message ? ` (${e.message})` : ''}. You can still upload font files.` })); return; }
    if (my !== seq) return;
    if (!next) list.replaceChildren();
    if (!d.fonts.length && !next) list.appendChild(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'No Google font matches.' }));
    for (const f of d.fonts) {
      const have = fontList.some((x) => x.family === f.family);
      const li = row(f.family, preview(f.family), `${f.category} · ${f.styles.length} style${f.styles.length > 1 ? 's' : ''}`, [[have ? (onPick ? 'Use' : 'Added ✓') : 'Add', have ? 'It is on this computer' : 'Download it to this computer (then it works offline)', async (e) => {
        if (have) { if (onPick) pick('f:' + f.family); return; }
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Adding…';
        const r = await fetch('/api/fonts/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ family: f.family }) });
        if (!r.ok) { b.disabled = false; b.textContent = 'Add'; return ui.alert((await r.json().catch(() => ({}))).error || 'Could not add it.', 'Add font'); }
        await loadFonts(); toast(`Added ${f.family}.`);
        if (onPick) pick('f:' + f.family); else { drawMine(); search(); }
      }, have ? '' : 'primary']]);
      list.appendChild(li);
    }
    more.hidden = (page + 1) * 40 >= d.total;
  };
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => search(), 300); };
  cat.onchange = () => search();
  more.onclick = () => search(true);
  $('.fb-upload', dlg).onclick = () => file.click();
  file.onchange = async () => {
    const files = [...file.files]; file.value = '';
    const bad = []; let last = null;
    for (const f of files) {
      const r = await fetch('/api/fonts?name=' + encodeURIComponent(f.name), { method: 'POST', body: f });
      const d = await r.json().catch(() => ({}));
      if (r.ok) last = d; else bad.push(`${f.name}: ${d.error || 'not added'}`);
    }
    await loadFonts(); drawMine();
    if (bad.length) ui.alert(bad.join('\n'), 'Some fonts were not added');
    else if (last) { toast(`Added ${last.family}.`); if (onPick && files.length) pick('f:' + last.family); }
  };
  $('.fb-done', dlg).onclick = close;
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => dlg.remove());
  drawMine(); search();
  dlg.showModal();
  q.focus();
}
const artSizes = new Map();   // file → { w, h }: the natural size of pictures and videos the server couldn't read (found by loading them)
/** The natural size of a piece of art (null if it won't load), so it can keep its proportions. */
function artSize(f) {
  if (!f) return Promise.resolve(null);
  if (f.w && f.h) return Promise.resolve({ w: f.w, h: f.h });
  if (artSizes.get(f.file) instanceof Promise) return artSizes.get(f.file);
  if (artSizes.has(f.file)) return Promise.resolve(artSizes.get(f.file));
  const video = f.kind === 'video', probe = document.createElement(video ? 'video' : 'img');
  const got = new Promise((resolve) => {
    const done = () => {
      const w = video ? probe.videoWidth : probe.naturalWidth, h = video ? probe.videoHeight : probe.naturalHeight;
      probe.removeAttribute('src'); if (video) probe.load();
      if (w && h) { artSizes.set(f.file, { w, h }); f.w = w; f.h = h; resolve({ w, h }); } else { artSizes.delete(f.file); resolve(null); }
    };
    probe.addEventListener(video ? 'loadedmetadata' : 'load', done, { once: true });
    probe.addEventListener('error', done, { once: true });
    setTimeout(done, 8000);
    if (video) probe.preload = 'metadata';
    probe.src = f.url;
  });
  artSizes.set(f.file, got);
  return got;
}
/** A new piece's width: a quarter of the stage, or less for a tall drawing so it fits in half the height. */
function defaultArtW(size) {
  const SW = stageEl.clientWidth || 16, SH = stageEl.clientHeight || 9;
  return +Math.min(0.25, size?.w && size?.h ? (0.5 * SH * (size.w / size.h)) / SW : 0.25).toFixed(4);
}
/** Width (a fraction of the stage's) that makes a picture of this proportion cover the 16:9 stage, centred and upright. */
const coverWidth = (size) => (size ? +Math.max(1, size.w / size.h / (16 / 9)).toFixed(4) : 1);

/** A scene's layers, back to front: [{ key, kind: 'art' | 'puppet', art?, cast?, item }] (item: the piece of art, or the puppet's lane) */
function sceneLayers(sc) {
  const art = sc?.art || [];
  const known = new Map([...comp.cast.filter((c) => laneOf(sc, c.id)).map((c) => ['p:' + c.id, { kind: 'puppet', cast: c, item: laneOf(sc, c.id) }]), ...art.map((p) => ['a:' + p.id, { kind: 'art', art: p, item: p }])]);
  const order = (sc?.layers || []).filter((k, i, all) => known.has(k) && all.indexOf(k) === i);
  for (const k of known.keys()) if (!order.includes(k)) order.push(k);
  return order.map((key) => ({ key, ...known.get(key) }));
}
/** What a piece of art is like at time t: { x, y, w, rot, opacity } (see valueAt). */
function artAt(p, t) {
  const L = { kind: 'art', art: p, item: p }, pos = valueAt(L, 'pos', t), fx = fxAt(L, t), look = {};
  for (const [k, d] of Object.entries(XPROPS)) if (onType(d, p.type)) look[d.field] = isAnimated(p, k) ? valueAt(L, k, t) : p[d.field]; // (an optional colour that is off stays off)
  if (running && growsIn(p)) look.grow = Math.min(p.grow ?? 100, (100 * Math.max(0, t - spanIn(p))) / (p.build ?? 1.5)); // (in the editor it is drawn whole, to work on)
  const sc = scaleAt(L, t); // (w: the width it is laid out at; sx, sy: Scale X and Y apart, or flipped, drawn about its middle)
  return { x: pos.x, y: pos.y, w: sc.size, sx: sc.fx, sy: sc.fy, rot: valueAt(L, 'rot', t), opacity: valueAt(L, 'opacity', t), fx, look, tr: editorLook(transLook(transNow(p, t))) };
}
/** The CSS filter for a piece's effects and opacity (drop-shadow and glow follow its outline: a picture's, a shape's, the letters'). */
// ---- SVG filters: effects that work on the pixels (a graph of filter primitives), for what the CSS filter functions can't do ----
// A shared filter serves everything with the same look (its id spells the look out). An element's own filter has numbers that change as they
// animate (a spotlight that moves, a dissolve), so they are changed in place rather than making a filter per value: useFilter gives an element
// its own when it is named, else a shared one. A filter whose element has left the page is taken away. Some filters move by themselves
// (boiling lines, ripples, a hologram's flicker, film grain): animate() runs them about 60 times a second while they are on the page.
const SVGNS = 'http://www.w3.org/2000/svg';
const svgFx = { defs: null, shared: new Map(), own: new WeakMap(), owned: new Set(), anims: new Map(), timer: 0, n: 0, swept: 0 };
const BOIL_FRAMES = 3; // (animators loop three tracings)
const R10 = { x: '-10%', y: '-10%', width: '120%', height: '120%' };
const LUM = '0.2126 0.7152 0.0722 0 0';
const LUM_MATRIX = `${LUM}  ${LUM}  ${LUM}  0 0 0 1 0`;
const rgb01 = (c, dflt) => hex2(colour(c, dflt)).map((v) => v / 255);
const fxUrl = (id) => `url(#${id})`;
function makeFilter(id, region, inner) {
  if (!svgFx.defs) {
    svgFx.defs = document.createElementNS(SVGNS, 'svg');
    svgFx.defs.setAttribute('aria-hidden', 'true');
    svgFx.defs.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    document.body.appendChild(svgFx.defs);
  }
  const f = document.createElementNS(SVGNS, 'filter');
  f.id = id;
  for (const [a, v] of Object.entries({ x: '0', y: '0', width: '1', height: '1', ...region, 'color-interpolation-filters': 'sRGB' })) f.setAttribute(a, v);
  f.innerHTML = inner;
  svgFx.defs.appendChild(f);
  return f;
}
function sharedFilter(id, region, inner) {
  id = id.replace(/[^\w-]/g, '_');
  if (!svgFx.shared.has(id)) svgFx.shared.set(id, makeFilter(id, region, inner));
  fxTimer();
  return id;
}
/** el's own filter of this kind: inner made once, then set(filter, vals) whenever vals change. */
function ownFilter(el, kind, region, inner, set, vals) {
  let m = svgFx.own.get(el);
  if (!m) svgFx.own.set(el, (m = {}));
  let o = m[kind];
  if (!o || !o.f.isConnected) {
    o = m[kind] = { id: `fx-${kind}-${++svgFx.n}`, key: '' };
    o.f = makeFilter(o.id, region, inner);
    svgFx.owned.add({ el, f: o.f });
    fxTimer();
  }
  const key = JSON.stringify(vals);
  if (key !== o.key) { o.key = key; o.f._v = vals; set(o.f, vals); }
  return o.id;
}
/** el's own filter (its numbers animate in place), or with no el one shared by everything with these values. */
function useFilter(el, kind, region, inner, set, vals) {
  if (el) return ownFilter(el, kind, region, inner, set, vals);
  const id = sharedFilter(`${kind}-${Object.values(vals).join('-')}`, region, inner), f = svgFx.shared.get(id);
  if (!f._v) { f._v = vals; set(f, vals); }
  return id;
}
/** Run fn(now) about 60 times a second while el is on the page. */
function animate(el, fn) { svgFx.anims.set(el, fn); fxTimer(); }
const fxTimer = () => { if (!svgFx.timer) svgFx.timer = setInterval(fxTick, 1000 / 60); };
function fxTick() {
  const now = performance.now();
  for (const [el, fn] of svgFx.anims) { if (!el.isConnected) { svgFx.anims.delete(el); continue; } fn(now); }
  if (now - svgFx.swept > 2000) { // (sweep up the filters of elements that are gone)
    svgFx.swept = now;
    for (const o of svgFx.owned) if (!o.el.isConnected) { o.f.remove(); svgFx.owned.delete(o); }
    if (svgFx.shared.size > 200) for (const [id, f] of svgFx.shared) if (!document.querySelector(`[style*="#${id}"]`)) { f.remove(); svgFx.shared.delete(id); }
  }
  if (!svgFx.anims.size && !svgFx.owned.size) { clearInterval(svgFx.timer); svgFx.timer = 0; }
}
/** Boiling line: fractal noise pushes the pixels about, like a hand-drawn line traced again each frame. */
function boilFilter(amount, size, rate) {
  const id = sharedFilter(`boil-${amount}-${size}-${rate}`, R10,
    `<feTurbulence type="fractalNoise" baseFrequency="${(1 / size).toFixed(4)}" numOctaves="2" seed="1" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="${(amount * 2).toFixed(2)}" xChannelSelector="R" yChannelSelector="G"/>`);
  const f = svgFx.shared.get(id);
  if (!svgFx.anims.has(f)) {
    const turb = f.firstElementChild;
    let last = -1;
    animate(f, (now) => { const fr = Math.floor((now / 1000) * rate) % BOIL_FRAMES; if (fr !== last) { last = fr; turb.setAttribute('seed', String(fr * 17 + 1)); } });
  }
  return id;
}
/** Ripple / heat haze: like the boiling line, but the noise flows smoothly from one pattern into the next. */
function rippleFilter(amount, size, speed) {
  const bf = (1 / size).toFixed(4);
  const id = sharedFilter(`ripple-${amount}-${size}-${speed}`, R10,
    `<feTurbulence type="fractalNoise" baseFrequency="${bf}" numOctaves="2" seed="1" result="a"/>
    <feTurbulence type="fractalNoise" baseFrequency="${bf}" numOctaves="2" seed="2" result="b"/>
    <feComposite in="a" in2="b" operator="arithmetic" k1="0" k2="1" k3="0" k4="0" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="${(amount * 2).toFixed(2)}" xChannelSelector="R" yChannelSelector="G"/>`);
  const f = svgFx.shared.get(id);
  if (!svgFx.anims.has(f)) {
    const [ta, tb] = f.querySelectorAll('feTurbulence'), mix = f.querySelector('feComposite');
    let seg = -1;
    animate(f, (now) => {
      const ph = (now / 1000) * speed * 0.8, i = Math.floor(ph), u = ph - i, e = u * u * (3 - 2 * u);
      if (i !== seg) { seg = i; ta.setAttribute('seed', String((i % 997) + 1)); tb.setAttribute('seed', String(((i + 1) % 997) + 1)); }
      mix.setAttribute('k2', (1 - e).toFixed(3)); mix.setAttribute('k3', e.toFixed(3));
    });
  }
  return id;
}
/** Sticker outline: the shape grown by r px, rounded, filled with a colour and laid under it. */
function stickerFilter(color, r) {
  return sharedFilter(`sticker-${color}-${r}`, { x: '-15%', y: '-15%', width: '130%', height: '130%' },
    `<feMorphology in="SourceAlpha" operator="dilate" radius="${(r * 0.6).toFixed(2)}" result="d"/>
    <feGaussianBlur in="d" stdDeviation="${(r * 0.4).toFixed(2)}" result="b"/>
    <feComponentTransfer in="b" result="m"><feFuncA type="linear" slope="3" intercept="-0.5"/></feComponentTransfer>
    <feFlood flood-color="${color}"/><feComposite in2="m" operator="in" result="o"/>
    <feMerge><feMergeNode in="o"/><feMergeNode in="SourceGraphic"/></feMerge>`);
}
/** Spotlight on el: a pool of light at (x, y) % of it, radius size % of its width, soft 0 (hard edge) to 100, dark 0 to 100 (outside the pool). */
function spotFilter(el, fx) {
  const w = el.offsetWidth || 1, h = el.offsetHeight || 1;
  const vals = { x: (fx.spotX ?? 50) / 100 * w, y: (fx.spotY ?? 45) / 100 * h, R: Math.max(1, (fx.spotSize ?? 25) / 100 * w), soft: (fx.spotSoft ?? 50) / 100, dark: (fx.spotDark ?? 70) / 100, color: colour(fx.spotColor, '#fff4dc') };
  return ownFilter(el, 'spot', {}, `<feDiffuseLighting in="SourceAlpha" surfaceScale="0" diffuseConstant="1" result="L"><feSpotLight pointsAtZ="0"/></feDiffuseLighting>
    <feComponentTransfer in="L" result="A"><feFuncR type="linear"/><feFuncG type="linear"/><feFuncB type="linear"/></feComponentTransfer>
    <feComposite in="SourceGraphic" in2="A" operator="arithmetic" k1="1" k2="0" k3="0" k4="0"/>`, (f, v) => {
    // Straight down from height z: the light is cos^(n+1) of the angle off its axis, so it is at half strength at the pool's edge (R) when z is this.
    const n = 1 + 79 * (1 - v.soft) ** 2, c = 0.5 ** (1 / (n + 1)), z = (v.R * c) / Math.sqrt(1 - c * c), amb = 1 - v.dark;
    f.firstElementChild.setAttribute('lighting-color', v.color);
    const s = f.querySelector('feSpotLight');
    for (const [a, x] of Object.entries({ x: v.x, y: v.y, z, pointsAtX: v.x, pointsAtY: v.y, specularExponent: n })) s.setAttribute(a, x.toFixed(2));
    for (const fn of f.querySelectorAll('feComponentTransfer > *')) { fn.setAttribute('slope', (1 - amb).toFixed(3)); fn.setAttribute('intercept', amb.toFixed(3)); }
  }, vals);
}
/** Felt or paper: a bumpy grain, lit from the top left, pressed into the colours. */
function textureFilter(s, size) {
  return useFilter(null, 'texture', {}, `<feTurbulence type="fractalNoise" numOctaves="4" seed="3" result="n"/>
    <feColorMatrix in="n" type="luminanceToAlpha" result="h"/>
    <feDiffuseLighting in="h" surfaceScale="3" diffuseConstant="1.2" lighting-color="#fff" result="l"><feDistantLight azimuth="225" elevation="55"/></feDiffuseLighting>
    <feBlend in="SourceGraphic" in2="l" mode="multiply" result="b"/>
    <feComposite in="b" in2="SourceGraphic" operator="arithmetic" k1="0" k4="0" result="m"/>
    <feComposite in="m" in2="SourceAlpha" operator="in"/>`, (f, v) => {
    f.querySelector('feTurbulence').setAttribute('baseFrequency', (1 / v.size).toFixed(4));
    const c = f.querySelectorAll('feComposite')[0];
    c.setAttribute('k2', v.s); c.setAttribute('k3', +(1 - v.s).toFixed(3));
  }, { s: +s.toFixed(2), size: +Math.max(0.5, size).toFixed(1) });
}
/** Silhouette: the shape filled with one colour, a amount of the way. */
function silFilter(el, a, color) {
  return useFilter(el, 'sil', {}, `<feFlood result="c"/><feComposite in="c" in2="SourceAlpha" operator="in" result="s"/>
    <feComposite in="s" in2="SourceGraphic" operator="arithmetic" k1="0" k4="0"/>`, (f, v) => {
    f.querySelector('feFlood').setAttribute('flood-color', v.c);
    const c = f.querySelectorAll('feComposite')[1];
    c.setAttribute('k2', v.a); c.setAttribute('k3', +(1 - v.a).toFixed(3));
  }, { a: +a.toFixed(3), c: color });
}
/** Rim light: a bright edge on the side the light comes from (angle: 0 from above, 90 from the right). */
function rimFilter(el, w, angle, color) {
  return useFilter(el, 'rim', R10, `<feOffset in="SourceAlpha" result="o"/>
    <feComposite in="SourceAlpha" in2="o" operator="out" result="e"/><feGaussianBlur in="e" result="eb"/>
    <feComposite in="eb" in2="SourceAlpha" operator="in" result="e2"/><feFlood/><feComposite in2="e2" operator="in" result="rim"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="rim"/></feMerge>`, (f, v) => {
    const a = (v.angle * Math.PI) / 180, o = f.querySelector('feOffset');
    o.setAttribute('dx', (-Math.sin(a) * v.w).toFixed(2)); o.setAttribute('dy', (Math.cos(a) * v.w).toFixed(2));
    f.querySelector('feGaussianBlur').setAttribute('stdDeviation', (v.w * 0.3).toFixed(2));
    f.querySelector('feFlood').setAttribute('flood-color', v.c);
  }, { w: +w.toFixed(2), angle: +angle.toFixed(1), c: color });
}
/** Toon: each colour cut down to a few flat steps. */
function toonFilter(levels) {
  const n = Math.max(2, Math.round(levels)), tv = Array.from({ length: n }, (_, i) => +(i / (n - 1)).toFixed(3)).join(' ');
  return sharedFilter(`toon-${n}`, {}, `<feComponentTransfer><feFuncR type="discrete" tableValues="${tv}"/><feFuncG type="discrete" tableValues="${tv}"/><feFuncB type="discrete" tableValues="${tv}"/></feComponentTransfer>`);
}
/** Duotone: the lights and darks mapped onto two colours. */
function duoFilter(el, a, dark, light) {
  return useFilter(el, 'duo', {}, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="g"/>
    <feComponentTransfer in="g" result="d"><feFuncR type="table"/><feFuncG type="table"/><feFuncB type="table"/></feComponentTransfer>
    <feComposite in="d" in2="SourceGraphic" operator="arithmetic" k1="0" k4="0"/>`, (f, v) => {
    const d = rgb01(v.dark, '#000000'), l = rgb01(v.light, '#ffffff');
    [...f.querySelectorAll('feComponentTransfer > *')].forEach((fn, i) => fn.setAttribute('tableValues', `${d[i].toFixed(3)} ${l[i].toFixed(3)}`));
    const c = f.querySelector('feComposite');
    c.setAttribute('k2', v.a); c.setAttribute('k3', +(1 - v.a).toFixed(3));
  }, { a: +a.toFixed(3), dark, light });
}
/** Emboss / bevel: the edges rounded up and lit from one side, like clay or a carved cut-out. */
function bevelFilter(el, depth, angle) {
  return useFilter(el, 'bevel', {}, `<feGaussianBlur in="SourceAlpha" result="b"/>
    <feDiffuseLighting in="b" diffuseConstant="1" lighting-color="#fff" result="dl"><feDistantLight elevation="45"/></feDiffuseLighting>
    <feComposite in="SourceGraphic" in2="dl" operator="arithmetic" k1="1.414" k2="0" k3="0" k4="0" result="sh"/>
    <feSpecularLighting in="b" specularConstant="0.9" specularExponent="18" lighting-color="#fff" result="sp"><feDistantLight elevation="45"/></feSpecularLighting>
    <feComposite in="sp" in2="SourceAlpha" operator="in" result="spi"/>
    <feComposite in="sh" in2="spi" operator="arithmetic" k1="0" k2="1" k3="0.7" k4="0" result="lit"/>
    <feComposite in="lit" in2="SourceAlpha" operator="in"/>`, (f, v) => {
    f.querySelector('feGaussianBlur').setAttribute('stdDeviation', (v.d / 2).toFixed(2));
    for (const l of f.querySelectorAll('feDiffuseLighting, feSpecularLighting')) l.setAttribute('surfaceScale', (v.d * 1.5).toFixed(2));
    for (const l of f.querySelectorAll('feDistantLight')) l.setAttribute('azimuth', (v.angle - 90).toFixed(1));
  }, { d: +Math.max(0.5, depth).toFixed(2), angle: +angle.toFixed(1) });
}
/** Pixelate: one colour per b × b block (a pixel picked from each block, grown to fill it). */
function pixelFilter(b) {
  b = Math.max(2, Math.round(b));
  return sharedFilter(`pixel-${b}`, {}, `<feFlood x="${Math.floor(b / 2)}" y="${Math.floor(b / 2)}" width="1" height="1" flood-color="#000"/>
    <feComposite width="${b}" height="${b}"/><feTile result="dots"/>
    <feComposite in="SourceGraphic" in2="dots" operator="in"/><feMorphology operator="dilate" radius="${(b / 2).toFixed(1)}"/>`);
}
/** Halftone: printed dots on a grid of cell s px, bigger where it is darker, in its own colours on a pale paper. */
function halftoneFilter(s) {
  s = Math.max(3, Math.round(s));
  const cell = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><radialGradient id="g" r="0.71"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient><rect width="${s}" height="${s}" fill="url(#g)"/></svg>`)}`;
  const inv = '-0.2126 -0.7152 -0.0722 0 1';
  return sharedFilter(`halftone-${s}`, {}, `<feImage href="${cell}" x="0" y="0" width="${s}" height="${s}" preserveAspectRatio="none" result="cell"/>
    <feTile in="cell" result="grid"/>
    <feColorMatrix in="SourceGraphic" type="matrix" values="${inv}  ${inv}  ${inv}  0 0 0 0 1" result="dark"/>
    <feComposite in="dark" in2="grid" operator="arithmetic" k1="0" k2="1" k3="1" k4="-1" result="diff"/>
    <feColorMatrix in="diff" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  6 0 0 0 0" result="m"/>
    <feComposite in="SourceGraphic" in2="m" operator="in" result="ink"/>
    <feFlood flood-color="#fff" result="w"/>
    <feComposite in="SourceGraphic" in2="w" operator="arithmetic" k1="0" k2="0.3" k3="0.7" k4="0" result="pt"/>
    <feComposite in="pt" in2="SourceAlpha" operator="in" result="paper"/>
    <feMerge><feMergeNode in="paper"/><feMergeNode in="ink"/></feMerge>`);
}
/** Hologram: tinted one colour, its red and blue pulled apart, in scanlines that flicker. */
function holoFilter(s, color) {
  const c = rgb01(color, '#5ff2ff'), tv = (i) => `0 ${c[i].toFixed(3)} 1`;
  const lines = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="2" fill="#fff"/><rect y="2" width="4" height="1" fill="#fff" fill-opacity="0.2"/></svg>')}`;
  const id = sharedFilter(`holo-${s}-${color}`, R10, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="g"/>
    <feComponentTransfer in="g" result="t"><feFuncR type="table" tableValues="${tv(0)}"/><feFuncG type="table" tableValues="${tv(1)}"/><feFuncB type="table" tableValues="${tv(2)}"/></feComponentTransfer>
    <feOffset in="t" dx="-2" result="tl"/><feOffset in="t" dx="2" result="tr"/>
    <feColorMatrix in="tl" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/>
    <feColorMatrix in="t" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="gg"/>
    <feColorMatrix in="tr" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b"/>
    <feBlend in="r" in2="gg" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen" result="rgb"/>
    <feImage href="${lines}" x="0" y="0" width="4" height="3" result="cell"/><feTile in="cell" result="lines"/>
    <feComposite in="rgb" in2="lines" operator="in" result="sl"/>
    <feComponentTransfer in="sl" result="fl"><feFuncA type="linear" slope="0.85"/></feComponentTransfer>
    <feComposite in="fl" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${s}" k3="${+(1 - s).toFixed(3)}" k4="0"/>`);
  const f = svgFx.shared.get(id);
  if (!svgFx.anims.has(f)) {
    const a = f.querySelector('feFuncA'), [ol, or] = f.querySelectorAll('feOffset');
    let last = 0;
    animate(f, (now) => {
      if (now - last < 50) return;
      last = now;
      const glitch = Math.random() < 0.04, d = glitch ? 3 + Math.random() * 6 : 2;
      a.setAttribute('slope', (glitch ? 0.45 : 0.78 + Math.random() * 0.14).toFixed(3));
      ol.setAttribute('dx', (-d).toFixed(1)); or.setAttribute('dx', d.toFixed(1));
    });
  }
  return id;
}
/** Motion blur: copies smeared len px along a line (angle: 0 is across, 90 is up and down). */
const MB_TAPS = 9;
function mblurFilter(el, len, angle, kind = 'mblur') {
  let inner = '', acc = 'o0';
  for (let i = 0; i < MB_TAPS; i++) inner += `<feOffset in="SourceGraphic" result="o${i}"/>`;
  for (let i = 1; i < MB_TAPS; i++) { inner += `<feComposite in="${acc}" in2="o${i}" operator="arithmetic" k1="0" k2="${(i / (i + 1)).toFixed(4)}" k3="${(1 / (i + 1)).toFixed(4)}" k4="0" result="a${i}"/>`; acc = `a${i}`; }
  inner += `<feGaussianBlur in="${acc}"/>`;
  return useFilter(el, kind, { x: '-25%', y: '-25%', width: '150%', height: '150%' }, inner, (f, v) => {
    const a = (v.angle * Math.PI) / 180, cs = Math.cos(a), sn = -Math.sin(a);
    f.querySelectorAll('feOffset').forEach((o, i) => { const d = (i / (MB_TAPS - 1) - 0.5) * v.len; o.setAttribute('dx', (d * cs).toFixed(2)); o.setAttribute('dy', (d * sn).toFixed(2)); });
    f.querySelector('feGaussianBlur').setAttribute('stdDeviation', (v.len / MB_TAPS / 2).toFixed(2));
  }, { len: +len.toFixed(1), angle: +angle.toFixed(1) });
}
/** A displacement map (as a data URL) of a ring of radius r px, rw px wide, round (cx, cy) (fractions of W × H), pushing outwards. */
const shockMaps = new Map();
function shockMap(cx, cy, r, rw, W, H) {
  const key = [cx, cy, r, rw, W, H].map((v) => v.toFixed(2)).join(',');
  if (shockMaps.has(key)) return shockMaps.get(key);
  const N = 128, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const dx = ((i + 0.5) / N) * W - cx * W, dy = ((j + 0.5) / N) * H - cy * H, d = Math.hypot(dx, dy), q = (d - r) / rw;
    const v = Math.abs(q) < 1 ? Math.sin(Math.PI * q) * (1 - q * q) : 0, o = (j * N + i) * 4;
    img.data[o] = 128 + 127 * v * (d ? dx / d : 0); img.data[o + 1] = 128 + 127 * v * (d ? dy / d : 0); img.data[o + 2] = 128; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const url = cv.toDataURL();
  if (shockMaps.size > 80) shockMaps.delete(shockMaps.keys().next().value);
  shockMaps.set(key, url);
  return url;
}
/** Shockwave: a ring that bends what is under it, spreading out from (x, y) % as progress goes from 0 to 100, and fading as it goes. */
function shockFilter(el, fx, k) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1;
  const vals = { p: +Math.min(1, Math.max(0, (fx.shock ?? 40) / 100)).toFixed(3), x: fx.shockX ?? 50, y: fx.shockY ?? 50, size: fx.shockSize ?? 60, s: +((fx.shockStrength ?? 20) * k).toFixed(1), W, H };
  return ownFilter(el, 'shock', {}, `<feImage preserveAspectRatio="none" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" xChannelSelector="R" yChannelSelector="G"/>`, (f, v) => {
    const big = Math.max(v.W, v.H), R = (v.p * v.size / 100) * big, rw = Math.max(4, (0.12 * v.size / 100) * big), img = f.querySelector('feImage');
    img.setAttribute('href', shockMap(v.x / 100, v.y / 100, R, rw, v.W, v.H));
    for (const [a, x] of Object.entries({ x: 0, y: 0, width: v.W, height: v.H })) img.setAttribute(a, x);
    f.querySelector('feDisplacementMap').setAttribute('scale', (v.s * 2 * (1 - v.p)).toFixed(2));
  }, vals);
}
/** Dissolve on el: have (0 to 1) of it shows, broken up by ragged noise with a glowing ember edge. */
function dissolveFilter(el, have) {
  const w = el.offsetWidth || 1, h = el.offsetHeight || 1, E = 0.07, S = 40, t = 0.18 - E + have * (0.84 - 0.18 + E);
  const m = (th) => `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${-S} 0 0 0 ${(S * th).toFixed(3)}`;
  return ownFilter(el, 'dissolve', { x: '-5%', y: '-5%', width: '110%', height: '110%' }, `<feTurbulence type="fractalNoise" numOctaves="3" seed="7" result="n"/>
    <feColorMatrix in="n" type="matrix" result="m"/><feColorMatrix in="n" type="matrix" result="m2"/>
    <feComposite in="SourceGraphic" in2="m" operator="in" result="keep"/>
    <feComposite in="m2" in2="m" operator="out" result="band"/><feComposite in="band" in2="SourceAlpha" operator="in" result="band2"/>
    <feFlood flood-color="#ff7a1a"/><feComposite in2="band2" operator="in" result="ember"/><feGaussianBlur in="ember" stdDeviation="2" result="eg"/>
    <feMerge><feMergeNode in="eg"/><feMergeNode in="ember"/><feMergeNode in="keep"/></feMerge>`, (f, v) => {
    f.querySelector('feTurbulence').setAttribute('baseFrequency', (6 / Math.max(v.w, v.h, 1)).toFixed(5));
    const [a, b] = f.querySelectorAll('feColorMatrix');
    a.setAttribute('values', m(v.t)); b.setAttribute('values', m(v.t + E));
  }, { w, h, t: +t.toFixed(4) });
}
/** Melt on el: m (0 solid to 1 gone) of the way to dripping down in uneven columns. */
function meltFilter(el, m) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1;
  return ownFilter(el, 'melt', { x: '-5%', y: '-10%', width: '110%', height: '170%' }, `<feTurbulence type="fractalNoise" numOctaves="2" seed="4" result="n"/>
    <feComponentTransfer in="n" result="d"><feFuncR type="linear" slope="0" intercept="0.5"/><feFuncG type="linear" slope="1.5" intercept="-0.6"/></feComponentTransfer>
    <feDisplacementMap in="SourceGraphic" in2="d" xChannelSelector="R" yChannelSelector="G"/>`, (f, v) => {
    f.querySelector('feTurbulence').setAttribute('baseFrequency', `${(8 / v.W).toFixed(5)} ${(0.4 / v.H).toFixed(5)}`);
    f.querySelector('feDisplacementMap').setAttribute('scale', (v.m * v.H * 0.9).toFixed(1));
  }, { W, H, m: +m.toFixed(3) });
}
/** Pixel burst on el: have (0 to 1) of its blocks show, the blocks shrinking to nothing as it arrives. */
function pixelsFilter(el, have) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1, big = Math.max(W, H);
  const B = Math.max(2, Math.round((0.012 + 0.1 * (1 - have) ** 1.5) * big)), S = 30, t = 0.18 + have * (0.84 - 0.18);
  return ownFilter(el, 'pixels', {}, `<feTurbulence type="fractalNoise" numOctaves="2" seed="9" result="n"/>
    <feColorMatrix in="n" type="matrix" result="m"/>
    <feComposite in="SourceGraphic" in2="m" operator="in" result="k"/>
    <feFlood width="1" height="1" flood-color="#000"/><feComposite width="1" height="1"/><feTile result="dots"/>
    <feComposite in="k" in2="dots" operator="in"/><feMorphology operator="dilate"/>`, (f, v) => {
    f.querySelector('feTurbulence').setAttribute('baseFrequency', (6 / v.big).toFixed(5));
    f.querySelector('feColorMatrix').setAttribute('values', `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${-S} 0 0 0 ${(S * v.t).toFixed(3)}`);
    const fl = f.querySelector('feFlood');
    fl.setAttribute('x', Math.floor(v.B / 2)); fl.setAttribute('y', Math.floor(v.B / 2));
    const c = f.querySelectorAll('feComposite')[1];
    c.setAttribute('width', v.B); c.setAttribute('height', v.B);
    f.querySelector('feMorphology').setAttribute('radius', (v.B / 2).toFixed(1));
  }, { big, B, t: +t.toFixed(4) });
}
/** Burn or ink blot on el: have (0 to 1) of it shows. A ragged front sweeps across it (burn: from the bottom up; ink: out from its middle),
 *  with a charred edge and glowing embers (burn) or a rim of ink (ink) just beyond it. */
function threshFilter(el, kind, have) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1, E = 0.045, S = 40, t = -0.1 + have * 1.12;
  const grad = kind === 'burn'
    ? '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>'
    : '<radialGradient id="g" r="0.71"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient>';
  const img = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 1 1" preserveAspectRatio="none">${grad}<rect width="1" height="1" fill="url(#g)"/></svg>`)}`;
  const m = (th) => `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${-S} 0 0 0 ${(S * th).toFixed(3)}`;
  const [c1, c2] = kind === 'burn' ? ['#1c0f08', '#ff7a1a'] : ['#0d0b14', '#2a2440'];
  return ownFilter(el, kind, { x: '-5%', y: '-5%', width: '110%', height: '110%' }, `<feTurbulence type="fractalNoise" numOctaves="3" seed="${kind === 'burn' ? 5 : 13}" result="n"/>
    <feImage href="${img}" preserveAspectRatio="none" result="gr"/>
    <feComposite in="n" in2="gr" operator="arithmetic" k1="0" k2="0.4" k3="0.6" k4="0" result="v"/>
    <feColorMatrix in="v" type="matrix" result="m"/><feColorMatrix in="v" type="matrix" result="m2"/><feColorMatrix in="v" type="matrix" result="m3"/>
    <feComposite in="SourceGraphic" in2="m" operator="in" result="keep"/>
    <feComposite in="m2" in2="m" operator="out" result="b1"/><feComposite in="b1" in2="SourceAlpha" operator="in" result="b1s"/>
    <feComposite in="m3" in2="m2" operator="out" result="b2"/><feComposite in="b2" in2="SourceAlpha" operator="in" result="b2s"/>
    <feFlood flood-color="${c1}"/><feComposite in2="b1s" operator="in" result="e1"/>
    <feFlood flood-color="${c2}"/><feComposite in2="b2s" operator="in" result="e2"/><feGaussianBlur in="e2" stdDeviation="${kind === 'burn' ? 2.5 : 0.6}" result="e2g"/>
    <feMerge><feMergeNode in="e2g"/><feMergeNode in="e2"/><feMergeNode in="e1"/><feMergeNode in="keep"/></feMerge>`, (f, v) => {
    f.querySelector('feTurbulence').setAttribute('baseFrequency', (5 / Math.max(v.W, v.H, 1)).toFixed(5));
    const im = f.querySelector('feImage');
    for (const [a, x] of Object.entries({ x: 0, y: 0, width: v.W, height: v.H })) im.setAttribute(a, x);
    const [a, b, c] = f.querySelectorAll('feColorMatrix');
    a.setAttribute('values', m(v.t)); b.setAttribute('values', m(v.t + E)); c.setAttribute('values', m(v.t + 2 * E));
  }, { W, H, t: +t.toFixed(4) });
}
/**
 * A displacement map (with its own mask) as a data URL: fn(x, y) → [dx, dy, shown] for each point of a W × H box (dx, dy: where, from x, y, to take
 * what is drawn there, in px, at most S; shown 0 to 1). Kept for reuse (a transition comes back to the same moments as it is scrubbed).
 */
const dispMaps = new Map();
function dispMap(key, W, H, S, fn, N = 160) {
  if (dispMaps.has(key)) return dispMaps.get(key);
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const [dx, dy, a] = fn(((i + 0.5) / N) * W, ((j + 0.5) / N) * H), o = (j * N + i) * 4;
    img.data[o] = 128 + 127 * Math.max(-1, Math.min(1, dx / S)); img.data[o + 1] = 128 + 127 * Math.max(-1, Math.min(1, dy / S)); img.data[o + 2] = 255 * a; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const url = cv.toDataURL();
  if (dispMaps.size > 160) dispMaps.delete(dispMaps.keys().next().value);
  dispMaps.set(key, url);
  return url;
}
/** el's own filter that moves its pixels by a dispMap (the map's blue is what shows). */
function mapFilter(el, kind, url, W, H, S) {
  return ownFilter(el, kind, {}, `<feImage preserveAspectRatio="none" result="m"/>
    <feDisplacementMap in="SourceGraphic" in2="m" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feColorMatrix in="m" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0" result="a"/>
    <feComposite in="d" in2="a" operator="in"/>`, (f, v) => {
    const im = f.querySelector('feImage');
    im.setAttribute('href', v.url);
    for (const [a, x] of Object.entries({ x: 0, y: 0, width: v.W, height: v.H })) im.setAttribute(a, x);
    f.querySelector('feDisplacementMap').setAttribute('scale', (v.S * 2).toFixed(1));
  }, { url, W, H, S });
}
/** Swirl on el: s (0 none to 1 a whirlpool) of a twist about its middle, strongest at the middle. */
function swirlFilter(el, s) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1, q = Math.round(s * 60) / 60, R = Math.hypot(W, H) / 2, S = R * 2, cx = W / 2, cy = H / 2;
  const url = dispMap(`swirl-${q}-${Math.round(W)}x${Math.round(H)}`, W, H, S, (x, y) => {
    const px = x - cx, py = y - cy, r = Math.hypot(px, py) / R;
    if (r >= 1) return [0, 0, 1];
    const th = -q * 5 * Math.PI * (1 - r) ** 2, c = Math.cos(th), sn = Math.sin(th);
    return [cx + px * c - py * sn - x, cy + px * sn + py * c - y, 1];
  });
  return mapFilter(el, 'swirl', url, W, H, S);
}
/** Shards: the same for every layer (seeded), cut as cells round 20 points, each flying off its own way. */
const SHARDS = (() => {
  const r = seeded('shatter'), pts = [];
  for (let i = 0; i < 20; i++) pts.push({ x: 0.08 + r() * 0.84, y: 0.06 + r() * 0.88, sp: 0.25 + r() * 0.6, spin: (r() * 2 - 1) * 2.4, wob: r() * 2 - 1 });
  return pts;
})();
/** Shatter on el: s (0 whole to 1 scattered) of the way to flying apart in shards and falling. */
function shatterFilter(el, s) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1, q = Math.round(s * 50) / 50, big = Math.max(W, H), S = big * 1.4, n = SHARDS.length, G = 64;
  const url = dispMap(`shatter-${q}-${Math.round(W)}x${Math.round(H)}`, W, H, S, (() => {
    // which shard each point of the whole picture belongs to, and how far inside it (for the cracks)
    const cell = new Int8Array(G * G), edge = new Float32Array(G * G);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x = (i + 0.5) / G, y = (j + 0.5) / G;
      let a = 1e9, b = 1e9, k = 0;
      SHARDS.forEach((p, m) => { const d = Math.hypot((x - p.x) * W, (y - p.y) * H); if (d < a) { b = a; a = d; k = m; } else if (d < b) b = d; });
      cell[j * G + i] = k; edge[j * G + i] = (b - a) / 2;
    }
    const moves = SHARDS.map((p) => {
      const ang = Math.atan2(p.y - 0.55, p.x - 0.5) + p.wob * 0.4, d = p.sp * q * big;
      return { cx: p.x * W, cy: p.y * H, dx: Math.cos(ang) * d, dy: Math.sin(ang) * d + q * q * 0.5 * H, th: p.spin * q };
    });
    const gap = 1 + q * 0.02 * big;
    return (x, y) => {
      for (let m = 0; m < n; m++) {
        const v = moves[m], c = Math.cos(-v.th), sn = Math.sin(-v.th), ux = x - v.cx - v.dx, uy = y - v.cy - v.dy;
        const sx = v.cx + ux * c - uy * sn, sy = v.cy + ux * sn + uy * c; // where this point was before shard m moved
        if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
        const g = Math.floor((sy / H) * G) * G + Math.floor((sx / W) * G);
        if (cell[g] === m && edge[g] > gap) return [sx - x, sy - y, 1];
      }
      return [0, 0, 0];
    };
  })());
  return mapFilter(el, 'shatter', url, W, H, S);
}
/** RGB split: the red pulled d px one way and the blue the other (angle: 0 is across, 90 up and down), screened back over the green. */
function rgbFilter(d, angle) {
  const a = (angle * Math.PI) / 180, dx = (Math.cos(a) * d).toFixed(2), dy = (-Math.sin(a) * d).toFixed(2);
  return sharedFilter(`rgb-${dx}-${dy}`, R10, `<feOffset in="SourceGraphic" dx="${-dx}" dy="${-dy}" result="a"/><feOffset in="SourceGraphic" dx="${dx}" dy="${dy}" result="b"/>
    <feColorMatrix in="a" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/>
    <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g"/>
    <feColorMatrix in="b" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="bb"/>
    <feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="bb" mode="screen"/>`);
}
/** Colour overlay: a gradient from c1 to c2 (angle: 0 bottom to top, 90 left to right) laid over the shape, a of the way, keeping shade of its shading. */
function overlayFilter(a, c1, c2, angle, shade) {
  const grad = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" preserveAspectRatio="none"><linearGradient id="g" x1="50" y1="100" x2="50" y2="0" gradientUnits="userSpaceOnUse" gradientTransform="rotate(${angle} 50 50)"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient><rect x="-50" y="-50" width="200" height="200" fill="url(#g)"/></svg>`)}`;
  return sharedFilter(`overlay-${a}-${c1}-${c2}-${angle}-${shade}`, { primitiveUnits: 'objectBoundingBox' }, `<feImage href="${grad}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="c"/>
    <feComposite in="c" in2="SourceAlpha" operator="in" result="ci"/>
    <feBlend in="ci" in2="SourceGraphic" mode="color" result="tint"/>
    <feComposite in="tint" in2="ci" operator="arithmetic" k1="0" k2="${shade}" k3="${+(1 - shade).toFixed(3)}" k4="0" result="t2"/>
    <feComposite in="t2" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** Unit vector of a direction in degrees: 0 is up, 90 right, 180 down (screen y grows down). */
const dirVec = (deg) => { const a = (deg * Math.PI) / 180; return [Math.sin(a), -Math.cos(a)]; };
/** Long shadow: the shape's outline swept len px towards angle, filled with a colour, under it. */
const LONG_TAPS = 24;
function longFilter(el, len, angle, color, alpha) {
  let inner = '';
  for (let i = 0; i < LONG_TAPS; i++) inner += `<feOffset in="SourceAlpha" result="o${i}"/>`;
  inner += `<feMerge result="m">${Array.from({ length: LONG_TAPS }, (_, i) => `<feMergeNode in="o${i}"/>`).join('')}</feMerge>
    <feComponentTransfer in="m" result="m2"><feFuncA type="linear" slope="4"/></feComponentTransfer>
    <feFlood/><feComposite in2="m2" operator="in" result="s"/>
    <feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge>`;
  return useFilter(el, 'long', { x: '-60%', y: '-60%', width: '220%', height: '220%' }, inner, (f, v) => {
    const [ux, uy] = dirVec(v.angle);
    f.querySelectorAll('feOffset').forEach((o, i) => { const d = ((i + 1) / LONG_TAPS) * v.len; o.setAttribute('dx', (ux * d).toFixed(2)); o.setAttribute('dy', (uy * d).toFixed(2)); });
    const fl = f.querySelector('feFlood');
    fl.setAttribute('flood-color', v.c); fl.setAttribute('flood-opacity', v.a);
  }, { len: +len.toFixed(1), angle: +angle.toFixed(1), c: color, a: +alpha.toFixed(3) });
}
/** Echo trail: n ghost copies gap px apart towards angle, each fade fainter than the one in front, behind it. */
function echoFilter(el, n, gap, angle, fade) {
  n = Math.max(1, Math.min(10, Math.round(n)));
  let inner = '';
  for (let i = n; i >= 1; i--) inner += `<feOffset in="SourceGraphic" result="o${i}"/><feComponentTransfer in="o${i}" result="e${i}"><feFuncA type="linear"/></feComponentTransfer>`;
  inner += `<feMerge>${Array.from({ length: n }, (_, k) => `<feMergeNode in="e${n - k}"/>`).join('')}<feMergeNode in="SourceGraphic"/></feMerge>`;
  return useFilter(el, `echo${n}`, { x: '-150%', y: '-150%', width: '400%', height: '400%' }, inner, (f, v) => {
    const [ux, uy] = dirVec(v.angle);
    for (let i = 1; i <= n; i++) {
      const o = f.querySelector(`feOffset[result="o${i}"]`);
      o.setAttribute('dx', (ux * v.gap * i).toFixed(2)); o.setAttribute('dy', (uy * v.gap * i).toFixed(2));
      f.querySelector(`feComponentTransfer[result="e${i}"] feFuncA`).setAttribute('slope', ((1 - v.fade) ** i * 0.85).toFixed(3));
    }
  }, { gap: +gap.toFixed(1), angle: +angle.toFixed(1), fade: +fade.toFixed(3) });
}
/** A number from -1 to 1 that is the same for the same i and salt. */
const hashN = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
/** Jitter: the whole layer jumps up to a px about, rate times a second. */
function jitterFilter(a, rate) {
  const id = sharedFilter(`jitter-${a}-${rate}`, { x: '-20%', y: '-20%', width: '140%', height: '140%' }, '<feOffset in="SourceGraphic"/>');
  const f = svgFx.shared.get(id);
  if (!svgFx.anims.has(f)) {
    const o = f.firstElementChild;
    let last = -1;
    animate(f, (now) => { const fr = Math.floor((now / 1000) * rate); if (fr !== last) { last = fr; o.setAttribute('dx', (hashN(fr, 1) * a).toFixed(2)); o.setAttribute('dy', (hashN(fr, 2) * a).toFixed(2)); } });
  }
  return id;
}
/** Ink sketch: the edges of its lights and darks (and its outline) inked in one colour on pale paper, a of the way. */
function sketchFilter(a, line, ink) {
  const g = (2 + line * 0.14).toFixed(2), K = '-1 -1 -1 -1 8 -1 -1 -1 -1', NK = '1 1 1 1 -8 1 1 1 1';
  return sharedFilter(`sketch-${a}-${line}-${ink}`, {}, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="g"/>
    <feConvolveMatrix in="g" order="3" kernelMatrix="${K}" preserveAlpha="true" result="e1"/>
    <feConvolveMatrix in="g" order="3" kernelMatrix="${NK}" preserveAlpha="true" result="e2"/>
    <feComposite in="e1" in2="e2" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="e"/>
    <feColorMatrix in="e" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${g} 0 0 0 0" result="ea"/>
    <feComposite in="ea" in2="SourceAlpha" operator="in" result="lines"/>
    <feFlood flood-color="${ink}"/><feComposite in2="lines" operator="in" result="inked"/>
    <feFlood flood-color="#fbf7ee" result="w"/>
    <feComposite in="SourceGraphic" in2="w" operator="arithmetic" k1="0" k2="0.18" k3="0.82" k4="0" result="pt"/>
    <feComposite in="pt" in2="SourceAlpha" operator="in" result="paper"/>
    <feMerge result="sk"><feMergeNode in="paper"/><feMergeNode in="inked"/></feMerge>
    <feComposite in="sk" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** The -webkit-box-reflect of a layer's Reflection (fx), or ''. k: px per px on a 1000 px stage; below: px of empty box under the drawn part. */
function fxReflect(fx = {}, kk = null, below = 0) {
  if (!fxProps('reflect').some((q) => fx[q] !== undefined)) return '';
  const k = kk ?? (stageEl.clientWidth || 1000) / 1000, s = (fx.reflect ?? 40) / 100, len = fx.reflectLen ?? 45;
  if (s <= 0) return '';
  return `below ${((fx.reflectGap ?? 0) * k - 2 * below).toFixed(1)}px linear-gradient(to bottom, transparent ${(100 - len).toFixed(1)}%, rgba(0, 0, 0, ${s.toFixed(3)}))`;
}
function fxFilter(fx = {}, opacity = 100, el = null, kk = null) { // (el: the element it is for, which some need; kk: px per px on a 1000 px stage)
  const k = kk ?? (stageEl.clientWidth || 1000) / 1000, f = [], px = (v) => +(v * k).toFixed(2) + 'px';
  const on = (g) => fxProps(g).some((q) => fx[q] !== undefined), v = (q) => fx[q] ?? XPROPS[q].dflt;
  // distortions first (so the looks and outlines below follow the bent shape), then looks, then lighting and outlines, then the CSS ones
  if (on('jitter') && v('jitter') > 0) f.push(fxUrl(jitterFilter(+(v('jitter') * k).toFixed(1), Math.round(v('jitterRate')))));
  if (fx.boil > 0) f.push(fxUrl(boilFilter(+(fx.boil * k).toFixed(1), +((fx.boilSize ?? 30) * k).toFixed(0), Math.round(fx.boilRate ?? 8))));
  if (on('ripple') && v('ripple') > 0) f.push(fxUrl(rippleFilter(+(v('ripple') * k).toFixed(1), +Math.max(2, v('rippleSize') * k).toFixed(0), +v('rippleSpeed').toFixed(1))));
  if (el && on('shock')) f.push(fxUrl(shockFilter(el, fx, k)));
  if (on('mblur') && v('mblur') > 0) f.push(fxUrl(mblurFilter(el, v('mblur') * k, v('mblurAngle'))));
  if (on('toon')) f.push(fxUrl(toonFilter(v('toon'))));
  if (on('pixel')) f.push(fxUrl(pixelFilter(v('pixel') * k)));
  if (on('halftone')) f.push(fxUrl(halftoneFilter(v('halftone') * k)));
  if (on('duo')) f.push(fxUrl(duoFilter(el, v('duo') / 100, colour(fx.duoDark, XPROPS.duoDark.dflt), colour(fx.duoLight, XPROPS.duoLight.dflt))));
  if (on('holo')) f.push(fxUrl(holoFilter(+(v('holo') / 100).toFixed(2), colour(fx.holoColor, XPROPS.holoColor.dflt))));
  if (on('sketch') && v('sketch') > 0) f.push(fxUrl(sketchFilter(+(v('sketch') / 100).toFixed(2), Math.round(v('sketchLine')), colour(fx.sketchInk, XPROPS.sketchInk.dflt))));
  if (on('overlay') && v('overlay') > 0) f.push(fxUrl(overlayFilter(+(v('overlay') / 100).toFixed(2), colour(fx.overlayColor, XPROPS.overlayColor.dflt), colour(fx.overlayColor2, XPROPS.overlayColor2.dflt), Math.round(v('overlayAngle')), +(v('overlayShade') / 100).toFixed(2))));
  if (on('rgb') && v('rgb') > 0) f.push(fxUrl(rgbFilter(v('rgb') * k, v('rgbAngle'))));
  if (on('silhouette')) f.push(fxUrl(silFilter(el, v('silhouette') / 100, colour(fx.silColor, XPROPS.silColor.dflt))));
  if (on('texture') && v('texture') > 0) f.push(fxUrl(textureFilter(v('texture') / 100, v('textureSize') * k)));
  if (on('bevel') && v('bevel') > 0) f.push(fxUrl(bevelFilter(el, v('bevel') * k, v('bevelAngle'))));
  if (on('rim') && v('rim') > 0) f.push(fxUrl(rimFilter(el, v('rim') * k, v('rimAngle'), colour(fx.rimColor, XPROPS.rimColor.dflt))));
  if (on('sticker')) { const r = +(v('sticker') * k).toFixed(1); if (r > 0) f.push(fxUrl(stickerFilter(colour(fx.stickerColor, '#ffffff'), r))); }
  if (el && on('spot')) f.push(fxUrl(spotFilter(el, fx)));
  if (on('long') && v('long') > 0 && v('longAlpha') > 0) f.push(fxUrl(longFilter(el, v('long') * k, v('longAngle'), colour(fx.longColor, XPROPS.longColor.dflt), v('longAlpha') / 100)));
  if (on('echo') && v('echoGap') > 0) f.push(fxUrl(echoFilter(el, v('echo'), v('echoGap') * k, v('echoAngle'), v('echoFade') / 100)));
  const rgba = (c, a) => { const [r, g, b] = hex2(colour(c, '#000000')); return `rgba(${r}, ${g}, ${b}, ${+(a / 100).toFixed(3)})`; };
  if (fx.blur > 0) f.push(`blur(${px(fx.blur)})`);
  for (const n of ['brightness', 'contrast']) if (fx[n] !== undefined) f.push(`${n}(${fx[n]}%)`);
  if (fx.saturate !== undefined) f.push(`saturate(${fx.saturate}%)`);
  if (fx.hue !== undefined) f.push(`hue-rotate(${fx.hue}deg)`);
  for (const n of ['grayscale', 'sepia', 'invert']) if (fx[n] !== undefined) f.push(`${n}(${fx[n]}%)`);
  if (fx.shadowColor !== undefined || fx.shadowBlur !== undefined) f.push(`drop-shadow(${px(fx.shadowX ?? 8)} ${px(fx.shadowY ?? 10)} ${px(fx.shadowBlur ?? 12)} ${rgba(fx.shadowColor, fx.shadowAlpha ?? 55)})`);
  if ((fx.glow ?? 0) > 0 || fx.glowColor !== undefined) { const g = fx.glow ?? 18; f.push(`drop-shadow(0 0 ${px(g / 2)} ${rgba(fx.glowColor || '#ffd76a', 100)})`, `drop-shadow(0 0 ${px(g)} ${rgba(fx.glowColor || '#ffd76a', 80)})`); }
  if (opacity < 100) f.push(`opacity(${opacity / 100})`);
  return f.join(' ');
}
/** The time the art on the stage is drawn at: the playhead, or the clock of the scene that plays. Opacity is a filter, so it composes with the fades of [show] / [hide]. */
const stageT = () => (running ? (sceneTok.alive && !sceneTok.done && sceneTok.sc === artShown ? sceneTok.now() : 0) : tl.t);
function placeArt(el, p, t = stageT(), v = artAt(p, t)) {
  el._v = v; // (where it is drawn: the next scene glides from here)
  const tr = v.tr || {}, A = anchorOf(p); // (its anchor point is put at x, y, and it turns and scales about it)
  Object.assign(el.style, {
    left: v.x * 100 + '%', top: v.y * 100 + '%', width: v.w * boxOf(p) * 100 + '%',
    transformOrigin: A.x === 0.5 && A.y === 0.5 ? '' : `${A.x * 100}% ${A.y * 100}%`,
    transform: `translate(${-A.x * 100}%, ${-A.y * 100}%)${tr.dx || tr.dy ? ` translate(${((tr.dx || 0) * stageEl.clientWidth).toFixed(2)}px, ${((tr.dy || 0) * stageEl.clientHeight).toFixed(2)}px)` : ''} rotate(${(v.rot + (tr.rot || 0)).toFixed(2)}deg)${tr.scale !== undefined ? ` scale(${tr.scale.toFixed(4)})` : ''}${(tr.sx ?? 1) !== 1 || (tr.sy ?? 1) !== 1 ? ` scale(${(tr.sx ?? 1).toFixed(4)}, ${(tr.sy ?? 1).toFixed(4)})` : ''}${(v.sx ?? 1) !== 1 || (v.sy ?? 1) !== 1 ? ` scale(${v.sx.toFixed(4)}, ${v.sy.toFixed(4)})` : ''}${p.flip ? ' scaleX(-1)' : ''}`,
    filter: [fxFilter(v.fx, v.opacity * (tr.op ?? 1), el), transFilter(tr, el)].filter(Boolean).join(' '),
    clipPath: transClip(tr, undefined, el.offsetWidth, el.offsetHeight),
    mixBlendMode: p.blend || '',
    webkitBoxReflect: fxReflect(v.fx),
  });
  if (madeKind(p)) drawMade(el, { ...p, ...(v.look || {}), _w: v.w });
}
/** Put a scene's art on the stage (and stack the puppets as it says). fade: ms for art coming and going. */
function showArt(sc, { fade = 0, live = false, jump = false } = {}) { // jump: straight to the new scene, no glides or fades (a scene transition covers the change)
  artShown = sc;
  applyStageFx(sc);
  syncOver(sc);
  applyOff(sc);
  if (live) { artLive.clear(); for (const p of sc?.art || []) artLive.set(p.id, !p.hidden && !(spanIn(p) > 0)); } // a scene starts: as it's set (art that comes in later waits)
  const keep = new Set();
  sceneLayers(sc).forEach((L, i) => {
    const z = String(i + 1);
    if (L.kind === 'puppet') { const a = actors.get(L.cast.id); if (a) a.wrap.style.zIndex = z; return; }
    const p = L.art, made = madeKind(p), f = made ? null : artFile(p.file);
    keep.add(p.id);
    let el = artEls.get(p.id);
    const fresh = !el;
    if (el && (made || f) && el.dataset.kind !== (made || f.kind)) { el.remove(); artEls.delete(p.id); el = null; } // (it was made before the list came, as a picture)
    if (!el && made) {
      el = Object.assign(document.createElement('div'), { className: 'stage-art stage-made' });
      el.dataset.id = p.id; el.dataset.kind = made;
      actorsEl.appendChild(el);
      artEls.set(p.id, el);
      if (fade) { el.style.opacity = '0'; requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = `opacity ${fade}ms ease`; el.style.opacity = ''; })); }
    }
    if (!el) {
      const video = f?.kind === 'video';
      el = Object.assign(document.createElement(video ? 'video' : 'img'), { className: 'stage-art', draggable: false });
      if (video) { Object.assign(el, { muted: true, loop: true, playsInline: true, preload: 'auto' }); el.setAttribute('muted', ''); } else el.alt = '';
      el.dataset.id = p.id; el.dataset.kind = f?.kind || 'image';
      el.addEventListener(video ? 'loadedmetadata' : 'load', () => { if (artSel === el.dataset.id) drawArtSel(); });
      actorsEl.appendChild(el);
      artEls.set(p.id, el);
      if (fade) { el.style.opacity = '0'; requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = `opacity ${fade}ms ease`; el.style.opacity = ''; })); }
    }
    if (f && el.dataset.src !== f.url) { el.src = f.url; el.dataset.src = f.url; }
    el.hidden = !f && !made; // its file was deleted
    el.style.zIndex = z;
    if (live && !fresh) { el.style.transition = ''; el._prev = el._v; } // (a piece that animated in the scene before had its glide switched off; it glides on from where it was)
    if (jump) { el.style.transition = 'none'; el._prev = null; }
    artLook(el, p);
    placeArt(el, p, live ? 0 : stageT());
  });
  for (const [id, el] of artEls) {
    if (keep.has(id)) continue;
    artEls.delete(id);
    if (!fade) { el.pause?.(); el.remove(); continue; }
    el.style.transition = `opacity ${fade}ms ease`; el.style.opacity = '0';
    setTimeout(() => { el.pause?.(); el.remove(); }, fade + 50);
  }
  if (jump) for (const n of actorsEl.querySelectorAll('.stage-art')) if (!keep.has(n.dataset.id)) n.remove(); // (still fading out from before)
  if (artSel && !keep.has(artSel)) artSel = null;
  drawArtSel();
  applyPresence(sc); // who is in the scene (editor only)
}
/** Shown, hidden ([hide …] or out, while playing) or a see-through ghost (starts hidden, or outside its in / out at the playhead, in the editor). */
function artLook(el, p) {
  const live = artLive.get(p.id), gone = live === undefined && !(tl.t >= spanIn(p) - 1e-6 && (!(p.out > 0) || tl.t < p.out));
  el.classList.toggle('off', live === false);
  el.classList.toggle('layer-off', !!p.off);
  el.classList.toggle('ghost', live === undefined && (!!p.hidden || gone));
  el.title = live !== undefined ? '' : p.hidden ? `${artName(p)}: starts hidden; [show ${artName(p)}] brings it in` : gone ? `${artName(p)}: not in the scene at this time` : '';
  if (el.tagName === 'VIDEO') videoPlays(el, live !== undefined ? live : !(p.hidden || gone));
}
/** A video plays while it is shown, and stops (once it has faded out) when it is hidden. */
function videoPlays(v, on) {
  clearTimeout(v._stop);
  if (on) v.play().catch(() => {});
  else if (!v.paused) v._stop = setTimeout(() => v.pause(), 500);
}
const artNames = () => [...new Set(artFiles.map((f) => f.name))];
/** [show name] / [hide name]: fade every piece of that art in the scene on stage in or out. */
function setArtVisible(name, on) {
  const want = String(name || '').toLowerCase();
  const hits = (artShown?.art || []).filter((p) => artName(p).toLowerCase() === want);
  if (!hits.length) { console.warn(`[${on ? 'show' : 'hide'}] no art called "${name}" in this scene`); return; }
  for (const p of hits) setArtLive(p, on);
}
function setArtLive(p, on) {
  artLive.set(p.id, on);
  const el = artEls.get(p.id);
  if (!el) return;
  if (p.trans?.[on ? 'in' : 'out']) el.style.transition = 'none'; // (its transition brings it in or takes it away, not the CSS fade)
  artLook(el, p);
}
const selectedArt = () => artShown?.art?.find((p) => p.id === artSel) || null;
/** The selected puppet on the stage: { a: its actor, lane } (not while a show runs, or if it is off stage). */
function selectedPuppet() {
  const L = tl.sel && scene && !running ? layerOf(scene, tl.sel) : null;
  if (L?.kind !== 'puppet') return null;
  const a = actors.get(L.cast.id), lane = laneOf(scene, L.cast.id);
  return a && lane && !a.hidden ? { a, lane, cast: L.cast } : null;
}
/** Outline the selected piece of art or puppet, with its handles: resize at the bottom right, and turn above the top. They follow the properties at the
 *  playhead. The handles are kept inside the stage, so a piece that fills it (or spills over) can still be grabbed. */
function drawArtSel() {
  if (pen) drawPen();
  drawMultiSel();
  const SW = stageEl.clientWidth, SH = stageEl.clientHeight, p = selectedArt(), s = p ? null : selectedPuppet();
  const b = p ? layerBox({ kind: 'art', art: p, item: p }) : s ? layerBox({ kind: 'puppet', cast: s.cast, item: s.lane }) : null;
  const lock = isLocked(tl.sel && scene ? layerOf(scene, tl.sel) : null);
  artSelEl.hidden = !b; artSizeEl.hidden = artRotEl.hidden = artAnchorEl.hidden = !b || lock; artWrapEl.hidden = !b || lock || p?.type !== 'text'; artSelEl.classList.toggle('locked', lock); // (locked: the outline only, greyed, no handles)
  if (!b) return;
  Object.assign(artSelEl.style, { left: b.cx + 'px', top: b.cy + 'px', width: b.w + 'px', height: b.h + 'px', transform: `translate(-50%, -50%) rotate(${b.rot}deg)` });
  const th = (b.rot * Math.PI) / 180, sin = Math.sin(th), cos = Math.cos(th), M = 12;
  const at = (el, dx, dy) => { el.style.left = Math.min(SW - M, Math.max(M, b.cx + dx * cos - dy * sin)) + 'px'; el.style.top = Math.min(SH - M, Math.max(M, b.cy + dx * sin + dy * cos)) + 'px'; };
  at(artSizeEl, b.w / 2, b.h / 2);
  at(artRotEl, 0, -b.h / 2 - 30);
  at(artWrapEl, b.w / 2, 0);
  at(artAnchorEl, (b.px - b.cx) * cos + (b.py - b.cy) * sin, -(b.px - b.cx) * sin + (b.py - b.cy) * cos); // (the anchor point, where it turns and scales about)
}
/**
 * Where a layer is drawn on the stage (px) at the playhead, or null when it isn't: { cx, cy (the middle of what is drawn), w, h (its size as drawn),
 * rot, px, py (its anchor point), W0, H0 (its box, upright and before Scale X / Y apart or flips), sx, sy (those, signed), ax, ay (its anchor) }.
 */
function layerBox(L) {
  const SW = stageEl.clientWidth, SH = stageEl.clientHeight;
  let o;
  if (L.kind === 'art') {
    const p = L.art, el = artEls.get(p.id);
    if (!el || el.hidden || p.off) return null;
    const v = artAt(p, playT()), A = anchorOf(p);
    o = { px: v.x * SW, py: v.y * SH, W0: v.w * boxOf(p) * SW, H0: el.offsetHeight, rot: v.rot, sx: (v.sx ?? 1) * (p.flip ? -1 : 1), sy: v.sy ?? 1, ax: A.x, ay: A.y };
  } else {
    const a = actors.get(L.cast.id);
    if (!a || a.hidden) return null;
    const bx = a.box(), d = a.drive;
    o = { px: bx.px, py: bx.py, W0: bx.w, H0: bx.h, rot: d.rot || 0, sx: d.sx ?? 1, sy: d.sy ?? 1, ax: bx.ax, ay: bx.ay };
  }
  const th = (o.rot * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th), dx = (0.5 - o.ax) * o.W0 * o.sx, dy = (0.5 - o.ay) * o.H0 * o.sy;
  return { ...o, cx: o.px + dx * c - dy * s, cy: o.py + dx * s + dy * c, w: o.W0 * Math.abs(o.sx), h: o.H0 * Math.abs(o.sy) };
}
/** A point of a layer's box (u, v: fractions of it) on the stage (px), as it is drawn now (b: its layerBox). */
function boxPoint(b, u, v) {
  const th = (b.rot * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th), dx = (u - 0.5) * b.W0 * b.sx, dy = (v - 0.5) * b.H0 * b.sy;
  return { x: b.cx + dx * c - dy * s, y: b.cy + dx * s + dy * c };
}
/**
 * Move a layer's anchor point to { x, y } (fractions of its box) and leave it where it is on the stage: its position moves to where the new anchor is
 * (keyframed, every position key moves the same way, as worked out at the playhead).
 */
function setAnchor(L, a) {
  if (!canEdit(L) || !scene) return;
  const it = L.item, b = layerBox(L), old = valueAt(L, 'pos', tl.t);
  it.anchor = { x: a.x, y: a.y }; cleanAnchor(it);
  const A = anchorOf(it);
  if (!b) { propChanged(L); return; }
  const q = boxPoint(b, A.x, A.y), to = { x: q.x / stageEl.clientWidth, y: q.y / stageEl.clientHeight };
  if (isAnimated(it, 'pos')) {
    const dx = to.x - old.x, dy = to.y - old.y;
    for (const k of keysOf(it, 'pos')) { k.x = roundTo(clampR(k.x + dx, LIMITS.x), 4); k.y = roundTo(clampR(k.y + dy, LIMITS.y), 4); }
    propChanged(L, { keys: true });
  } else setProp(L, 'pos', to);
}
// the anchor point on the stage: drag it to move it (the layer stays put); it snaps to the corners, the middles of the edges and the middle (Alt: no snap)
artAnchorEl.addEventListener('pointerdown', (e) => {
  const p = selectedArt(), s = p ? null : selectedPuppet(), L = p ? layerOf(scene, 'a:' + p.id) : s && layerOf(scene, tl.sel);
  if (!canEdit(L)) return;
  e.preventDefault(); e.stopPropagation();
  const b = layerBox(L);
  if (!b) return;
  const r = stageEl.getBoundingClientRect(), k = r.width / (stageEl.clientWidth || 1), target = e.target;
  try { target.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
  const th = (b.rot * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
  const move = (ev) => {
    const ex = (ev.clientX - r.left) / k - b.cx, ey = (ev.clientY - r.top) / k - b.cy;
    let u = (ex * c + ey * sn) / (b.W0 * b.sx || 1) + 0.5, v = (-ex * sn + ey * c) / (b.H0 * b.sy || 1) + 0.5;
    if (!ev.altKey) { // (within 8 px on screen of a corner, an edge's middle or the middle)
      const snap = (w, size) => { const g = Math.round(w * 2) / 2; return g >= 0 && g <= 1 && Math.abs(w - g) * size * k < 8 ? g : w; };
      u = snap(u, b.W0 * Math.abs(b.sx)); v = snap(v, b.H0 * Math.abs(b.sy));
    }
    setAnchor(L, { x: u, y: v }); // (b holds: the layer doesn't move, only its anchor point does)
  };
  const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); syncProps(); };
  target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
});
function selectArt(id) { // on the stage: the explorer follows
  artSel = id;
  drawArtSel();
  if (id) selectLayer('a:' + id);
  else if (tl.sel?.startsWith('a:') || tl.multi.size) selectLayer(null);
}
/**
 * Put a piece of art in the scene. at: { x, y } where it was dropped on the stage, { pos, t } where on the timeline (the layer, and
 * the time it comes in), or backdrop: true to make it fill the stage, at the back. A photo or a video that is about the shape of the stage
 * and is not dropped anywhere in particular (a click, or empty space in the timeline) does that by itself: it is a backdrop.
 */
async function addArt(file, at = {}) {
  if (!scene) return;
  const f = artFile(file), sc = scene;
  if (!f) return;
  const size = await artSize(f);
  if (scene !== sc) return; // (the scene was changed while it loaded)
  const w = defaultArtW(size);
  const photo = /^\.(jpe?g)$|^\.(mp4|webm|mov)$/i.test(file.match(/\.\w+$/)?.[0] || '');
  const backdrop = at.backdrop || (photo && size && !at.pos && at.x === undefined && Math.abs(size.w / size.h / (16 / 9) - 1) < 0.06);
  const p = { id: uid(), file, x: at.x ?? 0.5, y: at.y ?? 0.5, w, rot: 0, flip: false };
  if (backdrop) Object.assign(p, { x: 0.5, y: 0.5, w: coverWidth(size) });
  if (at.t > 0.04) p.in = r1(at.t);
  scene.art = [...(scene.art || []), p];
  const back = sceneLayers(scene).find((L) => L.key !== 'a:' + p.id); // the one at the very back now
  placeLayer(scene, 'a:' + p.id, backdrop ? back && { key: back.key, before: false } : at.pos); // in front, unless it was dropped between layers (or is a backdrop)
  save();
  showArt(scene, { fade: 200 });
  renderTimeline();
  selectArt(p.id);
}
function removeArt(id, sc = artShown) {
  if (!sc?.art || sc.art.find((p) => p.id === id)?.locked) return;
  sc.art = sc.art.filter((p) => p.id !== id);
  sc.layers = (sc.layers || []).filter((k) => k !== 'a:' + id);
  if (artSel === id) { artSel = null; if (tl.sel === 'a:' + id) tl.sel = null; }
  save();
  if (sc === artShown) { showArt(sc); renderTimeline(); renderDetail(); }
}
/** dir +1: one layer nearer the front; -1: one further back; 'front' / 'back': all the way. */
function moveLayer(key, dir) {
  if (!scene || !canEdit(layerOf(scene, key))) return;
  const order = sceneLayers(scene).map((L) => L.key);
  const i = order.indexOf(key);
  if (i < 0) return;
  order.splice(i, 1);
  const j = dir === 'front' ? order.length : dir === 'back' ? 0 : Math.max(0, Math.min(order.length, i + dir));
  order.splice(j, 0, key);
  scene.layers = order;
  save();
  showArt(scene);
  renderTimeline();
}

// ---- editing a property: a static value, or (once it has keyframes) a keyframe at the playhead ----
const KEY_EPS = 0.04; // a key this close to the playhead is the one there
const keyAt = (item, prop, t) => keysOf(item, prop).find((k) => Math.abs(k.t - t) < KEY_EPS);
let artSaveT = 0;
const saveSoon = () => { clearTimeout(artSaveT); artSaveT = setTimeout(save, 250); };
/** Set (or add) the key at t. Returns it. */
function putKey(L, prop, t, val) {
  const arr = ((L.item.anim ||= {})[prop] ||= []);
  t = roundTo(Math.max(0, t), 3);
  let k = arr.find((q) => Math.abs(q.t - t) < KEY_EPS);
  const v = prop === 'pos' ? { x: val.x, y: val.y } : { v: val };
  if (k) Object.assign(k, v); else { k = { t, ...v, ease: 'inout' }; arr.push(k); arr.sort((a, b) => a.t - b.t); }
  return k;
}
/** The layer's own field for a property, when it has no keys. */
function setStatic(L, prop, v) {
  const it = L.item, d = XPROPS[prop];
  if (d) { if (d.fx) (it.fx ||= {})[prop] = v; else it[d.field] = v; return; }
  if (L.kind === 'art') {
    if (prop === 'pos') { it.x = v.x; it.y = v.y; } else if (prop === 'scale') it.w = v; else if (prop === 'rot') it.rot = v;
    else if (v >= 100) delete it.opacity; else it.opacity = v;
    return;
  }
  if (prop === 'pos') { it.x = v.x; it.y = v.y; delete it.spot; }
  else if (prop === 'scale') { if (Math.abs(v - (L.cast.home?.scale ?? 1)) < 0.005) delete it.scale; else it.scale = v; }
  else if (prop === 'rot') { if (v) it.rot = v; else delete it.rot; }
  else if (v >= 100) delete it.opacity; else it.opacity = v;
  const a = actors.get(L.cast.id);
  if (a) { a.over = laneOver(it); a.overOn = !!a.over; }
}
/** Put the layer on the stage as its properties say at the playhead. */
function showLayerNow(L) {
  if (L.kind === 'art') { const el = artEls.get(L.art.id); if (el) placeArt(el, L.art, tl.t); return; }
  const a = actors.get(L.cast.id);
  if (!a) return;
  const h = homeOf(a);
  if (a.hidden) a.goHome(); else a.moveTo(h.spot, 'instant', { scale: h.scale }); // (its place in this scene, then what the keys make of it)
  a.setProps(puppetProps(L, tl.t));
}
/** The properties changed (a value, or keys): draw it, keep every readout in step, save soon. keys: the keyframes changed too, so the timeline is drawn again. */
function propChanged(L, { keys = false } = {}) {
  if (L.kind === 'art' && L.art.type === 'path') rememberPenStyle(L.art); // (the pen draws the next line like this one)
  showLayerNow(L);
  drawArtSel();
  syncProps();
  if (keys) renderTimeline();
  saveSoon();
}
/** Change a property of a layer: animated, it sets (or adds) the keyframe at the playhead; not animated, it is the layer's own value. */
function setProp(L, prop, val) {
  if (!canEdit(L) || !scene) return;
  val = cleanVal(L, prop, val);
  let made = false;
  if (isAnimated(L.item, prop)) { made = !keyAt(L.item, prop, tl.t); putKey(L, prop, tl.t, val); } else setStatic(L, prop, val);
  propChanged(L, { keys: made });
}
/** The stopwatch is on: the key at the playhead, or a new one with the value there. */
function addKeyHere(L, prop) {
  if (!canEdit(L)) return;
  const had = keyAt(L.item, prop, tl.t);
  if (!had) putKey(L, prop, tl.t, cleanVal(L, prop, valueAt(L, prop, tl.t)));
  tl.open.add(L.key);
  propChanged(L, { keys: true });
}
/** Take keys out (a list of { L, prop, k }). Taking the last key of a property out makes its value at the playhead its static value. */
function deleteKeys(entries) {
  entries = entries.filter((e) => canEdit(e.L));
  if (!entries.length) return;
  const baked = new Map(); // item → { prop: the value at the playhead before anything went }
  for (const e of entries) { const m = baked.get(e.L.item) || baked.set(e.L.item, {}).get(e.L.item); m[e.prop] ??= valueAt(e.L, e.prop, tl.t); }
  const layers = new Set();
  for (const e of entries) {
    const arr = keysOf(e.L.item, e.prop), i = arr.indexOf(e.k);
    tl.keys.delete(e.k);
    if (i < 0) continue;
    arr.splice(i, 1);
    layers.add(e.L);
    if (!arr.length) { delete e.L.item.anim[e.prop]; if (!Object.keys(e.L.item.anim).length) delete e.L.item.anim; setStatic(e.L, e.prop, cleanVal(e.L, e.prop, baked.get(e.L.item)[e.prop])); }
  }
  for (const L of layers) showLayerNow(L);
  drawArtSel(); syncProps(); renderTimeline(); saveSoon();
}
const selectedKeys = () => [...tl.keys].map(([k, o]) => ({ k, ...o }));
/** The stopwatch: on, a key at the playhead; off, ask, then the keys go and the value at the playhead stays. */
async function toggleAnimated(L, prop) {
  if (!canEdit(L)) return;
  if (!isAnimated(L.item, prop)) return addKeyHere(L, prop);
  const ks = keysOf(L.item, prop);
  if (!(await ui.confirm(`Stop animating ${PROP_LABEL[prop].toLowerCase()}? Its ${ks.length} keyframe${ks.length > 1 ? 's' : ''} will be removed, and the value at the playhead stays.`, { title: `${PROP_LABEL[prop]} keyframes`, ok: 'Remove keyframes', danger: true }))) return;
  deleteKeys(ks.map((k) => ({ L, prop, k })));
}
/** The diamond in a property row: a key at the playhead is taken out, otherwise one is added. */
function toggleKeyHere(L, prop) {
  if (!canEdit(L)) return;
  const k = keyAt(L.item, prop, tl.t);
  if (k && keysOf(L.item, prop).length > 1) deleteKeys([{ L, prop, k }]); else if (!k) addKeyHere(L, prop);
}
/** Move the playhead to the previous (dir -1) or next (1) keyframe of a property. */
function jumpKey(L, prop, dir) {
  const ks = keysOf(L.item, prop), k = dir < 0 ? [...ks].reverse().find((q) => q.t < tl.t - 0.005) : ks.find((q) => q.t > tl.t + 0.005);
  if (k) setPlayhead(Math.min(tl.cur.view, k.t), true);
}
/** What reset goes back to: upright, opaque, the piece's middle; a puppet's home place and size. */
function defaultVal(L, prop) {
  if (XPROPS[prop]) return XPROPS[prop].dflt;
  if (prop === 'rot') return 0;
  if (prop === 'opacity') return 100;
  if (L.kind === 'art') return prop === 'pos' ? { x: 0.5, y: 0.5 } : madeKind(L.art) ? ({ text: 0.5, chart: 0.45 }[L.art.type] || 0.22) : defaultArtW(artFile(L.art.file));
  const h = L.cast.home || {};
  return prop === 'scale' ? h.scale ?? 1 : actors.get(L.cast.id)?.centreOf(h.spot || 'center', h.scale ?? 1, anchorOf(L.item)) || { x: 0.5, y: 0.5 };
}
const isDefault = (L, prop) => {
  const it = L.item;
  if (isAnimated(it, prop)) return false;
  if (XPROPS[prop]) return staticVal(L, prop) === XPROPS[prop].dflt;
  if (prop === 'rot') return !it.rot;
  if (prop === 'opacity') return it.opacity === undefined;
  if (L.kind === 'art') return prop === 'pos' ? it.x === 0.5 && it.y === 0.5 : false;
  return prop === 'pos' ? !(Number.isFinite(it.x) || it.spot) : !it.scale;
};
function resetProp(L, prop) {
  if (!canEdit(L)) return;
  if (isAnimated(L.item, prop) || L.kind === 'art' || XPROPS[prop] || prop === 'rot' || prop === 'opacity') return setProp(L, prop, defaultVal(L, prop));
  const it = L.item; // a puppet's place and size are the cast's home again
  if (prop === 'pos') { delete it.x; delete it.y; delete it.spot; } else delete it.scale;
  const a = actors.get(L.cast.id);
  if (a) { a.over = laneOver(it); a.overOn = !!a.over; }
  propChanged(L);
}

// on the stage: drag to move, the corner handle resizes (about the centre), the round handle turns it. They write the layer's properties at the playhead.
function artDrag(e, mode) {
  const p = selectedArt(), s = p ? null : selectedPuppet(), L = p ? layerOf(scene, 'a:' + p.id) : s && layerOf(scene, tl.sel);
  if (!canEdit(L)) return; // (a locked layer can be selected, not dragged)
  e.preventDefault(); e.stopPropagation();
  const r = stageEl.getBoundingClientRect(), SW = r.width, SH = r.height, v0 = valuesAt(L, tl.t), y0 = valueAt(L, 'scaleY', tl.t), animPos = isAnimated(L.item, 'pos');
  const cx = r.left + v0.pos.x * SW, cy = r.top + v0.pos.y * SH, start = { x: e.clientX, y: e.clientY };
  const d0 = Math.hypot(e.clientX - cx, e.clientY - cy) || 1, a0 = Math.atan2(e.clientY - cy, e.clientX - cx);
  const target = e.target;
  try { target.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
  let moved = false;
  const move = (ev) => {
    if (!moved && mode === 'size' && L.kind === 'puppet' && !animPos) setProp(L, 'pos', v0.pos); // a puppet resizes about its middle, which stays where it is (its place becomes a free one)
    moved = true;
    if (mode === 'move') setProp(L, 'pos', { x: v0.pos.x + (ev.clientX - start.x) / SW, y: v0.pos.y + (ev.clientY - start.y) / SH });
    else if (mode === 'size') { // (split, both X and Y grow together, keeping their proportion)
      const k = Math.hypot(ev.clientX - cx, ev.clientY - cy) / d0;
      setProp(L, 'scale', v0.scale * k);
      if (scaleSplit(L.item)) setProp(L, 'scaleY', y0 * k);
    }
    else {
      let rot = v0.rot + ((((Math.atan2(ev.clientY - cy, ev.clientX - cx) - a0) * 180) / Math.PI + 540) % 360 - 180);
      if (!isAnimated(L.item, 'rot')) rot = ((rot % 360) + 540) % 360 - 180;
      const snap = Math.round(rot / 45) * 45; // snaps to upright, sideways and diagonals when close
      if (!ev.shiftKey && Math.abs(rot - snap) < 4) rot = snap;
      setProp(L, 'rot', Math.round(rot * 10) / 10);
    }
  };
  const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); syncProps(); };
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
}
/** What is under the pointer on the stage, front first: a piece of art, or a puppet (its drawn parts, not the empty box around it). */
function stageHit(e) {
  for (const n of document.elementsFromPoint(e.clientX, e.clientY)) {
    const art = n.closest?.('.stage-art');
    if (art) return { art: art.dataset.id };
    const who = n !== n.ownerSVGElement && n.ownerSVGElement ? [...actors.values()].find((a) => a.svg === n.ownerSVGElement) : null;
    if (who && laneOf(scene, who.cast.id)) return { puppet: who.cast.id };
  }
  const s = selectedPuppet(), b = s?.a.box(), r = stageEl.getBoundingClientRect(); // inside the selected puppet's outline: it is still the one
  return b && Math.abs(e.clientX - r.left - b.cx) < b.w / 2 && Math.abs(e.clientY - r.top - b.cy) < b.h / 2 ? { puppet: s.cast.id } : null;
}
actorsEl.addEventListener('pointerdown', (e) => {
  if (running || e.button !== 0) return;
  const hit = stageHit(e);
  if (!hit) { if (artSel || selectedPuppet()) selectLayer(null); return; } // empty stage deselects
  const key = hit.art ? 'a:' + hit.art : 'p:' + hit.puppet;
  if (directOn() && directEdit(hit)) { e.preventDefault(); return; } // Direct selection: a line or shape opens its points
  if (tl.sel !== key) selectLayer(key); // (the explorer, the Script panel and the outline follow)
  artDrag(e, 'move');
});
actorsEl.addEventListener('contextmenu', (e) => { // a layer's menu, on the stage
  if (running) return;
  const hit = stageHit(e);
  if (!hit) return;
  e.preventDefault();
  const key = hit.art ? 'a:' + hit.art : 'p:' + hit.puppet;
  if (tl.sel !== key) selectLayer(key);
  menuAtPointer(e, (pin) => layerMenu(layerOf(scene, key), pin));
});
actorsEl.addEventListener('dblclick', (e) => { // a text: straight to its words
  if (running) return;
  const id = stageHit(e)?.art, p = id && artShown?.art?.find((q) => q.id === id);
  if (p?.type === 'text') { if (tl.sel !== 'a:' + id) selectLayer('a:' + id); setTimeout(() => $('#mk-text')?.focus(), 30); }
  if (p?.type === 'path' || p?.type === 'vector') editPoints(id);
});
artSizeEl.addEventListener('pointerdown', (e) => artDrag(e, 'size'));
/** A text's right-edge handle: the box gets wider or narrower (the lines wrap again), the letters stay the size they are, and the left edge stays put
 *  (unless its position is keyframed: then it widens about its middle). */
artWrapEl.addEventListener('pointerdown', (e) => {
  const p = selectedArt(), L = p && layerOf(scene, 'a:' + p.id);
  if (p?.type !== 'text' || !canEdit(L)) return;
  e.preventDefault(); e.stopPropagation();
  const r = stageEl.getBoundingClientRect(), SW = r.width, SH = r.height, v = artAt(p, tl.t), th = (v.rot * Math.PI) / 180, ax = { x: Math.cos(th), y: Math.sin(th) };
  const w0 = v.w * boxOf(p) * SW, cx = r.left + v.x * SW, cy = r.top + v.y * SH, keepLeft = !isAnimated(p, 'pos'), An = anchorOf(p).x; // (x, y: its anchor point)
  const left = { x: cx - ax.x * w0 * An, y: cy - ax.y * w0 * An };
  const target = e.target;
  try { target.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
  const move = (ev) => {
    const w = keepLeft ? (ev.clientX - left.x) * ax.x + (ev.clientY - left.y) * ax.y : ((ev.clientX - cx) * ax.x + (ev.clientY - cy) * ax.y) / Math.max(0.1, 1 - An);
    const box = Math.min(20, Math.max(0.05, Math.max(12, w) / (v.w * SW)));
    p.box = +box.toFixed(4);
    if (keepLeft) { const nw = v.w * box * SW; setProp(L, 'pos', { x: (left.x + ax.x * nw * An - r.left) / SW, y: (left.y + ax.y * nw * An - r.top) / SH }); }
    else propChanged(L);
    const f = $('#mk-box'); if (f) f.value = Math.round(box * 100);
  };
  const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); if (Math.abs(p.box - 1) < 0.005) delete p.box; saveSoon(); };
  target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
});
/** Make a text's box just wide enough for its longest line, so nothing wraps (the letters keep their size; it widens about its middle). */
function fitTextBox(p, L) {
  const el = artEls.get(p.id), t = el?.querySelector('.st-text');
  if (!t || !canEdit(L)) return;
  t.style.width = 'max-content';
  const need = t.getBoundingClientRect().width / (el.getBoundingClientRect().width || 1); // (both turned the same way: the ratio holds)
  t.style.width = '';
  const box = Math.min(20, Math.max(0.05, boxOf(p) * (Math.abs(Math.cos((artAt(p, tl.t).rot * Math.PI) / 180)) > 0.2 ? need : 1) * 1.01));
  if (Math.abs(box - 1) < 0.005) delete p.box; else p.box = +box.toFixed(4);
  propChanged(L);
}
artRotEl.addEventListener('pointerdown', (e) => artDrag(e, 'rot'));
// ---- the pen tool (P): click for corner points, click and drag for smooth curves, like Illustrator. Click the first point to close the
// shape; Enter, Esc or a double-click ends an open line. Shift keeps a segment or a handle to 45°. Backspace takes the last point back.
// Editing points (the Direct selection tool, the Pen on a selected line, double-click, or Edit points in the layer menu): drag a point or a handle (Alt-drag a handle to break a smooth point),
// Alt-click a point to make it a corner or smooth, click the line to add a point, Delete takes the selected point out; Enter or Esc is done.
const PEN_STYLE = 'puppetmaster.penStyle';
const penStyle = () => { try { return { stroke: '#1d1a17', strokeW: 6, cap: 'round', join: 'round', ...JSON.parse(localStorage.getItem(PEN_STYLE) || '{}') }; } catch { return { stroke: '#1d1a17', strokeW: 6, cap: 'round', join: 'round' }; } };
/** A drawn line's look becomes the pen's: the next line is drawn like it. */
function rememberPenStyle(p) {
  const st = { strokeW: p.strokeW, cap: p.cap, join: p.join };
  for (const k of ['stroke', 'fill', 'dash', 'arrowS', 'arrowE']) if (p[k] !== undefined) st[k] = p[k];
  try { localStorage.setItem(PEN_STYLE, JSON.stringify(st)); } catch { /* full */ }
}
/** Where the pointer is on the stage, in widths of the stage (so x and y are the same scale). */
const stagePt = (e) => { const r = stageEl.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.width }; };
/** b kept to a multiple of 45° from a. */
const snap45 = (a, b) => { const d = Math.hypot(b.x - a.x, b.y - a.y), g = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4); return { x: a.x + d * Math.cos(g), y: a.y + d * Math.sin(g) }; };
function penTool(on = !penActive()) {
  if (pen?.mode === 'edit') endEditPoints();
  if (on && (!scene || running)) { toast(running ? 'Stop the show to draw.' : 'Select a scene first.'); on = false; }
  if (pen?.mode === 'draw' && !on) finishPen();
  pen = on ? penFresh() : null;
  if (on && artSel && pen.mode === 'draw') selectArt(null);
  penShown();
}
/** The Pen is out: drawing, or on a selected line or shape (its points: click the line to add one, a point to take it away). */
const penActive = () => pen?.mode === 'draw' || pen?.tool === 'pen';
const penDraw = () => ({ mode: 'draw', pts: [], closed: false, hover: null, drag: false });
/** The Pen as it starts: on the selected line or shape (one that may be changed) if there is one, else drawing a new one. */
function penFresh() {
  const p = selectedArt(), L = p && layerOf(scene, 'a:' + p.id);
  return ['path', 'vector'].includes(p?.type) && canEdit(L) ? { mode: 'edit', id: p.id, sel: null, tool: 'pen' } : penDraw();
}
/** Under the Pen, on the shape it is on: a point ({ kind: 'pt', s, i }), the line between two ({ kind: 'seg' }), or nothing. */
function penEditHit(e) {
  const p = editedPath();
  if (!p) return null;
  const subs = subsOf(p, workPts(p)), xf = pathXf(p), r = stageEl.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top;
  let hit = null;
  subs.forEach((sp, si) => sp.pts.forEach((q, i) => { const a = xf.to(q.x, q.y), dd = Math.hypot(a.x - X, a.y - Y); if (dd < 7 && (!hit || dd < hit.dd)) hit = { kind: 'pt', s: si, i, dd }; }));
  if (hit) return hit;
  for (const sp of subs) for (const q of pathPoly(sp.pts, sp.closed)) { const a = xf.to(q.x, q.y); if (Math.hypot(a.x - X, a.y - Y) < 8 && q.t > 0 && q.t < 1) return { kind: 'seg' }; }
  return null;
}
/** Take point i of sub-path si out of the line being edited (and out of every Path keyframe). */
function removePoint(si, i) {
  const p = editedPath(), sp = p && subsOf(p)[si];
  if (!sp) return;
  if (sp.pts.length <= 2) { toast('A path needs two points at least.'); return; }
  restructure(p, inSub(p, si, (pts) => pts.filter((_, j) => j !== i)));
  pen.sel = null;
  propChanged(layerOf(scene, 'a:' + p.id), { keys: true });
}
function penShown() {
  penEl.toggleAttribute('hidden', !pen); // (an <svg> has no .hidden)
  const penOut = penActive();
  document.body.classList.toggle('pen-on', penOut);
  $('#btn-pen')?.classList.toggle('on', penOut);
  if (penOut) document.body.classList.remove('hand-on', 'direct-on'); // (one tool at a time)
  const hand = document.body.classList.contains('hand-on'), direct = document.body.classList.contains('direct-on');
  $('#tool-hand')?.classList.toggle('on', hand);
  $('#tool-direct')?.classList.toggle('on', direct);
  $('#tool-select')?.classList.toggle('on', !penOut && !hand && !direct);
  drawPen();
}
/** The line being drawn becomes a piece of art (two points at least), and the pen goes on to the next one. */
function finishPen() {
  if (pen?.mode !== 'draw') return;
  const P = pen.pts, closed = pen.closed;
  pen.pts = []; pen.closed = false;
  if (P.length < 2 || !scene) { drawPen(); return; }
  const SW = stageEl.clientWidth || 1, SH = stageEl.clientHeight || 1;
  const p = { id: uid(), type: 'path', ...penStyle(), pts: P.map((q) => ({ ...q })), x: 0.5, y: 0.5, w: 1, aspect: SH / SW, rot: 0, flip: false };
  if (closed) p.closed = true;
  normPath(p);
  scene.art = [...(scene.art || []), p];
  placeLayer(scene, 'a:' + p.id);
  save();
  showArt(scene);
  renderTimeline();
  selectArt(p.id);
  if (pen?.mode === 'draw') { pen = { mode: 'edit', id: p.id, sel: null, tool: 'pen' }; penShown(); return; } // (the Pen stays on it: its points can be added to or taken away; a click off it starts the next)
  drawPen();
}
/** From the drawing's box (widths of the box) to the stage (px) and back, as it is drawn at the playhead. */
function pathXf(p) {
  const SW = stageEl.clientWidth || 1, SH = stageEl.clientHeight || 1, v = artAt(p, tl.t), BW = v.w * SW, A = p.aspect || 0.5;
  const th = (v.rot * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th), sx = ((v.sx ?? 1) || 1e-3) * (p.flip ? -1 : 1), sy = (v.sy ?? 1) || 1e-3, cx = v.x * SW, cy = v.y * SH;
  const an = anchorOf(p), ay = an.y * A; // (x, y is where its anchor point is, in the box: an.x across, ay down in widths of the box)
  return {
    to: (u, w) => { const dx = (u - an.x) * BW * sx, dy = (w - ay) * BW * sy; return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c }; },
    from: (X, Y) => { const ex = X - cx, ey = Y - cy; return { x: (ex * c + ey * s) / (BW * sx) + an.x, y: (-ex * s + ey * c) / (BW * sy) + ay }; },
    move: (u, w) => { const dx = u * BW * sx, dy = w * BW * sy; return { x: (dx * c - dy * s) / SW, y: (dx * s + dy * c) / SH }; }, // (a step in the box, as a step on the stage)
  };
}
/** Fit the drawing's box to its line again (after drawing or editing points), so the outline, the handles and turning are about the line itself.
 *  Not while its place, size or turn is keyframed: then the box stays as it is, so nothing jumps. */
function normPath(p) {
  if (['pos', 'scale', 'scaleY', 'rot'].some((k) => isAnimated(p, k)) || !ptCount(p.pts)) return;
  const keys = keysOf(p, 'pts');
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const v of keys.length ? keys.map((k) => k.v) : [p.pts]) for (const sp of subsOf(p, v)) for (const q of pathPoly(sp.pts, sp.closed)) { // (keyed: the box holds every shape)
    if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
  }
  if (!Number.isFinite(x0 + x1 + y0 + y1)) return;
  const MIN = 0.004 / (p.w || 1); // (a straight line still has a box to pick it by)
  if (x1 - x0 < MIN) { const m = (x0 + x1) / 2; x0 = m - MIN / 2; x1 = m + MIN / 2; }
  if (y1 - y0 < MIN) { const m = (y0 + y1) / 2; y0 = m - MIN / 2; y1 = m + MIN / 2; }
  const an = anchorOf(p), nW = x1 - x0, A = p.aspect || 0.5, xf = pathXf(p), d = xf.move(x0 + nW * an.x - an.x, y0 + (y1 - y0) * an.y - A * an.y); // (the anchor stays at the same place in the new box)
  const R = (v) => +v.toFixed(5);
  p.x = R(p.x + d.x); p.y = R(p.y + d.y); p.w = R(p.w * nW); p.aspect = R((y1 - y0) / nW);
  const fitPts = (pts) => pts.map((q) => {
    const o = { x: R((q.x - x0) / nW), y: R((q.y - y0) / nW) };
    if (q.ix !== undefined) { o.ix = R((q.ix - x0) / nW); o.iy = R((q.iy - y0) / nW); }
    if (q.ox !== undefined) { o.ox = R((q.ox - x0) / nW); o.oy = R((q.oy - y0) / nW); }
    if (q.s) o.s = 1;
    return o;
  });
  const fit = (v) => (isNested(v) ? v.map(fitPts) : fitPts(v));
  p.pts = fit(p.pts);
  for (const k of keys) k.v = fit(k.v);
  if (p.type === 'vector') for (const it of p.items || []) if (it.sw) it.sw = +(it.sw / nW).toFixed(5); // (a group's line widths are in widths of its box)
}
/** A point added on segment seg at t (0 to 1) along it, the curve keeping its shape. Returns a new list. */
function splitPts(pts, closed, seg, t) {
  const sg = pathSegs(pts, closed)[seg];
  if (!sg) return pts;
  const out = pts.map((q) => ({ ...q })), lerp = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  let np;
  if (sg.line) np = { x: sg.a[0] + (sg.d[0] - sg.a[0]) * t, y: sg.a[1] + (sg.d[1] - sg.a[1]) * t };
  else {
    const ab = lerp(sg.a, sg.b), bc = lerp(sg.b, sg.c), cd = lerp(sg.c, sg.d), abc = lerp(ab, bc), bcd = lerp(bc, cd), m = lerp(abc, bcd);
    Object.assign(out[sg.i], { ox: ab[0], oy: ab[1] }); Object.assign(out[sg.j], { ix: cd[0], iy: cd[1] });
    np = { x: m[0], y: m[1], ix: abc[0], iy: abc[1], ox: bcd[0], oy: bcd[1], s: 1 };
  }
  out.splice(sg.i + 1, 0, np);
  return out;
}
/** Add or take out a point in every shape a line has (its own, and each Path keyframe's), so they all keep the same points to morph between. */
function restructure(p, fn) {
  const sig = (v) => (isNested(v) ? v.map((a) => a.length).join() : String(v.length)), n = sig(p.pts);
  p.pts = fn(p.pts);
  for (const k of keysOf(p, 'pts')) if (sig(k.v) === n) k.v = fn(k.v);
}
/** The same change to one sub-path (s) of a Path value: fn(points) gives its new points. */
const inSub = (p, s, fn) => (v) => { const subs = subsOf(p, v); subs[s] = { ...subs[s], pts: fn(subs[s].pts, subs[s].closed) }; return fromSubs(p, subs); };
// ---- reading an SVG drawing into shapes (Create shapes from vector layer) ----
/** SVG path data as sub-paths of anchor points with handles ([{ pts, closed }]): lines, cubic and quadratic curves and arcs, absolute or relative. */
function parsePathD(d) {
  const toks = String(d || '').match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g) || [];
  const subs = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cur = null, lc = null, lq = null;
  const isCmd = (t) => /^[A-Za-z]$/.test(t);
  const num = () => { const t = toks[i++]; return t === undefined || isCmd(t) ? NaN : +t; };
  const flag = () => { const t = toks[i]; if (t && t.length > 1 && /^[01]/.test(t)) { toks[i] = t.slice(1); return +t[0]; } i++; return +t; }; // ("a1 1 0 01 2 2": flags run together)
  const start = (nx, ny) => { cur = { pts: [{ x: nx, y: ny }], closed: false }; subs.push(cur); x = sx = nx; y = sy = ny; };
  const last = () => cur.pts[cur.pts.length - 1];
  const lineTo = (nx, ny) => { if (!cur) start(x, y); cur.pts.push({ x: nx, y: ny }); x = nx; y = ny; };
  const cubic = (x1, y1, x2, y2, nx, ny) => { if (!cur) start(x, y); Object.assign(last(), { ox: x1, oy: y1 }); cur.pts.push({ x: nx, y: ny, ix: x2, iy: y2 }); x = nx; y = ny; };
  const quad = (qx, qy, nx, ny) => cubic(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny);
  const arc = (rx, ry, phi, fa, fs, x2, y2) => { // (the SVG spec's endpoint-to-centre conversion, then a cubic for each quarter turn at most)
    const x1 = x, y1 = y;
    rx = Math.abs(rx); ry = Math.abs(ry);
    if (!rx || !ry || (x1 === x2 && y1 === y2)) { lineTo(x2, y2); return; }
    const t = (phi * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = c * dx + s * dy, yp = -s * dx + c * dy;
    const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    const sign = fa === fs ? -1 : 1, num2 = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp, den = rx * rx * yp * yp + ry * ry * xp * xp;
    const co = sign * Math.sqrt(Math.max(0, num2 / den)), cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
    const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
    const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const th1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
    let dth = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
    if (!fs && dth > 0) dth -= 2 * Math.PI; else if (fs && dth < 0) dth += 2 * Math.PI;
    const n = Math.ceil(Math.abs(dth) / (Math.PI / 2) - 1e-9), step = dth / n, k = (4 / 3) * Math.tan(step / 4);
    const P = (a) => [cx + rx * Math.cos(a) * c - ry * Math.sin(a) * s, cy + rx * Math.cos(a) * s + ry * Math.sin(a) * c];
    const D = (a) => [-rx * Math.sin(a) * c - ry * Math.cos(a) * s, -rx * Math.sin(a) * s + ry * Math.cos(a) * c];
    for (let j = 0; j < n; j++) {
      const a0 = th1 + j * step, a1 = a0 + step, [p0x, p0y] = P(a0), [p1x, p1y] = P(a1), [d0x, d0y] = D(a0), [d1x, d1y] = D(a1);
      cubic(p0x + k * d0x, p0y + k * d0y, p1x - k * d1x, p1y - k * d1y, j === n - 1 ? x2 : p1x, j === n - 1 ? y2 : p1y);
    }
  };
  let guard = 0;
  while (i < toks.length && guard++ < 1e6) {
    if (isCmd(toks[i])) cmd = toks[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    const at = i;
    switch (C) {
      case 'M': { const a = num() + ox, b = num() + oy; if (Number.isFinite(a + b)) start(a, b); cmd = rel ? 'l' : 'L'; lc = lq = null; break; }
      case 'L': { const a = num() + ox, b = num() + oy; if (Number.isFinite(a + b)) lineTo(a, b); lc = lq = null; break; }
      case 'H': { const a = num() + ox; if (Number.isFinite(a)) lineTo(a, y); lc = lq = null; break; }
      case 'V': { const b = num() + oy; if (Number.isFinite(b)) lineTo(x, b); lc = lq = null; break; }
      case 'C': { const v = [num() + ox, num() + oy, num() + ox, num() + oy, num() + ox, num() + oy]; if (v.every(Number.isFinite)) { cubic(...v); lc = [v[2], v[3]]; } lq = null; break; }
      case 'S': { const r = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y], v = [num() + ox, num() + oy, num() + ox, num() + oy]; if (v.every(Number.isFinite)) { cubic(r[0], r[1], ...v); lc = [v[0], v[1]]; } lq = null; break; }
      case 'Q': { const v = [num() + ox, num() + oy, num() + ox, num() + oy]; if (v.every(Number.isFinite)) { quad(...v); lq = [v[0], v[1]]; } lc = null; break; }
      case 'T': { const q = lq ? [2 * x - lq[0], 2 * y - lq[1]] : [x, y], v = [num() + ox, num() + oy]; if (v.every(Number.isFinite)) { quad(q[0], q[1], ...v); lq = q; } lc = null; break; }
      case 'A': { const rx = num(), ry = num(), phi = num(), fa = flag(), fs = flag(), a = num() + ox, b = num() + oy; if ([rx, ry, phi, fa, fs, a, b].every(Number.isFinite)) arc(rx, ry, phi, fa, fs, a, b); lc = lq = null; break; }
      case 'Z': {
        if (cur) {
          cur.closed = true;
          const f = cur.pts[0], l = last();
          if (cur.pts.length > 1 && Math.hypot(l.x - f.x, l.y - f.y) < 1e-6) { if (l.ix !== undefined) { f.ix = l.ix; f.iy = l.iy; } cur.pts.pop(); } // (the last point is the first: one point)
        }
        x = sx; y = sy; cur = null; cmd = ''; lc = lq = null; break;
      }
      default: i++;
    }
    if (i === at && C !== 'Z') i++; // (junk: move on)
  }
  return subs.filter((s) => s.pts.length > 1 || (s.pts.length === 1 && s.closed));
}
const KAPPA = 0.5522847498;
/** An SVG element's outline as sub-paths, in its own units. */
function elementSubs(el) {
  const n = (a) => el[a]?.baseVal?.value ?? (+el.getAttribute(a) || 0);
  const ellipse = (cx, cy, rx, ry) => {
    const kx = rx * KAPPA, ky = ry * KAPPA;
    return [{ closed: true, pts: [
      { x: cx + rx, y: cy, ix: cx + rx, iy: cy - ky, ox: cx + rx, oy: cy + ky, s: 1 }, { x: cx, y: cy + ry, ix: cx + kx, iy: cy + ry, ox: cx - kx, oy: cy + ry, s: 1 },
      { x: cx - rx, y: cy, ix: cx - rx, iy: cy + ky, ox: cx - rx, oy: cy - ky, s: 1 }, { x: cx, y: cy - ry, ix: cx - kx, iy: cy - ry, ox: cx + kx, oy: cy - ry, s: 1 }] }];
  };
  switch (el.localName) {
    case 'path': return parsePathD(el.getAttribute('d'));
    case 'circle': { const r = n('r'); return r > 0 ? ellipse(n('cx'), n('cy'), r, r) : []; }
    case 'ellipse': { const rx = n('rx'), ry = n('ry'); return rx > 0 && ry > 0 ? ellipse(n('cx'), n('cy'), rx, ry) : []; }
    case 'line': return [{ closed: false, pts: [{ x: n('x1'), y: n('y1') }, { x: n('x2'), y: n('y2') }] }];
    case 'polyline': case 'polygon': {
      const pts = [...(el.points || [])].map((q) => ({ x: q.x, y: q.y }));
      return pts.length > 1 ? [{ closed: el.localName === 'polygon', pts }] : [];
    }
    case 'rect': {
      const x = n('x'), y = n('y'), w = n('width'), h = n('height');
      if (!(w > 0 && h > 0)) return [];
      let rx = el.hasAttribute('rx') ? n('rx') : el.hasAttribute('ry') ? n('ry') : 0, ry = el.hasAttribute('ry') ? n('ry') : rx;
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      if (!(rx > 0 && ry > 0)) return [{ closed: true, pts: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] }];
      const kx = rx * KAPPA, ky = ry * KAPPA;
      return [{ closed: true, pts: [
        { x: x + rx, y, ix: x + rx - kx, iy: y }, { x: x + w - rx, y, ox: x + w - rx + kx, oy: y }, { x: x + w, y: y + ry, ix: x + w, iy: y + ry - ky }, { x: x + w, y: y + h - ry, ox: x + w, oy: y + h - ry + ky },
        { x: x + w - rx, y: y + h, ix: x + w - rx + kx, iy: y + h }, { x: x + rx, y: y + h, ox: x + rx - kx, oy: y + h }, { x, y: y + h - ry, ix: x, iy: y + h - ry + ky }, { x, y: y + ry, ox: x, oy: y + ry - ky }] }];
    }
  }
  return [];
}
/** A computed CSS colour (or an SVG paint: url(#gradient) gives its first stop's colour) as { hex, alpha }, or null for none. */
function paintOf(v, root) {
  v = String(v || '').trim();
  if (!v || v === 'none' || v === 'transparent') return null;
  const url = v.match(/url\(\s*["']?#([^"')]+)["']?\s*\)/);
  if (url) {
    const g = root.querySelector('#' + CSS.escape(url[1]));
    const ref = g?.getAttribute('href') || g?.getAttribute('xlink:href'); // (a gradient can take its stops from another)
    const stop = g && (g.querySelector('stop') || (ref?.startsWith('#') ? root.querySelector('#' + CSS.escape(ref.slice(1)))?.querySelector('stop') : null));
    if (!stop) return null;
    const cs = getComputedStyle(stop), p = paintOf(cs.stopColor, root);
    const so = parseFloat(cs.stopOpacity);
    return p && { ...p, alpha: p.alpha * (Number.isFinite(so) ? so : 1) };
  }
  const m = v.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const [r, g, b, a = 1] = m[1].split(/[\s,\/]+/).filter(Boolean).map((x, i) => (i < 3 ? Math.round(parseFloat(x)) : x.endsWith('%') ? parseFloat(x) / 100 : parseFloat(x)));
  if (!(a > 0)) return null;
  return { hex: '#' + [r, g, b].map((c) => Math.max(0, Math.min(255, c || 0)).toString(16).padStart(2, '0')).join(''), alpha: a };
}
/** The nearest point to (x, y) on a polyline (pathPoly's samples), and how far. */
function nearOnPoly(poly, x, y) {
  let best = { d: Infinity, x, y };
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1], b = poly[i], dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    const u = L2 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / L2)) : 0, px = a.x + dx * u, py = a.y + dy * u, d = Math.hypot(x - px, y - py);
    if (d < best.d) best = { d, x: px, y: py };
  }
  return best;
}
/** Outlined strokes back into lines. A line that was turned into a filled shape (Illustrator's Outline Stroke, or an export that does it) is a closed
 *  outline round each side of where the line was: two contours, one inside the other, the same small distance apart all the way round. Each such pair
 *  in a filled shape becomes one line down the middle (the contour with fewer points, moved half way across), as wide as the band was, in its colour.
 *  shapes: readSvgShapes' (px). Returns how many lines it made. */
function unOutline(shapes) {
  let made = 0;
  const out = [];
  for (const sh of shapes) {
    const n = sh.subs.length;
    if (!sh.fill || sh.stroke || n < 2 || n > 200) { out.push(sh); continue; }
    const info = sh.subs.map((sp) => {
      if (!sp.closed || sp.pts.length < 2) return null;
      const poly = pathPoly(sp.pts, true), xs = poly.map((q) => q.x), ys = poly.map((q) => q.y);
      return { poly, len: poly[poly.length - 1].l, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    });
    const samples = (P, k = 48) => Array.from({ length: k }, (_, i) => polyAt(P.poly, (P.len * (i + 0.5)) / k));
    /** How far apart two contours are all the way round, if they are a band (else null). */
    const band = (A, B) => { // (B inside A)
      const tol = Math.max(A.x1 - A.x0, A.y1 - A.y0) * 0.1;
      if (B.x0 < A.x0 - tol || B.x1 > A.x1 + tol || B.y0 < A.y0 - tol || B.y1 > A.y1 + tol) return null;
      const ds = [...samples(B).map((q) => nearOnPoly(A.poly, q.x, q.y).d), ...samples(A).map((q) => nearOnPoly(B.poly, q.x, q.y).d)].sort((a, b) => a - b);
      const med = ds[ds.length >> 1], size = Math.min(B.x1 - B.x0 || Infinity, B.y1 - B.y0 || Infinity, A.x1 - A.x0, A.y1 - A.y0);
      if (!(med > 0) || med > size * 0.15) return null; // (a thin band, not a ring round a hole)
      const spread = ds.filter((d) => d > med * 3 || d < med * 0.3).length; // (a corner's miter tip is further: a few may be)
      return spread <= ds.length * 0.12 ? med : null;
    };
    const taken = new Set(), lines = [];
    for (let i = 0; i < n; i++) {
      if (!info[i] || taken.has(i)) continue;
      for (let j = 0; j < n; j++) {
        if (j === i || !info[j] || taken.has(j)) continue;
        const [o, inn] = (info[i].x1 - info[i].x0) * (info[i].y1 - info[i].y0) >= (info[j].x1 - info[j].x0) * (info[j].y1 - info[j].y0) ? [i, j] : [j, i];
        const d = band(info[o], info[inn]);
        if (d === null) continue;
        taken.add(i); taken.add(j);
        const [base, other] = sh.subs[inn].pts.length <= sh.subs[o].pts.length ? [inn, o] : [o, inn]; // (the outer edge has extra points at the corners)
        const pts = sh.subs[base].pts.map((q) => {
          const m = nearOnPoly(info[other].poly, q.x, q.y), vx = (m.x - q.x) / 2, vy = (m.y - q.y) / 2, r = { ...q, x: q.x + vx, y: q.y + vy };
          if (q.ix !== undefined) { r.ix = q.ix + vx; r.iy = q.iy + vy; }
          if (q.ox !== undefined) { r.ox = q.ox + vx; r.oy = q.oy + vy; }
          return r;
        });
        lines.push({ sp: { pts, closed: true }, sw: d * 2 });
        break;
      }
    }
    if (!lines.length) { out.push(sh); continue; }
    const rest = sh.subs.filter((_, i) => !taken.has(i));
    if (rest.length) out.push({ ...sh, subs: rest });
    const sw = lines.reduce((a, l) => a + l.sw, 0) / lines.length;
    out.push({ subs: lines.map((l) => l.sp), stroke: sh.fill, so: sh.fo ?? 1, sw, cap: 'butt', join: 'miter' });
    made += lines.length;
  }
  shapes.splice(0, shapes.length, ...out);
  return made;
}
/** Read an SVG file's shapes, in px of the drawing at its natural size (W × H). Returns { W, H, shapes: [{ subs, fill, fo, rule, stroke, so, sw, cap, join, dash }], skipped }. */
async function readSvgShapes(f) {
  const text = await (await fetch(f.url)).text();
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), src = doc.documentElement;
  if (src.localName !== 'svg' || doc.querySelector('parsererror')) throw new Error('This file couldn\'t be read as an SVG drawing.');
  for (const nd of src.querySelectorAll('script, foreignObject, iframe, audio, video')) nd.remove(); // (nothing that runs or plays; the server refuses such files anyway)
  for (const nd of [src, ...src.querySelectorAll('*')]) for (const a of [...nd.attributes]) if (/^on/i.test(a.name) || (/href$/i.test(a.name) && !a.value.trim().startsWith('#'))) nd.removeAttribute(a.name);
  const size = await artSize(f), vb = src.viewBox?.baseVal;
  const W = size?.w || vb?.width || 300, H = size?.h || vb?.height || 150;
  src.setAttribute('width', W); src.setAttribute('height', H);
  const host = document.createElement('div'); // in a shadow root, so the drawing's own <style> can't touch the page
  host.style.cssText = 'position:fixed;left:-200000px;top:0;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.appendChild(document.importNode(src, true));
  document.body.appendChild(host);
  try {
    const svg = shadow.firstElementChild, box = svg.getBoundingClientRect(), shapes = [];
    const toRoot = new DOMMatrix().translate(-box.left, -box.top); // (the drawing as it shows, W × H px: its viewBox fitted in as the browser fits it)
    let skipped = 0;
    for (const el of svg.querySelectorAll('*')) {
      if (el.closest('defs, clipPath, mask, symbol, pattern, marker, linearGradient, radialGradient, filter')) continue;
      if (['text', 'image', 'use'].includes(el.localName)) { skipped++; continue; }
      if (!['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'].includes(el.localName)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || !el.getClientRects().length) continue;
      const f1 = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : 1; };
      let op = 1;
      for (let a = el; a && a !== svg.parentNode; a = a.parentElement) op *= f1(getComputedStyle(a).opacity);
      if (!(op > 0)) continue;
      const m = toRoot.multiply(el.getScreenCTM()), k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
      const X = (px, py) => ({ x: m.a * px + m.c * py + m.e, y: m.b * px + m.d * py + m.f });
      const subs = elementSubs(el).map((sp) => ({ closed: sp.closed, pts: sp.pts.map((q) => {
        const o = X(q.x, q.y);
        if (q.ix !== undefined) { const h = X(q.ix, q.iy); o.ix = h.x; o.iy = h.y; }
        if (q.ox !== undefined) { const h = X(q.ox, q.oy); o.ox = h.x; o.oy = h.y; }
        if (q.s) o.s = 1;
        return o;
      }) }));
      if (!subs.length) continue;
      const fill = paintOf(cs.fill, svg), stroke = paintOf(cs.stroke, svg), sw = (parseFloat(cs.strokeWidth) || 0) * k;
      const sh = { subs, rule: cs.fillRule, cap: cs.strokeLinecap, join: cs.strokeLinejoin };
      if (fill) { sh.fill = fill.hex; sh.fo = fill.alpha * f1(cs.fillOpacity) * op; }
      if (stroke && sw > 0) {
        sh.stroke = stroke.hex; sh.so = stroke.alpha * f1(cs.strokeOpacity) * op; sh.sw = sw;
        const da = cs.strokeDasharray && cs.strokeDasharray !== 'none' ? cs.strokeDasharray.split(/[\s,]+/).map(parseFloat).filter(Number.isFinite) : [];
        if (da.some((v) => v > 0)) sh.dash = da.map((v) => +((v * k) / sw).toFixed(3));
      }
      if (sh.fill || sh.stroke) shapes.push(sh);
    }
    return { W, H, shapes, skipped };
  } finally { host.remove(); }
}
/** After Effects' "Create Shapes from Vector Layer": a new layer of editable shapes, made from an SVG drawing in the scene, just in front of it, in the
 *  same place, size, turn and timing (its transform keyframes and effects come too). The drawing itself is kept, switched off (its eye). */
async function shapesFromVector(id) {
  const sc = scene, orig = sc?.art?.find((q) => q.id === id), f = orig && artFile(orig.file);
  if (!orig || !f || !/\.svg$/i.test(orig.file || '')) return toast('Pick an SVG drawing: shapes are made from vector art.');
  if (running) return;
  let got;
  try { got = await readSvgShapes(f); } catch (e) { return ui.alert(e.message || 'The drawing couldn\'t be read.', 'Create shapes'); }
  if (scene !== sc) return;
  const relined = unOutline(got.shapes);
  if (!got.shapes.length) return ui.alert('No shapes were found in this drawing (only text, pictures or linked parts, which can\'t become shapes).', 'Create shapes');
  const { W, H } = got, R = (v) => +(v / W).toFixed(5), pts = [], cl = [];
  const items = got.shapes.map((sh) => {
    const it = { subs: [] };
    for (const sp of sh.subs) {
      it.subs.push(pts.length);
      cl.push(!!sp.closed);
      pts.push(sp.pts.map((q) => { const o = { x: R(q.x), y: R(q.y) }; if (q.ix !== undefined) { o.ix = R(q.ix); o.iy = R(q.iy); } if (q.ox !== undefined) { o.ox = R(q.ox); o.oy = R(q.oy); } if (q.s) o.s = 1; return o; }));
    }
    if (sh.fill) { it.fill = sh.fill; if (sh.fo < 0.999) it.fo = +sh.fo.toFixed(3); if (sh.rule === 'evenodd') it.rule = 'evenodd'; }
    if (sh.stroke) { it.stroke = sh.stroke; it.sw = +((sh.sw / W) * 100).toFixed(4); if (sh.so < 0.999) it.so = +sh.so.toFixed(3); it.cap = sh.cap; it.join = sh.join; if (sh.dash) it.dash = sh.dash; } else it.sw = 0;
    return it;
  });
  const p = { id: uid(), type: 'vector', name: `${artName(orig)} shapes`, pts, cl, items, aspect: +(H / W).toFixed(5) };
  for (const k of ['x', 'y', 'w', 'rot', 'flip', 'opacity', 'scaleY', 'anchor', 'in', 'out', 'hidden', 'blend']) if (orig[k] !== undefined) p[k] = structuredClone(orig[k]);
  for (const k of ['fx', 'trans']) if (orig[k]) p[k] = structuredClone(orig[k]);
  if (orig.anim) { const a = {}; for (const [k, v] of Object.entries(orig.anim)) if (['pos', 'scale', 'scaleY', 'rot', 'opacity'].includes(k) || XPROPS[k]?.fx) a[k] = structuredClone(v); if (Object.keys(a).length) p.anim = a; }
  cleanVector(p);
  normPath(p);
  sc.art = [...sc.art, p];
  placeLayer(sc, 'a:' + p.id, { key: 'a:' + orig.id, before: true });
  orig.off = true;
  save(); showArt(sc); renderTimeline(); selectArt(p.id);
  const n = ptCount(p.pts);
  toast(`Made ${p.items.length} shape${p.items.length > 1 ? 's' : ''} (${n} points) from ${artName(orig)}, in front of it; the drawing is switched off (its eye).${relined ? ` ${relined} outlined stroke${relined > 1 ? 's were' : ' was'} turned back into ${relined > 1 ? 'lines' : 'a line'}.` : ''}${got.skipped ? ` ${got.skipped} part${got.skipped > 1 ? 's' : ''} (text, pictures, linked copies) couldn't become shapes.` : ''}${n > 3000 ? ' It has a lot of points: editing them may be slow.' : ''}`);
}
const editedPath = () => (pen?.mode === 'edit' ? artShown?.art?.find((q) => q.id === pen.id) : null);
/** The points being edited: the shape at the playhead (kept while a drag is under way, so it can change them). */
function workPts(p) {
  if (!pen.busy || !pen.work) pen.work = structuredClone(valueAt({ kind: 'art', art: p, item: p }, 'pts', tl.t));
  return pen.work;
}
function editPoints(id) {
  if (pen?.mode === 'draw') penTool(false);
  const p = artShown?.art?.find((q) => q.id === id), L = p && layerOf(scene, 'a:' + id);
  if (!['path', 'vector'].includes(p?.type) || !canEdit(L)) return;
  if (tl.sel !== 'a:' + id) selectLayer('a:' + id);
  pen = { mode: 'edit', id, sel: null };
  penShown();
  if (directOn() && editPoints.told) return; // (the Direct selection tool opens one after another: once is enough)
  editPoints.told = true;
  toast('Editing points: drag a point or a handle, click the line to add one, Alt-click a point to make it a corner or smooth. Enter when done.');
}
function endEditPoints() {
  const p = editedPath();
  pen = null;
  penShown();
  if (!p) return;
  normPath(p);
  const L = layerOf(scene, 'a:' + p.id);
  if (L) propChanged(L);
  renderArtProps();
}
/** Draw the pen's overlay: the line so far, its points and handles (drawing), or the points of the line being edited. */
function drawPen() {
  if (!pen) { penEl.innerHTML = ''; return; }
  if (pen.tool === 'pen' && !running && scene && (!editedPath() || tl.sel !== 'a:' + pen.id)) { pen = penFresh(); penShown(); renderArtProps(); return; } // (the Pen: on what is selected now)
  if (running || !scene || (pen.mode === 'edit' && (!editedPath() || tl.sel !== 'a:' + pen.id))) { const was = pen.mode; pen = null; penShown(); if (was === 'edit') renderArtProps(); return; }
  const SW = stageEl.clientWidth, SH = stageEl.clientHeight, f = (v) => +v.toFixed(2);
  penEl.setAttribute('viewBox', `0 0 ${SW} ${SH}`);
  let g = '';
  const box = (q, cls) => `<rect class="${cls}" x="${f(q.x - 4)}" y="${f(q.y - 4)}" width="8" height="8"/>`;
  const handle = (a, h) => `<line class="pen-hl" x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(h.x)}" y2="${f(h.y)}"/><circle class="pen-h" cx="${f(h.x)}" cy="${f(h.y)}" r="3.5"/>`;
  if (pen.mode === 'draw') {
    const P = pen.pts, S = (q) => ({ x: q.x * SW, y: q.y * SW });
    if (P.length) g += `<path class="pen-line" d="${pathD(P, pen.closed, SW)}"/>`;
    if (P.length && pen.hover && !pen.drag) { // the next segment, following the pointer
      const a = P[P.length - 1], h = pen.hover;
      g += `<path class="pen-rubber" d="M${f(a.x * SW)} ${f(a.y * SW)} ${a.ox !== undefined ? `Q${f(a.ox * SW)} ${f(a.oy * SW)} ` : 'L'}${f(h.x * SW)} ${f(h.y * SW)}"/>`;
    }
    const last = P[P.length - 1];
    if (last?.ox !== undefined) g += handle(S(last), S({ x: last.ox, y: last.oy })) + (last.ix !== undefined ? handle(S(last), S({ x: last.ix, y: last.iy })) : '');
    P.forEach((q, i) => { g += box(S(q), 'pen-pt' + (i === P.length - 1 ? ' last' : '') + (i === 0 && P.length > 1 && pen.hover && Math.hypot(q.x - pen.hover.x, q.y - pen.hover.y) * SW < 9 ? ' close' : '')); });
  } else {
    const p = editedPath(), xf = pathXf(p), T = (x, y) => xf.to(x, y), subs = subsOf(p, workPts(p)), sel = pen.sel;
    const onStage = (pts) => pts.map((q) => { const a = T(q.x, q.y), o = { x: a.x, y: a.y }; if (q.ix !== undefined) { const h = T(q.ix, q.iy); o.ix = h.x; o.iy = h.y; } if (q.ox !== undefined) { const h = T(q.ox, q.oy); o.ox = h.x; o.oy = h.y; } return o; });
    g += `<path class="pen-line" d="${subs.map((sp) => pathD(onStage(sp.pts), sp.closed, 1)).join(' ')}"/>`;
    // the selected point's handles, and those of its neighbours that shape the segments either side of it
    if (sel && subs[sel.s]) {
      const { pts, closed } = subs[sel.s], n = pts.length, nb = (d) => { const i = sel.i + d; return closed ? (i + n) % n : i >= 0 && i < n ? i : -1; };
      pts.forEach((q, i) => {
        if (![sel.i, nb(1), nb(-1)].includes(i)) return;
        const a = T(q.x, q.y);
        if (q.ix !== undefined && (i === sel.i || i === nb(1))) g += handle(a, T(q.ix, q.iy));
        if (q.ox !== undefined && (i === sel.i || i === nb(-1))) g += handle(a, T(q.ox, q.oy));
      });
    }
    subs.forEach((sp, si) => sp.pts.forEach((q, i) => { g += box(T(q.x, q.y), 'pen-pt' + (sel?.s === si && sel.i === i ? ' sel' : '') + (q.s ? ' smooth' : '')); }));
  }
  penEl.innerHTML = g;
}
penEl.addEventListener('pointermove', (e) => { // the Pen on a shape: + over its line, − over a point
  if (pen?.tool !== 'pen' || pen.mode !== 'edit' || pen.busy) { if (penEl.dataset.hover) penEl.dataset.hover = ''; return; }
  const hit = penEditHit(e);
  penEl.dataset.hover = hit?.kind === 'pt' ? 'remove' : hit ? 'add' : '';
});
penEl.addEventListener('pointermove', (e) => { if (pen?.mode === 'draw' && !pen.drag) { const h = stagePt(e), last = pen.pts[pen.pts.length - 1]; pen.hover = e.shiftKey && last ? snap45(last, h) : h; drawPen(); } });
penEl.addEventListener('pointerleave', () => { if (pen?.mode === 'draw') { pen.hover = null; drawPen(); } });
penEl.addEventListener('dblclick', (e) => { if (pen?.mode === 'draw') { e.preventDefault(); const P = pen.pts; if (P.length > 2 && Math.hypot(P[P.length - 1].x - P[P.length - 2].x, P[P.length - 1].y - P[P.length - 2].y) * stageEl.clientWidth < 4) P.pop(); finishPen(); } });
penEl.addEventListener('pointerdown', (e) => {
  if (!pen || e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  try { penEl.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
  const drag = (move, up) => {
    const mv = (ev) => move(ev), fin = (ev) => { pen && (pen.busy = false); penEl.removeEventListener('pointermove', mv); penEl.removeEventListener('pointerup', fin); penEl.removeEventListener('pointercancel', fin); up?.(ev); };
    penEl.addEventListener('pointermove', mv); penEl.addEventListener('pointerup', fin); penEl.addEventListener('pointercancel', fin);
  };
  const SW = stageEl.clientWidth;
  if (pen.tool === 'pen' && pen.mode === 'edit') { // the Pen on a shape: a point goes, the line gets one (below), anywhere else starts a new shape
    const hit = penEditHit(e), L = layerOf(scene, 'a:' + pen.id);
    if (hit?.kind === 'pt' && !e.altKey) { if (canEdit(L)) removePoint(hit.s, hit.i); penEl.dataset.hover = ''; return; } // (Alt-click: corner or smooth, below)
    if (!hit) { endEditPoints(); pen = penDraw(); selectArt(null); penShown(); }
  }
  if (pen.mode === 'draw') {
    const P = pen.pts, at = stagePt(e);
    const closing = P.length >= 2 && Math.hypot(P[0].x - at.x, P[0].y - at.y) * SW < 9;
    const pt = closing ? P[0] : e.shiftKey && P.length ? snap45(P[P.length - 1], at) : at;
    if (!closing) P.push(pt);
    pen.drag = true; pen.hover = null;
    const x0 = e.clientX, y0 = e.clientY;
    drag((ev) => { // dragging pulls out the point's handles: out where the pointer is, in mirrored (closing: the first point's, the other way round)
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      let h = stagePt(ev);
      if (ev.shiftKey) h = snap45(pt, h);
      const m = { x: 2 * pt.x - h.x, y: 2 * pt.y - h.y }, [o, i] = closing ? [m, h] : [h, m];
      Object.assign(pt, { ox: o.x, oy: o.y, ix: i.x, iy: i.y, s: 1 });
      drawPen();
    }, () => { pen.drag = false; if (closing) { pen.closed = true; finishPen(); } else drawPen(); });
    drawPen();
    return;
  }
  // editing points (a line's, or any of a group's sub-paths)
  const p = editedPath(), L = p && layerOf(scene, 'a:' + p.id);
  if (!p || !canEdit(L)) return endEditPoints();
  pen.busy = false;
  const work = workPts(p), subs = subsOf(p, work);
  pen.busy = true; // (until the pointer is let go: the drag changes these points)
  const xf = pathXf(p), r = stageEl.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top;
  const d2 = (q) => Math.hypot(q.x - X, q.y - Y);
  const changed = () => setProp(L, 'pts', work); // (its shape, or with the Path stopwatch on, the keyframe at the playhead)
  const local = (ev) => xf.from(ev.clientX - r.left, ev.clientY - r.top);
  // a handle of the selected point or its neighbours
  const sel = pen.sel && subs[pen.sel.s] ? pen.sel : null;
  if (sel) {
    const { pts, closed } = subs[sel.s], n = pts.length;
    for (const i of [sel.i, (sel.i + 1) % n, (sel.i - 1 + n) % n]) {
      const q = pts[i];
      if (!closed && ((i === 0 && sel.i === n - 1) || (i === n - 1 && sel.i === 0))) continue; // (an open line doesn't wrap round)
      for (const [hx, hy, ox, oy] of [['ix', 'iy', 'ox', 'oy'], ['ox', 'oy', 'ix', 'iy']]) {
        if (q[hx] === undefined || d2(xf.to(q[hx], q[hy])) > 7) continue;
        if (i !== sel.i && !((hx === 'ix' && i === (sel.i + 1) % n) || (hx === 'ox' && i === (sel.i - 1 + n) % n))) continue; // (only the handles that are shown)
        if (e.altKey) delete q.s; // (Alt: the handles go their own ways)
        drag((ev) => {
          const h = local(ev);
          q[hx] = h.x; q[hy] = h.y;
          if (q.s && q[ox] !== undefined) { const len = Math.hypot(q[ox] - q.x, q[oy] - q.y), dl = Math.hypot(h.x - q.x, h.y - q.y) || 1; q[ox] = q.x - ((h.x - q.x) / dl) * len; q[oy] = q.y - ((h.y - q.y) / dl) * len; }
          changed();
        });
        return;
      }
    }
  }
  // a point: select it and drag it (its handles come with it); Alt-click makes it a corner, or smooth
  let hit = null;
  subs.forEach((sp, si) => sp.pts.forEach((q, i) => { const dd = d2(xf.to(q.x, q.y)); if (dd < 7 && (!hit || dd < hit.dd)) hit = { s: si, i, dd }; }));
  if (hit) {
    pen.sel = { s: hit.s, i: hit.i }; drawPen();
    const { pts, closed } = subs[hit.s], n = pts.length, q = pts[hit.i], q0 = { ...q }, a = local(e);
    let moved = false;
    drag((ev) => {
      const b = local(ev), dx = b.x - a.x, dy = b.y - a.y;
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      moved = true;
      q.x = q0.x + dx; q.y = q0.y + dy;
      if (q0.ix !== undefined) { q.ix = q0.ix + dx; q.iy = q0.iy + dy; }
      if (q0.ox !== undefined) { q.ox = q0.ox + dx; q.oy = q0.oy + dy; }
      changed();
    }, () => {
      if (moved || !e.altKey) return;
      if (q.ix !== undefined || q.ox !== undefined) { delete q.ix; delete q.iy; delete q.ox; delete q.oy; delete q.s; }
      else { // smooth: handles along the line through its neighbours, a third of the way to each
        const pv = pts[(hit.i - 1 + n) % n], nx = pts[(hit.i + 1) % n], hasP = closed || hit.i > 0, hasN = closed || hit.i < n - 1;
        const A = hasP ? pv : q, B = hasN ? nx : q, dl = Math.hypot(B.x - A.x, B.y - A.y) || 1, ux = (B.x - A.x) / dl, uy = (B.y - A.y) / dl;
        const li = hasP ? Math.hypot(q.x - pv.x, q.y - pv.y) / 3 : 0, lo = hasN ? Math.hypot(nx.x - q.x, nx.y - q.y) / 3 : 0;
        if (li) { q.ix = q.x - ux * li; q.iy = q.y - uy * li; }
        if (lo) { q.ox = q.x + ux * lo; q.oy = q.y + uy * lo; }
        q.s = 1;
      }
      changed();
    });
    return;
  }
  // the line itself: a new point there (the curve keeps its shape)
  pen.busy = false;
  let best = null;
  subs.forEach((sp, si) => { for (const q of pathPoly(sp.pts, sp.closed)) { const st = xf.to(q.x, q.y), dd = Math.hypot(st.x - X, st.y - Y); if (!best || dd < best.dd) best = { dd, q, si }; } });
  if (best && best.dd < 8 && best.q.t > 0 && best.q.t < 1) { // (in every Path keyframe too, at the same place along that segment)
    const { seg, t } = best.q, sp = subs[best.si];
    pen.sel = { s: best.si, i: pathSegs(sp.pts, sp.closed)[seg].i + 1 };
    restructure(p, inSub(p, best.si, (pts, closed) => splitPts(pts, closed, seg, t))); // (no new keyframe: splitting at the same place in every shape is exact in between, too)
    propChanged(L, { keys: true });
    return;
  }
  endEditPoints(); // (empty stage: done)
  if (directOn()) { // Direct selection: what is under the click instead (another line's points, or picked as with Select)
    const hit = stageHit(e);
    if (!hit) { selectLayer(null); return; }
    if (directEdit(hit)) return;
    selectLayer(hit.art ? 'a:' + hit.art : 'p:' + hit.puppet); // (picked: the overlay this press began on is gone, so a drag starts with the next press)
  }
});
document.addEventListener('keydown', (e) => { // the pen's keys come first while it is out
  if (typing(e) || e.metaKey || e.ctrlKey) return;
  if (!pen) {
    if ((e.key === 'p' || e.key === 'P') && !e.altKey && !running && scene && !document.body.classList.contains('presenting')) { e.preventDefault(); penTool(true); }
    return;
  }
  const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  if (pen.mode === 'draw') {
    if (e.key === 'Enter') { stop(); finishPen(); }
    else if (e.key === 'Escape') { stop(); if (pen.pts.length) finishPen(); else penTool(false); }
    else if (e.key === 'Backspace' || e.key === 'Delete') { stop(); pen.pts.pop(); drawPen(); }
    else if (e.key === 'p' || e.key === 'P' || e.key === 'v' || e.key === 'V') { stop(); penTool(false); }
    return;
  }
  if (pen.tool === 'pen') { // the Pen on a shape: Enter or Esc lets the shape go (the Pen stays out, to draw), P or V puts the Pen away
    if (e.key === 'Enter' || e.key === 'Escape') { stop(); endEditPoints(); selectArt(null); pen = penDraw(); penShown(); return; }
    if ('pPvV'.includes(e.key) && e.key.length === 1) { stop(); penTool(false); return; }
  }
  if (e.key === 'Enter' || e.key === 'Escape') { stop(); endEditPoints(); }
  else if ((e.key === 'Backspace' || e.key === 'Delete') && pen.sel !== null) { stop(); removePoint(pen.sel.s, pen.sel.i); }
}, true);
$('#btn-pen').onclick = () => penTool();
new ResizeObserver(() => drawArtSel()).observe(stageEl);
document.addEventListener('keydown', (e) => {
  if (running || typing(e) || e.metaKey || e.ctrlKey) return;
  if (timelineSpace(e) && scene) { e.preventDefault(); editorFlush(); run(sceneIndex(), { only: true, loop: true }); return; }
  if (tl.keys.size && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); deleteKeys(selectedKeys()); return; } // selected keyframes first
  if (tl.clip && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); deleteClip(tl.clip); return; } // then the selected clip
  if (tl.clip && e.key === 'Escape') { selectClip(null); return; }
  if (tl.keys.size && e.key === 'Escape') { tl.keys.clear(); refreshKeySel(); return; }
  if ((e.key === 'l' || e.key === 'L') && !e.altKey && tl.sel && scene) { e.preventDefault(); toggleLock(layerOf(scene, tl.sel)); return; }
  if (tl.multi.size && scene) { // several layers: L locks or unlocks them, the arrows nudge them, Delete takes them out, Esc lets them go
    const many = multiLayers(), step = e.shiftKey ? 0.02 : 0.004;
    const nudge = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if ((e.key === 'l' || e.key === 'L') && !e.altKey) { e.preventDefault(); lockMany(many, !many.every(isLocked)); }
    else if (nudge) { e.preventDefault(); for (const L of many.filter(canEdit)) { const v = valueAt(L, 'pos', tl.t); setProp(L, 'pos', { x: v.x + nudge[0], y: v.y + nudge[1] }); } }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeMany(many); }
    else if (e.key === 'Escape') selectLayer(null);
    return;
  }
  const p = selectedArt(), pup = p ? null : selectedPuppet();
  if (!p && !pup) return;
  const step = e.shiftKey ? 0.02 : 0.004, L = layerOf(scene, tl.sel);
  const nudge = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (!canEdit(L) && e.key !== 'Escape') return; // locked: only Esc (deselect) does anything
  if (nudge && L) { e.preventDefault(); const v = valueAt(L, 'pos', tl.t); setProp(L, 'pos', { x: v.x + nudge[0], y: v.y + nudge[1] }); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (p) removeArt(p.id); else removeLayer(layerOf(scene, tl.sel)); }
  else if (e.key === 'Escape') { if (p) selectArt(null); else selectLayer(null); }
});
// drop a drawing from the library onto the stage
const ART_MIME = 'application/x-edgar-art';
stageFrame.addEventListener('dragover', (e) => { if (!running && [ART_MIME, PUPPET_MIME, 'Files'].some((m) => e.dataTransfer.types.includes(m))) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; stageFrame.classList.add('art-drop'); } });
stageFrame.addEventListener('dragleave', (e) => { if (!stageFrame.contains(e.relatedTarget)) stageFrame.classList.remove('art-drop'); });
stageFrame.addEventListener('drop', (e) => {
  stageFrame.classList.remove('art-drop');
  const file = e.dataTransfer.getData(ART_MIME), who = e.dataTransfer.getData(PUPPET_MIME);
  if (running) return;
  if (fileDrag(e)) { // files from the computer: into the libraries, and into the scene where they were dropped
    e.preventDefault();
    const r = stageEl.getBoundingClientRect();
    importFiles([...e.dataTransfer.files], { x: +((e.clientX - r.left) / r.width).toFixed(4), y: +((e.clientY - r.top) / r.height).toFixed(4) });
    return;
  }
  if (who) { e.preventDefault(); addPuppetToScene(who, { t: tl.t }); return; }
  if (!file) return;
  e.preventDefault();
  const r = stageEl.getBoundingClientRect();
  addArt(file, { x: +((e.clientX - r.left) / r.width).toFixed(4), y: +((e.clientY - r.top) / r.height).toFixed(4) });
});

// the Assets list: the puppets and the art library (a scene's layers are in the timeline); a selected piece's properties are in the timeline's details
function renderArtPanel() { renderPuppetRows(); renderArtGrid(); }
/** Make a piece cover the whole stage: centred, upright, as large as the stage needs for its proportions. */
async function fillStage(L) {
  if (!canEdit(L)) return;
  const size = ['shape', 'chart', 'path', 'vector'].includes(L.art.type) ? { w: 1, h: L.art.aspect || 0.6 } : await artSize(artFile(L.art.file));
  setProp(L, 'pos', { x: 0.5, y: 0.5 }); setProp(L, 'rot', 0); setProp(L, 'scale', coverWidth(size));
}
/** A text's or a shape's own settings, at the top of its Properties. They aren't keyframed: the four properties below are. */
/** A chart's own settings, and its data: a small table (labels down the side, a column per series; pie and doughnut use the first). Paste
 *  cells from a spreadsheet into it. Every change redraws the chart at once. */
function chartSettings(slot, p, L) {
  const q = (id) => $('#' + id, slot);
  const redraw = () => { showLayerNow(L); drawArtSel(); saveSoon(); };
  const can = () => canEdit(L);
  q('mk-title').value = p.title || '';
  q('mk-title').oninput = (e) => { if (!can()) return; const v = e.target.value; if (v.trim()) p.title = v; else delete p.title; redraw(); };
  q('mk-title').onchange = () => { $('.art-name b', slot.closest('.art-props')).textContent = artName(p); renderTimeline(); };
  q('mk-chart').onchange = (e) => { if (!can()) return; p.chart = e.target.value; redraw(); renderArtProps(); renderTimeline(); };
  for (const b of $$('.ch-seg button', slot)) { b.classList.toggle('on', !!b.dataset.d3 === !!p.d3); b.onclick = () => { if (!can()) return; if (b.dataset.d3) p.d3 = true; else delete p.d3; redraw(); renderArtProps(); }; }
  q('mk-values').onchange = (e) => { if (!can()) return; if (e.target.checked) p.values = true; else delete p.values; redraw(); };
  q('mk-legend').onchange = (e) => { if (!can()) return; if (e.target.checked) delete p.legend; else p.legend = false; redraw(); };
  q('mk-ink').value = colour(p.ink, '#1d1a17'); q('mk-ink').oninput = (e) => { if (!can()) return; p.ink = e.target.value; redraw(); };
  q('mk-aspect').value = Math.round((p.aspect || 0.62) * 100);
  q('mk-build').value = p.build ?? 1.5;
  q('mk-build').onchange = (e) => { if (!can()) return; p.build = Math.min(30, Math.max(0, +e.target.value || 0)); e.target.value = p.build; saveSoon(); };
  // the data
  const round = p.chart === 'pie' || p.chart === 'doughnut';
  p.labels ||= []; p.series ||= [{ name: 'Series 1', values: [] }];
  const cols = round ? p.series.slice(0, 1) : p.series;
  const wrap = $('.ch-data', slot);
  const table = document.createElement('table');
  const cell = (value, onInput, cls = '', type = 'text') => { const i = Object.assign(document.createElement('input'), { value: value ?? '', className: cls, type, spellcheck: false }); i.oninput = () => { if (can()) { onInput(i.value); redraw(); } }; return i; };
  const swatch = (value, onInput) => { const i = Object.assign(document.createElement('input'), { type: 'color', className: 'ch-sw', value: colour(value, '#888888') }); i.oninput = () => { if (can()) { onInput(i.value); redraw(); } }; return i; };
  const btn = (text, title, run, cls = '') => Object.assign(document.createElement('button'), { type: 'button', className: 'ch-btn ' + cls, textContent: text, title, onclick: () => { if (can()) { run(); redraw(); renderArtProps(); } } });
  // the header: one column per series, its name and colour
  const head = table.createTHead().insertRow();
  head.insertCell().textContent = round ? '' : 'Label';
  cols.forEach((s, i) => {
    const th = head.insertCell();
    th.append(cell(s.name, (v) => (s.name = v), 'ch-name'));
    if (!round) th.append(swatch(s.color || PALETTE[i % PALETTE.length], (v) => (s.color = v)));
    if (!round && p.series.length > 1) th.append(btn('✕', 'Take this series out', () => p.series.splice(i, 1), 'x'));
  });
  if (!round && p.series.length < 10) head.insertCell().append(btn('+', 'Add a series (a column)', () => p.series.push({ name: `Series ${p.series.length + 1}`, values: p.labels.map(() => 0) })));
  const body = table.createTBody();
  p.labels.forEach((l, j) => {
    const tr = body.insertRow(), td = tr.insertCell();
    if (round) td.append(swatch(p.colors?.[j] || PALETTE[j % PALETTE.length], (v) => { p.colors ||= []; p.colors[j] = v; }));
    td.append(cell(l, (v) => (p.labels[j] = v), 'ch-label'));
    cols.forEach((s) => tr.insertCell().append(cell(s.values?.[j] ?? '', (v) => { s.values ||= []; s.values[j] = v.trim() === '' ? 0 : +v.replace(/[,\s%$£€]/g, '') || 0; }, 'ch-num', 'text')));
    tr.insertCell().append(btn('✕', 'Take this row out', () => { p.labels.splice(j, 1); for (const s of p.series) s.values?.splice(j, 1); p.colors?.splice(j, 1); }, 'x'));
  });
  const foot = body.insertRow().insertCell();
  foot.colSpan = cols.length + 2;
  if (p.labels.length < 40) foot.append(btn('+ Row', 'Add a row (a label and its values)', () => { p.labels.push(round ? `Slice ${p.labels.length + 1}` : `Item ${p.labels.length + 1}`); for (const s of p.series) (s.values ||= []).push(0); }));
  foot.insertAdjacentHTML('beforeend', '<span class="hint ch-tip">Paste cells from a spreadsheet into any box.</span>');
  // pasting a block of cells (tabs between columns, a line per row) fills the table from the box it is pasted in, growing it as needed
  table.addEventListener('paste', (e) => {
    const txt = e.clipboardData?.getData('text/plain') || '';
    if (!/[\t\n]/.test(txt.trim()) || !can()) return;
    e.preventDefault();
    const grid = txt.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((r) => r.split('\t'));
    const td = e.target.closest('td'), tr = td?.parentElement, inHead = tr?.parentElement.tagName === 'THEAD';
    let r0 = inHead ? -1 : [...body.rows].indexOf(tr), c0 = [...tr.cells].indexOf(td) - 1; // c0: -1 is the label column
    grid.forEach((row, i) => row.forEach((v, k) => {
      const r = r0 + i, c = c0 + k;
      if (c >= (round ? 1 : 10) || r >= 40) return;
      while (c >= p.series.length) p.series.push({ name: `Series ${p.series.length + 1}`, values: p.labels.map(() => 0) });
      if (r < 0) { if (c >= 0) p.series[c].name = v.trim(); return; }
      while (r >= p.labels.length) { p.labels.push(''); for (const s of p.series) (s.values ||= []).push(0); }
      if (c < 0) p.labels[r] = v.trim(); else p.series[c].values[r] = +v.replace(/[,\s%$£€]/g, '') || 0;
    }));
    redraw(); renderArtProps();
  });
  wrap.append(table);
}
function madeProps(slot, p, L) {
  const opt = (list, cur) => list.map(([k, label]) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(label)}</option>`).join('');
  slot.innerHTML = p.type === 'text' ? `
    <textarea id="mk-text" rows="2" spellcheck="true" title="The words. Enter starts a new line."></textarea>
    <div class="mk-row"><select id="mk-font" title="Font (More fonts… adds Google Fonts or your own font files)">${opt([...fontOptions(), ['+more', 'More fonts…']], p.font || 'sans')}</select>
      <select id="mk-align" title="Line up the lines">${opt([['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], p.align || 'center')}</select>
      <label class="check"><input type="checkbox" id="mk-bold"${p.bold ? ' checked' : ''}> Bold</label><label class="check"><input type="checkbox" id="mk-italic"${p.italic ? ' checked' : ''}> Italic</label></div>
    <div class="mk-row"><label title="How wide the box is (where the lines wrap), as a percent of its normal width; the letters stay the same size. On the stage, drag the handle on its right edge">Box width <input type="number" id="mk-box" min="5" max="2000" step="1"> %</label>
      <button type="button" class="small" id="mk-fit" title="Make the box just wide enough for the longest line, so nothing wraps">Fit to text</button></div>`
  : p.type === 'chart' ? `
    <div class="mk-row"><select id="mk-chart" title="Kind of chart">${opt(CHART_TYPES, p.chart || 'bar')}</select>
      <span class="ch-seg" title="Flat, or with depth"><button type="button" data-d3="">2D</button><button type="button" data-d3="1">3D</button></span></div>
    <label class="mk-name">Title <input id="mk-title" spellcheck="true" placeholder="(none)"></label>
    <div class="ch-data"></div>
    <div class="mk-row"><label class="check"><input type="checkbox" id="mk-values"${p.values ? ' checked' : ''}> Show values</label>
      <label class="check"><input type="checkbox" id="mk-legend"${p.legend !== false ? ' checked' : ''}> Legend</label></div>
    <div class="mk-row"><label class="mk-col" title="The colour of the title, labels and numbers">Text <input type="color" id="mk-ink"></label>
      <label title="Its height, as a percent of its width">Height <input type="number" id="mk-aspect" min="20" max="200" step="1"> %</label></div>
    <div class="mk-row"><label title="When the scene plays, the chart grows in over this many seconds from when it comes on (0: it is there at once). Keyframing Grow, below, times it yourself instead">Grow in over <input type="number" id="mk-build" min="0" max="30" step="0.1"> s</label></div>`
  : p.type === 'vector' ? `
    <div class="mk-row hint" id="mk-vinfo"></div>
    <div class="vx-list" title="Each shape's fill, line colour and line width (lines scale with the layer)"></div>`
  : p.type === 'path' ? `
    <div class="mk-row"><label class="check" title="Join the last point to the first"><input type="checkbox" id="mk-closed"${p.closed ? ' checked' : ''}> Closed</label>
</div>
    <div class="mk-row"><label title="Solid, or a pattern of dashes or dots">Style <select id="mk-dash">${opt([...DASHES.map(([k, l]) => [k, l]), ...(dashKind(p) === 'custom' ? [['custom', 'Custom']] : [])], dashKind(p))}</select></label>
      <span class="mk-dashlen"${dashKind(p) === 'solid' ? ' hidden' : ''}><label title="How long each dash is, in line widths (0 with round ends: dots)">Dash <input type="number" id="mk-dashA" min="0" max="200" step="0.5"></label>
      <label title="The gap between dashes, in line widths">Gap <input type="number" id="mk-dashB" min="0" max="200" step="0.5"></label></span></div>
    <div class="mk-row"><label title="How the ends of the line (and of each dash) are drawn">Ends <select id="mk-cap">${opt(CAPS, p.cap || 'round')}</select></label>
      <label title="How the line turns a corner">Corners <select id="mk-join">${opt(JOINS, p.join || 'round')}</select></label></div>
    <div class="mk-row"><label title="What the start of the line wears (it follows the trim)">Start <select id="mk-arrowS">${opt(ENDS, p.arrowS || '')}</select></label>
      <label title="What the end of the line wears (it follows the trim: an arrow that draws itself on)">End <select id="mk-arrowE">${opt(ENDS, p.arrowE || '')}</select></label></div>`
  : `
    <div class="mk-row"><select id="mk-shape" title="Shape">${opt(SHAPES, p.shape || 'rect')}</select>
      <label title="Its height, as a percent of its width">Height <input type="number" id="mk-aspect" min="5" max="500" step="1"> %</label></div>`;
  const q = (id) => $('#' + id, slot);
  if (p.type === 'chart') chartSettings(slot, p, L);
  else if (p.type === 'text') {
    q('mk-text').value = p.text || '';
    q('mk-box').value = Math.round(boxOf(p) * 100);
    q('mk-box').onchange = (e) => { if (!canEdit(L)) return; const b = Math.min(20, Math.max(0.05, (+e.target.value || 100) / 100)); if (Math.abs(b - 1) < 0.005) delete p.box; else p.box = b; e.target.value = Math.round(b * 100); redraw(); };
    q('mk-fit').onclick = () => { fitTextBox(p, L); q('mk-box').value = Math.round(boxOf(p) * 100); };
  } else if (p.type === 'path') pathSettings(slot, p, L);
  else if (p.type === 'vector') vectorSettings(slot, p, L);
  else q('mk-aspect').value = Math.round((p.aspect || 0.6) * 100);
  const redraw = () => { showLayerNow(L); drawArtSel(); saveSoon(); if (p.type === 'path') rememberPenStyle(p); };
  const relabel = () => { $('.art-name b', slot.closest('.art-props')).textContent = artName(p); renderTimeline(); };
  const set = (k, v) => { if (!canEdit(L)) return; if (v === '' || v === undefined) delete p[k]; else p[k] = v; redraw(); };
  for (const [id, key, read] of [['mk-text', 'text', (e) => e.value], ['mk-align', 'align', (e) => e.value], ['mk-bold', 'bold', (e) => e.checked || ''], ['mk-italic', 'italic', (e) => e.checked || ''],
    ['mk-shape', 'shape', (e) => e.value], ['mk-aspect', 'aspect', (e) => Math.min(5, Math.max(0.05, (+e.value || 60) / 100))]]) {
    const inp = q(id);
    if (!inp) continue;
    inp.addEventListener('input', () => set(key, read(inp)));
    inp.addEventListener('change', relabel);
  }
  if (q('mk-font')) q('mk-font').onchange = (e) => {
    if (e.target.value === '+more') { e.target.value = p.font || 'sans'; openFonts((fam) => { set('font', fam); renderArtProps(); }); return; }
    set('font', e.target.value); useFont(e.target.value);
  };
  // how it looks: keyframed like the four properties (an optional colour has a tick box: off is none)
  const look = document.createElement('div');
  look.className = 'props look';
  for (const [k, d] of Object.entries(XPROPS)) {
    if (!onType(d, p.type) || (d.d3 && !p.d3)) continue; // (Depth: 3D charts only)
    const row = document.createElement('div');
    row.className = 'prop-row';
    const els = propControl(L, k, { reset: true });
    row.append(...els);
    if (d.optional) {
      const on = colour(p[d.field]) || isAnimated(p, k), box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !!on, title: `${d.label}: on or off` });
      els[1].prepend(box);
      row.classList.toggle('off', !on);
      box.onchange = () => {
        if (!canEdit(L)) { box.checked = !box.checked; return; }
        if (box.checked) p[d.field] = d.dflt; else { delete p[d.field]; if (p.anim) { delete p.anim[k]; if (!Object.keys(p.anim).length) delete p.anim; } }
        redraw(); renderArtProps(); renderTimeline();
      };
    }
    look.appendChild(row);
  }
  slot.appendChild(look);
}
/** Take one shape out of a group, and the sub-paths only it drew (from its shape and every Path keyframe). */
function removeShape(L, n) {
  const p = L?.art;
  if (!canEdit(L) || !p?.items?.[n]) return;
  if (p.items.length < 2) return toast('This is its only shape: take the layer out of the scene instead.');
  p.items.splice(n, 1);
  const used = new Set(p.items.flatMap((it) => it.subs)), map = new Map();
  p.pts.forEach((_, i) => { if (used.has(i)) map.set(i, map.size); });
  const keep = (v) => (isNested(v) && v.length === p.cl.length ? v.filter((_, i) => used.has(i)) : v);
  for (const k of keysOf(p, 'pts')) k.v = keep(k.v);
  p.pts = keep(p.pts); p.cl = p.cl.filter((_, i) => used.has(i));
  for (const it of p.items) it.subs = it.subs.map((i) => map.get(i));
  if (pen?.mode === 'edit' && pen.id === p.id) { pen.sel = null; pen.work = null; }
  normPath(p);
  propChanged(L, { keys: true }); renderArtProps();
}
/** Show which shape a row of the list is, on the stage, while the pointer is over it. */
function flashShape(L, n, on) {
  const svg = artEls.get(L.art.id)?.querySelector('svg');
  if (!svg) return;
  svg.querySelector('.vx-flash')?.remove();
  const it = L.art.items[n];
  if (!on || !it) return;
  const subs = subsOf(L.art, valueAt(L, 'pts', tl.t)), d = it.subs.map((i) => subs[i] && pathD(subs[i].pts, subs[i].closed)).filter(Boolean).join(' ');
  svg.insertAdjacentHTML('beforeend', `<path class="vx-flash" d="${d}" fill="rgba(232,119,34,.25)" stroke="#e87722" stroke-width="2" vector-effect="non-scaling-stroke"/>`);
}
/** Shapes made from a vector layer: each shape's fill, line colour and width (not keyframed). */
function vectorSettings(slot, p, L) {
  const q = (id) => $('#' + id, slot), can = () => canEdit(L);
  const redraw = () => { showLayerNow(L); saveSoon(); renderTimeline(); };
  q('mk-vinfo').textContent = `${p.items.length} shape${p.items.length === 1 ? '' : 's'} · ${ptCount(p.pts)} points. Trim and Path keyframes work on every line at once.`;
  const list = $('.vx-list', slot), MAX = 60;
  p.items.slice(0, MAX).forEach((it, n) => {
    const row = document.createElement('div');
    row.className = 'vx-row';
    row.innerHTML = `<span class="vx-n">${n + 1}</span>
      <label class="vx-c" title="Fill: tick for a fill, untick for none"><input type="checkbox" class="vx-fon"${it.fill ? ' checked' : ''}><input type="color" class="vx-fill"></label>
      <label class="vx-c" title="Line: tick for a line, untick for none"><input type="checkbox" class="vx-son"${it.stroke ? ' checked' : ''}><input type="color" class="vx-stroke"></label>
      <input type="number" class="vx-sw" min="0" max="100" step="0.1" title="Line width, as a percent of the layer's width (it scales with the layer)">
      <button type="button" class="vx-x" title="Delete this shape (its points too, in every Path keyframe)">✕</button>`;
    const fill = $('.vx-fill', row), stroke = $('.vx-stroke', row), sw = $('.vx-sw', row);
    fill.value = colour(it.fill, '#888888'); stroke.value = colour(it.stroke, '#1d1a17'); sw.value = +(it.sw || 0).toFixed(2);
    $('.vx-fon', row).onchange = (e) => { if (!can()) return; if (e.target.checked) it.fill = fill.value; else delete it.fill; redraw(); };
    $('.vx-son', row).onchange = (e) => { if (!can()) return; if (e.target.checked) { it.stroke = stroke.value; if (!(it.sw > 0)) { it.sw = 0.5; sw.value = 0.5; } } else delete it.stroke; redraw(); };
    fill.oninput = () => { if (!can()) return; it.fill = fill.value; $('.vx-fon', row).checked = true; redraw(); };
    stroke.oninput = () => { if (!can()) return; it.stroke = stroke.value; $('.vx-son', row).checked = true; redraw(); };
    sw.oninput = () => { if (!can()) return; it.sw = Math.min(100, Math.max(0, +sw.value || 0)); redraw(); };
    $('.vx-x', row).onclick = () => removeShape(L, n);
    row.onpointerenter = () => flashShape(L, n, true); row.onpointerleave = () => flashShape(L, n, false);
    list.appendChild(row);
  });
  if (p.items.length > MAX) list.insertAdjacentHTML('beforeend', `<div class="hint">…and ${p.items.length - MAX} more</div>`);
}
/** A drawn line's own settings: its points, closed or open, its dashes, ends, corners and arrowheads. What is set here is what the pen draws next. */
function pathSettings(slot, p, L) {
  const q = (id) => $('#' + id, slot);
  const redraw = () => { showLayerNow(L); drawArtSel(); saveSoon(); rememberPenStyle(p); };
  const can = () => canEdit(L);
  q('mk-closed').onchange = (e) => { if (!can()) return; if (e.target.checked) p.closed = true; else delete p.closed; normPath(p); redraw(); $('.art-name b', slot.closest('.art-props')).textContent = artName(p); renderTimeline(); };
  const dashFields = () => { const d = p.dash || []; q('mk-dashA').value = d[0] ?? 4; q('mk-dashB').value = d[1] ?? 2; $('.mk-dashlen', slot).hidden = !p.dash; };
  dashFields();
  q('mk-dash').onchange = (e) => { if (!can()) return; const d = DASHES.find(([k]) => k === e.target.value)?.[2]; if (d) p.dash = [...d]; else if (e.target.value === 'solid') delete p.dash; dashFields(); redraw(); };
  for (const [id, i] of [['mk-dashA', 0], ['mk-dashB', 1]]) q(id).oninput = (e) => {
    if (!can() || !p.dash) return;
    const v = Math.min(200, Math.max(0, +e.target.value || 0));
    p.dash[i] = v; if (p.dash.length === 4 && i === 1) p.dash[3] = v; // (dash-dot: both gaps)
    q('mk-dash').value = dashKind(p) === 'custom' ? q('mk-dash').value : dashKind(p);
    redraw();
  };
  for (const k of ['cap', 'join', 'arrowS', 'arrowE']) q('mk-' + k).onchange = (e) => { if (!can()) return; if (e.target.value) p[k] = e.target.value; else delete p[k]; redraw(); };
}
/** Effects (any layer: a puppet or a piece of art): its In and Out transitions, + Add effect, each one's keyframed settings and ✕, and the blend mode. */
/** How a puppet behaves while it is on stage, per puppet and per scene (saved on its lane): blinking by itself, idle motion, eyes that follow the pointer. */
const HABITS = [
  ['blink', 'Auto-blink', 'It blinks every few seconds by itself', true],
  ['idle', 'Idle motion', 'It breathes, sways a little and looks about when it isn\'t doing anything else', true],
  ['follow', 'Follow pointer', 'Its eyes follow the mouse pointer over the page', false],
];
const habitOn = (lane, k) => { const d = HABITS.find((h) => h[0] === k)[3]; return lane?.[k] === undefined ? d : !!lane[k]; };
/** Give a puppet its lane's habits (no lane: the defaults). Only what changed is touched, so a [look …] in its actions isn't undone. */
function applyHabits(a, lane) {
  const pp = a.puppet, follow = habitOn(lane, 'follow');
  pp.autoBlink = habitOn(lane, 'blink'); pp.idle = habitOn(lane, 'idle');
  if (!!a._follow !== follow) { a._follow = follow; pp.followPointer(follow); }
}
function habitsBox(L) {
  const lane = L.item, det = document.createElement('details');
  det.className = 'props-box habits-box'; det.open = settings.habitsOpen !== false;
  det.innerHTML = `<summary title="How this puppet behaves in this scene. Each puppet in the scene has its own">Behaviour</summary><div class="habits"></div>`;
  det.ontoggle = () => { if (det.open !== (settings.habitsOpen !== false)) remember('habitsOpen', det.open); };
  for (const [k, label, help, dflt] of HABITS) {
    const lab = document.createElement('label');
    lab.className = 'check'; lab.title = help;
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: habitOn(lane, k) });
    box.onchange = () => {
      if (!canEdit(L)) { box.checked = habitOn(lane, k); return; }
      if (box.checked === dflt) delete lane[k]; else lane[k] = box.checked;
      save(); const a = actors.get(L.cast.id); if (a) applyHabits(a, lane);
    };
    lab.append(box, ' ' + label);
    $('.habits', det).appendChild(lab);
  }
  return det;
}

function effectsBox(L) {
  const p = L.item, det = document.createElement('details');
  det.className = 'props-box fx-box'; det.open = settings.fxOpen !== false;
  det.innerHTML = `<summary title="Transitions in and out, drop shadow, glow, blur and colour changes. Each setting has a stopwatch, like the properties">Effects</summary>
    <div class="fx-trans"></div><div class="props fx-rows"></div>
    <div class="fx-foot"><button type="button" class="small fx-add">+ Add effect ▾</button>
      <button type="button" class="small fx-explore" title="Try every effect and transition on this layer, live, before adding one">✨ Explore…</button>
      <label title="How it mixes with what is behind it">Blend <select class="fx-blend">${BLENDS.map(([k, l]) => `<option value="${k}"${(p.blend || '') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>`;
  const rows = $('.fx-rows', det);
  const on = FX_GROUPS.filter(([g]) => fxOn(p, g));
  if (!on.length) rows.innerHTML = '<p class="hint fx-none">No effects yet.</p>';
  for (const [g, label] of on) {
    const head = document.createElement('div');
    head.className = 'fx-head';
    head.innerHTML = `<b></b><button type="button" class="pk-reset fx-x" title="Take this effect off (and its keyframes)">✕</button>`;
    $('b', head).textContent = label;
    $('.fx-x', head).onclick = () => {
      if (!canEdit(L)) return;
      for (const k of fxProps(g)) { if (p.fx) delete p.fx[k]; if (p.anim) delete p.anim[k]; }
      if (p.fx && !Object.keys(p.fx).length) delete p.fx;
      if (p.anim && !Object.keys(p.anim).length) delete p.anim;
      fxChanged();
    };
    rows.appendChild(head);
    for (const k of fxProps(g)) {
      const row = document.createElement('div');
      row.className = 'prop-row';
      row.append(...propControl(L, k, { reset: true, label: XPROPS[k].label }));
      rows.appendChild(row);
    }
  }
  const fxChanged = () => { showLayerNow(L); drawArtSel(); saveSoon(); if (L.kind === 'art') renderArtProps(); else renderDetail(); renderTimeline(); };
  transRows($('.fx-trans', det), L);
  $('.fx-explore', det).onclick = () => openEffectExplorer({ L });
  $('.fx-add', det).onclick = (e) => menuAt(e.currentTarget, FX_GROUPS.filter(([g]) => !fxOn(p, g)).map(([g, label]) => ({
    label, run: () => { if (!canEdit(L)) return; p.fx ||= {}; for (const k of fxProps(g)) p.fx[k] = XPROPS[k].dflt; fxChanged(); },
  })));
  $('.fx-blend', det).onchange = (e) => { if (!canEdit(L)) return; if (e.target.value) p.blend = e.target.value; else delete p.blend; showLayerNow(L); saveSoon(); };
  det.ontoggle = () => { if (det.open !== (settings.fxOpen !== false)) remember('fxOpen', det.open); };
  return det;
}
/** A layer's In and Out transitions: which (or none), how long, and ▶ to see it at the playhead. */
function transRows(box, L) {
  const p = L.item;
  box.replaceChildren();
  for (const dir of ['in', 'out']) {
    const x = p.trans?.[dir], row = document.createElement('div');
    row.className = 'fx-tr-row';
    const end = dir === 'out' ? transEnd(p, scene) : null;
    row.innerHTML = `<label title="${dir === 'in' ? 'How it comes in: plays from its In' : 'How it goes: plays up to its Out (or the end of a scene with a set length)'}">${dir === 'in' ? 'In' : 'Out'}
      <select class="tr-type"><option value="">None</option>${TRANS_GROUPS.map(([g, ks]) => `<optgroup label="${g}">${ks.map((k) => `<option value="${k}" title="${esc(TRANS_HELP[k])}"${x?.type === k ? ' selected' : ''}>${TRANSITIONS.find(([q]) => q === k)[1]}</option>`).join('')}</optgroup>`).join('')}</select></label>
      <label title="How long it takes, in seconds"><input type="number" class="tr-dur" min="0.1" max="10" step="0.1"> s</label>
      <button type="button" class="small tr-play" title="See it: the playhead runs through it">▶</button>`;
    const sel = $('.tr-type', row), dur = $('.tr-dur', row), play = $('.tr-play', row);
    dur.value = x?.dur ?? ''; dur.disabled = play.disabled = !x;
    if (x && dir === 'out' && end == null) row.insertAdjacentHTML('beforeend', '<span class="hint">Give it an Out time (or the scene a set length) to play this.</span>');
    const changed = () => { cleanTrans(p); showLayerNow(L); applyPresence(); saveSoon(); renderTimeline(); transRows(box, L); };
    sel.onchange = () => {
      if (!canEdit(L)) { sel.value = x?.type || ''; return; }
      if (sel.value) (p.trans ||= {})[dir] = { type: sel.value, dur: x?.type === sel.value ? x.dur : TRANS_DUR[sel.value] };
      else if (p.trans) delete p.trans[dir];
      changed();
      if (sel.value) previewTrans(L, dir);
    };
    dur.onchange = () => { if (!canEdit(L) || !p.trans?.[dir]) return; p.trans[dir].dur = +dur.value || TRANS_DUR[p.trans[dir].type]; changed(); };
    play.onclick = () => previewTrans(L, dir);
    box.appendChild(row);
  }
}
/** Run the playhead through a layer's transition (and its smoke or beam), then back to where it was. */
function previewTrans(L, dir) {
  const x = L.item.trans?.[dir];
  if (!x || running || !scene) return;
  const start = dir === 'in' ? spanIn(L.item) : (transEnd(L.item, scene) ?? NaN) - x.dur;
  if (!Number.isFinite(start)) return;
  const back = tl.t, len = x.dur + (x.type === 'smoke' ? 0.8 : x.type === 'beam' ? 0.9 : 0.3), t0 = performance.now(), my = (tl.previewing = {});
  const step = () => {
    if (tl.previewing !== my) return;
    const e = (performance.now() - t0) / 1000;
    if (e >= len) { tl.previewing = null; setPlayhead(back); return; }
    setPlayhead(Math.max(0, start - 0.05 + e));
    requestAnimationFrame(step);
  };
  step();
}
/** The selected piece of art, in the Properties panel: when it is in the scene, its properties, flip, front and back. */
function renderArtProps() {
  const box = $('#art-props');
  const p = scene && artShown === scene && tl.sel === 'a:' + artSel ? selectedArt() : null;
  box.hidden = !p;
  if (!p) { box.innerHTML = ''; return; }
  const L = layerOf(scene, 'a:' + p.id), lock = isLocked(L);
  box.disabled = lock; // (a locked piece's controls are all disabled with it)
  box.innerHTML = `
    <div class="span3 art-name"><b></b></div>
    <div class="span3 lock-note" hidden>🔒 Locked: it can't be changed. Unlock it in the timeline (L).</div>
    <div class="span3 made-slot"></div>
    <label for="tl-in">In</label><input id="tl-in" type="number" step="0.1"><span>s</span>
    <label for="tl-out">Out</label><input id="tl-out" type="number" min="0" step="0.1" placeholder="end"><span>s</span>
    <div class="span3 art-props-slot"></div>
    <div class="span3"><label class="check"><input type="checkbox" id="art-flip"> Flip</label>
      <label class="check" title="Off stage when the scene starts, until a [show …] action brings it in"><input type="checkbox" id="art-hidden"> Starts hidden</label></div>
    <div class="span3">
      <button type="button" id="art-front">To front</button><button type="button" id="art-back">To back</button>
      <button type="button" id="art-fill" title="Cover the whole stage, centred and upright, like a backdrop (To back puts it behind everything)">Fill stage</button>
      <button type="button" id="art-copy" title="Put this piece, where it is, into every scene that doesn't have it">Copy to all scenes</button>
      <button type="button" id="art-shapes" title="Like After Effects' Create Shapes from Vector Layer: a new layer of editable shapes from this drawing, in front of it (this one is switched off, untouched). Then edit and animate its points, trim its lines, recolour it" hidden>Create shapes</button></div>`;
  $('.art-name b', box).textContent = artName(p);
  $('.lock-note', box).hidden = !lock;
  $('.art-props-slot', box).appendChild(propsBox(L));
  $('.art-props-slot', box).appendChild(effectsBox(L));
  if (madeKind(p)) madeProps($('.made-slot', box), p, L); else $('.made-slot', box).remove();
  if (/\.svg$/i.test(p.file || '')) { $('#art-shapes').hidden = false; $('#art-shapes').onclick = () => shapesFromVector(p.id); }
  if (p.type === 'text' || p.type === 'chart') { $('#art-flip').closest('label').hidden = true; $('#art-fill').hidden = p.type === 'text'; }
  $('#art-flip').checked = !!p.flip;
  $('#tl-in').value = rawIn(p); $('#tl-out').value = p.out > 0 ? +p.out : '';
  const span = () => {
    if (!canEdit(L)) return;
    const a = parseFloat($('#tl-in').value) || 0, o = parseFloat($('#tl-out').value);
    if (a !== 0) p.in = r1(a); else delete p.in;
    if (o > a) p.out = r1(o); else delete p.out;
    save(); renderTimeline(); applyPresence();
  };
  $('#tl-in').onchange = span; $('#tl-out').onchange = span;
  $('#art-flip').onchange = (e) => { if (!canEdit(L)) return; p.flip = e.target.checked; showLayerNow(L); drawArtSel(); saveSoon(); };
  $('#art-hidden').checked = !!p.hidden;
  $('#art-hidden').onchange = (e) => { if (!canEdit(L)) return; if (e.target.checked) p.hidden = true; else delete p.hidden; const el = artEls.get(p.id); if (el) artLook(el, p); saveSoon(); renderTimeline(); };
  $('#art-front').onclick = () => moveLayer('a:' + p.id, 'front');
  $('#art-back').onclick = () => moveLayer('a:' + p.id, 'back');
  $('#art-fill').onclick = () => fillStage(L);
  $('#art-copy').onclick = () => {
    if (!canEdit(L)) return;
    let n = 0;
    for (const sc of comp.scenes) {
      if (sc === scene || (sc.art || []).some((q) => q.id === p.id)) continue;
      const { in: _in, out: _out, ...rest } = p; // where it is in the scene's time belongs to this scene
      const copy = structuredClone(rest); // (its keyframes are its own in each scene)
      sc.art = [...(sc.art || []), copy]; // the same id: it stays put (or glides) from scene to scene
      const key = 'a:' + p.id, here = sceneLayers(scene).map((L) => L.key);
      sc.layers = sceneLayers(sc).map((L) => L.key).filter((k) => k !== key);
      // the same place in the stack as here: in front of whatever is just behind it in this scene
      const behind = here.slice(0, here.indexOf(key)).reverse().find((k) => sc.layers.includes(k));
      sc.layers.splice(behind ? sc.layers.indexOf(behind) + 1 : 0, 0, key);
      n++;
    }
    save();
    ui.alert(n ? `Added to ${n} more scene${n > 1 ? 's' : ''}. Changing it in one scene doesn't change the others.` : 'Every scene has it already.', 'Copy to all scenes');
  };
}
function renderArtGrid() {
  const ul = $('#art-list');
  ul.innerHTML = '';
  if (!artFiles.length) ul.appendChild(assetEmpty('No art yet: upload a drawing, a photo or a video.'));
  for (const f of artFiles) {
    const video = f.kind === 'video';
    const thumb = video ? Object.assign(document.createElement('video'), { src: f.url + '#t=0.1', muted: true, loop: true, playsInline: true, preload: 'metadata' }) : Object.assign(document.createElement('img'), { src: f.url, alt: '' });
    const li = assetRow({
      thumb, name: f.name,
      meta: `${(f.file.match(/\.(\w+)$/)?.[1] || '').toUpperCase()}${f.w && f.h ? ` · ${Math.round(f.w)}×${Math.round(f.h)}` : ''}`,
      title: `${f.name}: click to add it to this scene, or drag it onto the stage or the timeline (where it lands on the time line is when it comes in)${video ? '. Hover to see it play.' : ''}`,
      drag: [ART_MIME, f.file], run: () => addArt(f.file),
      acts: [{ text: '▣', title: 'Add to this scene as a backdrop: it fills the stage, at the back', run: () => addArt(f.file, { backdrop: true }) }, { text: '✕', title: 'Delete from the library', cls: 'del', run: async () => {
        const uses = compositions.flatMap((c) => c.scenes).filter((s) => (s.art || []).some((p) => p.file === f.file)).length;
        if (compositions.some((c) => c.scenes.some((s) => (s.art || []).some((p) => p.file === f.file && p.locked)))) return ui.alert(`"${f.name}" is in a locked layer. Unlock it first (select it in the timeline and press L).`, 'Delete art');
        const msg = `Delete "${f.name}" from the art library?` + (uses ? ` It's used in ${uses} scene${uses > 1 ? 's' : ''}; it will be taken out of ${uses > 1 ? 'them' : 'it'}.` : '');
        if (!(await ui.confirm(msg, { title: 'Delete art', ok: 'Delete', danger: true }))) return;
        const r = await fetch('/api/art/' + encodeURIComponent(f.file), { method: 'DELETE' });
        if (!r.ok) return ui.alert((await r.json().catch(() => ({}))).error || 'Could not delete it.', 'Delete art');
        for (const s of compositions.flatMap((c) => c.scenes)) {
          const gone = (s.art || []).filter((p) => p.file === f.file).map((p) => 'a:' + p.id);
          if (!gone.length) continue;
          s.art = s.art.filter((p) => p.file !== f.file);
          s.layers = (s.layers || []).filter((k) => !gone.includes(k));
        }
        if (uses) save();
        await loadArt();
      } }],
    });
    if (video) { // hover to play, like the old background videos
      li.addEventListener('mouseenter', () => thumb.play().catch(() => {}));
      li.addEventListener('mouseleave', () => { thumb.pause(); thumb.currentTime = 0.1; });
    }
    ul.appendChild(li);
  }
  filterAssets();
}
async function loadArt() {
  try { const r = await fetch('/api/art'); artFiles = r.ok ? await r.json() : []; artListed = r.ok; } catch { artFiles = []; artListed = false; }
  for (const f of artFiles) { const d = artSizes.get(f.file); if (d && !(d instanceof Promise) && !f.w) Object.assign(f, d); }
  if (artShown) showArt(artShown);
  renderArtPanel(); renderTimeline();
  palette.render(); laneEds.forEach((x) => x.ed.refresh());
}
$('#btn-art-upload').onclick = () => $('#art-file').click();
$('#art-file').onchange = async () => {
  const files = [...$('#art-file').files];
  $('#art-file').value = '';
  const { added, problems } = await uploadFiles(files, 'art');
  if (added.length === 1) addArt(added[0].file);
  if (problems.length) ui.alert(problems.join('\n'), 'Some files were not added');
};

// ---- uploading: the buttons and dropping files from the computer use the same code ---------------------------------------------
const AUDIO_FILE = /\.(mp3|wav|ogg|m4a|aac)$/i, ART_FILE = /\.(svg|png|jpe?g|webp|gif|mp4|webm|mov)$/i;
/** Which library a file from the computer belongs in: its extension, else its type. null = neither. */
const libraryOf = (f) => (AUDIO_FILE.test(f.name) || /^audio\//.test(f.type) ? 'audio' : ART_FILE.test(f.name) || /^(image|video)\//.test(f.type) ? 'art' : null);
const uploadNote = $('#asset-upload');
/**
 * Send files to the sound library ('audio') or the art library ('art'), one at a time, with the server's checks (type, size, SVG safety).
 * Reloads the library. Returns { added: [what the server made], problems: ['name: why'] }.
 */
async function uploadFiles(files, library) {
  const added = [], problems = [];
  for (const [i, f] of files.entries()) {
    uploadNote.hidden = false;
    uploadNote.textContent = `Uploading${files.length > 1 ? ` ${i + 1} of ${files.length}` : ''}: ${f.name}…`;
    try {
      const r = await fetch(`/api/${library}?name=` + encodeURIComponent(f.name), { method: 'POST', headers: { 'Content-Type': f.type || 'application/octet-stream' }, body: f });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) problems.push(`${f.name}: ${out.error || r.status}`); else added.push(out);
    } catch (e) { problems.push(`${f.name}: ${e.message}`); }
  }
  uploadNote.hidden = true;
  await (library === 'audio' ? loadSounds() : loadArt());
  return { added, problems };
}
/**
 * Files dropped from the computer: sounds go to the sound library, pictures and videos to the art library, anything else is
 * refused with a message. at: where they were dropped on the stage or the timeline ({ x, y } / { pos, t }): the new art is put in the
 * scene there and a sound becomes a track. Without it they are only added to the libraries.
 */
async function importFiles(files, at = null) {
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
    if (lib) sorted[lib].push(f); else problems.push(`${f.name}: not a sound (MP3, WAV, OGG, M4A, AAC), a picture (SVG, PNG, JPEG, WebP, GIF) or a video (MP4, WebM, MOV)`);
  }
  const sounds = await uploadFiles(sorted.audio, 'audio'), art = await uploadFiles(sorted.art, 'art');
  problems.push(...sounds.problems, ...art.problems);
  if (at && scene && !running) {
    for (const out of art.added) await addArt(out.file, at);
    for (const out of sounds.added) { const f = soundFiles.find((x) => x.file === out.file); if (f) addTrack(f, { quiet: true }); }
  }
  const n = sounds.added.length + art.added.length;
  if (n) toast(`Added ${n} file${n > 1 ? 's' : ''} to the libraries.`);
  if (problems.length) ui.alert(problems.join('\n'), 'Some files were not added');
}
const fileDrag = (e) => e.dataTransfer?.types.includes('Files');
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
async function convertBackgrounds(c, moved) {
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
async function movedBackgrounds() {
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
async function convertAllBackgrounds() {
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
function ttsNote(e) {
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
$('#btn-view-menu').onclick = (e) => menuAt(e.currentTarget, [
  { label: 'Audio cache…', icon: 'audio', run: audioCacheDialog },
]);

// ---- transport and present buttons ----
$('#btn-play-scene').onclick = () => { editorFlush(); if (scene) run(sceneIndex(), { only: true }); };
$('#btn-play-from').onclick = () => { editorFlush(); if (scene) run(sceneIndex()); };
$('#btn-stop').onclick = () => stopAll();
$('#btn-reset-stage').onclick = () => { stopAll(); resetStage(); };
$('#btn-present').onclick = () => present(0);
$('#btn-present-here').onclick = () => present(sceneIndex());
$('#mime-mode').checked = !!settings.mime;
$('#mime-mode').onchange = (e) => remember('mime', e.target.checked);

// ---- compositions: rename, new, open, duplicate, export, import, delete ----
const compName = $('#comp-name');
compName.addEventListener('input', () => { comp.name = compName.value; document.title = `${comp.name} – PuppetMaster`; save(); });
compName.addEventListener('keydown', (e) => { if (e.key === 'Enter') compName.blur(); });
compName.addEventListener('change', () => { // renamed: its file takes the new name, in the same folder
  const p = showPaths.get(comp);
  if (p && showBase(p) !== showSafe(comp.name)) { showPaths.set(comp, freeShowPath(showFolder(p), comp.name, comp)); save(); }
});
/** Open a show to edit. standIn: an empty show that isn't one of the shows (under the start screen): not remembered, and the start screen stays. */
function openComposition(c, standIn = false) {
  stopAll();
  editorFlush();
  comp = c;
  if (!standIn) {
    remember('composition', c.id);
    try { sessionStorage.setItem(OPEN_SHOW, c.id); } catch { /* private mode */ }
    closeStart();
  }
  compName.value = c.name;
  selectedTrack = null;
  syncActors();
  resetStage();
  palette.render();
 
  const want = c.scenes.find((s) => s.id === settings.scene);
  selectScene(want || c.scenes[0] || null);
  renderPuppetRows(); renderTrackEdit();
  document.title = standIn ? 'PuppetMaster' : `${c.name} – PuppetMaster`;
  if (!standIn) remember('recent', [c.id, ...(settings.recent || []).filter((id) => id !== c.id)].slice(0, 6));
  renderShowPath();
  resetHistory();
}
/** A show from the server, ready to open:the one already loaded if it is (it may be newer than its file), else cleaned and added. */
function adoptShow(x) {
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
    if (old) compositions = compositions.filter((c) => c !== old);
  }
  const c = { ...structuredClone(comp), id: uid(), name: showBase(got.path), created: Date.now() };
  showPaths.set(c, got.path);
  if (got.replace) overwriteOk.add(c);
  compositions.push(c);
  openComposition(c); save();
}
function download(data, file) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
const showHere = () => showFolder(showPaths.get(comp) || ''); // (new shows go in the folder of the one open)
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
    const c = { ...structuredClone(comp), id: uid(), name: comp.name + ' (copy)', created: Date.now() };
    showPaths.set(c, freeShowPath(showHere(), c.name));
    compositions.push(c); save(); openComposition(c);
  } },
  { label: 'Export…', icon: 'export', run: () => download({ edgarComposition: 1, composition: comp }, `${(comp.name || 'show').replace(/[^\w.-]+/g, '-')}.json`) },
  { label: 'Import…', icon: 'import', run: () => $('#comp-import').click() },
  null,
  { label: 'Delete this composition…', icon: 'trash', danger: true, run: async () => {
    if (!(await ui.confirm(`Delete "${comp.name}" and its scenes? Its file goes to data/shows/.trash on the server.`, { title: 'Delete composition', ok: 'Delete', danger: true }))) return;
    const gone = comp, p = showPaths.get(gone);
    compositions = compositions.filter((c) => c !== gone);
    if (p) fetch(`/api/shows?path=${encodeURIComponent(p)}`, { method: 'DELETE' }).catch(() => {});
    remember('recent', (settings.recent || []).filter((id) => id !== gone.id));
    save(); showStart();
  } },
]);
/** A new show (Edgar and one scene), in the folder of the one open, opened with its name ready to type. */
function newShow() {
  const c = blankShow(structuredClone(comp.cast[0]?.voice || voiceFrom(settings)));
  showPaths.set(c, freeShowPath(showHere(), c.name));
  compositions.push(c); save(); openComposition(c); compName.focus(); compName.select();
}

// ---- the start screen: pick a show to open, or start a new one (a new tab or window, and after the open show is deleted) ----
let startEl = null;
function showStart() {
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
      <div class="start-head"><h2>Open a show</h2><input class="st-find" type="search" placeholder="Find a show…" spellcheck="false" autocomplete="off"></div>
      <div class="start-list"></div>
    </div>`;
  document.body.appendChild(startEl);
  const list = $('.start-list', startEl), find = $('.st-find', startEl);
  const when = (c) => c.updated || showStamp.get(c) || c.created || 0;
  const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const all = [...compositions].sort((a, b) => when(b) - when(a));
  find.hidden = all.length < 7;
  function render() {
    const q = find.value.trim().toLowerCase();
    const shown = all.filter((c) => !q || `${c.name} ${showPaths.get(c) || ''}`.toLowerCase().includes(q));
    list.innerHTML = '';
    for (const c of shown) {
      const n = (c.scenes || []).length, f = showFolder(showPaths.get(c) || '');
      const row = Object.assign(document.createElement('button'), { type: 'button', className: 'st-row' });
      row.innerHTML = '<span class="sb-ico">🎭</span><span class="st-nm"><b></b><small></small></span><span class="sb-meta"></span>';
      $('b', row).textContent = c.name || 'Untitled show';
      $('small', row).textContent = f ? f.split('/').join(' / ') : '';
      $('.sb-meta', row).textContent = `${n} scene${n === 1 ? '' : 's'} · ${fmtDate(when(c))}`;
      row.onclick = () => openComposition(c);
      list.appendChild(row);
    }
    if (!shown.length) list.insertAdjacentHTML('beforeend', `<p class="hint sb-empty">${q ? 'No show has that in its name.' : 'No shows yet. Start a new one.'}</p>`);
  }
  find.oninput = render;
  find.onkeydown = (e) => { if (e.key === 'Enter') $('.st-row', list)?.click(); };
  $('.st-new', startEl).onclick = newShow;
  $('.st-browse', startEl).onclick = openShow;
  $('.st-import', startEl).onclick = () => $('#comp-import').click();
  render();
  (find.hidden ? $('.st-row', list) || $('.st-new', startEl) : find).focus();
}
function closeStart() {
  if (!startEl) return;
  startEl.remove(); startEl = null;
  for (const el of [$('.topbar'), $('#toolbar'), $('#dock')]) el.inert = false;
}
// while it is up, the editor's keys (Delete, space, F5, copy and paste…) don't reach the empty show under it
window.addEventListener('keydown', (e) => {
  if (!startEl || e.target.closest?.('dialog') || (e.target instanceof HTMLInputElement && startEl.contains(e.target))) return; // (its own find box, and a dialog over it, keep theirs)
  e.stopPropagation();
}, true);
const importIn = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/json,.json', hidden: true, id: 'comp-import' });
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

// ---- hot reload: restyle in place for .css; reload for anything else, or a restarted server ----
(function hotReload() {
  if (!window.EventSource) return;
  let boot = null, pending = false;
  const es = new EventSource('/api/livereload');
  es.addEventListener('hello', (e) => { const info = JSON.parse(e.data); if (boot && info.boot !== boot) reloadSoon('server restarted'); boot = info.boot; });
  es.addEventListener('change', (e) => { const { file } = JSON.parse(e.data); if (/\.css$/i.test(file)) swapCss(file); else reloadSoon(file); });
  function swapCss(file) {
    for (const link of $$('link[rel="stylesheet"]')) {
      const url = new URL(link.href, location.href);
      if (!url.pathname.endsWith('/' + file)) continue;
      url.searchParams.set('v', Date.now());
      const next = link.cloneNode();
      next.href = url.href;
      next.onload = () => { link.remove(); layoutActors(); dock.sync(); };
      next.onerror = () => next.remove();
      link.after(next);
    }
  }
  function reloadSoon(why) { // not in the middle of a show or an open light box
    if (pending) return;
    pending = true;
    console.log(`[live] ${why} changed — reloading`);
    const tryNow = () => {
      if ($('dialog[open]') || document.body.classList.contains('presenting')) return setTimeout(tryNow, 500);
      editorFlush(); store.flush(); location.reload();
    };
    tryNow();
  }
})();
addEventListener('pagehide', () => { editorFlush(); store.flush(); clearTimeout(saveT); writeShows(true); });

// ---- [action] autocomplete in the scene editor ----
const ACTION_KINDS = { cast: 'wait for this puppet', gesture: 'gesture', pose: 'pose · held', expression: 'expression', eyes: 'eyes', other: 'release pose', pause: 'silence · 0.5s', pause2: 'silence · seconds', gaze: 'eyes · look', gazeReset: 'eyes · glance freely', mouth: 'mouth frame · held', mouthAuto: 'mouth · back to lip sync', art: 'art · fades', stage: 'stage · move', stageFx: 'stage · effect', stageScale: 'stage · size', stageReset: 'everyone home', stageEvent: 'stage · event (whole stage)' };
function allActions() {
  const seen = new Set();
  return [
    ...comp.cast.map((c) => ({ name: 'after ' + c.name, kind: 'cast' })),
    ...ACTION.gestures.map((name) => ({ name, kind: 'gesture' })),
    ...ACTION.poses.map((name) => ({ name, kind: 'pose' })),
    { name: 'pause', kind: 'pause' }, { name: 'pause 1', kind: 'pause2' }, { name: 'pause 2', kind: 'pause2' },
    { name: 'release', kind: 'other' },
    ...ACTION.expressions.map((name) => ({ name, kind: 'expression' })),
    ...ACTION.eyes.map((name) => ({ name, kind: 'eyes' })),
    ...ACTION.gaze.map((name) => ({ name, kind: name === 'lookCenter' ? 'gazeReset' : 'gaze' })),
    ...ACTION.mouths.map((name) => ({ name, kind: name === 'mouthAuto' ? 'mouthAuto' : 'mouth' })),
    ...['move', 'poof', 'fade', 'teleport'].flatMap((v) => STAGE_SPOTS.map((p) => ({ name: `${v} ${p}`, kind: v === 'move' ? 'stage' : 'stageFx' }))),
    { name: 'vanish', kind: 'stageFx' }, { name: 'appear', kind: 'stageFx' }, { name: 'beamOut', kind: 'stageFx' }, { name: 'beamIn', kind: 'stageFx' },
    ...STAGE_SPOTS.map((p) => ({ name: 'beamIn ' + p, kind: 'stageFx' })),
    ...STAGE_SPOTS.map((p) => ({ name: 'appear ' + p, kind: 'stageFx' })),
    ...['0.5', '0.75', '1', '1.5', '2'].map((n) => ({ name: 'scale ' + n, kind: 'stageScale' })),
    { name: 'grow', kind: 'stageScale' }, { name: 'shrink', kind: 'stageScale' },
    { name: 'resetScene', kind: 'stageReset' },
    { name: 'shake', kind: 'stageEvent' }, { name: 'shake 2', kind: 'stageEvent' }, { name: 'lightning', kind: 'stageEvent' }, { name: 'flash', kind: 'stageEvent' }, { name: 'zoomPunch', kind: 'stageEvent' },
    ...artNames().flatMap((n) => [{ name: 'show ' + n, kind: 'art' }, { name: 'hide ' + n, kind: 'art' }]),
  ].filter((a) => !seen.has(a.name.toLowerCase()) && seen.add(a.name.toLowerCase()));
}
function attachAutocomplete(ta, io) {
  const menu = document.createElement('ul');
  menu.className = 'ac-menu';
  menu.setAttribute('role', 'listbox');
  menu.hidden = true;
  document.body.appendChild(menu);
  menu.addEventListener('mousedown', (e) => e.preventDefault());
  let items = [], active = 0, start = -1, matchLen = 0, lastMouse = { x: -1, y: -1 };
  const close = () => { menu.hidden = true; items = []; start = -1; };
  function render() {
    menu.innerHTML = '';
    items.forEach((a, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.className = (i === active ? 'active ' : '') + 'k-' + ACTION.kindOf(a.name.split(' ')[0]);
      li.innerHTML = '<span class="ac-name"></span><span class="ac-kind"></span>';
      li.firstChild.textContent = `[${a.name}]`;
      li.lastChild.textContent = ACTION_KINDS[a.kind];
      li.onmousemove = (e) => { if (e.screenX === lastMouse.x && e.screenY === lastMouse.y) return; lastMouse = { x: e.screenX, y: e.screenY }; if (active !== i) setActive(i, false); };
      li.onclick = () => accept(i);
      menu.appendChild(li);
    });
    menu.children[active]?.scrollIntoView({ block: 'nearest' });
  }
  function setActive(i, scroll = true) {
    active = i;
    [...menu.children].forEach((c, k) => c.classList.toggle('active', k === i));
    if (scroll) menu.children[i]?.scrollIntoView({ block: 'nearest' });
  }
  function update() {
    const before = io.before();
    const m = before?.match(/\[([A-Za-z]*(?: [\w.-]*)?)$/);
    if (!m) return close();
    const q = m[1].toLowerCase();
    const all = allActions();
    const next = [...all.filter((a) => a.name.toLowerCase().startsWith(q)), ...all.filter((a) => !a.name.toLowerCase().startsWith(q) && a.name.toLowerCase().includes(q))];
    if (!next.length) return close();
    const newStart = before.length - m[0].length;
    if (newStart !== start || next.length !== items.length) active = 0;
    start = newStart; matchLen = m[0].length; items = next;
    active = Math.min(active, items.length - 1);
    render();
    const { x, y, h } = io.caretXY();
    menu.hidden = false;
    const w = menu.offsetWidth, mh = menu.offsetHeight;
    menu.style.left = Math.max(4, Math.min(x, innerWidth - w - 8)) + 'px';
    menu.style.top = (y + h + mh + 8 > innerHeight ? y - mh - 4 : y + h + 2) + 'px';
  }
  function accept(i = active) {
    const a = items[i];
    if (!a) return;
    const after = (io.after().match(/^[\w.-]*\]\s?/) || [''])[0];
    const len = matchLen;
    close();
    io.replaceBefore(len, `[${a.name}] `, after.length);
    ta.focus();
  }
  ta.addEventListener('input', update);
  ta.addEventListener('click', update);
  ta.addEventListener('keyup', (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) update(); });
  ta.addEventListener('blur', close);
  ta.addEventListener('keydown', (e) => {
    if (e.key === ' ' && e.ctrlKey) { e.preventDefault(); io.insert('['); return update(); }
    if (menu.hidden) return;
    if (e.key === 'Escape') e.stopPropagation();
    if (e.key === 'ArrowDown') setActive((active + 1) % items.length);
    else if (e.key === 'ArrowUp') setActive((active - 1 + items.length) % items.length);
    else if (e.key === 'Enter' || e.key === 'Tab') accept();
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
  }, true);
  addEventListener('resize', close);
  ta.closest('.editor-wrap')?.addEventListener('scroll', () => { if (!menu.hidden) update(); });
  return () => { close(); menu.remove(); removeEventListener('resize', close); };
}

// ============================================ start ============================================
dock = initDock({
  root: $('#dock'), saved: settings.layout, save: (l) => remember('layout', l), menuAt,
  locked: () => document.body.classList.contains('presenting'),
  changed: () => { layoutActors(); drawArtSel(); }, // the stage may have a new size: puppets and the art selection follow it
});
$('#dock').classList.add('ready');
$('#btn-layout').onclick = (e) => dock.menu(e.currentTarget);
/**
 * A light box to choose an asset from: a find box, then the sections' rows; clicking one runs its pick and closes it.
 * sections: [{ title, items: [{ thumb (text or an element), name, meta, pick }], empty }]; extra: [{ label, run }] buttons by Cancel (they close it too).
 */
function pickAsset({ title, sections, extra = [] }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'lightbox pick-dlg';
  dlg.innerHTML = `<h2></h2><input class="pk-find" type="search" placeholder="Find…" spellcheck="false" autocomplete="off"><div class="pk-list"></div>
    <div class="row lb-buttons"><span class="pk-extra"></span><span class="spacer"></span><button type="button" class="pk-cancel">Cancel</button></div>`;
  $('h2', dlg).textContent = title;
  const list = $('.pk-list', dlg), find = $('.pk-find', dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  for (const sec of sections) {
    if (sections.length > 1) list.appendChild(Object.assign(document.createElement('h3'), { className: 'pk-sec', textContent: sec.title }));
    if (!sec.items.length) list.appendChild(Object.assign(document.createElement('p'), { className: 'hint pk-empty', textContent: sec.empty || 'Nothing here yet.' }));
    for (const it of sec.items) {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'pk-row' });
      b.innerHTML = '<span class="asset-thumb"></span><span class="pk-nm"><b></b><small></small></span>';
      const th = $('.asset-thumb', b);
      if (typeof it.thumb === 'string') th.textContent = it.thumb; else if (it.thumb) th.appendChild(it.thumb);
      $('b', b).textContent = it.name;
      $('small', b).textContent = it.meta || '';
      b.dataset.q = `${it.name} ${it.meta || ''}`.toLowerCase();
      b.onclick = () => { close(); it.pick(); };
      list.appendChild(b);
    }
  }
  for (const x of extra) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: x.label });
    b.onclick = () => { close(); x.run(); };
    $('.pk-extra', dlg).appendChild(b);
  }
  find.hidden = $$('.pk-row', list).length < 7;
  find.oninput = () => { const q = find.value.trim().toLowerCase(); for (const r of $$('.pk-row', list)) r.hidden = !!q && !r.dataset.q.includes(q); };
  find.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $$('.pk-row', list).find((r) => !r.hidden)?.click(); } };
  $('.pk-cancel', dlg).onclick = close;
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
  document.body.appendChild(dlg);
  dlg.showModal();
  (find.hidden ? $('.pk-row', list) || $('.pk-cancel', dlg) : find).focus();
}
/** Insert › Puppet…: one of the cast into this scene, or a new puppet into the cast (and this scene). */
function insertPuppet() {
  pickAsset({
    title: 'Insert a puppet',
    sections: [
      { title: 'In this show', empty: 'No puppets in this show yet: pick one below.', items: comp.cast.map((c) => ({ thumb: puppetThumb(c), name: c.name, meta: KIND_BLURB(c) + (laneOf(scene, c.id) ? ' · in this scene' : ''), pick: () => addPuppetToScene(c.id) })) },
      { title: 'A new puppet', items: Object.entries(PUPPET_KINDS).filter(([, k]) => k.svg || k.url).map(([id, k]) => ({ thumb: kindThumb(k), name: k.label, meta: k.about, pick: () => addPuppet(id) })) },
    ],
    extra: [{ label: 'Import a puppet…', run: () => puppetIn.click() }],
  });
}
/** Insert › Art…: a drawing, photo or video from the art library into this scene. */
function insertArt() {
  pickAsset({
    title: 'Insert art',
    sections: [{ title: 'Art', empty: 'No art yet: upload a drawing, a photo or a video.', items: artFiles.map((f) => ({
      thumb: f.kind === 'video' ? Object.assign(document.createElement('video'), { src: f.url + '#t=0.1', muted: true, playsInline: true, preload: 'metadata' }) : Object.assign(document.createElement('img'), { src: f.url, alt: '' }),
      name: f.name, meta: `${(f.file.match(/\.(\w+)$/)?.[1] || '').toUpperCase()}${f.w && f.h ? ` · ${Math.round(f.w)}×${Math.round(f.h)}` : ''}`,
      pick: () => addArt(f.file),
    })) }],
    extra: [{ label: 'Upload art…', run: () => $('#art-file').click() }],
  });
}
/** Insert › Audio…: a sound from the library, as a track that starts at this scene. */
function insertAudio() {
  pickAsset({
    title: 'Insert audio',
    sections: [{ title: 'Audio', empty: 'No sounds yet. Upload music or sound effects (MP3, WAV, OGG, M4A).', items: soundFiles.map((f) => ({
      thumb: '♪', name: f.name, meta: `${Math.max(1, Math.round(f.bytes / 1024))} KB · a track from this scene on`, pick: () => addTrack(f),
    })) }],
    extra: [{ label: 'Upload sound…', run: () => $('#audio-file-in').click() }],
  });
}
const chartItems = () => CHART_TYPES.map(([k, label]) => ({ label, run: () => addMade('chart', k) }));
const shapeItems = () => SHAPES.map(([k, label]) => ({ label, run: () => addMade('shape', k) }));
/** Runs fn when a scene is selected (everything inserted goes into it); else says so. */
const inScene = (fn) => (...a) => (scene ? fn(...a) : toast('Select a scene first.'));
$('#btn-insert-menu').onclick = inScene((e) => menuAt(e.currentTarget, [
  { label: 'Puppet…', icon: 'puppet', run: insertPuppet },
  { label: 'Art…', icon: 'art', run: insertArt },
  { label: 'Audio…', icon: 'audio', run: insertAudio },
  null,
  { label: 'Text', icon: 'text', run: () => addMade('text') },
  { label: 'Chart', icon: 'chart', sub: chartItems() },
  { label: 'Shape', icon: 'shape', sub: shapeItems() },
]));
// ---- the toolbar: its icons, the tools, insert ----
for (const b of $$('#toolbar [data-icon]')) b.innerHTML = MENU_ICONS[b.dataset.icon] || '';
$('#tool-select').onclick = () => { penTool(false); setHand(false); setDirect(false); };
$('#tool-direct').onclick = () => setDirect(true);
$('#tool-hand').onclick = () => setHand(!document.body.classList.contains('hand-on'));
$('#tb-text').onclick = inScene(() => addMade('text'));
$('#tb-shape').onclick = inScene((e) => menuAt(e.currentTarget, shapeItems()));
$('#tb-chart').onclick = inScene((e) => menuAt(e.currentTarget, chartItems()));
$('#tb-puppet').onclick = inScene(insertPuppet);
$('#tb-art').onclick = inScene(insertArt);
$('#tb-audio').onclick = inScene(insertAudio);
compName.value = comp.name;
document.title = startAtLoad ? 'PuppetMaster' : `${comp.name} – PuppetMaster`;
renderShowPath();
syncActors();
layoutActors();
for (const a of actors.values()) a.goHome();
selectScene(comp.scenes.find((s) => s.id === settings.scene) || comp.scenes[0] || null);
resetHistory(); // (the show open at load: its first change can be undone too)

saveStatus.textContent = showsUnloaded ? 'Your shows didn\'t load from the server: reload the page (nothing here is saved)' : store.online ? 'All changes saved' : 'Server offline: saving in this browser';
if (startAtLoad) showStart();
loadArt().then(convertAllBackgrounds);
loadSounds();
loadElevenVoices();
window.theatre = { lanesFromText, clipsFromScripts, playScene, tl, valueAt, valuesAt, layerOf, setProp, sampleKeys, cleanAnim, get scene() { return scene; }, selectScene, get comp() { return comp; }, actors, run, present, stopAll, resetStage, audio,
  get compositions() { return compositions; }, openComposition, showPath: (c) => showPaths.get(c), showSavedNow: (c) => showSaved.get(c) === showKey(c) };

// (var: showArt can run before this end of the file has been read)
// ---- stage looks: effects over the whole stage, a scene's own (scene.stageFx = { prop: value }; a look is on while it has a value there) ----
// They are drawn in a layer over the puppets and art (#stage-fx): grain, vignette, scanlines and rays as overlays, and the colour changes as
// a backdrop filter of what is behind it. They aren't keyframed: a scene has its look, and the next scene can have another.
var SPROPS = {
  filmGrain: { g: 'film', label: 'Grain', dflt: 45, lim: [0, 100], help: 'Flickering film grain' },
  filmVignette: { g: 'film', label: 'Vignette', dflt: 55, lim: [0, 100], help: 'How dark the corners go' },
  filmFlicker: { g: 'film', label: 'Flicker', dflt: 30, lim: [0, 100], help: 'An old projector\'s unsteady light' },
  filmTone: { g: 'film', label: 'Old tint', dflt: 25, lim: [0, 100], help: 'A warm, faded old-film colour' },
  tvLines: { g: 'tv', label: 'Scanlines', dflt: 50, lim: [0, 100], help: 'The dark lines across an old screen' },
  tvCurve: { g: 'tv', label: 'Rounded screen', dflt: 50, lim: [0, 100], help: 'Rounded corners and a darker edge, like a curved glass tube' },
  tvRoll: { g: 'tv', label: 'Rolling bar', dflt: 40, lim: [0, 100], help: 'A faint bright band rolling down the screen' },
  tvGlow: { g: 'tv', label: 'Glow', dflt: 30, lim: [0, 100], help: 'Punchier, glowing colours' },
  rays: { g: 'rays', label: 'Strength', dflt: 55, lim: [0, 100], help: 'How bright the rays are' },
  raysX: { g: 'rays', label: 'From X', dflt: 18, lim: [-50, 150], help: 'Where the light comes from, across the stage (it can be off the edge)' },
  raysY: { g: 'rays', label: 'From Y', dflt: -10, lim: [-50, 150], help: 'Where the light comes from, down the stage (negative is above it)' },
  raysCount: { g: 'rays', label: 'Rays', dflt: 14, lim: [3, 40], unit: '', help: 'How many rays there are' },
  raysSway: { g: 'rays', label: 'Sway', dflt: 40, lim: [0, 100], help: 'How much the rays slowly swing' },
  raysColor: { g: 'rays', label: 'Colour', type: 'color', dflt: '#fff2c8', help: 'The colour of the light' },
  rain: { g: 'rain', label: 'Amount', dflt: 55, lim: [0, 100], help: 'How hard it rains: a drizzle to a downpour' },
  rainWind: { g: 'rain', label: 'Wind', dflt: 12, lim: [-60, 60], unit: '°', help: 'How slanted the rain falls: negative blows it to the left' },
  rainSpeed: { g: 'rain', label: 'Speed', dflt: 60, lim: [10, 100], help: 'How fast the drops fall' },
  rainColor: { g: 'rain', label: 'Colour', type: 'color', dflt: '#b4cde8', help: 'The colour of the drops' },
  snow: { g: 'snow', label: 'Amount', dflt: 50, lim: [0, 100], help: 'How thick the snow is: a few flakes to a blizzard' },
  snowSize: { g: 'snow', label: 'Flake size', dflt: 40, lim: [5, 100], help: 'How big the flakes are' },
  snowWind: { g: 'snow', label: 'Wind', dflt: 15, lim: [-100, 100], help: 'How much the flakes blow sideways: negative to the left' },
  snowColor: { g: 'snow', label: 'Colour', type: 'color', dflt: '#ffffff', help: 'The colour of the flakes' },
  leaves: { g: 'leaves', label: 'Amount', dflt: 35, lim: [0, 100], help: 'How many leaves are falling' },
  leavesSize: { g: 'leaves', label: 'Size', dflt: 50, lim: [5, 100], help: 'How big the leaves are' },
  leavesWind: { g: 'leaves', label: 'Wind', dflt: 30, lim: [-100, 100], help: 'How much they blow sideways: negative to the left' },
  leavesColor: { g: 'leaves', label: 'Colour', type: 'color', dflt: '#d9792b', help: 'Their colour (each leaf is a little different): orange for autumn, pink for blossom, green for spring' },
  confetti: { g: 'confetti', label: 'Amount', dflt: 55, lim: [0, 100], help: 'How much confetti is falling' },
  confettiSize: { g: 'confetti', label: 'Size', dflt: 45, lim: [5, 100], help: 'How big the pieces are' },
  confettiSpeed: { g: 'confetti', label: 'Speed', dflt: 50, lim: [5, 100], help: 'How fast it falls' },
  fog: { g: 'fog', label: 'Density', dflt: 55, lim: [0, 100], help: 'How thick the fog is' },
  fogHeight: { g: 'fog', label: 'Height', dflt: 55, lim: [10, 100], help: 'How high it rises: low for mist on the ground, 100 to fill the stage' },
  fogSpeed: { g: 'fog', label: 'Drift', dflt: 35, lim: [0, 100], help: 'How fast it drifts across' },
  fogColor: { g: 'fog', label: 'Colour', type: 'color', dflt: '#e6ebf0', help: 'The fog\'s colour: white, grey, or green for a swamp' },
  water: { g: 'water', label: 'Tint', dflt: 60, lim: [0, 100], help: 'How deep under the water it looks' },
  waterLight: { g: 'water', label: 'Light patterns', dflt: 55, lim: [0, 100], help: 'The rippling light from the surface (caustics)' },
  waterBubbles: { g: 'water', label: 'Bubbles', dflt: 35, lim: [0, 100], help: 'How many bubbles rise' },
  waterColor: { g: 'water', label: 'Colour', type: 'color', dflt: '#1d8fb0', help: 'The water\'s colour' },
  todHour: { g: 'tod', label: 'Hour', dflt: 19, lim: [0, 24], step: 0.25, unit: 'h', help: 'The time of day the light says: about 6 is dawn, 12 noon (no change), 18.5 sunset, 22 to 4 night' },
  todAmount: { g: 'tod', label: 'Strength', dflt: 80, lim: [0, 100], help: 'How strongly the light is changed' },
  letterbox: { g: 'letterbox', label: 'Bars', dflt: 12, lim: [0, 40], help: 'How tall each bar is, as a percent of the stage\'s height: 12 is a wide cinema screen' },
  letterboxColor: { g: 'letterbox', label: 'Colour', type: 'color', dflt: '#000000', help: 'The bars\' colour' },
  bokeh: { g: 'bokeh', label: 'Amount', dflt: 45, lim: [0, 100], help: 'How many out-of-focus lights float in front' },
  bokehSize: { g: 'bokeh', label: 'Size', dflt: 50, lim: [5, 100], help: 'How big the circles of light are' },
  bokehDrift: { g: 'bokeh', label: 'Drift', dflt: 30, lim: [0, 100], help: 'How fast they float about' },
  bokehColor: { g: 'bokeh', label: 'Colour', type: 'color', dflt: '#ffd9a0', help: 'The colour of the lights: warm for fairy lights, cool for a city at night' },
  flare: { g: 'flare', label: 'Strength', dflt: 60, lim: [0, 100], help: 'How bright the flare is' },
  flareX: { g: 'flare', label: 'From X', dflt: 80, lim: [-50, 150], help: 'Where the light is, across the stage' },
  flareY: { g: 'flare', label: 'From Y', dflt: 16, lim: [-50, 150], help: 'Where the light is, down the stage' },
  flareColor: { g: 'flare', label: 'Colour', type: 'color', dflt: '#ffdca0', help: 'The colour of the light' },
  dream: { g: 'dream', label: 'Soft focus', dflt: 55, lim: [0, 100], help: 'How soft and glowing the picture is' },
  dreamEdge: { g: 'dream', label: 'Hazy edge', dflt: 60, lim: [0, 100], help: 'How far a hazy glow comes in from the edges' },
  dreamColor: { g: 'dream', label: 'Colour', type: 'color', dflt: '#fff0f8', help: 'The colour of the haze' },
};
var STAGE_FX_GROUPS = [['film', 'Film look'], ['tv', 'Old TV'], ['rays', 'Light rays'], ['rain', 'Rain'], ['snow', 'Snow'], ['leaves', 'Falling leaves'], ['confetti', 'Confetti'],
  ['fog', 'Fog'], ['water', 'Underwater'], ['tod', 'Time of day'], ['letterbox', 'Letterbox'], ['bokeh', 'Bokeh lights'], ['flare', 'Lens flare'], ['dream', 'Dream']];
var STAGE_FX_HELP = { film: 'Grain, flicker, a vignette and a faded tint, like old film', tv: 'Scanlines, a rounded glass screen and a rolling bar, like an old television', rays: 'Beams of light spilling across the stage from a window or a lamp',
  rain: 'Slanting rain streaking down, and the light a little greyer', snow: 'Snowflakes drifting down and swaying', leaves: 'Leaves or petals tumbling down on the wind',
  confetti: 'Coloured confetti fluttering down: a party, a win', fog: 'Fog drifting across, thickest near the ground', water: 'A blue-green tint, rippling light and rising bubbles',
  tod: 'The light of an hour of the day: dawn, golden afternoon, sunset or night', letterbox: 'Black bars top and bottom, like a wide cinema screen',
  bokeh: 'Soft circles of out-of-focus light floating in front', flare: 'A camera lens catching a bright light: a glow, a streak and rings', dream: 'Soft focus and a hazy glow round the edges: a dream or a memory' };
/** A canvas over the stage, w × h px, redrawn about 60 times a second by draw(ctx, seconds) while it is on the page. */
function particleLayer(host, w, h, draw, css = '') {
  const dpr = Math.min(2, devicePixelRatio || 1), cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w * dpr)); cv.height = Math.max(1, Math.round(h * dpr));
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;' + css;
  host.appendChild(cv);
  const ctx = cv.getContext('2d');
  animate(cv, (now) => { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h); draw(ctx, now / 1000); });
  return cv;
}
const wrapTo = (v, m) => ((v % m) + m) % m;
/** A colour lighter (f > 0) or darker (f < 0) by f, as rgb(). */
const shadeHex = (c, f) => `rgb(${hex2(c).map((v) => Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f))).join(', ')})`;
/** A seamless tile (as a data URL) of soft noise in colour c, for fog (soft) or caustics (bright ridges). */
var noiseTiles = new Map();
function noiseTile(kind, c, W, H) {
  const id = `${kind}|${c}|${W}|${H}`;
  if (!noiseTiles.has(id)) { if (noiseTiles.size > 60) noiseTiles.clear(); noiseTiles.set(id, makeNoiseTile(kind, c, W, H)); }
  return noiseTiles.get(id);
}
function makeNoiseTile(kind, c, W, H) {
  const [r, g, b] = hex2(c).map((v) => (v / 255).toFixed(3));
  const f = kind === 'fog' ? `<feTurbulence type="fractalNoise" baseFrequency="${(4 / W).toFixed(4)} ${(5 / H).toFixed(4)}" numOctaves="4" stitchTiles="stitch" seed="3"/><feColorMatrix type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  1.9 0 0 0 -0.6"/>`
    : `<feTurbulence type="turbulence" baseFrequency="${(6 / W).toFixed(4)}" numOctaves="2" stitchTiles="stitch" seed="8"/><feColorMatrix type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  -4 0 0 0 1.1"/>`;
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><filter id="f" x="0" y="0" width="100%" height="100%">${f}</filter><rect width="100%" height="100%" filter="url(#f)"/></svg>`)}")`;
}
/** The weather, lights and grades among a scene's looks (stageFxInto draws the rest): into host, a layer over a w × h stage. Adds backdrop filters to filters. */
function stageFxMore(host, fx, w, h, layer, filters, on) {
  const v = (k) => sval(fx, k) / 100, k = w / 1000, col = (key) => colour(fx[key], SPROPS[key].dflt);
  const rnd = (n, salt, make) => { const r = seeded(salt); return Array.from({ length: n }, () => make(r)); };
  if (on('tod')) { // the light of an hour: warm near dawn and sunset, dark blue at night, none at midday
    const hr = sval(fx, 'todHour'), a = v('todAmount'), dist = (x) => Math.min(Math.abs(hr - x), 24 - Math.abs(hr - x));
    const night = Math.max(0, Math.min(1, (6 - dist(0)) / 3)), gold = Math.max(Math.exp(-(((hr - 6.5) / 1.6) ** 2)), Math.exp(-(((hr - 18.3) / 1.8) ** 2))) * (1 - night);
    if (night + gold > 0.01) {
      filters.push(`brightness(${(1 - 0.45 * night * a + 0.04 * gold * a).toFixed(3)}) saturate(${(1 - 0.45 * night * a + 0.2 * gold * a).toFixed(3)})`);
      if (night > 0.01) layer(`background: #1b2f78; mix-blend-mode: multiply; opacity: ${(0.55 * night * a).toFixed(3)}`);
      if (gold > 0.01) layer(`background: linear-gradient(to bottom, #ff6a3d, #ffb14a 55%, #ffd9a0); mix-blend-mode: soft-light; opacity: ${(0.85 * gold * a).toFixed(3)}`);
      if (night > 0.2) layer(`background: radial-gradient(ellipse at center, transparent 50%, rgba(5, 10, 30, ${(0.55 * night * a).toFixed(3)}) 100%)`);
    }
  }
  if (on('water')) {
    const c = col('waterColor');
    if (v('water') > 0) {
      filters.push(`saturate(${(1 - 0.25 * v('water')).toFixed(3)})`);
      layer(`background: ${c}; mix-blend-mode: color; opacity: ${(0.32 * v('water')).toFixed(3)}`);
      layer(`background: linear-gradient(to bottom, transparent 20%, ${c}); mix-blend-mode: multiply; opacity: ${(0.4 * v('water')).toFixed(3)}`);
    }
    if (v('waterLight') > 0) for (const [i, sc, dur] of [[0, 1, 14], [1, 1.6, 21]]) {
      const tw = Math.round(420 * k * sc), th = Math.round(300 * k * sc);
      layer(`background: ${noiseTile('caustic', '#e9fbff', tw, th)} 0 0 / ${tw}px ${th}px; mix-blend-mode: soft-light; opacity: ${(0.9 * v('waterLight')).toFixed(3)};
        -webkit-mask-image: linear-gradient(to bottom, #000, transparent 85%); mask-image: linear-gradient(to bottom, #000, transparent 85%);
        --dx: ${i ? -tw : tw}px; --dy: ${i ? th : -th}px; animation: stagefx-drift ${dur}s linear infinite`);
    }
    if (v('waterBubbles') > 0) {
      const bs = rnd(Math.round(4 + 40 * v('waterBubbles')), 'bubbles', (r) => ({ x: r(), y: r(), sp: 0.5 + r(), s: 0.5 + r() * 1.6, ph: r() * 6.3 }));
      particleLayer(host, w, h, (ctx, t) => {
        ctx.strokeStyle = 'rgba(235, 252, 255, .75)'; ctx.fillStyle = 'rgba(235, 252, 255, .18)'; ctx.lineWidth = Math.max(0.6, 1.1 * k);
        for (const b of bs) {
          const R = b.s * 4 * k, y = h + R - wrapTo(b.y * (h + 2 * R) + t * b.sp * 70 * k, h + 2 * R), x = b.x * w + Math.sin(t * 2.2 + b.ph) * 6 * k;
          ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      });
    }
  }
  if (on('fog') && v('fog') > 0) {
    const top = 100 - sval(fx, 'fogHeight'), c = col('fogColor'), mask = `linear-gradient(to bottom, transparent ${Math.max(0, top - 10)}%, #000 ${Math.min(100, top + 35)}%)`;
    for (const [i, sc, sp] of [[0, 1, 1], [1, 1.7, 0.6]]) {
      const tw = Math.round(900 * k * sc), th = Math.round(360 * k * sc), pxs = Math.max(1, sval(fx, 'fogSpeed')) * 0.6 * k * sp;
      layer(`background: ${noiseTile('fog', c, tw, th)} 0 ${i ? 20 : 0}% / ${tw}px ${th}px repeat; opacity: ${(0.95 * v('fog') * (i ? 0.7 : 1)).toFixed(3)};
        -webkit-mask-image: ${mask}; mask-image: ${mask}; --dx: ${i ? tw : -tw}px; --dy: 0px; animation: stagefx-drift ${(tw / pxs).toFixed(1)}s linear infinite`);
    }
    layer(`background: linear-gradient(to bottom, transparent ${top}%, ${c}); opacity: ${(0.45 * v('fog')).toFixed(3)}`);
  }
  if (on('rain') && v('rain') > 0) {
    filters.push(`brightness(${(1 - 0.12 * v('rain')).toFixed(3)}) saturate(${(1 - 0.25 * v('rain')).toFixed(3)})`);
    const drops = rnd(Math.round(30 + 420 * v('rain')), 'rain', (r) => ({ x: r(), y: r(), sp: 0.75 + r() * 0.5, len: 0.6 + r() * 0.8, a: 0.25 + r() * 0.5 }));
    const tan = Math.tan((sval(fx, 'rainWind') * Math.PI) / 180), speed = (450 + 14 * sval(fx, 'rainSpeed')) * k, c = col('rainColor'), span = h * Math.abs(tan) + 40 * k;
    particleLayer(host, w, h, (ctx, t) => {
      ctx.strokeStyle = c; ctx.lineWidth = Math.max(0.6, 1.3 * k); ctx.lineCap = 'round';
      for (const d of drops) {
        const L = d.len * 26 * k, dist = d.sp * speed * t, y = wrapTo(d.y * (h + L) + dist, h + L), x = wrapTo(d.x * (w + span) + dist * tan, w + span) - span / 2;
        const len = Math.hypot(1, tan);
        ctx.globalAlpha = d.a; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - (tan / len) * L, y - L / len); ctx.stroke();
      }
    });
  }
  if (on('snow') && v('snow') > 0) {
    const flakes = rnd(Math.round(20 + 300 * v('snow')), 'snow', (r) => ({ x: r(), y: r(), z: 0.4 + r() * 0.9, ph: r() * 6.3, sw: 0.6 + r() * 0.9 }));
    const size = sval(fx, 'snowSize') / 40, wind = sval(fx, 'snowWind'), c = col('snowColor');
    particleLayer(host, w, h, (ctx, t) => {
      ctx.fillStyle = c;
      for (const f of flakes) {
        const R = Math.max(0.6, f.z * 2.2 * size * k), y = wrapTo(f.y * (h + 4 * R) + t * f.z * 55 * k, h + 4 * R) - 2 * R;
        const x = wrapTo(f.x * (w + 40 * k) + t * wind * 0.8 * f.z * k + Math.sin(t * f.sw + f.ph) * 14 * k, w + 40 * k) - 20 * k;
        ctx.globalAlpha = 0.55 + 0.4 * (f.z - 0.4); ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
      }
    });
  }
  if (on('leaves') && v('leaves') > 0) {
    const base = col('leavesColor'), cs = [base, shadeHex(base, 0.25), shadeHex(base, -0.25), shadeHex(base, 0.1), shadeHex(base, -0.4)];
    const ls = rnd(Math.round(4 + 46 * v('leaves')), 'leaves', (r) => ({ x: r(), y: r(), z: 0.5 + r() * 0.8, ph: r() * 6.3, sw: 0.5 + r() * 0.7, spin: (r() * 2 - 1) * 2.2, fl: 1 + r() * 2.5, c: (r() * cs.length) | 0 }));
    const size = sval(fx, 'leavesSize') / 50, wind = sval(fx, 'leavesWind');
    particleLayer(host, w, h, (ctx, t) => {
      for (const l of ls) {
        const L = 9 * l.z * size * k, y = wrapTo(l.y * (h + 6 * L) + t * l.z * 70 * k, h + 6 * L) - 3 * L;
        const x = wrapTo(l.x * (w + 80 * k) + t * wind * 1.1 * l.z * k + Math.sin(t * l.sw + l.ph) * 40 * k, w + 80 * k) - 40 * k;
        ctx.save(); ctx.translate(x, y); ctx.rotate(l.ph + t * l.spin); ctx.scale(Math.cos(t * l.fl + l.ph), 1);
        ctx.fillStyle = cs[l.c]; ctx.beginPath(); ctx.moveTo(0, -L); ctx.quadraticCurveTo(L * 0.75, 0, 0, L); ctx.quadraticCurveTo(-L * 0.75, 0, 0, -L); ctx.fill();
        ctx.strokeStyle = 'rgba(0, 0, 0, .25)'; ctx.lineWidth = Math.max(0.5, 0.08 * L); ctx.beginPath(); ctx.moveTo(0, -L * 0.85); ctx.lineTo(0, L * 1.15); ctx.stroke();
        ctx.restore();
      }
    });
  }
  if (on('confetti') && v('confetti') > 0) {
    const pal = ['#ff4f6d', '#ffc93c', '#3cc8ff', '#7d5cff', '#3ddc84', '#ff8a3d', '#ffffff'];
    const ps = rnd(Math.round(15 + 220 * v('confetti')), 'confetti', (r) => ({ x: r(), y: r(), z: 0.6 + r() * 0.7, ph: r() * 6.3, sw: 1 + r() * 2, spin: (r() * 2 - 1) * 4, fl: 3 + r() * 6, c: pal[(r() * pal.length) | 0] }));
    const size = sval(fx, 'confettiSize') / 45, speed = (40 + 2.4 * sval(fx, 'confettiSpeed')) * k;
    particleLayer(host, w, h, (ctx, t) => {
      for (const p of ps) {
        const s = 5 * p.z * size * k, y = wrapTo(p.y * (h + 8 * s) + t * p.z * speed, h + 8 * s) - 4 * s, x = wrapTo(p.x * w + Math.sin(t * p.sw + p.ph) * 18 * k, w);
        ctx.save(); ctx.translate(x, y); ctx.rotate(p.ph + t * p.spin); ctx.scale(1, Math.cos(t * p.fl + p.ph));
        ctx.fillStyle = p.c; ctx.fillRect(-s * 0.6, -s, s * 1.2, s * 2); ctx.restore();
      }
    });
  }
  if (on('bokeh') && v('bokeh') > 0) {
    const c = hex2(col('bokehColor')), bs = rnd(Math.round(4 + 36 * v('bokeh')), 'bokeh', (r) => ({ x: r(), y: r(), r: 0.5 + r(), ph: r() * 6.3, vx: r() * 2 - 1, vy: r() * 2 - 1, tint: r() * 0.35 }));
    const size = sval(fx, 'bokehSize') / 50, drift = sval(fx, 'bokehDrift') * 0.5 * k;
    particleLayer(host, w, h, (ctx, t) => {
      for (const b of bs) {
        const R = b.r * 38 * size * k, x = wrapTo(b.x * (w + 2 * R) + t * drift * b.vx, w + 2 * R) - R, y = wrapTo(b.y * (h + 2 * R) + t * drift * b.vy * 0.6, h + 2 * R) - R;
        const a = 0.18 + 0.22 * (0.5 + 0.5 * Math.sin(t * 0.8 + b.ph)), [rr, gg, bb] = c.map((q, i) => Math.round(q + (255 - q) * b.tint * (i === 2 ? 1 : 0.4)));
        const g = ctx.createRadialGradient(x, y, 0, x, y, R);
        g.addColorStop(0, `rgba(${rr}, ${gg}, ${bb}, ${(a * 0.7).toFixed(3)})`); g.addColorStop(0.82, `rgba(${rr}, ${gg}, ${bb}, ${a.toFixed(3)})`); g.addColorStop(0.92, `rgba(${rr}, ${gg}, ${bb}, ${(a * 1.25).toFixed(3)})`); g.addColorStop(1, `rgba(${rr}, ${gg}, ${bb}, 0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
      }
    }, 'mix-blend-mode: screen; filter: blur(' + (1.5 * k).toFixed(1) + 'px)');
  }
  if (on('flare') && v('flare') > 0) {
    const fx0 = (sval(fx, 'flareX') / 100) * w, fy0 = (sval(fx, 'flareY') / 100) * h, c = col('flareColor'), a = v('flare');
    const g = layer(`mix-blend-mode: screen; opacity: ${a.toFixed(3)}; animation: stagefx-pulse 3.2s ease-in-out infinite alternate`);
    const blob = (x, y, d, bg) => { const e = document.createElement('div'); e.style.cssText = `position:absolute;left:${(x - d / 2).toFixed(1)}px;top:${(y - d / 2).toFixed(1)}px;width:${d.toFixed(1)}px;height:${d.toFixed(1)}px;border-radius:50%;background:${bg}`; g.appendChild(e); return e; };
    blob(fx0, fy0, 0.55 * w, `radial-gradient(circle, rgba(255,255,255,.95) 0, ${c} 7%, transparent 45%)`);
    const st = blob(fx0, fy0, 1.3 * w, `linear-gradient(90deg, transparent, ${c} 35%, #fff 50%, ${c} 65%, transparent)`);
    Object.assign(st.style, { height: (0.012 * w).toFixed(1) + 'px', top: (fy0 - 0.006 * w).toFixed(1) + 'px', borderRadius: '50%', opacity: '0.8' });
    const cx = w / 2, cy = h / 2;
    for (const [t2, d, ring, hue] of [[0.45, 0.05, false, c], [0.75, 0.11, true, '#9fd8ff'], [1.15, 0.04, false, '#b8ffcf'], [1.4, 0.16, true, c], [1.75, 0.07, false, '#ffb0e0']]) {
      const x = fx0 + (cx - fx0) * t2 * 1.6, y = fy0 + (cy - fy0) * t2 * 1.6;
      blob(x, y, d * w, ring ? `radial-gradient(circle, transparent 58%, ${hue} 68%, transparent 72%)` : `radial-gradient(circle, ${hue}, transparent 70%)`).style.opacity = '0.45';
    }
  }
  if (on('dream')) {
    const d = v('dream'), e = v('dreamEdge'), c = col('dreamColor');
    if (d > 0) {
      filters.push(`brightness(${(1 + 0.08 * d).toFixed(3)}) contrast(${(1 - 0.12 * d).toFixed(3)}) saturate(${(1 - 0.12 * d).toFixed(3)})`);
      const m = `radial-gradient(ellipse at center, transparent ${(60 - 45 * e).toFixed(0)}%, #000 ${(100 - 25 * e).toFixed(0)}%)`;
      layer(`backdrop-filter: blur(${(d * 9 * k).toFixed(1)}px); -webkit-backdrop-filter: blur(${(d * 9 * k).toFixed(1)}px); -webkit-mask-image: ${m}; mask-image: ${m}`);
    }
    if (e > 0) layer(`background: radial-gradient(ellipse at center, transparent ${(55 - 35 * e).toFixed(0)}%, ${c} 100%); mix-blend-mode: screen; opacity: ${(0.85 * e).toFixed(3)}`);
  }
  if (on('letterbox') && v('letterbox') > 0) { // (last: over everything)
    const c = col('letterboxColor'), bh = (v('letterbox') * 100).toFixed(2);
    layer(`inset: 0 0 auto 0; height: ${bh}%; background: ${c}`); layer(`inset: auto 0 0 0; height: ${bh}%; background: ${c}`);
  }
}
var stageFxProps = (g) => Object.keys(SPROPS).filter((k) => SPROPS[k].g === g);
var stageFxOn = (fx, g) => stageFxProps(g).some((k) => fx?.[k] !== undefined);
var sval = (fx, k) => fx?.[k] ?? SPROPS[k].dflt;
var grainTiles = null;
function makeGrainTiles() { // (a few tiles of noise, swapped and shifted each frame: far cheaper than drawing noise over the whole stage)
  return Array.from({ length: 4 }, () => {
    const N = 160, cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const c = cv.getContext('2d'), im = c.createImageData(N, N);
    for (let i = 0; i < N * N; i++) { const v = 128 + (Math.random() - 0.5) * 230; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
    c.putImageData(im, 0, 0);
    return `url(${cv.toDataURL()})`;
  });
}
/** Draw the stage looks fx into host (a layer over a stage w × h px). */
function stageFxInto(host, fx, w, h) {
  host.replaceChildren();
  host._k = {}; host._plain = true;
  const layer = (css) => {
    const d = document.createElement('div'); d.style.cssText = 'position:absolute;inset:0;pointer-events:none;' + css; host.appendChild(d);
    if (/animation:/.test(css)) d.style.animationDelay = `${-(performance.now() / 1000).toFixed(3)}s`; // (on the page's clock, so a redraw, as a keyframed setting changes, doesn't jump)
    return d;
  };
  // every layer a look draws is tagged with it (data-g, and its own opacity as _op), so applyLookTimes can fade each look by itself
  let cur = '';
  const tag = () => { for (const c of host.children) if (!c.dataset.g) { c.dataset.g = cur; c._op = c.style.opacity === '' ? 1 : +c.style.opacity; } };
  const on = (g) => { if (!stageFxOn(fx, g)) return false; tag(); cur = g; return true; };
  const v = (k) => sval(fx, k) / 100, filters = { list: [], push: (f) => filters.list.push([cur, f]) };
  if (on('film')) {
    if (v('filmTone') > 0) filters.push(`sepia(${(v('filmTone') * 0.8).toFixed(2)}) contrast(${(1 + 0.12 * v('filmTone')).toFixed(3)})`);
    if (v('filmVignette') > 0) layer(`background: radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${(0.85 * v('filmVignette')).toFixed(3)}) 100%)`);
    if (v('filmGrain') > 0) {
      grainTiles ||= makeGrainTiles();
      const g = layer(`mix-blend-mode: overlay; opacity: ${(0.6 * v('filmGrain')).toFixed(3)}; background-size: ${Math.max(60, w / 6).toFixed(0)}px`);
      let last = 0;
      animate(g, (now) => { if (now - last < 42) return; last = now; g.style.backgroundImage = grainTiles[(Math.random() * 4) | 0]; g.style.backgroundPosition = `${(Math.random() * 160) | 0}px ${(Math.random() * 160) | 0}px`; });
    }
    if (v('filmFlicker') > 0) {
      const fl = layer('background: #000; opacity: 0'), a = v('filmFlicker');
      fl._dyn = true; // (sets its own opacity: applyLookTimes leaves it, and it follows host._k.film)
      let last = 0;
      animate(fl, (now) => { if (now - last < 42) return; last = now; fl.style.opacity = (Math.random() * 0.14 * a * (host._k?.film ?? 1)).toFixed(3); });
    }
  }
  if (on('tv')) {
    if (v('tvGlow') > 0) filters.push(`saturate(${(1 + 0.6 * v('tvGlow')).toFixed(2)}) contrast(${(1 + 0.15 * v('tvGlow')).toFixed(2)}) brightness(${(1 + 0.08 * v('tvGlow')).toFixed(2)})`);
    if (v('tvLines') > 0) { const lh = Math.max(2, h / 180); layer(`background: repeating-linear-gradient(to bottom, rgba(0,0,0,${(0.45 * v('tvLines')).toFixed(3)}) 0 ${(lh / 2).toFixed(1)}px, transparent ${(lh / 2).toFixed(1)}px ${lh.toFixed(1)}px)`); }
    if (v('tvRoll') > 0) layer(`inset: auto 0; top: -25%; height: 22%; background: linear-gradient(to bottom, transparent, rgba(255,255,255,${(0.1 * v('tvRoll')).toFixed(3)}) 50%, transparent); animation: stagefx-roll 6s linear infinite`);
    if (v('tvCurve') > 0) { const c = v('tvCurve'); layer(`border-radius: ${(c * 7).toFixed(1)}% / ${(c * 11).toFixed(1)}%; box-shadow: 0 0 0 ${Math.max(w, h)}px #000, inset 0 0 ${(c * w * 0.08).toFixed(0)}px rgba(0,0,0,.75)`); }
  }
  if (on('rays')) {
    const n = Math.round(sval(fx, 'raysCount')), step = 360 / n, lit = step * 0.35, col = colour(fx.raysColor, SPROPS.raysColor.dflt);
    const ox = (sval(fx, 'raysX') + 50) / 2, oy = (sval(fx, 'raysY') + 50) / 2; // (in the ray layer, which is twice the stage and centred on it, so it can swing)
    const mask = `radial-gradient(circle at ${ox}% ${oy}%, #000 0, transparent 45%)`;
    layer(`inset: -50%; background: repeating-conic-gradient(from 0deg at ${ox}% ${oy}%, ${col} 0deg ${lit.toFixed(2)}deg, transparent ${(lit * 1.6).toFixed(2)}deg ${step.toFixed(2)}deg);
      -webkit-mask-image: ${mask}; mask-image: ${mask}; filter: blur(${(w * 0.006).toFixed(1)}px); mix-blend-mode: screen; opacity: ${(0.7 * v('rays')).toFixed(3)};
      transform-origin: ${ox}% ${oy}%; --sway: ${(v('raysSway') * 4).toFixed(2)}deg; animation: stagefx-sway 9s ease-in-out infinite alternate`);
  }
  stageFxMore(host, fx, w, h, layer, filters, on);
  tag();
  const byLook = new Map();
  for (const [g, f] of filters.list) byLook.set(g, [...(byLook.get(g) || []), f]);
  for (const [g, fs] of [...byLook].reverse()) { // (under the others: one layer per look, so each can fade by itself)
    const b = layer(`backdrop-filter: ${fs.join(' ')}; -webkit-backdrop-filter: ${fs.join(' ')}`);
    b.dataset.g = g; b._op = 1; host.prepend(b);
  }
}
/** Fade each stage look on the stage to how much of it shows in scene sc at time t (sc.lookTimes): its layers' opacity, hidden at 0. */
function applyLookTimes(sc, t = 0) {
  const host = document.getElementById('stage-fx');
  if (!host) return;
  const timed = hasLookTimes(sc);
  if (!timed && host._plain) return;
  host._plain = !timed; host._k = {};
  for (const c of host.children) {
    const g = c.dataset.g;
    if (!g) continue;
    const k = (host._k[g] ??= timed ? lookLevel(sc, g, t) : 1);
    if (!c._dyn) c.style.opacity = +((c._op ?? 1) * k).toFixed(3);
    c.style.visibility = k > 0 ? '' : 'hidden';
  }
}
var stageFxKey = '';
/** Give the stage the looks of scene sc (only when they or the stage's size changed, unless force). */
function applyStageFx(sc, force = false, t = null) {
  if (!stageFxReady) return; // (showArt runs before this end of the file has been read: it is drawn once it has)
  let host = $('#stage-fx');
  if (!host) { host = Object.assign(document.createElement('div'), { id: 'stage-fx', className: 'stage-fx' }); actorsEl.after(host); }
  if (t == null) t = evLast && evLast.sc === sc ? evLast.t : running ? 0 : tl.t;
  const fx = lookFxAt(sc, t);
  for (const k of Object.keys(sc?.lookAnim || {})) if (typeof fx[k] === 'number' && SPROPS[k]) { const st = SPROPS[k].step || 1; fx[k] = Math.round(fx[k] / st) * st; } // (in steps, so a slow change isn't redrawn every frame)
  const w = stageEl.clientWidth, h = stageEl.clientHeight, key = `${JSON.stringify(fx)}|${Math.round(w / 40)}x${Math.round(h / 40)}`;
  if (!force && key === stageFxKey) return;
  stageFxKey = key;
  stageFxInto(host, fx, w, h);
  applyLookTimes(sc, t);
}
var lookAnimLast = 0;
/** Redraw the stage looks of scene sc as its keyframed settings are at time t (when they have changed; while it plays, at most 20 times a second). */
function applyLookAnim(sc, t) {
  if (!hasLookAnim(sc) || typeof stageFxReady === 'undefined' || !stageFxReady || sc !== artShown) return;
  const now = performance.now();
  if (running && now - lookAnimLast < 50) return;
  lookAnimLast = now;
  applyStageFx(sc, false, t);
}
var stageFxReady = true;
new ResizeObserver(() => applyStageFx(artShown)).observe(stageEl);
applyStageFx(artShown);
renderStageFx();
renderTimeline(); // (its stage-look rows: it was first drawn before this end of the file had been read)
/** The stage looks of the selected scene, in the Scenes panel. */
function renderStageFx() {
  const box = $('#sc-stagefx');
  if (!box || !stageFxReady) return;
  box.replaceChildren();
  const fx = scene?.stageFx || {}, on = STAGE_FX_GROUPS.filter(([g]) => stageFxOn(fx, g));
  const changed = () => { if (scene && scene.stageFx && !Object.keys(scene.stageFx).length) delete scene.stageFx; save(); applyStageFx(scene, true); };
  if (!on.length) box.innerHTML = '<p class="hint">None: the stage as it is.</p>';
  for (const [g, label] of on) {
    const head = Object.assign(document.createElement('div'), { className: 'fx-head' });
    head.innerHTML = '<b></b><button type="button" class="link lk-when" title="When it starts and stops, and its fades (or drag its bar on the timeline)"></button><button type="button" class="pk-reset" title="Take this look off">✕</button>';
    $('b', head).textContent = label;
    const sp = lookSpan(scene, g);
    $('.lk-when', head).textContent = sp.a > 0 || sp.b != null ? `⏱ ${fmtT(sp.a)}–${sp.b != null ? fmtT(sp.b) : 'end'}` : '⏱ whole scene';
    $('.lk-when', head).onclick = () => editLookTime(g);
    $('.pk-reset', head).onclick = () => removeLook(g);
    box.appendChild(head);
    for (const k of stageFxProps(g)) box.appendChild(lookSettingCtl(k));
  }
  const foot = Object.assign(document.createElement('div'), { className: 'row wrap' });
  const add = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: '+ Add stage look ▾', disabled: !scene });
  add.onclick = (e) => menuAt(e.currentTarget, STAGE_FX_GROUPS.filter(([g]) => !stageFxOn(fx, g)).map(([g, label]) => ({
    label, run: () => { scene.stageFx ||= {}; for (const k of stageFxProps(g)) scene.stageFx[k] = SPROPS[k].dflt; changed(); renderStageFx(); },
  })));
  const ex = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: '✨ Explore effects…', title: 'Try every effect, transition and stage look on a sample' });
  ex.onclick = () => openEffectExplorer({ tab: 'stage' });
  foot.append(add, ex);
  box.appendChild(foot);
  renderStageEvents();
}
/** A slider (with its number) or a colour picker for one setting: def { label, type, lim, step, unit, help }, onInput(value). */
function fxControl(def, value, onInput) {
  const row = Object.assign(document.createElement('label'), { className: 'fxx-ctl', title: def.help || '' });
  row.appendChild(Object.assign(document.createElement('span'), { textContent: def.label }));
  if (def.type === 'color') {
    const i = Object.assign(document.createElement('input'), { type: 'color', value });
    i.oninput = () => onInput(i.value);
    row.appendChild(i);
    return row;
  }
  const [lo, hi] = def.lim || [0, 100], step = def.step || 1;
  const r = Object.assign(document.createElement('input'), { type: 'range', min: lo, max: hi, step, value });
  const n = Object.assign(document.createElement('input'), { type: 'number', min: lo, max: hi, step, value, className: 'fxx-num' });
  const set = (x) => { x = Math.min(hi, Math.max(lo, +x || 0)); r.value = n.value = x; onInput(x); };
  r.oninput = () => set(r.value);
  n.onchange = () => set(n.value);
  row.append(r, n, Object.assign(document.createElement('i'), { textContent: def.unit ?? '%' }));
  return row;
}

// ---- stage events on the stage (see STAGE_EVENTS): the camera moves the layer of puppets and art; flashes and bolts are drawn over it ----
/** A jagged lightning bolt (an svg path) from the top of a w × h box at x (0 to 1) down most of the way, with a few forks: the same for the same seed. */
function boltPath(seed, x, w, h) {
  const r = seeded('bolt' + seed);
  const fork = (x0, y0, len, ang, depth) => {
    let d = `M${x0.toFixed(1)} ${y0.toFixed(1)}`, px = x0, py = y0;
    const n = depth ? 6 : 14, seg = len / n;
    for (let i = 0; i < n; i++) {
      ang += (r() - 0.5) * 0.9;
      px += Math.sin(ang) * seg; py += Math.cos(ang) * seg;
      d += `L${px.toFixed(1)} ${py.toFixed(1)}`;
      if (!depth && i > 2 && r() < 0.3) d += ' ' + fork(px, py, len * (0.2 + r() * 0.25), ang + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5), 1) + ` M${px.toFixed(1)} ${py.toFixed(1)}`;
    }
    return d;
  };
  return fork(x * w, -0.02 * h, h * (0.7 + r() * 0.2), (r() - 0.5) * 0.4, 0);
}
/** Draw a look from eventLook: the camera on cam (an element whose transform it owns), flashes and bolts in over (a layer over the stage, w × h px). */
function applyEventLook(look, cam, over, w, h) {
  const k = w / 1000;
  cam.style.transform = look && (look.dx || look.dy || look.rot || look.scale !== 1)
    ? `translate(${(look.dx * k).toFixed(2)}px, ${(look.dy * k).toFixed(2)}px) rotate(${look.rot.toFixed(3)}deg) scale(${look.scale.toFixed(4)})` : '';
  cam.style.transformOrigin = look && look.scale !== 1 ? `${look.ox}% ${look.oy}%` : '';
  if (!over) return;
  let fl = over._flash, bo = over._bolt;
  if (!fl) {
    fl = over._flash = Object.assign(document.createElement('div'), { className: 'ev-flash' });
    bo = over._bolt = document.createElementNS(SVGNS, 'svg');
    bo.setAttribute('class', 'ev-bolt');
    over.append(fl, bo);
  }
  const f = look?.flash.filter((x) => x.a > 0.003) || [];
  fl.style.opacity = f.length ? String(Math.min(1, f.reduce((a, x) => a + x.a, 0)).toFixed(3)) : '0';
  if (f.length) fl.style.background = f.reduce((a, x) => (x.a > a.a ? x : a)).color;
  const b = look?.bolts || [];
  if (!b.length) { if (bo.childElementCount) { bo.replaceChildren(); bo._key = ''; } return; }
  bo.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const key = b.map((x) => x.ev.id).join() + w + 'x' + h;
  if (bo._key !== key) {
    bo._key = key;
    bo.innerHTML = b.map((x) => { const d = boltPath(x.ev.id, x.ev.x / 100, w, h); return `<path d="${d}" fill="none" stroke="${x.ev.color}" stroke-width="${(14 * k).toFixed(1)}" stroke-linejoin="round" opacity=".7" style="filter: blur(${(7 * k).toFixed(1)}px)"/><path d="${d}" fill="none" stroke="#fff" stroke-width="${(4 * k).toFixed(1)}" stroke-linejoin="round" stroke-linecap="round"/>`; }).join('');
  }
  bo.style.opacity = String(Math.min(1, Math.max(...b.map((x) => x.a))).toFixed(3));
}
var evLast = { sc: null, t: 0 }, evRaf = 0; // (var: the stage is drawn before this end of the file has been read)
/** The stage events of scene sc at its time t (and those fired by actions), on the stage. No scene: clear them. */
function drawStageEvents(sc, t = 0) {
  if (typeof stageEl === 'undefined' || !stageEl) return;
  if (sc) { applyLookAnim(sc, t); applyLookTimes(sc, t); }
  evLast = { sc, t, at: performance.now() };
  let over = document.getElementById('stage-events');
  const look = sc || liveEvents.length ? eventLook(eventsAt(sc, t, liveEvents, performance.now() / 1000)) : null;
  if (!over && !look) { actorsEl.style.transform = ''; return; }
  if (!over) { over = Object.assign(document.createElement('div'), { id: 'stage-events', className: 'stage-events' }); stageEl.appendChild(over); }
  applyEventLook(look, actorsEl, over, stageEl.clientWidth, stageEl.clientHeight);
  if (running && sc && sceneTok.sc === sc) for (const ev of sceneEvents(sc)) { // (thunder for the timeline's lightning, once as each strikes)
    if (ev.type !== 'lightning' || !(t >= ev.t && t < ev.t + 0.25)) continue;
    const heard = (sceneTok.thunder ||= new Set());
    if (!heard.has(ev.id)) { heard.add(ev.id); thunderSound(0.25 + seeded(ev.id)() * 0.5, ev.strength / 100); }
  }
}
/** Fire a stage event now, from an [action] (mult: × its strength). Resolves when it is over. */
function fireStageEvent(type, mult = 1) {
  const ev = newStageEvent(type, 0, mult), x = { ev, at0: performance.now() / 1000 };
  ev.id = uid(); // (a fresh shake each time)
  liveEvents.push(x);
  if (type === 'lightning' && (running || tl.previewing)) thunderSound(0.25 + Math.random() * 0.5, ev.strength / 100);
  const loop = () => {
    const now = performance.now() / 1000;
    for (let i = liveEvents.length - 1; i >= 0; i--) if (now - liveEvents[i].at0 > liveEvents[i].ev.dur) liveEvents.splice(i, 1);
    const playing = running && sceneTok.alive && !sceneTok.done;
    drawStageEvents(playing ? sceneTok.sc : evLast.sc, playing ? sceneTok.now() : evLast.t);
    evRaf = liveEvents.length ? requestAnimationFrame(loop) : 0;
  };
  if (!evRaf) evRaf = requestAnimationFrame(loop);
  return wait(ev.dur * 1000);
}
/** Thunder, made on the fly: a crack, then low rumbling noise rolling away, after delay seconds. */
function thunderSound(delay = 0.4, strength = 0.8) {
  try {
    const ctx = ac(), t0 = ctx.currentTime + delay, dur = 3.2, len = Math.ceil(ctx.sampleRate * dur), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { b = 0.985 * b + 0.15 * (Math.random() * 2 - 1); d[i] = b; } // (brown-ish noise: a rumble)
    const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; lp.type = 'lowpass'; lp.frequency.setValueAtTime(1400, t0); lp.frequency.exponentialRampToValueAtTime(140, t0 + 1.2);
    const v = 0.9 * strength;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + 0.04); g.gain.exponentialRampToValueAtTime(v * 0.35, t0 + 0.5);
    g.gain.linearRampToValueAtTime(v * 0.5, t0 + 1.1); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(lp).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + dur);
  } catch (e) { console.warn('[stage] no thunder:', e.message); }
}

// ---- stage events in the editor: the ⚡ menu, the markers on the ruler, the list in the Scenes panel and the settings of one ----
/** The ⚡ menu: each kind of stage event, added at the playhead; and the explorer. */
function stageEventMenu(anchor) {
  if (!scene) { toast('Select a scene first.'); return; }
  menuAt(anchor, [
    { note: `Add at the playhead (${fmtT(tl.t)}). It happens to the whole stage; or put [shake], [lightning], [flash] or [zoomPunch] in a line to have it on a word.` },
    ...Object.entries(STAGE_EVENTS).map(([type, d]) => ({ label: `${d.icon}  ${d.label}`, run: () => addStageEvent(type, tl.t) })),
    null,
    { label: '✨ Explore stage events…', run: () => openEffectExplorer({ tab: 'events' }) },
  ]);
}
/** A stage event of a type at t in the selected scene: added, shown on the stage, and its settings opened. */
function addStageEvent(type, t = tl.t, vals = null) {
  if (!scene) return null;
  const ev = { ...newStageEvent(type, t), ...(vals || {}) };
  ev.t = r1(Math.max(0, t));
  (scene.events ||= []).push(ev);
  stageEventsChanged();
  previewStageEvent(ev);
  toast(`${STAGE_EVENTS[type].label} at ${fmtT(ev.t)}`);
  return ev;
}
/** After a change to the selected scene's events: in time order, saved, and the ruler, the panel and the stage redrawn. */
function stageEventsChanged() {
  if (!scene) return;
  if (scene.events) { scene.events.sort((a, b) => a.t - b.t); if (!scene.events.length) delete scene.events; }
  save(); renderTimeline(); renderStageEvents(); applyPresence();
}
/** Play one stage event on the stage, in the editor (not while a scene plays). */
function previewStageEvent(ev) {
  if (running || !scene) return;
  const sc = scene, t0 = performance.now(), my = (previewStageEvent.tok = {});
  if (ev.type === 'lightning') thunderSound(0.2, ev.strength / 100);
  const step = () => {
    if (previewStageEvent.tok !== my || running || scene !== sc) return;
    const at = (performance.now() - t0) / 1000;
    if (at > ev.dur) { drawStageEvents(sc, tl.t); return; }
    applyEventLook(eventLook([{ ev, at }]), actorsEl, document.getElementById('stage-events') || (drawStageEvents(sc, tl.t), document.getElementById('stage-events')), stageEl.clientWidth, stageEl.clientHeight);
    requestAnimationFrame(step);
  };
  drawStageEvents(sc, tl.t);
  if (!document.getElementById('stage-events')) { const o = Object.assign(document.createElement('div'), { id: 'stage-events', className: 'stage-events' }); stageEl.appendChild(o); }
  requestAnimationFrame(step);
}
/** A stage event's band on the ruler: drag it along, or click it (without moving) for its settings. */
function evDrag(e, mark, ev) {
  if (e.button !== 0 || running) return;
  e.preventDefault(); e.stopPropagation();
  const { view, pps } = tl.cur, x0 = mark.parentNode.getBoundingClientRect().left, sx = e.clientX, off = e.clientX - mark.getBoundingClientRect().left;
  let moved = false;
  grab(mark, e);
  const move = (ev2) => {
    if (!moved && Math.abs(ev2.clientX - sx) < 4) return;
    moved = true;
    ev.t = Math.max(0, Math.min(view, r1((ev2.clientX - off - x0) / pps)));
    mark.style.left = ev.t * pps + 'px';
  };
  const up = () => {
    mark.removeEventListener('pointermove', move); mark.removeEventListener('pointerup', up); mark.removeEventListener('pointercancel', up);
    if (moved) { stageEventsChanged(); return; }
    editStageEvent(ev);
  };
  mark.addEventListener('pointermove', move); mark.addEventListener('pointerup', up); mark.addEventListener('pointercancel', up);
}
/** The settings of one stage event of the selected scene, in a light box: when, how long, its own settings; see it, or take it away. */
function editStageEvent(ev) {
  $('dialog.ev-edit')?.remove();
  const d = STAGE_EVENTS[ev.type], dlg = Object.assign(document.createElement('dialog'), { className: 'lightbox ev-edit' });
  dlg.innerHTML = `<h2></h2><p class="hint"></p><div class="fxx-ctls"></div>
    <div class="row lb-buttons"><button type="button" class="ev-play">▶ See it</button><button type="button" class="ev-del danger">Remove</button><span class="spacer"></span><button type="button" class="primary ev-done">Done</button></div>`;
  $('h2', dlg).textContent = `${d.icon} ${d.label}`;
  $('.hint', dlg).textContent = d.help;
  const ctls = $('.fxx-ctls', dlg), changed = () => { save(); renderTimeline(); renderStageEvents(); applyPresence(); };
  ctls.appendChild(fxControl({ label: 'At', lim: [0, Math.max(60, Math.ceil(ev.t + 10))], step: 0.1, unit: 's', help: 'When it happens, in seconds from the start of the scene' }, ev.t, (x) => { ev.t = r1(x); scene.events.sort((a, b) => a.t - b.t); changed(); }));
  ctls.appendChild(fxControl({ label: 'Length', lim: [0.1, 10], step: 0.05, unit: 's', help: 'How long it lasts' }, ev.dur, (x) => { ev.dur = x; changed(); }));
  for (const [k, p] of Object.entries(d.props)) ctls.appendChild(fxControl(p, ev[k], (x) => { ev[k] = x; changed(); }));
  document.body.appendChild(dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  $('.ev-play', dlg).onclick = () => previewStageEvent(ev);
  $('.ev-del', dlg).onclick = () => { scene.events = sceneEvents(scene).filter((x) => x !== ev); close(); stageEventsChanged(); };
  $('.ev-done', dlg).onclick = close;
  dlg.addEventListener('mousedown', (e2) => { if (e2.target === dlg) close(); });
  dlg.showModal();
}
/** The selected scene's stage events, in the Scenes panel: each one (click it for its settings, ✕ takes it away), and + to add one. */
function renderStageEvents() {
  const box = $('#sc-events');
  if (!box) return;
  box.replaceChildren();
  const list = scene ? sceneEvents(scene) : [];
  if (!list.length) box.innerHTML = '<p class="hint">None. Shakes, lightning, flashes and zoom punches happen to the whole stage at a time you pick.</p>';
  for (const ev of list) {
    const d = STAGE_EVENTS[ev.type], row = Object.assign(document.createElement('div'), { className: 'fx-head ev-row' });
    row.innerHTML = '<button type="button" class="link ev-open"></button><button type="button" class="pk-reset" title="Take this event away">✕</button>';
    const open = $('.ev-open', row);
    open.textContent = `${d.icon} ${d.label} · ${fmtT(ev.t)}`;
    open.title = 'Its settings, and see it';
    open.onclick = () => { setPlayhead(ev.t); editStageEvent(ev); };
    $('.pk-reset', row).onclick = () => { scene.events = sceneEvents(scene).filter((x) => x !== ev); stageEventsChanged(); };
    box.appendChild(row);
  }
  const foot = Object.assign(document.createElement('div'), { className: 'row wrap' });
  const add = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: '+ Add at playhead ▾', disabled: !scene });
  add.onclick = (e) => stageEventMenu(e.currentTarget);
  const ex = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: '✨ Explore…', title: 'See every stage event on a sample, change it, and add it' });
  ex.onclick = () => openEffectExplorer({ tab: 'events' });
  foot.append(add, ex);
  box.appendChild(foot);
}

// ---- the effect explorer: every layer effect, transition and stage look, live on a sample, to try out and add to a layer or the scene ----
var SAMPLE_PUPPET = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 260"><ellipse cx="100" cy="250" rx="62" ry="8" fill="#000" opacity=".18"/>
  <path d="M46 150 Q30 190 40 222" stroke="#c85f1d" stroke-width="16" stroke-linecap="round" fill="none"/><path d="M154 150 Q176 120 170 88" stroke="#c85f1d" stroke-width="16" stroke-linecap="round" fill="none"/>
  <rect x="52" y="120" width="96" height="118" rx="34" fill="#ec7c23"/><rect x="70" y="150" width="60" height="44" rx="12" fill="#ffd28a"/>
  <circle cx="100" cy="78" r="52" fill="#ffcf9e"/><path d="M50 70 Q60 20 100 24 Q142 20 150 70 Q130 44 100 46 Q70 44 50 70Z" fill="#5a3a22"/>
  <circle cx="82" cy="80" r="7" fill="#2b1d12"/><circle cx="118" cy="80" r="7" fill="#2b1d12"/><circle cx="84" cy="78" r="2" fill="#fff"/><circle cx="120" cy="78" r="2" fill="#fff"/>
  <path d="M80 102 Q100 120 120 102" stroke="#2b1d12" stroke-width="5" stroke-linecap="round" fill="none"/><circle cx="68" cy="96" r="7" fill="#f59a8a" opacity=".6"/><circle cx="132" cy="96" r="7" fill="#f59a8a" opacity=".6"/></svg>`;
/** What the explorer shows effects on: the layer they are for, else a puppet on the stage, else a drawn sample. */
function explorerSample(L) {
  let n = null;
  if (L?.kind === 'puppet') n = actors.get(L.cast.id)?.svg?.cloneNode(true);
  else if (L?.kind === 'art') { const el = artEls.get(L.art.id); if (el?.tagName === 'IMG') n = el.cloneNode(true); }
  if (!n) { const t = document.createElement('div'); t.innerHTML = SAMPLE_PUPPET; n = t.firstElementChild; }
  n.removeAttribute('id');
  n.removeAttribute('class');
  n.style.cssText = 'width:100%;height:100%;display:block;object-fit:contain';
  return n;
}
function openEffectExplorer({ L = null, tab = 'layer' } = {}) {
  $('dialog.fxx')?.remove();
  const dlg = Object.assign(document.createElement('dialog'), { className: 'lightbox fxx' });
  dlg.innerHTML = `<div class="fxx-head"><h2>Effect explorer</h2>
      <div class="fxx-tabs" role="tablist"><button type="button" data-tab="layer">Layer effects</button><button type="button" data-tab="trans">Transitions</button><button type="button" data-tab="stage">Stage looks</button><button type="button" data-tab="events">Stage events</button></div>
      <span class="spacer"></span><span class="fxx-for"></span><button type="button" class="fxx-close" title="Close (Esc)">✕</button></div>
    <div class="fxx-body"><div class="fxx-grid"></div><aside class="fxx-detail"></aside></div>`;
  document.body.appendChild(dlg);
  const name = L ? layerName(L) : null, sample = explorerSample(L), grid = $('.fxx-grid', dlg), detail = $('.fxx-detail', dlg);
  $('.fxx-for', dlg).textContent = L ? `For: ${name}` : scene ? `Stage looks go on: ${scene.name || 'this scene'}` : '';
  let views = [], raf = 0, cur = null;
  const close = () => { cancelAnimationFrame(raf); dlg.close(); dlg.remove(); };
  $('.fxx-close', dlg).onclick = close;
  dlg.addEventListener('close', () => { cancelAnimationFrame(raf); dlg.remove(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });

  /** A little stage with the sample on it. */
  function makeView(big) {
    const view = Object.assign(document.createElement('div'), { className: 'fxx-view' + (big ? ' big' : '') });
    const item = Object.assign(document.createElement('div'), { className: 'fxx-item' });
    item.appendChild(sample.cloneNode(true));
    const over = Object.assign(document.createElement('div'), { className: 'fxx-over' });
    view.append(item, over);
    return { view, item, over };
  }
  const kOf = (v) => (v.view.clientWidth || 200) / 400; // (the sample fills the little stage, so it is shown as if close up)
  /** Show the effect on a view: kind layer / trans / stage, at time now (transitions loop through In, a hold, then Out). */
  function paint(v, it, vals, now) {
    if (it.kind === 'layer') { // (a shockwave is a moment: while it is looked at, it plays round and round)
      const show = it.key === 'shock' && v.live ? { ...vals, shock: Math.round(((now / 1600) % 1) * 100) } : vals;
      v.item.style.filter = fxFilter(show, 100, v.item, kOf(v));
      v.item.style.webkitBoxReflect = fxReflect(show, kOf(v));
      if (it.key === 'reflect') Object.assign(v.item.style, { top: '3%', bottom: '40%' }); // (room under it for the reflection)
      return;
    }
    if (it.kind === 'stage') { const key = JSON.stringify(vals) + v.view.clientWidth; if (v.key !== key) { v.key = key; stageFxInto(v.over, vals, v.view.clientWidth, v.view.clientHeight); } return; }
    if (it.kind === 'event') { // (round and round while looked at; else a still of its strongest moment)
      const still = { shake: 0.12, lightning: 0.04, flash: 0.06, zoomPunch: 0.18 }[it.key] * vals.dur, at = v.live ? (now / 1000) % (vals.dur + 0.9) : still;
      applyEventLook(eventLook([{ ev: vals, at }]), v.item, v.over, v.view.clientWidth, v.view.clientHeight);
      return;
    }
    const dur = vals.dur, cyc = dur * 2 + 1.6, t = v.live ? ((now / 1000) % cyc) : dur * 0.55;
    const n = t < dur ? { type: it.key, dir: 'in', u: t / dur } : t < dur + 0.8 ? null : t < dur * 2 + 0.8 ? { type: it.key, dir: 'out', u: (t - dur - 0.8) / dur } : { type: it.key, dir: 'out', u: 1 };
    const tl = transLook(n) || {}, W = v.view.clientWidth, H = v.view.clientHeight;
    Object.assign(v.item.style, {
      opacity: String(tl.op ?? 1),
      transform: [tl.dx || tl.dy ? `translate(${((tl.dx || 0) * W).toFixed(1)}px, ${((tl.dy || 0) * H).toFixed(1)}px)` : '', tl.rot ? `rotate(${tl.rot.toFixed(1)}deg)` : '', tl.scale !== undefined ? `scale(${tl.scale.toFixed(3)})` : '', (tl.sx ?? 1) !== 1 || (tl.sy ?? 1) !== 1 ? `scale(${(tl.sx ?? 1).toFixed(3)}, ${(tl.sy ?? 1).toFixed(3)})` : ''].join(' '),
      filter: transFilter(tl, v.item, kOf(v)),
      clipPath: transClip(tl, undefined, v.item.offsetWidth, v.item.offsetHeight),
    });
  }
  const loop = (now) => { for (const x of views) if (x.v.live || x.it.kind === 'trans') paint(x.v, x.it, x.vals, now); raf = requestAnimationFrame(loop); };
  const defaults = (it) => (it.kind === 'layer' ? Object.fromEntries(fxProps(it.key).map((k) => [k, XPROPS[k].dflt]))
    : it.kind === 'stage' ? Object.fromEntries(stageFxProps(it.key).map((k) => [k, SPROPS[k].dflt])) : it.kind === 'event' ? newStageEvent(it.key, 0) : { dur: TRANS_DUR[it.key] });
  const items = {
    layer: FX_GROUPS.map(([key, label]) => ({ kind: 'layer', key, label, help: FX_GROUP_HELP[key] })),
    trans: TRANSITIONS.map(([key, label]) => ({ kind: 'trans', key, label, help: TRANS_HELP[key] })),
    stage: STAGE_FX_GROUPS.map(([key, label]) => ({ kind: 'stage', key, label, help: STAGE_FX_HELP[key] })),
    events: Object.entries(STAGE_EVENTS).map(([key, d]) => ({ kind: 'event', key, label: `${d.icon} ${d.label}`, help: d.help })),
  };
  function showTab(t) {
    tab = t;
    for (const b of $$('.fxx-tabs button', dlg)) b.classList.toggle('on', b.dataset.tab === t);
    grid.replaceChildren();
    views = [];
    for (const it of items[t]) {
      const card = Object.assign(document.createElement('button'), { type: 'button', className: 'fxx-card', title: it.help || '' });
      const v = makeView(false), vals = defaults(it);
      card.append(v.view, Object.assign(document.createElement('span'), { textContent: it.label }));
      card.onmouseenter = () => { v.live = true; };
      card.onmouseleave = () => { v.live = false; paint(v, it, vals, 0); };
      card.onclick = () => select(it, card);
      grid.appendChild(card);
      views.push({ v, it, vals });
    }
    requestAnimationFrame(() => { for (const x of views) paint(x.v, x.it, x.vals, 0); });
    select(items[t][0], grid.firstElementChild);
  }
  function select(it, card) {
    for (const c of grid.children) c.classList.toggle('on', c === card);
    views = views.filter((x) => !x.detail);
    const vals = defaults(it), v = makeView(true);
    v.live = true;
    cur = { it, vals, v };
    detail.replaceChildren();
    detail.append(Object.assign(document.createElement('h3'), { textContent: it.label }), v.view);
    if (it.help) detail.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: it.help }));
    const ctls = Object.assign(document.createElement('div'), { className: 'fxx-ctls' });
    const repaint = () => paint(v, it, vals, performance.now());
    if (it.kind === 'layer') for (const k of fxProps(it.key)) ctls.appendChild(fxControl(XPROPS[k], vals[k], (x) => { vals[k] = x; repaint(); }));
    else if (it.kind === 'stage') for (const k of stageFxProps(it.key)) ctls.appendChild(fxControl(SPROPS[k], vals[k], (x) => { vals[k] = x; repaint(); }));
    else if (it.kind === 'event') {
      ctls.appendChild(fxControl({ label: 'Length', lim: [0.1, 10], step: 0.05, unit: 's', help: 'How long it lasts' }, vals.dur, (x) => { vals.dur = x; }));
      for (const [k, p] of Object.entries(STAGE_EVENTS[it.key].props)) ctls.appendChild(fxControl(p, vals[k], (x) => { vals[k] = x; }));
    }
    else ctls.appendChild(fxControl({ label: 'Duration', lim: [0.1, 5], step: 0.1, unit: 's', help: 'How long it takes' }, vals.dur, (x) => { vals.dur = x; }));
    detail.appendChild(ctls);
    const acts = Object.assign(document.createElement('div'), { className: 'row wrap fxx-acts' });
    const btn = (label, run, primary) => { const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label, className: primary ? 'primary' : '' }); b.onclick = run; acts.appendChild(b); };
    const relayer = () => { showLayerNow(L); drawArtSel(); applyPresence(); saveSoon(); if (L.kind === 'art') renderArtProps(); else renderDetail(); renderTimeline(); };
    if (it.kind === 'layer') {
      if (L) btn(fxOn(L.item, it.key) ? `Update on ${name}` : `Add to ${name}`, () => {
        if (!canEdit(L)) return;
        const p = L.item;
        p.fx ||= {};
        for (const k of fxProps(it.key)) { p.fx[k] = vals[k]; if (p.anim) delete p.anim[k]; }
        relayer(); toast(`${it.label}: on ${name}`); select(it, card);
      }, true);
    } else if (it.kind === 'trans') {
      if (L) for (const dir of ['in', 'out']) btn(`Use as ${dir === 'in' ? 'In' : 'Out'}`, () => {
        if (!canEdit(L)) return;
        (L.item.trans ||= {})[dir] = { type: it.key, dur: vals.dur };
        cleanTrans(L.item); relayer(); toast(`${name} ${dir === 'in' ? 'comes in' : 'goes'} with ${it.label}`);
      }, dir === 'in');
    } else if (it.kind === 'event') {
      if (scene) btn(`Add at ${fmtT(tl.t)} in ${scene.name || 'this scene'}`, () => {
        const { id, t, type, ...rest } = vals;
        addStageEvent(it.key, tl.t, rest);
      }, true);
      const tag = `[${it.key}]`;
      btn(`Copy ${tag}`, () => { navigator.clipboard?.writeText(tag).then(() => toast(`${tag} copied: paste it into a line`), () => toast(tag)); });
      detail.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: `It goes on the scene's timeline at the playhead (move the playhead first, or drag its marker on the ruler after). Or write ${tag} in a puppet's line to have it on that word; a number after it, like [${it.key} 2], is × its strength.` }));
    } else if (scene) btn(stageFxOn(scene.stageFx, it.key) ? 'Update in this scene' : 'Use in this scene', () => {
      scene.stageFx = { ...(scene.stageFx || {}), ...vals };
      save(); applyStageFx(scene, true); renderStageFx(); toast(`${scene.name || 'This scene'}: ${it.label}`); select(it, card);
    }, true);
    if (!acts.children.length) acts.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: it.kind === 'stage' || it.kind === 'event' ? 'Select a scene to use it.' : 'Select a puppet or a piece of art, then open the explorer from its Effects, to add this to it.' }));
    detail.appendChild(acts);
    views.push({ v, it, vals, detail: true });
    requestAnimationFrame(repaint);
  }
  for (const b of $$('.fxx-tabs button', dlg)) b.onclick = () => showTab(b.dataset.tab);
  dlg.showModal();
  showTab(tab);
  raf = requestAnimationFrame(loop);
}

// Back to this page: take a newer copy of the open show (freshenShow). Added last: startup waits (the puppets load) partway through
// this file, and a focus during that wait used to reach freshenShow before `running` and `pen` existed (a ReferenceError).
document.addEventListener('visibilitychange', () => { if (!document.hidden) freshenShow(); });
window.addEventListener('focus', () => freshenShow());

// ---- preview zoom and pan ----
// The stage is laid out at zoom × the size that fits the panel (so it stays sharp and its own pixels stay true for dragging and
// drawing), centred, then moved by the pan. Presenting always shows it fitted (builder.css). The wheel or a pinch zooms about
// the pointer; Shift + wheel, a sideways swipe, the Hand tool (H), Space + drag or the middle button pans.
const pv = { z: 1, x: 0, y: 0, space: false, over: false, drag: null };
const PV_MIN = 0.25, PV_MAX = 8;
const pvZoomSel = $('#pv-zoom-sel');
/** The stage's size at zoom 1 (fitted in the frame), and the frame's. */
function pvSizes() {
  const fw = stageFrame.clientWidth, fh = stageFrame.clientHeight, w = Math.min(fw, fh * 16 / 9);
  return { fw, fh, w, h: w * 9 / 16 };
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
$('#pv-zoom-in').onclick = () => pvZoom(pvStep(1));
$('#pv-zoom-out').onclick = () => pvZoom(pvStep(-1));
pvZoomSel.onchange = () => { if (+pvZoomSel.value === 1) pvFit(); else pvZoom(+pvZoomSel.value); pvZoomSel.blur(); }; // (blurred: so H, V and the other keys work again)
const pvLive = () => !document.body.classList.contains('presenting');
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
const handOn = () => document.body.classList.contains('hand-on');
const pvReady = (on) => { pv.space = on; stageFrame.classList.toggle('pan-ready', on && pvLive()); }; // (Space held; the Hand tool's cursor comes from body.hand-on)
/** The Hand tool (H): dragging the preview pans it, and nothing on the stage is picked or moved. V or the Select tool ends it. */
function setHand(on) {
  if (on && pen) penTool(false);
  if (on) document.body.classList.remove('direct-on');
  document.body.classList.toggle('hand-on', on);
  penShown();
  pvReady(pv.space);
}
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
const pvEnd = (e) => { if (pv.drag?.id !== e.pointerId) return; pv.drag = null; stageFrame.classList.remove('panning'); };
stageFrame.addEventListener('pointerup', pvEnd);
stageFrame.addEventListener('pointercancel', pvEnd);
stageFrame.addEventListener('click', (e) => { if (pvLive() && (pv.space || handOn())) { e.stopImmediatePropagation(); e.preventDefault(); } }, true); // (a pan isn't a click on the stage)
stageFrame.addEventListener('dblclick', (e) => { if (pvLive() && (pv.space || handOn())) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
stageFrame.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); }); // (no middle-click paste or autoscroll)
stageFrame.addEventListener('mousedown', (e) => { if (e.button === 1 && pvLive()) e.preventDefault(); }, true); // (no autoscroll)
new ResizeObserver(() => pvApply()).observe(stageFrame);
pvApply();

// ---- Direct selection (A): like Illustrator's white arrow. A click on a line or shape opens its points (Edit points) at once;
// while editing, a click on another one moves to its points, on empty stage ends it. Anything else is picked and moved as with Select.
function directOn() { return document.body.classList.contains('direct-on'); }
function setDirect(on) {
  if (on) { if (penActive()) penTool(false); document.body.classList.remove('hand-on'); pvReady(pv.space); }
  else if (directOn() && pen?.mode === 'edit') endEditPoints();
  document.body.classList.toggle('direct-on', on);
  penShown();
}
/** Direct selection on a hit: a line or shape (that may be changed) opens its points. False: not one, so it is picked as with Select. */
function directEdit(hit) {
  const p = hit?.art && artShown?.art?.find((q) => q.id === hit.art);
  if (!['path', 'vector'].includes(p?.type)) return false;
  if (!(pen?.mode === 'edit' && pen.id === p.id)) editPoints(p.id);
  return true;
}
