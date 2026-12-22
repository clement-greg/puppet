// Who is signed in (with Google), at the right of the top bar: their picture opens a menu with who they are, Settings… and
// Sign out. Once it is there, the top bar's ⚙ Settings button is hidden (the menu's Settings… opens the same light box).
// Also: a call the server turns away because the session ran out goes back to the login page, and then returns here.
// Does nothing when sign-in is off, and then the ⚙ stays where it is.
(() => {
  const toLogin = () => location.assign('/login?next=' + encodeURIComponent(location.pathname + location.search + location.hash));

  const fetch0 = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const r = await fetch0(...args);
    if (r.status === 401 && r.headers.get('X-Auth-Required')) toLogin();
    return r;
  };

  const ICON = (d) => `<span class="mi-ico"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${d}</svg></span>`;
  const THEME_ICON = ICON('<circle cx="8" cy="8" r="6.25"/><path d="M8 1.75a6.25 6.25 0 0 0 0 12.5z" fill="currentColor"/>');
  const OUT_ICON = ICON('<path d="M6.5 2.5h-3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3M10.5 11l3-3-3-3M13.5 8H6"/>');

  const signOut = async () => {
    await fetch0('/api/auth/logout', { method: 'POST' }).catch(() => {});
    try { window.google?.accounts?.id?.disableAutoSelect(); } catch { /* not loaded here */ }
    location.assign('/login');
  };

  function initials(me) {
    const words = (me.name || me.email).split(/[\s@._-]+/).filter(Boolean);
    return ((words[0]?.[0] || '') + (words[1]?.[0] || '')).toUpperCase() || '?';
  }

  async function show() {
    const r = await fetch0('/api/auth/me').catch(() => null);
    if (!r?.ok) return;
    const me = await r.json();
    if (!me.enabled || !me.email) return;
    const bar = document.querySelector('.topbar');
    if (!bar) return;
    const settingsBtn = document.getElementById('btn-settings');
    if (settingsBtn) settingsBtn.hidden = true; // Settings… in the menu below opens it instead

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'auth-chip';
    btn.title = me.name ? `${me.name} (${me.email})` : me.email;
    btn.setAttribute('aria-label', `Account: ${me.email}`);
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    if (me.picture) {
      const img = document.createElement('img');
      img.src = me.picture; img.alt = ''; img.referrerPolicy = 'no-referrer';
      img.onerror = () => { img.remove(); btn.textContent = initials(me); };
      btn.append(img);
    } else btn.textContent = initials(me);

    let menu = null;
    const close = () => {
      menu?.remove(); menu = null;
      btn.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', outside, true);
      removeEventListener('keydown', onKey, true);
    };
    const outside = (e) => { if (!menu?.contains(e.target) && !btn.contains(e.target)) close(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); btn.focus(); } };
    const item = (html, run) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'menuitem');
      li.tabIndex = -1;
      li.innerHTML = html;
      li.onclick = () => { close(); run(); };
      li.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); li.click(); } };
      return li;
    };
    const open = () => {
      document.querySelector('.panel-menu')?.remove(); // one menu at a time
      menu = document.createElement('ul');
      menu.className = 'panel-menu user-menu';
      menu.setAttribute('role', 'menu');
      const who = document.createElement('li');
      who.className = 'user-menu-who';
      if (me.name) who.append(Object.assign(document.createElement('b'), { textContent: me.name }));
      who.append(Object.assign(document.createElement('span'), { textContent: me.email }));
      menu.append(who, Object.assign(document.createElement('li'), { className: 'sep' }));
      if (settingsBtn) menu.append(item(`${THEME_ICON}Settings…`, () => settingsBtn.click()));
      menu.append(item(`${OUT_ICON}Sign out`, signOut));
      document.body.append(menu);
      const b = btn.getBoundingClientRect(); // under the picture, its right edge lined up with it
      menu.style.top = (b.bottom + 6) + 'px';
      menu.style.left = Math.max(8, Math.min(b.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8)) + 'px';
      btn.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', outside, true);
      addEventListener('keydown', onKey, true); // on the window, so a page key handler that stops Escape can't keep the menu open
      menu.querySelector('[role=menuitem]')?.focus();
    };
    btn.addEventListener('click', () => (menu ? close() : open()));
    bar.append(btn);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
})();
