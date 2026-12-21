// What a glTF model (.glb) has in it that a puppet needs to know, read from its JSON alone (no three.js, so the server can do it):
// its animation clips (each becomes an [action]), its size, and which parts of a body it has. editor/body3d.mjs finds the bones with the same names.

import { findBones } from './editor/bones3d.mjs';

const err = (m) => Object.assign(new Error(m), { status: 422 });

/** The JSON part of a .glb file. */
export function glbJson(buf) {
  if (buf.length < 20 || buf.toString('latin1', 0, 4) !== 'glTF') throw err('puppet.glb is not a binary glTF model (.glb).');
  if (buf.readUInt32LE(4) !== 2) throw err('puppet.glb must be glTF version 2.');
  const n = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4e4f534a || 20 + n > buf.length) throw err('puppet.glb is damaged.');
  try { return JSON.parse(buf.toString('utf8', 20, 20 + n)); } catch { throw err('puppet.glb is damaged (its JSON can\'t be read).'); }
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** A clip's name as an [action]: letters only (what a tag can be), in camelCase: "Wave at passing car" → waveAtPassingCar. A number becomes a letter ("Hit 2" → hitB). */
export function actionName(clip, taken = new Set()) {
  const words = String(clip || '').replace(/^.*\|(?=[^|]+$)/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\d+/g, (d) => ` ${LETTERS[(+d + 25) % 26]} `).split(/[^A-Za-z]+/).filter(Boolean);
  const base = words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('') || 'action';
  let name = base;
  for (let i = 1; taken.has(name.toLowerCase()); i++) name = base + LETTERS[i % 26].repeat(Math.ceil(i / 26));
  taken.add(name.toLowerCase());
  return name;
}

const mul = (a, b) => { const o = []; for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o.push(s); } return o; };
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function local(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [a, b, c] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, tx, ty, tz, 1];
}

/** { box: [w, h, d], clips: [{ clip, dur }], bones: [names of the body parts found], morphs: [names] } of a parsed glTF. */
export function modelInfo(g) {
  const nodes = g.nodes || [], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], morphs = new Set(), seen = new Set();
  const visit = (i, m) => {
    if (seen.has(i) || !nodes[i]) return;
    seen.add(i);
    const n = nodes[i], w = mul(m, local(n)), mesh = g.meshes?.[n.mesh];
    for (const t of mesh?.extras?.targetNames || []) morphs.add(String(t));
    for (const p of mesh?.primitives || []) {
      const a = g.accessors?.[p.attributes?.POSITION];
      if (!a?.min || !a?.max) continue;
      for (let k = 0; k < 8; k++) {
        const v = [k & 1 ? a.max[0] : a.min[0], k & 2 ? a.max[1] : a.min[1], k & 4 ? a.max[2] : a.min[2]];
        for (let r = 0; r < 3; r++) { const q = w[r] * v[0] + w[4 + r] * v[1] + w[8 + r] * v[2] + w[12 + r]; lo[r] = Math.min(lo[r], q); hi[r] = Math.max(hi[r], q); }
      }
    }
    for (const c of n.children || []) visit(c, w);
  };
  for (const i of g.scenes?.[g.scene || 0]?.nodes || []) visit(i, IDENT);
  const clips = (g.animations || []).map((a, i) => ({ clip: a.name || `Animation ${i + 1}`, dur: Math.max(0, ...(a.samplers || []).map((s) => g.accessors?.[s.input]?.max?.[0] || 0)) }));
  const joints = g.skins?.length ? [...new Set(g.skins.flatMap((s) => s.joints || []))] : nodes.map((_, i) => i);
  return { box: Number.isFinite(lo[0]) ? hi.map((v, i) => +(v - lo[i]).toFixed(4)) : null, clips, names: joints.map((i) => nodes[i]?.name || ''), morphs: [...morphs], external: [...(g.buffers || []), ...(g.images || [])].some((b) => b.uri && !/^data:/i.test(b.uri)), compressed: (g.extensionsRequired || []).filter((e) => /draco|meshopt|basisu/i.test(e)) };
}

/** Check a puppet's model, and work out what puppet.json says about it: { model, problems, warnings }. given: the manifest's own "model" (turn, bones, actions). */
export function checkModel(buf, given = {}) {
  const problems = [], warnings = [];
  let info;
  try { info = modelInfo(glbJson(buf)); } catch (e) { return { model: null, problems: [e.message], warnings }; }
  if (info.external) problems.push('puppet.glb uses other files (textures or a .bin). Export it as one .glb with everything in it.');
  if (info.compressed.length) problems.push(`puppet.glb needs ${info.compressed.join(', ')}, which this app can't unpack. Export it without mesh or texture compression.`);
  if (!info.box || !(info.box[1] > 0)) problems.push('puppet.glb has nothing to draw in it.');
  const own = given && typeof given === 'object' ? given : {}, named = own.bones && typeof own.bones === 'object' ? own.bones : {};
  for (const [k, v] of Object.entries(named)) if (!info.names.includes(v)) problems.push(`"model.bones" says ${k} is "${v}", but the model has no bone of that name.`);
  const bones = findBones(info.names, named), has = (k) => bones[k] != null;
  if (!has('head')) warnings.push('No head bone was found, so it can\'t nod or look about. Name one "head", or point "model.bones" at it.');
  for (const [k, what] of [['upperArm', 'arm'], ['thigh', 'leg']]) for (const s of ['L', 'R']) if (!has(`${k}.${s}`)) warnings.push(`No ${k}.${s} bone was found: that ${what} only moves in the model's own animations.`);
  const morphMouth = info.morphs.some((m) => /viseme|mouth|jaw|^(aa|ah|oh|ee|ou|ih|a|e|i|o|u)$/i.test(m));
  if (!morphMouth && !has('jaw') && !has('mouth.L') && !has('head')) warnings.push('It has nothing to talk with (no mouth shape keys, jaw, mouth or head bone): its mouth won\'t move.');
  if (!has('lid.L') && !info.morphs.some((m) => /blink|eyesclosed/i.test(m))) warnings.push('No eyelid bones or blink shape keys: it can\'t blink.');
  // the clips as [actions]: the package may name them itself ("actions": { "sayHi": "Wave" })
  const taken = new Set(), renamed = new Map();
  for (const [a, clip] of Object.entries(own.actions && typeof own.actions === 'object' ? own.actions : {})) {
    if (!/^[A-Za-z]{2,40}$/.test(a)) problems.push(`"model.actions": "${a}" can't be an action's name (2 to 40 letters, nothing else).`);
    else if (!info.clips.some((c) => c.clip === clip)) problems.push(`"model.actions" says [${a}] is the animation "${clip}", but the model has none of that name.`);
    else { renamed.set(clip, a); taken.add(a.toLowerCase()); }
  }
  const clips = info.clips.filter((c) => c.dur > 0.05).slice(0, 100).map((c) => ({ action: renamed.get(c.clip) || actionName(c.clip, taken), clip: c.clip, dur: +c.dur.toFixed(3) }));
  const model = { box: info.box, clips };
  const turn = +own.turn;
  if (Number.isFinite(turn) && turn) model.turn = turn % 360;
  if (Object.keys(named).length) model.bones = named;
  if (renamed.size) model.actions = Object.fromEntries([...renamed].map(([clip, a]) => [a, clip]));
  return { model, problems, warnings };
}
