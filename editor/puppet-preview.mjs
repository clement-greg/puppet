// The live puppet in the puppet light box (✎ on a puppet): a copy of the cast member that is nobody's actor, so you can see what it can do without
// touching the scene. Click an action to play it; its pose, expression and the side we see it from are the preview's own and are never saved.

import { PROFILES } from '../shared/catalog.mjs';
import { $ } from './util.mjs';
import { ACTION } from './actions.mjs';
import { Body3d } from './body3d.mjs';
import { kindProfiles, modelClips } from './model-actions.mjs';
import { setOptions } from './lightbox.mjs';
import { PUPPET_KINDS, kindId, prefixIds } from './stage.mjs';

/** The preview of cast member c: { el, look() (its colour changed), face(profile), rebuild() (its puppet changed), destroy() }. */
export function puppetPreview(c) {
  const el = document.createElement('section');
  el.className = 'pup-preview';
  el.setAttribute('aria-label', 'Preview');
  el.innerHTML = `
    <div class="pv-stage"></div>
    <div class="pv-picks">
      <label>Pose <select class="pv-pose"></select></label>
      <label>Expression <select class="pv-expr"></select></label>
      <label class="pv-side">Seen from <select class="pv-profile"></select></label>
    </div>
    <h3>Actions</h3>
    <div class="pv-actions"></div>
    <p class="hint">Just a preview: nothing here changes the show.</p>`;
  const q = (s) => $(s, el), stage = q('.pv-stage'), list = q('.pv-actions');
  let puppet = null, body = null, svg = null;

  function clear() {
    puppet?.destroy(); body?.destroy();
    puppet = body = svg = null;
    stage.textContent = '';
  }
  function look() { if (svg) (body?.canvas || svg).style.filter = c.hue ? `hue-rotate(${c.hue}deg)` : ''; }

  /** The poses and actions it can do seen from the side showing (another side can have fewer, or its own). */
  function choices() {
    const poses = ACTION.poses.filter((p) => puppet._poseDef(p));
    setOptions(q('.pv-pose'), [{ value: '', label: 'Standing' }, ...poses.map((p) => ({ value: p, label: ACTION.label(p) }))], puppet._heldName && puppet._held ? puppet._heldName : '');
    q('.pv-pose').disabled = !poses.length;
    q('.pv-expr').disabled = puppet.view === 'back'; // (no face to see)
    const names = new Map();
    for (const n of [...(modelClips.get(kindId(c)) || []).map((k) => k.action), ...ACTION.gestures, 'walk']) if (puppet._gestureKey(n) && !names.has(n.toLowerCase())) names.set(n.toLowerCase(), n);
    list.replaceChildren(...[...names.values()].map((n) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: ACTION.label(n), title: `Play [${n}]` });
      b.onclick = () => play(n, b);
      return b;
    }));
    if (!names.size) list.append(Object.assign(document.createElement('span'), { className: 'hint', textContent: 'It has no actions seen from this side.' }));
  }
  function play(name, b) {
    const done = puppet.gesture(puppet._gestureKey(name)); // (ends the one playing, whose button lets go first)
    list.querySelector('.on')?.classList.remove('on');
    b.classList.add('on');
    const mine = puppet._gesture;
    done.then(() => { if (!puppet?._gesture || puppet._gesture === mine) b.classList.remove('on'); });
  }
  function face(profile) {
    if (!puppet?.profiles.includes(profile)) return;
    puppet.setProfile(profile);
    q('.pv-profile').value = profile;
    choices();
  }

  function rebuild() {
    clear();
    const kind = PUPPET_KINDS[kindId(c)], prefix = `pv${c.id}-`, model = kind.manifest?.rig === 'model' ? kind.manifest.model : null;
    svg = kind.svg.cloneNode(true);
    prefixIds(svg, prefix);
    svg.setAttribute('aria-label', c.name);
    const holder = document.createElement('div'), vb = svg.viewBox.baseVal;
    holder.className = 'pv-holder';
    holder.style.setProperty('--ar', vb.width / vb.height);
    holder.appendChild(svg);
    stage.appendChild(holder);
    puppet = EdgarPuppet.create(svg, { idPrefix: prefix, model, profiles: kind.manifest?.profiles });
    if (model) {
      const b = body = new Body3d(kind.url, puppet, model);
      holder.appendChild(b.canvas);
      puppet.onFrame = () => b.draw(Math.min(devicePixelRatio || 1, 2));
    }
    look();
    const sides = kindProfiles.get(kindId(c)) || [];
    setOptions(q('.pv-profile'), (sides.length ? sides : ['front']).map((n) => ({ value: n, label: PROFILES[n].label })), 'front');
    q('.pv-side').hidden = !sides.length;
    q('.pv-expr').value = 'neutral';
    choices();
    face(c.home?.profile || 'front');
  }

  setOptions(q('.pv-expr'), ACTION.expressions.map((x) => ({ value: x, label: ACTION.label(x) })), 'neutral');
  q('.pv-pose').onchange = (e) => { puppet.resetRig(); puppet.hold(e.target.value || null); }; // (at once: an action still playing ends)
  q('.pv-expr').onchange = (e) => puppet.setExpression(e.target.value);
  q('.pv-profile').onchange = (e) => face(e.target.value);
  rebuild();
  return { el, look, face, rebuild, destroy: clear };
}
