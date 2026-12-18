// Saved data: data/*.json on the server, with a copy in this browser for when the server is away; and the editor's remembered settings.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).



// ---- saved data: on the server (data/*.json), with a copy in this browser for when the server is away -------------
export const store = await (async () => {
  const LOCAL = { settings: 'edgar.settings', scripts: 'edgar.scripts', customVoices: 'edgar.customVoices' }; // (compositions are files of their own: see shows)
  const readLocal = (k) => { try { return JSON.parse(localStorage.getItem(LOCAL[k])); } catch { return null; } };
  let server = null;
  try { const r = await fetch('/api/store'); if (r.ok) server = await r.json(); } catch { /* offline */ }
  const data = {};
  for (const k of Object.keys(LOCAL)) data[k] = server ? server[k] ?? null : readLocal(k);
  let timers = {};
  const patches = {};
  const push = (k, keepalive = false) => {
    const body = patches[k] ? JSON.stringify(patches[k]) : JSON.stringify(data[k] ?? null);
    const method = patches[k] ? 'PATCH' : 'PUT';
    delete patches[k];
    return fetch('/api/store/' + k, { method, headers: { 'Content-Type': 'application/json' }, body, keepalive }).catch(() => {});
  };
  const local = (k) => { try { localStorage.setItem(LOCAL[k], JSON.stringify(data[k])); } catch { /* full */ } };
  return {
    online: !!server,
    get: (k, fallback) => data[k] ?? fallback,
    set(k, v) {
      data[k] = v; delete patches[k]; local(k);
      if (!server) return;
      clearTimeout(timers[k]);
      timers[k] = setTimeout(() => { delete timers[k]; push(k); }, 400);
    },
    patch(k, part) {
      data[k] = { ...(data[k] || {}), ...part }; local(k);
      if (!server) return;
      patches[k] = { ...(patches[k] || {}), ...Object.fromEntries(Object.entries(part).map(([key, v]) => [key, v === undefined ? null : v])) };
      clearTimeout(timers[k]);
      timers[k] = setTimeout(() => { delete timers[k]; push(k); }, 300);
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
