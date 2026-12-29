// Playing scenes and the whole show, and the audio tracks under them.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { trackScenes } from './track-time.mjs';
import { EASES } from '../shared/catalog.mjs';
import { $, wait } from './util.mjs';
import { clipHash } from './composition.mjs';
import { GLIDE, eventLoops, hasLookAnim, hasLookTimes, liveEvents, loopsKeys, moves, sceneEvents, sceneStops, sceneTrans } from './animation.mjs';
import { growsIn } from './draw.mjs';
import { bounceOf } from '../gauge.js';
import { applyHabits } from './svg-paths.mjs';
import { artShown, comp, laneEds, scene, soundFiles } from './state.mjs';
import { save } from './shows.mjs';
import { ac, actors, drawTransFx, effects, endSceneTrans, homeOf, layoutActors, playSceneTrans, resetLook, resetStage, sameSpot, stageEl, stageFrame, stageSnapshot, syncOver } from './stage.mjs';
import {
  puppetProps,
} from '../app.js';
import { drawStageEvents } from './stage-events.mjs';
import { placeArt, setArtLive, showArt } from './svg-filters.mjs';
import { artAt, artEls, sceneLayers } from './art.mjs';
import { videosFollow, videosGo, videosHold } from './stage-video.mjs';
import { markPlaying, toast } from './scenes-panel.mjs';
import { has3d } from './space3d.mjs';
import { captionLine, clearCaptions, clipCaptionCfg } from './captions.mjs';
import { endless, hasTextFx } from '../shared/text-effects.mjs';
import { isNest } from '../shared/nested.mjs';
import { assetSrc, preloadShow, releaseShow } from './preload.mjs';
import { render3d, render3dSoon } from './world3d.mjs';
import { applyPresence, selectScene } from './layers.mjs';
import { nextShown, prevShown, startShown } from './scene-order.mjs';
import { editorFlush, laneOf, leavesAt, markStop, rawIn, renderTimeline, sceneIndex, settleEnd, spanIn, tl, tlTick, unfollowAll } from './timeline.mjs';

// ============================================ playing scenes and the show ============================================
let runToken = 0;          // bumps when everything stops
export let sceneTok = { alive: false };  // the scene playing now: { alive, done, t0 (performance.now at its start), sleepers, sc, end }
export let running = null;        // { present, index } while a run is going
export const artLive = new Map(); // art id → shown? while scenes play ([show …] / [hide …]); empty in the editor
const mimeMode = () => $('#mime-mode').checked;

const voiceOf = (actor) => { const v = actor.cast.voice || {}; return { voice: v.elevenVoice || undefined, model: v.model || undefined, rate: v.rate ?? 1 }; };
export function speakAs(actor, text, opts = {}) {
  const v = voiceOf(actor);
  if (mimeMode()) return actor.puppet.mime(text, { rate: v.rate, ...opts });
  // ElevenLabs; if it isn't set up or fails, the puppet acts the line out silently
  return actor.puppet.speakElevenLabs(text, { ...v, ...opts });
}
/** The clips of a lane that play: with something in them, while the puppet is in the scene. */
function clipsPlayed(sc, lane) {
  const from = spanIn(lane), to = lane.out > 0 ? +lane.out : Infinity, end = sc.duration > 0 ? +sc.duration : Infinity;
  return (lane.clips || []).filter((c) => c.text.trim() && c.t >= from - 1e-6 && c.t < to && c.t < end);
}
const clipText = (c) => c.text.replace(/\[after[ :]+[\w.-]+\s*\]\s*/gi, ''); // ([after …] means nothing on a timeline)
/** The lines a scene speaks with ElevenLabs, as speakAs asks for them: [{ text, voice, model }]. */
function sceneSpeech(sc) {
  if (mimeMode()) return [];
  return (sc.lanes || []).filter((l) => actors.get(l.who)).flatMap((l) => {
    const { voice, model } = voiceOf(actors.get(l.who));
    return clipsPlayed(sc, l).filter((c) => c.kind !== 'act').map((c) => ({ text: clipText(c), voice: c.voice || voice, model }));
  });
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
/** Hold the scene's clock at `t` (a click stop): keyframes, art coming and going and clips timed after it wait, and videos stand still; what is being said or done finishes. */
function holdScene(tok, t) { tok.frozen = t; tok.frozeAt = performance.now(); tok.holds++; videosHold(tok); }
/** Seconds since a scene was over (0 while it goes on). */
export const overTime = (tok = sceneTok) => (tok.done ? (performance.now() - tok.overAt) / 1000 : 0);
/** How long the scene has stood at click stops, this one too, and at its end once it is over (seconds): a 3D model's own animation runs on through them,
 *  as a puppet's breathing does. */
export const heldTime = (tok = sceneTok) => (tok.heldFor || 0) + (tok.done ? (performance.now() - tok.overAt) / 1000 : tok.frozen != null ? (performance.now() - tok.frozeAt) / 1000 : 0);
/** How long the scene has stood still since its clock reached t (seconds): what a layer whose keyframes loop from t has to add. */
export const heldSince = (t, tok = sceneTok) => heldTime(tok) - (tok.waits || []).reduce((sum, w) => sum + (w.t < t - 1e-6 ? w.dur : 0), 0);
/** The scene is over: its clock stands at its last moment. */
function endScene(tok) {
  if (!tok.done) { tok.heldFor = heldTime(tok); tok.end ??= tok.now(); tok.overAt = performance.now(); tok.done = true; } // (it can end at a click stop: that wait counts too)
  [...tok.sleepers].forEach((f) => f());
}
/** The clock goes on from where it was held. */
function releaseScene(tok) {
  if (tok.frozen == null) return;
  const dur = (performance.now() - tok.frozeAt) / 1000;
  tok.heldFor += dur;
  tok.waits.push({ t: tok.frozen, dur });
  tok.t0 = performance.now() - tok.frozen * 1000;
  tok.frozen = null;
  videosGo(tok);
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
/** Is the scene held at a click stop that a click, → or Space lets go on? */
export const atClickStop = () => !!stopWaiter && !stopWaiter.key && sceneTok === stopWaiter.tok;
const stopHint = (key) => (key ? `press ${keyLabel(key)} to go on` : 'click or → to go on');
export const keyLabel = (k) => (k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k);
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
export async function playScene(sc, { intro = null, before = null } = {}) { // intro: a scene transition playing; the scene waits at its start until it is over; before: the scene that was on the stage
  const tok = (sceneTok = { alive: true, done: false, t0: performance.now() + (intro ? 1e9 : 0), sleepers: new Set(), held: new Set(), frozen: null, frozeAt: 0, heldFor: 0, waits: [], holds: 0, sc, ahead: 0, early: 0, // ahead: click stops not reached yet; early: clicks that came before them
    now: () => (tok.frozen != null ? tok.frozen : Math.max(0, (performance.now() - tok.t0) / 1000)) });
  unfollowAll();
  const fixed = sc.duration > 0 ? +sc.duration : 0;
  // click stops: at each the clock holds until a click or key (like a click in a PowerPoint slide)
  const stops = sceneStops(sc).filter((x) => !fixed || x.t < fixed);
  if (stops.length) videosFollow(tok, { waiting: !!intro, carried: new Set((sc.art || []).filter((p) => before?.art?.some((q) => q.id === p.id && q.file === p.file)).map((p) => p.id)) });
  const upto = (t) => sleepUntil(tok, t);
  const laneList = (sc.lanes || []).filter((l) => actors.get(l.who));
  const ctls = new Map(laneList.map((l) => [l, { cut: false }]));
  let measured = false;
  // the properties: at the start each puppet gets its (keyframed or static) rotation and opacity, and from then on the scene's clock drives whatever is keyframed
  const lays = sceneLayers(sc);
  for (const a of actors.values()) { const L = lays.find((x) => x.key === 'p:' + a.cast.id); a.setProps(L ? puppetProps(L, 0) : {}); applyHabits(a, L?.item); }
  const frame = (t) => {
    for (const L of lays) {
      if (!moves(L.item) && !growsIn(L.art) && !quivers(L.art) && !isNest(L.art) && !hasTextFx(L.art)) continue;
      if (L.kind === 'puppet') { actors.get(L.cast.id)?.setProps(puppetProps(L, t)); continue; }
      const el = artEls.get(L.art.id);
      if (!el) continue;
      const v = artAt(L.art, t), pv = el._prev, g = pv && t < GLIDE ? EASES.inout(t / GLIDE) : 1; // the first moments glide in from where it was (as art that doesn't animate does)
      el.style.transition = 'opacity .4s ease'; // (the frames move it, not a CSS transition)
      placeArt(el, L.art, t, g < 1 ? { ...v, x: pv.x + (v.x - pv.x) * g, y: pv.y + (v.y - pv.y) * g, w: pv.w + (v.w - pv.w) * g, rot: pv.rot + (v.rot - pv.rot) * g } : v);
    }
    drawTransFx(sc, t);
    drawStageEvents(sc, t);
    if (is3) render3d(sc, t); // (the camera, lights, objects and cards, every frame: puppets walk, models play their animations)
  };
  const is3 = has3d(sc), quivers = (p) => p?.chart === 'gauge' && !p.off && bounceOf(p) > 0; // (a gauge's needle is never quite still)
  const animated = is3 || lays.some((L) => moves(L.item) || growsIn(L.art) || quivers(L.art) || isNest(L.art) || hasTextFx(L.art)) || sceneEvents(sc).length > 0 || hasLookTimes(sc) || hasLookAnim(sc);
  const lively = (sc.art || []).some((p) => p.type === 'model' && p.clip !== ''); // (3D models that play their own animation: they go on when the scene is over, until the next one)
  const gauges = (sc.art || []).filter(quivers), looping = sceneEvents(sc).some(eventLoops), looped = (sc.art || []).filter((p) => loopsKeys(p) || (isNest(p) && p.loop && !p.off) || (hasTextFx(p) && !p.off && (p.hidden || p.tfx.some(endless)))); // (these go on too)
  const tick = () => {
    if (!tok.alive) return;
    if (!tok.done) frame(fixed ? Math.min(tok.now(), fixed) : tok.now());
    else if ((lively || gauges.length || looping || looped.length) && running && sceneTok === tok) {
      if (lively) render3dSoon();
      for (const p of new Set([...gauges, ...looped])) { const el = artEls.get(p.id); if (el) placeArt(el, p, tok.end); }
      if (looping) drawStageEvents(sc, tok.end);
    }
    else return;
    requestAnimationFrame(tick);
  };
  if (animated) requestAnimationFrame(tick);
  else drawStageEvents(sc, 0); // (nothing will draw it: the last scene's camera move isn't left on)
  // who is on stage when it starts: no lane, gone; in at 0, stays as it is if it is there, or comes on; in later, gone until then
  for (const a of actors.values()) {
    const lane = laneOf(sc, a.cast.id), seen = a.here && !a.hidden;
    if (!lane || spanIn(lane) > 0) a.setPresence('off', seen && !intro ? 400 : 0);
    else if (seen) a.face(); // (already there: it turns to how it starts this scene)
    if (!lane || spanIn(lane) > 0) continue;
    if (!seen) enterPuppet(a, false, lane, !!intro || rawIn(lane) < 0); // (in before 0: it is already there, no fade)
    else if (a.over && !(sameSpot(a.spot, homeOf(a).spot) && Math.abs(a.scale - homeOf(a).scale) < 0.01)) a.moveTo(homeOf(a).spot, intro ? 'instant' : 'walk', { scale: homeOf(a).scale }); // already on stage: it goes to the place this scene gives it (after a transition, it is there already)
  }
  if (intro) { await intro; if (!tok.alive) return false; tok.t0 = performance.now(); videosGo(tok); } // (the clock starts once the scene is in)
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
  // (at `t`, do it: also what is due at the very moment the scene ends, whose timer may come after the one that ends it)
  const comeOrGo = (t, f) => upto(t).then((ok) => {
    if (!ok && !(tok.alive && tok.end >= t - 1e-6)) return;
    f();
    if (tok.done) render3dSoon(); // (its last frame was drawn without this)
  });
  const cutAt = (x) => (x.out > 0 && (!fixed || x.out < fixed) ? +x.out : Infinity);
  for (const p of sc.art || []) {
    if (spanIn(p) > 0 && (!fixed || p.in < fixed)) comeOrGo(spanIn(p), () => setArtLive(p, true));
    if (cutAt(p) < Infinity) comeOrGo(cutAt(p), () => setArtLive(p, false));
  }
  /** One puppet's clips, each at its time while the puppet is in the scene: one line at a time (the next one cuts off a line still talking),
   *  actions alongside. A clip that plays all the way through is measured, so its length on the timeline is the real one. */
  async function runClips(lane, ctl) {
    const a = actors.get(lane.who), dead = () => !tok.alive || ctl.cut;
    const clips = clipsPlayed(sc, lane);
    let line = null; // the line being spoken
    const measure = (c, began, holds) => { if (tok.holds !== holds) return; c.len = +(tok.now() - began).toFixed(1); c.lenH = clipHash(c); measured = true; }; // (not across a click stop: the clock stood still)
    await Promise.all(clips.map(async (c) => {
      if (!(await upto(c.t)) || dead()) return;
      const text = clipText(c), began = tok.now(), holds = tok.holds;
      if (c.kind === 'act') { if ((await a.puppet.act(text)) && !dead()) measure(c, began, holds); return; }
      const me = (line = {});
      // highlight the word or action being performed, when the Script panel shows this clip
      const off = a.puppet.on('cue', (cue) => { const x = laneEds.find((e) => e.clip === c); if (line === me && tok.alive && x && x.ed.value === c.text) x.ed.follow(cue); });
      const cap = captionLine(a, text, { cfg: clipCaptionCfg(c) }); // (a speech bubble or closed caption: the show's setting, or the line's own)
      try { await speakAs(a, text, { keepActions: true, ...(c.voice ? { voice: c.voice } : {}) }); } finally { off(); cap?.end(); }
      if (line === me && !dead()) { line = null; measure(c, began, holds); }
    }));
    if (!dead()) await a.puppet.actionsDone();
  }
  const goes = new Set(laneList.filter((l) => leavesAt(sc, l) < Infinity)); // (the others with an Out have it at the scene's end: they stop there, but stay on the stage. Asked now: clips are measured as they play)
  async function driveLane(lane) {
    const a = actors.get(lane.who), ctl = ctls.get(lane);
    try {
      if (spanIn(lane) > 0) { if (!(await upto(spanIn(lane)))) return; enterPuppet(a, true, lane); }
      const out = cutAt(lane);
      if (out < Infinity) comeOrGo(out, () => { ctl.cut = true; a.puppet.stop(); if (goes.has(lane)) a.setPresence('off', lane.trans?.out ? 0 : 350); });
      await runClips(lane, ctl);
    } finally { ctl.done = true; }
  }
  try {
    const results = Promise.all(laneList.map(driveLane));
    if (fixed) {
      if (!(await upto(fixed))) return false;
      for (const [l, ctl] of ctls) if (!ctl.done) { ctl.cut = true; actors.get(l.who).puppet.stop(); } // still talking or acting: that's the end
      endScene(tok);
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
    endScene(tok);
    if (animated && tok.alive) frame(fixed ? Math.min(tok.end, fixed) : tok.end); // the last moment
    if (measured) { save(); if (sc === scene) renderTimeline(); }
  }
}
function stopScene() { clearCaptions(); liveEvents.length = 0; drawStageEvents(null); stopWaiter = null; markStop(null); sceneTok.alive = false; sceneTok.sleepers?.forEach((f) => f()); sceneTok.sleepers?.clear(); unfollowAll(); for (const a of actors.values()) a.puppet.stop(); }

// user input while a run is going: next / prev
let inputWaiter = null;
const nextInput = () => new Promise((r) => { inputWaiter = r; });
function sendInput(dir) {
  if (dir === 'next' && stopWaiter && sceneTok === stopWaiter.tok) { if (!stopWaiter.key) stopWaiter.go(); return; } // at a click stop (one waiting for its key ignores the rest)
  if (dir === 'next' && performance.now() - stopLeft < 500) return; // (the second click of a double click that let a stop go)
  if (dir === 'next' && sceneTok.alive && !sceneTok.done && sceneTok.early < sceneTok.ahead) { sceneTok.early++; return; } // a click before the next click stop came: it lets that stop go, not the whole scene
  const w = inputWaiter; inputWaiter = null; w?.(dir);
}

export function stopAll() {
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

/** Play scenes from `start` to the end (`start` itself even if it is hidden, then only those that aren't), moving on by each scene's trigger (or a click / arrow key). */
/** loop (with only): the scene plays again from its start each time it ends, until it is stopped. */
export async function run(start, { present = false, only = false, loop = false } = {}) {
  stopAll();
  const token = ++runToken;
  running = { present, index: start, loop: only && loop };
  document.body.classList.add('running');
  if (!tl.raf) tl.raf = requestAnimationFrame(tlTick);
  if (!only) { syncOver(comp.scenes[start]); resetStage(); }
  let i = start, last = null, plays = 0, playsOf = -1; // plays: times scene playsOf has played through (for its repeat setting); last: the scene on the stage before (a transition comes in from it; presenting, the first comes in from black)
  for (;;) {
  while (token === runToken && i >= 0 && i < comp.scenes.length) {
    const sc = comp.scenes[i];
    running.index = i;
    endSceneTrans();
    const tr = sceneTrans(sc), ghost = tr && sc !== last && (last || present) ? stageSnapshot(!last) : null; // (a still of the scene before, taken before anything changes)
    if (ghost) stageEl.appendChild(ghost);
    const before = last === sc ? null : last; // (the same scene again starts over)
    last = sc;
    if (!present && scene !== sc) selectScene(sc); // the editor follows the run
    showArt(sc, ghost ? { live: true, jump: true } : { fade: 400, live: true });
    markPlaying(i);
    const playing = comp.scenes.filter((s) => !s.hidden || s === sc); // (hidden scenes don't count)
    $('#hud-pos').textContent = `${playing.indexOf(sc) + 1} / ${playing.length}`;
    audio.enter(i);
    const input = nextInput(), began = performance.now();
    let begin = null;
    const played = playScene(sc, { intro: ghost ? new Promise((r) => { begin = r; }) : null, before });
    if (ghost) playSceneTrans(tr, ghost).then(begin);
    const how = await Promise.race([played.then((ok) => (ok ? 'done' : 'stopped')), input]);
    if (token !== runToken) return;
    if (playsOf !== i) { playsOf = i; plays = 0; }
    if (how === 'done') plays++;
    const again = how === 'done' && (sc.repeat === 'forever' || (sc.repeat > 1 && plays < sc.repeat)); // the scene's own repeat: once more, no transition (a click, Space or → still moves on)
    if ((running.loop && (how === 'done' || how === 'stopped')) || again) { // once more, from the start (a scene with nothing in it doesn't spin)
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
    if (go === 'prev') { const p = prevShown(comp.scenes, i - 1); if (p >= 0) i = p; } // (none before: this one again)
    else i = nextShown(comp.scenes, i + 1); // (-1: that was the last)
    playsOf = -1; // (coming back to a scene starts its repeats over)
  }
  if (token !== runToken) return;
  audio.stopAll(only ? 0.8 : 2);
  markPlaying(-1);
  if (present) {
    clearCaptions();
    $('#show-end').hidden = false;
    const r = await nextInput();
    if (token !== runToken || r === 'stop') return;
    $('#show-end').hidden = true;
    if (r === 'prev' && comp.scenes.length) { i = prevShown(comp.scenes, comp.scenes.length - 1); continue; } // back from the end screen to the last scene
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
let preparing = false; // is a show being made ready (behind the loading message)?
let loadCtl = null; // stops the loading, which can go on behind the show after "Start now"
export async function present(from = 0) {
  if (!comp.scenes.length || preparing) return;
  from = startShown(comp.scenes, from);
  if (from < 0) { toast('Every scene is hidden: unhide one to present the show.'); return; }
  editorFlush();
  stopAll();
  document.body.classList.add('presenting');
  // some embedded browsers never answer a full-screen request: after a moment, fill the window instead
  const fs = stageFrame.requestFullscreen ? stageFrame.requestFullscreen({ navigationUI: 'hide' }).then(() => true, () => false) : Promise.resolve(false);
  const screen = Promise.race([fs, wait(700).then(() => false)]).then((ok) => {
    if (!document.body.classList.contains('presenting')) return; // Esc while waiting
    if (!ok && !document.fullscreenElement) document.body.classList.add('fake-fullscreen');
    layoutActors();
  });
  if (!(await prepareShow(from, screen))) return; // Esc while it loaded
  run(from, { present: true });
}
/** Fetch everything the show needs behind a loading message (there until `screen`, going full screen, is done too): true when it can start
 *  (all here, or "Start now"), false if it was called off. */
async function prepareShow(from, screen) {
  const box = $('#show-load'), msg = $('#show-load-msg'), bar = $('#show-load-bar'), skip = $('#show-load-skip');
  loadCtl?.abort(); // (presented again from the start)
  const ctl = (loadCtl = new AbortController());
  preparing = true;
  // the keys belong to the loading screen (behind it is the editor)
  const keys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); exitPresent(); return; }
    e.stopImmediatePropagation();
    if (e.target !== skip || !['Enter', ' '].includes(e.key)) e.preventDefault();
  };
  window.addEventListener('keydown', keys, true);
  skip.hidden = true; bar.value = 0; msg.textContent = 'Getting the show ready…';
  box.hidden = false;
  const slow = setTimeout(() => { skip.hidden = false; }, 3000);
  const skipped = new Promise((r) => { skip.onclick = (e) => { e.stopPropagation(); r(); }; }); // (what is left goes on loading while the show plays)
  const off = new Promise((r) => ctl.signal.addEventListener('abort', r, { once: true }));
  try {
    await Promise.race([skipped, off, preloadShow(from, { speech: sceneSpeech, signal: ctl.signal, onProgress: (n, total) => {
      bar.max = total || 1; bar.value = n;
      if (total) msg.textContent = `Getting the show ready… ${n} of ${total}`;
    } }).catch((e) => console.warn('[present] could not load ahead:', e))]);
    await screen;
    return !ctl.signal.aborted;
  } finally {
    clearTimeout(slow);
    window.removeEventListener('keydown', keys, true);
    box.hidden = true;
    preparing = false;
  }
}
function exitPresent() {
  if (!document.body.classList.contains('presenting')) return;
  loadCtl?.abort();
  stopAll();
  releaseShow();
  document.body.classList.remove('presenting', 'fake-fullscreen');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  showArt(scene); syncOver(scene, { place: true }); // (the puppets too: back to their places and sizes in the selected scene)
  requestAnimationFrame(layoutActors);
}

export const typing = (e) => e.target.closest?.('input, textarea, select, [contenteditable="true"]');
/** Space plays (on a loop) or stops the selected scene while the Timeline panel is the one last clicked. */
let inTimeline = false;
export const timelineSpace = (e) => e.key === ' ' && inTimeline && !typing(e) && !e.metaKey && !e.ctrlKey && !e.altKey;


// ---- audio tracks ----------------------------------------------------------------------------------------------
export const audio = (() => {
  const live = new Map(); // track id → { el, gain, t }
  let active = false; // is a show or scene playing its tracks? (its last scene stays current on the end screen, where they must not start again)
  const spent = new Set(); // tracks that don't loop and have played to the end of their sound: not again until the show stops
  const span = (t) => trackScenes(comp.scenes, t);
  function start(t, from = 0) { // from: seconds into its sound
    const f = soundFiles.find((x) => x.file === t.file);
    if (!f) { console.warn(`[audio] "${t.name}": its sound file is gone`); return; }
    const ctx = ac();
    const el = new Audio(assetSrc(f.url));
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
  /** The scene track t comes in with, playing scene i: its first that isn't skipped. */
  const firstOf = (t, i) => { const a = span(t)[0]; return comp.scenes.findIndex((s, k) => k >= a && (!s.hidden || k === i)); };
  /** Start the tracks that should be playing now, fade out the ones that should not. */
  function sync(i, time) {
    for (const t of comp.tracks) {
      const on = want(t, i, time) && !spent.has(t.id);
      if (on && !live.has(t.id)) start(t, i === firstOf(t, i) && +t.start < 0 ? time - +t.start : 0);
      else if (!on && live.has(t.id)) stop(t.id, +t.fadeOut || 1.5);
    }
    for (const id of [...live.keys()]) if (!comp.tracks.some((t) => t.id === id)) stop(id, 0.3);
  }
  /** Scene i is starting (its clock at 0); the tick below follows its clock from there. */
  function enter(i) { active = true; sync(i, 0); }
  function stopAll(fade = 0.5) { active = false; spent.clear(); for (const id of [...live.keys()]) stop(id, live.get(id).t.fadeOut ? Math.min(fade, +live.get(id).t.fadeOut) : fade); }
  /** A track's settings changed while it plays. */
  function update(t) { const L = live.get(t.id); if (L) { L.t = t; L.el.loop = !!t.loop; ramp(L, 0.2); } }
  // dip tracks under dialogue
  let speaking = false;
  setInterval(() => {
    if (active && running && sceneTok.alive && sceneTok.sc === comp.scenes[running.index]) sync(running.index, sceneTok.now()); // a track's start / end inside a scene
    const now = [...actors.values()].some((a) => a.puppet._speaking) && !mimeMode();
    if (now === speaking) return;
    speaking = now;
    for (const L of live.values()) { L.level = speaking && L.t.duck !== false ? 0.3 : 1; ramp(L, speaking ? 0.25 : 0.8); }
  }, 100);
  return { enter, stopAll, update, span, live };
})();


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupPlayback() {
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) exitPresent(); });
  document.addEventListener('pointerdown', (e) => { inTimeline = !!e.target.closest?.('[data-panel="timeline"]'); }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'F5') { e.preventDefault(); present(e.shiftKey ? sceneIndex() : 0); return; }
    if (e.key === 'Escape' && document.body.classList.contains('presenting')) { e.preventDefault(); exitPresent(); return; }
    if (!running) return;
    if (e.key === 'Escape') { e.preventDefault(); running.present ? exitPresent() : stopAll(); return; }
    if (!running.present && typing(e)) return;
    if (!running.present && timelineSpace(e) && atClickStop()) { e.preventDefault(); e.stopImmediatePropagation(); sendInput('next'); return; } // at a click stop Space goes on, as it does presenting
    if (!running.present && timelineSpace(e)) { e.preventDefault(); e.stopImmediatePropagation(); stopAll(); return; } // (the editor's keys, below, would start it again)
    if (stopWaiter?.key && sceneTok === stopWaiter.tok && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === stopWaiter.key) { e.preventDefault(); stopWaiter.go(); return; } // the key a click stop waits for
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(e.key)) { e.preventDefault(); sendInput('next'); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(e.key)) { e.preventDefault(); sendInput('prev'); }
  });
  stageFrame.addEventListener('click', () => { if (running && !running.only) sendInput('next'); });
  stageFrame.addEventListener('contextmenu', (e) => { if (running?.present) e.preventDefault(); }); // a right click neither moves the show nor opens the browser's menu over it
}
