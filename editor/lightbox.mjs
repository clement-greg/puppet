// The light box: the page's own alert, confirm and prompt dialogs, and small menus.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { $ } from './util.mjs';
import { setupStore } from './store.mjs';

// ---- light box: in-page alert / confirm / prompt -------------------------------------------------------------
export function setOptions(sel, options, keep = sel.value) {
  sel.innerHTML = '';
  for (const o of options) sel.add(new Option(o.label, o.value));
  sel.value = options.some((o) => o.value === keep) ? keep : options[0]?.value ?? '';
}
function openDialog({ title = '', message = '', fields = [], ok = 'OK', cancel = 'Cancel', danger = false, validate } = {}) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'lightbox';
    const form = document.createElement('form');
    form.method = 'dialog';
    if (title) form.appendChild(Object.assign(document.createElement('h2'), { textContent: title }));
    if (message) form.appendChild(Object.assign(document.createElement('p'), { className: 'lb-msg', textContent: message }));
    const inputs = {};
    for (const f of fields) {
      const label = Object.assign(document.createElement('label'), { textContent: f.label || '' });
      const el = document.createElement(f.options ? 'select' : f.multiline ? 'textarea' : 'input');
      if (f.options) setOptions(el, f.options, f.value); else el.value = f.value ?? '';
      if (f.multiline) el.rows = f.rows || 7;
      if (f.readonly) el.readOnly = true;
      el.name = f.name;
      label.appendChild(el);
      form.appendChild(label);
      inputs[f.name] = el;
    }
    const err = Object.assign(document.createElement('p'), { className: 'lb-error', hidden: true });
    form.appendChild(err);
    const row = Object.assign(document.createElement('div'), { className: 'row lb-buttons' });
    if (cancel) row.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: cancel, onclick: () => finish(null) }));
    const okBtn = Object.assign(document.createElement('button'), { type: 'submit', textContent: ok, className: danger ? 'danger' : 'primary' });
    row.appendChild(okBtn);
    form.appendChild(row);
    dlg.appendChild(form);
    document.body.appendChild(dlg);
    let done = false;
    function finish(result) { if (done) return; done = true; dlg.close(); dlg.remove(); resolve(result); }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const values = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
      const problem = validate?.(values);
      if (problem) { err.textContent = problem; err.hidden = false; return; }
      finish(values);
    });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) finish(null); });
    dlg.showModal();
    const first = fields.find((f) => !f.readonly);
    (first ? inputs[first.name] : okBtn).focus();
    if (first && !first.multiline && !first.options) inputs[first.name].select();
  });
}
// menu icons: 16 × 16 line drawings in the text's colour (a danger item's is red too)
export const MENU_ICONS = Object.fromEntries(Object.entries({
  open: '<path d="M1.5 4.5v8h11l2-5.5H4.2L2.5 12.5"/><path d="M1.5 4.5V3h4l1.5 1.5h5V7"/>',
  saveAs: '<path d="M2.5 2.5h9l2 2v9h-11z"/><path d="M5 2.5v3.5h5V2.5"/><rect x="5" y="9" width="6" height="4.5"/>',
  check: '<path d="M3 8.5l3.25 3.25L13 4.75"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  recent: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>',
  new: '<path d="M3.5 1.5h6l3 3v10h-9z"/><path d="M9.5 1.5v3h3M8 7.5v4.5M5.75 9.75h4.5"/>',
  duplicate: '<rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"/>',
  export: '<path d="M8 10V2M5 4.8L8 1.8l3 3M2.5 9.5v4h11v-4"/>',
  import: '<path d="M8 2v8M5 7l3 3 3-3M2.5 9.5v4h11v-4"/>',
  select: '<path d="M3.5 1.75v11.5l3-3 2 4.5 2-.9-2-4.4h4.25z" fill="currentColor" stroke-width="1"/>',
  direct: '<path d="M3.5 1.75v11.5l3-3 2 4.5 2-.9-2-4.4h4.25z" fill="none" stroke-width="1.1"/>',
  hand: '<path d="M5 8.5V3.25a1 1 0 0 1 2 0V7.5M7 7V2.25a1 1 0 0 1 2 0V7M9 7V3a1 1 0 0 1 2 0v4.5M11 7.5V5a1 1 0 0 1 2 0v4.5c0 3-1.75 5-4.5 5H8c-1.75 0-2.75-.75-3.75-2.25L2.5 9.6a1 1 0 0 1 1.6-1.2L5 9.5"/>',
  pen: '<path d="M8 1.5l5 5.5-2.5 6.5h-5L3 7z"/><circle cx="8" cy="8.5" r="1.25"/><path d="M8 1.5v5.75M5.5 13.5h5v1.5h-5z"/>',
  play: '<path d="M4.5 2.5v11l9-5.5z" fill="currentColor"/>',
  playFrom: '<path d="M2.5 2.5v11"/><path d="M5.5 2.5v11l8-5.5z" fill="currentColor"/>',
  stop: '<rect x="3.5" y="3.5" width="9" height="9" rx="1" fill="currentColor"/>',
  reset: '<path d="M2.75 8a5.25 5.25 0 1 0 1.6-3.8"/><path d="M2.5 1.75v3h3"/>',
  puppet: '<circle cx="8" cy="5" r="3"/><path d="M3 14.5c0-3 2.2-5 5-5s5 2 5 5M8 2V.5"/>',
  art: '<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><circle cx="5.5" cy="6.25" r="1.25"/><path d="M2 12l3.75-3.5 2.75 2.5 2-2 3.5 3.25"/>',
  narrator: '<rect x="5.75" y="1.5" width="4.5" height="8" rx="2.25"/><path d="M3.25 7.5a4.75 4.75 0 0 0 9.5 0M8 12.25v2.25M5.5 14.5h5"/>',
  audio: '<path d="M6 12.5V3l7.5-1.5V11"/><circle cx="4.25" cy="12.5" r="1.75"/><circle cx="11.75" cy="11" r="1.75"/>',
  text: '<path d="M3 3.5V2.5h10v1M8 2.5v11M6 13.5h4"/>',
  chart: '<path d="M2 13.5h12M4 13.5V8M7 13.5V4M10 13.5V9.5M13 13.5V6"/>',
  scene: '<rect x="1.75" y="3" width="12.5" height="10" rx="1.2"/><rect x="7" y="7" width="5" height="4" rx=".6"/>',
  cube: '<path d="M8 1.75l5.75 3v6.5L8 14.25l-5.75-3v-6.5z"/><path d="M2.25 4.75L8 7.75l5.75-3M8 7.75v6.5"/>',
  camera: '<rect x="1.5" y="4.5" width="9" height="7" rx="1"/><path d="M10.5 7l4-2v6l-4-2"/>',
  light: '<path d="M5.75 10.5a4 4 0 1 1 4.5 0V12h-4.5z"/><path d="M6 14h4"/>',
  caption: '<path d="M3 2.5h10a1.5 1.5 0 0 1 1.5 1.5v5.5A1.5 1.5 0 0 1 13 11H7.5L4.5 13.75V11H3a1.5 1.5 0 0 1-1.5-1.5V4A1.5 1.5 0 0 1 3 2.5z"/><path d="M4.75 5.5h6.5M4.75 8h4"/>',
  star: '<path d="M8 1.5l1.9 4.1 4.4.5-3.3 3 .9 4.4L8 11.3l-3.9 2.2.9-4.4-3.3-3 4.4-.5z"/>',
  polygon: '<path d="M5 2.25h6L14 8l-3 5.75H5L2 8z"/>',
  shape: '<rect x="1.75" y="1.75" width="7" height="7" rx="1"/><circle cx="10.5" cy="10.5" r="3.75"/>',
  trash: '<path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.75 6.5v4.5M9.25 6.5v4.5"/>',
}).map(([k, d]) => [k, `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`]));
export const ui = {
  alert: (message, title = '') => openDialog({ title, message, cancel: null }),
  confirm: async (message, opts = {}) => !!(await openDialog({ message, ...opts })),
  /** A dialog of several fields ([{ name, label, value }]): their values by name, or null if cancelled. */
  form: (opts) => openDialog(opts),
  prompt: async (title, value, opts = {}) => (await openDialog({ title, fields: [{ name: 'v', label: opts.label || '', value }], ...opts }))?.v ?? null,
};
/** A small menu under a button. items: [{ label, run, danger, icon }], { label, sub: [items] } (a submenu, opened by pointing at it or clicking it), or null for a separator.
 *  icon: a name from MENU_ICONS (once one item of a list has an icon, the others leave room for one, so the labels line up). */
export function menuAt(anchor, items) {
  $('.panel-menu')?.remove();
  const menu = document.createElement('ul');
  menu.className = 'panel-menu';
  const fill = (ul, list) => {
    const icons = list.some((it) => it?.icon);
    for (const it of list) {
      if (!it) { ul.appendChild(Object.assign(document.createElement('li'), { className: 'sep' })); continue; }
      const li = document.createElement('li');
      if (it.note) { li.className = 'note'; li.textContent = it.note; ul.appendChild(li); continue; } // a line of help, not a choice
      li.textContent = it.label;
      if (icons) li.insertAdjacentHTML('afterbegin', `<span class="mi-ico">${MENU_ICONS[it.icon] || ''}</span>`);
      if (it.danger) li.className = 'danger';
      if (it.current) li.className = 'current';
      if (it.sub) {
        li.classList.add('has-sub');
        const sub = Object.assign(document.createElement('ul'), { className: 'panel-menu sub' });
        if (it.sub.length) fill(sub, it.sub); else sub.innerHTML = '<li class="note">Nothing yet</li>';
        li.appendChild(sub);
        const open = () => { // beside it, kept on the screen
          li.classList.add('open');
          const r = li.getBoundingClientRect();
          sub.style.left = (r.right + sub.offsetWidth + 6 > innerWidth ? r.left - sub.offsetWidth - 2 : r.right + 2) + 'px';
          sub.style.top = Math.max(8, Math.min(r.top - 4, innerHeight - sub.offsetHeight - 8)) + 'px';
        };
        li.onmouseenter = open;
        li.onmouseleave = () => li.classList.remove('open');
        li.onclick = (e) => { if (!sub.contains(e.target)) open(); };
      } else li.onclick = (e) => { e.stopPropagation(); menu.remove(); it.run(); };
      ul.appendChild(li);
    }
  };
  fill(menu, items);
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 8) + 'px';
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('pointerdown', off); } }), 0);
}


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupLightbox() {
  setupStore(); // store.mjs
}
