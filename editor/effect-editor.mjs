// The custom effect editor: a ★ effect's name, description and settings as fields, and its recipe (the rest of its definition) as JSON.
// Every change is checked as it is typed (checkEffect, the server's own check); the effect explorer previews the draft while it is good.

import { checkEffect, eventTag } from '../shared/custom-effects.mjs';

const KIND_LABEL = { layer: 'Layer effect', transition: 'Transition', look: 'Stage look', event: 'Stage event', scene: 'Scene transition' };
const HEAD_KEYS = ['id', 'kind', 'name', 'help', 'icon', 'params'];
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/**
 * The form, for a definition (as stored). onDraft(def) with each good draft (checked and tidied), onDraft(null) while it has a fault.
 * Returns { el, draft(): the checked draft or null, dirty(): changed since it opened }.
 */
export function effectForm(def, onDraft) {
  const form = el('div', { className: 'fxe' });
  const tag = def.kind === 'event' ? ` · in a line: [${eventTag(def.id)}]` : '';
  form.append(el('p', { className: 'fxe-id hint', textContent: `${KIND_LABEL[def.kind]} · ${def.id}${tag}` }));

  const name = el('input', { value: def.name || '', maxLength: 40, spellcheck: false });
  const icon = el('input', { value: def.icon || '', maxLength: 4, className: 'fxe-icon', placeholder: '✦' });
  const help = el('textarea', { value: def.help || '', maxLength: 300, rows: 2, placeholder: 'What it looks like (shown on its tile)' });
  const top = el('div', { className: 'fxe-row' }, el('label', { className: 'fxe-grow' }, 'Name', name));
  if (def.kind === 'event' || def.kind === 'scene') top.append(el('label', {}, 'Icon', icon));
  form.append(top, el('label', {}, 'Description', help));

  // Settings (params): the sliders and colours it shows wherever it is used. A transition (layer or scene) has none.
  const rows = el('div', { className: 'fxe-params' });
  const addRow = (key, q) => {
    const colour = q.type === 'color';
    const inp = (v, props) => el('input', { value: v ?? '', spellcheck: false, ...props });
    const r = el('div', { className: 'fxe-param' + (colour ? ' colour' : '') });
    r.dataset.type = colour ? 'color' : 'num';
    const f = { key: inp(key, { placeholder: 'name', title: 'Its name in the recipe (letters, digits, _)', className: 'fxe-key' }), label: inp(q.label, { placeholder: 'Label' }) };
    if (colour) f.dflt = inp(q.default || '#ffffff', { type: 'color', title: 'Default' });
    else Object.assign(f, {
      dflt: inp(q.default, { type: 'number', step: 'any', title: 'Default', placeholder: 'default' }),
      min: inp(q.min, { type: 'number', step: 'any', title: 'Smallest', placeholder: 'min' }),
      max: inp(q.max, { type: 'number', step: 'any', title: 'Largest', placeholder: 'max' }),
      unit: inp(q.unit, { maxLength: 6, title: 'Unit (%, px, °…)', placeholder: 'unit', className: 'fxe-unit' }),
    });
    r._f = f;
    r._q = q; // (what the fields don't show, help and step, kept as they were)
    const del = el('button', { type: 'button', textContent: '✕', title: 'Remove this setting', className: 'fxe-del' });
    del.onclick = () => { r.remove(); changed(); };
    r.append(...Object.values(f), del);
    rows.append(r);
  };
  if (def.kind !== 'transition' && def.kind !== 'scene') {
    for (const [k, q] of Object.entries(def.params || {})) addRow(k, q);
    const add = (type) => el('button', { type: 'button', textContent: type === 'color' ? '+ Colour setting' : '+ Number setting', onclick: () => {
      const used = new Set([...rows.children].map((r) => r._f.key.value));
      let n = 1; while (used.has(`setting${n}`)) n++;
      addRow(`setting${n}`, type === 'color' ? { type: 'color', label: 'Colour', default: '#ffffff' } : { label: 'Amount', default: 50, min: 0, max: 100 });
      changed();
    } });
    form.append(el('h4', { textContent: 'Settings' }), el('p', { className: 'hint', textContent: 'Its sliders and colours wherever it is used. Renaming or removing one drops what shows have set for it.' }),
      el('div', { className: 'fxe-cols' }, ...['Name', 'Label', 'Default', 'Min', 'Max', 'Unit'].map((t) => el('span', { textContent: t }))),
      rows, el('div', { className: 'row' }, add('num'), add('color')));
  }

  // The recipe: everything else, as JSON.
  const body = Object.fromEntries(Object.entries(def).filter(([k]) => !HEAD_KEYS.includes(k)));
  const recipe = el('textarea', { className: 'fxe-recipe', value: JSON.stringify(body, null, 2), spellcheck: false, rows: 14 });
  recipe.setAttribute('autocapitalize', 'off');
  recipe.addEventListener('keydown', (e) => { // (Tab indents, as in a code editor)
    if (e.key !== 'Tab' || e.shiftKey) return;
    e.preventDefault();
    recipe.setRangeText('  ', recipe.selectionStart, recipe.selectionEnd, 'end');
    changed();
  });
  form.append(el('h4', { textContent: 'Recipe' }), el('p', { className: 'hint', textContent: {
    layer: 'fx: built-in effects driven by the settings, and/or filter: an SVG filter (sizes × k, t is time in seconds).',
    transition: 'dur: its usual length. in: the channels as it comes in (u goes 0 → 1, p is how much shows). out: as it goes (left out: the In backwards).',
    look: 'grade: a colour grade. layers: colour or gradient overlays. particles: streams of things drifting over the stage.',
    event: 'dur: its usual length. look: channels over it (u goes 0 → 1). events: built-in stage events it sets off.',
    scene: 'dur: its usual length. old / new: channels for the old scene and the new one (u goes 0 → 1; dirx, diry where it comes from, with dirs: true). order: "new" puts the new one on top. backdrop, cover: colours behind and over them.',
  }[def.kind] }), recipe);
  const status = el('p', { className: 'fxe-status' });
  form.append(status);

  let draft = def, t = 0;
  const start = JSON.stringify(def);
  function read() {
    let rest;
    try { rest = JSON.parse(recipe.value || '{}'); } catch (e) { throw new Error(`Recipe: not JSON (${e.message}).`); }
    if (!rest || typeof rest !== 'object' || Array.isArray(rest)) throw new Error('Recipe: an object, { … }.');
    for (const k of HEAD_KEYS) if (k in rest) throw new Error(`Recipe: "${k}" is set above, not in the recipe.`);
    const d = { id: def.id, kind: def.kind, name: name.value.trim() };
    if (help.value.trim()) d.help = help.value.trim();
    if ((def.kind === 'event' || def.kind === 'scene') && icon.value.trim()) d.icon = icon.value.trim();
    if (rows.children.length) {
      d.params = {};
      for (const r of rows.children) {
        const f = r._f, key = f.key.value.trim(), q = { ...r._q };
        if (!key) throw new Error('Every setting needs a name.');
        if (key in d.params) throw new Error(`Two settings are called "${key}".`);
        q.label = f.label.value.trim() || key;
        if (r.dataset.type === 'color') Object.assign(q, { type: 'color', default: f.dflt.value });
        else {
          const num = (i, what) => { if (i.value.trim() === '' || !Number.isFinite(+i.value)) throw new Error(`Setting "${key}": give its ${what}.`); return +i.value; };
          Object.assign(q, { default: num(f.dflt, 'default'), min: num(f.min, 'smallest value'), max: num(f.max, 'largest value') });
          if (f.unit.value.trim()) q.unit = f.unit.value.trim(); else delete q.unit;
          delete q.type;
        }
        d.params[key] = q;
      }
    }
    return checkEffect({ ...d, ...rest });
  }
  function check() {
    try {
      draft = read();
      status.textContent = JSON.stringify(draft) === start ? 'No changes.' : '✓ Looks good: the preview shows it.';
      status.className = 'fxe-status ok';
      onDraft(draft);
    } catch (e) {
      draft = null;
      status.textContent = e.message;
      status.className = 'fxe-status bad';
      onDraft(null);
    }
  }
  function changed() { clearTimeout(t); t = setTimeout(check, 250); }
  form.addEventListener('input', changed);
  check();
  return { el: form, draft: () => { clearTimeout(t); check(); return draft; }, dirty: () => !!draft && JSON.stringify(draft) !== start || !draft };
}
