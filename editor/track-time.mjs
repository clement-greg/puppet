// When an audio track starts and stops: `start` seconds into its first scene (`from`) until `end` seconds into its last (`to`).
// No start: with its first scene; no end: when its last scene is over. (start below 0: it starts that far into its sound.)
// Nothing here touches the page: the timeline, the Scenes panel and the track's settings all move a track's ends through it.

const NEAR = 0.05, r1 = (v) => Math.round(v * 10) / 10; // closer than NEAR to a scene's edge is the edge

/** The scenes track t plays under: [first, last], as indexes. (A scene that is gone counts as the show's first / last.) */
export function trackScenes(scenes, t) {
  let a = scenes.findIndex((s) => s.id === t.from), b = scenes.findIndex((s) => s.id === t.to);
  if (a < 0) a = 0;
  if (b < 0) b = scenes.length - 1;
  return a <= b ? [a, b] : [b, a];
}
/** Start track t at `time` s into scene i. When it stopped before that, it now plays until scene i is over. */
export function startAt(scenes, t, i, time = 0) {
  const b = trackScenes(scenes, t)[1], at = r1(time);
  t.from = scenes[i].id; t.to = scenes[Math.max(i, b)].id;
  if (at >= NEAR) t.start = at; else delete t.start;
  if (i > b || (i === b && +t.end > 0 && +t.end <= at)) delete t.end;
}
/** Stop track t at `time` s into scene i (null: when it is over; 0: when the scene before is). When it started after that, it now starts with that scene. */
export function stopAt(scenes, t, i, time = null) {
  if (time !== null && time < NEAR && i > 0) { i--; time = null; }
  const a = trackScenes(scenes, t)[0], at = time === null ? null : Math.max(0.1, r1(time));
  t.to = scenes[i].id; t.from = scenes[Math.min(i, a)].id;
  if (at !== null) t.end = at; else delete t.end;
  if (i < a || (i === a && at !== null && +t.start >= at)) delete t.start;
}
