// Drawing a scene's 3D layers: 3D objects (primitives, 3D text, glTF models) with three.js, the camera and the lights, and puppets and 2D art
// with their 3D switch on (cards: their own element, put in the camera's view by a CSS matrix3d). See editor/space3d.mjs for the space itself.
//
// Like After Effects, 2D layers keep their place in the layer order; a run of 3D layers next to each other in it is sorted by how far each is from
// the camera, so a puppet can walk in front of a cube and behind another. 3D objects next to each other after sorting share one canvas (drawn in one
// pass: they hide each other properly and cast shadows on each other), so a scene with many objects costs about the same as one with a few; a card
// between them splits them. An object with effects, a blend mode or a transition playing gets a canvas of its own, which the CSS filter is put on.
// three.js is loaded the first time a scene has 3D in it, and its canvas is never on the page: each layer canvas is a 2D copy of a pass.

import { FONTS_3D, PRIMS, XPROPS, propOn } from '../shared/catalog.mjs';
import {
  DEFAULT_ZOOM, FAR, NEAR, apply, cameraView, cardLight, cardMatrix, clipMatrix, defaultCamera, has3d, is3dKind, isCard3d, isObject3d, isRig3d, objectMatrix, project, toWorld,
} from './space3d.mjs';
import { masksSoon } from './masks.mjs';
import { actors, actorsEl, stageEl } from './stage.mjs';
import { artAt, artEls, artFile, sceneLayers } from './art.mjs';
import { valueAt, scaleAt, transFilter } from '../app.js';
import { drawArtSel, fxFilter, stageT } from './svg-filters.mjs';
import { isAnimated, transClip } from './animation.mjs';
import { artShown } from './state.mjs';
import { heldTime, running } from './playback.mjs';

let THREE = null, loaders = null, loading = null, failed = false;
const G = { renderer: null, scene: null, camera: null, rig: null, ray: null, objs: new Map(), lights: new Map(), canvases: [], wraps: new Map(), gizmo: new Map(), cam: null, groups: [] };

/** Load three.js (and its loaders), once. The scene is drawn again when it is here. */
export function load3d() {
  if (!loading) {
    loading = Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js'), import('three/addons/loaders/FontLoader.js'), import('three/addons/geometries/TextGeometry.js'), import('three/addons/utils/SkeletonUtils.js')])
      .then(([t, gltf, font, text, skel]) => { THREE = t; loaders = { GLTFLoader: gltf.GLTFLoader, FontLoader: font.FontLoader, TextGeometry: text.TextGeometry, clone: skel.clone }; setup(); render3dSoon(); })
      .catch((e) => { failed = true; THREE = null; console.warn('[3d] 3D can\'t be drawn (three.js did not load, or there is no WebGL):', e); }); // (THREE off again: the rest of the scene is drawn without its 3D objects)
  }
  return loading;
}
/** What a scene's 3D objects are waiting for, for a picture of it: 'loading' (three.js, a model or a font), 'failed' (3D can't be drawn here), or null (all in). */
export function state3d(sc = artShown) {
  const objs = (sc?.art || []).filter(isObject3d), bodies = (sc?.lanes || []).map((l) => actors.get(l.who)?.body).filter(Boolean);
  if (bodies.some((b) => !b.loaded && !b.failed)) return 'loading';
  if (!objs.length && !bodies.length) return null;
  if (bodies.some((b) => b.failed)) return 'failed';
  if (!objs.length && !bodies.some((b) => b.in3d)) return null;
  if (failed) return 'failed';
  return !THREE || objs.some((p) => { const e = G.objs.get(p.id); return !e || (!e.ready && !e.failed); }) ? 'loading' : null;
}
function setup() {
  const r = (G.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }));
  r.setClearColor(0x000000, 0);
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  r.shadowMap.autoUpdate = false;
  G.scene = new THREE.Scene();
  G.camera = new THREE.PerspectiveCamera();
  G.camera.matrixAutoUpdate = false; G.camera.matrixWorldAutoUpdate = false; // (its matrices are ours: see space3d.mjs)
  G.camera.near = NEAR; G.camera.far = FAR;
  G.ray = new THREE.Raycaster();
  // the lights a scene with no light layers is seen in: soft light from above, and a key light from the top left in front (no shadows)
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a7a66, 1.25), key = new THREE.DirectionalLight(0xffffff, 1.9);
  key.position.set(-1, -1.5, -2.2); key.target.position.set(0.5, 0.3, 0);
  hemi.position.set(0, -1, 0); // (y is down: the sky is up the screen)
  G.rig = [hemi, key, key.target];
  for (const o of G.rig) G.scene.add(o);
}

// ---- when to draw: at once (a playing scene's frame), or once on the next frame (an edit, the playhead) ----
let raf = 0;
let idleAt = 0;
/** gently: a 3D puppet standing about in the editor, which is drawn at up to 30 frames a second. */
export function render3dSoon(gently = false) {
  if (raf) return;
  if (gently === true) { const now = performance.now(); if (now - idleAt < 30 || !THREE) return; idleAt = now; }
  raf = requestAnimationFrame(() => { raf = 0; render3d(); });
}

// ---- reading a layer at time t ----
const presence = (el) => (!el || el.hidden || el.classList.contains('off') || el.classList.contains('layer-off') ? 'off' : el.classList.contains('ghost') ? 'ghost' : 'on');
const num = (v, d) => (Number.isFinite(+v) ? +v : d);
function rigValues(L, t, aspect) {
  const p = L.art, v = artAt(p, t), lk = v.look || {}, z = valueAt(L, 'z', t);
  return { p, v, lk, pos: toWorld(v.x, v.y, z, aspect), aim: toWorld(num(lk.tx, 50) / 100, num(lk.ty, 50) / 100, num(lk.tz, 0), aspect), rx: valueAt(L, 'rotX', t), ry: valueAt(L, 'rotY', t), rz: v.rot };
}
/** The camera the scene is seen through at t: the front-most camera layer that is in the scene then (as After Effects takes the top one), or the default. */
function cameraAt(lays, t, W, H) {
  const aspect = H / W;
  for (let i = lays.length - 1; i >= 0; i--) {
    const L = lays[i];
    if (L.kind !== 'art' || L.art.type !== 'camera' || presence(artEls.get(L.art.id)) !== 'on') continue;
    const r = rigValues(L, t, aspect);
    return { ...cameraView({ pos: r.pos, poi: L.art.aim === 'free' ? null : r.aim, rx: r.rx, ry: r.ry, rz: r.rz, zoom: num(r.lk.zoom, DEFAULT_ZOOM) }), id: L.art.id };
  }
  return defaultCamera(aspect);
}
/** The light layers in the scene at t, as the cards' lighting reads them (see cardLight), with what three.js needs. */
function lightsAt(lays, t, W, H) {
  const aspect = H / W, out = [];
  for (const L of lays) {
    if (L.kind !== 'art' || L.art.type !== 'light' || presence(artEls.get(L.art.id)) !== 'on') continue;
    const r = rigValues(L, t, aspect), type = L.art.light || 'spot', I = Math.max(0, num(r.lk.intensity, 100)) / 100;
    const toward = norm3([r.pos[0] - r.aim[0], r.pos[1] - r.aim[1], r.pos[2] - r.aim[2]]) || [0, -1, 0];
    out.push({ id: L.art.id, p: L.art, type, I, color: r.lk.color || '#ffffff', pos: r.pos, target: r.aim, dir: toward, aim: toward.map((x) => -x),
      cone: num(r.lk.cone, 60), cos: Math.cos(((num(r.lk.cone, 60) / 2) * Math.PI) / 180), soft: num(r.lk.feather, 40) / 100, shadows: !!L.art.shadows, dark: num(r.lk.shadowDark, 60) / 100 });
  }
  return out;
}
const norm3 = (a) => { const l = Math.hypot(...a); return l > 1e-9 ? a.map((x) => x / l) : null; };

// ---- 3D objects ----
const geoCache = new Map();
function primGeometry(shape) {
  if (geoCache.has(shape)) return geoCache.get(shape);
  const T = THREE, g = {
    cube: () => new T.BoxGeometry(1, 1, 1, 2, 2, 2),
    sphere: () => new T.SphereGeometry(0.5, 48, 32),
    cylinder: () => new T.CylinderGeometry(0.5, 0.5, 1, 48, 1),
    cone: () => new T.ConeGeometry(0.5, 1, 48, 1),
    torus: () => new T.TorusGeometry(0.36, 0.14, 24, 64),
    pyramid: () => new T.ConeGeometry(0.6, 1, 4, 1).rotateY(Math.PI / 4),
    plane: () => new T.PlaneGeometry(1, 1),
  }[shape] || (() => new T.BoxGeometry(1, 1, 1));
  const geo = g();
  geoCache.set(shape, geo);
  return geo;
}
const fonts = new Map();
function font3d(key, bold) {
  const name = `${FONTS_3D.some(([k]) => k === key) ? key : 'helvetiker'}_${bold ? 'bold' : 'regular'}`;
  if (!fonts.has(name)) fonts.set(name, new Promise((res, rej) => new loaders.FontLoader().load(`vendor/three/fonts/${name}.typeface.json`, res, undefined, rej)));
  return fonts.get(name);
}
const models = new Map(); // url → Promise<gltf>
export function loadModel(url) {
  if (!models.has(url)) {
    const p = new Promise((res, rej) => new loaders.GLTFLoader().load(url, res, undefined, rej));
    models.set(url, p);
    p.catch(() => models.delete(url)); // (it can be tried again)
  }
  return models.get(url);
}
/** What a scene's 3D layers need, to be loaded before it plays: [[key, job]]. */
export function warm3d(sc) {
  if (!has3d(sc)) return [];
  const jobs = [['three.js', () => load3d()]];
  for (const p of sc.art || []) {
    if (p.type === 'text3d') jobs.push([`font3d ${p.font} ${!!p.bold}`, () => load3d().then(() => font3d(p.font, p.bold))]);
    const f = p.type === 'model' && artFile(p.file);
    if (f) jobs.push([f.url, () => load3d().then(() => loadModel(f.url))]);
  }
  return jobs;
}
/** The animations a model file has (names), once three.js and the file have loaded. */
export async function modelClips(file) {
  const f = artFile(file);
  if (!f) return [];
  await load3d();
  try { return (await loadModel(f.url)).animations.map((a) => a.name || 'Animation'); } catch { return []; }
}
const matOf = (p) => (p.unlit ? new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }));
/** What a 3D object is built from: when it changes, the object is built again (keyframed values change it in place instead). */
const objSig = (p) => JSON.stringify(p.type === 'prim' ? [p.type, p.shape, !!p.unlit] : p.type === 'text3d' ? [p.type, p.text, p.font, !!p.bold, +(+p.bevel || 0).toFixed(1), !!p.unlit] : [p.type, p.file, artFile(p.file)?.url]);
function buildObject(p) {
  const e = { sig: objSig(p), root: new THREE.Group(), ready: false, mats: [], mixer: null, clips: [], id: p.id };
  e.root.matrixAutoUpdate = false;
  e.root.userData.id = p.id;
  const mesh = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.userData.id = p.id; e.mats.push(mat); return m; };
  if (p.type === 'prim') { e.root.add(mesh(primGeometry(p.shape), matOf(p))); e.ready = true; }
  else if (p.type === 'text3d') {
    font3d(p.font, p.bold).then((font) => {
      if (G.objs.get(p.id) !== e) return;
      const b = Math.max(0, num(p.bevel, 4)) / 100;
      const geo = new loaders.TextGeometry(String(p.text || ' '), { font, size: 1, depth: 1, curveSegments: 6, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b * 0.6, bevelSegments: 3 });
      geo.computeBoundingBox(); geo.center();
      const bb = geo.boundingBox, w = Math.max(1e-3, bb.max.x - bb.min.x);
      geo.scale(1 / w, 1 / w, 1 / w); // (its width is 1, as a picture's; its depth, as deep as the letters are tall, is scaled by Depth when it is drawn)
      e.root.add(mesh(geo, matOf(p))); e.ready = true; render3dSoon();
    }, (err) => { e.failed = true; console.warn('[3d] font did not load:', err); });
  } else if (p.type === 'model') {
    const f = artFile(p.file);
    if (f) loadModel(f.url).then((gltf) => {
      if (G.objs.get(p.id) !== e) return;
      const inner = loaders.clone(gltf.scene), box = new THREE.Box3().setFromObject(inner), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
      const k = 1 / Math.max(size.x, size.y, size.z, 1e-6);
      const holder = new THREE.Group();
      inner.position.sub(mid);
      holder.scale.setScalar(k); // (its biggest side is 1: Scale sizes it as a fraction of the stage's width)
      holder.add(inner);
      inner.traverse((o) => {
        o.userData.id = p.id;
        if (!o.isMesh) return;
        o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone(); // (its own, so its opacity is its own)
        for (const m of [o.material].flat()) e.mats.push(m);
      });
      e.root.add(holder);
      e.clips = gltf.animations;
      if (e.clips.length) e.mixer = new THREE.AnimationMixer(inner);
      e.ready = true; render3dSoon();
    }, (err) => { e.failed = true; console.warn(`[3d] model ${p.file} did not load:`, err); });
    else e.failed = true; // (not in the art library)
  }
  G.scene.add(e.root);
  return e;
}
function dropObject(id) {
  const e = G.objs.get(id);
  if (!e) return;
  G.scene.remove(e.root);
  if (e.body) { G.objs.delete(id); return; } // (a 3D puppet's: it is still the puppet's own)
  e.root.traverse((o) => { if (o.isMesh && o.geometry && ![...geoCache.values()].includes(o.geometry)) o.geometry.dispose(); });
  for (const m of e.mats) m.dispose();
  G.objs.delete(id);
}
/** Put a 3D puppet in the space, standing where its card would: its own size, and turned about its anchor point. Gives what styleSolo needs. */
function poseBody(L, a, t, W, H) {
  const id = 'p:' + L.cast.id, b = a.body, q = a.live(), p = a.props || {}, tr = p.tr || {}, s = q.h / W, k = tr.scale ?? 1;
  let e = G.objs.get(id);
  if (e && e.body !== b) { dropObject(id); e = null; } // (another show's, or its puppet was replaced: this one may still be loading)
  if (b.loaded && !e) { e = { id, body: b, root: b.root, ready: true, mats: [], mixer: null, clips: [] }; b.root.traverse((o) => { o.userData.id = id; }); G.scene.add(b.root); G.objs.set(id, e); }
  if (e) {
    if (b.root.parent !== G.scene) G.scene.add(b.root);
    b.pose();
    const m = objectMatrix({ x: q.x / W, y: q.y / H, z: valueAt(L, 'z', t), rx: valueAt(L, 'rotX', t), ry: valueAt(L, 'rotY', t), rz: (+p.rot || 0) + (tr.rot || 0), sx: s * (p.sx ?? 1) * (tr.sx ?? 1) * k, sy: s * (p.sy ?? 1) * (tr.sy ?? 1) * k, sz: s * k }, H / W);
    b.root.matrix.fromArray(m).multiply(new THREE.Matrix4().makeTranslation((q.fx - q.x) / q.h, -(q.fy - q.y) / q.h - (tr.sink || 0), 0)); // (from its anchor point to its feet)
    b.root.matrixWorldNeedsUpdate = true;
  }
  return { e, v: { x: q.x / W, y: q.y / H, fx: p.fx, tr, op: q.op * Math.max(0, (p.opacity ?? 100) / 100) * (tr.op ?? 1), hue: L.cast.hue || 0, blend: p.blend || '' } };
}
/** The 3D puppets that are drawn in the space (the others draw themselves on their own canvas). */
function claimBodies(keys) {
  for (const a of actors.values()) {
    if (!a.body) continue;
    const on = keys.has('p:' + a.cast.id);
    if (on === !!a.body.in3d) continue;
    a.body.in3d = on;
    a.body.canvas.style.display = on ? 'none' : '';
    a.svg.classList.toggle('in-space', on);
    if (!on) dropObject('p:' + a.cast.id);
  }
}
/** Put a 3D object where it is at t, as it looks then. */
function poseObject(e, L, t, aspect, look) {
  const p = L.art, v = artAt(p, t), s = scaleAt(L, t), lk = v.look || {}, depth = p.type === 'text3d' ? Math.max(0.01, num(lk.depth, 30) / 100) : 1;
  const m = objectMatrix({ x: v.x, y: v.y, z: valueAt(L, 'z', t), rx: valueAt(L, 'rotX', t), ry: valueAt(L, 'rotY', t), rz: v.rot + (v.tr?.rot || 0), sx: s.x * (p.flip ? -1 : 1) * (v.tr?.scale ?? 1), sy: s.y * (v.tr?.scale ?? 1), sz: s.size * depth * (valueAt(L, 'scaleZ', t) / 100) * (v.tr?.scale ?? 1) }, aspect);
  e.root.matrix.fromArray(m);
  e.root.matrixWorldNeedsUpdate = true;
  const op = Math.max(0, Math.min(1, (v.opacity / 100) * (v.tr?.op ?? 1) * (look === 'ghost' ? 0.28 : 1)));
  const own = (k) => p[XPROPS[k].field] !== undefined || isAnimated(p, k); // (a model keeps its own materials until Metal or Roughness is set)
  for (const mat of e.mats) {
    if (p.type !== 'model' && lk.color) mat.color?.set(lk.color);
    if (mat.isMeshStandardMaterial && (p.type !== 'model' || own('metal'))) mat.metalness = num(lk.metal, 10) / 100;
    if (mat.isMeshStandardMaterial && (p.type !== 'model' || own('rough'))) mat.roughness = num(lk.rough, 45) / 100;
    const see = op < 0.999;
    if (mat.transparent !== see) { mat.transparent = see; mat.needsUpdate = true; }
    mat.opacity = op;
  }
  e.root.traverse((o) => { if (o.isMesh) { o.castShadow = p.castShadow !== false; o.receiveShadow = p.acceptShadow !== false; } });
  if (e.mixer && e.clips.length && p.clip !== '') {
    const clip = e.clips.find((c) => c.name === p.clip) || e.clips[0];
    const act = e.mixer.clipAction(clip);
    if (!act.isRunning()) { e.mixer.stopAllAction(); act.play(); }
    e.mixer.setTime(Math.max(0, t + (running ? heldTime() : 0) - (+p.in || 0)) * num(p.clipSpeed, 1)); // (it doesn't stop at a click stop, or when the scene is over)
  } else e.mixer?.stopAllAction();
  return v;
}

// ---- lights (three.js) ----
const LIGHT_POWER = { ambient: 1, spot: 2.6, point: 2.6, parallel: 2.4 };
function poseLights(list) {
  const seen = new Set();
  for (const l of list) {
    seen.add(l.id);
    let e = G.lights.get(l.id);
    if (e && e.type !== l.type) { dropLight(l.id); e = null; }
    if (!e) {
      const T = THREE, obj = l.type === 'ambient' ? new T.AmbientLight() : l.type === 'point' ? new T.PointLight(0xffffff, 1, 0, 0) : l.type === 'parallel' ? new T.DirectionalLight() : new T.SpotLight(0xffffff, 1, 0, Math.PI / 6, 0.4, 0);
      e = { type: l.type, obj };
      G.scene.add(obj);
      if (obj.target) G.scene.add(obj.target);
      if (obj.shadow) { obj.shadow.mapSize.set(1024, 1024); obj.shadow.bias = -0.0004; obj.shadow.normalBias = 0.002; }
      G.lights.set(l.id, e);
    }
    const o = e.obj;
    o.color.set(l.color);
    o.intensity = l.I * LIGHT_POWER[l.type];
    if (l.type === 'ambient') continue;
    o.position.set(...l.pos);
    if (o.target) { o.target.position.set(...l.target); o.target.updateMatrixWorld(); }
    if (l.type === 'spot') { o.angle = Math.min(Math.PI / 2 - 0.01, (l.cone / 2) * (Math.PI / 180)); o.penumbra = l.soft; }
    o.castShadow = l.shadows;
    if (o.shadow) {
      o.shadow.intensity = l.dark;
      const c = o.shadow.camera;
      if (l.type === 'parallel') { c.left = c.bottom = -1.5; c.right = c.top = 1.5; }
      if (Math.abs(l.dir[1]) > 0.9) c.up.set(0, 0, 1); else c.up.set(0, 1, 0); // (a light straight overhead can't look along its own up)
      c.near = 0.01; c.far = 30; c.updateProjectionMatrix();
    }
  }
  for (const id of [...G.lights.keys()]) if (!seen.has(id)) dropLight(id);
  for (const o of G.rig) o.visible = !list.length; // (light layers: only they light the scene, as in After Effects)
}
function dropLight(id) { const e = G.lights.get(id); if (!e) return; G.scene.remove(e.obj); if (e.obj.target) G.scene.remove(e.obj.target); e.obj.dispose?.(); G.lights.delete(id); }

// ---- cards: a puppet or 2D art in 3D space ----
function wrapFor(key, el) {
  let w = G.wraps.get(key);
  if (!w) { w = document.createElement('div'); w.className = 'space3d'; w.dataset.key = key; actorsEl.appendChild(w); G.wraps.set(key, w); }
  if (el && el.parentNode !== w) w.appendChild(el);
  return w;
}
function unwrap(key) {
  const w = G.wraps.get(key);
  if (!w) return;
  for (const c of [...w.children]) actorsEl.appendChild(c);
  w.remove();
  G.wraps.delete(key);
}
const cardEl = (L) => (L.kind === 'art' ? artEls.get(L.art.id) : actors.get(L.cast.id)?.wrap);
/** Its anchor point on the stage (px): where it turns about. */
function cardAnchor(L, t, W, H) {
  if (L.kind === 'art') { const v = artEls.get(L.art.id)?._v || artAt(L.art, t); return [v.x * W, v.y * H]; }
  const b = actors.get(L.cast.id)?.box();
  return b ? [b.px, b.py] : [W / 2, H / 2];
}

// ---- the layer canvases ----
function layerCanvas(i, W, H, pr) {
  let c = G.canvases[i];
  if (!c) { c = document.createElement('canvas'); c.className = 'stage-3d'; c.ctx = c.getContext('2d'); G.canvases[i] = c; }
  if (!c.isConnected) actorsEl.appendChild(c);
  const w = Math.round(W * pr), h = Math.round(H * pr);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}
/** An object that needs its own canvas, for what CSS does to it: effects, a blend mode, a transition, a mask. */
const solo = (L, v) => !!(L.item.mask || L.art?.blend || v.blend || v.hue || v.op < 0.999 || Object.keys(v.fx || {}).length || (v.tr && Object.keys(v.tr).length));

/** Take everything 3D off the stage (a scene with none, or three.js gone). */
function clear3d() {
  for (const k of [...G.wraps.keys()]) unwrap(k);
  for (const c of G.canvases) c.remove();
  for (const id of [...G.objs.keys()]) dropObject(id);
  if (THREE) for (const id of [...G.lights.keys()]) dropLight(id);
  claimBodies(new Set());
  G.groups = [];
  G.cam = null;
}

/**
 * Draw the scene's 3D at t (seconds on its clock): place the cards, pose the objects, the camera and the lights, sort each run of 3D layers by depth,
 * and set every layer's stacking (2D ones too: their place in the layer order).
 */
export function render3d(sc = artShown, t = stageT()) {
  const W = stageEl.clientWidth, H = stageEl.clientHeight;
  if (!sc || !has3d(sc) || !W || !H) { clear3d(); return; }
  if (!THREE && !failed) load3d();
  const lays = sceneLayers(sc), aspect = H / W;
  const cam = (G.cam = cameraAt(lays, t, W, H));
  const lights = lightsAt(lays, t, W, H);
  // cards
  const cards = new Set(), bodies = new Set();
  const runs = [], order = []; // order: what is stacked, back to front: { el } | { run }
  let run = null;
  for (const L of lays) {
    const el = L.kind === 'art' ? artEls.get(L.art.id) : actors.get(L.cast.id)?.wrap;
    if (L.kind === 'art' && isRig3d(L.art)) continue; // (badges, on top: see below)
    if (L.kind === 'art' ? !is3dKind(L.art) && !L.art.is3d : !L.item?.is3d) { run = null; if (el) order.push({ el }); continue; }
    if (!run) { run = []; runs.push(run); order.push({ run }); }
    if (isCard3d(L)) {
      if (!el) continue;
      cards.add(L.key);
      const w = wrapFor(L.key, el), [ax, ay] = cardAnchor(L, t, W, H);
      const c = cardMatrix(cam, W, H, { ax, ay, z: valueAt(L, 'z', t), rx: valueAt(L, 'rotX', t), ry: valueAt(L, 'rotY', t) });
      w.style.visibility = c.behind ? 'hidden' : '';
      if (!c.behind) w.style.transform = `matrix3d(${c.m.map((n) => +n.toPrecision(9)).join(',')})`;
      const a = L.kind === 'puppet' ? actors.get(L.cast.id) : null;
      if (a?.body && !failed) { // (a 3D puppet: the card is only there to be clicked and measured, it stands there itself)
        bodies.add(L.key);
        w.style.filter = '';
        const { e, v } = THREE ? poseBody(L, a, t, W, H) : { e: null, v: { tr: {}, op: 1 } }, off = presence(el) === 'off' || !a.here && v.op < 0.01 || c.behind;
        if (e) e.root.visible = !off;
        run.push({ obj: L, e, v, card: w, depth: c.depth, solo: solo(L, v), hidden: off });
        continue;
      }
      w.style.filter = lights.length ? `brightness(${Math.max(0, Math.min(2.5, cardLight(c.at, c.normal, lights))).toFixed(3)})` : '';
      run.push({ el: w, depth: c.depth });
    } else if (isObject3d(L.art)) {
      const look = presence(el);
      let v = null, e = null;
      if (THREE) {
        e = G.objs.get(L.art.id);
        if (e && e.sig !== objSig(L.art)) { dropObject(L.art.id); e = null; }
        if (!e) { e = buildObject(L.art); G.objs.set(L.art.id, e); }
        v = poseObject(e, L, t, aspect, look);
        e.root.visible = look !== 'off' && e.ready;
      } else v = artAt(L.art, t);
      const depth = apply(cam.view, toWorld(v.x, v.y, valueAt(L, 'z', t), aspect))[2];
      run.push({ obj: L, e, v, depth, solo: solo(L, v), hidden: look === 'off' || depth <= NEAR });
    }
  }
  claimBodies(bodies);
  for (const k of [...G.wraps.keys()]) if (!cards.has(k) || !G.wraps.get(k).firstChild) unwrap(k);
  // the objects of each run, far to near: neighbours share a canvas
  const groups = [];
  for (const o of order) {
    if (!o.run) continue;
    o.run.sort((a, b) => b.depth - a.depth);
    const flat = [];
    for (const it of o.run) {
      if (!it.obj) { flat.push(it); continue; }
      const last = flat[flat.length - 1];
      if (last?.group && !last.solo && !it.solo) last.group.push(it);
      else { const g = { group: [it], solo: it.solo }; flat.push(g); groups.push(g); }
    }
    o.run.splice(0, o.run.length, ...flat);
  }
  // stacking: every layer in order; 3D runs in depth order
  let z = 1;
  for (const o of order) {
    if (o.el) { o.el.style.zIndex = String(z++); continue; }
    for (const it of o.run) { if (it.el) it.el.style.zIndex = String(z++); else { it.z = z++; for (const g of it.group) if (g.card) g.card.style.zIndex = String(it.z); } }
  }
  G.groups = groups;
  placeBadges(lays, cam, W, H);
  masksSoon(); // (their cards and canvases, and the stacking)
  if (!THREE) return;
  poseLights(lights);
  drawGroups(groups, cam, W, H);
  // objects no longer in the scene
  const ids = new Set([...(sc.art || []).filter(isObject3d).map((p) => p.id), ...bodies]);
  for (const id of [...G.objs.keys()]) if (!ids.has(id)) dropObject(id);
  if (!document.body.classList.contains('running')) drawArtSel(); // (the selection outline: where the camera now sees it)
}
function drawGroups(groups, cam, W, H) {
  const r = G.renderer, pr = Math.min(devicePixelRatio || 1, 2, 2560 / W);
  if (r.getPixelRatio() !== pr) r.setPixelRatio(pr);
  const sz = r.getSize(new THREE.Vector2());
  if (sz.x !== W || sz.y !== H) r.setSize(W, H, false);
  const c = G.camera;
  c.matrixWorld.fromArray(cam.world); c.matrixWorldInverse.fromArray(cam.view);
  c.projectionMatrix.fromArray(clipMatrix(W, H, cam.F)); c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  const live = groups.filter((g) => g.group.some((it) => !it.hidden && it.e?.ready));
  const all = [...G.objs.values()], shown = new Map(all.map((e) => [e, e.root.visible]));
  // shadows: worked out once, with every object in place, and used by every pass
  r.shadowMap.needsUpdate = true;
  if (live.length > 1 && [...G.lights.values()].some((l) => l.obj.castShadow)) {
    r.setScissorTest(true); r.setScissor(0, 0, 1, 1);
    r.render(G.scene, c);
    r.setScissorTest(false);
  }
  let n = 0;
  for (const g of live) {
    const mine = new Set(g.group.map((it) => it.e));
    for (const e of all) e.root.visible = shown.get(e) && mine.has(e);
    r.render(G.scene, c);
    const cv = layerCanvas(n++, W, H, pr);
    cv.ctx.clearRect(0, 0, cv.width, cv.height);
    cv.ctx.drawImage(r.domElement, 0, 0, cv.width, cv.height);
    cv.style.zIndex = String(g.z);
    cv.dataset.ids = g.group.map((it) => it.obj.key).join(' ');
    styleSolo(cv, g, cam, W, H);
  }
  for (const e of all) e.root.visible = shown.get(e);
  for (let i = n; i < G.canvases.length; i++) G.canvases[i].remove();
}
/** A picture of one 3D object as the camera sees it now, alone and cropped to it (for the effect explorer): a PNG data URL, or null. */
export function snapshot3d(id) {
  const e = G.objs.get(id), r = G.renderer, L = artShown && sceneLayers(artShown).find((q) => q.kind === 'art' && q.art.id === id);
  if (!THREE || !r || !e?.ready || !L) return null;
  const b = box3d(L);
  if (!b) return null;
  const all = [...G.objs.values()], shown = new Map(all.map((o) => [o, o.root.visible]));
  for (const o of all) o.root.visible = o === e;
  r.render(G.scene, G.camera);
  for (const o of all) o.root.visible = shown.get(o);
  const k = r.domElement.width / (stageEl.clientWidth || 1), pad = 6, x = Math.max(0, (b.cx - b.w / 2 - pad) * k), y = Math.max(0, (b.cy - b.h / 2 - pad) * k);
  const w = Math.min(r.domElement.width - x, (b.w + pad * 2) * k), h = Math.min(r.domElement.height - y, (b.h + pad * 2) * k);
  if (!(w > 1 && h > 1)) return null;
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
  c.getContext('2d').drawImage(r.domElement, x, y, w, h, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}
/** What CSS does to an object with a canvas of its own: its effects, blend mode and transition (moved about its middle on the stage). */
function styleSolo(cv, g, cam, W, H) {
  const it = g.solo ? g.group[0] : null, v = it?.v, tr = v?.tr || {};
  if (!it) { cv.style.filter = cv.style.mixBlendMode = cv.style.clipPath = cv.style.transform = cv.style.opacity = ''; return; }
  const at = project(cam, W, H, toWorld(v.x, v.y, valueAt(it.obj, 'z', stageT()), H / W));
  cv.style.opacity = v.op < 0.999 ? String(+v.op.toFixed(3)) : '';
  cv.style.filter = [v.hue ? `hue-rotate(${v.hue}deg)` : '', fxFilter(v.fx || {}, 100, cv), transFilter(tr, cv)].filter(Boolean).join(' ');
  cv.style.mixBlendMode = it.obj.art?.blend || v.blend || '';
  cv.style.transformOrigin = `${at.x}px ${at.y}px`;
  cv.style.transform = tr.dx || tr.dy ? `translate(${((tr.dx || 0) * W).toFixed(2)}px, ${((tr.dy || 0) * H).toFixed(2)}px)` : '';
  cv.style.clipPath = transClip(tr, undefined, W, H) || '';
}

// ---- the camera and light badges (the editor only: CSS hides them while a scene plays) ----
function placeBadges(lays, cam, W, H) {
  let n = 0;
  for (const L of lays) {
    if (L.kind !== 'art' || !isRig3d(L.art)) continue;
    const el = artEls.get(L.art.id);
    if (!el) continue;
    let x = 22 + 34 * n++, y = 22, M = 14;
    if (L.art.type === 'light') {
      const r = rigValues(L, stageT(), H / W), q = project(cam, W, H, r.pos);
      if (q.depth > NEAR) { x = Math.min(W - M, Math.max(M, q.x)); y = Math.min(H - M, Math.max(M, q.y)); }
      else y = H - M;
      n--;
    }
    el.style.left = x + 'px'; el.style.top = y + 'px';
    el.style.zIndex = '100000';
    el.classList.toggle('active-cam', L.art.type === 'camera' && cam.id === L.art.id);
  }
}

// ---- the editor: picking and outlining 3D layers ----
/** The 3D object (or 3D puppet) under a point on the screen (client px), with its stacking: { id (its art's), puppet (its cast id), z }, or null. */
export function pick3d(clientX, clientY) {
  if (!THREE || !G.groups.length) return null;
  const r = stageEl.getBoundingClientRect(), W = stageEl.clientWidth, H = stageEl.clientHeight, k = r.width / (W || 1);
  const x = (clientX - r.left) / k, y = (clientY - r.top) / k;
  G.ray.setFromCamera(new THREE.Vector2((x / W) * 2 - 1, 1 - (y / H) * 2), G.camera);
  let best = null;
  for (const g of G.groups) for (const it of g.group) {
    if (it.hidden || !it.e?.ready) continue;
    const hit = G.ray.intersectObject(it.e.root, true)[0];
    if (hit && (!best || g.z > best.z || (g.z === best.z && hit.distance < best.dist))) best = { id: it.obj.key, z: g.z, dist: hit.distance };
  }
  if (!best) return null;
  const id = best.id.slice(2);
  return best.id[0] === 'p' ? { puppet: id, z: best.z } : { id, z: best.z };
}
/** Where a 3D layer is drawn on the stage (px), upright (the outline the editor draws): see layerBox. */
export function box3d(L) {
  const W = stageEl.clientWidth, H = stageEl.clientHeight;
  const out = (x0, y0, x1, y1) => { const w = Math.max(4, x1 - x0), h = Math.max(4, y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; return { cx, cy, px: cx, py: cy, w, h, W0: w, H0: h, rot: 0, sx: 1, sy: 1, ax: 0.5, ay: 0.5 }; };
  if (L.kind === 'art' && isObject3d(L.art)) {
    const e = G.objs.get(L.art.id);
    if (!THREE || !e?.ready || !G.cam || !e.root.visible && presence(artEls.get(L.art.id)) === 'off') return null;
    e.root.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(e.root);
    if (b.isEmpty()) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const cx of [b.min.x, b.max.x]) for (const cy of [b.min.y, b.max.y]) for (const cz of [b.min.z, b.max.z]) {
      const q = project(G.cam, W, H, [cx, cy, cz]);
      if (q.depth <= NEAR) continue;
      x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
    }
    return Number.isFinite(x0) ? out(x0, y0, x1, y1) : null;
  }
  const el = L.kind === 'art' ? artEls.get(L.art.id) : actors.get(L.cast.id)?.svg;
  if (!el || el.hidden || el.closest('.space3d')?.style.visibility === 'hidden') return null;
  const r = stageEl.getBoundingClientRect(), k = r.width / (W || 1), b = el.getBoundingClientRect();
  if (!b.width && !b.height) return null;
  return out((b.left - r.left) / k, (b.top - r.top) / k, (b.right - r.left) / k, (b.bottom - r.top) / k);
}
/** The stacking of an element on the stage (its card's, inside one). */
export const zOf = (el) => +((el?.closest?.('.mask-group') || el?.closest?.('.space3d') || el)?.style.zIndex || 0);

// ---- labels ----
export { label3d } from '../shared/catalog.mjs';
/** Every property that belongs to this kind of 3D layer, besides the four and the 3D ones (Position Z, X and Y rotation): for its panel. */
export const props3dOf = (p) => Object.keys(XPROPS).filter((k) => XPROPS[k].on && propOn(XPROPS[k], p));
