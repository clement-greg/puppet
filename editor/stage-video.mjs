// The videos on the stage: when they play, and what a scene's click stops do to them.
// In a scene with click stops they follow its clock: a video starts from its beginning when it comes in, and at a stop it stands still on the
// frame for that very moment (the same one every time) until the stop is let go. In a scene without stops they just run.

import { artShown } from './state.mjs';
import { artEls } from './art.mjs';
import { sceneTok } from './playback.mjs';
import { spanIn } from './timeline.mjs';

let clock = null; // { tok, carried: Set of art ids, waiting } while a scene with click stops plays
const live = () => clock && sceneTok === clock.tok && clock.tok.alive && !clock.tok.done;
const standing = () => clock.waiting || clock.tok.frozen != null;
const shownVideos = () => [...artEls.values()].filter((v) => v.tagName === 'VIDEO' && v._shown);
const begin = (v) => { v.play().catch(() => {}); };

/** A video plays while it is shown, and stops (once it has faded out) when it is hidden. */
export function videoPlays(v, on) {
  clearTimeout(v._stop);
  v._shown = on;
  if (!on) { if (!v.paused) v._stop = setTimeout(() => v.pause(), 500); return; }
  if (live()) {
    if (v._from?.tok !== clock.tok || v.paused) anchor(v);
    if (standing()) { v.pause(); return; }
  }
  begin(v);
}
/** Note where in the video it is at this time of the scene: its beginning when it first comes in, else where it was (hidden and shown again, or
 *  going on from the scene before). */
function anchor(v) {
  const { tok, carried } = clock, now = tok.now();
  let from = now;
  if (v._from?.tok !== tok && !carried.has(v.dataset.id)) {
    if (v.currentTime > 0) v.currentTime = 0;
    const at = spanIn(artShown?.art?.find((p) => p.id === v.dataset.id) || {});
    if (now >= at && now - at < 0.5) from = at; // (the timer that brings it in is a little late)
  }
  v._from = { tok, from, at: v.currentTime };
}
/** A scene with click stops starts. carried: the art that was on the stage in the scene before (its videos go on); waiting: a transition is
 *  bringing the scene in, so its videos wait on their first frame, as its clock does. */
export function videosFollow(tok, { carried = new Set(), waiting = false } = {}) {
  clock = { tok, carried, waiting };
  for (const v of shownVideos()) videoPlays(v, true);
}
/** The scene's clock runs (again): so do the videos. */
export function videosGo(tok) {
  if (clock?.tok !== tok) return;
  clock.waiting = false;
  if (live()) shownVideos().forEach(begin);
}
/** The clock is held at a click stop: every video stands on its frame for that moment. */
export function videosHold(tok) {
  if (clock?.tok !== tok) return;
  for (const v of shownVideos()) {
    v.pause();
    if (v.readyState >= 1) toFrame(v, tok);
    else v.addEventListener('loadedmetadata', () => { if (live() && clock.tok === tok && tok.frozen != null && v._shown) toFrame(v, tok); }, { once: true });
  }
}
function toFrame(v, tok) {
  if (v._from?.tok !== tok) return;
  const t = v._from.at + Math.max(0, tok.frozen - v._from.from), d = v.duration;
  v.currentTime = Number.isFinite(d) && d > 0 ? t % d : t; // (they loop)
}
