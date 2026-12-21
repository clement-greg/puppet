// The body of a 3D puppet: its glTF model, its bones turned each frame to what the puppet (ModelPuppet in puppet.js) is doing: the mouth to its lip-sync
// frame, lids and eyes to its blinks and gaze, brows to its expression, arms, legs, head and body to its gestures and poses, over the model's own
// animations (its "Idle" between actions, any other as an [action]).
//
// Drawn one of two ways: flat, on a canvas of its own inside the puppet's element (draw), so moves, effects and transitions work as for any puppet; or as
// an object in the scene's 3D space, when its 3D switch is on (editor/world3d.mjs places body.root there). Bones are found by name: see bones3d.mjs.
// This file stands alone (render.html uses it too): it imports nothing of the editor's.

import { findBones } from './bones3d.mjs';

let THREE = null, clone = null, Loader = null, loading = null;
const models = new Map(); // url → Promise<gltf>
async function three() {
  loading ||= Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js'), import('three/addons/utils/SkeletonUtils.js')]).then(([t, g, s]) => { THREE = t; Loader = g.GLTFLoader; clone = s.clone; });
  await loading;
}
function load(url) {
  if (!models.has(url)) { const p = new Promise((res, rej) => new Loader().load(url, res, undefined, rej)); p.catch(() => models.delete(url)); models.set(url, p); }
  return models.get(url);
}

/** The stand-in drawing's measures (EdgarPuppet.modelSvg): a figure FIG units tall, its feet at y FEET. The canvas is this much bigger all round, for raised arms. */
export const FIG = 440, FEET = 478;
const PAD = { x: 200, top: 130, bottom: 40 }, BOXH = 500;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t, RAD = Math.PI / 180;

// ---- the drawn mouth, for a model whose mouth can't open: a shape laid on the face, one for each mouth frame ----
// In half mouth widths: w its half width, up and down from the lip line, curve how far the corners lift; teeth: top and bottom rows' height; tongue: its height
const MOUTHS = {
  small: { w: 0.5, up: 0.08, down: 0.2, teeth: [0.07, 0] },
  AH: { w: 0.66, up: 0.16, down: 0.72, teeth: [0.15, 0], tongue: 0.26 },
  OH: { w: 0.46, up: 0.24, down: 0.56, teeth: [0, 0], tongue: 0.16 },
  OO: { w: 0.28, up: 0.16, down: 0.3, teeth: [0, 0] },
  EE: { w: 0.82, up: 0.12, down: 0.32, curve: 0.08, teeth: [0.14, 0.1] },
  FV: { w: 0.6, up: 0.08, down: 0.14, teeth: [0.15, 0] },
  laugh: { w: 0.95, up: 0.06, down: 0.78, curve: 0.26, teeth: [0.18, 0], tongue: 0.28 },
  pout: { w: 0.34, up: 0.12, down: 0.12, teeth: [0, 0] },
  grimace: { w: 0.84, up: 0.16, down: 0.26, curve: -0.12, teeth: [0.21, 0.21] },
  grin: { w: 0.98, up: 0.06, down: 0.42, curve: 0.28, teeth: [0.24, 0.16] },
};
const CORNERS = { laugh: 1, grin: 1, EE: 0.3, frown: -1, grimace: -0.5, pout: -0.3 }; // how far each frame lifts the corners of the mouth
// shape keys (morph targets) for each frame, the first the model has: the frame's own name, Oculus / Ready Player Me visemes, VRM vowels, ARKit
const MORPHS = {
  small: ['viseme_dd', 'viseme_nn', 'ih', 'i', 'mouthopen', 'jawopen'], AH: ['viseme_aa', 'aa', 'ah', 'a', 'jawopen', 'mouthopen'], OH: ['viseme_o', 'oh', 'o', 'mouthfunnel', 'jawopen', 'mouthopen'],
  OO: ['viseme_u', 'ou', 'oo', 'u', 'mouthpucker', 'mouthopen', 'jawopen'], EE: ['viseme_e', 'ee', 'e', 'mouthstretch', 'jawopen', 'mouthopen'], FV: ['viseme_ff', 'fv', 'mouthrolllower', 'viseme_dd'],
  laugh: ['laugh', 'joy', 'fun', 'viseme_aa', 'jawopen', 'mouthopen'], grin: ['grin', 'mouthsmile', 'happy', 'viseme_e'], frown: ['frown', 'mouthfrown', 'sorrow'], pout: ['pout', 'mouthpucker'], grimace: ['grimace', 'mouthstretch', 'viseme_ss'],
};

export class Body3d {
  /** Loads the model at url. puppet: the ModelPuppet it is the body of; model: the manifest's (box, turn, bones). ready resolves (true, or false: it did not load). */
  constructor(url, puppet, model = {}) {
    this.puppet = puppet; this.model = model; this.loaded = false; this.failed = false; this.dead = false;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'body3d';
    const vb = puppet.svg.viewBox.baseVal, W = vb.width;
    this.W = W;
    Object.assign(this.canvas.style, { position: 'absolute', pointerEvents: 'none', left: `${(-PAD.x / W) * 100}%`, top: `${(-PAD.top / BOXH) * 100}%`, width: `${((W + 2 * PAD.x) / W) * 100}%`, height: `${((BOXH + PAD.top + PAD.bottom) / BOXH) * 100}%` });
    this.ready = three().then(() => load(url)).then((g) => { if (!this.dead) { this._build(g); this.loaded = true; } return this.loaded; })
      .catch((e) => { this.failed = true; console.warn(`[puppets] the 3D model ${url} did not load:`, e); return false; });
  }

  _build(gltf) {
    const T = THREE, inner = (this.inner = clone(gltf.scene));
    this.root = new T.Group(); this.root.matrixAutoUpdate = false; // where it is in the world (flat: at the origin)
    this.lean = new T.Group(); this.fig = new T.Group(); this.turner = new T.Group();
    this.root.add(this.lean); this.lean.add(this.fig); this.fig.add(this.turner); this.turner.add(inner);
    this.turner.rotation.y = (+this.model.turn || 0) * RAD;
    this.fig.updateMatrixWorld(true);
    // 1 unit = its height; its feet at the origin
    const box = new T.Box3();
    this.meshes = [];
    this.fig.traverse((o) => { if (o.isMesh) { this.meshes.push(o); o.frustumCulled = false; o.castShadow = o.receiveShadow = true; box.expandByObject(o, true); } });
    const size = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3());
    this.h = Math.max(size.y, 1e-6);
    this.fig.scale.setScalar(1 / this.h);
    this.fig.position.set(-mid.x / this.h, -box.min.y / this.h, -mid.z / this.h);
    // the bones (GLTFLoader takes the dots out of names: the ones in the file are in userData)
    const byName = new Map(), skinned = this.meshes.some((m) => m.isSkinnedMesh);
    inner.traverse((o) => { if (o.isBone || !skinned) { const n = o.userData.name || o.name; if (n && !byName.has(n)) byName.set(n, o); } });
    const found = findBones([...byName.keys()], this.model.bones || {});
    this.b = Object.fromEntries(Object.entries(found).map(([k, n]) => [k, byName.get(n)]).filter(([, o]) => o));
    this.rest = new Map(Object.values(this.b).map((o) => [o, { p: o.position.clone(), q: o.quaternion.clone() }]));
    this._morphs();
    if (!this.mouthMorphs && !this.b.jaw && this.b.head) this._drawnMouth();
    // its animations: all in one mixer, weighed against each other (see _clips)
    this.mixer = new T.AnimationMixer(inner);
    this.acts = new Map();
    for (const c of gltf.animations) { const a = this.mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); this.acts.set(c.name, { a, w: 0, t: 0, dur: c.duration }); }
    const idle = (this.model.clips || []).find((c) => /^(idle|breathe|breathing|rest|standing)$/i.test(c.action) || /^idle/i.test(c.action));
    this.idle = idle ? this.acts.get(idle.clip) : null;
    this.moved = new Map(); // bone → what the mixer last gave it, put back before it runs again (it skips a bone whose value it thinks is unchanged)
    inner.traverse((o) => { if (o.isBone || !skinned && o !== inner) this.moved.set(o, { p: o.position.clone(), q: o.quaternion.clone() }); });
    // where each animation puts the hips (they, or what holds them, are what a walk moves), for _place
    this.carry = [];
    for (let o = this.b.hips; o && o !== inner.parent; o = o.parent) this.carry.push({ o, p: o.position.toArray(), unit: this.h / (new T.Vector3().setFromMatrixScale(this._rel(o.parent)).x || 1) });
    for (const { name, tracks } of gltf.animations) this.acts.get(name).walk = this.carry.map(({ o }) => tracks.find((k) => k.name === `${o.name}.position`)?.createInterpolant());
    this.playing = null; // { c, t }: the animation of its own that is on, and where it has got to
    this.pull = { L: [0, 0], R: [0, 0] };
    this.last = 0;
  }

  /** How many of a bone's parent's own units make the figure's height. */
  unitsOf(o) { return (this.hipUnits ||= this.h / (new THREE.Vector3().setFromMatrixScale(this._rel(o.parent)).x || 1)); }

  // ---- the face ----
  _morphs() {
    this.morph = new Map(); // lower-case name → [[mesh, index]]
    for (const m of this.meshes) for (const [n, i] of Object.entries(m.morphTargetDictionary || {})) { const k = n.toLowerCase().replace(/^.*[.:](?=\w)/, '').replace(/^mouth[-_](?=(small|ah|oh|oo|ee|fv|laugh|frown|pout|grimace|grin)$)/, ''); (this.morph.get(k) || this.morph.set(k, []).get(k)).push([m, i]); }
    const has = (k) => ['', 'left', '_l', 'l'].some((s) => this.morph.has(k + s)), pick = {};
    for (const [f, list] of Object.entries(MORPHS)) { const k = [f.toLowerCase(), ...list].find(has); if (k) pick[f] = k; }
    this.mouthMorphs = pick.AH || pick.OH ? pick : null;
    this.blinkMorph = [['eyeblinkright', 'blink_r', 'blinkright', 'eyesclosed', 'blink'], ['eyeblinkleft', 'blink_l', 'blinkleft', 'eyesclosed', 'blink']].map((l) => l.find((k) => this.morph.has(k))); // (viewer's left is its right)
    this.mouthW = {};
  }
  _setMorph(k, v) { for (const s of ['', 'left', 'right', '_l', '_r']) for (const [m, i] of this.morph.get(k + s) || []) m.morphTargetInfluences[i] = v; }

  /** A mouth for a model that has none that opens: the frames' shapes, laid on a smooth surface fitted to the face, on the head bone. */
  _drawnMouth() {
    const T = THREE, { head } = this.b, L = this.b['mouth.L'], R = this.b['mouth.R'], v = new T.Vector3();
    const at = (o) => new T.Vector3().setFromMatrixPosition(this._rel(o));
    const c = new T.Vector3(); let hw;
    // the skin round where the mouth is, in the model's own units, seen from the front
    const pts = [], skin = new T.Color(0, 0, 0); let nSkin = 0;
    const each = (fn) => { for (const m of this.meshes) { const M = this._rel(m), pos = m.geometry.attributes.position; if (/hair|eye|lash|brow|teeth|tongue|beard|glass|hat/i.test(m.name + (m.material?.name || ''))) continue; for (let i = 0; i < pos.count; i++) { m.getVertexPosition(i, v); v.applyMatrix4(M); fn(v, m, i); } } };
    if (L && R) { const a = at(L), b = at(R); hw = Math.abs(a.x - b.x) / 2; c.addVectors(a, b).multiplyScalar(0.5); }
    else { // no bones to say where: the lower part of the front of the head
      const H = at(head), b = new T.Box3(), top = this.h; let lo = Infinity;
      each((p) => { if (p.y > H.y) b.expandByPoint(p); });
      if (b.isEmpty()) return;
      lo = Math.min(H.y, b.min.y); hw = (b.max.x - b.min.x) * 0.17; c.set((b.min.x + b.max.x) / 2, lo + (Math.max(b.max.y, lo + 1e-3) - lo) * 0.24, 0);
      if (!(hw > 0) || hw > top * 0.2) return;
    }
    if (!(hw > 1e-6)) return;
    if (L && R) c.y += hw * 0.12; // (the corners hang a little lower than the lips' middle)
    // front-most points on a grid, then z = a + bx + cy + dx² + exy + fy² through them
    const N = 13, grid = new Map(), cell = (hw * 2.4) / N;
    each((p, m, i) => {
      const x = p.x - c.x, y = p.y - c.y;
      if (Math.abs(x) > hw * 1.2 || y > hw * 0.6 || y < -hw * 1.2) return;
      const k = `${Math.round(x / cell)},${Math.round(y / cell)}`, g = grid.get(k);
      if (!g || p.z > g[2]) { const col = m.geometry.attributes.color, base = m.material?.color; grid.set(k, [x, y, p.z, col ? [col.getX(i), col.getY(i), col.getZ(i)] : base ? [base.r, base.g, base.b] : null]); }
    });
    for (const g of grid.values()) { pts.push(g); if (g[3] && Math.abs(g[0]) < hw) { skin.r += g[3][0]; skin.g += g[3][1]; skin.b += g[3][2]; nSkin++; } }
    if (pts.length < 8) return;
    const row = (x, y) => [1, x / hw, y / hw, (x * x) / hw / hw, (x * y) / hw / hw, (y * y) / hw / hw];
    let use = pts, k = null;
    for (let pass = 0; pass < 3; pass++) { // (points far behind the fit, the inside of the head or the neck, are left out)
      k = solve(use.map(([x, y]) => row(x, y)), use.map((p) => p[2]));
      if (!k) return;
      const res = use.map((p) => p[2] - dot(k, row(p[0], p[1])));
      const keep = use.filter((_, i) => Math.abs(res[i]) < hw * [0.6, 0.35, 0.2][pass]);
      if (keep.length < 8) break;
      use = keep;
    }
    k = solve(use.map(([x, y]) => row(x, y)), use.map((p) => p[2])) || k;
    const bumps = use.filter(([x, y]) => Math.abs(x) < hw * 0.8 && y < hw * 0.3).map((p) => p[2] - dot(k, row(p[0], p[1]))).sort((a, b) => a - b);
    const lift = clamp(bumps[Math.floor(bumps.length * 0.97)] || 0, 0, hw * 0.16) + hw * 0.02;
    const onFace = (x, y, off) => new T.Vector3(c.x + x * hw, c.y + y * hw, dot(k, row(x * hw, y * hw)) + lift + off * hw);
    if (nSkin) skin.multiplyScalar(1 / nSkin); else skin.setRGB(0.6, 0.35, 0.28);
    const mat = (color, rough = 0.6) => new T.MeshStandardMaterial({ color, roughness: rough, side: T.DoubleSide });
    const mats = { lip: mat(skin.clone().multiply(new T.Color(0.62, 0.36, 0.34))), dark: mat(new T.Color('#2a0a0c'), 0.9), teeth: mat(new T.Color('#f3ecdc'), 0.35), tongue: mat(new T.Color('#b0484c'), 0.5) };
    const back = this._rel(head).invert();
    this.mouths = {};
    for (const [f, s] of Object.entries(MOUTHS)) {
      const g = new T.Group();
      g.visible = false;
      // the outline by angle, bent up or down at the corners; grow widens it, floor and ceil cut it flat (the teeth, the tongue)
      const shape = (grow, off, mt, { floor = -9, ceil = 9 } = {}) => {
        const RINGS = 6, SEG = 48, verts = [], idx = [];
        for (let r = 0; r <= RINGS; r++) for (let i = 0; i < SEG; i++) {
          const a = (i / SEG) * Math.PI * 2, q = r / RINGS, co = Math.cos(a), si = Math.sin(a);
          const x = Math.sign(co) * Math.abs(co) ** 0.85 * (s.w + grow) * q, y0 = clamp((si > 0 ? si * (s.up + grow) : si * (s.down + grow)) * q, floor, ceil);
          const p = onFace(x, y0 + (s.curve || 0) * (x / s.w) ** 2, off).applyMatrix4(back);
          verts.push(p.x, p.y, p.z);
          if (r) { const A = (r - 1) * SEG + i, B = (r - 1) * SEG + ((i + 1) % SEG); idx.push(A, A + SEG, B, B, A + SEG, B + SEG); }
        }
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.Float32BufferAttribute(verts, 3)); geo.setIndex(idx); geo.computeVertexNormals();
        const m = new T.Mesh(geo, mt); m.frustumCulled = false; g.add(m);
      };
      shape(0.075, 0, mats.lip);
      shape(0, 0.018, mats.dark);
      if (s.tongue) shape(-0.06, 0.03, mats.tongue, { ceil: -s.down + s.tongue });
      if (s.teeth[0]) shape(-0.025, 0.036, mats.teeth, { floor: s.up - s.teeth[0] });
      if (s.teeth[1]) shape(-0.025, 0.036, mats.teeth, { ceil: -s.down + s.teeth[1] });
      head.add(g);
      this.mouths[f] = g;
    }
    this.mouthHalf = hw;
  }

  // ---- bones, in the figure's own directions (x its left, which is the viewer's right; y up; z towards the viewer) ----
  _rel(o) { const m = new THREE.Matrix4(); for (let n = o; n && n !== this.fig; n = n.parent) { if (n.matrixAutoUpdate) n.updateMatrix(); m.premultiply(n.matrix); } return m; }
  /** Turn a bone by q, given in the figure's directions. */
  _turn(o, q) { if (!o) return; const P = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(this._rel(o.parent))); o.quaternion.premultiply(P.clone().invert().multiply(q).multiply(P)); }
  _euler(o, x, y, z) { if (o && (x || y || z)) this._turn(o, new THREE.Quaternion().setFromEuler(new THREE.Euler(x * RAD, y * RAD, z * RAD, 'ZYX'))); }
  /** Move a bone by (x, y, z), in the model's units, in the figure's directions. */
  _move(o, x, y, z) { if (!o) return; const m = new THREE.Matrix3().setFromMatrix4(this._rel(o.parent)).invert(); o.position.add(new THREE.Vector3(x, y, z).applyMatrix3(m)); }
  /** Point a limb's bone the way `angle` says (outward from the body: 90 hangs down, 180 sideways, 270 up) and `fwd` degrees to the front, by weight w. */
  _aim(o, child, sx, angle, fwd, w) {
    if (!o || w < 0.002) return;
    const T = THREE, from = new T.Vector3().setFromMatrixPosition(this._rel(o));
    const to = child ? new T.Vector3().setFromMatrixPosition(this._rel(child)) : null, d = to?.sub(from);
    if (!d || d.lengthSq() < 1e-12) return;
    d.normalize();
    // from where it is to hanging down, then round the front-to-back axis: the hand turns over the same way however the model stands
    const down = new T.Quaternion().setFromUnitVectors(d, new T.Vector3(0, -1, 0)), z = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), (angle - 90) * sx * RAD);
    const dir = new T.Vector3(0, -1, 0).applyQuaternion(z), q = z.multiply(down);
    if (fwd) { const ax = new T.Vector3().crossVectors(dir, new T.Vector3(0, 0, 1)).normalize(); q.premultiply(new T.Quaternion().setFromAxisAngle(ax, fwd * RAD)); }
    const was = o.quaternion.clone();
    this._turn(o, q);
    if (w < 0.998) { const full = o.quaternion.clone(); o.quaternion.copy(was).slerp(full, w); }
  }

  /** How far apart two moments of its animations stand (null: at rest on its spot), as a fraction of its height. */
  _apart(a, b) {
    const at = (m, i) => m?.c.walk[i]?.evaluate(m.t) || this.carry[i].p;
    return this.carry.reduce((d, { unit }, i) => { const p = [...at(a, i)], q = at(b, i); return d + Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / unit; }, 0);
  }

  /** The model's own animations at this moment: the one an action plays, eased in and out of the idle. Returns how much of it there is (0 to 1). */
  _clips(dt) {
    for (const [o, m] of this.moved) { o.position.copy(m.p); o.quaternion.copy(m.q); }
    const now = this.puppet.clip, k = 1 - Math.exp(-dt * 9);
    // one that starts or ends somewhere else (a walk out of a door) cuts there: eased, it would slide across the stage
    const c = now && this.acts.get(now.clip), next = c ? { c, t: Math.min(now.t, c.dur - 1e-3) } : null;
    if (next?.c !== this.playing?.c && this._apart(this.playing, next) > 0.2) for (const o of this.acts.values()) o.w = o === next?.c ? 1 : 0;
    this.playing = next;
    let sum = 0;
    for (const [name, c] of this.acts) {
      if (c === this.idle && now?.clip !== name) continue;
      const on = now?.clip === name;
      if (on) c.t = Math.min(now.t, c.dur - 1e-3);
      c.w = lerp(c.w, on ? 1 : 0, k);
      if (c.w < 0.004 && !on) c.w = 0;
      sum += c.w;
    }
    if (this.idle && this.puppet.clip?.clip !== this.idle.a.getClip().name) { this.idle.w = Math.max(0, 1 - sum); this.idle.t = ((this.puppet._vt || 0) / 1000) % this.idle.dur; }
    const total = Math.max(1, sum);
    for (const c of this.acts.values()) { c.a.setEffectiveWeight(c.w / total); c.a.time = c.t; }
    if (this.acts.size) this.mixer.update(0);
    for (const [o, m] of this.moved) { m.p.copy(o.position); m.q.copy(o.quaternion); }
    return Math.min(1, sum);
  }

  /** Turn every bone to what the puppet is doing now. */
  pose() {
    const P = this.puppet, b = this.b, now = performance.now(), dt = clamp((now - this.last) / 1000, 0, 0.1);
    this.last = now;
    const own = this._clips(dt), mine = 1 - own; // (an animation of the model's own moves all of it: the rest keeps out of its way)
    const h = P._head, R = P._root, look = P._look, face = P.face;
    this.lean.position.set(R.x / 483, -R.y / 483, 0);
    this.lean.rotation.z = -R.rot * RAD;
    // body and head
    const breath = this.idle || !P.opts.idle ? 0 : Math.sin(((P._vt || 0) / 1000) * 1.6);
    this._euler(b.chest || b.spine, breath * 1.1 * mine, 0, 0);
    this._euler(b.head, (h.fy * 1.7 + look.y * 5 - face.energy * 3) * mine, (h.fx * 2.2 + look.x * 9) * mine, -h.tilt * 1.3 * mine);
    // an animation that walks it off its spot leaves the drawn shadow behind: that fades
    const sh = P.el.shadow, hp = b.hips && this.rest.get(b.hips)?.p;
    if (sh && hp) sh.style.opacity = (0.2 * clamp(1.15 - (b.hips.position.distanceTo(hp) / this.unitsOf(b.hips)) * 5, 0, 1)).toFixed(3);
    // arms: the viewer's left arm is the model's right
    for (const L of Object.values(P.limbs)) {
      const S = L.right ? 'L' : 'R', sx = L.right ? 1 : -1, A = L.ang;
      if (L.arm) {
        const up = b[`upperArm.${S}`], fore = b[`foreArm.${S}`], hand = b[`hand.${S}`], w = Math.max(L.on, this.idle ? 0 : mine);
        const inward = clamp((82 - (A.a + A.b)) / 60, 0, 1), out = clamp((A.a + A.b - 170) / 70, 0, 1); // (across the body: in front of it, not through it; raised: the palm to the front)
        this._aim(up, fore, sx, A.a, 6 + inward * 22, w);
        this._aim(fore, hand, sx, A.a + A.b, 10 + inward * 42, w);
        if (hand && w > 0.002) this._handTurn(fore, hand, sx, out * 88 * w, A.h * w);
      } else {
        const thigh = b[`thigh.${S}`], shin = b[`shin.${S}`], foot = b[`foot.${S}`];
        const bend = Math.acos(clamp(1 - (A.lift / 483) / 0.24, 0.05, 1)) / RAD; // (a shorter leg: the knee comes up to the front)
        this._euler(thigh, -bend, 0, -A.turn); this._euler(shin, bend * 1.15, 0, 0); this._euler(foot, -A.foot, 0, 0);
      }
    }
    // eyes, lids and brows ([0]: the viewer's left, the model's right)
    ['R', 'L'].forEach((S, i) => {
      const eye = b[`eye.${S}`], lid = b[`lid.${S}`], brow = b[`brow.${S}`], open = P.eyesOpen[i];
      this._mix(eye, mine); this._euler(eye, look.y * 13 * mine, look.x * 20 * mine, 0);
      if (eye && open < 0.3) this._move(eye, 0, 0, -0.004 * this.h * (1 - open / 0.3) * mine); // (shut: back a little, so its glint doesn't show through the lid)
      if (lid) { this._mix(lid, mine); this._euler(lid, clamp((1 - open) * 60, -9, 60) * mine, 0, 0); }
      if (brow) { this._mix(brow, mine); this._move(brow, 0, -face.browY * 0.0006 * this.h * mine, 0); this._euler(brow, 0, 0, (i ? 1 : -1) * face.browRot * mine); }
      const k = this.blinkMorph[i];
      if (k) for (const [m, j] of this.morph.get(k)) m.morphTargetInfluences[j] = clamp(1 - open, 0, 1);
    });
    this._mouth(dt, own);
  }
  /** Take a bone back to rest by w: an animation's own face gives way to the puppet's. */
  _mix(o, w) { const r = o && this.rest.get(o); if (!r || !w) return; o.position.lerp(r.p, w); o.quaternion.slerp(r.q, w); }
  _handTurn(fore, hand, sx, twist, h) {
    const T = THREE, a = new T.Vector3().setFromMatrixPosition(this._rel(fore)), d = new T.Vector3().setFromMatrixPosition(this._rel(hand)).sub(a).normalize();
    if (twist) this._turn(hand, new T.Quaternion().setFromAxisAngle(d, -sx * twist * RAD));
    if (h) this._turn(hand, new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), sx * h * RAD));
  }
  _mouth(dt, own) {
    const P = this.puppet, f = P._frame, b = this.b, k = 1 - Math.exp(-dt * 30), open = window.EdgarPuppet.OPENNESS[f] ?? 0;
    const speaks = P._speaking || P._manual || P._tagMouth || f !== 'rest' ? 1 : 0; // (at rest, an animation's own mouth is left alone)
    this.jaw = lerp(this.jaw || 0, open, k);
    this.corner = lerp(this.corner || 0, CORNERS[f] || 0, 1 - Math.exp(-dt * 18));
    if (this.mouthMorphs) {
      for (const key of new Set(Object.values(this.mouthMorphs))) {
        const want = this.mouthMorphs[f] === key ? (/^(jawopen|mouthopen)$/.test(key) ? Math.max(0.25, open) * 0.8 : 1) : 0;
        this.mouthW[key] = lerp(this.mouthW[key] || 0, want, k);
        this._setMorph(key, this.mouthW[key]);
      }
    }
    if (b.jaw && !this.mouthMorphs) this._euler(b.jaw, this.jaw * 17, 0, 0);
    const shape = this.mouths?.[f] ? f : null;
    if (this.mouths) for (const [n, g] of Object.entries(this.mouths)) g.visible = n === shape;
    if (b['mouth.L'] && b['mouth.R']) {
      const u = this.mouthHalf || 0.02 * this.h, w = Math.max(speaks, 1 - own), tuck = shape ? clamp(1.05 - MOUTHS[shape].w, 0.15, 0.7) : 0; // (behind a drawn mouth, the model's own closed one is drawn in)
      for (const [S, sx] of [['L', 1], ['R', -1]]) { const o = b[`mouth.${S}`]; this._mix(o, w); this._move(o, -sx * tuck * u * w, (shape ? 0.3 * u : this.corner * 0.42 * u) * w, shape ? -0.12 * u * w : 0); }
    }
  }

  // ---- drawn flat, on its own canvas ----
  /** Draw it as it stands, seen square on, onto its canvas. scale: how big the canvas is on the screen, in device px per CSS px. */
  draw(scale = 1) {
    const cv = this.canvas, cw = cv.offsetWidth, ch = cv.offsetHeight;
    if (!this.loaded || !cw || !ch) return;
    const k = Math.min(scale, 2200 / Math.max(cw, ch)), w = Math.max(2, Math.round((cw * k) / 8) * 8), hh = Math.max(2, Math.round((w * ch) / cw));
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
    this.pose();
    drawFlat(this, (this.ctx ||= cv.getContext('2d')), w, hh);
  }
  /** Draw it with everything where it is heading, for a still picture. */
  settle(scale) { for (let i = 0; i < 30; i++) { this.last = performance.now() - 100; this.pose(); } this.last = performance.now(); this.draw(scale); }
  destroy() {
    this.dead = true;
    this.canvas.remove();
    this.root?.removeFromParent();
    if (this.mouths) for (const g of Object.values(this.mouths)) g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    this.inner?.traverse((o) => o.skeleton?.dispose?.());
  }
}

/** The least-squares answer of A x = y (a few unknowns), or null. */
function solve(A, y) {
  const n = A[0].length, M = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (_, j) => A.reduce((s, r) => s + r[i] * r[j], 0) + (i === j ? 1e-6 : 0)), A.reduce((s, r, q) => s + r[i] * y[q], 0)]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    if (Math.abs(M[p][i]) < 1e-12) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const q = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= q * M[i][c]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

// ---- the flat view: one renderer for all of them ----
const F = { r: null, scene: null, cam: null, w: 0, h: 0, failed: false };
function drawFlat(body, ctx, w, h) {
  if (F.failed) return;
  const T = THREE;
  if (!F.r) {
    try { F.r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch (e) { F.failed = true; body.failed = true; console.warn('[puppets] 3D puppets can\'t be drawn (no WebGL):', e); return; }
    F.r.setClearColor(0x000000, 0);
    F.scene = new T.Scene();
    const hemi = new T.HemisphereLight(0xffffff, 0xa89884, 2.1), key = new T.DirectionalLight(0xfff4e6, 2.7), rim = new T.DirectionalLight(0xdfe9ff, 0.7);
    key.position.set(-1.2, 2, 2.4); rim.position.set(2, 1.5, -2);
    F.scene.add(hemi, key, rim);
    F.cam = new T.PerspectiveCamera();
  }
  if (w > F.w || h > F.h) { F.w = Math.max(F.w, w); F.h = Math.max(F.h, h); F.r.setSize(F.w, F.h, false); } // (only ever bigger: a size change is slow)
  // the canvas's box in figure heights, on the plane the figure stands in
  const D = 6, eye = 0.55, n = 0.5, x = (body.W / 2 + PAD.x) / FIG, top = (FEET + PAD.top) / FIG, bottom = (FEET - BOXH - PAD.bottom) / FIG, c = F.cam;
  c.position.set(0, eye, D); c.updateMatrixWorld();
  c.projectionMatrix.makePerspective((-x * n) / D, (x * n) / D, ((top - eye) * n) / D, ((bottom - eye) * n) / D, n, 60); c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  body.root.matrix.identity(); body.root.matrixWorldNeedsUpdate = true; body.root.visible = true;
  F.scene.add(body.root);
  F.r.setViewport(0, 0, w, h); F.r.setScissor(0, 0, w, h); F.r.setScissorTest(true);
  F.r.render(F.scene, c);
  F.scene.remove(body.root);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(F.r.domElement, 0, F.h - h, w, h, 0, 0, w, h);
}

const thumbs = new Map();
/** A picture of a 3D puppet at rest (a PNG data URL, or null), for a list of puppets. */
export function modelThumb(url, model) {
  if (!thumbs.has(url)) thumbs.set(url, (async () => {
    const svg = window.EdgarPuppet.modelSvg(model), P = window.EdgarPuppet.create(svg, { model, autoBlink: false, idle: false });
    P.freezeUntil = performance.now() + 1e9;
    const b = new Body3d(url, P, model);
    if (!(await b.ready)) { P.destroy(); return null; }
    const w = 500, h = Math.round((w * (BOXH + PAD.top + PAD.bottom)) / (b.W + 2 * PAD.x)), cv = Object.assign(document.createElement('canvas'), { width: w, height: h });
    b.last = performance.now(); b.pose();
    drawFlat(b, cv.getContext('2d'), w, h);
    const k = w / (b.W + 2 * PAD.x), out = Object.assign(document.createElement('canvas'), { width: Math.round(b.W * k), height: Math.round(BOXH * k) });
    out.getContext('2d').drawImage(cv, -PAD.x * k, -PAD.top * k);
    b.destroy(); P.destroy();
    return out.toDataURL('image/png');
  })().catch((e) => { console.warn('[puppets] no picture:', e); return null; }));
  return thumbs.get(url);
}
