// [action] autocomplete in the scene editor.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { STAGE_SPOTS } from '../shared/catalog.mjs';
import { comp } from './state.mjs';
import { ACTION, artNames } from './actions.mjs';
import { castProfiles, modelActions } from './model-actions.mjs';

// ---- [action] autocomplete in the scene editor ----
const ACTION_KINDS = { model: 'puppet\'s own', turn: 'profile · which side we see', walk: 'on the spot', cast: 'wait for this puppet', gesture: 'gesture', pose: 'pose · held', expression: 'expression', eyes: 'eyes', other: 'release pose', pause: 'silence · 0.5s', pause2: 'silence · seconds', gaze: 'eyes · look', gazeReset: 'eyes · glance freely', mouth: 'mouth frame · held', mouthAuto: 'mouth · back to lip sync', art: 'art · fades', stage: 'stage · move', stageFx: 'stage · effect', stageScale: 'stage · size', stageReset: 'everyone home', stageEvent: 'stage · event (whole stage)' };
function allActions() {
  const seen = new Set();
  return [
    ...comp.cast.map((c) => ({ name: 'after ' + c.name, kind: 'cast' })),
    ...modelActions().map((a) => ({ name: a.action, kind: 'model' })),
    ...castProfiles().map((p) => ({ name: 'turn ' + p, kind: 'turn' })),
    { name: 'walk', kind: 'walk' }, { name: 'walk 3', kind: 'walk' },
    ...ACTION.gestures.map((name) => ({ name, kind: 'gesture' })),
    ...ACTION.poses.map((name) => ({ name, kind: 'pose' })),
    { name: 'pause', kind: 'pause' }, { name: 'pause 1', kind: 'pause2' }, { name: 'pause 2', kind: 'pause2' },
    { name: 'release', kind: 'other' },
    ...ACTION.expressions.map((name) => ({ name, kind: 'expression' })),
    ...ACTION.eyes.map((name) => ({ name, kind: 'eyes' })),
    ...ACTION.gaze.map((name) => ({ name, kind: name === 'lookCenter' ? 'gazeReset' : 'gaze' })),
    ...ACTION.mouths.map((name) => ({ name, kind: name === 'mouthAuto' ? 'mouthAuto' : 'mouth' })),
    ...['move', 'poof', 'fade', 'teleport'].flatMap((v) => STAGE_SPOTS.map((p) => ({ name: `${v} ${p}`, kind: v === 'move' ? 'stage' : 'stageFx' }))),
    { name: 'vanish', kind: 'stageFx' }, { name: 'appear', kind: 'stageFx' }, { name: 'beamOut', kind: 'stageFx' }, { name: 'beamIn', kind: 'stageFx' },
    ...STAGE_SPOTS.map((p) => ({ name: 'beamIn ' + p, kind: 'stageFx' })),
    ...STAGE_SPOTS.map((p) => ({ name: 'appear ' + p, kind: 'stageFx' })),
    ...['0.5', '0.75', '1', '1.5', '2'].map((n) => ({ name: 'scale ' + n, kind: 'stageScale' })),
    { name: 'grow', kind: 'stageScale' }, { name: 'shrink', kind: 'stageScale' },
    { name: 'resetScene', kind: 'stageReset' },
    { name: 'shake', kind: 'stageEvent' }, { name: 'shake 2', kind: 'stageEvent' }, { name: 'lightning', kind: 'stageEvent' }, { name: 'flash', kind: 'stageEvent' }, { name: 'zoomPunch', kind: 'stageEvent' },
    { name: 'iris', kind: 'stageEvent' }, { name: 'blackout', kind: 'stageEvent' }, { name: 'glitch', kind: 'stageEvent' }, { name: 'dizzy', kind: 'stageEvent' },
    { name: 'heartbeat', kind: 'stageEvent' }, { name: 'impact', kind: 'stageEvent' }, { name: 'flashback', kind: 'stageEvent' }, { name: 'roll', kind: 'stageEvent' },
    { name: 'spotlight', kind: 'stageEvent' }, { name: 'tilt', kind: 'stageEvent' }, { name: 'trippy', kind: 'stageEvent' },
    ...artNames().flatMap((n) => [{ name: 'show ' + n, kind: 'art' }, { name: 'hide ' + n, kind: 'art' }]),
  ].filter((a) => !seen.has(a.name.toLowerCase()) && seen.add(a.name.toLowerCase()));
}
const VOICE_KINDS = new Set(['pause', 'pause2', 'art', 'stageEvent', 'stageReset']); // what a narrator can do in a line: the rest needs a body
export function attachAutocomplete(ta, io, { voiceOnly = false } = {}) {
  const menu = document.createElement('ul');
  menu.className = 'ac-menu';
  menu.setAttribute('role', 'listbox');
  menu.hidden = true;
  document.body.appendChild(menu);
  menu.addEventListener('mousedown', (e) => e.preventDefault());
  let items = [], active = 0, start = -1, matchLen = 0, lastMouse = { x: -1, y: -1 };
  const close = () => { menu.hidden = true; items = []; start = -1; };
  function render() {
    menu.innerHTML = '';
    items.forEach((a, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.className = (i === active ? 'active ' : '') + 'k-' + ACTION.kindOf(a.name.split(' ')[0]);
      li.innerHTML = '<span class="ac-name"></span><span class="ac-kind"></span>';
      li.firstChild.textContent = `[${a.name}]`;
      li.lastChild.textContent = ACTION_KINDS[a.kind];
      li.onmousemove = (e) => { if (e.screenX === lastMouse.x && e.screenY === lastMouse.y) return; lastMouse = { x: e.screenX, y: e.screenY }; if (active !== i) setActive(i, false); };
      li.onclick = () => accept(i);
      menu.appendChild(li);
    });
    menu.children[active]?.scrollIntoView({ block: 'nearest' });
  }
  function setActive(i, scroll = true) {
    active = i;
    [...menu.children].forEach((c, k) => c.classList.toggle('active', k === i));
    if (scroll) menu.children[i]?.scrollIntoView({ block: 'nearest' });
  }
  function update() {
    const before = io.before();
    const m = before?.match(/\[([A-Za-z]*(?: [\w.-]*)?)$/);
    if (!m) return close();
    const q = m[1].toLowerCase();
    const all = allActions().filter((a) => !voiceOnly || VOICE_KINDS.has(a.kind));
    const next = [...all.filter((a) => a.name.toLowerCase().startsWith(q)), ...all.filter((a) => !a.name.toLowerCase().startsWith(q) && a.name.toLowerCase().includes(q))];
    if (!next.length) return close();
    const newStart = before.length - m[0].length;
    if (newStart !== start || next.length !== items.length) active = 0;
    start = newStart; matchLen = m[0].length; items = next;
    active = Math.min(active, items.length - 1);
    render();
    const { x, y, h } = io.caretXY();
    menu.hidden = false;
    const w = menu.offsetWidth, mh = menu.offsetHeight;
    menu.style.left = Math.max(4, Math.min(x, innerWidth - w - 8)) + 'px';
    menu.style.top = (y + h + mh + 8 > innerHeight ? y - mh - 4 : y + h + 2) + 'px';
  }
  function accept(i = active) {
    const a = items[i];
    if (!a) return;
    const after = (io.after().match(/^[\w.-]*\]\s?/) || [''])[0];
    const len = matchLen;
    close();
    io.replaceBefore(len, `[${a.name}] `, after.length);
    ta.focus();
  }
  ta.addEventListener('input', update);
  ta.addEventListener('click', update);
  ta.addEventListener('keyup', (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) update(); });
  ta.addEventListener('blur', close);
  ta.addEventListener('keydown', (e) => {
    if (e.key === ' ' && e.ctrlKey) { e.preventDefault(); io.insert('['); return update(); }
    if (menu.hidden) return;
    if (e.key === 'Escape') e.stopPropagation();
    if (e.key === 'ArrowDown') setActive((active + 1) % items.length);
    else if (e.key === 'ArrowUp') setActive((active - 1 + items.length) % items.length);
    else if (e.key === 'Enter' || e.key === 'Tab') accept();
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
  }, true);
  addEventListener('resize', close);
  ta.closest('.editor-wrap')?.addEventListener('scroll', () => { if (!menu.hidden) update(); });
  return () => { close(); menu.remove(); removeEventListener('resize', close); };
}

