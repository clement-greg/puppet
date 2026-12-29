// Saved data: data/*.json on the server, with a copy in this browser for when the server is away; and the editor's remembered settings.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).



// ---- saved data: on the server (data/*.json), with a copy in this browser for when the server is away -------------
export const store = await (async () => {
  const LOCAL = { settings: 'edgar.settings', scripts: 'edgar.scripts', customVoices: 'edgar.customVoices' }; // (compositions are files of their own: see shows)
  const readLocal = (k) => { try { return JSON.parse(localStorage.getItem(LOCAL[k])); } catch { return null; } };
  let server = null;
  try { const r = await fetch('/api/store'); if (r.ok) server = await r.json(); } catch { /* offline */ }
  const data = {};
  const lost = []; // what the server has nothing of and this browser does: it goes back up
  for (const k of Object.keys(LOCAL)) {
    data[k] = server ? server[k] ?? null : readLocal(k);
    if (server && data[k] == null && (data[k] = readLocal(k)) != null) lost.push(k);
  }
  // Changes the server hasn't confirmed ({ settings: { theme: 'dark' } }), kept in this browser until it does: a save that fails (the server restarting,
  // a sign-in that ran out) is tried again, and one still not in when the page closes goes in the next time it opens.
  const UNSENT = 'edgar.unsent';
  const readUnsent = () => { try { return JSON.parse(localStorage.getItem(UNSENT)) || {}; } catch { return {}; } };
  const writeUnsent = (u) => { try { if (Object.keys(u).length) localStorage.setItem(UNSENT, JSON.stringify(u)); else localStorage.removeItem(UNSENT); } catch { /* full */ } };
  const keepUnsent = (k, part) => { const u = readUnsent(); u[k] = { ...u[k], ...part }; writeUnsent(u); };
  /** The server has these: forget them, but not one changed again since. */
  const sent = (k, part) => {
    const u = readUnsent();
    if (!u[k]) return;
    for (const [key, v] of Object.entries(part)) if (JSON.stringify(u[k][key]) === JSON.stringify(v)) delete u[k][key];
    if (!Object.keys(u[k]).length) delete u[k];
    writeUnsent(u);
  };
  let timers = {};
  const patches = {}, fails = {};
  const later = (k, ms) => { clearTimeout(timers[k]); timers[k] = setTimeout(() => { delete timers[k]; push(k); }, ms); };
  async function push(k, keepalive = false) {
    const patch = patches[k];
    delete patches[k];
    let ok = false;
    try {
      ok = (await fetch('/api/store/' + k, { method: patch ? 'PATCH' : 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch || (data[k] ?? null)), keepalive })).ok;
    } catch { /* the server is away */ }
    if (ok) { fails[k] = 0; if (patch) sent(k, patch); return; }
    if (!patch) return;
    patches[k] = { ...patch, ...patches[k] }; // (what changed meanwhile wins)
    fails[k] = (fails[k] || 0) + 1;
    if (!timers[k]) later(k, Math.min(60_000, 2000 * 2 ** (fails[k] - 1)));
  }
  const local = (k) => { try { localStorage.setItem(LOCAL[k], JSON.stringify(data[k])); } catch { /* full */ } };
  for (const [k, part] of Object.entries(readUnsent())) {
    if (!(k in LOCAL)) continue;
    data[k] = { ...(data[k] || {}), ...part };
    for (const [key, v] of Object.entries(part)) if (v === null) delete data[k][key];
    if (server && !lost.includes(k)) { patches[k] = part; later(k, 0); }
  }
  for (const k of lost) { patches[k] = Array.isArray(data[k]) ? undefined : { ...data[k], ...readUnsent()[k] }; later(k, 0); }
  if (server) for (const k of Object.keys(LOCAL)) if (data[k] != null) local(k); // (theme-boot.js reads this copy before the page draws)
  return {
    online: !!server,
    get: (k, fallback) => data[k] ?? fallback,
    set(k, v) {
      data[k] = v; delete patches[k]; local(k);
      if (server) later(k, 400);
    },
    patch(k, part) {
      data[k] = { ...(data[k] || {}), ...part }; local(k);
      const change = Object.fromEntries(Object.entries(part).map(([key, v]) => [key, v === undefined ? null : v]));
      keepUnsent(k, change);
      if (!server) return;
      patches[k] = { ...patches[k], ...change };
      later(k, 300);
    },
    pending: () => Object.keys(timers).length > 0,
    flush() { for (const k of Object.keys(timers)) { clearTimeout(timers[k]); push(k, true); } timers = {}; },
  };
})();
export const settings = { ...(store.get('settings') || {}) };
export function remember(key, value) { settings[key] = value; store.patch('settings', { [key]: value }); }


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupStore() {
  window.edgarStore = store;
}
