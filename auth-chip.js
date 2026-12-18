// Who is signed in (with Google), at the right of the top bar, and Sign out. Also: a call the server turns away because
// the session ran out goes back to the login page, and then returns here. Does nothing when sign-in is off.
(() => {
  const toLogin = () => location.assign('/login?next=' + encodeURIComponent(location.pathname + location.search + location.hash));

  const fetch0 = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const r = await fetch0(...args);
    if (r.status === 401 && r.headers.get('X-Auth-Required')) toLogin();
    return r;
  };

  async function show() {
    const r = await fetch0('/api/auth/me').catch(() => null);
    if (!r?.ok) return;
    const me = await r.json();
    if (!me.enabled || !me.email) return;
    const bar = document.querySelector('.topbar');
    if (!bar) return;
    const chip = document.createElement('span');
    chip.className = 'auth-chip';
    chip.title = me.email;
    chip.style.cssText = 'display:inline-flex;align-items:center;gap:6px;margin-left:4px;font-size:12px;color:var(--muted)';
    if (me.picture) {
      const img = document.createElement('img');
      img.src = me.picture; img.alt = ''; img.referrerPolicy = 'no-referrer';
      img.style.cssText = 'width:24px;height:24px;border-radius:50%';
      chip.append(img);
    } else chip.append(me.name || me.email);
    const out = document.createElement('button');
    out.className = 'small';
    out.textContent = 'Sign out';
    out.title = `Signed in as ${me.email}`;
    out.addEventListener('click', async () => {
      await fetch0('/api/auth/logout', { method: 'POST' }).catch(() => {});
      try { window.google?.accounts?.id?.disableAutoSelect(); } catch { /* not loaded here */ }
      location.assign('/login');
    });
    chip.append(out);
    bar.append(chip);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
})();
