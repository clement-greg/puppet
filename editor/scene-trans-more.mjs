// ---- more scene transitions: shape and brush wipes, comic panels, slats, smoke, a water ripple, a kaleidoscope, a doorway and an origami fold ----
// playSceneTrans (stage.mjs) hands these the old scene (ghost, a still copy of the stage) and the new one (N, the stage's own actors), and plays
// what comes back: { anims (Web Animations to wait for), extra (elements and filters to take away after), draw (u (0 to 1), ms since it started) for
// the ones drawn frame by frame }.
import { EASES } from '../shared/catalog.mjs';
import { seeded } from './util.mjs';
import { ramp } from './animation.mjs';
import { fxUrl, tempFilter } from './svg-filters.mjs';

export const MORE_SCENE_TRANS = ['star', 'heart', 'brush', 'comic', 'venetian', 'smoke', 'ripple', 'kaleido', 'door', 'origami'];
/** The ones where the new scene is wiped in over the old (the old one lies under it). */
export const MORE_BELOW = ['star', 'heart', 'brush'];

const f1 = (v) => v.toFixed(1);
const div = (cls, css = '') => { const d = document.createElement('div'); d.className = cls; d.style.cssText = css; return d; };
/** A still copy of the new scene (the stage's actors) as it is now, like stageSnapshot's, for the ones that cut it up. */
function snapNew(N, bg) {
  const g = div('scene-ghost'), c = N.cloneNode(true);
  g.style.background = bg;
  c.removeAttribute('id'); c.style.cssText = '';
  const src = N.querySelectorAll('canvas, video'), dst = c.querySelectorAll('canvas, video');
  src.forEach((v, i) => {
    try {
      const cv = v.tagName === 'CANVAS' ? dst[i] : document.createElement('canvas');
      if (v.tagName !== 'CANVAS') { cv.width = v.videoWidth || 2; cv.height = v.videoHeight || 2; cv.className = dst[i].className; cv.style.cssText = dst[i].style.cssText; dst[i].replaceWith(cv); }
      cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
    } catch { /* (left blank) */ }
  });
  g.appendChild(c);
  return g;
}
/** A water ripple's displacement map: rings round the middle pushing out and in, strongest at the wave front (the edge), as a picture. */
function rippleMap() {
  const S = 256, cv = document.createElement('canvas'), x = cv.getContext('2d'), img = x.createImageData(S, S), d = img.data;
  cv.width = cv.height = S;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const nx = (i + 0.5) / (S / 2) - 1, ny = (j + 0.5) / (S / 2) - 1, r = Math.hypot(nx, ny), o = (j * S + i) * 4;
    let f = 0;
    if (r < 1 && r > 0.001) f = Math.sin((1 - r) * Math.PI * 2 * 4.5) * r * r * Math.min(1, (1 - r) / 0.06);
    d[o] = 128 + 127 * f * (r ? nx / r : 0); d[o + 1] = 128 + 127 * f * (r ? ny / r : 0); d[o + 2] = 128; d[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return cv.toDataURL();
}

/** Set up one of the transitions above. o: { ghost, N, stageEl, dir, opt (duration, easing, fill), snapCopy (copies the ghost) }. */
export function sceneTransMore(type, { ghost, N, stageEl, dir, opt, snapCopy }) {
  const W = stageEl.clientWidth, H = stageEl.clientHeight, k = Math.max(0.2, W / 1000), half = Math.hypot(W, H) / 2, cx = W / 2, cy = H / 2;
  const anims = [], extra = [], lin = { ...opt, easing: 'linear' }, rand = seeded(type + Math.round(performance.now())), bg = getComputedStyle(stageEl).backgroundColor;
  const add = (el, to = stageEl) => { to.appendChild(el); extra.push(el); return el; };
  const outline = () => { // (an SVG laid over the stage, for the edge of a shape wipe)
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('class', 'scene-ghost'); s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.style.zIndex = '3';
    return add(s);
  };

  if (type === 'star' || type === 'heart') { // the new scene opens out of the middle in a star (turning as it grows) or a beating heart
    const ln = outline(), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'), star = type === 'star';
    p.setAttribute('fill', 'none'); p.setAttribute('stroke', star ? '#ffd84a' : '#ff5a8a'); p.setAttribute('stroke-width', f1(5 * k)); p.setAttribute('stroke-linejoin', 'round');
    ln.appendChild(p);
    const heart = Array.from({ length: 72 }, (_, i) => { const t = (i / 72) * Math.PI * 2, s = Math.sin(t); return [16 * s * s * s, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) - 3]; });
    const big = star ? (half / 0.42) * 1.06 : half / 7.4;
    return { anims, extra, draw: (u) => {
      let e = EASES.in(ramp(u, 0, 1));
      if (!star) e = Math.min(1, e * (1 + 0.12 * Math.sin(ramp(u, 0.1, 0.9) * Math.PI * 4) * (1 - u))); // (it beats as it grows)
      let pts;
      if (star) {
        const R = big * e, a0 = -Math.PI / 2 + EASES.out(u) * Math.PI * 0.6;
        pts = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? R * 0.42 : R, a = a0 + (i * Math.PI) / 5; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
      } else pts = heart.map(([x, y]) => [cx + x * big * e, cy + y * big * e]);
      const d = `M${pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}Z`;
      N.style.clipPath = e > 0.002 ? `path('${d}')` : 'inset(50%)';
      p.setAttribute('d', d); p.style.opacity = String(1 - ramp(u, 0.75, 1));
    } };
  }

  if (type === 'brush') { // the new scene is painted over the old in broad, ragged brush strokes, back and forth, from the side it comes from
    const n = 5, step = 0.16, span = 1 - (n - 1) * step, hb = 0.64 / n, S = 48;
    const map = { right: (a, b) => [W * (1 - a), H * b], left: (a, b) => [W * a, H * b], bottom: (a, b) => [W * b, H * (1 - a)], top: (a, b) => [W * b, H * a] }[dir] || ((a, b) => [W * (1 - a), H * b]);
    const rows = Array.from({ length: n }, () => ({ ph: [rand() * 9, rand() * 9, rand() * 9, rand() * 9], tip: 0.6 + rand() * 0.5 }));
    const rag = (r, a, s) => 0.1 * Math.sin(a * 23 + r.ph[s]) + 0.06 * Math.sin(a * 61 + r.ph[s + 2]) + 0.05 * Math.sin(a * 137 + r.ph[s]);
    return { anims, extra, draw: (u) => {
      let d = '';
      rows.forEach((r, i) => {
        const p = EASES.out(ramp(u, i * step, i * step + span)) * 1.08;
        if (p <= 0) return;
        const bc = (i + 0.5) / n, fl = (a) => (i % 2 ? 1 - a : a), top = [], bot = [];
        for (let q = 0; q <= S; q++) {
          const a = (q / S) * p, taper = Math.min(1, (p - a) / (0.05 * r.tip) + 0.25); // (the leading end narrows like the tip of a brush)
          top.push(map(fl(a), bc - hb * taper * (1 + rag(r, a, 0))));
          bot.push(map(fl(a), bc + hb * taper * (1 + rag(r, a, 1))));
        }
        d += `M${[...top, ...bot.reverse()].map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}Z`;
      });
      N.style.clipPath = d ? `path('${d}')` : 'inset(50%)';
    } };
  }

  if (type === 'comic') { // the old scene breaks into three comic-book panels, outlined in ink on a dotted page, that slide away one after another
    const g = 12 * k, sl = 0.05, away = { right: [-1, 0], left: [1, 0], bottom: [0, -1], top: [0, 1] }[dir] || [-1, 0];
    const map = { right: (a, b) => [W * a, H * b], left: (a, b) => [W * (1 - a), H * b], bottom: (a, b) => [W * b, H * a], top: (a, b) => [W * b, H * (1 - a)] }[dir] || ((a, b) => [W * a, H * b]);
    const along = dir === 'bottom' || dir === 'top' ? H : W;
    const cut = [(b) => 0, (b) => 0.34 + sl * (b - 0.5), (b) => 0.67 - sl * (b - 0.5), (b) => 1];
    const page = add(div('scene-ghost', `z-index:1;background:radial-gradient(circle, rgba(0,0,0,.13) ${f1(1.6 * k)}px, transparent ${f1(2.2 * k)}px) 0 0 / ${f1(10 * k)}px ${f1(10 * k)}px, #fbf3dc`));
    anims.push(page.animate([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], lin));
    const ink = `drop-shadow(${f1(3 * k)}px 0 0 #111) drop-shadow(${f1(-3 * k)}px 0 0 #111) drop-shadow(0 ${f1(3 * k)}px 0 #111) drop-shadow(0 ${f1(-3 * k)}px 0 #111) drop-shadow(${f1(5 * k)}px ${f1(6 * k)}px 0 rgba(0,0,0,.35))`;
    for (let i = 0; i < 3; i++) {
      const poly = (gp) => { // (gp: the gutter between panels, px; the corners in order round the panel)
        const ga = gp / along, gb = gp / (along === W ? H : W);
        const c = [[cut[i](0) + (i ? ga : 0), 0 + gb], [cut[i + 1](0) - (i < 2 ? ga : 0), 0 + gb], [cut[i + 1](1) - (i < 2 ? ga : 0), 1 - gb], [cut[i](1) + (i ? ga : 0), 1 - gb]];
        return `polygon(${c.map(([a, b]) => map(a, b).map((v) => `${f1(v)}px`).join(' ')).join(', ')})`;
      };
      const wrap = add(div('scene-ghost', `z-index:2;filter:${ink}`)), s = snapCopy(ghost);
      wrap.appendChild(s);
      const at = 0.3 + i * 0.16, tw = ((i % 2 ? 1 : -1) * 4).toFixed(0), go = `translate(${away[0] * 115}%, ${away[1] * 115}%) rotate(${tw}deg)`;
      anims.push(s.animate([{ clipPath: poly(0), easing: 'cubic-bezier(.3,0,.3,1)' }, { clipPath: poly(g), offset: 0.2 }, { clipPath: poly(g) }], lin),
        wrap.animate([{ transform: 'none' }, { transform: 'none', offset: at, easing: 'cubic-bezier(.3,-0.25,.4,1)' }, { transform: go, offset: Math.min(1, at + 0.36) }, { transform: go }], lin));
    }
    ghost.style.opacity = '0';
    return { anims, extra };
  }

  if (type === 'venetian') { // the old scene splits into slats that turn edge-on as you zoom through them into the new one
    const n = 9, P = `perspective(${f1(1400 * k)}px)`;
    for (let i = 0; i < n; i++) {
      const s = snapCopy(ghost), y0 = (i * H) / n, y1 = ((i + 1) * H) / n, mid = Math.abs(i + 0.5 - n / 2) / (n / 2), at = 0.04 + (1 - mid) * 0.22;
      s.style.clipPath = `inset(${f1(y0 - 0.5)}px 0 ${f1(H - y1 - 0.5)}px 0)`; s.style.transformOrigin = `50% ${f1((y0 + y1) / 2)}px`;
      add(s);
      anims.push(s.animate([{ transform: `${P} rotateX(0deg) scale(1)`, filter: 'brightness(1)' }, { transform: `${P} rotateX(0deg) scale(1)`, filter: 'brightness(1)', offset: at, easing: 'cubic-bezier(.5,0,.6,1)' },
        { transform: `${P} rotateX(${i % 2 ? 88 : -88}deg) scale(1.35)`, filter: 'brightness(.45)', offset: Math.min(1, at + 0.62) }, { transform: `${P} rotateX(${i % 2 ? 88 : -88}deg) scale(1.35)`, filter: 'brightness(.45)' }], lin));
    }
    ghost.style.opacity = '0';
    anims.push(N.animate([{ transform: 'scale(.7)', filter: 'brightness(.5)' }, { transform: 'scale(.7)', filter: 'brightness(.5)', offset: 0.15, easing: 'cubic-bezier(.35,0,.25,1)' }, { transform: 'none', filter: 'brightness(1)' }], lin));
    return { anims, extra };
  }

  if (type === 'smoke') { // a puff of smoke billows up over the old scene, and clears to show the new one
    const box = add(div('scene-ghost', `z-index:3;filter:blur(${f1(7 * k)}px)`));
    const haze = add(div('scene-ghost', 'background:rgb(218,218,222)'), box);
    anims.push(haze.animate([{ opacity: 0 }, { opacity: 0, offset: 0.2 }, { opacity: 0.9, offset: 0.45 }, { opacity: 0.9, offset: 0.55 }, { opacity: 0, offset: 0.85 }, { opacity: 0 }], lin));
    const nx = 6, ny = 4;
    for (let j = -1; j <= ny; j++) for (let i = -1; i <= nx; i++) {
      const x = ((i + 0.5 + (rand() - 0.5) * 0.8) * W) / nx, y = ((j + 0.5 + (rand() - 0.5) * 0.8) * H) / ny, r = W * (0.16 + rand() * 0.12), dist = Math.hypot(x - cx, y - cy) / half;
      const sh = 200 + Math.round(rand() * 45), pf = add(div('', `position:absolute;left:${f1(x - r)}px;top:${f1(y - r)}px;width:${f1(2 * r)}px;height:${f1(2 * r)}px;border-radius:50%;
        background:radial-gradient(circle at 42% 38%, rgb(${sh + 10},${sh + 10},${sh + 12}) 0, rgba(${sh},${sh},${sh + 4},.92) 38%, rgba(${sh - 30},${sh - 30},${sh - 26},.55) 58%, transparent 70%)`), box);
      const at = Math.min(0.32, dist * 0.22 + rand() * 0.06), out = 0.55 + rand() * 0.25, dx = (x - cx) * 0.25 + (rand() - 0.5) * W * 0.08, dy = -H * (0.05 + rand() * 0.12);
      anims.push(pf.animate([{ transform: 'scale(.1)', opacity: 0 }, { transform: 'scale(.1)', opacity: 0, offset: at, easing: 'cubic-bezier(.2,.7,.3,1)' },
        { transform: 'scale(1)', opacity: 1, offset: Math.min(0.5, at + 0.22) }, { transform: `translate(${f1(dx * 0.3)}px, ${f1(dy * 0.3)}px) scale(1.1)`, opacity: 1, offset: out, easing: 'ease-in' },
        { transform: `translate(${f1(dx)}px, ${f1(dy)}px) scale(1.45)`, opacity: 0 }], lin));
    }
    anims.push(ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.48 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], lin));
    return { anims, extra };
  }

  if (type === 'ripple') { // a ripple spreads out from the middle like a stone dropped in a pond, carrying the new scene out with it
    const f = tempFilter(`<feFlood flood-color="rgb(128,128,128)" result="flat"/><feImage href="${rippleMap()}" x="${cx}" y="${cy}" width="0" height="0" preserveAspectRatio="none" result="ring"/>
      <feMerge result="map"><feMergeNode in="flat"/><feMergeNode in="ring"/></feMerge>
      <feDisplacementMap in="SourceGraphic" in2="map" scale="0" xChannelSelector="R" yChannelSelector="G"/>`, { x: 0, y: 0, width: W, height: H });
    extra.push(f);
    const im = f.querySelector('feImage'), dm = f.querySelector('feDisplacementMap'), set = (m) => { ghost.style.maskImage = ghost.style.webkitMaskImage = m; };
    ghost.style.filter = N.style.filter = fxUrl(f.id);
    return { anims, extra, draw: (u) => {
      const R = Math.max(1, Math.pow(u, 0.8) * half * 1.4); // (spreading at an even pace, a little quicker at first)
      im.setAttribute('x', f1(cx - R)); im.setAttribute('y', f1(cy - R)); im.setAttribute('width', f1(2 * R)); im.setAttribute('height', f1(2 * R));
      dm.setAttribute('scale', f1(46 * k * (1 - 0.7 * u)));
      const ri = R * 0.62, ro = R * 0.86;
      set(`radial-gradient(circle at 50% 50%, transparent ${f1(ri)}px, #000 ${f1(ro)}px)`);
    } };
  }

  if (type === 'kaleido') { // both scenes are seen through a kaleidoscope: the old one turns into a spinning, mirrored pattern that becomes the new one
    const n = 8, th = 360 / n, R = half * 1.2, wedge = (i) => {
      const a0 = ((i * th - 1.5) * Math.PI) / 180, a1 = (((i + 1) * th + 1.5) * Math.PI) / 180;
      return `polygon(${f1(cx)}px ${f1(cy)}px, ${f1(cx + R * Math.cos(a0))}px ${f1(cy + R * Math.sin(a0))}px, ${f1(cx + R * Math.cos(a1))}px ${f1(cy + R * Math.sin(a1))}px)`;
    };
    const group = (snap, kf, gkf) => {
      const gEl = add(div('scene-ghost', 'z-index:3;overflow:hidden'));
      gEl.style.background = bg;
      anims.push(gEl.animate(gkf, lin));
      for (let i = 0; i < n; i++) {
        const w = add(div('scene-ghost', `clip-path:${wedge(i)}`), gEl), turn = add(div('scene-ghost', `transform-origin:${f1(cx)}px ${f1(cy)}px;transform:${i % 2 ? `rotate(${(i + 1) * th}deg) scaleY(-1)` : `rotate(${i * th}deg)`}`), w);
        const s = snap();
        s.style.transformOrigin = `${f1(cx)}px ${f1(cy)}px`;
        turn.appendChild(s);
        anims.push(s.animate(kf, lin));
      }
    };
    const io = 'cubic-bezier(.45,0,.55,1)';
    group(() => snapCopy(ghost), [{ transform: 'rotate(0deg) scale(1)', easing: io }, { transform: 'rotate(80deg) scale(1.7)', offset: 0.55 }, { transform: 'rotate(80deg) scale(1.7)' }],
      [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.45 }, { opacity: 0, offset: 0.55 }, { opacity: 0 }]);
    group(() => snapNew(N, bg), [{ transform: 'rotate(-80deg) scale(1.7)' }, { transform: 'rotate(-80deg) scale(1.7)', offset: 0.4, easing: io }, { transform: 'rotate(0deg) scale(1)' }],
      [{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1, offset: 0.55 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }]);
    anims.push(ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.12 }, { opacity: 0, offset: 0.13 }, { opacity: 0 }], lin));
    return { anims, extra };
  }

  if (type === 'door') { // a door in the middle of the old scene swings open on the new one, and you walk through it
    const dw = W * 0.17, dh = H * 0.46, dx = cx - dw / 2, dy = cy - dh * 0.42, fr = Math.max(6, 14 * k), ox = dx + dw / 2, oy = dy + dh / 2;
    const s = Math.max(W / dw, H / dh) * 1.08, io = 'cubic-bezier(.55,0,.35,1)', org = `${f1(ox)}px ${f1(oy)}px`;
    ghost.style.clipPath = `path(evenodd, 'M-2 -2H${W + 2}V${H + 2}H-2Z M${f1(dx)} ${f1(dy)}H${f1(dx + dw)}V${f1(dy + dh)}H${f1(dx)}Z')`;
    ghost.style.transformOrigin = org;
    const deco = add(div('scene-ghost', `z-index:3;overflow:visible;transform-origin:${org}`));
    add(div('', `position:absolute;left:${f1(dx - fr)}px;top:${f1(dy - fr)}px;width:${f1(dw + 2 * fr)}px;height:${f1(dh + fr)}px;box-sizing:border-box;border:${f1(fr)}px solid #6b4423;border-bottom:none;
      border-radius:${f1(fr * 0.6)}px ${f1(fr * 0.6)}px 0 0;box-shadow:inset 0 0 ${f1(fr)}px rgba(0,0,0,.55), 0 ${f1(fr * 0.4)}px ${f1(fr)}px rgba(0,0,0,.35)`), deco);
    const door = add(div('', `position:absolute;left:${f1(dx)}px;top:${f1(dy)}px;width:${f1(dw)}px;height:${f1(dh)}px;transform-origin:left center;
      background:radial-gradient(circle at 84% 54%, #f4d27a 0 ${f1(4.5 * k)}px, #7a5a1c ${f1(5.5 * k)}px, transparent ${f1(6.5 * k)}px),
      linear-gradient(#0000 8%, rgba(0,0,0,.25) 8.5% 9.5%, #0000 10% 46%, rgba(0,0,0,.25) 46.5% 47.5%, #0000 48% 90%, rgba(0,0,0,.25) 90.5% 91.5%, #0000 92%),
      repeating-linear-gradient(90deg, #9a6435 0 ${f1(9 * k)}px, #8a5730 ${f1(9 * k)}px ${f1(10 * k)}px, #a26b3a ${f1(10 * k)}px ${f1(19 * k)}px);
      box-shadow:inset 0 0 ${f1(8 * k)}px rgba(0,0,0,.5)`), deco);
    const P = `perspective(${f1(900 * k)}px)`;
    anims.push(door.animate([{ transform: `${P} rotateY(0deg)`, filter: 'brightness(1)' }, { transform: `${P} rotateY(0deg)`, filter: 'brightness(1)', offset: 0.08, easing: 'cubic-bezier(.4,0,.3,1)' },
      { transform: `${P} rotateY(-105deg)`, filter: 'brightness(.55)', offset: 0.42 }, { transform: `${P} rotateY(-105deg)`, filter: 'brightness(.55)' }], lin));
    const zoom = [{ transform: 'scale(1)' }, { transform: 'scale(1)', offset: 0.38, easing: io }, { transform: `scale(${s.toFixed(2)})` }];
    anims.push(ghost.animate(zoom, lin), deco.animate(zoom, lin),
      deco.animate([{ opacity: 1 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }], lin), ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }], lin),
      N.animate([{ transform: `translate(${f1(ox - cx)}px, ${f1(oy - cy)}px) scale(.42)`, filter: 'brightness(.8)' }, { transform: `translate(${f1(ox - cx)}px, ${f1(oy - cy)}px) scale(.42)`, filter: 'brightness(.8)', offset: 0.38, easing: io }, { transform: 'none', filter: 'brightness(1)' }], lin));
    return { anims, extra };
  }

  // origami: the old scene folds in half, then in half again, like a sheet of paper, and the folded square flies away
  const paper = `linear-gradient(135deg, rgba(255,255,255,.35), rgba(0,0,0,.08)), #efe6d2`;
  const box = add(div('scene-ghost', 'z-index:3;overflow:visible;transform-origin:25% 25%'));
  const P = `perspective(${f1(1600 * k)}px)`, piece = (el, clip) => { el.style.clipPath = clip; el.style.transformOrigin = '50% 50%'; return add(el, box); };
  const show = (a, b) => [{ opacity: a ? 1 : 0 }, { opacity: a ? 1 : 0, offset: b }, { opacity: a ? 0 : 1, offset: b }, { opacity: a ? 0 : 1 }]; // (shown until b, or from b)
  const L = 'inset(0 50% 0 0)', Rt = 'inset(0 0 0 50%)', TL = 'inset(0 50% 50% 0)', BL = 'inset(50% 50% 0 0)';
  const left = piece(snapCopy(ghost), L), rf = piece(snapCopy(ghost), Rt), rb = piece(div('scene-ghost', `background:${paper}`), L);
  const tl = piece(div('scene-ghost', `background:linear-gradient(90deg, #0000 47%, rgba(0,0,0,.12) 49.5%, #0000 50%), ${paper}`), TL);
  const bf = piece(div('scene-ghost', `background:${paper}`), BL), bb = piece(div('scene-ghost', `background:linear-gradient(0deg, rgba(0,0,0,.14), #0000 8%), ${paper}`), TL);
  const fold = 'cubic-bezier(.5,0,.5,1)';
  anims.push(left.animate(show(1, 0.3), lin),
    rf.animate([{ transform: `${P} rotateY(0deg)`, filter: 'brightness(1)', opacity: 1, easing: 'cubic-bezier(.5,0,.9,.6)' }, { transform: `${P} rotateY(-90deg)`, filter: 'brightness(.6)', opacity: 1, offset: 0.15 }, { opacity: 0, offset: 0.15 }, { opacity: 0 }], lin),
    rb.animate([{ opacity: 0 }, { opacity: 0, offset: 0.15 }, { transform: `${P} rotateY(90deg)`, filter: 'brightness(.6)', opacity: 1, offset: 0.15, easing: 'cubic-bezier(.1,.4,.5,1)' }, { transform: `${P} rotateY(0deg)`, filter: 'brightness(1)', opacity: 1, offset: 0.3 }, { opacity: 1, offset: 0.36 }, { opacity: 0, offset: 0.36 }, { opacity: 0 }], lin),
    tl.animate(show(0, 0.36), lin),
    bf.animate([{ opacity: 0 }, { opacity: 0, offset: 0.36 }, { transform: `${P} rotateX(0deg)`, filter: 'brightness(1)', opacity: 1, offset: 0.36, easing: 'cubic-bezier(.5,0,.9,.6)' }, { transform: `${P} rotateX(-90deg)`, filter: 'brightness(.6)', opacity: 1, offset: 0.48 }, { opacity: 0, offset: 0.48 }, { opacity: 0 }], lin),
    bb.animate([{ opacity: 0 }, { opacity: 0, offset: 0.48 }, { transform: `${P} rotateX(90deg)`, filter: 'brightness(.6)', opacity: 1, offset: 0.48, easing: 'cubic-bezier(.1,.4,.5,1)' }, { transform: `${P} rotateX(0deg)`, filter: 'brightness(1)', opacity: 1, offset: 0.6 }, { opacity: 1 }], lin),
    box.animate([{ transform: 'none', filter: 'drop-shadow(0 0 0 rgba(0,0,0,0))' }, { transform: 'none', filter: `drop-shadow(${f1(6 * k)}px ${f1(8 * k)}px ${f1(6 * k)}px rgba(0,0,0,.4))`, offset: 0.62, easing: fold },
      { transform: 'translate(25%, 25%) rotate(-6deg) scale(.85)', offset: 0.74, easing: 'cubic-bezier(.6,0,.9,.5)' }, { transform: 'translate(70%, -110%) rotate(40deg) scale(.35)', filter: `drop-shadow(${f1(6 * k)}px ${f1(8 * k)}px ${f1(6 * k)}px rgba(0,0,0,.4))` }], lin),
    N.animate([{ filter: 'brightness(.55)' }, { filter: 'brightness(.55)', offset: 0.55, easing: 'ease-out' }, { filter: 'brightness(1)' }], lin));
  ghost.style.opacity = '0';
  return { anims, extra };
}
