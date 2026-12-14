// Jacks-Omnireader: design extras on OmniReader's own pages.
// Home banner, richer title pages, new-chapter badges, end-of-chapter card,
// accent colour, phone tweaks, "Because you read" shelves, AniList in search.
(() => {
  const V = () => window.omViews;
  const api = (...a) => V().api(...a);
  const esc = v => V().esc(v);
  const go = p => V().go(p);
  const titleIdFrom = href => { const m = /^\/(?:title|read)\/([^/?#]+)/.exec(href || ''); return m ? decodeURIComponent(m[1]) : null; };
  const once = new WeakSet();

  const css = document.createElement('style');
  css.textContent = `
    /* Home banner */
    .om-hero{position:relative;display:flex;align-items:flex-end;gap:22px;min-height:230px;margin:0 0 26px;padding:26px;border-radius:14px;overflow:hidden;border:1px solid var(--border);background:var(--surface) center/cover no-repeat;color:#fff;text-decoration:none}
    .om-hero::before{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#000d 0%,#0009 45%,#0003 100%)}
    .om-hero>*{position:relative}
    .om-hero img.cv{width:110px;aspect-ratio:2/3;object-fit:cover;border-radius:8px;box-shadow:0 8px 24px #0009;flex:none}
    .om-hero small{display:block;letter-spacing:.12em;font-size:11px;font-weight:700;opacity:.8;margin-bottom:6px}
    .om-hero h2{font-size:30px;margin:0 0 6px;line-height:1.15}
    .om-hero p{margin:0 0 14px;opacity:.85;font-size:14px}
    .om-hero .go{display:inline-flex;gap:8px;align-items:center;padding:11px 18px;border-radius:999px;background:var(--accent);color:#0b0c0e;font-weight:700;font-size:14px}
    .om-hero .bar{height:4px;width:min(320px,60vw);border-radius:99px;background:#fff3;margin:0 0 14px;overflow:hidden}
    .om-hero .bar i{display:block;height:100%;background:var(--accent)}
    @media(max-width:640px){.om-hero{min-height:180px;padding:18px;gap:14px}.om-hero img.cv{width:78px}.om-hero h2{font-size:21px}}
    /* Title page */
    .om-al-chip{display:inline-flex;gap:6px;align-items:center;padding:3px 10px;border-radius:999px;background:#3db4f222;color:#3db4f2;font-size:12px;font-weight:700}
    .title-actions .om-al-continue{order:-1}
    /* New-chapter badges */
    .om-new{position:absolute;right:7px;bottom:7px;z-index:2;padding:3px 8px;border-radius:999px;background:var(--accent);color:#0b0c0e;font-size:11px;font-weight:800;box-shadow:0 2px 8px #0007}
    .book-cover-wrap{position:relative}
    .om-sortnew{margin-left:auto;padding:7px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);font:inherit;font-size:12px;font-weight:600;cursor:pointer}
    .om-sortnew.on{border-color:var(--accent);color:var(--accent)}
    /* End of chapter */
    .om-end{margin-top:12px;font-size:13px;opacity:.85;display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap}
    .om-end button{padding:6px 12px;border-radius:8px;border:1px solid var(--r-border,var(--border));background:transparent;color:inherit;font:inherit;cursor:pointer}
    .om-end .ring{font-variant-numeric:tabular-nums;font-weight:700}
    /* Accent picker */
    .om-accent{margin:18px 0 6px}
    .om-cols{margin:18px 0 6px}
    .om-cols .row{display:flex;align-items:center;gap:12px;margin-top:8px}
    .om-cols input[type=range]{flex:1;max-width:320px;accent-color:var(--accent);min-height:0;padding:0;border:0}
    .om-cols output{min-width:64px;font-weight:600;font-size:13px}
    /* Covers per row (Settings): library and browse grids, not the Home and Discover shelves */
    @media (min-width:1001px){
      :root[data-om-cols] .main-content .book-grid:not(.dashboard .book-grid),
      :root[data-om-cols] .main-content .discovery-grid:not(.discovery-shelf .discovery-grid),
      :root[data-om-cols] #om-view .book-grid,
      :root[data-om-cols] #om-view .om-an .grid:not(.cols .grid){grid-template-columns:repeat(var(--om-cols),minmax(0,1fr)) !important}
    }
    .om-accent .sw{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:8px}
    .om-accent .sw button{width:30px;height:30px;border-radius:50%;border:2px solid transparent;cursor:pointer;padding:0}
    .om-accent .sw button.on{border-color:var(--text);box-shadow:0 0 0 2px var(--bg) inset}
    .om-accent input[type=color]{width:40px;height:32px;border:0;background:none;padding:0;cursor:pointer}
    /* Phone */
    @media (pointer:coarse){
      .reader-topbar button,.reader-topbar a,.reader-controls button{min-width:44px;min-height:44px}
      #om-dock button,#om-mu-btn,.om-dock-btn{min-height:44px;padding-left:14px;padding-right:14px}
      #om-np .om-np-ctrl button{width:44px;height:40px}
    }
    /* Discover + search */
    .om-recs,.om-alsearch{margin:6px 0 28px}
    .om-recs .row,.om-alsearch .row{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(132px,150px);gap:14px;overflow-x:auto;padding-bottom:8px;scrollbar-width:thin}
    .om-recs .row{grid-auto-columns:minmax(150px,1fr)}
    .om-rc{color:inherit;text-decoration:none;min-width:0;position:relative;display:flex;flex-direction:column}
    .om-rc > a{flex:1}
    .om-rc .cv{display:block;aspect-ratio:2/3;border-radius:9px;overflow:hidden;background:var(--surface-raised);border:1px solid var(--border-subtle)}
    .om-rc img{width:100%;height:100%;object-fit:cover;display:block}
    .om-rc h3{font-size:13px;margin:8px 0 2px;line-height:1.3;min-height:2.6em;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    .om-rc p{margin:0;color:var(--muted);font-size:12px}
    .om-rc .plan{margin-top:6px;width:100%;padding:6px;border-radius:7px;border:1px solid var(--border);background:var(--surface-raised);color:var(--text);font:inherit;font-size:12px;font-weight:600;cursor:pointer}
    .om-rc .plan:disabled{opacity:.6;cursor:default}
    .om-al-tag{color:#3db4f2}
  `;
  document.head.appendChild(css);

  // ---------- accent colour ----------
  const ACCENT = 'omnireader:accent';
  const SWATCHES = ['', '#3db4f2', '#e6a66b', '#f06292', '#a78bfa', '#4ade80', '#facc15', '#f87171', '#2dd4bf'];
  const accentStyle = document.createElement('style');
  document.head.appendChild(accentStyle);
  function applyAccent() {
    let c = ''; try { c = localStorage.getItem(ACCENT) || ''; } catch { /* none */ }
    accentStyle.textContent = /^#[0-9a-f]{6}$/i.test(c)
      ? `html[data-theme],html{--accent:${c}!important;--accent-soft:${c}1f!important}.reader{--r-accent:${c}!important}` : '';
  }
  applyAccent();
  // Covers per row on library and browse pages (blank = automatic). Saved on this device.
  const COLS = 'omnireader:cols';
  function applyCols() {
    let n = 0; try { n = Number(localStorage.getItem(COLS)) || 0; } catch { /* */ }
    if (n) { document.documentElement.dataset.omCols = String(n); document.documentElement.style.setProperty('--om-cols', String(n)); }
    else { delete document.documentElement.dataset.omCols; document.documentElement.style.removeProperty('--om-cols'); }
  }
  applyCols();

  // ---------- Home banner ----------
  V().onHome(async dash => {
    if (dash.querySelector('.om-hero') || once.has(dash)) return;
    const card = dash.querySelector('.continue-grid .continue-card[href^="/read/"]');
    if (!card) return;
    once.add(dash);
    const href = card.getAttribute('href'), titleId = titleIdFrom(href);
    const name = card.querySelector('h3')?.textContent || '', line = card.querySelector('p')?.textContent || '';
    const pct = parseFloat(card.querySelector('.mini-progress span')?.style.width) || 0;
    let cover = card.querySelector('img')?.src || '', banner = '';
    try { const info = await api(`/api/anilist/title-info?titleId=${encodeURIComponent(titleId)}`); banner = info.bannerImage || ''; cover = cover || info.coverImage?.large || ''; } catch { /* AniList optional */ }
    if (!dash.isConnected || dash.querySelector('.om-hero')) return;
    const hero = document.createElement('a');
    hero.className = 'om-hero'; hero.href = href;
    hero.style.backgroundImage = `url("${banner || cover}")`;
    if (!banner) hero.style.backgroundPosition = 'center 30%';
    hero.innerHTML = `${cover ? `<img class="cv" src="${esc(cover)}" alt="">` : ''}<div><small>CONTINUE READING</small><h2>${esc(name)}</h2><p>${esc(line)}</p>
      ${pct ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}<span class="go">▶ Resume</span></div>`;
    hero.addEventListener('click', e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); go(href); });
    (dash.querySelector('.om-switch') || dash.querySelector('.home-search-container'))?.after(hero);
  });

  // ---------- Home = everything: anime rows next to manga (hidden on the Manga tab) ----------
  let animeHome = null, animeHomeAt = 0, buildingAnime = false;
  V().onHome(async dash => {
    const mangaOnly = location.hash === '#manga';
    const existing = dash.querySelector('.om-anime-home');
    if (mangaOnly) { existing?.remove(); return; }
    if (existing || buildingAnime) return;
    buildingAnime = true;
    try {
      if (!animeHome || Date.now() - animeHomeAt > 120_000) {
        animeHomeAt = Date.now();
        const now = Math.floor(Date.now() / 1000);
        const [list, cal] = await Promise.all([
          api('/api/anime/list').catch(() => ({ entries: [] })),
          api(`/api/anime/calendar?from=${now - 3600}&to=${now + 86400}`).catch(() => ({ items: [] })),
        ]);
        animeHome = { watching: list.entries.filter(e => ['CURRENT', 'REPEATING'].includes(e.status)).sort((a, b) => b.updatedAt - a.updatedAt),
          airing: cal.items.filter(i => i.kind === 'anime') };
      }
      if (!dash.isConnected || dash.querySelector('.om-anime-home') || location.hash === '#manga') return;
      const { watching, airing } = animeHome;
      if (!watching.length && !airing.length) return;
      const card = (href, cover, label, title, line, pct, meta) => `<a class="continue-card" href="${esc(href)}" data-om-go><div class="cover cover-manga">${cover ? `<img alt="" loading="lazy" src="${esc(cover)}">` : ''}</div>
        <div class="continue-copy"><span class="muted-label">${esc(label)}</span><h3>${esc(title)}</h3><p>${esc(line)}</p>${pct != null ? `<div class="mini-progress"><span style="width:${pct}%"></span></div>` : ''}<div class="continue-meta"><span>${esc(meta)}</span></div></div></a>`;
      const box = document.createElement('div');
      box.className = 'om-anime-home';
      // Next episodes of what you're watching now sit in Up next (upnext.js); this keeps what's airing today.
      if (!airing.length) return;
      box.innerHTML = (airing.length ? `<section style="margin-bottom:28px"><div class="section-heading"><div><span class="eyebrow">ANIME</span><h2>Airing in the next 24 hours</h2></div><a class="text-link" href="/#/calendar" data-om-go>This week</a></div>
          <div class="continue-grid">${airing.slice(0, 4).map(i => card(`/#/anime/${i.mediaId}`, i.coverUrl, i.watching ? 'watching' : 'on your list', i.title, `Episode ${i.episode}${i.total ? ' of ' + i.total : ''}`,
            null, new Date(i.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }))).join('')}</div></section>` : '');
      box.addEventListener('click', e => { const a = e.target.closest('[data-om-go]'); if (!a || e.ctrlKey || e.metaKey) return; e.preventDefault(); go(a.getAttribute('href')); });
      const after = [...dash.children].find(el => el.querySelector?.('.continue-grid') && !el.classList.contains('om-home-extra')) || dash.querySelector('.om-hero') || dash.querySelector('.home-search-container');
      after?.after(box);
    } finally { buildingAnime = false; }
  });

  // ---------- Title page: AniList banner, progress, continue button ----------
  V().onPage(l => l.pathname.startsWith('/title/'), async main => {
    const hero = main?.querySelector('.title-hero');
    if (!hero || once.has(hero)) return;
    once.add(hero);
    const titleId = titleIdFrom(location.pathname);
    let info;
    try { info = await api(`/api/anilist/title-info?titleId=${encodeURIComponent(titleId)}`); } catch { return; }
    if (!info.linked || !hero.isConnected) return;
    const backdrop = hero.querySelector('.title-backdrop');
    if (info.bannerImage && backdrop) { backdrop.src = info.bannerImage; backdrop.style.objectFit = 'cover'; }
    const entry = info.mediaListEntry;
    const statusName = { CURRENT: 'Reading', PLANNING: 'Plan to read', COMPLETED: 'Completed', PAUSED: 'On hold', DROPPED: 'Dropped', REPEATING: 'Rereading' };
    hero.querySelector('.title-kicker')?.insertAdjacentHTML('beforeend', `<a class="om-al-chip" href="${esc(info.siteUrl)}" target="_blank" rel="noopener">AniList${entry ? ` · ${statusName[entry.status] || entry.status}${entry.progress ? ` · ch ${entry.progress}` : ''}` : ' · not on your list'}</a>`);
    // Offer to continue from AniList when it's further ahead than OmniReader.
    if (!entry?.progress) return;
    const primary = hero.querySelector('.title-actions a.button-primary');
    const here = Number((primary?.textContent || '').match(/(\d+(?:\.\d+)?)/)?.[1] || 0);
    if (here > entry.progress) return;
    let detail;
    try { detail = await api(`/api/titles/${encodeURIComponent(titleId)}`); } catch { return; }
    const next = entry.progress + 1;
    const chapter = (detail.chapters || []).filter(c => c.readable !== false && Number(c.number) === next).sort((a, b) => (a.language === 'en' ? -1 : 0) - (b.language === 'en' ? -1 : 0))[0];
    if (!chapter || !hero.isConnected || hero.querySelector('.om-al-continue')) return;
    const a = document.createElement('a');
    a.className = 'button button-primary om-al-continue';
    a.href = `/read/${encodeURIComponent(titleId)}/${encodeURIComponent(chapter.id)}`;
    a.textContent = `▶ Continue at chapter ${next}`;
    a.title = `You're on chapter ${entry.progress} on AniList`;
    a.addEventListener('click', e => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); go(a.getAttribute('href')); });
    hero.querySelector('.title-actions')?.prepend(a);
    if (primary && /start reading/i.test(primary.textContent)) primary.classList.replace('button-primary', 'button-outline');
  });

  // ---------- New-chapter badges + "new chapters first" ----------
  let unread = new Map(), unreadAt = 0, latest = new Map();
  async function loadUnread() {
    if (Date.now() - unreadAt < 60_000) return;
    unreadAt = Date.now();
    try {
      const { items } = await api('/api/updates?limit=300');
      unread = new Map(); latest = new Map();
      for (const i of items) {
        if (!latest.has(i.titleId)) latest.set(i.titleId, i.foundAt);
        if (!i.read) unread.set(i.titleId, (unread.get(i.titleId) || 0) + 1);
      }
    } catch { /* ignore */ }
  }
  window.addEventListener('omnireader:updates', () => { unreadAt = 0; });
  const SORT = 'omnireader:library-new-first';
  V().onPage(l => ['/', '/library'].includes(l.pathname), async main => {
    await loadUnread();
    for (const card of main?.querySelectorAll('a.book-card[href^="/title/"]') || []) {
      const n = unread.get(titleIdFrom(card.getAttribute('href')));
      const wrap = card.querySelector('.book-cover-wrap') || card;
      const badge = wrap.querySelector('.om-new');
      if (!n) { badge?.remove(); continue; }
      if (badge) { if (badge.textContent !== `${n} new`) badge.textContent = `${n} new`; continue; }
      wrap.insertAdjacentHTML('beforeend', `<span class="om-new">${n} new</span>`);
    }
    if (location.pathname !== '/library') return;
    const toolbar = main?.querySelector('.library-toolbar');
    if (toolbar && !toolbar.querySelector('.om-sortnew')) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'om-sortnew'; b.textContent = '✦ New chapters first';
      b.addEventListener('click', () => { try { localStorage.setItem(SORT, localStorage.getItem(SORT) === 'on' ? 'off' : 'on'); } catch { /* */ } runSort(); });
      toolbar.append(b);
    }
    runSort();
    function runSort() {
      let on = false; try { on = localStorage.getItem(SORT) === 'on'; } catch { /* */ }
      main.querySelector('.om-sortnew')?.classList.toggle('on', on);
      const cards = [...(main.querySelectorAll('.book-grid > a.book-card, .book-grid > * a.book-card') || [])];
      const ranked = on ? cards.map(c => [c, latest.get(titleIdFrom(c.getAttribute('href'))) || '']).sort((a, b) => b[1].localeCompare(a[1])) : [];
      for (const c of cards) { const box = c.parentElement?.classList.contains('book-grid') ? c : c.parentElement; box.style.order = ''; }
      ranked.forEach(([c, at], i) => { const box = c.parentElement?.classList.contains('book-grid') ? c : c.parentElement; if (at) box.style.order = String(i - 1000); });
    }
  });

  // ---------- End of chapter ----------
  const AUTO = 'omnireader:auto-next';
  V().onPage(l => l.pathname.startsWith('/read/'), async main => {
    const end = document.querySelector('.reader-chapter-end');
    if (!end || once.has(end)) return;
    once.add(end);
    const next = end.querySelector('button.reader-primary');
    const box = document.createElement('div');
    box.className = 'om-end';
    end.append(box);
    if (next) {
      let auto = true; try { auto = localStorage.getItem(AUTO) !== 'off'; } catch { /* */ }
      let timer = null, left = 0;
      const stop = () => { clearInterval(timer); timer = null; box.innerHTML = `<button type="button" data-auto>${auto ? 'Auto-next on' : 'Auto-next off'}</button>`; };
      const startCount = () => {
        if (timer || !auto) return;
        left = 8;
        box.innerHTML = `Next chapter in <span class="ring">${left}</span>s <button type="button" data-cancel>Cancel</button>`;
        timer = setInterval(() => {
          if (!end.isConnected) { clearInterval(timer); return; }
          left--; const r = box.querySelector('.ring'); if (r) r.textContent = left;
          if (left <= 0) { clearInterval(timer); timer = null; next.click(); }
        }, 1000);
      };
      box.addEventListener('click', e => {
        if (e.target.closest('[data-cancel]')) { stop(); }
        if (e.target.closest('[data-auto]')) { auto = !auto; try { localStorage.setItem(AUTO, auto ? 'on' : 'off'); } catch { /* */ } stop(); }
      });
      stop();
      // Count down once the end of the chapter has been on screen for a moment.
      let seen = 0;
      const io = new IntersectionObserver(entries => {
        if (entries[0].isIntersecting) seen = setTimeout(startCount, 1200);
        else { clearTimeout(seen); if (timer) stop(); }
      }, { threshold: 0.6 });
      io.observe(end);
    } else {
      const titleId = titleIdFrom(location.pathname);
      try {
        const c = await api(`/api/updates/cadence?titleId=${encodeURIComponent(titleId)}`);
        const when = c.expected && new Date(c.expected);
        box.innerHTML = c.known && when
          ? `You're up to date. ${c.lastNumber != null ? `Chapter ${c.lastNumber + 1}` : 'The next chapter'} usually comes ${c.gapDays <= 8 ? 'weekly' : `every ${Math.round(c.gapDays)} days`}, so expect it around <b>${when.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}</b>. It'll show in Updates.`
          : "You're up to date. New chapters will show in Updates.";
      } catch { box.textContent = "You're up to date. New chapters will show in Updates."; }
    }
  });

  // ---------- Settings: accent colour ----------
  // ---------- Settings: moving Sekai to an always-on server, and the server's own settings ----------
  let mode = null;
  const sekaiMode = async () => mode || (mode = await api('/api/sekai/mode').catch(() => ({ server: false })));
  V().onPage(l => l.pathname === '/settings', async main => {
    const cards = main?.querySelectorAll('.settings-card');
    if (!cards?.length || main.querySelector('.om-srv')) return;
    const m = await sekaiMode();
    if (!main.isConnected || main.querySelector('.om-srv')) return;
    const box = document.createElement('section');
    box.className = 'settings-card om-srv';
    if (m.server) {
      // Phone Access is for a PC on a home network; a server is reached through Tailscale instead.
      for (const c of main.querySelectorAll('.settings-card')) if (/phone access/i.test(c.querySelector('h2')?.textContent || '')) c.hidden = true;
      box.innerHTML = `<h2>This server</h2><p class="settings-description">Sekai is running on your server, so your PC can stay off. Discord status needs the Discord app on the same machine, so it only works when Sekai runs on your PC; Discord channel alerts still work.</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:12px"><label class="button button-outline" style="cursor:pointer">Import from your PC…<input type="file" accept=".zip" hidden data-file></label>
        <form method="post" action="/sekai-logout" style="margin:0"><button class="button button-outline" type="submit">Sign out</button></form><span class="settings-description" data-msg></span></div>
        <h3 style="margin:22px 0 4px;font-size:15px">Updates</h3><p class="settings-description" data-ver>Sekai checks GitHub for updates every night at 04:20.</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px"><button class="button button-outline" type="button" data-check>Check for updates</button><button class="button" type="button" data-update hidden>Update now</button><span class="settings-description" data-umsg></span></div>
        <ul class="settings-description" data-changes style="margin:10px 0 0;padding-left:18px" hidden></ul>`;
      const msg = box.querySelector('[data-msg]');
      const umsg = box.querySelector('[data-umsg]'), upBtn = box.querySelector('[data-update]'), checkBtn = box.querySelector('[data-check]'), list = box.querySelector('[data-changes]');
      const ago = iso => { const d = Math.round((Date.now() - new Date(iso)) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };
      if (m.friend) { checkBtn.parentElement.remove(); list.remove(); box.querySelector('[data-ver]').textContent = 'Updates are installed by whoever runs this server, usually overnight.'; }
      else fetch('/api/sekai/version').then(r => r.json()).then(v => { if (v.current) box.querySelector('[data-ver]').textContent = `Version ${v.current}, from ${ago(v.date)}. Sekai also checks for updates every night at 04:20.`; }).catch(() => {});
      const post = async url => { const r = await fetch(url, { method: 'POST', headers: { 'X-OmniReader': '1' }, credentials: 'same-origin' }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error?.message || 'Something went wrong.'); return j; };
      checkBtn.addEventListener('click', async () => {
        checkBtn.disabled = true; umsg.textContent = 'Checking…'; list.hidden = true; upBtn.hidden = true;
        try {
          const s = await post('/api/sekai/update/check');
          if (s.upToDate) umsg.textContent = 'You have the latest version.';
          else {
            umsg.textContent = `${s.behind} update${s.behind === 1 ? '' : 's'} available.`;
            list.innerHTML = s.changes.map(c => `<li>${V().esc(c)}</li>`).join(''); list.hidden = false; upBtn.hidden = false;
          }
        } catch (error) { umsg.textContent = error.message; }
        checkBtn.disabled = false;
      });
      upBtn.addEventListener('click', async () => {
        upBtn.disabled = checkBtn.disabled = true; umsg.textContent = 'Updating… this can take a minute.';
        try {
          const s = await post('/api/sekai/update');
          if (!s.restarting) { umsg.textContent = 'You have the latest version.'; upBtn.hidden = true; upBtn.disabled = checkBtn.disabled = false; return; }
          umsg.textContent = 'Updated. Restarting Sekai…';
          await new Promise(res => setTimeout(res, 3000));
          for (let i = 0; i < 60; i++) { if (await fetch('/api/health').then(x => x.ok).catch(() => false)) { location.reload(); return; } await new Promise(res => setTimeout(res, 2000)); }
          umsg.textContent = 'Sekai is taking a while to restart. Reload the page in a minute.';
        } catch (error) { umsg.textContent = error.message; upBtn.disabled = checkBtn.disabled = false; }
      });
      box.querySelector('[data-file]').addEventListener('change', async e => {
        const file = e.target.files[0]; if (!file) return;
        if (!confirm('Replace everything on this server with the library from your PC?')) return;
        msg.textContent = 'Uploading…';
        const form = new FormData(); form.append('file', file);
        try {
          const r = await fetch('/api/sekai/import', { method: 'POST', body: form, headers: { 'X-OmniReader': '1' }, credentials: 'same-origin' });
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error?.message || 'Upload failed.');
          msg.textContent = 'Imported. Restarting Sekai…';
          for (let i = 0; i < 60; i++) { await new Promise(res => setTimeout(res, 2000)); if (await fetch('/api/health').then(x => x.ok).catch(() => false)) { location.href = '/'; return; } }
          msg.textContent = 'Sekai is taking a while to restart. Reload the page in a minute.';
        } catch (error) { msg.textContent = error.message; }
      });
    } else {
      box.innerHTML = `<h2>Move to a server</h2><p class="settings-description">Run Sekai on an always-on server so you can use it on your phone with this PC off. This saves your library, progress, history, stats, sources and connections (AniList, Steam, Trakt) into one file to import on the server. Keep the file private: it holds your sign-ins.</p>
        <a class="button button-outline" href="/api/sekai/export" download style="margin-top:12px;display:inline-flex">Save my Sekai for a server</a>`;
    }
    const all = main.querySelectorAll('.settings-card:not(.om-srv)');
    all[all.length - 1]?.after(box);
  });

  // ---------- Settings: Phone Access over Tailscale (works when the home network won't, and away from home) ----------
  let tsBusy = false;
  V().onPage(l => l.pathname === '/settings', async main => {
    const card = [...(main?.querySelectorAll('.settings-card') || [])].find(c => /phone access/i.test(c.querySelector('h2')?.textContent || ''));
    if (!card || card.querySelector('.om-ts') || tsBusy) return;
    tsBusy = true;
    try {
      const st = await api('/api/phone-access').catch(() => null);
      if (!st || !card.isConnected || card.querySelector('.om-ts')) return;
      const box = document.createElement('div');
      box.className = 'om-ts';
      box.style.cssText = 'margin-top:16px;padding-top:14px;border-top:1px solid var(--border-subtle);font-size:13px';
      const ts = st.tailscale || [];
      box.innerHTML = ts.length
        ? `<b>Tailscale</b> <span class="settings-description">Works at home and away, as long as Tailscale is on on both devices.</span>
           <div style="display:flex;gap:16px;align-items:center;margin-top:10px;flex-wrap:wrap"><img src="${esc(ts[0].qr)}" alt="QR code for Tailscale" width="140" height="140" style="border-radius:8px;background:#fff">
           <div><code>${esc(ts[0].url)}</code><br><button type="button" class="button button-outline" data-copy style="margin-top:8px">Copy link</button></div></div>`
        : `<details><summary style="cursor:pointer"><b>Can't connect on your home network?</b> Use Tailscale instead</summary>
           <ol class="settings-description" style="line-height:1.8;margin-top:8px"><li>Install <b>Tailscale</b> on this PC (tailscale.com/download) and on your phone (App Store), and sign in with the same account on both.</li>
           <li>Keep Local Access on above. Within a minute, a Tailscale QR code appears here.</li>
           <li>Scan it with your phone while Tailscale is on. It works away from home too.</li></ol></details>`;
      box.querySelector('[data-copy]')?.addEventListener('click', e => { navigator.clipboard?.writeText(ts[0].url); e.target.textContent = 'Copied'; });
      card.append(box);
    } finally { tsBusy = false; }
  });

  V().onPage(l => l.pathname === '/settings', main => {
    const grid = main?.querySelector('.theme-grid');
    if (!grid || grid.parentElement.querySelector('.om-accent')) return;
    let current = ''; try { current = localStorage.getItem(ACCENT) || ''; } catch { /* */ }
    grid.insertAdjacentHTML('afterend', `<div class="om-accent"><b>Accent colour</b> <span class="settings-description">Buttons, highlights and progress bars. Saved on this device.</span>
      <div class="sw">${SWATCHES.map(c => `<button type="button" data-c="${c}" title="${c || 'Theme default'}" class="${c === current ? 'on' : ''}" style="background:${c || 'conic-gradient(#3db4f2,#e6a66b,#f06292,#3db4f2)'}"></button>`).join('')}
      <input type="color" value="${/^#[0-9a-f]{6}$/i.test(current) ? current : '#3db4f2'}" title="Pick any colour"></div></div>`);
    const box = grid.parentElement.querySelector('.om-accent');
    const set = c => { try { c ? localStorage.setItem(ACCENT, c) : localStorage.removeItem(ACCENT); } catch { /* */ } applyAccent();
      for (const b of box.querySelectorAll('[data-c]')) b.classList.toggle('on', b.dataset.c === c); };
    box.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) set(b.dataset.c); });
    box.querySelector('input[type=color]').addEventListener('input', e => set(e.target.value));

    // Covers per row
    let cols = 0; try { cols = Number(localStorage.getItem(COLS)) || 0; } catch { /* */ }
    box.insertAdjacentHTML('afterend', `<div class="om-cols"><b>Covers per row</b> <span class="settings-description">On Anime, My library, My books, My shows, search and browse pages. Saved on this device.</span>
      <div class="row"><input type="range" min="3" max="20" step="1" value="${cols >= 4 ? cols : 3}" aria-label="Covers per row"><output></output>
      <button type="button" class="text-link" data-auto>Automatic</button></div></div>`);
    const cbox = box.nextElementSibling, range = cbox.querySelector('input'), out = cbox.querySelector('output');
    const show = () => { const n = Number(range.value); out.textContent = n >= 4 ? `${n} a row` : 'Automatic'; };
    const save = () => { const n = Number(range.value) >= 4 ? Number(range.value) : 0; try { n ? localStorage.setItem(COLS, String(n)) : localStorage.removeItem(COLS); } catch { /* */ } applyCols(); show(); };
    range.addEventListener('input', save);
    cbox.querySelector('[data-auto]').addEventListener('click', () => { range.value = '3'; save(); });
    show();
  });

  // ---------- AniList cards (Discover + search) ----------
  const statusName = { CURRENT: 'Reading', PLANNING: 'Planned', COMPLETED: 'Completed', PAUSED: 'On hold', DROPPED: 'Dropped', REPEATING: 'Rereading' };
  const kind = m => m.format === 'NOVEL' ? 'Light novel' : m.countryOfOrigin === 'KR' ? 'Manhwa' : m.countryOfOrigin === 'CN' ? 'Manhua' : 'Manga';
  const alCard = m => {
    const name = m.title.english || m.title.userPreferred || m.title.romaji;
    const entry = m.mediaListEntry;
    return `<div class="om-rc"><a href="/open/anilist/${m.id}?q=${encodeURIComponent(name)}${m.format === 'NOVEL' ? '&format=novel' : ''}" data-open="${m.id}" style="color:inherit;text-decoration:none">
      <span class="cv"><img src="${esc(m.coverImage?.large || '')}" alt="" loading="lazy"></span><h3>${esc(name)}</h3>
      <p>${kind(m)}${m.averageScore ? ` · ${m.averageScore}%` : ''}</p></a>
      ${entry ? `<p class="om-al-tag">On your list: ${statusName[entry.status] || entry.status}</p>` : `<button class="plan" type="button" data-plan="${m.id}">+ Plan to read</button>`}</div>`;
  };
  function wireAl(root, media) {
    root.addEventListener('click', async e => {
      const plan = e.target.closest('[data-plan]');
      if (plan) {
        e.preventDefault(); plan.disabled = true; plan.textContent = 'Adding…';
        try {
          await api('/api/anilist/plan', { method: 'POST', body: { mediaId: Number(plan.dataset.plan) } });
          plan.outerHTML = '<p class="om-al-tag">Added to Plan to read ✓</p>';
          api('/api/anilist-library/run', { method: 'POST' }).catch(() => {});
        } catch (error) { plan.textContent = error.message.slice(0, 40); }
        return;
      }
      const a = e.target.closest('a[data-open]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      const m = media.find(x => String(x.id) === a.dataset.open);
      if (m) await api('/api/anilist/hint', { method: 'POST', body: { mediaId: m.id, names: [m.title.english, m.title.userPreferred, m.title.romaji, ...(m.synonyms || [])].filter(Boolean).slice(0, 12) } }).catch(() => {});
      go(a.getAttribute('href'));
    });
  }

  // "Because you read X" on Discover
  let recs = null;
  V().onPage(l => l.pathname === '/discover' && !new URLSearchParams(l.search).get('q') && !new URLSearchParams(l.search).get('view'), async main => {
    const page = main?.querySelector('.page-enter');
    const first = page?.querySelector('.discovery-shelf');
    if (!first || page.querySelector('.om-recs') || once.has(page)) return;
    once.add(page);
    try { recs = recs || (await api('/api/anilist/recommendations')).shelves; } catch { return; }
    if (!recs.length || !page.isConnected) return;
    first.insertAdjacentHTML('beforebegin', recs.map((s, i) => `<section class="om-recs" data-i="${i}"><div class="section-heading"><div><span class="eyebrow">FROM ANILIST</span>
      <h2>Because you read ${esc(s.because.title)}</h2></div></div><div class="row">${s.items.map(alCard).join('')}</div></section>`).join(''));
    for (const sec of page.querySelectorAll('.om-recs')) wireAl(sec, recs[Number(sec.dataset.i)].items);
  });

  // AniList matches in search results
  V().onPage(l => l.pathname === '/discover' && !!new URLSearchParams(l.search).get('q'), async main => {
    const q = new URLSearchParams(location.search).get('q');
    const heading = main?.querySelector('.results-heading');
    if (!heading) return;
    const old = main.querySelector('.om-alsearch');
    if (old?.dataset.q === q) return;
    old?.remove();
    const box = document.createElement('section');
    box.className = 'om-alsearch'; box.dataset.q = q;
    heading.before(box);
    let results;
    try { results = (await api(`/api/anilist/search-manga?q=${encodeURIComponent(q)}`)).results; } catch { box.remove(); return; }
    if (!results.length || !box.isConnected) { box.remove(); return; }
    box.innerHTML = `<div class="section-heading"><div><span class="eyebrow">ON ANILIST</span><h2>Best matches</h2></div></div><div class="row">${results.map(alCard).join('')}</div>`;
    wireAl(box, results);
  });
})();
