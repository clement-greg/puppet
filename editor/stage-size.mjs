// The show's stage size and background colour (comp.stage, see shared/stage-size.mjs): put on the stage, and the light box that sets them.

import { $ } from './util.mjs';
import { comp } from './state.mjs';
import { save } from './shows.mjs';
import { STAGE_COLOR, STAGE_MAX, STAGE_MIN, parseSide, stageOf } from '../shared/stage-size.mjs';

/** The open show's size and colour, as the CSS variables the stage is laid out with (puppet.css, builder.css). */
export function applyStageSize() {
  const s = stageOf(comp), st = $('#stage').style;
  const set = (k, v) => (v == null ? st.removeProperty(k) : st.setProperty(k, v));
  set('--stage-ar', s.width || s.height ? +s.aspect.toFixed(6) : null);
  set('--stage-px', s.fixed ? s.w + 'px' : null);
  set('--stage', s.background);
}

export function stageDialog() {
  const show = comp, s = stageOf(show);
  const dlg = Object.assign(document.createElement('dialog'), { className: 'lightbox stage-dlg' });
  dlg.innerHTML = `<form method="dialog"><h2>Stage</h2>
    <div class="lb-pair">
      <label>Width <input name="width" autocomplete="off" spellcheck="false" placeholder="100%"></label>
      <label>Height <input name="height" autocomplete="off" spellcheck="false" placeholder="100%"></label>
    </div>
    <label>Background colour <input name="background" type="color"></label>
    <p class="hint">Pixels, like 1080, or 100% to fill the screen (16:9 when both are). With both in pixels, the stage is that size when you present, or smaller if the screen is.</p>
    <p class="lb-error" hidden></p>
    <div class="row lb-buttons"><button type="button" class="st-reset">Reset to defaults</button><button type="button" class="st-cancel">Cancel</button><button type="submit" class="primary">Save</button></div></form>`;
  const form = $('form', dlg), { width, height, background } = form.elements, err = $('.lb-error', dlg);
  const fill = (v) => { width.value = v.width ?? '100%'; height.value = v.height ?? '100%'; background.value = v.background ?? STAGE_COLOR; };
  fill(s);
  const close = () => { dlg.close(); dlg.remove(); };
  form.onsubmit = (e) => {
    e.preventDefault();
    const w = parseSide(width.value), h = parseSide(height.value);
    if (w === undefined || h === undefined) {
      err.textContent = `${w === undefined ? 'Width' : 'Height'} must be 100%, or ${STAGE_MIN} to ${STAGE_MAX} pixels.`;
      err.hidden = false; (w === undefined ? width : height).focus();
      return;
    }
    close();
    if (comp !== show) return; // (another show was opened meanwhile)
    const next = { ...(w && { width: w }), ...(h && { height: h }), ...(background.value.toLowerCase() !== STAGE_COLOR && { background: background.value }) };
    if (Object.keys(next).length) comp.stage = next; else delete comp.stage;
    applyStageSize(); save();
  };
  $('.st-reset', dlg).onclick = () => { fill({}); err.hidden = true; };
  $('.st-cancel', dlg).onclick = close;
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
  width.focus(); width.select();
}
