// Jacks-Omnireader: reading-time tracker and the Stats page.
// Time only counts while a chapter is open, the tab is visible and you have
// touched, scrolled or pressed a key in the last 3 minutes (autoscroll counts).
(() => {
  const IDLE_MS = 3 * 60_000;
  let lastActive = Date.now(), lastTick = Date.now(), pending = 0, pendingTitle = null, pendingName = '';
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'scroll', 'touchstart'])
    addEventListener(type, () => { lastActive = Date.now(); }, { capture: true, passive: true });

  const readingTitle = () => {
    const match = location.pathname.match(/^\/read\/([^/]+)\//);
    return match ? decodeURIComponent(match[1]) : null;
  };
  function flush(keepalive = false) {
    if (!pendingTitle || pending < 1) { pending = 0; return; }
    const now = new Date();
    const body = { titleId: pendingTitle, name: pendingName || undefined, day: today(now), hour: now.getHours(), seconds: Math.min(180, Math.round(pending)) };
    pending = 0;
    fetch('/api/stats/heartbeat', { method: 'POST', keepalive, headers: { 'X-OmniReader': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
  }
  function tick() {
    const now = Date.now(), elapsed = (now - lastTick) / 1000;
    lastTick = now;
    const title = readingTitle();
    if (title !== pendingTitle) { flush(); pendingTitle = title; }
    if (!title || document.visibilityState !== 'visible' || now - lastActive > IDLE_MS || elapsed > 30) return;
    pending += elapsed;
    pendingName = document.querySelector('.reader-heading > span')?.textContent?.trim() || pendingName;
    if (pending >= 60) flush();
  }
  setInterval(tick, 5000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { tick(); flush(true); } else { lastTick = Date.now(); } });
  addEventListener('pagehide', () => { tick(); flush(true); });

  const today = d => (window.omViews?.today || (x => x.toISOString().slice(0, 10)))(d);

  // ---------- Stats page ----------
  const css = document.createElement('style');
  css.textContent = `
    .om-st{--c-read:var(--accent);--c-anime:#3db4f2;--c-film:#ed1c24;--c-game:#8f98ff;--c-music:#1ed760}
    .om-st .who{display:flex;align-items:center;gap:14px}
    .om-st .who img{width:48px;height:48px;border-radius:50%;object-fit:cover;border:2px solid var(--border)}
    .om-st .om-st-tabs{margin:4px 0 24px}
    .om-st [data-panel]{display:flex;flex-direction:column;gap:18px}
    .om-st [data-panel][hidden]{display:none}
    .om-st{container-type:inline-size}
    .om-st .tiles{--n:4;display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));gap:14px}
    .om-st .tiles:has(> :nth-child(3):last-child){--n:3}
    .om-st .tiles:has(> :nth-child(2):last-child){--n:2}
    @container (max-width:700px){.om-st .tiles{--n:2!important}}
    @container (max-width:400px){.om-st .tiles{--n:1!important}}
    .om-st .tile{position:relative;padding:18px 18px 16px;border:1px solid var(--border);border-radius:14px;background:var(--surface);overflow:hidden;min-width:0}
    .om-st .tile::before{content:"";position:absolute;inset:0 auto 0 0;width:3px;background:var(--c, var(--accent))}
    .om-st .tile span{display:block;color:var(--muted);font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
    .om-st .tile b{display:block;font-size:28px;line-height:1.15;margin:8px 0 4px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-st .tile b.sm{font-size:19px}
    .om-st .tile small{display:block;color:var(--muted);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-st .c-read{--c:var(--c-read)}.om-st .c-anime{--c:var(--c-anime)}.om-st .c-game{--c:var(--c-game)}.om-st .c-film{--c:var(--c-film)}.om-st .c-music{--c:var(--c-music)}
    .om-st .grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:18px;align-items:stretch}
    .om-st .card{padding:18px;border:1px solid var(--border);border-radius:14px;background:var(--surface);min-width:0}
    .om-st .ch{display:flex;align-items:center;gap:10px;margin:0 0 14px;min-height:28px}
    .om-st .ch h2{font-size:15px;font-weight:700;margin:0}
    .om-st .ch .more{margin-left:auto;color:var(--accent);font-size:13px;text-decoration:none}
    .om-st h2.sec{font-size:15px;font-weight:700;margin:6px 0 -6px;display:flex;align-items:center;gap:10px}
    .om-st h2.sec a{margin-left:auto;color:var(--accent);font-size:13px;font-weight:600;text-decoration:none}
    .om-st .bars{display:flex;align-items:flex-end;gap:3px;height:150px}
    .om-st .bars div{flex:1;min-width:2px;background:var(--c, var(--accent));border-radius:3px 3px 0 0;opacity:.85}
    .om-st .bars div:hover{opacity:1;outline:1px solid var(--text)}
    .om-st .bars div.zero{background:var(--border);height:2px!important;opacity:.6}
    .om-st .axis{display:flex;justify-content:space-between;color:var(--subtle);font-size:11px;margin-top:8px}
    .om-st .heat{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,12px);grid-auto-columns:12px;gap:3px;overflow-x:auto;padding-bottom:4px;justify-content:space-between}
    .om-st .heat i{width:12px;height:12px;border-radius:3px;background:var(--surface-raised);display:block}
    .om-st .legend{margin-left:auto;display:flex;align-items:center;gap:3px;color:var(--subtle);font-size:11px}
    .om-st .legend i{width:10px;height:10px;border-radius:2px;background:var(--accent);display:inline-block}
    .om-st .rows .row{display:flex;align-items:center;gap:10px;margin:0 0 12px;font-size:13px}
    .om-st .rows .row:last-child{margin-bottom:0}
    .om-st .rows .row .lbl{width:90px;color:var(--muted);text-transform:capitalize;flex:none}
    .om-st .rows .row .track{flex:1;height:8px;background:var(--surface-raised);border-radius:99px;overflow:hidden}
    .om-st .rows .row .track i{display:block;height:100%;background:var(--accent);border-radius:99px}
    .om-st .rows .row .n{width:64px;text-align:right;color:var(--muted);flex:none}
    .om-st .top{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
    .om-st .top a{display:flex;gap:12px;align-items:center;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:inherit;text-decoration:none;min-width:0}
    .om-st .top a:hover{border-color:var(--accent)}
    .om-st .top a > span:last-child{min-width:0}
    .om-st .top img,.om-st .top .ph{display:block;width:46px;height:66px;border-radius:6px;object-fit:cover;background:var(--surface-raised);flex:none}
    .om-st .top b{display:block;font-size:14px;margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-st .top small{display:block;color:var(--muted);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-st .top.games img{width:107px;height:50px}
    .om-st .top.music img,.om-st .top.music .ph{width:52px;height:52px}
    .om-st .rank{color:var(--subtle);font-weight:700;width:18px;text-align:center;flex:none}
    .om-st .artists{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:16px}
    .om-st .artists a{color:inherit;text-decoration:none;text-align:center;font-size:13px;min-width:0}
    .om-st .artists img,.om-st .artists .ph{display:block;width:100%;aspect-ratio:1;border-radius:50%;object-fit:cover;background:var(--surface-raised);margin-bottom:8px}
    .om-st .artists a:hover img{outline:2px solid var(--c-music);outline-offset:2px}
    .om-st .artists b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-st .artists small{display:block;color:var(--muted);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-st .seg{display:inline-flex;gap:2px;margin-left:auto;padding:3px;border:1px solid var(--border);border-radius:99px}
    .om-st .seg button{border:0;background:none;color:var(--muted);font:inherit;font-size:12px;padding:4px 10px;border-radius:99px;cursor:pointer}
    .om-st .seg button.on{background:var(--accent-soft);color:var(--accent)}
    .om-st .chips{display:flex;flex-wrap:wrap;gap:6px}
    .om-st .chips span{padding:5px 11px;border-radius:99px;background:var(--surface-raised);font-size:12px;color:var(--muted)}
    .om-st .chips span b{color:var(--text);font-weight:600}
    .om-st .note{color:var(--subtle);font-size:12px;margin:8px 0 0}
    .om-st .empty{padding:28px;text-align:center;color:var(--muted)}
    .om-st .empty p{margin:0 0 12px}
    .om-st .err{color:var(--danger)}
    .om-st .goals{display:flex;flex-direction:column;gap:14px}
    .om-st .goal .lbl{display:flex;justify-content:space-between;font-size:13px;margin-bottom:8px}
    .om-st .goal .lbl span{color:var(--muted)}
    .om-st .goal .track{height:8px;border-radius:99px;background:var(--surface-raised);overflow:hidden}
    .om-st .goal .track i{display:block;height:100%;background:var(--accent);border-radius:99px;transition:width .4s}
    .om-st .goal.done .track i{background:var(--green)}
    .om-st .goal small{display:block;margin-top:6px;color:var(--muted);font-size:12px}
    .om-st form.goalform{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
    .om-st form.goalform label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)}
    .om-st input.txt{padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-raised);color:var(--text);font:inherit}
    .om-st .btn{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);font:inherit;font-size:12px;font-weight:600;cursor:pointer}
    .om-st .btn:hover{border-color:var(--accent)}
    .om-st .ch .btn{margin-left:auto}
    .om-st .rowx{display:flex;gap:8px;flex-wrap:wrap;align-items:center;grid-column:1/-1}
    .om-bk .row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:10px 0}
    .om-bk .row input{flex:1;min-width:260px}
`;
  document.head.appendChild(css);

  const time = seconds => {
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes}m`;
    const h = Math.floor(minutes / 60);
    return h >= 100 ? `${h.toLocaleString('en-GB')}h` : `${h}h ${minutes % 60}m`;
  };
  const step = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const short = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const num = n => Number(n || 0).toLocaleString('en-GB');

  async function mount(host) {
    const esc = window.omViews.esc;
    host.innerHTML = '<div class="om-st"><span class="eyebrow">YOUR PROFILE</span><h1>Stats</h1><p class="sub">Loading…</p></div>';
    const root = host.firstChild;
    let stats;
    // Bring in episodes watched elsewhere (e.g. Stremio scrobbling to AniList) first, briefly.
    try {
      const sync = (async () => {
        const status = await window.omViews.api('/api/anilist/status');
        if (!status.connected) return;
        const { entries } = await window.omViews.api('/api/anilist/anime-list');
        await window.omViews.api('/api/anime/list/import', { method: 'POST', body: { entries, offset: -new Date().getTimezoneOffset() } });
      })();
      await Promise.race([sync, new Promise(r => setTimeout(r, 4000))]);
    } catch { /* AniList optional */ }
    try {
      const date = new Date();
      stats = await window.omViews.api(`/api/stats?today=${today(date)}&offset=${-date.getTimezoneOffset()}`);
    } catch (error) { root.querySelector('.sub').innerHTML = `<span class="err">${esc(error.message)}</span>`; return; }
    if (!root.isConnected) return;
    const r = stats.reading, byDay = new Map(stats.days.map(d => [d.day, d]));
    const since = stats.trackingSince ? `Reading time tracked since ${short(stats.trackingSince)}.` : 'Reading time starts counting the next time you open a chapter.';
    const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
    root.innerHTML = `
      <span class="eyebrow">YOUR PROFILE</span>
      <div class="who" data-who><h1>Stats</h1></div>
      <p class="sub">Reading, watching, gaming and music in one place. ${since}</p>
      <div class="pill-tabs library-tabs om-st-tabs" data-tabs>${[['overview', 'Overview'], ['reading', 'Reading'], ['anime', 'Anime'], ['films', 'Films & TV'], ['gaming', 'Gaming'], ['music', 'Music'], ['japanese', 'Japanese']]
        .map(([k, n]) => `<button type="button" data-t="${k}">${n}</button>`).join('')}</div>

      <div data-panel="overview">
        <div class="tiles">
          <div class="tile c-read"><span>Reading time</span><b>${time(r.seconds.all)}</b><small>${r.estimatedEarlierSeconds ? `+ about ${time(r.estimatedEarlierSeconds)} before tracking` : `${time(r.seconds.week)} in the last 7 days`}</small></div>
          <div class="tile c-read"><span>Chapters read</span><b>${num(r.chapters.all)}</b><small>${plural(r.series, 'series').replace(/series?s$/, 'series')} · ${num(r.chapters.completed)} finished</small></div>
          <div class="tile c-anime"><span>Episodes watched</span><b>${num(stats.anime.episodes)}</b><small>about ${time(stats.anime.minutes * 60)} · ${plural(stats.anime.titles, 'show')}</small></div>
          <div class="tile"><span>Streak</span><b>${plural(stats.streak.current, 'day')}</b><small>Best: ${plural(stats.streak.longest, 'day')}</small></div>
        </div>
        <div class="grid2">
          <div class="card"><div class="ch"><h2>Last 30 days</h2><div class="seg" data-metric><button data-m="seconds" class="on">Time</button><button data-m="chapters">Chapters</button><button data-m="episodes">Episodes</button></div></div>
            <div class="bars" data-bars></div><div class="axis"><span>${short(step(stats.today, -29))}</span><span>${short(step(stats.today, -15))}</span><span>Today</span></div></div>
          <div class="card"><div class="ch"><h2>Goals</h2><button class="btn" data-edit-goals>Edit goals</button></div><div data-goals></div></div>
        </div>
        <div class="card"><div class="ch"><h2>Activity this year</h2><span class="legend">Less <i style="opacity:.12;background:var(--surface-raised)"></i><i style="opacity:.35"></i><i style="opacity:.6"></i><i style="opacity:.85"></i><i></i> More</span></div><div class="heat" data-heat></div></div>
      </div>

      <div data-panel="reading" hidden>
        <div class="tiles">
          <div class="tile c-read"><span>Today</span><b>${time(r.seconds.today)}</b><small>${plural(r.chapters.today, 'chapter')}</small></div>
          <div class="tile c-read"><span>Last 7 days</span><b>${time(r.seconds.week)}</b><small>${plural(r.chapters.week, 'chapter')}</small></div>
          <div class="tile c-read"><span>This month</span><b>${time(r.seconds.month)}</b><small>${plural(r.chapters.month, 'chapter')}</small></div>
          <div class="tile c-read"><span>All time</span><b>${time(r.seconds.all)}</b><small>${plural(r.chapters.all, 'chapter')}</small></div>
        </div>
        <div class="grid2">
          <div class="card"><div class="ch"><h2>When you read</h2></div><div class="bars" data-hours style="height:120px"></div><div class="axis"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div></div>
          <div class="card"><div class="ch"><h2>What you read</h2></div><div class="rows" data-formats></div></div>
        </div>
        <h2 class="sec">Top series</h2><div class="top" data-top></div>
        <div data-al-manga hidden></div>
      </div>

      <div data-panel="anime" hidden>
        <div class="tiles" data-anime-tiles>
          <div class="tile c-anime"><span>Episodes watched</span><b>${num(stats.anime.episodes)}</b><small>${plural(stats.anime.titles, 'show')}</small></div>
          <div class="tile c-anime"><span>Time watching</span><b>${time(stats.anime.minutes * 60)}</b><small>tracked by Sekai</small></div>
          <div class="tile c-anime"><span>Last 7 days</span><b>${num(stats.episodesWeek || 0)}</b><small>episodes</small></div>
        </div>
        <h2 class="sec">Top anime</h2><div class="top" data-atop><p class="note">Watch an episode and it will show up here.</p></div>
        <div data-al-anime hidden></div>
      </div>

      <div data-panel="films" hidden><div data-films><p class="note">Loading…</p></div></div>
      <div data-panel="gaming" hidden><div data-games><p class="note">Loading…</p></div></div>
      <div data-panel="music" hidden><div data-spotify><p class="note">Loading…</p></div></div>
      <div data-panel="japanese" hidden><div data-ja><p class="note">Loading…</p></div></div>`;

    // Tabs (remembered on this device).
    const TAB = 'omnireader:stats-tab', loaded = new Set();
    const loaders = {};
    const showTab = t => {
      if (!root.querySelector(`[data-panel="${t}"]`)) t = 'overview';
      for (const b of root.querySelectorAll('[data-tabs] button')) b.classList.toggle('active', b.dataset.t === t);
      for (const p of root.querySelectorAll('[data-panel]')) p.hidden = p.dataset.panel !== t;
      try { localStorage.setItem(TAB, t); } catch { /* */ }
      if (loaders[t] && !loaded.has(t)) { loaded.add(t); loaders[t](); }
    };
    root.querySelector('[data-tabs]').addEventListener('click', e => { const b = e.target.closest('button'); if (b) showTab(b.dataset.t); });

    const bars = root.querySelector('[data-bars]');
    const drawBars = metric => {
      const values = Array.from({ length: 30 }, (_, i) => { const d = step(stats.today, i - 29); return { d, v: byDay.get(d)?.[metric] || 0 }; });
      const max = Math.max(1, ...values.map(x => x.v));
      const label = v => metric === 'seconds' ? time(v) : `${v} ${metric}`;
      bars.innerHTML = values.map(({ d, v }) => `<div class="${v ? '' : 'zero'}" style="height:${Math.max(3, (v / max) * 100)}%" title="${short(d)}: ${label(v)}"></div>`).join('');
    };
    drawBars('seconds');
    root.querySelector('[data-metric]').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      for (const x of b.parentElement.children) x.classList.toggle('on', x === b);
      drawBars(b.dataset.m);
    });

    // Year heatmap, weeks as columns starting on Monday.
    const heat = root.querySelector('[data-heat]');
    let start = step(stats.today, -364);
    while (new Date(start + 'T12:00:00Z').getUTCDay() !== 1) start = step(start, -1);
    const score = d => { const v = byDay.get(d); return v ? v.seconds / 60 + v.chapters * 4 + v.watchMinutes : 0; };
    const cells = [];
    for (let d = start; d <= stats.today; d = step(d, 1)) cells.push(d);
    const top = Math.max(1, ...cells.map(score));
    heat.innerHTML = cells.map(d => {
      const s = score(d), v = byDay.get(d);
      const level = s ? 0.25 + 0.75 * Math.min(1, s / top) : 0;
      const tip = `${short(d)}: ${v ? `${time(v.seconds)}, ${v.chapters} chapters${v.episodes ? `, ${v.episodes} episodes` : ''}` : 'nothing'}`;
      return `<i title="${tip}" style="${level ? `background:var(--accent);opacity:${level.toFixed(2)}` : ''}"></i>`;
    }).join('');
    heat.scrollLeft = heat.scrollWidth;

    const hours = r.hours, maxHour = Math.max(1, ...hours);
    root.querySelector('[data-hours]').innerHTML = hours.map((v, h) => `<div class="${v ? '' : 'zero'}" style="height:${Math.max(3, v / maxHour * 100)}%" title="${String(h).padStart(2, '0')}:00 — ${time(v)}"></div>`).join('');
    if (!hours.some(Boolean)) root.querySelector('[data-hours]').insertAdjacentHTML('afterend', '<p class="note">Fills in as reading time is tracked.</p>');

    const formats = Object.entries(r.formats).sort((a, b) => b[1] - a[1]);
    const totalChapters = Math.max(1, formats.reduce((t, [, v]) => t + v, 0));
    root.querySelector('[data-formats]').innerHTML = formats.length ? formats.map(([f, v]) => `<div class="row"><span class="lbl">${esc(f === 'other' ? 'Other' : f)}</span>
      <span class="track"><i style="width:${(v / totalChapters * 100).toFixed(1)}%"></i></span><span class="n">${num(v)} ch</span></div>`).join('') : '<p class="note">No chapters yet.</p>';

    const cover = url => url ? `<img src="${esc(url)}" alt="" loading="lazy">` : '<span class="ph"></span>';
    root.querySelector('[data-top]').innerHTML = stats.top.length ? stats.top.map((t, i) => `<a href="/title/${encodeURIComponent(t.id)}" data-link>
      <span class="rank">${i + 1}</span>${cover(t.coverUrl)}<span><b>${esc(t.name)}</b><small>${t.seconds ? time(t.seconds) + ' · ' : ''}${num(t.chapters)} chapters${t.last ? ' · last ' + short(t.last) : ''}</small></span></a>`).join('')
      : '<p class="note">Read a chapter and it will show up here.</p>';
    if (stats.anime.top.length) {
      root.querySelector('[data-atop]').innerHTML = stats.anime.top.map((t, i) => `<a href="/#/anime/${t.mediaId}" data-link><span class="rank">${i + 1}</span>${cover(t.coverUrl)}
        <span><b>${esc(t.title)}</b><small>${t.progress}${t.episodes ? '/' + t.episodes : ''} episodes · about ${time(t.minutes * 60)}</small></span></a>`).join('');
    }
    // Films & TV: Trakt totals and what you watched lately (details live in My library → Films & TV).
    loaders.films = async () => {
      const box = root.querySelector('[data-films]');
      try {
        if (!(await window.omViews.api('/api/trakt/status')).configured) {
          box.innerHTML = '<div class="card empty"><p>Connect Trakt to see the films and non-anime TV you watch, including what Stremio logs.</p><a class="btn" href="/#/films" data-link>Set up Trakt</a></div>';
          return;
        }
        const t = await window.omViews.api('/api/trakt/summary');
        const s = t.stats;
        box.innerHTML = `<div style="display:flex;flex-direction:column;gap:18px">
          <div class="tiles">
            <div class="tile c-film"><span>Films</span><b>${num(s.movies.watched)}</b><small>${time(s.movies.minutes * 60)}</small></div>
            <div class="tile c-film"><span>TV episodes</span><b>${num(s.episodes.watched)}</b><small>${time(s.episodes.minutes * 60)}</small></div>
            <div class="tile c-film"><span>Shows</span><b>${num(s.shows.watched)}</b><small>on Trakt</small></div>
          </div>
          <h2 class="sec">Recently watched <a href="/#/films" data-link>Films & TV →</a></h2>
          <div class="top music">${t.history.slice(0, 10).map(h => `<a href="${esc(h.url || '#')}" target="_blank" rel="noopener">${h.poster ? `<img src="${esc(h.poster)}" alt="" loading="lazy">` : '<span class="ph"></span>'}
            <span><b>${esc(h.title)}</b><small>${h.kind === 'episode' && h.episode ? `S${h.episode.season} E${h.episode.number}` : 'Film'} · ${new Date(h.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</small></span></a>`).join('') || '<p class="note">Nothing yet.</p>'}</div></div>`;
      } catch (error) { box.innerHTML = `<div class="card empty"><p>Couldn't load Trakt: ${esc(error.message)}</p></div>`; }
    };
    // Gaming: Steam totals and most-played (details live on Games).
    loaders.gaming = async () => {
      const box = root.querySelector('[data-games]');
      try {
        if (!(await window.omViews.api('/api/games/status')).configured) {
          box.innerHTML = '<div class="card empty"><p>Connect Steam to see your hours and most-played games.</p><a class="btn" href="/#/games" data-link>Set up Steam</a></div>';
          return;
        }
        const { games = [], player } = await window.omViews.api('/api/games/summary');
        const total = games.reduce((a, g) => a + g.minutes, 0), recent = games.reduce((a, g) => a + g.recentMinutes, 0);
        const played = games.filter(g => g.minutes > 0);
        const top = [...played].sort((a, b) => b.minutes - a.minutes).slice(0, 10);
        const lately = games.filter(g => g.recentMinutes).sort((a, b) => b.recentMinutes - a.recentMinutes).slice(0, 3);
        const steamImg = g => `<img src="https://cdn.akamai.steamstatic.com/steam/apps/${g.appid}/header.jpg" alt="" loading="lazy" data-app-img="${g.appid}">`;
        box.innerHTML = `<div style="display:flex;flex-direction:column;gap:18px">
          <div class="tiles">
            <div class="tile c-game"><span>All time</span><b>${num(Math.round(total / 60))} h</b><small>on Steam</small></div>
            <div class="tile c-game"><span>Last 2 weeks</span><b>${time(recent * 60)}</b><small>${lately.length ? esc(lately.map(g => g.name).join(', ')) : 'nothing played'}</small></div>
            <div class="tile c-game"><span>Library</span><b>${num(games.length)}</b><small>${num(played.length)} played · ${num(games.length - played.length)} never launched</small></div>
            ${player?.level != null ? `<div class="tile c-game"><span>Steam level</span><b>${num(player.level)}</b><small>${esc(player.playing ? 'Playing ' + player.playing : player.name || '')}</small></div>` : ''}
          </div>
          <h2 class="sec">Most played <a href="/#/games" data-link>All games →</a></h2>
          <div class="top games">${top.map((g, i) => `<a href="/#/games" data-link><span class="rank">${i + 1}</span>${steamImg(g)}
            <span><b>${esc(g.name)}</b><small>${num(Math.round(g.minutes / 60))} h${total ? ` · ${Math.round(g.minutes / total * 100)}%` : ''}</small></span></a>`).join('')}</div></div>`;
      } catch (error) { box.innerHTML = `<div class="card empty"><p>Couldn't load Steam: ${esc(error.message)}</p></div>`; }
    };
    // Japanese: Anki reviews (from Anki desktop through the PC's Sekai), words looked up and cards made in Sekai.
    loaders.japanese = async () => {
      const box = root.querySelector('[data-ja]');
      try {
        const j = await window.omViews.api('/api/lang/stats');
        const anki = j.anki, reviews = new Map((anki?.days || []).map(([d, n]) => [d, n]));
        const look = new Map(j.days.map(d => [d.day, d.lookups + d.scans])), made = new Map(j.added.map(d => [d.day, d.n]));
        const last = (m, n) => Array.from({ length: n }, (_, i) => m.get(step(j.today, -i)) || 0).reduce((a, b) => a + b, 0);
        let streak = 0; for (let i = reviews.get(j.today) ? 0 : 1; reviews.get(step(j.today, -i)); i++) streak++;
        if (!anki && !j.totals.cards && !j.totals.lookups) {
          box.innerHTML = '<div class="card empty"><p>Look up words while you read (Settings → Japanese &amp; Anki) and your Japanese numbers show up here.</p><a class="btn" href="/settings">Set it up</a></div>';
          return;
        }
        box.innerHTML = `<div style="display:flex;flex-direction:column;gap:18px">
          <div class="tiles">
            ${anki ? `<div class="tile"><span>Anki reviews today</span><b>${num(reviews.get(j.today) || 0)}</b><small>${num(last(reviews, 7))} in the last 7 days</small></div>
            <div class="tile"><span>Review streak</span><b>${num(streak)} day${streak === 1 ? '' : 's'}</b><small>${anki.due ? `${num(anki.due)} due in ${esc(anki.deck)}` : 'nothing due'}</small></div>
            <div class="tile"><span>${esc(anki.deck)} deck</span><b>${num(anki.deckCards ?? 0)}</b><small>${num(anki.mature)} mature · ${num(anki.newCards ?? 0)} new</small></div>` : ''}
            <div class="tile"><span>Words looked up</span><b>${num(j.totals.lookups)}</b><small>${num(last(look, 7))} in the last 7 days${j.totals.scans ? ` · ${num(j.totals.scans)} manga scans` : ''}</small></div>
            <div class="tile"><span>Cards made in Sekai</span><b>${num(j.totals.cards)}</b><small>${num(last(made, 7))} in the last 7 days</small></div>
          </div>
          <div class="card"><div class="ch"><h2>Last 30 days</h2><div class="seg" data-jam>${anki ? '<button data-m="reviews" class="on">Reviews</button>' : ''}<button data-m="lookups"${anki ? '' : ' class="on"'}>Look-ups</button><button data-m="cards">Cards made</button></div></div>
            <div class="bars" data-jbars></div><div class="axis"><span>${short(step(j.today, -29))}</span><span>${short(step(j.today, -15))}</span><span>Today</span></div></div>
          ${anki ? `<p class="note">Anki numbers updated ${short(new Date(anki.at).toISOString().slice(0, 10))}, from Anki on your PC.</p>` : '<p class="note">Anki review numbers show up here once your PC\'s Sekai sees Anki open with the AnkiConnect add-on.</p>'}</div>`;
        const maps = { reviews, lookups: look, cards: made }, label = { reviews: 'reviews', lookups: 'look-ups', cards: 'cards' };
        const draw = m => {
          const values = Array.from({ length: 30 }, (_, i) => { const d = step(j.today, i - 29); return { d, v: maps[m].get(d) || 0 }; });
          const max = Math.max(1, ...values.map(x => x.v));
          box.querySelector('[data-jbars]').innerHTML = values.map(({ d, v }) => `<div class="${v ? '' : 'zero'}" style="height:${Math.max(3, (v / max) * 100)}%" title="${short(d)}: ${v} ${label[m]}"></div>`).join('');
        };
        draw(anki ? 'reviews' : 'lookups');
        box.querySelector('[data-jam]').addEventListener('click', e => {
          const b = e.target.closest('button'); if (!b) return;
          for (const x of box.querySelectorAll('[data-jam] button')) x.classList.toggle('on', x === b);
          draw(b.dataset.m);
        });
      } catch (error) { box.innerHTML = `<div class="card empty"><p>Couldn't load your Japanese numbers: ${esc(error.message)}</p></div>`; }
    };
    // Music: Spotify top artists, tracks and genres for a chosen period, and what you played lately.
    loaders.music = async () => {
      const box = root.querySelector('[data-spotify]');
      const sp = window.omSpotify;
      if (!sp || !sp.signedIn() || !sp.hasScopes('user-top-read', 'user-read-recently-played')) {
        const again = sp?.signedIn();
        box.innerHTML = `<div class="card empty"><p>${again
          ? "Reconnect Spotify once to let Sekai see your top artists, top tracks and what you've played recently."
          : sp?.configured() ? "Connect Spotify to see your top artists, top tracks and what you've played recently." : 'Set up Spotify in the music player first (the music note button), then come back here.'}</p>
          ${again || sp?.configured() ? `<button class="btn" data-sp-connect>${again ? 'Reconnect' : 'Connect'} Spotify</button>` : ''}</div>`;
        box.querySelector('[data-sp-connect]')?.addEventListener('click', () => sp.connect());
        return;
      }
      box.innerHTML = `<div style="display:flex;flex-direction:column;gap:18px"><div class="ch" style="margin:0"><h2 style="font-size:15px;margin:0">Your listening</h2><div class="seg" data-range><button data-r="short_term" class="on">4 weeks</button><button data-r="medium_term">6 months</button><button data-r="long_term">All time</button></div></div><div data-sp style="display:flex;flex-direction:column;gap:18px"></div></div>`;
      const body = box.querySelector('[data-sp]');
      const ago = t => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 60 ? `${Math.max(1, m)}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
      const img = list => list?.length ? `<img src="${esc(list[list.length > 1 ? 1 : 0].url)}" alt="" loading="lazy">` : '<span class="ph"></span>';
      const by = t => esc(t.artists.map(a => a.name).join(', '));
      let recent = null;
      async function show(range) {
        body.innerHTML = '<p class="note">Loading…</p>';
        try {
          const [artists, tracks] = await Promise.all([sp.get(`/me/top/artists?time_range=${range}&limit=20`), sp.get(`/me/top/tracks?time_range=${range}&limit=10`)]);
          recent = recent || await sp.get('/me/player/recently-played?limit=50').catch(() => ({ items: [] }));
          const genres = {};
          for (const a of artists.items || []) for (const g of a.genres || []) genres[g] = (genres[g] || 0) + 1;
          const topGenres = Object.entries(genres).sort((a, b) => b[1] - a[1]).slice(0, 12);
          const plays = recent.items || [];
          const recentMin = plays.reduce((a, p) => a + (p.track?.duration_ms || 0), 0) / 60000;
          const a0 = artists.items?.[0], t0 = tracks.items?.[0];
          if (!a0 && !t0) { body.innerHTML = '<div class="card empty"><p>Spotify has nothing for this period yet.</p></div>'; return; }
          body.innerHTML = `
            <div class="tiles">
              <div class="tile c-music"><span>Top artist</span><b class="sm">${esc(a0?.name || '—')}</b><small>${esc(a0?.genres?.slice(0, 2).join(', ') || ' ')}</small></div>
              <div class="tile c-music"><span>Top track</span><b class="sm">${esc(t0?.name || '—')}</b><small>${t0 ? by(t0) : ' '}</small></div>
              <div class="tile c-music"><span>Recent listening</span><b>${time(recentMin * 60)}</b><small>${plays.length ? `last ${plays.length} plays, since ${ago(plays[plays.length - 1].played_at)}` : 'nothing yet'}</small></div>
            </div>
            <div class="card"><div class="ch"><h2>Top artists</h2></div><div class="artists">${(artists.items || []).slice(0, 12).map((a, i) => `<a href="${esc(a.external_urls?.spotify || '#')}" target="_blank" rel="noopener">${img(a.images)}<b>${i + 1}. ${esc(a.name)}</b><small>${esc((a.genres || []).slice(0, 2).join(', ') || ' ')}</small></a>`).join('')}</div>
              ${topGenres.length ? `<div class="ch" style="margin-top:18px"><h2>Top genres</h2></div><div class="chips">${topGenres.map(([g, n]) => `<span><b>${esc(g)}</b> · ${n}</span>`).join('')}</div>` : ''}</div>
            <div class="grid2">
              <div><h2 class="sec" style="margin:0 0 12px">Top tracks</h2><div class="top music" style="grid-template-columns:1fr">${(tracks.items || []).map((t, i) => `<a href="${esc(t.external_urls?.spotify || '#')}" target="_blank" rel="noopener"><span class="rank">${i + 1}</span>${img(t.album?.images)}<span><b>${esc(t.name)}</b><small>${by(t)}</small></span></a>`).join('')}</div></div>
              <div><h2 class="sec" style="margin:0 0 12px">Recently played</h2><div class="top music" style="grid-template-columns:1fr">${plays.slice(0, 10).map(p => `<a href="${esc(p.track.external_urls?.spotify || '#')}" target="_blank" rel="noopener">${img(p.track.album?.images)}<span><b>${esc(p.track.name)}</b><small>${by(p.track)} · ${ago(p.played_at)}</small></span></a>`).join('') || '<p class="note">Nothing yet.</p>'}</div></div>
            </div>`;
        } catch (error) { body.innerHTML = `<div class="card empty"><p>Couldn't load Spotify: ${esc(error.message)}</p></div>`; }
      }
      box.querySelector('[data-range]').addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        for (const x of box.querySelectorAll('[data-range] button')) x.classList.toggle('on', x === b);
        show(b.dataset.r);
      });
      show('short_term');
    };
    let first = 'overview';
    try { first = localStorage.getItem(TAB) || first; } catch { /* */ }
    showTab(first);
    root.addEventListener('click', e => {
      const a = e.target.closest('a[data-link]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); window.omViews.go(a.getAttribute('href'));
    });

    // Goals
    const GOALS = [
      ['minutesDay', 'Reading time today', 'minutes a day', v => Math.round(r.seconds.today / 60), v => `${v} min`],
      ['chaptersWeek', 'Chapters, last 7 days', 'chapters a week', () => r.chapters.week, v => `${v}`],
      ['chaptersMonth', 'Chapters this month', 'chapters a month', () => r.chapters.month, v => `${v}`],
      ['episodesWeek', 'Episodes, last 7 days', 'episodes a week', () => stats.episodesWeek || 0, v => `${v}`],
    ];
    const goalsBox = root.querySelector('[data-goals]');
    const drawGoals = (editing = false) => {
      const g = stats.goals || {};
      const set = GOALS.filter(([k]) => g[k] > 0);
      goalsBox.innerHTML = (set.length ? `<div class="goals">${set.map(([k, label, , now, fmt]) => {
          const v = now(), target = g[k], pct = Math.min(100, v / target * 100);
          return `<div class="goal ${v >= target ? 'done' : ''}"><div class="lbl"><b>${label}</b><span>${fmt(v)} / ${fmt(target)}</span></div>
            <div class="track"><i style="width:${pct.toFixed(1)}%"></i></div><small>${v >= target ? 'Goal reached 🎉' : `${fmt(target - v)} to go`}</small></div>`;
        }).join('')}</div>` : (editing ? '' : '<p class="note">Set a goal, like 20 chapters a week or 30 minutes a day, and track it here.</p>'))
        + (editing ? `<form class="goalform card">${GOALS.map(([k, , unit]) => `<label>${unit[0].toUpperCase() + unit.slice(1)}<input class="txt" type="number" min="0" name="${k}" value="${g[k] || ''}" placeholder="No goal"></label>`).join('')}
            <div class="rowx"><button class="btn" type="submit">Save goals</button><button class="btn" type="button" data-cancel>Cancel</button></div></form>` : '');
      const form = goalsBox.querySelector('form');
      if (!form) return;
      form.querySelector('[data-cancel]').addEventListener('click', () => drawGoals(false));
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const body = {};
        for (const [k] of GOALS) { const v = Math.round(Number(form.elements[k].value) || 0); if (v > 0) body[k] = v; }
        try { stats.goals = (await window.omViews.api('/api/stats/goals', { method: 'PUT', body })).goals; drawGoals(false); }
        catch (error) { form.insertAdjacentHTML('beforeend', `<p class="err">${esc(error.message)}</p>`); }
      });
    };
    drawGoals();
    root.querySelector('[data-edit-goals]').addEventListener('click', () => drawGoals(true));

    // Lifetime numbers from AniList, when this browser is connected.
    try {
      const status = await window.omViews.api('/api/anilist/status');
      if (!status.connected || !root.isConnected) return;
      const v = await window.omViews.api('/api/anilist/viewer-stats');
      const a = v.statistics?.anime || {}, m = v.statistics?.manga || {};
      const who = root.querySelector('[data-who]');
      who.innerHTML = `${v.avatar?.large ? `<img src="${esc(v.avatar.large)}" alt="">` : ''}<div><h1>Stats</h1></div>`;
      const genreChips = list => (list || []).slice(0, 12).map(g => `<span><b>${esc(g.genre)}</b> · ${g.count}</span>`).join('');
      const link = `<a class="more" href="${esc(v.siteUrl)}" target="_blank" rel="noopener">${esc(v.name)} on AniList ↗</a>`;
      const am = root.querySelector('[data-al-anime]');
      am.hidden = false;
      am.innerHTML = `<div class="card"><div class="ch"><h2>All time on AniList</h2>${link}</div>
        <div class="tiles" style="margin-bottom:16px">
          <div class="tile c-anime"><span>Anime</span><b>${num(a.count)}</b><small>${num(a.episodesWatched)} episodes</small></div>
          <div class="tile c-anime"><span>Time watching</span><b>${(a.minutesWatched / 1440 || 0).toFixed(1)} days</b><small>${num(Math.round((a.minutesWatched || 0) / 60))} hours</small></div>
          <div class="tile c-anime"><span>Mean score</span><b>${a.meanScore || '—'}</b><small>out of 100</small></div>
        </div><div class="chips">${genreChips(a.genres)}</div></div>`;
      const mm = root.querySelector('[data-al-manga]');
      mm.hidden = false;
      mm.innerHTML = `<div class="card"><div class="ch"><h2>All time on AniList</h2>${link}</div>
        <div class="tiles" style="margin-bottom:16px">
          <div class="tile c-read"><span>Manga</span><b>${num(m.count)}</b><small>${num(m.volumesRead)} volumes</small></div>
          <div class="tile c-read"><span>Chapters</span><b>${num(m.chaptersRead)}</b><small>across AniList</small></div>
          <div class="tile c-read"><span>Mean score</span><b>${m.meanScore || '—'}</b><small>out of 100</small></div>
        </div><div class="chips">${genreChips(m.genres)}</div></div>`;
    } catch { /* AniList is optional */ }
  }

  const register = () => window.omViews.register({ id: 'stats', prefix: '/stats', title: 'Stats', mount });
  // Backups live in Settings (they're a setting, not a stat).
  const addBackups = () => window.omViews.onPage(l => l.pathname === '/settings', async main => {
    const cards = main?.querySelectorAll('.settings-card');
    if (!cards?.length || main.querySelector('.om-bk') || main.dataset.omBk) return;
    main.dataset.omBk = '1';
    const box = document.createElement('section');
    box.className = 'settings-card om-bk';
    const esc = window.omViews.esc, api = window.omViews.api;
    const draw = async note => {
      try {
        const b = await api('/api/backups');
        const last = b.backups[0];
        box.innerHTML = `<h2>Backups</h2>
          <p class="settings-description">Daily copies of your library, progress, history, stats and anime list, saved in <code>${esc(b.folder)}</code>. Add a second folder, such as OneDrive, so a copy survives if this PC doesn't.</p>
          <p>${last ? `Last backup: <b>${new Date(last.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</b> · ${b.backups.length} kept (newest ${b.keep})` : 'No backups yet. The first one is made a minute after Sekai starts.'}</p>
          <div class="row"><input type="text" data-extra placeholder="Also copy to, e.g. C:\\Users\\you\\OneDrive\\Sekai backups" value="${esc(b.extraDir)}">
          <button class="button button-outline" data-save-extra>Save folder</button><button class="button button-primary" data-now>Back up now</button></div>
          ${b.lastError ? `<p style="color:var(--danger)">${esc(b.lastError)}</p>` : ''}${note ? `<p class="settings-description">${esc(note)}</p>` : ''}`;
        box.querySelector('[data-now]').onclick = async () => { try { await api('/api/backups/now', { method: 'POST' }); draw('Backed up ✓'); } catch (error) { draw(error.message); } };
        box.querySelector('[data-save-extra]').onclick = async () => {
          try { await api('/api/backups/settings', { method: 'PUT', body: { extraDir: box.querySelector('[data-extra]').value } }); draw('Saved. The next backup is copied there too.'); }
          catch (error) { draw(error.message); }
        };
      } catch (error) { box.textContent = error.message; }
    };
    await draw();
    delete main.dataset.omBk;
    if (!main.isConnected || main.querySelector('.om-bk')) return;
    const all = main.querySelectorAll('.settings-card:not(.om-bk)');
    all[all.length - 1].after(box);
  });
  if (window.omViews) { register(); addBackups(); } else addEventListener('DOMContentLoaded', () => { register(); addBackups(); });
})();
