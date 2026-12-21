// The colour theme (Settings › Appearance), put on <html> before the page draws, so it doesn't flash in the default colours first.
// It reads this browser's copy of the remembered settings; editor/settings.mjs applies the server's copy once the store has loaded.
(() => {
  try {
    const theme = JSON.parse(localStorage.getItem('edgar.settings') || '{}')?.theme;
    if (theme && theme !== 'classic') document.documentElement.dataset.theme = theme;
  } catch { /* no storage: the default theme */ }
})();
