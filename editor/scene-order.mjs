// Which scenes the show plays, and in what order: every scene but the hidden ones (scene.hidden), which stay in the editor and are skipped.
// Plain functions, no DOM and no editor state. All take and give indexes in the show's whole list of scenes; -1: there is none.

/** The first scene from i on that the show plays. */
export const nextShown = (scenes, i) => scenes.findIndex((s, k) => k >= i && !s.hidden);
/** The last scene up to i that the show plays. */
export const prevShown = (scenes, i) => scenes.findLastIndex((s, k) => k <= i && !s.hidden);
/** Where a show asked to start at scene i starts: there or, when it is hidden, at the next one that isn't (none after it: the last before it). */
export function startShown(scenes, i) {
  const k = nextShown(scenes, i);
  return k >= 0 ? k : prevShown(scenes, i);
}
/** The scene that plays before scene sc, or null. */
export const sceneBefore = (scenes, sc) => scenes[prevShown(scenes, scenes.indexOf(sc) - 1)] || null;
