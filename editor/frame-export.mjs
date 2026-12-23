// Export the frame at the playhead: the stage as it is drawn now, as one SVG file (vector where it can be), or as a PNG, JPEG or WebP picture.
// The stage is HTML (the puppets' and shapes' SVGs, pictures, videos, canvases and text, moved by CSS transforms), so this walks it and writes
// the same picture as SVG: each element a <g> with its transform (from where it is drawn), opacity, filter and blend; inline SVGs copied with their
// computed styles and the defs they use; pictures, videos and canvases as <image>s; text as <text>, with its fonts embedded. Everything is in the
// file, so it opens anywhere, and a picture is that SVG drawn on a canvas. CSS backgrounds (gradients, textures) become SVG gradients and patterns:
// no <foreignObject>, which other programs don't draw and which stops the browser making a picture of it.

import { stageEl } from './stage.mjs';
import { comp, scene } from './state.mjs';
import { stageOf } from '../shared/stage-size.mjs';
import { playT, fmtT } from './timeline.mjs';

const SVGNS = 'http://www.w3.org/2000/svg';
/** The stage's size in the show (the preview draws it at whatever size fits). */
export const FRAME_W = 1920;
/** Editor furniture on the stage, never part of the picture. */
const SKIP = '.art-sel, .art-h, .pen-layer, .shape-tool-layer, .show-hud, .show-end, .stage-art.ghost, .stage-art.rig3d, .layer-off:not(.mask-group.source > *), [hidden], script, style, template';
const n = (v) => (Math.abs(v) < 1e-9 ? 0 : +v.toFixed(3));
const mat = (m) => `matrix(${n(m.a)} ${n(m.b)} ${n(m.c)} ${n(m.d)} ${n(m.e)} ${n(m.f)})`;
const isId = (m) => m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && Math.abs(m.e) < 1e-9 && Math.abs(m.f) < 1e-9;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A blob as a data: URL. */
const dataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
const urlCache = new Map();
/** A file by URL, as a data: URL (null if it can't be had). */
function inline(url) {
  if (!url || url.startsWith('data:')) return Promise.resolve(url);
  if (!urlCache.has(url)) urlCache.set(url, fetch(url).then((r) => (r.ok ? r.blob() : null)).then((b) => (b ? dataUrl(b) : null)).catch(() => null));
  return urlCache.get(url);
}
/** A picture, video frame or canvas as a PNG data: URL, drawn now (null if it can't be read, e.g. a video from elsewhere). */
function snapshot(el) {
  const w = el.videoWidth || el.naturalWidth || el.width, h = el.videoHeight || el.naturalHeight || el.height;
  if (!w || !h) return null;
  try { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); c.getContext('2d').drawImage(el, 0, 0); return c.toDataURL('image/png'); } catch { return null; }
}

/** CSS filter functions as SVG <filter>s (so other programs draw them too), in the order CSS applies them: the ids, first applied first. A url(#…)
 *  is the page's own filter, copied as it is; the functions between them become filters of primitives. */
function cssFilter(value, ctx) {
  if (!value || value === 'none') return [];
  const num = (s, pct = true) => { const v = parseFloat(s); return /%$/.test(s.trim()) && pct ? v / 100 : v; };
  const ft = (type, vals) => `<feComponentTransfer>${['R', 'G', 'B'].map((c) => `<feFunc${c} type="${type}" ${vals}/>`).join('')}</feComponentTransfer>`;
  const ids = [];
  let body = '';
  const flush = () => { if (!body) return; const id = `xf${ctx.seq++}`; ctx.defs.push(`<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">${body}</filter>`); ids.push(id); body = ''; };
  for (const [, fn, arg] of value.matchAll(/([a-z-]+)\(((?:[^()]|\([^()]*\))*)\)/g)) {
    const a = arg.trim();
    if (fn === 'url') { flush(); const id = a.replace(/^["']?#?|["']?$/g, ''); ctx.wantIds.add(id); ids.push(id); }
    else if (fn === 'blur') body += `<feGaussianBlur stdDeviation="${parseFloat(a) || 0}"/>`;
    else if (fn === 'brightness') body += ft('linear', `slope="${num(a)}"`);
    else if (fn === 'contrast') { const k = num(a); body += ft('linear', `slope="${k}" intercept="${n(0.5 - 0.5 * k)}"`); }
    else if (fn === 'opacity') body += `<feComponentTransfer><feFuncA type="linear" slope="${num(a)}"/></feComponentTransfer>`;
    else if (fn === 'invert') { const k = num(a); body += ft('table', `tableValues="${k} ${n(1 - k)}"`); }
    else if (fn === 'saturate') body += `<feColorMatrix type="saturate" values="${num(a)}"/>`;
    else if (fn === 'grayscale') body += `<feColorMatrix type="saturate" values="${n(1 - Math.min(1, num(a)))}"/>`;
    else if (fn === 'hue-rotate') body += `<feColorMatrix type="hueRotate" values="${/rad$/.test(a) ? (parseFloat(a) * 180) / Math.PI : /turn$/.test(a) ? parseFloat(a) * 360 : parseFloat(a) || 0}"/>`;
    else if (fn === 'sepia') { const k = Math.min(1, num(a)), m = (x, s) => n(x + (s - x) * k); body += `<feColorMatrix type="matrix" values="${m(1, 0.393)} ${m(0, 0.769)} ${m(0, 0.189)} 0 0 ${m(0, 0.349)} ${m(1, 0.686)} ${m(0, 0.168)} 0 0 ${m(0, 0.272)} ${m(0, 0.534)} ${m(1, 0.131)} 0 0 0 0 0 1 0"/>`; }
    else if (fn === 'drop-shadow') {
      const col = a.match(/(rgba?\([^)]*\)|#[0-9a-f]+|[a-z]+)(?=\s|$)/i)?.[1] || 'rgba(0,0,0,.5)', l = a.replace(col, '').trim().split(/\s+/).map(parseFloat);
      body += `<feDropShadow dx="${l[0] || 0}" dy="${l[1] || 0}" stdDeviation="${(l[2] || 0) / 2}" flood-color="${esc(col)}"/>`;
    }
  }
  flush();
  return ids;
}

/** Where el's box is in its parent's (the parent's local space, before its own transform): with its transform, the matrix that takes el's
 *  local points to the parent's. From where it is drawn on screen: an affine map takes the box's centre to its bounding box's centre, so this
 *  holds however the ancestors are turned or scaled (2D transforms; 3D ones are drawn flat). */
function placeIn(el, parentScreen, cs, w, h) {
  const r = el.getBoundingClientRect(), c = parentScreen.inverse().transformPoint(new DOMPoint(r.left + r.width / 2, r.top + r.height / 2));
  const L = cs.transform && cs.transform !== 'none' ? DOMMatrix.fromMatrix(new DOMMatrix(cs.transform)) : new DOMMatrix();
  const [ox, oy] = (cs.transformOrigin || '0 0').split(' ').map(parseFloat);
  const local = new DOMMatrix().translate(ox, oy).multiply(L).translate(-ox, -oy); // (about its origin)
  const mid = local.transformPoint(new DOMPoint(w / 2, h / 2));
  return new DOMMatrix().translate(c.x - mid.x, c.y - mid.y).multiply(local);
}

/** The properties a copied SVG element keeps, as they are drawn now (the app's CSS isn't in the file), and their initial values (left out). */
const SVG_PROPS = {
  fill: 'rgb(0, 0, 0)', 'fill-opacity': '1', 'fill-rule': 'nonzero', stroke: 'none', 'stroke-width': '1px', 'stroke-opacity': '1',
  'stroke-linecap': 'butt', 'stroke-linejoin': 'miter', 'stroke-dasharray': 'none', 'stroke-dashoffset': '0px', 'stroke-miterlimit': '4',
  opacity: '1', visibility: 'visible', 'clip-path': 'none', mask: 'none', filter: 'none', 'mix-blend-mode': 'normal',
  'stop-color': 'rgb(0, 0, 0)', 'stop-opacity': '1', 'paint-order': 'normal', 'vector-effect': 'none',
  'font-family': null, 'font-size': null, 'font-weight': null, 'font-style': null, 'text-anchor': 'start', 'dominant-baseline': 'auto', 'letter-spacing': 'normal',
};
/** The ones a child gets from its parent: written only where they differ from the parent's (else the inheritance, a <use>'s included, does it). */
const INHERITED = new Set(['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-miterlimit', 'visibility', 'paint-order', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline', 'letter-spacing']);
const TEXTY = new Set(['text', 'tspan', 'textPath']);
const NO_STYLE = new Set(['defs', 'style', 'title', 'desc', 'metadata', 'linearGradient', 'radialGradient', 'pattern', 'filter', 'clipPath', 'mask', 'symbol', 'marker']);

/** A copy of an inline <svg> as it looks now: each part's computed look written on it, its CSS transform baked into its transform attribute,
 *  hidden parts left out, pictures inlined. */
async function copySvg(svg, w, h, ctx) {
  const out = svg.cloneNode(true);
  const src = [svg, ...svg.querySelectorAll('*')], dst = [out, ...out.querySelectorAll('*')];
  const drop = [];
  for (let i = 0; i < src.length; i++) {
    const s = src[i], d = dst[i];
    for (const a of ['href', 'xlink:href']) { const v = s.getAttribute(a); if (v?.startsWith('#')) ctx.wantIds.add(v.slice(1)); }
    for (const a of s.attributes) for (const m of a.value.matchAll(/url\(["']?#([^)"']+)["']?\)/g)) ctx.wantIds.add(m[1]);
    const inDefs = s !== svg && !!s.parentElement?.closest('defs, clipPath, mask, pattern, symbol, marker'); // (not drawn where they are: drawn by what points at them)
    if (s.localName === 'style' || s.localName === 'title' || s.localName === 'desc' || s.localName === 'metadata' || s.closest('filter')) continue;
    const cs = getComputedStyle(s);
    if (!inDefs && cs.display === 'none' && !NO_STYLE.has(s.localName)) { drop.push(d); continue; }
    const pcs = s === svg ? null : getComputedStyle(s.parentElement);
    const style = [];
    for (const [p, init] of Object.entries(SVG_PROPS)) {
      if (p.startsWith('font') && !TEXTY.has(s.localName)) continue;
      if (p.startsWith('stop') && s.localName !== 'stop') continue;
      if (s === svg && !INHERITED.has(p)) continue; // (its own opacity, filter and blend are on the <g> around it)
      const v = cs.getPropertyValue(p);
      if (!v || (pcs && INHERITED.has(p) ? v === pcs.getPropertyValue(p) : v === init)) continue;
      for (const m of v.matchAll(/url\(["']?#([^)"']+)["']?\)/g)) ctx.wantIds.add(m[1]);
      style.push(`${p}:${v.replace(/"/g, "'")}`);
      if (p.startsWith('font')) ctx.families.add(cs.fontFamily);
    }
    if (style.length) d.setAttribute('style', style.join(';')); else d.removeAttribute('style');
    if (s.localName === 'image') {
      const href = s.getAttribute('href') || s.getAttribute('xlink:href');
      if (href && !href.startsWith('#')) { const u = await inline(new URL(href, location.href).href); if (u) { d.removeAttribute('xlink:href'); d.setAttribute('href', u); } }
    }
    if (inDefs) continue;
    if (s !== svg && s instanceof SVGGraphicsElement && s.getCTM && s.parentNode?.getCTM) {
      const pm = s.parentNode.getCTM(), m = s.getCTM();
      if (pm && m) { const local = pm.inverse().multiply(m); if (isId(local)) d.removeAttribute('transform'); else d.setAttribute('transform', mat(local)); }
    }
  }
  drop.forEach((d) => d.remove());
  out.querySelectorAll('script, foreignObject').forEach((x) => x.remove());
  out.querySelectorAll('[id]').forEach((x) => ctx.own.add(x.id)); // (in the file already: the page's copy of them isn't needed, and the first of two would win)
  out.removeAttribute('class'); out.removeAttribute('id');
  out.setAttribute('x', 0); out.setAttribute('y', 0); out.setAttribute('width', n(w)); out.setAttribute('height', n(h));
  if (!out.hasAttribute('viewBox') && svg.viewBox?.baseVal?.width) { const v = svg.viewBox.baseVal; out.setAttribute('viewBox', `${v.x} ${v.y} ${v.width} ${v.height}`); }
  if (getComputedStyle(svg).overflow === 'visible') out.setAttribute('overflow', 'visible');
  return new XMLSerializer().serializeToString(out).replace(/ xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, '');
}

const measure = document.createElement('canvas').getContext('2d');
/** HTML text as SVG <text>: one per line as the browser laid it out (from where its letters are drawn), in its font and colour. */
function textOf(node, toLocal, ctx) {
  const el = node.parentElement, cs = getComputedStyle(el);
  if (cs.visibility === 'hidden' || +cs.opacity === 0) return '';
  const str = node.data, range = document.createRange(), lines = [];
  let line = null;
  for (let i = 0; i < str.length; i++) {
    range.setStart(node, i); range.setEnd(node, i + 1);
    const r = range.getClientRects()[0];
    if (!r || (!r.width && !/\S/.test(str[i]))) continue;
    const c = toLocal.transformPoint(new DOMPoint(r.left + r.width / 2, r.top + r.height / 2));
    if (!line || Math.abs(c.y - line.cy) > parseFloat(cs.fontSize) * 0.5) { line = { cy: c.y, x: c.x, text: '', first: str[i] }; lines.push(line); }
    line.text += str[i];
  }
  if (!lines.length) return '';
  const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  measure.font = font;
  const mm = measure.measureText('Hg'), asc = mm.fontBoundingBoxAscent ?? parseFloat(cs.fontSize) * 0.8, desc = mm.fontBoundingBoxDescent ?? parseFloat(cs.fontSize) * 0.2;
  ctx.families.add(cs.fontFamily);
  const stroke = parseFloat(cs.webkitTextStrokeWidth) > 0 ? ` stroke="${esc(cs.webkitTextStrokeColor)}" stroke-width="${parseFloat(cs.webkitTextStrokeWidth)}" paint-order="stroke"` : '';
  const ls = cs.letterSpacing !== 'normal' ? ` letter-spacing="${parseFloat(cs.letterSpacing) || 0}"` : '';
  const fill = cs.webkitTextFillColor && cs.webkitTextFillColor !== cs.color && !/rgba\(0, 0, 0, 0\)/.test(cs.webkitTextFillColor) ? cs.webkitTextFillColor : cs.color;
  const text = (dx, dy, col, extra = '') => lines.map((L) => {
    const fw = measure.measureText(L.first).width;
    return `<text x="${n(L.x - fw / 2 + dx)}" y="${n(L.cy - (asc + desc) / 2 + asc + dy)}" font-family="${esc(cs.fontFamily)}" font-size="${parseFloat(cs.fontSize)}" font-weight="${cs.fontWeight}" font-style="${cs.fontStyle}" fill="${esc(col)}"${extra}${ls} xml:space="preserve">${esc(L.text.replace(/\s+$/, ''))}</text>`;
  }).join('');
  let shadows = ''; // (text-shadow: copies under the text, the first on top; the app draws outlines with them)
  if (cs.textShadow && cs.textShadow !== 'none') {
    for (const sh of splitTop(cs.textShadow).reverse()) {
      const col = sh.match(/(rgba?\([^)]*\)|#[0-9a-f]+)/i)?.[1] || fill, [dx = 0, dy = 0, blur = 0] = sh.replace(col, '').trim().split(/\s+/).map(parseFloat);
      let blurF = '';
      if (blur > 0) { const id = `xf${ctx.seq++}`; ctx.defs.push(`<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${n(blur / 2)}"/></filter>`); blurF = ` filter="url(#${id})"`; }
      shadows += text(dx, dy, col, blurF);
    }
  }
  return shadows + text(0, 0, fill, stroke);
}

/** Split at the commas that aren't inside brackets. */
const splitTop = (v) => { const out = []; let d = 0, cur = ''; for (const ch of v) { if (ch === '(') d++; else if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; };
const len = (v, of) => (/%$/.test(v) ? (parseFloat(v) / 100) * of : parseFloat(v) || 0);
/** A gradient's colour stops as <stop>s (positions that aren't given are spread evenly, as CSS does). total: the gradient line's length in px. */
function stops(parts, total) {
  const list = parts.map((p) => { const m = p.match(/^(.*?\))\s*(.*)$|^(\S+)\s*(.*)$/); const col = (m[1] || m[3]).trim(), at = (m[2] ?? m[4] ?? '').trim().split(/\s+/).filter(Boolean); return { col, at: at.length ? at.map((a) => len(a, total) / (total || 1)) : null }; })
    .flatMap((x) => (x.at?.length === 2 ? [{ col: x.col, at: x.at[0] }, { col: x.col, at: x.at[1] }] : [{ col: x.col, at: x.at?.[0] ?? null }]));
  if (list[0].at == null) list[0].at = 0;
  if (list[list.length - 1].at == null) list[list.length - 1].at = 1;
  for (let i = 1; i < list.length; i++) {
    if (list[i].at != null) { list[i].at = Math.max(list[i].at, list[i - 1].at); continue; }
    let j = i; while (list[j].at == null) j++;
    for (let k = i; k < j; k++) list[k].at = list[i - 1].at + ((list[j].at - list[i - 1].at) * (k - i + 1)) / (j - i + 1);
  }
  return list.map((x) => `<stop offset="${n(x.at)}" stop-color="${esc(x.col)}"/>`).join('');
}
/** One CSS background layer (a gradient or a picture) as SVG over a w × h box, or '' if it can't be written. */
function bgLayer(layer, size, pos, repeat, w, h, ctx) {
  const id = `xg${ctx.seq++}`;
  const lin = layer.match(/^(repeating-)?linear-gradient\((.*)\)$/s), rad = layer.match(/^(repeating-)?radial-gradient\((.*)\)$/s);
  const spread = (lin || rad)?.[1] ? ' spreadMethod="repeat"' : '';
  if (lin) {
    const parts = splitTop(lin[2]);
    let ang = 180;
    if (/^to\s/.test(parts[0])) { const d = parts.shift(); const x = /left/.test(d) ? -1 : /right/.test(d) ? 1 : 0, y = /top/.test(d) ? -1 : /bottom/.test(d) ? 1 : 0; ang = x && y ? (Math.atan2(x * h, -y * w) * 180) / Math.PI : x ? 90 * x : y < 0 ? 0 : 180; }
    else if (/^-?[\d.]+(deg|rad|turn|grad)$/.test(parts[0])) { const a = parts.shift(); ang = /rad$/.test(a) ? (parseFloat(a) * 180) / Math.PI : /turn$/.test(a) ? parseFloat(a) * 360 : /grad$/.test(a) ? parseFloat(a) * 0.9 : parseFloat(a); }
    const r = (ang * Math.PI) / 180, dx = Math.sin(r), dy = -Math.cos(r), L = Math.abs(w * dx) + Math.abs(h * dy); // (CSS: the line through the middle, long enough to reach the corners)
    ctx.defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(w / 2 - (dx * L) / 2)}" y1="${n(h / 2 - (dy * L) / 2)}" x2="${n(w / 2 + (dx * L) / 2)}" y2="${n(h / 2 + (dy * L) / 2)}"${spread}>${stops(parts, L)}</linearGradient>`);
    return `<rect width="${n(w)}" height="${n(h)}" fill="url(#${id})"/>`;
  }
  if (rad) {
    const parts = splitTop(rad[2]);
    let shape = 'ellipse', kw = 'farthest-corner', cx = w / 2, cy = h / 2, rx = null, ry = null;
    if (!/^((rgb|hsl|lab|lch|oklab|oklch|color)a?\(|#|transparent|currentcolor)/i.test(parts[0])) { // (a computed style's colours are rgb(…); anything else first is the shape, size and centre)
      const head = parts.shift(), [sz, at] = head.split(/\s*\bat\b\s*/);
      if (/circle/.test(sz)) shape = 'circle';
      const k = sz.match(/(closest|farthest)-(side|corner)/); if (k) kw = k[0];
      const lens = sz.replace(/circle|ellipse|(closest|farthest)-(side|corner)/g, '').trim().split(/\s+/).filter(Boolean);
      if (lens.length) { rx = len(lens[0], w); ry = lens[1] ? len(lens[1], h) : rx; if (lens.length === 1) shape = 'circle'; }
      if (at) { const p = at.trim().split(/\s+/), kx = { left: '0%', center: '50%', right: '100%' }, ky = { top: '0%', center: '50%', bottom: '100%' }; const [px, py = 'center'] = p.length === 1 && ky[p[0]] && p[0] !== 'center' ? ['center', p[0]] : p; cx = len(kx[px] || px, w); cy = len(ky[py] || py, h); }
    }
    if (rx == null) {
      const sx = [cx, w - cx], sy = [cy, h - cy], pick = /closest/.test(kw) ? Math.min : Math.max;
      if (/side/.test(kw)) { rx = pick(...sx); ry = pick(...sy); if (shape === 'circle') rx = ry = pick(rx, ry); }
      else { const cxs = pick(...sx), cys = pick(...sy); if (shape === 'circle') rx = ry = Math.hypot(cxs, cys); else { rx = cxs * Math.SQRT2; ry = cys * Math.SQRT2; } }
    }
    rx = Math.max(rx, 1e-3); ry = Math.max(ry, 1e-3);
    ctx.defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${n(cx)} ${n(cy)}) scale(${n(rx)} ${n(ry)})"${spread}>${stops(parts, rx)}</radialGradient>`);
    return `<rect width="${n(w)}" height="${n(h)}" fill="url(#${id})"/>`;
  }
  const url = layer.match(/^url\(["']?(data:[^"')]+)["']?\)$/)?.[1];
  if (url) { // (the app's own textures are data: URLs drawn on a canvas; their size from the picture itself)
    const sz = size.split(/\s+/), tw = sz[0] === 'auto' || sz[0] === 'cover' || sz[0] === 'contain' ? null : len(sz[0], w), th = sz[1] && sz[1] !== 'auto' ? len(sz[1], h) : tw;
    if (/cover|contain/.test(size) || !tw || repeat.startsWith('no-repeat')) return `<image width="${n(w)}" height="${n(h)}" preserveAspectRatio="${size === 'contain' ? 'xMidYMid meet' : size === 'cover' ? 'xMidYMid slice' : 'none'}" href="${url}"/>`;
    const [px, py = px] = pos.split(/\s+/);
    ctx.defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" x="${n(len(px, w - tw))}" y="${n(len(py, h - th))}" width="${n(tw)}" height="${n(th)}"><image width="${n(tw)}" height="${n(th)}" preserveAspectRatio="none" href="${url}"/></pattern>`);
    return `<rect width="${n(w)}" height="${n(h)}" fill="url(#${id})"/>`;
  }
  return '';
}

const clear = (c) => /rgba\(0, 0, 0, 0\)|transparent/.test(c);
/** An HTML box's own painting: its background colour and pictures / gradients (as SVG), and its border. */
function boxPaint(cs, w, h, ctx) {
  let s = '';
  const rx = parseFloat(cs.borderTopLeftRadius) || 0, rr = rx ? ` rx="${n(Math.min(rx, w / 2, h / 2))}"` : '';
  if (!clear(cs.backgroundColor)) s += `<rect width="${n(w)}" height="${n(h)}"${rr} fill="${esc(cs.backgroundColor)}"/>`;
  if (cs.backgroundImage !== 'none') {
    const layers = splitTop(cs.backgroundImage), sizes = splitTop(cs.getPropertyValue('background-size')), poss = splitTop(cs.getPropertyValue('background-position')), reps = splitTop(cs.getPropertyValue('background-repeat'));
    let img = '';
    for (let i = layers.length - 1; i >= 0; i--) img += bgLayer(layers[i], sizes[i % sizes.length] || 'auto', poss[i % poss.length] || '0% 0%', reps[i % reps.length] || 'repeat', w, h, ctx); // (the first is on top)
    if (img && rx) { const id = `xc${ctx.seq++}`; ctx.defs.push(`<clipPath id="${id}"><rect width="${n(w)}" height="${n(h)}"${rr}/></clipPath>`); img = `<g clip-path="url(#${id})">${img}</g>`; }
    s += img;
  }
  const bw = parseFloat(cs.borderTopWidth) || 0;
  if (bw && cs.borderTopStyle !== 'none' && cs.borderTopStyle !== 'hidden' && !clear(cs.borderTopColor)) s += `<rect x="${bw / 2}" y="${bw / 2}" width="${n(w - bw)}" height="${n(h - bw)}"${rr} fill="none" stroke="${esc(cs.borderTopColor)}" stroke-width="${bw}"${cs.borderTopStyle === 'dashed' ? ` stroke-dasharray="${bw * 3} ${bw * 2}"` : ''}/>`;
  return s;
}

/** One element of the stage (and what is in it) as SVG. parentScreen: the matrix from the parent's local space to the screen. */
async function walk(el, parentScreen, ctx, isRoot = false) {
  if (el.matches?.(SKIP)) return '';
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden' && !el.children.length) return '';
  if (el.matches('.puppet-svg, .body3d') && el.style.opacity === '0.28') return ''; // (a ghost: outside its in / out at the playhead)
  const op = +cs.opacity;
  if (op === 0) return '';
  const isSvg = el instanceof SVGSVGElement;
  const w = isSvg ? el.clientWidth || el.width.baseVal.value : el.offsetWidth, h = isSvg ? el.clientHeight || el.height.baseVal.value : el.offsetHeight;
  const local = isRoot ? new DOMMatrix() : placeIn(el, parentScreen, cs, w, h);
  const screen = isRoot ? parentScreen : parentScreen.multiply(local);
  const attrs = [];
  if (!isId(local)) attrs.push(`transform="${mat(local)}"`);
  if (op < 1) attrs.push(`opacity="${n(op)}"`);
  const filters = cssFilter(cs.filter, ctx); // (nested: the first applied innermost)
  const style = [];
  if (cs.mixBlendMode !== 'normal') style.push(`mix-blend-mode:${cs.mixBlendMode}`);
  if (cs.clipPath !== 'none') { style.push(`clip-path:${cs.clipPath.replace(/"/g, "'")}`); for (const m of cs.clipPath.matchAll(/url\(["']?#([^)"']+)/g)) ctx.wantIds.add(m[1]); }
  if (cs.visibility === 'hidden') style.push('visibility:hidden');
  if (style.length) attrs.push(`style="${style.join(';')}"`);
  if (el._mask) attrs.push(`mask="url(#${await maskDef(el._mask, screen, ctx)})"`); // (a masked layer: editor/masks.mjs)
  let body = '';
  if (isSvg) body = await copySvg(el, w, h, ctx);
  else if (el instanceof HTMLImageElement || el instanceof HTMLVideoElement || el instanceof HTMLCanvasElement) {
    const href = el instanceof HTMLImageElement ? (await inline(el.currentSrc || el.src)) || snapshot(el) : snapshot(el);
    const fit = { contain: 'xMidYMid meet', cover: 'xMidYMid slice' }[cs.objectFit] || 'none';
    body = boxPaint(cs, w, h, ctx) + (href ? `<image width="${n(w)}" height="${n(h)}" preserveAspectRatio="${fit}" href="${href}"/>` : '');
  } else {
    body = isRoot ? '' : boxPaint(cs, w, h, ctx);
    const kids = [...el.childNodes].map((c, i) => ({ c, z: c.nodeType === 1 ? parseInt(getComputedStyle(c).zIndex) || 0 : 0, i })).sort((a, b) => a.z - b.z || a.i - b.i); // (stacking: z-index, then document order)
    for (const { c } of kids) {
      if (c.nodeType === 3 && /\S/.test(c.data)) body += textOf(c, screen.inverse(), ctx);
      else if (c.nodeType === 1) body += await walk(c, screen, ctx);
    }
    if (!isRoot && cs.overflow !== 'visible' && body) { const id = `xc${ctx.seq++}`; ctx.defs.push(`<clipPath id="${id}"><rect width="${n(w)}" height="${n(h)}"/></clipPath>`); body = `<g clip-path="url(#${id})">${body}</g>`; }
  }
  if (!body) return '';
  for (const id of filters) body = `<g filter="url(#${id})">${body}</g>`;
  return attrs.length ? `<g ${attrs.join(' ')}>${body}</g>` : body;
}

/** The mask of a masked layer: what masks it, drawn as the rest of the picture is. */
async function maskDef(m, screen, ctx) {
  let body = '';
  for (const c of m.src?.children || []) body += await walk(c, screen, ctx);
  if (m.src?._mask) body = `<g mask="url(#${await maskDef(m.src._mask, screen, ctx)})">${body}</g>`;
  const W = stageEl.clientWidth, H = stageEl.clientHeight, id = `xc${ctx.seq++}`;
  if (m.filter) ctx.wantIds.add(m.filter);
  ctx.defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}" style="mask-type:${m.type === 'luma' ? 'luminance' : 'alpha'}"><g${m.filter ? ` filter="url(#${m.filter})"` : ''}><rect width="${W}" height="${H}" fill="#000" fill-opacity="0"/>${body}</g></mask>`);
  return id;
}
let svgOfs = 0;
/** An HTML element on the stage as SVG, with the defs it needs; at: the matrix from its parent's local space to the screen. (For masks.mjs.) */
export async function svgOf(el, at) {
  const ctx = { defs: [], wantIds: new Set(), own: new Set(), families: new Set(), seq: ++svgOfs * 1000 }; // (ids of its own: it goes in the page)
  const body = await walk(el, at, ctx);
  return (ctx.defs.length ? `<defs>${ctx.defs.join('')}</defs>` : '') + body;
}

/** The defs the picture uses (gradients, filters, clip paths… that its parts point at by id), copied from the page, and what those point at. */
function pageDefs(ctx) {
  const done = new Set(), out = [];
  const queue = [...ctx.wantIds];
  while (queue.length) {
    const id = queue.shift();
    if (done.has(id) || ctx.own.has(id)) continue;
    done.add(id);
    const el = document.getElementById(id);
    if (!el) continue;
    const xml = new XMLSerializer().serializeToString(el);
    for (const m of xml.matchAll(/(?:url\(["']?#|href="#)([^)"']+)/g)) queue.push(m[1]);
    out.push(xml.replace(/ xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, ''));
  }
  return out.join('');
}

/** The @font-face rules for the fonts the picture uses, with their files embedded (so the text looks the same where the fonts aren't). */
async function fontFaces(families) {
  const want = new Set([...families].flatMap((f) => f.split(',').map((x) => x.trim().replace(/^["']|["']$/g, '').toLowerCase())));
  const rules = [];
  for (const sheet of document.styleSheets) {
    let list; try { list = sheet.cssRules; } catch { continue; } // (one from elsewhere can't be read)
    for (const r of list) if (r instanceof CSSFontFaceRule && want.has(r.style.getPropertyValue('font-family').trim().replace(/^["']|["']$/g, '').toLowerCase())) rules.push({ r, base: sheet.href || location.href });
  }
  const css = await Promise.all(rules.map(async ({ r, base }) => {
    let text = r.cssText;
    for (const m of text.matchAll(/url\(["']?([^)"']+)["']?\)/g)) { if (m[1].startsWith('data:')) continue; const u = await inline(new URL(m[1], base).href); if (u) text = text.replace(m[0], `url("${u}")`); }
    return text;
  }));
  return css.join('\n');
}

/** The stage now, as an SVG document: { svg, w, h } (w × h: its size in the show, 1920 × 1080 for a 16:9 stage). */
export async function stageSvg({ width = FRAME_W, height } = {}) {
  const SW = stageEl.clientWidth, SH = stageEl.clientHeight, r = stageEl.getBoundingClientRect();
  height ??= Math.round(width / stageOf(comp).aspect); // (the show's own shape: 1080 for a 16:9 stage)
  const stageScreen = new DOMMatrix().translate(r.left, r.top).scale(r.width / (stageEl.offsetWidth || 1), r.height / (stageEl.offsetHeight || 1)).translate(stageEl.clientLeft, stageEl.clientTop); // (the preview may be zoomed)
  const ctx = { defs: [], wantIds: new Set(), own: new Set(), families: new Set(), seq: 0 };
  const cs = getComputedStyle(stageEl);
  const bg = boxPaint({ backgroundColor: cs.backgroundColor, backgroundImage: cs.backgroundImage, borderTopWidth: '0', borderTopLeftRadius: '0', getPropertyValue: (p) => cs.getPropertyValue(p) }, SW, SH, ctx); // (its colour, not its frame)
  const body = await walk(stageEl, stageScreen, ctx, true);
  for (let i = 0; i < ctx.seq; i++) ctx.own.add(`xf${i}`).add(`xc${i}`).add(`xg${i}`);
  const defs = pageDefs(ctx), fonts = await fontFaces(ctx.families);
  const title = `${comp?.name || 'Show'}${scene?.name ? ` – ${scene.name}` : ''} at ${fmtT(playT())}`;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="${SVGNS}" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${n(SW)} ${n(SH)}" preserveAspectRatio="none">
<title>${esc(title)}</title>
<defs>${fonts ? `<style>${fonts.replace(/</g, '\\3c ')}</style>` : ''}${defs}${ctx.defs.join('')}</defs>
<clipPath id="stage-clip"><rect width="${n(SW)}" height="${n(SH)}"/></clipPath>
<g clip-path="url(#stage-clip)">${bg}${body}</g>
</svg>
`;
  return { svg, w: width, h: height };
}

/** The stage now, as a picture: a Blob of type (image/png, image/jpeg or image/webp), scale × 1920 wide (× 1080 for a 16:9 stage). */
export async function stagePicture(type = 'image/png', scale = 1) {
  const { svg, w, h } = await stageSvg({ width: Math.round(FRAME_W * scale) });
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try { await img.decode(); } finally { setTimeout(() => URL.revokeObjectURL(img.src), 0); }
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d');
  if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); } // (JPEG has no transparency)
  g.drawImage(img, 0, 0, w, h);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('The browser could not make that picture.'))), type, 0.92));
}

const save = (blob, file) => {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
const fileBase = () => `${comp?.name || 'show'}${scene?.name ? `-${scene.name}` : ''}-${fmtT(playT()).replace(/[:.]/g, '-')}`.replace(/[^\w.-]+/g, '-').replace(/-+/g, '-');

/** Export the frame at the playhead. format: 'svg' | 'png' | 'jpeg' | 'webp'; scale: of the stage's own size, 1920 × 1080 unless the show sets it (pictures). */
export async function exportFrame(format = 'png', scale = 1) {
  if (format === 'svg') { const { svg } = await stageSvg({ width: stageOf(comp).w }); save(new Blob([svg], { type: 'image/svg+xml' }), `${fileBase()}.svg`); return; }
  const type = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }[format] || 'image/png';
  save(await stagePicture(type, (scale * stageOf(comp).w) / FRAME_W), `${fileBase()}${scale !== 1 ? `@${scale}x` : ''}.${format === 'jpeg' ? 'jpg' : format}`);
}

/** The File menu's "Export frame" items. */
export const exportFrameMenu = (onError) => {
  const go = (f, s) => () => exportFrame(f, s).catch((e) => { console.error('[export frame]', e); onError?.(e); });
  const { w, h } = stageOf(comp), size = (k = 1) => `${w * k} × ${h * k}`;
  return [
    { label: 'SVG (vector)', run: go('svg') },
    { label: `PNG – ${size()}`, run: go('png') },
    { label: `PNG – ${size(2)}`, run: go('png', 2) },
    { label: `JPEG – ${size()}`, run: go('jpeg') },
    { label: `WebP – ${size()}`, run: go('webp') },
  ];
};
