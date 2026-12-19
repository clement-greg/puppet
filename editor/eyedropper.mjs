// Eyedropper: a small pipette button after every colour swatch (<input type="color">) in the editor. Click it, then click anywhere on screen
// (the stage, a puppet, an image…) to take that colour; Esc cancels. It uses the browser's EyeDropper (Chrome, Edge); where there is none
// (Safari, Firefox) no button is added: there the swatch's own colour panel has a magnifier that does the same.
//
// The pick is set on the swatch and sent as 'input' then 'change', the same as choosing it in the swatch's panel, so every swatch's own
// handlers (keyframes, undo…) work unchanged. A swatch with data-no-dropper gets no button.

const ICON = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M13.35 2.65a2.2 2.2 0 0 0-3.1 0L8.6 4.3l-.7-.7-1.06 1.06.7.7-4.9 4.9a1.5 1.5 0 0 0-.42.83l-.2 1.48-.6.6a.75.75 0 0 0 1.06 1.06l.6-.6 1.48-.2a1.5 1.5 0 0 0 .83-.42l4.9-4.9.7.7 1.06-1.06-.7-.7 1.65-1.65a2.2 2.2 0 0 0 0-3.1ZM4.73 12.1l-1.13.15.15-1.13L8.6 6.27l.98.98-4.85 4.85Z"/></svg>';

export const canEyedrop = () => typeof window !== 'undefined' && 'EyeDropper' in window;

/** Pick a colour from the screen into this swatch. Resolves to the '#rrggbb' taken, or null if cancelled. */
export async function eyedropInto(input) {
  if (!canEyedrop() || input.disabled) return null;
  let hex;
  try { hex = (await new window.EyeDropper().open()).sRGBHex; } catch { return null; } // (Esc, or a click away: cancelled)
  hex = toHex(hex);
  if (!hex || input.disabled) return null;
  input.value = hex;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return hex;
}

/** '#rrggbb' from what EyeDropper gives: '#rrggbb' in Chrome, but 'rgb(…)' / 'rgba(…)' in some versions. */
function toHex(s) {
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  const m = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(s || '');
  return m ? '#' + m.slice(1, 4).map((n) => (+n).toString(16).padStart(2, '0')).join('') : null;
}

function addButton(input) {
  if (input.dataset.dropper || 'noDropper' in input.dataset || !input.parentNode) return;
  input.dataset.dropper = '1';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'eyedrop';
  b.innerHTML = ICON;
  b.title = 'Eyedropper: click, then click anywhere on screen (the stage, a puppet, a picture) to take its colour. Esc cancels';
  b.setAttribute('aria-label', 'Pick a colour from the screen');
  b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); eyedropInto(input); });
  input.after(b);
  // Keep the button's enabled state, and whether it shows, in step with its swatch (rows are re-synced often, swatches hidden and shown).
  const sync = () => { b.disabled = input.disabled; b.hidden = input.hidden || input.style.display === 'none'; };
  sync();
  new MutationObserver(sync).observe(input, { attributes: true, attributeFilter: ['disabled', 'hidden', 'style'] });
}

function scan(root) {
  if (root.nodeType !== 1) return;
  if (root.matches('input[type=color]')) addButton(root);
  for (const i of root.querySelectorAll('input[type=color]')) addButton(i);
}

/** Give every colour swatch in the page, now and later, an eyedropper button. */
export function setupEyedropper(root = document.body) {
  if (!canEyedrop()) return;
  scan(root);
  new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) scan(n); }).observe(root, { childList: true, subtree: true });
}
