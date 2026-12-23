// A composition's scenes and clips: new scenes, old formats brought up to date, what a puppet says and does and how long it takes.
// Moved out of app.js: plain functions and data, no DOM and no editor state, so they can be read and tested on their own.

import { uid } from './util.mjs';
import { modelActions } from './model-actions.mjs';

// ---- stage geometry and the action catalog ------------------------------------------------------------------
export const STAGE_MOVES = { move: 'walk', walk: 'walk', glide: 'walk', poof: 'poof', fade: 'fade', teleport: 'beam', beam: 'beam', transport: 'beam', jumpto: 'instant', instant: 'instant' };

// ---- compositions -----------------------------------------------------------------------------------------------
export const HUES = [0, 200, 110, 285, 45, 330, 160];
export const NAMES = ['Edgar', 'Edna', 'Otto', 'Mabel', 'Ezra', 'Elsie', 'Felix'];
export const slugName = (s) => String(s || '').trim().replace(/\s+/g, '-').replace(/[^\w.-]/g, '').slice(0, 24);
export const voiceFrom = (o = {}) => ({ engine: 'elevenlabs', elevenVoice: o.elevenVoice || '', model: o.model || '', rate: +o.rate || 1 });
// A scene is one lane per puppet. Every lane starts when the scene starts, so puppets can talk and act at once;
// [after Name] in a lane waits until that puppet finishes what it is doing (to take turns).
// A puppet is in a scene when the scene has a lane for it. lane.in / lane.out (and art.in / art.out) are seconds from the
// scene's start (in defaults to 0, out to the end of the scene); scene.duration is the run time, absent = Auto (it lasts
// until its scripts finish). tl: 1 marks a scene that has been through the timeline migration.
export const newScene = (name, text = '', who = null) => { const sc = { id: uid(), name, lanes: [{ id: uid(), who, text }], trigger: { type: 'click', delay: 2 }, tl: 1 }; clipsFromScripts(sc, []); return sc; };
/** Old scenes were one text where [as Name] handed the lines to a puppet: make lanes that take turns the same way. */
export function lanesFromText(text, cast) {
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
export function migrateScenes(c) {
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
export function textHash(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return h; }
export function wordCount(text) { return String(text).replace(/\[[^\]]*(?:\]|$)/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; }
export function pauseSecs(text) { let n = 0; for (const m of String(text).matchAll(/\[pause(?:[ :]+([\d.]+))?\s*\]/gi)) n += Math.min(10, parseFloat(m[1]) || 0.5); return n; }
/** How long an action takes, about: a gesture its length, a walk a second or so, the rest a moment. */
export function actPartSecs(name) {
  const own = modelActions().find((a) => a.action.toLowerCase() === String(name).toLowerCase()); // (a 3D puppet's own)
  if (own) return own.dur;
  const n = String(name).toLowerCase(), G = EdgarPuppet.GESTURES, k = Object.keys(G).find((x) => x.toLowerCase() === n);
  if (k) return (G[k].dur || 1000) / 1000;
  if (STAGE_MOVES[n]) return STAGE_MOVES[n] === 'instant' ? 0.1 : 1.2;
  return 0.2;
}
/** About how long a clip takes: a line ~0.38 s a word plus its pauses; actions one after another (a group, its longest). */
export function clipEstimate(c) {
  if (c.kind !== 'act') return Math.max(0.4, pauseSecs(c.text) + wordCount(c.text) * 0.38);
  let n = pauseSecs(c.text);
  for (const m of String(c.text).matchAll(/\[([^\]]*)\]/g)) {
    const spot = /^\s*walk(?:[ :]+([\d.]+))?\s*$/i.exec(m[1]); // ([walk 4]: on the spot, 4 s)
    if (spot?.[1]) { n += +spot[1]; continue; }
    const parts = m[1].split('+').map((x) => x.trim().split(/[ :]+/)[0]).filter(Boolean);
    if (parts.length && parts[0].toLowerCase() !== 'pause') n += Math.max(...parts.map(actPartSecs));
  }
  return Math.max(0.4, n);
}
/** [seconds the clip runs, is that an estimate?]: measured the last time it played, or guessed. */
/** What a clip's measured length depends on: its text, and its own voice if it has one (another voice speaks at another pace). */
export function clipHash(c) { return textHash(c.voice ? c.text + '\u0001' + c.voice : c.text); }
export function clipSecs(c) { return c.len > 0 && c.lenH === clipHash(c) ? [c.len, false] : [clipEstimate(c), true]; }
/** A script cut into sentences; actions between two sentences go with the one after (or, at the end, make a piece of their own). */
export function sentencesOf(text) {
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
export function clipsFromScripts(sc, cast) {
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
export function cleanClips(l) {
  l.clips = (Array.isArray(l.clips) ? l.clips : []).filter((c) => c && typeof c === 'object' && Number.isFinite(+c.t) && typeof c.text === 'string');
  for (const c of l.clips) {
    c.id ||= uid(); c.t = Math.max(0, Math.round(+c.t * 1000) / 1000); if (c.kind !== 'act') c.kind = 'say';
    if (!(c.len > 0)) { delete c.len; delete c.lenH; }
  }
  l.clips.sort((a, b) => a.t - b.t);
}
/** Turn a composition's scripts into clips: after its backgrounds are converted (that reads [bg …] in the scripts), so an old show waits for that. */
export function clipComposition(c) {
  const bg = c.scenes.some((s) => s.background || (s.lanes || []).some((l) => /\[\s*(?:bg|background)\b/i.test(l.text || '')));
  if (!c.bgMigrated && bg) return;
  for (const s of c.scenes) { clipsFromScripts(s, c.cast); for (const l of s.lanes || []) cleanClips(l); }
}

// ============================================ playing scenes and the show ============================================
/** A lane's text in parts: what the puppet says and does, and [after Name] waits in between. */
export function splitAfter(text) {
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
