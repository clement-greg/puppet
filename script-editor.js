// Rich script editor: the words Edgar says as plain text, every [action] as a coloured chip.
// The editor's value is still the plain script text ("Hi [wave] there"), so everything that speaks,
// saves or exports scripts keeps working with strings. Chips can be dragged in from the action palette,
// moved by dragging, removed with ×, and changed by clicking them.
//
//   const ed = createScriptEditor(div, { catalog });
//   ed.value = 'Hello [wave]';   div.value works too, and the div fires 'input' like a textarea.

export const TAG_RE = /\[([A-Za-z]+)(?:[ :]+([\w.-]+))?((?:\s*\+\s*[A-Za-z]+(?:[ :]+[\w.-]+)?)*)\s*\]/g; // [wave + kick] is a group
const TAG_MIME = 'application/x-edgar-tag';

/** "[move topLeft]" → { name: 'move', arg: 'topLeft' } */
export function parseTag(raw) {
  const m = /^\[([A-Za-z]+)(?:[ :]+([\w.-]+))?\s*\]$/.exec(raw.trim());
  return m ? { name: m[1], arg: m[2] || '' } : null;
}
export const tagText = (name, arg) => `[${name}${arg !== '' && arg != null ? ' ' + arg : ''}]`;
/** "[wave + kick]" → ['[wave]', '[kick]']; a single tag → [itself]; not a tag → null. */
export function groupMembers(raw) {
  const m = /^\[(.*)\]$/.exec(String(raw).trim());
  if (!m) return null;
  const parts = m[1].split('+').map((p) => parseTag(`[${p.trim()}]`));
  return parts.every(Boolean) ? parts.map((p) => tagText(p.name, p.arg)) : null;
}
/** Tags (single or groups) played together, as one tag: ['[wave]', '[kick]'] → '[wave + kick]'. */
export function groupTag(raws) {
  const seen = new Set(), inner = [];
  for (const r of raws) for (const m of groupMembers(r) || []) if (!seen.has(m.toLowerCase())) { seen.add(m.toLowerCase()); inner.push(m.slice(1, -1)); }
  return `[${inner.join(' + ')}]`;
}

const ICONS = {
  gesture: '<path d="M3.5 7.5V4.2M5.6 7V2.6M7.7 7V2.4M9.8 7.4V3.6M3.5 7.5c0 2.6 1.6 4 4 4s3.3-1.6 3.3-3.4V6.6" />',
  face: '<circle cx="6.5" cy="6.5" r="5"/><path d="M4.4 7.8c1.1 1.2 3.1 1.2 4.2 0"/><path d="M4.7 4.9v.4M8.3 4.9v.4" stroke-width="1.8"/>',
  stage: '<path d="M1.5 6.5h8.5M7 3.2l3.3 3.3L7 9.8"/>',
  pause: '<path d="M4.5 3v7M8.5 3v7" stroke-width="2.2"/>',
  art: '<rect x="1.5" y="2.5" width="10" height="8" rx="1.2"/><path d="M2 9.5l3-3.2 2.2 2.2 1.6-1.4L11 9.5"/>',
  other: '<path d="M2 2h4.6l4.9 4.9-4.6 4.6L2 6.6z"/><circle cx="4.6" cy="4.6" r=".6"/>',
  cast: '<circle cx="6.5" cy="4" r="2.4"/><path d="M2 12c.4-2.8 2.2-4.3 4.5-4.3S10.6 9.2 11 12"/>',
};
export const kindIcon = (kind) => `<svg viewBox="0 0 13 13" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[kind] || ICONS.other}</svg>`;

/** Fill a chip element (in the editor or the palette) for a tag. */
export function fillChip(chip, raw, catalog) {
  const members = groupMembers(raw);
  if (members && members.length > 1) { // a group: one chip, its actions side by side
    chip.className = 'chip k-group';
    chip.dataset.raw = raw;
    chip.title = raw + ' – these play at the same time. Click to split them.';
    chip.innerHTML = '';
    members.forEach((m, i) => {
      const t = parseTag(m), kind = catalog.kindOf(t.name);
      if (i) chip.insertAdjacentHTML('beforeend', '<span class="chip-plus">+</span>');
      const part = doc(chip).createElement('span');
      part.className = 'chip-part k-' + kind;
      part.innerHTML = `<span class="chip-ic">${kindIcon(kind)}</span><span class="chip-label"></span>`;
      part.querySelector('.chip-label').textContent = catalog.label(t.name, t.arg);
      chip.appendChild(part);
    });
    return chip;
  }
  const t = parseTag(raw) || { name: raw.replace(/[[\]]/g, ''), arg: '' };
  const kind = catalog.kindOf(t.name);
  chip.className = 'chip k-' + kind;
  chip.dataset.raw = raw;
  chip.title = raw;
  chip.innerHTML = `<span class="chip-ic">${kindIcon(kind)}</span><span class="chip-label"></span>`;
  chip.querySelector('.chip-label').textContent = catalog.label(t.name, t.arg);
  return chip;
}

const doc = (n) => n.ownerDocument || document;

// the word being spoken in each editor (several puppets can talk at once), shown as one CSS highlight
const nowWords = new Map();
function showNowWords() {
  if (!nowWords.size) CSS.highlights.delete('scene-now');
  else CSS.highlights.set('scene-now', new Highlight(...nowWords.values()));
}

export function createScriptEditor(el, { catalog, placeholder = '' }) {
  const doc = el.ownerDocument;
  el.contentEditable = 'true';
  el.spellcheck = true;
  el.classList.add('script-editor');
  el.dataset.placeholder = placeholder;
  el.setAttribute('role', 'textbox');
  el.setAttribute('aria-multiline', 'true');

  // ---- text <-> DOM ----
  const isChip = (n) => n?.nodeType === 1 && n.classList.contains('chip');
  const isEnd = (n) => n?.nodeType === 1 && n.classList.contains('eol');
  function serialize(root) {
    let out = '';
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) out += c.data.replace(/ /g, ' ').replace(/​/g, '');
        else if (c.nodeType !== 1) continue;
        else if (isChip(c)) out += c.dataset.raw;
        else if (c.tagName === 'BR') { if (!isEnd(c)) out += '\n'; }
        else if (c.tagName === 'DIV' || c.tagName === 'P') { if (out && !out.endsWith('\n')) out += '\n'; walk(c); }
        else walk(c);
      }
    };
    walk(root);
    return out;
  }
  function makeChip(raw) {
    const chip = fillChip(doc.createElement('span'), raw, catalog);
    chip.contentEditable = 'false';
    chip.draggable = true;
    const x = doc.createElement('span');
    x.className = 'chip-x'; x.textContent = '×'; x.title = 'Remove';
    chip.appendChild(x);
    return chip;
  }
  function render(value, caret) {
    if (typeof unfollow === 'function') unfollow();
    el.textContent = '';
    let last = 0;
    for (const m of value.matchAll(TAG_RE)) {
      if (m.index > last) el.append(value.slice(last, m.index));
      el.append(makeChip(m[0]));
      last = m.index + m[0].length;
    }
    if (last < value.length) el.append(value.slice(last));
    const eol = doc.createElement('br'); eol.className = 'eol'; // lets a trailing line break show
    el.append(eol);
    el.classList.toggle('empty', !value);
    if (caret != null) setCaret(caret);
  }

  // ---- caret as an offset into the text ----
  const sel = () => doc.getSelection();
  function offsetAt(node, offset) {
    if (!el.contains(node)) return null;
    const chip = node.nodeType === 1 ? node.closest?.('.chip') : node.parentElement?.closest('.chip');
    const r = doc.createRange();
    r.setStart(el, 0);
    if (chip && el.contains(chip)) r.setEndAfter(chip); else r.setEnd(node, offset);
    return serialize(r.cloneContents()).length;
  }
  function getRange() {
    const s = sel();
    if (!s?.rangeCount) return null;
    const r = s.getRangeAt(0);
    if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null;
    const a = offsetAt(r.startContainer, r.startOffset), b = offsetAt(r.endContainer, r.endOffset);
    return { start: Math.min(a, b), end: Math.max(a, b) };
  }
  function domPos(n) { // text offset → [node, offset]
    const kids = [...el.childNodes];
    for (let i = 0; i < kids.length; i++) {
      const c = kids[i];
      if (isEnd(c)) return [el, i];
      if (c.nodeType === 3) { if (n <= c.data.length) return [c, n]; n -= c.data.length; continue; }
      if (n <= 0) return [el, i];
      const len = isChip(c) ? c.dataset.raw.length : serialize({ childNodes: [c] }).length;
      if (n <= len) return [el, i + 1]; // inside a chip → after it
      n -= len;
    }
    return [el, kids.length];
  }
  function setCaret(n) {
    const [node, off] = domPos(n);
    const r = doc.createRange(); r.setStart(node, off); r.collapse(true);
    const s = sel(); s.removeAllRanges(); s.addRange(r);
    lastRange = { start: n, end: n };
  }

  // ---- edits as text operations, with our own undo history ----
  let history = [{ v: '', c: 0 }], hi = 0, lastPush = 0, lastRange = null;
  function record(coalesce = false) {
    const v = serialize(el), c = getRange()?.start ?? v.length;
    if (v === history[hi].v) { history[hi].c = c; return; }
    const now = performance.now();
    if (coalesce && hi > 0 && now - lastPush < 900) history[hi] = { v, c };
    else { history = history.slice(0, hi + 1); history.push({ v, c }); hi++; if (history.length > 200) { history.shift(); hi--; } }
    lastPush = coalesce ? now : 0;
  }
  const emit = () => el.dispatchEvent(new Event('input', { bubbles: true }));
  function setText(v, caret) { render(v, caret); record(); emit(); }
  function replaceRange(start, end, text) {
    const v = serialize(el);
    setText(v.slice(0, start) + text + v.slice(end), start + text.length);
  }
  const locked = () => el.contentEditable !== 'true'; // read-only (a locked layer): nothing changes the text
  /** Put a tag at a text offset with a space either side as needed. */
  function insertTag(raw, at) {
    if (locked()) return null;
    const v = serialize(el);
    if (at == null) at = (lastRange ?? { start: v.length }).start;
    at = Math.max(0, Math.min(at, v.length));
    const before = v[at - 1], after = v[at];
    const text = (before && !/\s/.test(before) ? ' ' : '') + raw + (after == null || !/\s/.test(after) ? ' ' : '');
    setText(v.slice(0, at) + text + v.slice(at), at + text.length);
  }
  function chipRange(chip) {
    const start = offsetAt(chip, 0) - chip.dataset.raw.length; // offsetAt counts up to the end of the chip
    return { start, end: start + chip.dataset.raw.length };
  }
  function removeChip(chip) {
    const v = serialize(el);
    let { start, end } = chipRange(chip);
    if (v[end] === ' ' && (start === 0 || /\s/.test(v[start - 1]))) end++; // don't leave a double space
    else if (v[start - 1] === ' ' && (end === v.length || /\s/.test(v[end]))) start--;
    setText(v.slice(0, start) + v.slice(end), start);
  }
  function replaceChip(chip, raw) {
    const { start, end } = chipRange(chip);
    const v = serialize(el);
    setText(v.slice(0, start) + raw + v.slice(end), start + raw.length);
  }
  function undo(step) {
    const j = hi + step;
    if (j < 0 || j >= history.length) return;
    hi = j; lastPush = 0;
    render(history[hi].v, history[hi].c);
    emit();
  }

  // ---- typing: native, except line breaks, pasting and formatting ----
  el.addEventListener('beforeinput', (e) => {
    const t = e.inputType;
    if (t === 'historyUndo' || t === 'historyRedo') { e.preventDefault(); undo(t === 'historyUndo' ? -1 : 1); return; }
    if (t.startsWith('format')) { e.preventDefault(); return; }
    if (t === 'insertParagraph' || t === 'insertLineBreak') {
      e.preventDefault();
      const r = getRange(); if (r) replaceRange(r.start, r.end, '\n');
    }
  });
  el.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return; // the action list took the key
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(e.shiftKey ? 1 : -1); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); undo(1); }
    else if (e.key === 'Enter') { e.preventDefault(); const r = getRange(); if (r) replaceRange(r.start, r.end, '\n'); }
  });
  el.addEventListener('input', (e) => {
    if (!e.inputType) return; // ours (already recorded)
    // a stray element from the browser (or a completed "[wave]" typed by hand) → redraw from the text
    const stray = [...el.childNodes].some((c) => c.nodeType === 1 && !isChip(c) && !isEnd(c));
    const typedTag = [...el.childNodes].some((c) => c.nodeType === 3 && new RegExp(TAG_RE.source).test(c.data));
    if (stray || typedTag || !el.querySelector(':scope > br.eol')) { const r = getRange(); render(serialize(el), r?.start); }
    el.classList.toggle('empty', !serialize(el));
    record(e.inputType === 'insertText' || e.inputType.startsWith('delete'));
  });
  el.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    const r = getRange(); if (r) replaceRange(r.start, r.end, text);
  });
  const copySel = (e, cut) => {
    const r = getRange(); if (!r || r.start === r.end) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', serialize(el).slice(r.start, r.end));
    if (cut) replaceRange(r.start, r.end, '');
  };
  el.addEventListener('copy', (e) => copySel(e, false));
  el.addEventListener('cut', (e) => copySel(e, true));
  const onSelection = () => { const r = getRange(); if (r) lastRange = r; };
  doc.addEventListener('selectionchange', onSelection);

  // ---- chips: × removes, a click opens the little editor ----
  el.addEventListener('mousedown', (e) => { if (e.target.closest('.chip-x')) e.preventDefault(); });
  el.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip || !el.contains(chip)) return;
    e.preventDefault();
    if (e.target.closest('.chip-x')) { closePopover(); removeChip(chip); return; }
    openPopover(chip);
  });

  // ---- drag and drop: from the palette, or a chip moved within the script ----
  let dragChip = null;
  const marker = doc.createElement('div');
  marker.className = 'drop-caret';
  // dropping onto the middle of a chip groups the two (they play at the same time); near its edges, before / after it
  let groupTarget = null;
  function chipUnder(x, y) {
    const hit = doc.elementFromPoint(x, y)?.closest?.('.chip');
    if (!hit || !el.contains(hit) || hit === dragChip) return null;
    const b = hit.getBoundingClientRect(), edge = Math.min(14, b.width * 0.22);
    return x > b.left + edge && x < b.right - edge ? hit : null;
  }
  function setGroupTarget(chip) {
    if (groupTarget === chip) return;
    groupTarget?.classList.remove('group-target');
    groupTarget = chip;
    chip?.classList.add('group-target');
  }
  function pointOffset(x, y) {
    let node, off;
    if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(x, y); node = p?.offsetNode; off = p?.offset; }
    else if (doc.caretRangeFromPoint) { const r = doc.caretRangeFromPoint(x, y); node = r?.startContainer; off = r?.startOffset; }
    const chip = (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.('.chip');
    if (chip && el.contains(chip)) { // over a chip: before or after it, whichever half
      const b = chip.getBoundingClientRect();
      const { start, end } = chipRange(chip);
      return x < b.left + b.width / 2 ? start : end;
    }
    if (!node || !el.contains(node)) return serialize(el).length;
    return offsetAt(node, off);
  }
  function showMarker(at) {
    const [node, off] = domPos(at);
    const r = doc.createRange(); r.setStart(node, off); r.collapse(true);
    let rect = r.getClientRects()[0];
    if (!rect || (!rect.height && !rect.left)) { // next to a chip, or empty: measure with a stand-in
      const probe = doc.createElement('span'); probe.textContent = '​';
      r.insertNode(probe); rect = probe.getBoundingClientRect(); probe.remove();
      el.normalize();
    }
    const host = el.parentElement, hb = host.getBoundingClientRect();
    if (marker.parentNode !== host) host.appendChild(marker);
    Object.assign(marker.style, { left: rect.left - hb.left + host.scrollLeft - 1 + 'px', top: rect.top - hb.top + host.scrollTop + 'px', height: (rect.height || 18) + 'px' });
    marker.hidden = false;
  }
  el.addEventListener('dragstart', (e) => {
    const chip = e.target.closest?.('.chip');
    if (!chip) return;
    dragChip = chip;
    chip.classList.add('dragging');
    e.dataTransfer.setData(TAG_MIME, chip.dataset.raw);
    e.dataTransfer.setData('text/plain', chip.dataset.raw);
    e.dataTransfer.effectAllowed = 'copyMove';
  });
  el.addEventListener('dragend', () => { dragChip?.classList.remove('dragging'); dragChip = null; marker.hidden = true; setGroupTarget(null); });
  el.addEventListener('dragover', (e) => {
    const types = [...e.dataTransfer.types];
    if (!types.includes(TAG_MIME) && !types.includes('text/plain')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = dragChip ? 'move' : 'copy';
    el.classList.add('drop-target');
    const onto = types.includes(TAG_MIME) || dragChip ? chipUnder(e.clientX, e.clientY) : null;
    setGroupTarget(onto);
    if (onto) marker.hidden = true; else showMarker(pointOffset(e.clientX, e.clientY));
  });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) { el.classList.remove('drop-target'); marker.hidden = true; setGroupTarget(null); } });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    if (locked()) { el.classList.remove('drop-target'); marker.hidden = true; setGroupTarget(null); return; }
    el.classList.remove('drop-target'); marker.hidden = true;
    const raw = e.dataTransfer.getData(TAG_MIME) || e.dataTransfer.getData('text/plain');
    const onto = groupTarget; setGroupTarget(null);
    if (!raw) return;
    if (onto && groupMembers(raw)) { // group: the target chip becomes both; a chip moved here leaves its old place
      const v = serialize(el), t = chipRange(onto), merged = groupTag([onto.dataset.raw, raw]);
      let next = v.slice(0, t.start) + merged + v.slice(t.end), caret = t.start + merged.length;
      if (dragChip && el.contains(dragChip)) {
        let { start, end } = chipRange(dragChip);
        if (v[end] === ' ' && (start === 0 || /\s/.test(v[start - 1]))) end++;
        const shift = start > t.start ? merged.length - (t.end - t.start) : 0;
        next = next.slice(0, start + shift) + next.slice(end + shift);
        if (start < t.start) caret -= end - start;
      }
      dragChip = null;
      el.focus();
      setText(next, caret);
      return;
    }
    let at = pointOffset(e.clientX, e.clientY);
    if (dragChip && el.contains(dragChip)) { // move: take it out first
      const v = serialize(el);
      let { start, end } = chipRange(dragChip);
      if (at >= start && at <= end) return; // dropped onto itself
      if (v[end] === ' ') end++;
      const rest = v.slice(0, start) + v.slice(end);
      if (at > start) at -= end - start;
      render(rest);
      dragChip = null;
    }
    el.focus();
    if (parseTag(raw)) insertTag(raw, at);
    else replaceRange(at, at, raw);
  });

  // ---- the little chip editor ----
  let pop = null;
  function closePopover() { pop?.remove(); pop = null; el.querySelectorAll('.chip.editing').forEach((c) => c.classList.remove('editing')); }
  function openPopover(chip) {
    closePopover();
    if (locked()) return;
    if ((groupMembers(chip.dataset.raw) || []).length > 1) return openGroupPopover(chip);
    const index = [...el.querySelectorAll('.chip')].indexOf(chip);
    const current = () => el.querySelectorAll('.chip')[index];
    chip.classList.add('editing');
    pop = doc.createElement('div');
    pop.className = 'chip-pop';
    const t = parseTag(chip.dataset.raw) || { name: '', arg: '' };
    const verbSel = doc.createElement('select');
    let known = false;
    for (const g of catalog.verbGroups()) {
      const og = doc.createElement('optgroup'); og.label = g.label;
      for (const v of g.verbs) { og.append(new Option(catalog.label(v, ''), v)); if (v.toLowerCase() === t.name.toLowerCase()) known = v; }
      verbSel.append(og);
    }
    if (!known) verbSel.append(new Option(t.name, t.name));
    verbSel.value = known || t.name;
    const argBox = doc.createElement('span'); argBox.className = 'chip-pop-arg';
    const rawIn = doc.createElement('input'); rawIn.className = 'chip-pop-raw'; rawIn.spellcheck = false; rawIn.title = 'The action as written in the script';
    let argEl = null;
    function buildArg(verb, value) {
      argBox.textContent = ''; argEl = null;
      const spec = catalog.argFor(verb);
      if (!spec) return;
      if (spec.type === 'choice') {
        argEl = doc.createElement('select');
        if (spec.optional) argEl.append(new Option(spec.optionalLabel || '—', ''));
        for (const o of spec.options) argEl.append(typeof o === 'string' ? new Option(catalog.label('', o) || o, o) : new Option(o.label, o.value));
        if (value && ![...argEl.options].some((o) => o.value === value)) argEl.append(new Option(value, value));
        argEl.value = value || (spec.optional ? '' : argEl.options[0]?.value || '');
      } else {
        argEl = doc.createElement('input');
        argEl.type = 'number';
        Object.assign(argEl, { min: spec.min ?? '', max: spec.max ?? '', step: spec.step ?? 'any', placeholder: spec.placeholder || '' });
        argEl.value = value;
      }
      if (spec.label) { const l = doc.createElement('span'); l.className = 'chip-pop-unit'; l.textContent = spec.label; argBox.append(argEl, l); } else argBox.append(argEl);
      argEl.addEventListener(spec.type === 'choice' ? 'change' : 'input', apply);
    }
    function apply() {
      const raw = tagText(verbSel.value, argEl?.value.trim() ?? '');
      rawIn.value = raw;
      const c = current(); if (c && c.dataset.raw !== raw) { replaceChip(c, raw); current()?.classList.add('editing'); }
    }
    verbSel.onchange = () => { buildArg(verbSel.value, ''); apply(); };
    rawIn.onchange = () => {
      const p = parseTag(rawIn.value.startsWith('[') ? rawIn.value : `[${rawIn.value}]`);
      if (!p) { rawIn.value = current()?.dataset.raw || ''; return; }
      const raw = tagText(p.name, p.arg);
      const c = current(); if (c) replaceChip(c, raw);
      closePopover(); openPopover(current());
    };
    buildArg(verbSel.value, t.arg);
    rawIn.value = chip.dataset.raw;
    const del = doc.createElement('button'); del.textContent = 'Remove'; del.className = 'chip-pop-del';
    del.onclick = () => { const c = current(); closePopover(); if (c) removeChip(c); el.focus(); };
    const done = doc.createElement('button'); done.textContent = 'Done'; done.className = 'primary';
    done.onclick = () => { const c = current(); closePopover(); if (c) { el.focus(); setCaret(chipRange(c).end); } };
    const row1 = doc.createElement('div'); row1.className = 'chip-pop-row'; row1.append(verbSel, argBox);
    const row2 = doc.createElement('div'); row2.className = 'chip-pop-row'; row2.append(rawIn, del, done);
    pop.append(row1, row2);
    pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done.click(); } if (e.key === 'Enter' && e.target !== rawIn) { e.preventDefault(); done.click(); } });
    doc.body.appendChild(pop);
    const b = chip.getBoundingClientRect(), view = doc.defaultView;
    pop.style.left = Math.max(8, Math.min(b.left, view.innerWidth - pop.offsetWidth - 8)) + 'px';
    pop.style.top = (b.bottom + pop.offsetHeight + 10 > view.innerHeight ? b.top - pop.offsetHeight - 6 : b.bottom + 6) + 'px';
    setTimeout(() => doc.addEventListener('pointerdown', function off(ev) {
      if (!pop) return doc.removeEventListener('pointerdown', off);
      if (pop.contains(ev.target) || ev.target.closest?.('.chip.editing')) return;
      closePopover(); doc.removeEventListener('pointerdown', off);
    }), 0);
    verbSel.focus();
  }

  /** A group chip: what's in it (each can be taken out), or split it back into separate actions. */
  function openGroupPopover(chip) {
    const index = [...el.querySelectorAll('.chip')].indexOf(chip);
    const current = () => el.querySelectorAll('.chip')[index];
    chip.classList.add('editing');
    pop = doc.createElement('div');
    pop.className = 'chip-pop';
    const note = doc.createElement('div'); note.className = 'chip-pop-note'; note.textContent = 'These play at the same time:';
    const list = doc.createElement('div'); list.className = 'chip-pop-row chip-pop-members';
    const members = groupMembers(chip.dataset.raw);
    members.forEach((m, i) => {
      const c = fillChip(doc.createElement('span'), m, catalog);
      const x = doc.createElement('span'); x.className = 'chip-x'; x.textContent = '×'; x.title = 'Take this one out of the group';
      x.style.display = 'inline-block';
      x.onclick = () => {
        const rest = members.filter((_, j) => j !== i);
        const c2 = current(); closePopover();
        if (c2) replaceChip(c2, rest.length > 1 ? groupTag(rest) : rest[0]);
        el.focus();
      };
      c.appendChild(x);
      list.appendChild(c);
    });
    const split = doc.createElement('button'); split.textContent = 'Split apart'; split.title = 'One after another instead';
    split.onclick = () => { const c = current(); closePopover(); if (c) replaceChip(c, members.join(' ')); el.focus(); };
    const del = doc.createElement('button'); del.textContent = 'Remove'; del.className = 'chip-pop-del';
    del.onclick = () => { const c = current(); closePopover(); if (c) removeChip(c); el.focus(); };
    const done = doc.createElement('button'); done.textContent = 'Done'; done.className = 'primary';
    done.onclick = () => { const c = current(); closePopover(); if (c) { el.focus(); setCaret(chipRange(c).end); } };
    const row = doc.createElement('div'); row.className = 'chip-pop-row'; row.append(split, del, done);
    pop.append(note, list, row);
    pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done.click(); } });
    doc.body.appendChild(pop);
    const b = chip.getBoundingClientRect(), view = doc.defaultView;
    pop.style.left = Math.max(8, Math.min(b.left, view.innerWidth - pop.offsetWidth - 8)) + 'px';
    pop.style.top = (b.bottom + pop.offsetHeight + 10 > view.innerHeight ? b.top - pop.offsetHeight - 6 : b.bottom + 6) + 'px';
    setTimeout(() => doc.addEventListener('pointerdown', function off(ev) {
      if (!pop) return doc.removeEventListener('pointerdown', off);
      if (pop.contains(ev.target) || ev.target.closest?.('.chip.editing')) return;
      closePopover(); doc.removeEventListener('pointerdown', off);
    }), 0);
    done.focus();
  }

  // ---- adapter for the [action] autocomplete ----
  const autocomplete = {
    before() {
      const s = sel();
      if (!s?.rangeCount || !s.isCollapsed || !el.contains(s.focusNode)) return null;
      return s.focusNode.nodeType === 3 ? s.focusNode.data.slice(0, s.focusOffset) : '';
    },
    after() { const r = getRange(); return r ? serialize(el).slice(r.end) : ''; },
    caretXY() {
      const s = sel(); const r = s.getRangeAt(0).cloneRange();
      let rect = r.getClientRects()[0];
      if (!rect) { const probe = doc.createElement('span'); probe.textContent = '​'; r.insertNode(probe); rect = probe.getBoundingClientRect(); probe.remove(); el.normalize(); }
      return { x: rect.left, y: rect.top, h: rect.height || 18 };
    },
    replaceBefore(len, text, afterLen = 0) { const r = getRange(); if (r) replaceRange(r.start - len, r.end + afterLen, text); },
    insert(text) { const r = getRange(); if (r) replaceRange(r.start, r.end, text); },
  };

  // ---- following along while a scene plays: the current word is highlighted, actions pulse as they fire ----
  const canHighlight = typeof Highlight !== 'undefined' && !!globalThis.CSS?.highlights;
  const pulses = new Map(); // chip → timer
  function nodeAt(n) { // text offset → { chip } or { node, off } in a text node
    for (const c of el.childNodes) {
      if (isEnd(c)) return null;
      if (c.nodeType === 3) { if (n < c.data.length) return { node: c, off: n }; n -= c.data.length; continue; }
      const len = isChip(c) ? c.dataset.raw.length : serialize({ childNodes: [c] }).length;
      if (n < len) return isChip(c) ? { chip: c } : null;
      n -= len;
    }
    return null;
  }
  function reveal(rect) {
    const box = el.closest('.editor-wrap') || el.parentElement;
    if (!rect || !box) return;
    const b = box.getBoundingClientRect();
    if (rect.top < b.top + 6) box.scrollTop -= b.top + 6 - rect.top + 20;
    else if (rect.bottom > b.bottom - 6) box.scrollTop += rect.bottom - b.bottom + 6 + 20;
  }
  function follow({ pos, kind, seconds = 0 }) {
    const hit = nodeAt(pos);
    if (!hit) return;
    if (hit.chip) {
      const chip = hit.chip;
      clearTimeout(pulses.get(chip));
      chip.classList.remove('now'); void chip.offsetWidth; chip.classList.add('now'); // restart the pulse
      pulses.set(chip, setTimeout(() => { chip.classList.remove('now'); pulses.delete(chip); }, Math.max(900, seconds * 1000)));
      reveal(chip.getBoundingClientRect());
      return;
    }
    if (kind !== 'word' || !canHighlight) return;
    const { node, off } = hit;
    let end = off;
    while (end < node.data.length && /[A-Za-z0-9'’]/.test(node.data[end])) end++;
    if (end === off) return;
    const r = doc.createRange(); r.setStart(node, off); r.setEnd(node, end);
    nowWords.set(el, r); showNowWords();
    reveal(r.getBoundingClientRect());
  }
  function unfollow() {
    if (canHighlight && nowWords.delete(el)) showNowWords();
    for (const [chip, t] of pulses) { clearTimeout(t); chip.classList.remove('now'); }
    pulses.clear();
  }

  const api = {
    el,
    follow,
    unfollow,
    get value() { return serialize(el); },
    set value(v) { closePopover(); render(String(v ?? '')); history = [{ v: String(v ?? ''), c: 0 }]; hi = 0; lastRange = null; },
    insertTag,
    focus() { el.focus(); },
    set readOnly(on) { el.contentEditable = on ? 'false' : 'true'; el.classList.toggle('readonly', !!on); closePopover(); },
    autocomplete,
    destroy() { closePopover(); unfollow(); doc.removeEventListener('selectionchange', onSelection); }, // before throwing the element away
    refresh() { const r = doc.activeElement === el ? getRange() : null; render(serialize(el), r?.start); }, // labels changed
  };
  Object.defineProperty(el, 'value', { get: () => api.value, set: (v) => { api.value = v; } });
  render('');
  return api;
}

/** Tabs of draggable action chips. groups: [{ id, label, items(state) → [raw…], spotPicker? }] */
export function createActionPalette(box, { catalog, groups, onInsert, onPreview, spots, spotIcons, initial = {} , onState }) { // onPreview(raw): ▶ beside each chip plays it
  const doc = box.ownerDocument;
  const state = { tab: groups.some((g) => g.id === initial.tab) ? initial.tab : groups[0].id, spot: initial.spot || 'center' };
  box.classList.add('palette');
  const tabs = doc.createElement('div'); tabs.className = 'palette-tabs'; tabs.setAttribute('role', 'tablist');
  const body = doc.createElement('div'); body.className = 'palette-body';
  box.append(tabs, body);
  function render() {
    tabs.textContent = '';
    for (const g of groups) {
      const b = doc.createElement('button');
      b.className = 'palette-tab k-' + g.kind + (g.id === state.tab ? ' active' : '');
      b.innerHTML = `${kindIcon(g.kind)}<span></span>`;
      b.lastChild.textContent = g.label;
      b.setAttribute('role', 'tab');
      b.onclick = () => { state.tab = g.id; onState?.(state); render(); };
      tabs.appendChild(b);
    }
    body.textContent = '';
    const g = groups.find((x) => x.id === state.tab);
    if (g.spotPicker) {
      const pick = doc.createElement('div'); pick.className = 'palette-spots'; pick.title = 'Where to (for the moves)';
      for (const s of spots) {
        const b = doc.createElement('button');
        b.textContent = spotIcons[s]; b.title = s;
        b.className = s === state.spot ? 'active' : '';
        b.onclick = () => { state.spot = s; onState?.(state); render(); };
        pick.appendChild(b);
      }
      body.appendChild(pick);
    }
    for (const section of g.items(state)) {
      const wrap = doc.createElement('div'); wrap.className = 'palette-set';
      if (section.title) { const h = doc.createElement('div'); h.className = 'palette-set-title'; h.textContent = section.title; wrap.appendChild(h); }
      for (const raw of section.items) {
        const chip = fillChip(doc.createElement('span'), raw, catalog);
        chip.draggable = true;
        chip.tabIndex = 0;
        chip.title = `${raw}: drag into the script, or click to add it at the cursor`;
        chip.addEventListener('dragstart', (e) => { e.dataTransfer.setData(TAG_MIME, raw); e.dataTransfer.setData('text/plain', raw); e.dataTransfer.effectAllowed = 'copy'; });
        // no preventDefault on mousedown here: it would stop the browser starting a drag (the editor remembers its cursor anyway)
        chip.onclick = () => onInsert(raw);
        chip.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onInsert(raw); } };
        if (!onPreview) { wrap.appendChild(chip); continue; }
        const item = doc.createElement('span'); item.className = 'palette-item';
        const play = doc.createElement('button');
        play.type = 'button'; play.className = 'palette-try'; play.textContent = '▶';
        play.title = `Preview ${raw} on the selected puppet (not added to the script)`;
        play.onclick = () => onPreview(raw);
        item.append(chip, play);
        wrap.appendChild(item);
      }
      body.appendChild(wrap);
    }
  }
  render();
  return { render };
}
