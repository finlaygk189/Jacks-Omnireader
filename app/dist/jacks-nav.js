// Jacks-Omnireader: extra sidebar tabs (Anime, Stats) and a tiny router for add-on pages.
// Add-on pages live after the hash (/#/anime, /#/stats) because OmniReader sends
// unknown paths back home. Links, reloads and the back button all still work.
(() => {
  const views = [];
  const ICONS = {
    anime: '<path d="M7 21h10"/><rect width="20" height="14" x="2" y="3" rx="2"/><path d="m10 8 5 2-5 2z"/>',
    updates: '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
    calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
    manga: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
    youtube: '<path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17"/><path d="m10 15 5-3-5-3z"/>',
    collection: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
    shows: '<rect width="20" height="15" x="2" y="7" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/>',
    games: '<line x1="6" x2="10" y1="12" y2="12"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="15" x2="15.01" y1="13" y2="13"/><line x1="18" x2="18.01" y1="11" y2="11"/><rect width="20" height="12" x="2" y="6" rx="2"/>',
    friends: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    stats: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    downloads: '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
    settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    sources: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    hub: '<rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/>',
  };
  // Hub: the start page on the same server (port 8000). Only on my own copy, reached at its
  // Tailscale name with no port; friends' copies (own ports) and the PC (localhost) don't get it.
  // To point it somewhere else: localStorage.setItem('sekai:hub-url', 'http://…').
  const HUB = (() => {
    try { const own = localStorage.getItem('sekai:hub-url'); if (own) return own; } catch { /* */ }
    return location.hostname.endsWith('.ts.net') && !location.port ? `http://${location.hostname}:8000` : null;
  })();
  // Sidebar: Home, Discover, Anime, YouTube, Friends, My library, Updates, Stats, Games.
  const TABS = [
    { id: 'anime', label: 'Anime', path: '/#/anime', after: '/discover' },
    { id: 'youtube', label: 'YouTube', path: '/#/youtube', after: '/#/anime' },
    { id: 'friends', label: 'Friends', path: '/#/friends', after: '/#/youtube' },
    { id: 'collection', label: 'My library', path: '/#/collection', after: '/#/friends' },
    { id: 'updates', label: 'Updates', path: '/#/updates', after: '/#/collection' },
    { id: 'stats', label: 'Stats', path: '/#/stats', after: '/#/updates' },
    { id: 'games', label: 'Games', path: '/#/games', after: '/#/stats' },
  ];
  // Pages reached through a switch at the top of their group instead of their own sidebar item.
  const GROUPS = [
    { tab: 'collection', items: [['Everything', '/#/collection'], ['Books', '/library'], ['Shows', '/#/shows'], ['Films & TV', '/#/films']] },
    { tab: 'stats', items: [['Stats', '/#/stats'], [`${new Date().getFullYear()} Wrapped`, '/#/wrapped']] },
    { tab: 'updates', items: [['New chapters', '/#/updates'], ['This week', '/#/calendar']] },
  ];
  // Rarely used items, folded under "More" at the bottom of the sidebar.
  const MORE = ['/sources', 'Import a book', '/downloads'];
  const css = document.createElement('style');
  css.textContent = `
    body.om-view-on .main-content{display:none!important}
    #om-view{display:none;flex:1;min-width:0;padding:28px 34px 120px;box-sizing:border-box}
    #om-view .page-heading .who{display:flex;align-items:center;gap:12px}
    #om-view .page-heading p.sub{margin-bottom:0}
    body.om-view-on #om-view{display:block}
    @media(max-width:760px){#om-view{padding:18px 16px 110px}}
    .om-switch{display:inline-flex;gap:4px;padding:4px;border:1px solid var(--border);border-radius:999px;background:var(--surface);margin:0 0 18px}
    .om-switch a{padding:7px 16px;border-radius:999px;color:var(--muted);font-size:13px;font-weight:600;text-decoration:none}
    .om-switch a.on{background:var(--accent-soft);color:var(--accent)}
    .mobile-nav .nav-item[data-om-tab]{display:none}
    .sidebar .main-nav .nav-item[href="/library"]:not(.om-show){display:none}
    #om-view > .om-group,.main-content > .om-group{display:flex;width:max-content;max-width:100%}
    .sidebar .main-nav .nav-item.om-more:not(.om-open){display:none}
    .om-more-toggle .om-chev{margin-left:auto;transition:transform .15s}
    .om-histnav{display:none;position:absolute;top:34px;right:42px;gap:2px}
    @media (display-mode: standalone) and (min-width: 761px){.app-shell:not(.sidebar-collapsed) .om-histnav{display:flex}}
    .om-histnav button{width:26px;height:26px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:7px;background:none;color:var(--subtle);cursor:pointer}
    .om-histnav button:hover:not(:disabled){background:var(--surface-raised);color:var(--text)}
    .om-histnav button:disabled{opacity:.35;cursor:default}
    .om-more-toggle.om-open .om-chev{transform:rotate(180deg)}
    .sidebar .main-nav{display:flex;flex-direction:column}
    .sidebar .main-nav .nav-item.om-hidden-item{display:none}
    .sidebar .main-nav .nav-item.om-dim{opacity:.45}
    .sidebar .main-nav.om-editing .nav-item{cursor:default}
    .om-tools{margin-left:auto;display:inline-flex;gap:2px}
    .om-tools button{width:22px;height:22px;padding:0;border:1px solid var(--border);border-radius:5px;background:var(--surface-raised);color:var(--muted);font-size:10px;line-height:1;cursor:pointer}
    .om-tools button:hover{color:var(--text);border-color:var(--accent)}
    .om-edit-nav{margin:6px 12px 0;padding:6px 10px;border:1px dashed var(--border);border-radius:7px;background:none;color:var(--subtle);font:inherit;font-size:11px;cursor:pointer;text-align:left}
    .om-edit-nav:hover{color:var(--text);border-color:var(--accent)}
    .sidebar.collapsed .om-edit-nav,.sidebar[data-collapsed=true] .om-edit-nav{display:none}
    .nav-item .om-badge{margin-left:auto;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--accent);color:#0b0c0e;font-size:11px;font-weight:700;line-height:18px;text-align:center;box-sizing:border-box}
    .mobile-nav .nav-item .om-badge{position:absolute;top:4px;right:18%;margin:0}
    .mobile-nav .om-more-btn{display:none;position:relative;border:0;background:none;font-family:inherit;font-size:11px;font-weight:500;line-height:inherit;cursor:pointer}
    /* Phones: Home, Discover, Anime, Library and More in the bar; everything else in the More sheet. */
    @media(max-width:760px){.mobile-nav .nav-item[data-om-tab="anime"]{display:flex}
      .mobile-nav .nav-item[href="/sources"],.mobile-nav .nav-item[href="/downloads"],.mobile-nav .nav-item[href="/settings"]{display:none}
      .mobile-nav .om-more-btn{display:flex}}
    .om-sheet-bg{position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.55);backdrop-filter:blur(2px)}
    .om-sheet{position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:201;padding:16px 14px 14px;border:1px solid var(--border);border-radius:22px;background:var(--surface);box-shadow:0 20px 60px rgba(0,0,0,.5)}
    .om-sheet h2{margin:0 4px 12px;font-size:14px;color:var(--muted);font-weight:600;letter-spacing:.04em;text-transform:uppercase}
    .om-sheet .g{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
    .om-sheet a{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 4px;border-radius:14px;background:var(--surface-raised);color:var(--text);text-decoration:none;font-size:12px;font-weight:600;text-align:center}
    .om-sheet a.on{color:var(--accent);outline:1px solid var(--accent)}
    .om-sheet a svg{width:22px;height:22px}
    .om-sheet a .om-badge{position:absolute;top:6px;right:8px}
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
    if (path !== '/#manga' && path !== '/library') {
      path = path.replace(/^\/#/, '');
      if (own(path)) path = '/#' + path;
    }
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
      if (HUB && nav.classList.contains('main-nav') && !nav.querySelector('[data-om-hub]')) {
        const a = document.createElement('a');
        a.className = 'nav-item'; a.href = HUB; a.title = 'Hub'; a.dataset.omHub = '1';
        a.innerHTML = `${icon('hub')}<span>Hub</span>`;
        nav.appendChild(a);
      }
      if (nav.classList.contains('mobile-nav') && !nav.querySelector('.om-more-btn')) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'nav-item om-more-btn'; b.setAttribute('aria-label', 'More');
        b.innerHTML = `${icon('more')}<span>More</span><b class="om-badge" hidden></b>`;
        b.addEventListener('click', openMore);
        nav.appendChild(b);
      } else if (nav.classList.contains('mobile-nav')) nav.appendChild(nav.querySelector('.om-more-btn'));
    }
    moreBadge();
  }
  // Phones: everything that isn't in the bottom bar.
  const PHONE_MORE = [
    ['updates', 'Updates', '/#/updates'], ['stats', 'Stats', '/#/stats'], ['games', 'Games', '/#/games'], ['youtube', 'YouTube', '/#/youtube'],
    ['friends', 'Friends', '/#/friends'], ['collection', 'My library', '/#/collection'], ['calendar', 'This week', '/#/calendar'], ['downloads', 'Offline', '/downloads'],
    ['sources', 'Sources', '/sources'], ['settings', 'Settings', '/settings'],
  ];
  if (HUB) PHONE_MORE.push(['hub', 'Hub', HUB]);
  function moreBadge() {
    const n = PHONE_MORE.reduce((sum, [id]) => sum + (badges[id] || 0), 0);
    for (const b of document.querySelectorAll('.om-more-btn .om-badge')) { b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n); }
  }
  function closeMore() { document.querySelector('.om-sheet-bg')?.remove(); document.querySelector('.om-sheet')?.remove(); }
  function openMore() {
    if (document.querySelector('.om-sheet')) { closeMore(); return; }
    const here = location.hash ? location.hash.split('?')[0] : location.pathname;
    const bg = document.createElement('div'); bg.className = 'om-sheet-bg'; bg.addEventListener('click', closeMore);
    const sheet = document.createElement('div'); sheet.className = 'om-sheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'More');
    sheet.innerHTML = `<h2>More</h2><div class="g">${PHONE_MORE.map(([id, label, path]) => `<a href="${path}" data-path="${path}" class="${(path.startsWith('/#') ? '/' + here === path || here === path.slice(1) : here === path) ? 'on' : ''}">${icon(id)}<span>${label}</span>${badges[id] ? `<b class="om-badge">${badges[id] > 99 ? '99+' : badges[id]}</b>` : ''}</a>`).join('')}</div>`;
    sheet.addEventListener('click', e => {
      const a = e.target.closest('a[data-path]'); if (!a) return;
      e.preventDefault(); closeMore();
      const path = a.dataset.path;
      if (path.startsWith('/#')) go(path);
      else { const link = document.querySelector(`.mobile-nav .nav-item[href="${path}"], .main-nav .nav-item[href="${path}"]`); if (link) link.click(); else location.href = path; }
    });
    document.body.append(bg, sheet);
  }
  addEventListener('hashchange', closeMore); addEventListener('popstate', closeMore);

  // Add-on pages take the app's own margins (which change with screen size) and page-heading
  // block, so they line up with Home, My books, Discover and Settings.
  function matchLayout(host, main) {
    const cs = getComputedStyle(main);
    for (const k of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'maxWidth']) if (host.style[k] !== cs[k]) host.style[k] = cs[k];
    host.style.margin = '0 auto'; host.style.width = '100%';
    for (const h1 of host.querySelectorAll('h1')) {
      const unit = h1.closest('.who') || h1;
      if (unit.closest('.page-heading') || !unit.previousElementSibling?.classList.contains('eyebrow')) continue;
      const eyebrow = unit.previousElementSibling, after = unit.nextElementSibling;
      const wrap = document.createElement('div'); wrap.className = 'page-heading';
      const inner = document.createElement('div'); wrap.append(inner);
      eyebrow.before(wrap);
      inner.append(eyebrow, unit);
      if (after && after.tagName === 'P' && after.classList.contains('sub')) inner.append(after);
    }
  }
  // Where we are, as a group item key: "/#/shows", "/library", ...
  const here = () => { const v = active(); return v ? '/#' + v.prefix : location.pathname.startsWith('/library') ? '/library' : null; };
  const groupOf = key => key && GROUPS.find(g => g.items.some(i => i[1] === key));
  // The switch at the top of grouped pages (My library: Everything / Books / Shows; Updates: New chapters / This week).
  function groupSwitch() {
    const key = here(), group = groupOf(key);
    const box = active() ? document.getElementById('om-view') : document.querySelector('.main-content');
    for (const el of document.querySelectorAll('.om-group')) if (!group || el.parentElement !== box || el.dataset.key !== key) el.remove();
    if (!group || !box || box.firstElementChild?.classList.contains('om-group')) return;
    box.querySelector(':scope > .om-group')?.remove();
    const sw = document.createElement('div');
    sw.className = 'om-switch om-group'; sw.dataset.key = key;
    sw.innerHTML = group.items.map(([label, href]) => `<a href="${href}" class="${href === key ? 'on' : ''}">${label}</a>`).join('');
    sw.addEventListener('click', e => { const a = e.target.closest('a'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); go(a.getAttribute('href')); });
    box.prepend(sw);
  }
  // Back and forward buttons for the installed app window, which has no browser toolbar.
  function histNav() {
    const head = document.querySelector('.sidebar .sidebar-header');
    if (!head) return;
    let box = head.querySelector(':scope > .om-histnav');
    if (!box) {
      box = document.createElement('div');
      box.className = 'om-histnav';
      const arrow = d => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
      box.innerHTML = `<button type="button" data-h="back" title="Back (Alt+Left)" aria-label="Back">${arrow('m15 18-6-6 6-6')}</button><button type="button" data-h="forward" title="Forward (Alt+Right)" aria-label="Forward">${arrow('m9 18 6-6-6-6')}</button>`;
      box.addEventListener('click', e => { const b = e.target.closest('button'); if (b) history[b.dataset.h](); });
      head.append(box);
    }
    const nav = window.navigation;
    if (nav && 'canGoBack' in nav) { box.children[0].disabled = !nav.canGoBack; box.children[1].disabled = !nav.canGoForward; }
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
    if (host && main && view) matchLayout(host, main);
    const mangaView = !view && location.pathname === '/' && location.hash === '#manga';
    const tab = groupOf(here())?.tab || view?.id;
    for (const a of document.querySelectorAll('[data-om-tab]')) {
      const on = a.dataset.omTab === tab;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    // Back on plain Home: React doesn't re-mark it active (its route didn't change), so do it here.
    if (!view && location.pathname === '/') for (const a of document.querySelectorAll('.nav-item[href="/"]:not([data-om-tab])')) { a.classList.add('active'); a.setAttribute('aria-current', 'page'); }
    if (view || tab) for (const a of document.querySelectorAll('.sidebar .main-nav .nav-item:not([data-om-tab])' + (view ? ', .mobile-nav .nav-item:not([data-om-tab])' : '')))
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
      document.title = `${view.title} — Sekai`;
      window.scrollTo(0, 0);
      try { view.mount(host, path.slice(view.prefix.length).replace(/^\//, ''), new URLSearchParams(search)); }
      catch (error) { host.textContent = 'This page failed to load: ' + error.message; console.error(error); }
    } else if (/— Sekai$/.test(document.title) && document.title !== 'Sekai — Your stories, in one place') {
      document.title = 'Sekai — Your stories, in one place';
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
    const mangaOnly = location.hash === '#manga';
    const current = dash.querySelector('.om-switch');
    if (current && current.dataset.mode === String(mangaOnly)) return;
    current?.remove();
    const sw = document.createElement('div');
    sw.className = 'om-switch'; sw.dataset.mode = String(mangaOnly);
    sw.innerHTML = `<a class="${mangaOnly ? '' : 'on'}" href="/">Everything</a><a class="${mangaOnly ? 'on' : ''}" href="/#manga">Manga &amp; novels</a><a href="/#/anime">Anime</a>`;
    sw.addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); go(a.getAttribute('href')); });
    dash.prepend(sw);
  }

  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function (...args) { const result = original.apply(this, args); refresh(); return result; };
  }
  // Address-only changes (e.g. Home <-> Manga) don't touch the page, so re-run everything.
  const refresh = () => queueMicrotask(() => { sync(); homeSwitch(); groupSwitch(); runPageHooks(); applySidebar(); histNav(); });
  window.addEventListener('popstate', refresh);
  window.addEventListener('hashchange', refresh);
  let pending = 0;
  new MutationObserver(() => {
    if (pending) return;
    pending = requestAnimationFrame(() => { pending = 0; sync(); homeSwitch(); groupSwitch(); runPageHooks(); applySidebar(); histNav(); });
  }).observe(document.body, { childList: true, subtree: true });

  // ---------- Reorder / hide sidebar items (saved on this device) ----------
  const SIDEBAR = 'omnireader:sidebar';
  const sidebarPrefs = () => { try { return { order: [], hidden: [], ...JSON.parse(localStorage.getItem(SIDEBAR) || '{}') }; } catch { return { order: [], hidden: [] }; } };
  let editing = false;
  const navKey = a => a.getAttribute('href') || a.title || a.textContent.trim();
  // Items the editor can move: everything except the hidden "My books" link and the More button.
  const movable = nav => [...nav.querySelectorAll(':scope > .nav-item:not(.om-more-toggle)')].filter(a => navKey(a) !== '/library');
  const MORE_OPEN = 'omnireader:sidebar-more';
  // The sidebar changed shape (Manga, My shows and Calendar folded into other pages): start from the new order once.
  try { if (localStorage.getItem('omnireader:sidebar-layout') !== '2') { const p = JSON.parse(localStorage.getItem('omnireader:sidebar') || '{}'); delete p.order; localStorage.setItem('omnireader:sidebar', JSON.stringify(p)); localStorage.setItem('omnireader:sidebar-layout', '2'); } } catch { /* */ }
  function applySidebar() {
    const nav = document.querySelector('.sidebar .main-nav');
    if (!nav) return;
    // OmniReader's own library is "My books"; "My library" is the combined page.
    const own = nav.querySelector('.nav-item[href="/library"] span');
    if (own && own.textContent !== 'My books') own.textContent = 'My books';
    const p = sidebarPrefs();
    const items = movable(nav);
    const keys = items.map(navKey);
    const order = [...p.order.filter(k => keys.includes(k)), ...keys.filter(k => !p.order.includes(k))];
    // "More": Sources, Import a book and Offline downloads sit folded at the bottom.
    let more = nav.querySelector(':scope > .om-more-toggle');
    if (!more) {
      more = document.createElement('button');
      more.type = 'button'; more.className = 'nav-item om-more-toggle'; more.title = 'More';
      more.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg><span>More</span><svg class="om-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
      more.addEventListener('click', () => { try { localStorage.setItem(MORE_OPEN, localStorage.getItem(MORE_OPEN) === '1' ? '0' : '1'); } catch { /* */ } applySidebar(); });
      nav.append(more);
    }
    const onMore = ['/sources', '/downloads'].some(x => location.pathname.startsWith(x));
    let open = editing || onMore;
    try { open = open || localStorage.getItem(MORE_OPEN) === '1'; } catch { /* */ }
    more.classList.toggle('om-open', open);
    more.style.order = '999';
    more.style.display = editing ? 'none' : '';
    for (const a of items) {
      const inMore = MORE.includes(navKey(a));
      a.classList.toggle('om-more', inMore);
      a.classList.toggle('om-open', open);
      const i = order.indexOf(navKey(a)) + (inMore ? 1000 : 0);
      if (a.style.order !== String(i)) a.style.order = String(i);
      const hide = p.hidden.includes(navKey(a));
      a.classList.toggle('om-hidden-item', hide && !editing);
      a.classList.toggle('om-dim', hide && editing);
      let tools = a.querySelector('.om-tools');
      if (editing && !tools) {
        a.insertAdjacentHTML('beforeend', `<span class="om-tools"><button type="button" data-m="-1" title="Move up">▲</button><button type="button" data-m="1" title="Move down">▼</button><button type="button" data-h title="Show or hide">${hide ? '◌' : '●'}</button></span>`);
      } else if (!editing && tools) tools.remove();
      else if (tools) tools.querySelector('[data-h]').textContent = hide ? '◌' : '●';
    }
    let edit = nav.parentElement.querySelector('.om-edit-nav');
    if (!edit) {
      edit = document.createElement('button');
      edit.type = 'button'; edit.className = 'om-edit-nav';
      nav.after(edit);
      edit.addEventListener('click', () => { editing = !editing; applySidebar(); });
    }
    const label = editing ? '✓ Done' : '⇅ Edit sidebar';
    if (edit.textContent !== label) edit.textContent = label;
    nav.classList.toggle('om-editing', editing);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('.main-nav .om-tools button');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const a = b.closest('.nav-item'), nav = a.parentElement;
    const p = sidebarPrefs();
    const dom = movable(nav).map(navKey);
    const keys = [...p.order.filter(k => dom.includes(k)), ...dom.filter(k => !p.order.includes(k))];
    const key = navKey(a);
    if (b.dataset.h !== undefined) p.hidden = p.hidden.includes(key) ? p.hidden.filter(k => k !== key) : [...p.hidden, key];
    else {
      const i = keys.indexOf(key), j = i + Number(b.dataset.m);
      if (j >= 0 && j < keys.length) [keys[i], keys[j]] = [keys[j], keys[i]];
      p.order = keys;
    }
    try { localStorage.setItem(SIDEBAR, JSON.stringify(p)); } catch { /* */ }
    applySidebar();
  }, true);

  window.omViews = {
    register(view) { views.push(view); sync(); },
    onHome(hook) { homeHooks.push(hook); homeSwitch(); },
    onPage(test, run) { pageHooks.push({ test, run }); runPageHooks(); },
    badge(id, count) {
      for (const b of document.querySelectorAll(`[data-om-tab="${id}"] .om-badge`)) { b.hidden = !count; b.textContent = count > 99 ? '99+' : String(count || ''); }
      badges[id] = count;
      moreBadge();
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
