// Jacks-Omnireader: the Anime tab.
// Browse and search with AniList data, see where each show streams officially
// (Netflix, Crunchyroll, YouTube…), play free full episodes from official YouTube
// channels, and track episodes per profile, synced to AniList when connected.
(() => {
  const STORE = 'omnireader:anime';
  const SERVICES = ['Netflix', 'Crunchyroll', 'YouTube', 'Disney Plus', 'Amazon Prime Video', 'HIDIVE', 'Hulu', 'Max', 'Apple TV', 'ADN', 'Bilibili TV', 'Muse Asia', 'Ani-One Asia'];
  const STATUSES = [['CURRENT', 'Watching'], ['PLANNING', 'Plan to watch'], ['COMPLETED', 'Completed'], ['PAUSED', 'Paused'], ['DROPPED', 'Dropped'], ['REPEATING', 'Rewatching']];
  const statusName = Object.fromEntries(STATUSES);
  const SHELVES = [['season', 'Airing this season'], ['trending', 'Trending now'], ['popular', 'All-time popular'], ['top', 'Top rated'], ['upcoming', 'Coming next season']];
  const shelfName = Object.fromEntries(SHELVES);

  const load = () => { try { return { services: ['Netflix', 'YouTube'], ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { return { services: ['Netflix', 'YouTube'] }; } };
  const save = value => { try { localStorage.setItem(STORE, JSON.stringify(value)); } catch { /* storage unavailable */ } };
  let prefs = load();
  const api = (...args) => window.omViews.api(...args);
  const esc = value => window.omViews.esc(value);
  const go = path => window.omViews.go(path);

  const css = document.createElement('style');
  css.textContent = `
    .om-an .bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:22px}
    .om-an .om-q{flex:1;min-width:220px;display:flex;flex-direction:row;align-items:center;gap:8px;padding:0 14px;border:1px solid var(--border);border-radius:999px;background:var(--surface);height:44px;box-sizing:border-box}
    .om-an .om-q svg{flex:none;color:var(--muted)}.om-an .om-q input{flex:1;min-width:0;height:100%;border:0!important;background:none!important;box-shadow:none!important;color:var(--text);font:inherit;font-size:14px;padding:0!important;margin:0;outline:none;text-align:left}
    .om-an .pills{display:inline-flex;gap:4px;padding:4px;border:1px solid var(--border);border-radius:999px;background:var(--surface)}
    .om-an .pills a,.om-an .pills button{border:0;background:none;padding:7px 14px;border-radius:999px;color:var(--muted);font:inherit;font-size:13px;font-weight:600;text-decoration:none;cursor:pointer}
    .om-an .pills .on{background:var(--accent-soft);color:var(--accent)}
    .om-an .btn{display:inline-flex;align-items:center;gap:6px;padding:9px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);font:inherit;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none}
    .om-an .btn:hover{border-color:var(--accent)}
    .om-an .btn.primary{background:var(--accent);border-color:var(--accent);color:#0b0c0e}
    .om-an .btn:disabled{opacity:.5;cursor:default}
    .om-an section{margin:0 0 30px}
    .om-an .head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:12px}
    .om-an h2{font-size:18px;margin:0}
    .om-an .more{color:var(--accent);font-size:13px;text-decoration:none}
    .om-an .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:18px 14px}
    .om-an .shelf .grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));grid-auto-rows:auto;max-height:none}
    .om-an .card{display:block;color:inherit;text-decoration:none;min-width:0}
    .om-an .card .cv{display:block;position:relative;aspect-ratio:2/3;border-radius:9px;overflow:hidden;background:var(--surface-raised);border:1px solid var(--border-subtle)}
    .om-an .card img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .25s}
    .om-an .card:hover img{transform:scale(1.04)}
    .om-an .card .chip{position:absolute;left:7px;top:7px;white-space:nowrap;padding:2px 7px;border-radius:5px;background:#000b;color:#fff;font-size:10px;font-weight:700;letter-spacing:.03em}
    .om-an .card .prog{position:absolute;left:0;right:0;bottom:0;height:4px;background:#0008}
    .om-an .card .prog i{display:block;height:100%;background:var(--accent)}
    .om-an .card .air{position:absolute;right:7px;bottom:10px;white-space:nowrap;padding:2px 7px;border-radius:5px;background:var(--accent);color:#0b0c0e;font-size:10px;font-weight:700}
    .om-an .card h3{font-size:13px;margin:8px 0 2px;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    .om-an .card p{margin:0;color:var(--muted);font-size:12px}
    .om-an .empty,.om-an .note{color:var(--muted);font-size:13px}
    .om-an .err{color:var(--danger);font-size:13px}
    .om-an .hero{position:relative;margin:-28px -34px 0;padding:150px 34px 0;background:var(--surface) center/cover no-repeat}
    .om-an .hero::before{content:"";position:absolute;inset:0;background:linear-gradient(to bottom,#11121466,var(--bg) 92%)}
    .om-an .top{position:relative;display:flex;gap:24px;align-items:flex-end;margin-bottom:22px}
    .om-an .top .poster{width:190px;flex:none;aspect-ratio:2/3;border-radius:10px;object-fit:cover;box-shadow:0 10px 30px #0008;background:var(--surface-raised)}
    .om-an .top h1{font-size:30px;margin:0 0 6px}
    .om-an .top .alt{color:var(--muted);font-size:13px;margin-bottom:10px}
    .om-an .meta{display:flex;flex-wrap:wrap;gap:6px 14px;color:var(--muted);font-size:13px;margin-bottom:10px}
    .om-an .genres{display:flex;flex-wrap:wrap;gap:6px}
    .om-an .genres span{padding:3px 10px;border-radius:99px;background:var(--surface-raised);font-size:12px;color:var(--muted)}
    .om-an .cols{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:24px;align-items:start}
    .om-an .panel{padding:16px;border:1px solid var(--border);border-radius:10px;background:var(--surface);margin-bottom:16px}
    .om-an .panel h3{font-size:14px;margin:0 0 12px}
    .om-an .panel select{width:100%;padding:9px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-raised);color:var(--text);font:inherit;margin-bottom:12px}
    .om-an .stepper{display:flex;align-items:center;gap:8px;margin-bottom:12px}
    .om-an .stepper button{width:36px;height:36px;border-radius:8px;border:1px solid var(--border);background:var(--surface-raised);color:var(--text);font-size:18px;cursor:pointer}
    .om-an .stepper input{width:64px;text-align:center;padding:8px;border-radius:8px;border:1px solid var(--border);background:var(--surface-raised);color:var(--text);font:inherit}
    .om-an .stepper span{color:var(--muted);font-size:13px}
    .om-an .sync{font-size:12px;color:var(--muted);margin-top:8px;min-height:16px}
    .om-an .watch{display:flex;flex-direction:column;gap:8px}
    .om-an .watch a{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);text-decoration:none;font-size:13px;font-weight:600}
    .om-an .watch a:hover{border-color:var(--accent)}
    .om-an .watch a .dot{width:10px;height:10px;border-radius:50%;flex:none}
    .om-an .watch a img{width:18px;height:18px;border-radius:4px;flex:none}
    .om-an .watch a .have{margin-left:auto;color:var(--green);font-size:11px;font-weight:700}
    .om-an .watch a.mine{border-color:color-mix(in srgb,var(--green) 50%,var(--border))}
    .om-an .desc{color:var(--muted);font-size:14px;line-height:1.65;white-space:pre-line;margin:0 0 26px}
    .om-an .player{position:relative;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#000;margin-bottom:12px}
    .om-an .player iframe,.om-an .player>div{position:absolute;inset:0;width:100%;height:100%;border:0}
    .om-an .yt{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}
    .om-an .yt button{display:flex;gap:10px;align-items:center;text-align:left;padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font:inherit;font-size:12px;cursor:pointer}
    .om-an .yt button:hover,.om-an .yt button.on{border-color:var(--accent)}
    .om-an .yt img{width:96px;aspect-ratio:16/9;object-fit:cover;border-radius:5px;flex:none;background:var(--surface-raised)}
    .om-an .yt small{display:block;color:var(--muted);margin-top:3px}
    .om-an .eps{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}
    .om-an .ep{position:relative;border:1px solid var(--border);border-radius:9px;overflow:hidden;background:var(--surface)}
    .om-an .ep a{color:inherit;text-decoration:none;display:block}
    .om-an .ep img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:var(--surface-raised)}
    .om-an .ep p{margin:0;padding:8px 10px 10px;font-size:12px;line-height:1.35}
    .om-an .ep.seen img{opacity:.45}
    .om-an .ep .tick{position:absolute;right:6px;top:6px;width:28px;height:28px;border-radius:50%;border:0;background:#000a;color:#fff;cursor:pointer;font-size:14px}
    .om-an .ep.seen .tick{background:var(--green);color:#0b0c0e}
    .om-an [data-handoff]{border-color:var(--accent)}
    .om-an [data-handoff] .hand{display:flex;gap:12px;align-items:center;color:inherit;text-decoration:none}
    .om-an [data-handoff] img{width:56px;height:80px;border-radius:6px;object-fit:cover;flex:none}
    .om-an .services{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 4px}
    .om-an .services label{display:flex;gap:6px;align-items:center;padding:6px 10px;border:1px solid var(--border);border-radius:99px;font-size:12px;cursor:pointer}
    .om-an .services input{width:14px;height:14px;margin:0}
    .om-an details.svc{margin:-8px 0 22px}
    .om-an details.svc summary{cursor:pointer;color:var(--muted);font-size:13px}
    @media(max-width:980px){.om-an .cols{grid-template-columns:1fr}.om-an .cols>aside{order:-1}}
    @media(max-width:640px){.om-an .top{flex-direction:column;align-items:flex-start}.om-an .top .poster{width:130px}.om-an .hero{margin:-18px -16px 0;padding:90px 16px 0}}
  `;
  document.head.appendChild(css);

  const titleOf = m => m.title?.english || m.title?.userPreferred || m.title?.romaji || 'Untitled';
  const FORMAT = { TV: 'TV', TV_SHORT: 'TV short', MOVIE: 'Movie', SPECIAL: 'Special', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Music' };
  const countdown = seconds => {
    const d = Math.floor(seconds / 86400), h = Math.floor(seconds % 86400 / 3600), m = Math.floor(seconds % 3600 / 60);
    return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
  };
  const episodeOf = text => { const m = String(text || '').match(/\b(?:episode|ep\.?|第)\s*(\d{1,4})/i); return m ? Number(m[1]) : undefined; };
  const cleanDesc = html => {
    const div = document.createElement('div');
    div.innerHTML = String(html || '').replace(/<br\s*\/?>/gi, '\n');
    return div.textContent.replace(/\n{3,}/g, '\n\n').trim();
  };

  // ---------- list + AniList sync ----------
  let list = null, anilist = null, imported = false;
  async function getList(force = false) {
    if (!list || force) list = new Map((await api('/api/anime/list')).entries.map(e => [e.mediaId, e]));
    return list;
  }
  async function anilistOn() {
    if (anilist === null) anilist = await api('/api/anilist/status').then(s => !!s.connected).catch(() => false);
    return anilist;
  }
  async function importAniList() {
    if (imported || !(await anilistOn())) return 0;
    imported = true;
    const { entries } = await api('/api/anilist/anime-list');
    const { changed } = await api('/api/anime/list/import', { method: 'POST', body: { entries, offset: -new Date().getTimezoneOffset() } });
    if (changed) await getList(true);
    return changed;
  }
  async function saveEntry(media, status, progress, note) {
    const info = { title: titleOf(media), coverUrl: media.coverImage?.large, episodes: media.episodes ?? null, duration: media.duration ?? null, format: media.format ?? null };
    if (media.episodes && progress >= media.episodes && status !== 'REPEATING') status = 'COMPLETED';
    else if (progress > 0 && status === 'PLANNING') status = 'CURRENT';
    const { entry } = await api(`/api/anime/list/${media.id}`, { method: 'PUT', body: { status, progress, media: info, day: window.omViews.today() } });
    (await getList()).set(media.id, entry);
    if (await anilistOn()) {
      note?.('Saving to AniList…');
      api('/api/anilist/anime-entry', { method: 'PUT', body: { mediaId: media.id, status: entry.status, progress: entry.progress } })
        .then(() => note?.('Saved here and on AniList ✓'))
        .catch(error => note?.(`Saved here. AniList: ${error.message}`));
    } else note?.('Saved ✓');
    return entry;
  }
  async function removeEntry(media, note) {
    await api(`/api/anime/list/${media.id}?day=${window.omViews.today()}`, { method: 'DELETE' });
    (await getList()).delete(media.id);
    if (await anilistOn()) api(`/api/anilist/anime-entry/${media.id}`, { method: 'DELETE' }).then(() => note?.('Removed here and on AniList')).catch(e => note?.('Removed here. AniList: ' + e.message));
    else note?.('Removed from your list');
  }

  // ---------- shared pieces ----------
  function card(m, entry) {
    const total = m.episodes || entry?.episodes;
    const prog = entry && entry.progress ? `<span class="prog"><i style="width:${total ? Math.min(100, entry.progress / total * 100) : 100}%"></i></span>` : '';
    const air = m.nextAiringEpisode ? `<span class="air">Ep ${m.nextAiringEpisode.episode} · ${countdown(m.nextAiringEpisode.timeUntilAiring)}</span>` : '';
    const bits = entry ? [`${statusName[entry.status] || ''}`, `${entry.progress}${total ? '/' + total : ''} eps`]
      : [m.seasonYear, total ? `${total} eps` : m.status === 'RELEASING' ? 'Airing' : '', m.averageScore ? `${m.averageScore}%` : ''];
    return `<a class="card" href="/#/anime/${m.id}" data-go><span class="cv"><img src="${esc(m.coverImage?.large || entry?.coverUrl || '')}" alt="" loading="lazy">
      ${m.format ? `<span class="chip">${esc(FORMAT[m.format] || m.format)}</span>` : ''}${air}${prog}</span>
      <h3>${esc(m.title ? titleOf(m) : entry?.title)}</h3><p>${esc(bits.filter(Boolean).join(' · '))}</p></a>`;
  }
  const entryCard = e => card({ id: e.mediaId, title: null, coverImage: { large: e.coverUrl }, episodes: e.episodes, format: e.format }, e);
  function wire(root) {
    root.addEventListener('click', e => {
      const a = e.target.closest('a[data-go]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault(); go(a.getAttribute('href'));
    });
  }
  function header(root, path, params, onSearch) {
    const q = params.get('q') || '';
    root.insertAdjacentHTML('beforeend', `<div class="om-switch"><a href="/" data-go>Everything</a><a href="/#manga" data-go>Manga &amp; novels</a><a class="on" href="/#/anime" data-go>Anime</a></div><span class="eyebrow">WATCH</span><h1>Anime</h1>
      <div class="bar"><div class="om-q"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input type="search" placeholder="Search anime…" value="${esc(q)}" aria-label="Search anime"></div>
        <div class="pills"><a href="/#/anime" data-go class="${!path && !q ? 'on' : ''}">Discover</a><a href="/#/shows" data-go>My shows</a></div></div>
      <details class="svc"><summary>My streaming services: ${esc(prefs.services.join(', ') || 'none')}</summary>
        <div class="services">${SERVICES.map(s => `<label><input type="checkbox" value="${esc(s)}" ${prefs.services.includes(s) ? 'checked' : ''}>${esc(s)}</label>`).join('')}</div>
        <p class="note">Shows on these come first under "Where to watch".</p></details>`);
    const input = root.querySelector('.om-q input');
    let timer;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const v = input.value.trim();
        history.replaceState({ ...(history.state || {}), omQuiet: true }, '', v ? `/#/anime?q=${encodeURIComponent(v)}` : path ? location.hash.slice(1).replace(/^/, '/#') : '/#/anime');
        for (const a of root.querySelectorAll('.bar .pills a')) a.classList.toggle('on', !v && a.getAttribute('href') === '/#/anime');
        onSearch(v);
      }, 450);
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(timer); const v = input.value.trim(); go(v ? `/anime?q=${encodeURIComponent(v)}` : '/anime'); } });
    root.querySelector('.services').addEventListener('change', () => {
      prefs.services = [...root.querySelectorAll('.services input:checked')].map(i => i.value);
      save(prefs);
      root.querySelector('.svc summary').textContent = `My streaming services: ${prefs.services.join(', ') || 'none'}`;
    });
    if (!q && !path) setTimeout(() => { if (!matchMedia('(pointer:coarse)').matches) input.focus({ preventScroll: true }); }, 50);
  }
  const loading = '<p class="note">Loading…</p>';

  // ---------- pages ----------
  async function home(root) {
    const continueBox = document.createElement('section');
    root.append(continueBox);
    for (const [shelf, name] of SHELVES) {
      root.insertAdjacentHTML('beforeend', `<section class="shelf" data-shelf="${shelf}"><div class="head"><h2>${name}</h2><a class="more" href="/#/anime/browse?shelf=${shelf}" data-go>See all</a></div><div class="grid">${loading}</div></section>`);
    }
    const showContinue = async () => {
      const watching = [...(await getList()).values()].filter(e => e.status === 'CURRENT' || e.status === 'REPEATING');
      continueBox.innerHTML = watching.length ? `<div class="head"><h2>Continue watching</h2><a class="more" href="/#/shows" data-go>My shows</a></div><div class="grid">${watching.slice(0, 12).map(entryCard).join('')}</div>` : '';
    };
    showContinue().catch(() => {});
    importAniList().then(changed => { if (changed) showContinue(); }).catch(() => {});
    const entries = await getList().catch(() => new Map());
    // Load shelves one after another to stay well within AniList's rate limit.
    // Show whole rows only (up to two), however wide the screen is.
    const fit = grid => {
      const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length || 1;
      const keep = Math.max(cols, Math.min(cols * 2, Math.floor(grid.children.length / cols) * cols));
      [...grid.children].slice(keep).forEach(el => el.remove());
    };
    for (const [shelf] of SHELVES) {
      const grid = root.querySelector(`[data-shelf="${shelf}"] .grid`);
      if (!grid?.isConnected) return;
      try { const { media } = await api(`/api/anime/browse?shelf=${shelf}`); grid.innerHTML = media.map(m => card(m, entries.get(m.id))).join(''); fit(grid); }
      catch (error) { grid.innerHTML = `<p class="err">${esc(error.message)}</p>`; }
    }
  }
  async function paged(root, title, url) {
    root.insertAdjacentHTML('beforeend', `<section><div class="head"><h2>${esc(title)}</h2></div><div class="grid">${loading}</div><p style="text-align:center;margin-top:20px"><button class="btn" hidden>Load more</button></p></section>`);
    const grid = root.querySelector('section:last-of-type .grid'), more = root.querySelector('section:last-of-type .btn');
    const entries = await getList().catch(() => new Map());
    let page = 1, first = true;
    const next = async () => {
      more.disabled = true;
      try {
        const { media, hasMore } = await api(`${url}&page=${page++}`);
        if (first) grid.innerHTML = '';
        first = false;
        grid.insertAdjacentHTML('beforeend', media.map(m => card(m, entries.get(m.id))).join(''));
        if (!grid.children.length) grid.innerHTML = '<p class="empty">Nothing found. Try the English or Japanese name.</p>';
        more.hidden = !hasMore; more.disabled = false;
      } catch (error) { grid.insertAdjacentHTML('beforeend', `<p class="err">${esc(error.message)}</p>`); more.disabled = false; }
    };
    more.addEventListener('click', next);
    await next();
  }
  async function myList(root, params) {
    const want = params.get('status') || 'CURRENT';
    root.insertAdjacentHTML('beforeend', `<div class="pills" style="margin-bottom:18px;flex-wrap:wrap">${STATUSES.map(([s, n]) => `<a href="/#/anime/list?status=${s}" data-go class="${s === want ? 'on' : ''}">${n}</a>`).join('')}</div>
      <div class="grid">${loading}</div><p class="sync note"></p>`);
    const grid = root.querySelector('.grid'), note = root.querySelector('.sync');
    const draw = async () => {
      const rows = [...(await getList()).values()].filter(e => e.status === want);
      grid.innerHTML = rows.length ? rows.map(entryCard).join('') : `<p class="empty">Nothing here yet. Open a show and set its status to "${esc(statusName[want])}".</p>`;
    };
    await draw();
    if (await anilistOn()) {
      note.textContent = 'Checking AniList…';
      importAniList().then(async changed => { note.textContent = changed ? `Brought in ${changed} update${changed === 1 ? '' : 's'} from AniList.` : 'Up to date with AniList.'; if (changed) await draw(); })
        .catch(error => { note.textContent = 'AniList: ' + error.message; });
    } else note.innerHTML = 'Tip: connect AniList in Settings to sync this list with your AniList account.';
  }

  async function loadYouTube() {
    if (window.YT?.Player) return window.YT;
    return new Promise(resolve => {
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT); };
      if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);
      }
      const poll = setInterval(() => { if (window.YT?.Player) { clearInterval(poll); resolve(window.YT); } }, 300);
    });
  }

  async function detail(root, id) {
    root.innerHTML = loading;
    let data;
    try { data = await api(`/api/anime/media/${id}`); }
    catch (error) { root.innerHTML = `<p class="err">${esc(error.message)}</p><p><a class="btn" href="/#/anime" data-go>Back to Anime</a></p>`; return; }
    if (!root.isConnected) return;
    const m = data.media;
    let entry = data.entry;
    document.title = `${titleOf(m)} — Sekai`;
    const alt = [m.title.romaji, m.title.native].filter(t => t && t !== titleOf(m)).join(' · ');
    const studio = m.studios?.nodes?.map(s => s.name).join(', ');
    const year = m.startDate?.year;
    const links = (m.externalLinks || []).filter(l => l.type === 'STREAMING');
    const mine = l => prefs.services.some(s => l.site.toLowerCase().includes(s.toLowerCase()) || s.toLowerCase().includes(l.site.toLowerCase()));
    links.sort((a, b) => Number(mine(b)) - Number(mine(a)));
    const manga = (m.relations?.edges || []).filter(e => e.node.type === 'MANGA' || e.node.format === 'NOVEL').sort((a, b) => (b.relationType === 'SOURCE') - (a.relationType === 'SOURCE'));
    const related = (m.relations?.edges || []).filter(e => e.node.type === 'ANIME' && ['SEQUEL', 'PREQUEL', 'SIDE_STORY', 'PARENT', 'SPIN_OFF', 'ALTERNATIVE'].includes(e.relationType));
    const recs = (m.recommendations?.nodes || []).map(n => n.mediaRecommendation).filter(Boolean);
    const eps = (m.streamingEpisodes || []).map(e => ({ ...e, n: episodeOf(e.title) })).sort((a, b) => (a.n ?? 9999) - (b.n ?? 9999));
    // AniList sometimes numbers a later season's episodes from the series start; those can't map to progress here.
    if (m.episodes && eps.some(e => e.n > m.episodes)) for (const e of eps) e.n = undefined;
    const statusText = { FINISHED: 'Finished', RELEASING: 'Airing', NOT_YET_RELEASED: 'Not yet aired', CANCELLED: 'Cancelled', HIATUS: 'On hiatus' }[m.status] || '';

    root.innerHTML = `
      <div class="hero" style="${m.bannerImage ? `background-image:url('${esc(m.bannerImage)}')` : ''}">
        <div class="top"><img class="poster" src="${esc(m.coverImage?.extraLarge || m.coverImage?.large || '')}" alt="">
          <div><a class="more" href="/#/anime" data-go>← Anime</a><h1>${esc(titleOf(m))}</h1>${alt ? `<div class="alt">${esc(alt)}</div>` : ''}
            <div class="meta">${[FORMAT[m.format] || m.format, year, m.episodes ? `${m.episodes} episodes` : '', m.duration ? `${m.duration} min each` : '', statusText, m.averageScore ? `${m.averageScore}% on AniList` : '', studio].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('')}</div>
            <div class="genres">${(m.genres || []).map(g => `<span>${esc(g)}</span>`).join('')}</div></div></div></div>
      <div class="cols"><div class="main">
        <section data-player hidden><div class="player"><div id="om-an-player"></div></div><p class="note" data-playing></p></section>
        <section data-free><div class="head"><h2>Free on YouTube</h2></div><p class="note">Looking for full episodes on official channels…</p></section>
        ${eps.length ? `<section><div class="head"><h2>Episodes</h2><span class="note">Open on ${esc(eps[0].site)} · tap ✓ to mark watched</span></div><div class="eps">${eps.map(e => `
          <div class="ep" data-n="${e.n ?? ''}"><a href="${esc(e.url)}" target="_blank" rel="noopener"><img src="${esc(e.thumbnail)}" alt="" loading="lazy"><p>${esc(e.title)}</p></a>
          ${e.n ? `<button class="tick" title="Mark watched up to here">✓</button>` : ''}</div>`).join('')}</div></section>` : ''}
        ${m.description ? `<section><h2 style="margin-bottom:10px">About</h2><p class="desc">${esc(cleanDesc(m.description))}</p></section>` : ''}
        ${manga.length ? `<section><div class="head"><h2>Read it</h2><span class="note">Opens in Sekai</span></div><div class="grid">${manga.slice(0, 6).map(e => `
          <a class="card" href="/open/anilist/${e.node.id}?q=${encodeURIComponent(e.node.title.english || e.node.title.userPreferred)}${e.node.format === 'NOVEL' ? '&format=novel' : ''}" data-manga="${e.node.id}"><span class="cv"><img src="${esc(e.node.coverImage?.large)}" alt="" loading="lazy"><span class="chip">${esc(e.node.format === 'NOVEL' ? 'NOVEL' : 'MANGA')}</span></span>
          <h3>${esc(e.node.title.english || e.node.title.userPreferred)}</h3><p>${esc(e.relationType === 'SOURCE' ? 'Original story' : e.relationType.replace(/_/g, ' ').toLowerCase())}</p></a>`).join('')}</div></section>` : ''}
        ${related.length ? `<section><div class="head"><h2>Related anime</h2></div><div class="grid">${related.map(e => `
          <a class="card" href="/#/anime/${e.node.id}" data-go><span class="cv"><img src="${esc(e.node.coverImage?.large)}" alt="" loading="lazy"><span class="chip">${esc(FORMAT[e.node.format] || e.node.format || '')}</span></span>
          <h3>${esc(e.node.title.english || e.node.title.userPreferred)}</h3><p>${esc(e.relationType.replace(/_/g, ' ').toLowerCase())}</p></a>`).join('')}</div></section>` : ''}
        ${recs.length ? `<section><div class="head"><h2>If you like this</h2></div><div class="grid">${recs.slice(0, 12).map(r => card(r)).join('')}</div></section>` : ''}
      </div><aside>
        <div class="panel" data-handoff hidden></div>
        <div class="panel" data-track><h3>Your progress</h3>
          <select aria-label="Status"><option value="">Not in my list</option>${STATUSES.map(([s, n]) => `<option value="${s}">${n}</option>`).join('')}</select>
          <div class="stepper"><button data-step="-1" aria-label="One fewer">−</button><input type="number" min="0" ${m.episodes ? `max="${m.episodes}"` : ''} aria-label="Episodes watched"><span>/ ${m.episodes || '?'} episodes</span><button data-step="1" aria-label="One more">+</button></div>
          <button class="btn primary" data-next style="width:100%;justify-content:center"></button>
          ${m.nextAiringEpisode ? `<p class="note" style="margin:10px 0 0">Episode ${m.nextAiringEpisode.episode} airs in ${countdown(m.nextAiringEpisode.timeUntilAiring)} (${new Date(m.nextAiringEpisode.airingAt * 1000).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })})</p>` : ''}
          <p class="sync"></p></div>
        <div class="panel"><h3>Where to watch</h3>${links.length ? `<div class="watch">${links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener" class="${mine(l) ? 'mine' : ''}">
            ${l.icon ? `<img src="${esc(l.icon)}" alt="" style="background:${esc(l.color || 'transparent')}">` : `<span class="dot" style="background:${esc(l.color || 'var(--muted)')}"></span>`}
            ${esc(l.site)}${l.language ? ` <span class="note">(${esc(l.language)})</span>` : ''}${mine(l) ? '<span class="have">YOU HAVE THIS</span>' : ''}</a>`).join('')}</div>
            <p class="note" style="margin:10px 0 0">Official services. What's available can differ in the UK.</p>` : '<p class="note">AniList doesn\'t list an official stream for this one yet.</p>'}
          ${m.trailer?.site === 'youtube' ? `<button class="btn" data-trailer style="margin-top:12px;width:100%;justify-content:center">▶ Watch trailer</button>` : ''}
          <a class="btn" href="${esc(m.siteUrl)}" target="_blank" rel="noopener" style="margin-top:8px;width:100%;justify-content:center">Open on AniList ↗</a><div data-stremio style="margin-top:8px"></div></div>
      </aside></div>`;

    // Progress panel
    const panel = root.querySelector('[data-track]'), select = panel.querySelector('select'), input = panel.querySelector('input'), next = panel.querySelector('[data-next]'), note = panel.querySelector('.sync');
    const say = text => { note.textContent = text; };
    const handoff = root.querySelector('[data-handoff]');
    const source = manga.find(e => e.relationType === 'SOURCE') || manga[0];
    const firstSeason = !related.some(e => e.relationType === 'PREQUEL');
    const drawHandoff = () => {
      const done = !!entry && (entry.status === 'COMPLETED' || (m.episodes && entry.progress >= m.episodes));
      handoff.hidden = !(done && source);
      if (handoff.hidden) return;
      const n = source.node, name = n.title.english || n.title.userPreferred;
      const guide = firstSeason && m.episodes && m.format === 'TV'
        ? `Rough guide only: TV adaptations often cover 2–3 chapters an episode, so this season likely ends somewhere around chapter ${Math.round(m.episodes * 2)}–${Math.round(m.episodes * 3)}.`
        : 'Check where the last episode ended, then pick up from the next chapter.';
      handoff.innerHTML = `<h3>Finished the anime? Keep going</h3>
        <a class="hand" href="/open/anilist/${n.id}?q=${encodeURIComponent(name)}${n.format === 'NOVEL' ? '&format=novel' : ''}" data-manga="${n.id}">
          <img src="${esc(n.coverImage?.large || '')}" alt=""><span><b>${esc(name)}</b><br><span class="note">${n.format === 'NOVEL' ? 'Light novel' : 'Manga'} · opens in Sekai</span></span></a>
        <p class="note" style="margin:10px 0 0">${esc(guide)}</p>`;
    };
    const draw = () => {
      drawHandoff();
      select.value = entry?.status || '';
      input.value = entry?.progress ?? 0;
      const n = (entry?.progress || 0) + 1;
      next.textContent = !entry ? '+ Add to my list' : m.episodes && n > m.episodes ? 'All watched 🎉' : `Mark episode ${n} watched`;
      next.disabled = !!(entry && m.episodes && n > m.episodes);
      for (const ep of root.querySelectorAll('.ep[data-n]')) ep.classList.toggle('seen', !!entry && Number(ep.dataset.n) <= entry.progress);
    };
    const set = async (status, progress) => {
      progress = Math.max(0, m.episodes ? Math.min(progress, m.episodes) : progress);
      try { entry = await saveEntry(m, status, progress, say); draw(); } catch (error) { say(error.message); }
    };
    draw();
    select.addEventListener('change', async () => {
      if (!select.value) { try { await removeEntry(m, say); entry = null; draw(); } catch (error) { say(error.message); } return; }
      await set(select.value, select.value === 'COMPLETED' && m.episodes ? m.episodes : entry?.progress || 0);
    });
    panel.addEventListener('click', e => { const b = e.target.closest('[data-step]'); if (b) set(entry?.status || 'CURRENT', (entry?.progress || 0) + Number(b.dataset.step)); });
    input.addEventListener('change', () => set(entry?.status || 'CURRENT', Math.round(Number(input.value) || 0)));
    next.addEventListener('click', () => entry ? set(entry.status === 'PLANNING' ? 'CURRENT' : entry.status, entry.progress + 1) : set('PLANNING', 0));
    root.querySelector('.eps')?.addEventListener('click', e => {
      const tick = e.target.closest('.tick'); if (!tick) return;
      const n = Number(tick.parentElement.dataset.n);
      set(entry?.status && entry.status !== 'PLANNING' ? entry.status : 'CURRENT', entry && entry.progress >= n ? n - 1 : n);
    });

    // Opening the source manga remembers its AniList entry, so reading it syncs to the right one.
    root.addEventListener('click', e => {
      const a = e.target.closest('a[data-manga]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      const node = manga.find(x => String(x.node.id) === a.dataset.manga)?.node;
      const names = node ? [node.title.english, node.title.userPreferred, node.title.romaji].filter(Boolean) : [];
      (names.length ? api('/api/anilist/hint', { method: 'POST', body: { mediaId: Number(a.dataset.manga), names } }) : Promise.resolve()).catch(() => {}).finally(() => go(a.getAttribute('href')));
    });

    // Player for official free episodes and the trailer
    let player = null, current = null;
    const playing = root.querySelector('[data-playing]');
    async function play(item) {
      current = item;
      const box = root.querySelector('[data-player]');
      box.hidden = false;
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
      playing.textContent = item.label || '';
      const YT = await loadYouTube();
      const vars = item.type === 'playlist' ? { listType: 'playlist', list: item.id } : {};
      if (player?.destroy) player.destroy();
      const host = document.createElement('div');
      root.querySelector('.player').replaceChildren(host);
      player = new YT.Player(host, {
        host: 'https://www.youtube.com',
        videoId: item.type === 'playlist' ? undefined : item.id,
        playerVars: { autoplay: 1, rel: 0, playsinline: 1, origin: location.origin, ...vars },
        events: {
          onStateChange: event => {
            if (event.data === YT.PlayerState.PLAYING) {
              const title = player.getVideoData?.().title || '';
              if (title) playing.textContent = `Now playing: ${title}`;
              window.dispatchEvent(new CustomEvent('omnireader:video-playing', { detail: { mediaId: m.id, title: titleOf(m), episode: current?.trailer ? null : (episodeOf(title) ?? current?.episode ?? null) } }));
            }
            if (event.data === YT.PlayerState.ENDED && !current?.trailer) {
              const n = episodeOf(player.getVideoData?.().title) ?? current?.episode;
              if (n && (!entry || entry.progress < n)) { set(entry?.status && entry.status !== 'PLANNING' ? entry.status : 'CURRENT', n); say(`Marked episode ${n} watched`); }
            }
          },
          onError: () => { playing.textContent = 'YouTube won\'t play this one here (often a region lock). Try another, or open it on YouTube.'; },
        },
      });
    }
    root.querySelector('[data-trailer]')?.addEventListener('click', () => play({ type: 'video', id: m.trailer.id, trailer: true, label: 'Trailer' }));

    // Stremio: open this show in the Stremio app (or Stremio Web on a phone).
    const stremioBox = root.querySelector('[data-stremio]');
    api(`/api/anime/media/${m.id}/stremio`).then(({ imdb, kitsu }) => {
      if (!stremioBox.isConnected || (!imdb && !kitsu)) return;
      const type = m.format === 'MOVIE' ? 'movie' : 'series';
      const id = imdb || `kitsu:${kitsu}`;
      const app = `stremio:///detail/${type}/${encodeURIComponent(id)}`, web = `https://web.stremio.com/#/detail/${type}/${encodeURIComponent(id)}`;
      // The iPhone/iPad Stremio app doesn't take links from other apps (Safari says the address is invalid), so use Stremio Web there.
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      stremioBox.innerHTML = (ios
        ? `<a class="btn" href="${esc(web)}" target="_blank" rel="noopener" style="width:100%;justify-content:center;background:#7b5bf5;border-color:#7b5bf5;color:#fff">▶ Watch on Stremio Web</a>
        <p class="note" style="margin:6px 0 0;text-align:center">Using Stremio from your home screen? Search for <b>${esc(titleOf(m))}</b> there: links always open in Safari.</p>`
        : `<a class="btn" href="${esc(app)}" style="width:100%;justify-content:center;background:#7b5bf5;border-color:#7b5bf5;color:#fff">▶ Open in Stremio</a>
        <a class="note" href="${esc(web)}" target="_blank" rel="noopener" style="display:block;text-align:center;margin-top:6px;color:var(--muted)">or Stremio Web ↗</a>`) + `
        ${imdb && m.format !== 'MOVIE' && related.some(e => e.relationType === 'PREQUEL') ? '<p class="note" style="margin:6px 0 0">Stremio lists every season together; pick this season there.</p>' : ''}`;
      // Tell the Discord status what you've gone to watch (Stremio itself can't tell OmniReader).
      // Stremio lists every season together, so if you've finished this one you're most likely on the next TV season.
      const watchingNow = async () => {
        const finished = entry?.status === 'COMPLETED' || (m.episodes && (entry?.progress || 0) >= m.episodes);
        const sequel = finished && related.find(e => e.relationType === 'SEQUEL' && e.node.format === 'TV' && e.node.status !== 'NOT_YET_RELEASED')?.node;
        const id = sequel ? sequel.id : m.id;
        const title = sequel ? (sequel.title.english || sequel.title.userPreferred) : titleOf(m);
        const own = sequel ? (await getList().catch(() => new Map())).get(sequel.id) : entry;
        const next = (own?.progress || 0) + 1;
        const known = m.format !== 'MOVIE' && own?.status !== 'COMPLETED' && (sequel || !m.episodes || next <= m.episodes);
        window.dispatchEvent(new CustomEvent('omnireader:stremio-watch', { detail: { mediaId: id, title, episode: known ? next : null, minutes: m.duration || 24 } }));
      };
      // Only once Stremio actually opens (this page loses focus or is hidden). A tap that goes nowhere, like a link
      // the phone can't open, or just visiting this page, shouldn't put "Watching" on your Discord.
      const whenStremioOpens = () => {
        let done = false;
        const stop = () => { done = true; removeEventListener('blur', go); document.removeEventListener('visibilitychange', vis); clearTimeout(timer); };
        const go = () => { if (!done) { stop(); void watchingNow(); } };
        const vis = () => { if (document.hidden) go(); };
        addEventListener('blur', go); document.addEventListener('visibilitychange', vis);
        const timer = setTimeout(stop, 4000);
      };
      for (const a of stremioBox.querySelectorAll('a')) a.addEventListener('click', whenStremioOpens);
    }).catch(() => {});

    // Free episodes from official channels
    const free = root.querySelector('[data-free]');
    const names = [titleOf(m), m.title.romaji].filter((v, i, a) => v && a.indexOf(v) === i).slice(0, 2);
    api(`/api/anime/media/${m.id}/youtube?${names.map((n, i) => `${i ? 'alt' : 'title'}=${encodeURIComponent(n)}`).join('&')}`).then(({ results }) => {
      if (!free.isConnected) return;
      if (!results.length) { free.innerHTML = '<div class="head"><h2>Free on YouTube</h2></div><p class="note">No full episodes from official channels found. Use "Where to watch" instead.</p>'; return; }
      free.innerHTML = `<div class="head"><h2>Free on YouTube</h2><span class="note">Official channels · finishing an episode marks it watched</span></div>
        <div class="yt">${results.map((r, i) => `<button data-i="${i}"><img src="https://i.ytimg.com/vi/${esc(r.type === 'video' ? r.id : '')}/mqdefault.jpg" alt="" onerror="this.style.visibility='hidden'">
          <span>${esc(r.name)}<small>${esc(r.by)}${r.type === 'playlist' ? ` · playlist${r.count ? ' of ' + r.count : ''}` : r.length ? ' · ' + esc(r.length) : ''}</small></span></button>`).join('')}</div>`;
      free.querySelector('.yt').addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        for (const x of free.querySelectorAll('.yt button')) x.classList.toggle('on', x === b);
        const r = results[Number(b.dataset.i)];
        play({ ...r, label: r.name });
      });
    }).catch(() => { if (free.isConnected) free.innerHTML = '<div class="head"><h2>Free on YouTube</h2></div><p class="note">Couldn\'t search YouTube right now.</p>'; });

    if (!entry) importAniList().then(async changed => { if (changed && root.isConnected) { entry = (await getList()).get(m.id) || null; draw(); } }).catch(() => {});
  }

  async function mount(host, path, params) {
    const root = document.createElement('div');
    root.className = 'om-an';
    host.append(root);
    wire(root);
    prefs = load();
    if (path === 'list') return setTimeout(() => history.replaceState(history.state, '', '/#/shows'));
    const id = /^\d+$/.test(path) ? Number(path) : null;
    if (id) return detail(root, id);
    let body = document.createElement('div');
    const show = q => {
      const fresh = document.createElement('div');
      body.replaceWith(fresh); body = fresh;
      if (q) return paged(body, `Results for "${q}"`, `/api/anime/search?q=${encodeURIComponent(q)}`);
      if (path === 'list') return myList(body, params);
      if (path === 'browse' && shelfName[params.get('shelf')]) return paged(body, shelfName[params.get('shelf')], `/api/anime/browse?shelf=${params.get('shelf')}`);
      return home(body);
    };
    header(root, path, params, show);
    root.append(body);
    return show(params.get('q'));
  }

  const register = () => window.omViews.register({ id: 'anime', prefix: '/anime', title: 'Anime', mount });
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
