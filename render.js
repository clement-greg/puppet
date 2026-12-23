// The render sheet: copies of one puppet side by side, each in a pose, a face or a mouth, as one picture.
// The MCP server (mcp/render.mjs) opens render.html in a headless browser and calls
//   await renderSheet({ puppet: '<installed id>' | 'edgar', svg: '<drawing, instead of puppet>', view, cells, hue, cell: { w, h }, columns })
// which resolves to { width, height, problems } once every copy is drawn and frozen. Opened by hand, ?puppet=&view= does the same.
(function () {
  'use strict';
  const SETTLE = 900; // ms: faces, held poses and the eyes ease into place; then every copy is frozen
  const STEP = 1000 / 60;

  // A cell: { label, gesture, at (0..1 of the gesture), pose, expression, mouth, eyes, look: [x, y], zoom: 'full' | 'head' }
  const VIEWS = {
    profiles: { columns: 5, cell: { w: 230, h: 340 }, cells: [] }, // (see profileCells)
    poses: {
      columns: 4, cell: { w: 260, h: 320 },
      cells: [
        { label: 'rest' }, { label: 'wave', gesture: 'wave', at: 0.3 }, { label: 'point right', pose: 'pointR' }, { label: 'point left', pose: 'pointL' },
        { label: 'hands up', pose: 'handsUp' }, { label: 'shrug', pose: 'shrug' }, { label: 'hips', pose: 'hips' }, { label: 'tada', pose: 'tada' },
        { label: 'fist shake', gesture: 'fistShake', at: 0.3 }, { label: 'kick', gesture: 'kick', at: 0.4 }, { label: 'march', gesture: 'march', at: 0.2 }, { label: 'clap', gesture: 'clap', at: 0.25 },
      ],
    },
    face: {
      columns: 4, cell: { w: 220, h: 220 },
      cells: [
        ...Object.keys(EdgarPuppet.EXPRESSIONS).map((e) => ({ label: e, expression: e, zoom: 'head' })),
        { label: 'eyes closed', eyes: 'closed', zoom: 'head' }, { label: 'look left', look: [-0.9, 0], zoom: 'head' },
      ],
    },
    mouths: { columns: 4, cell: { w: 220, h: 200 }, cells: EdgarPuppet.FRAMES.map((m) => ({ label: 'mouth-' + m, mouth: m, zoom: 'head' })) },
    gestures: { columns: 6, cell: { w: 180, h: 230 }, cells: Object.keys(EdgarPuppet.GESTURES).map((g) => ({ label: g, gesture: g, at: 0.35 })) },
  };

  /** Every side a puppet has: at rest, and four moments of each action its manifest writes for it. */
  function profileCells(profiles) {
    const cells = [];
    for (const [name, p] of Object.entries({ front: {}, ...profiles })) {
      cells.push({ label: name, profile: name });
      const acts = p.actions || (p.mirror && profiles[p.mirror]?.actions) || {};
      for (const [k, a] of Object.entries(acts)) if (a && typeof a === 'object') for (const at of [0, 0.25, 0.5, 0.75]) cells.push({ label: `${name}: ${k} ${at}`, profile: name, gesture: k, at: a.loop ? at : Math.max(0.05, at) });
    }
    return cells;
  }

  const SVGNS = 'http://www.w3.org/2000/svg';
  const styleHolder = document.createElementNS(SVGNS, 'svg');
  styleHolder.setAttribute('width', 0); styleHolder.setAttribute('height', 0); styleHolder.style.position = 'absolute';
  document.body.prepend(styleHolder);

  /** Each copy's ids carry its own prefix, and url(#…) / href="#…" follow (as the app does: see prefixIds in app.js). */
  function prefixIds(root, p) {
    const ids = new Set();
    root.querySelectorAll('[id]').forEach((el) => { ids.add(el.id); el.id = p + el.id; });
    const fix = (v) => v.replace(/url\(#([^)]+)\)/g, (m, id) => (ids.has(id) ? `url(#${p}${id})` : m));
    for (const el of root.querySelectorAll('*')) {
      for (const a of [...el.attributes]) {
        if ((a.name === 'href' || a.name === 'xlink:href') && a.value.startsWith('#') && ids.has(a.value.slice(1))) el.setAttribute(a.name, '#' + p + a.value.slice(1));
        else if (a.value.includes('url(#')) el.setAttribute(a.name, fix(a.value));
      }
    }
  }

  /** What is installed under this id (or for a drawing not installed yet, the manifest sent with it). */
  async function loadManifest({ puppet, svg, manifest }) {
    if (puppet === 'edgar' && !svg) return manifest || (await import('/shared/edgar.mjs')).EDGAR;
    if (svg || !puppet) return manifest || null;
    const p = (await (await fetch('/api/puppets', { cache: 'no-store' })).json()).find((x) => x.id === puppet);
    return p || null;
  }

  async function loadSvg({ puppet, svg, side = '' }) {
    let text = svg;
    if (!text && puppet === 'edgar') {
      const html = await (await fetch('/')).text();
      const t = new DOMParser().parseFromString(html, 'text/html').querySelector('#puppet-template' + (side && '-' + side));
      if (!t) throw new Error('Edgar\'s drawing was not found in index.html');
      return document.importNode(t.content.firstElementChild, true);
    }
    if (!text) {
      const r = await fetch(`/puppets/${encodeURIComponent(puppet)}/puppet.svg`, { cache: 'no-store' });
      if (!r.ok) throw new Error(`There is no puppet "${puppet}" (HTTP ${r.status})`);
      text = await r.text();
    }
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const el = doc.documentElement;
    if (el.nodeName !== 'svg' || doc.querySelector('parsererror')) throw new Error('The drawing is not a well-formed SVG: ' + (doc.querySelector('parsererror')?.textContent || '').slice(0, 300));
    el.querySelectorAll('script, foreignObject').forEach((x) => x.remove()); // (the MCP server refuses these before it gets here; belt and braces)
    // its <style> goes to the shared holder once, as in the app
    el.querySelectorAll('style').forEach((st) => styleHolder.appendChild(document.importNode(st, true)));
    el.querySelectorAll('style').forEach((st) => st.remove());
    return document.importNode(el, true);
  }

  /** The head's box in the drawing's units (before any pose), padded: the view for faces and mouths. */
  function headBox(svg, prefix) {
    const head = svg.querySelector(`[data-profile]:not([style*="none"]) [id$="-head"]`) || svg.querySelector(`#${prefix}head`) || svg.querySelector(`#${prefix}face`);
    const vb = svg.viewBox.baseVal;
    try {
      const b = head.getBBox();
      if (b.width > 0 && b.height > 0) {
        const pad = Math.max(b.width, b.height) * 0.12;
        return [b.x - pad, b.y - pad, b.width + 2 * pad, b.height + 2 * pad];
      }
    } catch { /* not drawn */ }
    return [vb.x, vb.y, vb.width, vb.height * 0.45];
  }

  /** A 3D puppet's body in its cell: a box shaped like its stand-in drawing, as big as fits (or its head filling the cell). */
  function bodyIn(Body, kind, p, svg, fig, head, cell) {
    const vb = svg.viewBox.baseVal, fw = fig.clientWidth || cell.w, fh = fig.clientHeight || cell.h - 24;
    const k = head ? fh / 128 : Math.min(fw / vb.width, fh / vb.height), w = vb.width * k, h = vb.height * k;
    const box = document.createElement('div');
    Object.assign(box.style, { position: 'absolute', width: `${w}px`, height: `${h}px`, left: `${(fw - w) / 2}px`, top: head ? `${-26 * k}px` : `${(fh - h) / 2}px` });
    Object.assign(fig.style, { position: 'relative', overflow: 'hidden' });
    svg.style.width = svg.style.height = '100%';
    box.appendChild(svg); fig.appendChild(box);
    const b = new Body(kind.url, p, kind.model);
    b.canvas.style.filter = svg.style.filter;
    box.appendChild(b.canvas);
    b.puppet = p; // (drawn once, when every copy is frozen: a sheet of them is too much to draw every frame)
    return b;
  }

  /**
   * Run every copy through SETTLE ms, each gesture started so that it is `at` of the way through at the end, then freeze them.
   * The time is counted here, not waited for: a puppet eases a little way per frame, so a slow machine (a server just started,
   * a sheet of many copies) would draw too few frames in 900 real ms and be pictured on its way to the pose.
   */
  function settle(puppets) {
    const t0 = performance.now(), n = Math.round(SETTLE / STEP), raf = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0; // (each tick asks for the next frame: here they are stepped by hand)
    try {
      for (const { p, c } of puppets) {
        const def = c.gesture && p._gestureDef(p._gestureKey(c.gesture)), dur = def ? def.dur || 1000 : 0;
        // (one that loops: at is how far through a cycle, in its second one, so it is already in its stride)
        const start = SETTLE - (def?.stride !== undefined && def.cycle < dur ? (1 + Math.min(0.98, Math.max(0, c.at ?? 0.35))) * def.cycle : Math.min(0.98, Math.max(0, c.at ?? 0.35)) * dur); // (below 0: it is already under way when this begins)
        let waiting = !!c.gesture;
        for (let i = 1; i <= n; i++) {
          if (waiting && i * STEP >= start) {
            waiting = false;
            p.gesture(c.gesture).catch(() => {});
            if (p._gesture) p._gesture.t0 = t0 + start;
          }
          p._tick(t0 + i * STEP);
        }
        p.freezeUntil = t0 + 1e9; // (not Infinity: the puppet's thaw timer would treat that as no delay at all)
      }
    } finally { window.requestAnimationFrame = raf; }
  }

  window.renderSheet = async function renderSheet(opts = {}) {
    const view = VIEWS[opts.view] || VIEWS.poses;
    const manifest = await loadManifest(opts), profiles = manifest?.profiles || {};
    const cells = Array.isArray(opts.cells) && opts.cells.length ? opts.cells : opts.view === 'profiles' ? profileCells(profiles) : view.cells;
    const cellSize = { ...view.cell, ...(opts.cell || {}) };
    const columns = Math.max(1, Math.min(cells.length, opts.columns || view.columns));
    const problems = [];
    const sheet = document.getElementById('sheet');
    sheet.innerHTML = '';
    styleHolder.innerHTML = '';
    sheet.style.gridTemplateColumns = `repeat(${columns}, ${cellSize.w}px)`;
    sheet.style.gridAutoRows = `${cellSize.h}px`;

    const kind = manifest?.rig === 'model' ? manifest : null, Body = kind ? (await import('/editor/body3d.mjs')).Body3d : null, bodies = [];
    let template = kind ? EdgarPuppet.modelSvg(kind.model) : await loadSvg(opts);
    if (!kind) {
      const others = {};
      for (const [n, text] of Object.entries(opts.drawings || {})) others[n] = await loadSvg({ svg: text });
      for (const [n, url] of Object.entries(manifest?.profileUrls || {})) others[n] ||= await loadSvg({ svg: await (await fetch(url, { cache: 'no-store' })).text() });
      if (opts.puppet === 'edgar' && !opts.svg) for (const [n, p] of Object.entries(profiles)) if (!p.mirror) others[n] ||= await loadSvg({ puppet: 'edgar', side: n });
      template = EdgarPuppet.composeProfiles(template, others, profiles);
    }
    const puppets = [];
    cells.forEach((c, i) => {
      const cell = document.createElement('div');
      cell.className = 'cell';
      const fig = document.createElement('div');
      fig.className = 'fig';
      const label = document.createElement('div');
      label.className = 'label';
      label.textContent = c.label || [c.gesture, c.pose, c.expression, c.mouth && 'mouth-' + c.mouth, c.eyes && 'eyes ' + c.eyes].filter(Boolean).join(' + ') || 'rest';
      cell.append(fig, label);
      sheet.appendChild(cell);
      const svg = template.cloneNode(true), prefix = `c${i}-`;
      svg.removeAttribute('id');
      svg.removeAttribute('width'); svg.removeAttribute('height');
      prefixIds(svg, prefix);
      if (opts.hue) svg.style.filter = `hue-rotate(${+opts.hue}deg)`;
      fig.appendChild(svg);
      try {
        const p = EdgarPuppet.create(svg, { idPrefix: prefix, autoBlink: false, idle: false, model: kind?.model, profiles });
        const side = c.profile || opts.profile;
        if (side && !p.setProfile(side)) throw new Error(`It has no ${side} profile (it has: ${p.profiles.join(', ')})`);
        if (side && !opts.cells && ((c.gesture && !p._gestureKey(c.gesture)) || (c.pose && !p._poseDef(c.pose)))) { fig.textContent = `not one of its ${side} actions`; return; }
        if (kind) { const b = bodyIn(Body, kind, p, svg, fig, c.zoom === 'head', cellSize); bodies.push(b); }
        else if (c.zoom === 'head') svg.setAttribute('viewBox', headBox(svg, prefix).map((v) => v.toFixed(1)).join(' '));
        if (c.expression) p.setExpression(c.expression);
        if (c.pose) p.hold(c.pose);
        if (c.mouth) p.setMouth(c.mouth);
        if (c.eyes) p.setEyes(c.eyes);
        p.lookAt(...(c.look || [0, 0]));
        if (c.gesture && !p._gestureKey(c.gesture)) throw new Error(side && EdgarPuppet.GESTURES[c.gesture] ? `${c.gesture} isn't one of its ${side} actions` : 'Unknown gesture: ' + c.gesture);
        puppets.push({ p, c });
      } catch (e) {
        cell.classList.add('error');
        fig.textContent = e.message;
        problems.push(`${label.textContent}: ${e.message}`);
      }
    });

    if (bodies.length && (await Promise.all(bodies.map((b) => b.ready))).includes(false)) problems.push('The 3D model could not be drawn (see the server\'s log).');
    settle(puppets);
    // the drawings' own pictures (data: URLs) and fonts load in their own time
    await Promise.all([document.fonts?.ready, ...[...sheet.querySelectorAll('image')].map((im) => im.decode?.().catch(() => {}))]);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (const b of bodies) if (b.loaded) b.settle(1.5);
    const box = sheet.getBoundingClientRect();
    return { width: Math.ceil(box.width), height: Math.ceil(box.height), problems };
  };

  // opened by hand
  const q = new URLSearchParams(location.search);
  if (q.get('puppet')) window.renderSheet({ puppet: q.get('puppet'), view: q.get('view') || 'poses', hue: +q.get('hue') || 0 }).then((r) => { if (r.problems.length) console.warn(r.problems); });
})();
