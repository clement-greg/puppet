// The size and colour of a show's stage. comp.stage = { width?, height?, background? }: px and a #rrggbb colour. A side that isn't there is
// 100%: with neither, the stage is 16:9 and fills the screen; with one, the other keeps its side of 1920 × 1080 and it still fills the screen;
// with both, it is that many px when presented (smaller only if the screen is). No DOM: the editor and the MCP tools both read it.

export const STAGE_W = 1920, STAGE_H = 1080, STAGE_COLOR = '#fdf6ee'; // (the colour is --stage in puppet.css)
export const STAGE_MIN = 100, STAGE_MAX = 7680;

const side = (v) => (Number.isFinite(+v) && +v >= STAGE_MIN && +v <= STAGE_MAX ? Math.round(+v) : null);
/** A show's stage: { width, height (px, or null: 100%), background (or null: the usual one), w, h (its size in px, 100% taken as 1920 or 1080), aspect (w / h), fixed (both are given) } */
export function stageOf(comp) {
  const s = comp?.stage || {}, width = side(s.width), height = side(s.height);
  const w = width ?? STAGE_W, h = height ?? STAGE_H;
  return { width, height, background: /^#[0-9a-f]{6}$/i.test(s.background || '') ? s.background : null, w, h, aspect: w / h, fixed: !!(width && height) };
}
/** What was typed for a side: null for 100% (or nothing), a number of px, or undefined if it is neither. */
export function parseSide(text) {
  const t = String(text ?? '').trim().toLowerCase();
  if (!t || /^100\s*%$/.test(t)) return null;
  const m = /^(\d+(?:\.\d+)?)\s*(?:px)?$/.exec(t);
  return (m && side(m[1])) || undefined;
}
