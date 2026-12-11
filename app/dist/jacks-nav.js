// Jacks-Omnireader: extra sidebar tabs (Anime, Stats) and a tiny router for add-on pages.
// Add-on pages live after the hash (/#/anime, /#/stats) because OmniReader sends
// unknown paths back home. Links, reloads and the back button all still work.
(() => {
  const views = [];
  const ICONS = {
    anime: '<path d="M7 21h10"/><rect width="20" height="14" x="2" y="3" rx="2"/><path d="m10 8 5 2-5 2z"/>',
    updates: '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
    calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
    stats: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  };
  const TABS = [
    { id: 'updates', label: 'Updates', path: '/#/updates', after: '/' },
    { id: 'anime', label: 'Anime', path: '/#/anime', after: '/discover' },
    { id: 'stats', label: 'Stats', path: '/#/stats', after: '/library' },
    { id: 'calendar', label: 'Calendar', path: '/#/calendar', after: '/#/anime' },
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
    .nav-item .om-badge{margin-left:auto;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--accent);color:#0b0c0e;font-size:11px;font-weight:700;line-height:18px;text-align:center;box-sizing:border-box}
    .mobile-nav .nav-item .om-badge{position:absolute;top:4px;right:18%;margin:0}
    @media(max-width:760px){.mobile-nav .nav-item[data-om-tab="anime"],.mobile-nav .nav-item[data-om-tab="updates"]{display:flex}
      .mobile-nav .nav-item[href="/sources"]{display:none}}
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
        a.innerHTML = `${icon(tab.id)}<span>${tab.label}</span><b class="om-badge" hidden></b>`;
        a.addEventListener('click', e => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); go(tab.path); });
        if (badges[tab.id]) { const b = a.querySelector('.om-badge'); b.hidden = false; b.textContent = badges[tab.id] > 99 ? '99+' : String(badges[tab.id]); }
        const before = nav.querySelector(`.nav-item[href="${tab.after}"]`);
        if (before) before.after(a); else nav.appendChild(a);
      }
    }
  }

  let mounted = null;
  const badges = {};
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

  const homeHooks = [];
  // Hooks for the app's own pages: run after each render while their test matches.
  const pageHooks = [];
  function runPageHooks() {
    if (active()) return;
    const main = document.querySelector('.main-content');
    for (const hook of pageHooks) if (hook.test(location)) try { hook.run(main); } catch (error) { console.error(error); }
  }
  // Manga / Anime switch on the home page, plus add-on rows (kept in place across re-renders).
  function homeSwitch() {
    const dash = document.querySelector('.main-content .dashboard');
    if (!dash || active()) return;
    for (const hook of homeHooks) try { hook(dash); } catch (error) { console.error(error); }
    if (dash.querySelector('.om-switch')) return;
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
    pending = requestAnimationFrame(() => { pending = 0; sync(); homeSwitch(); runPageHooks(); });
  }).observe(document.body, { childList: true, subtree: true });

  window.omViews = {
    register(view) { views.push(view); sync(); },
    onHome(hook) { homeHooks.push(hook); homeSwitch(); },
    onPage(test, run) { pageHooks.push({ test, run }); runPageHooks(); },
    badge(id, count) {
      for (const b of document.querySelectorAll(`[data-om-tab="${id}"] .om-badge`)) { b.hidden = !count; b.textContent = count > 99 ? '99+' : String(count || ''); }
      badges[id] = count;
    },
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
