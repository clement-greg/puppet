// Which bone of a 3D puppet is which part of its body, from the bones' names. The usual rigs name them alike: Blender (upper_arm.L), Mixamo
// (mixamorig:LeftForeArm), Unreal (upperarm_l), VRM and Ready Player Me (LeftUpperArm). Plain names in and out, so the server uses it too.
// .L and .R are the model's own left and right (a model that faces you has its left on your right).

const SIDED = {
  upperArm: ['upperarm', 'uparm', 'arm'], foreArm: ['forearm', 'lowerarm', 'loarm'], hand: ['hand', 'wrist'],
  thigh: ['thigh', 'upleg', 'upperleg', 'hip'], shin: ['shin', 'calf', 'lowerleg', 'knee', 'leg'], foot: ['foot', 'ankle'],
  eye: ['eye', 'eyeball'], lid: ['lid', 'eyelid', 'upperlid', 'lidupper', 'eyelidupper', 'uppereyelid', 'lidtop', 'lidt'], brow: ['brow', 'eyebrow', 'browmid', 'browt'],
  mouth: ['mouth', 'mouthcorner', 'lipcorner', 'cornerlip', 'lips'],
};
const MIDDLE = { hips: ['hips', 'pelvis', 'hip', 'root'], spine: ['spine', 'spinea', 'abdomen', 'torso'], chest: ['chest', 'upperchest', 'spine2', 'spine02', 'spine1', 'spine01'], neck: ['neck', 'neck01'], head: ['head'], jaw: ['jaw', 'lowerjaw', 'jawbone', 'chin'] };
export const PARTS = [...Object.keys(MIDDLE), ...Object.keys(SIDED).flatMap((k) => [`${k}.L`, `${k}.R`])];

/** A bone's name as { core, side }: "mixamorig:LeftForeArm" → { core: 'forearm', side: 'L' }. */
function read(name) {
  let s = String(name).replace(/^(mixamorig\d*|bip\d*|cc_base|def|org|j_bip_[clr]|valvebiped)[:_\- .]*/i, (m) => (/_([lr])[:_\- .]*$/i.test(m) && /^j_bip/i.test(m) ? `${m.match(/_([lr])[:_\- .]*$/i)[1]}_` : '')), side = null;
  s = s.replace(/^bip0*1[ _]?/i, '');
  const take = (re) => { const m = re.exec(s); if (!m || side) return; side = m[1][0].toUpperCase(); s = s.replace(re, (all) => (/^[._\- ]/.test(all) && /[._\- ]$/.test(all) ? '_' : '')); };
  take(/^(left|right)[._\- ]*/i); take(/[._\- ]*(left|right)$/i); take(/^([lr])[._\- ]+/i); take(/[._\- ]+([lr])$/i); take(/[._\- ]([lr])[._\- ]/i); take(/(?<=[a-z])([LR])$/);
  return { core: s.toLowerCase().replace(/[^a-z0-9]/g, ''), side };
}

/** { part: name } for the parts found among names. own: parts the package names itself. */
export function findBones(names, own = {}) {
  const all = names.map((n) => ({ name: n, ...read(n) })), out = {};
  const pick = (aliases, side) => { for (const a of aliases) { const b = all.find((x) => x.core === a && (side ? x.side === side : !x.side)); if (b) return b.name; } return null; };
  for (const [k, al] of Object.entries(MIDDLE)) { const n = own[k] || pick(al); if (n) out[k] = n; }
  for (const [k, al] of Object.entries(SIDED)) for (const s of ['L', 'R']) { const n = own[`${k}.${s}`] || pick(al, s); if (n) out[`${k}.${s}`] = n; }
  return out;
}
