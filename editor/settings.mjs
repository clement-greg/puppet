// Settings: the ⚙ button in the top bar opens a light box: Appearance (the colour theme of the app) and Playing a show (the click hint and the scene count).
// The theme is a data-theme on <html> (its colours are in puppet.css); it is remembered with the editor's other settings.

import { $ } from './util.mjs';
import { remember, settings } from './store.mjs';

/** The themes, in the order the picker shows them. surface and accent draw the swatch. */
export const THEMES = [
  { id: 'classic',    label: 'Classic',    accent: '#ec7c23', surface: '#f7f7f5' },
  { id: 'dark',       label: 'Dark',       accent: '#f0883e', surface: '#141518' },
  { id: 'midnight',   label: 'Midnight',   accent: '#5b8ce8', surface: '#0b111b' },
  { id: 'crimson',    label: 'Crimson',    accent: '#ef7070', surface: '#1a0808' },
  { id: 'rose',       label: 'Rose',       accent: '#b52155', surface: '#fff8f9' },
  { id: 'lavender',   label: 'Lavender',   accent: '#6b4c9a', surface: '#fdfaff' },
  { id: 'forest',     label: 'Forest',     accent: '#2e7d32', surface: '#f5fdf6' },
  { id: 'ocean',      label: 'Ocean',      accent: '#0097a7', surface: '#f0fbfc' },
  { id: 'fuchsia',    label: 'Fuchsia',    accent: '#b800b8', surface: '#fdf5ff' },
  { id: 'spring',     label: 'Spring',     accent: '#7cb800', surface: '#fafff0' },
  { id: 'sunset',     label: 'Sunset',     accent: '#c62828', surface: '#fff5f0' },
  { id: 'minimalist', label: 'Minimalist', accent: '#2b2b2b', surface: '#ffffff' },
];

const known = (id) => (THEMES.some((t) => t.id === id) ? id : 'classic');

export function applyTheme(id) {
  id = known(id);
  if (id === 'classic') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = id;
}

export function setTheme(id) {
  applyTheme(id);
  remember('theme', known(id));
}

/** The hint at the bottom of the stage while a show waits for a click ("click or → to go on"): on unless it was turned off. */
const applyClickHint = () => document.body.classList.toggle('no-click-hint', settings.clickHint === false);
/** The scene count at the bottom left of the stage while a show plays ("1 / 11"): on unless it was turned off. */
const applySceneCount = () => document.body.classList.toggle('no-scene-count', settings.sceneCount === false);

let open = null;
export function settingsDialog() {
  if (open) return;
  const dlg = Object.assign(document.createElement('dialog'), { className: 'lightbox settings-dlg' });
  dlg.innerHTML = `<h2>Settings</h2>
    <section class="set-sec">
      <h3>Appearance</h3>
      <p class="hint">Choose a colour theme for the app. The stage looks the same in every theme.</p>
      <div class="theme-grid" role="radiogroup" aria-label="Colour theme"></div>
    </section>
    <section class="set-sec">
      <h3>Playing a show</h3>
      <label class="check"><input type="checkbox" class="set-click-hint"> Show the “click or → to go on” hint</label>
      <p class="hint">It appears at the bottom of the stage when the show is waiting for you. Clicks and keys work the same with it off.</p>
      <label class="check"><input type="checkbox" class="set-scene-count"> Show the slide count (“1 / 11”)</label>
      <p class="hint">It appears at the bottom left of the stage while a show plays or is presented.</p>
    </section>
    <div class="row lb-buttons"><button type="button" class="primary" data-a="close">Done</button></div>`;
  const grid = $('.theme-grid', dlg);
  const draw = () => {
    const cur = known(settings.theme);
    grid.innerHTML = '';
    for (const t of THEMES) {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'theme-card' + (t.id === cur ? ' on' : ''), title: t.label });
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', t.id === cur);
      b.innerHTML = `<span class="theme-sw" style="background:${t.surface}"><i style="background:${t.accent}"></i></span><span class="theme-name">${t.label}</span>`;
      b.onclick = () => { setTheme(t.id); draw(); grid.querySelector('.on')?.focus(); };
      grid.append(b);
    }
  };
  draw();
  const hint = $('.set-click-hint', dlg);
  hint.checked = settings.clickHint !== false;
  hint.onchange = () => { remember('clickHint', hint.checked); applyClickHint(); };
  const count = $('.set-scene-count', dlg);
  count.checked = settings.sceneCount !== false;
  count.onchange = () => { remember('sceneCount', count.checked); applySceneCount(); };
  const close = () => { dlg.close(); dlg.remove(); open = null; };
  $('[data-a="close"]', dlg).onclick = close;
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  open = dlg;
  dlg.showModal();
  grid.querySelector('.on')?.focus();
}

/** The wiring: the server's copy of the settings wins over the one theme-boot.js read from this browser. */
export function setupSettings() {
  applyTheme(settings.theme);
  applyClickHint();
  applySceneCount();
  $('#btn-settings').onclick = settingsDialog;
}
