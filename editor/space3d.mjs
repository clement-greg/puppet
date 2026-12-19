// 3D space, like After Effects' 3D layers: the camera, where things are, and the matrices that put them on the stage. Plain maths, no DOM and
// no three.js, so it can be read and tested on its own (editor/world3d.mjs draws with it).
//
// The world is measured in stage widths (1 = the stage's width), x to the right, y down, z away from you: the same way round as the stage, so a 3D
// layer at z 0, upright, is drawn exactly where the same layer would be in 2D. Its position (x, y) is the usual fractions of the stage (y a fraction
// of its height, so y in the world is y × height / width), and Position Z, the camera's zoom and the points of interest are % of the stage's width.
// With no camera layer the scene is seen by the default camera: square on, from the zoom's distance in front of the stage, which is what makes z 0
// the stage itself (as in After Effects, where a 3D layer at z 0 looks the same as a 2D one until the camera moves).
//
// Matrices are 4 × 4, column-major arrays of 16 numbers (the order CSS matrix3d() and three.js take).

import { KINDS_3D } from '../shared/catalog.mjs';

/** Kinds of art that are 3D by nature. 3D objects are drawn by three.js; the camera and lights draw nothing (the editor shows a badge for each). */
export const is3dKind = (p) => KINDS_3D.includes(p?.type);
export const isObject3d = (p) => p?.type === 'prim' || p?.type === 'text3d' || p?.type === 'model';
export const isRig3d = (p) => p?.type === 'camera' || p?.type === 'light';
/** Is a layer in 3D space: a 3D kind of art, or a puppet or piece of art with its 3D switch on (item.is3d)? */
export const is3dLayer = (L) => !!L && (L.kind === 'art' ? is3dKind(L.art) || !!L.art.is3d : !!L.item?.is3d);
/** A card: a puppet or a piece of 2D art in 3D space (a flat layer the camera sees at an angle). */
export const isCard3d = (L) => !!L && (L.kind === 'art' ? !is3dKind(L.art) && !!L.art.is3d : !!L.item?.is3d);
/** Does a scene have anything in 3D? */
export const has3d = (sc) => !!sc && ((sc.art || []).some((p) => is3dKind(p) || p.is3d) || (sc.lanes || []).some((l) => l.is3d));

export const DEFAULT_ZOOM = 138.9; // % of the stage's width: the 50 mm lens After Effects starts with
export const NEAR = 0.01, FAR = 200; // stage widths

// ---- matrices ----
export const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
}
export const mulAll = (...ms) => ms.reduce((a, b) => mul(a, b));
export const tr = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const sc = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
const rad = (deg) => ((+deg || 0) * Math.PI) / 180;
export function rotX(deg) { const a = rad(deg), c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
export function rotY(deg) { const a = rad(deg), c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
export function rotZ(deg) { const a = rad(deg), c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
/** A point [x, y, z] through a matrix (with the perspective divide when it has one). */
export function apply(m, [x, y, z]) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
  return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w];
}
/** The direction [x, y, z] through a matrix's rotation (no move). */
export const turn = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
/** The inverse of a rigid matrix (rotation and move only), as a camera's view is. */
export function invertRigid(m) {
  const o = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
  const t = turn(o, [m[12], m[13], m[14]]);
  o[12] = -t[0]; o[13] = -t[1]; o[14] = -t[2];
  return o;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a); return l > 1e-9 ? a.map((v) => v / l) : null; };
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ---- the stage and the world ----
/** A layer's place in the world: x, y as fractions of the stage, z as % of its width (aspect: height / width). */
export const toWorld = (x, y, z, aspect) => [+x || 0, (+y || 0) * aspect, (+z || 0) / 100];

/**
 * The camera: { pos: [x, y, z], poi: [x, y, z] | null (a two-node camera looks at it; null: one-node, looking straight ahead), rx, ry, rz
 * (degrees, turned after it is aimed), zoom (% of the stage's width) }, all in world units. Gives { world (camera → world), view (world →
 * camera), F (the lens: the zoom in stage widths), pos }. Seen from the camera, x is to the right, y down and z ahead.
 */
export function cameraView({ pos, poi = null, rx = 0, ry = 0, rz = 0, zoom = DEFAULT_ZOOM }) {
  let r = [1, 0, 0], d = [0, 1, 0], f = [0, 0, 1];
  const ahead = poi && norm(sub(poi, pos));
  if (ahead) {
    f = ahead;
    r = norm(cross(f, [0, -1, 0])) || [1, 0, 0]; // (straight up or down: keep the stage's right as right)
    d = cross(f, r);
  }
  const aim = [r[0], r[1], r[2], 0, d[0], d[1], d[2], 0, f[0], f[1], f[2], 0, 0, 0, 0, 1];
  const world = mulAll(tr(...pos), aim, rotX(rx), rotY(ry), rotZ(rz));
  return { world, view: invertRigid(world), F: Math.max(0.05, (+zoom || DEFAULT_ZOOM) / 100), pos };
}
/** The default camera: square on to the stage, as far in front of it as its zoom. */
export const defaultCamera = (aspect, zoom = DEFAULT_ZOOM) => cameraView({ pos: [0.5, 0.5 * aspect, -zoom / 100], zoom });

/** Camera space → stage px (W × H): the lens and the perspective divide, as a matrix CSS can use (its z is kept, so the matrix can be inverted). */
export const screenMatrix = (W, H, F) => [F * W, 0, 0, 0, 0, F * W, 0, 0, W / 2, H / 2, 0, 1, 0, 0, 1, 0];
/** Camera space → WebGL clip space (for three.js), with the same lens: x right, y up on the screen, the near and far planes. */
export function clipMatrix(W, H, F, near = NEAR, far = FAR) {
  const A = (far + near) / (far - near), B = (-2 * far * near) / (far - near);
  return [2 * F, 0, 0, 0, 0, -2 * F * (W / H), 0, 0, 0, 0, A, 1, 0, 0, B, 0];
}
/** Where a world point is on the stage (px), and how far ahead of the camera (stage widths; ≤ NEAR is behind it). */
export function project(cam, W, H, p) {
  const c = apply(cam.view, p);
  return { x: W / 2 + (cam.F * W * c[0]) / c[2], y: H / 2 + (cam.F * W * c[1]) / c[2], depth: c[2] };
}

/**
 * A card's matrix: from the stage's px (where the layer is drawn in 2D) to the stage's px as the camera sees it, the layer standing at Position Z
 * and turned by X and Y rotation about its anchor point (ax, ay: stage px). Its own Z rotation, scale and the rest stay in its 2D placement, inside.
 * Gives { m (for matrix3d), depth (of the anchor, stage widths ahead of the camera), behind (the camera can't see it), normal (which way it faces) }.
 */
export function cardMatrix(cam, W, H, { ax, ay, z = 0, rx = 0, ry = 0 }) {
  const a = [ax / W, ay / W, z / 100], turned = mul(rotX(rx), rotY(ry));
  const model = mulAll(tr(...a), turned, tr(-a[0], -a[1], 0), sc(1 / W, 1 / W, 1 / W));
  const depth = apply(cam.view, a)[2];
  return { m: mulAll(screenMatrix(W, H, cam.F), cam.view, model), depth, behind: depth <= NEAR * 4, normal: turn(turned, [0, 0, -1]), at: a };
}
/** A 3D object's matrix in the world: at x, y (fractions of the stage), z (%), turned X, Y then Z (degrees), sized sx, sy, sz (stage widths). three.js
 *  draws models with y up, so it is turned over first (a half turn about x: y up becomes y down, and its front still faces the default camera). */
export const objectMatrix = ({ x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 }, aspect) =>
  mulAll(tr(...toWorld(x, y, z, aspect)), rotX(rx), rotY(ry), rotZ(rz), sc(sx, sy, sz), rotX(180));

/** How lit a card is at a point, facing normal: ambient plus each light's diffuse (both sides of a card take light). lights: [{ type, I (0…), dir (towards
 *  the light, for parallel), pos (point and spot), aim (spot: unit direction it shines), cos (spot: cos of half the cone), soft (spot: 0 to 1) }]. */
export function cardLight(point, normal, lights) {
  let lit = 0;
  for (const l of lights) {
    if (l.type === 'ambient') { lit += l.I; continue; }
    const toL = l.type === 'parallel' ? l.dir : norm(sub(l.pos, point));
    if (!toL) continue;
    let k = Math.abs(dot(normal, toL));
    if (l.type === 'spot') {
      const c = dot(l.aim, toL.map((v) => -v)), inner = l.cos + (1 - l.cos) * (1 - l.soft) * 0.999;
      k *= c <= l.cos ? 0 : c >= inner ? 1 : (c - l.cos) / (inner - l.cos);
    }
    lit += l.I * k;
  }
  return lit;
}
