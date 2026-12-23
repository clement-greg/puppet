// A page opened only to draw the shows' pictures (index.html?thumbs=<show id> in a hidden frame of the start screen: editor/thumbs.mjs).
// It can look but not change anything: what it would save goes nowhere, on the server or in this browser, and it hears of no updates.
// First in the page, before anything reads or writes. A page of its own (not in a frame of this site) is never one of these.
(() => {
  const id = new URLSearchParams(location.search).get('thumbs');
  let framed = false;
  try { framed = window !== parent && parent.location.origin === location.origin; } catch { /* a frame of another site */ }
  if (!id || !framed) return;
  window.PM_THUMBS = true;
  const get = window.fetch.bind(window);
  window.fetch = (url, o) => (/^(get|head)$/i.test(o?.method || url?.method || 'GET') ? get(url, o) : Promise.resolve(new Response('{}', { headers: { 'Content-Type': 'application/json' } })));
  Storage.prototype.setItem = Storage.prototype.removeItem = Storage.prototype.clear = () => {};
  Storage.prototype.getItem = function (k) { return k === 'puppetmaster.openShow' ? id : null; }; // (this show open; the panels where they are to begin with)
  delete window.EventSource;
  delete window.BroadcastChannel;
  HTMLMediaElement.prototype.play = () => Promise.resolve(); // (silent)
})();
