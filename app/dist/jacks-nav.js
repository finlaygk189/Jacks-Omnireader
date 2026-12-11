// Jacks-Omnireader: extra sidebar tabs (Anime, Stats) and a tiny router for add-on pages.
// Add-on pages live after the hash (/#/anime, /#/stats) because OmniReader sends
// unknown paths back home. Links, reloads and the back button all still work.
(() => {
  const views = [];
  const ICONS = {
    anime: '<path d="M7 21h10"/><rect width="20" height="14" x="2" y="3" rx="2"/><path d="m10 8 5 2-5 2z"/>',
    stats: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  };
  const TABS = [
    { id: 'anime', label: 'Anime', path: '/#/anime', after: '/discover' },
    { id: 'stats', label: 'Stats', path: '/#/stats', after: '/library' },
  ];
  const css = document.createElement('style');
  css.textContent = `
    body.om-view-on .main-content{display:none!important}
    #om-view{display:none;flex:1;min-width:0;padding:28px 34px 120px;box-sizing:border-box}
    body.om-view-on #om-view{display:block}
    @media(max-width:760px){#om-view{padding:18px 16px 110px}}
    .om-switch{display:inline-flex;gap:4px;padding:4px;border:1px solid var(--border);border-radius:999px;background:var(--surface);margin:0 0 18px}
    .om-switch a{padding:7px 16px;border-radius:999px;color:var(--muted);font-size:13px;font-weight:600;text-decoration:none}
    .om-switch a.on{background:var(--accent-soft);color:var(--accent)}
    .mobile-nav .nav-item[data-om-tab]{display:none}
    @media(max-width:760px){.mobile-nav .nav-item[data-om-tab="anime"]{display:flex}}
  `;
  document.head.appendChild(css);

  const icon = id => `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[id]}</svg>`;
  // The add-on route, e.g. "/anime/21?x=1" from "/#/anime/21?x=1".
  const route = () => {
    if (location.pathname !== '/' || !location.hash.startsWith('#/')) return { path: '', search: '' };
    const raw = location.hash.slice(1), q = raw.indexOf('?');
    return q < 0 ? { path: raw, search: '' } : { path: raw.slice(0, q), search: raw.slice(q) };
  };
  const active = () => { const { path } = route(); return views.find(v => path === v.prefix || path.startsWith(v.prefix + '/')); };
  const own = path => views.some(v => path === v.prefix || path.startsWith(v.prefix + '/') || path.startsWith(v.prefix + '?'));

  function go(path) {
    path = path.replace(/^\/#/, '');
    if (own(path)) path = '/#' + path;
    if (path === location.pathname + location.search + location.hash) return;
    // Same state shape React Router writes, so its back/forward bookkeeping stays right.
    const state = { usr: null, key: Math.random().toString(36).slice(2, 10), idx: (history.state?.idx ?? 0) + 1 };
    history.pushState(state, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
  }

  function addTabs() {
    for (const nav of document.querySelectorAll('.main-nav, .mobile-nav')) {
      if (!nav.querySelector('.nav-item[href="/discover"]')) continue;
      for (const tab of TABS) {
        if (nav.querySelector(`[data-om-tab="${tab.id}"]`)) continue;
        const a = document.createElement('a');
        a.className = 'nav-item'; a.href = tab.path; a.title = tab.label; a.dataset.omTab = tab.id;
        a.innerHTML = `${icon(tab.id)}<span>${tab.label}</span>`;
        a.addEventListener('click', e => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); go(tab.path); });
        const before = nav.querySelector(`.nav-item[href="${tab.after}"]`);
        if (before) before.after(a); else nav.appendChild(a);
      }
    }
  }

  let mounted = null;
  function sync() {
    addTabs();
    const view = active();
    const main = document.querySelector('.main-content');
    let host = document.getElementById('om-view');
    if (main && (!host || host.previousElementSibling !== main)) {
      host = host || Object.assign(document.createElement('section'), { id: 'om-view' });
      main.after(host);
    }
    document.body.classList.toggle('om-view-on', !!view && !!host);
    for (const a of document.querySelectorAll('[data-om-tab]')) {
      const on = !!view && a.dataset.omTab === view.id;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    if (view) for (const a of document.querySelectorAll('.main-nav .nav-item:not([data-om-tab]), .mobile-nav .nav-item:not([data-om-tab])'))
      if (a.classList.contains('active')) { a.classList.remove('active'); a.removeAttribute('aria-current'); }
    if (!host) return;
    const { path, search } = route();
    const key = view ? path + search : null;
    if (mounted && mounted.key === key) return;
    // A page can update its own URL (e.g. live search) without being rebuilt.
    if (mounted && view && mounted.view === view && history.state?.omQuiet) { mounted.key = key; return; }
    if (mounted?.view.unmount) mounted.view.unmount();
    mounted = null;
    host.replaceChildren();
    if (view) {
      mounted = { key, view };
      document.title = `${view.title} — OmniReader`;
      window.scrollTo(0, 0);
      try { view.mount(host, path.slice(view.prefix.length).replace(/^\//, ''), new URLSearchParams(search)); }
      catch (error) { host.textContent = 'This page failed to load: ' + error.message; console.error(error); }
    } else if (/— OmniReader$/.test(document.title) && document.title !== 'OmniReader — Your stories, in one place') {
      document.title = 'OmniReader — Your stories, in one place';
    }
  }

  // Manga / Anime switch on the home page.
  function homeSwitch() {
    const dash = document.querySelector('.main-content .dashboard');
    if (!dash || dash.querySelector('.om-switch') || active()) return;
    const sw = document.createElement('div');
    sw.className = 'om-switch';
    sw.innerHTML = '<a class="on" href="/">Manga &amp; novels</a><a href="/#/anime">Anime</a>';
    sw.lastChild.addEventListener('click', e => { e.preventDefault(); go('/anime'); });
    dash.prepend(sw);
  }

  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function (...args) { const result = original.apply(this, args); queueMicrotask(sync); return result; };
  }
  window.addEventListener('popstate', () => queueMicrotask(sync));
  window.addEventListener('hashchange', () => queueMicrotask(sync));
  let pending = 0;
  new MutationObserver(() => {
    if (pending) return;
    pending = requestAnimationFrame(() => { pending = 0; sync(); homeSwitch(); });
  }).observe(document.body, { childList: true, subtree: true });

  window.omViews = {
    register(view) { views.push(view); sync(); },
    go,
    api: async (path, options = {}) => {
      const response = await fetch(path, { ...options, headers: { 'X-OmniReader': '1', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
        body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Object.assign(new Error(data.error?.message || `Request failed (${response.status})`), { status: response.status });
      return data;
    },
    today: (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
    esc: value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  };
  sync();
})();
