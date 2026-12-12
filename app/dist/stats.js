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
    .om-st .who{display:flex;align-items:center;gap:12px;margin-bottom:8px}
    .om-st .who img{width:44px;height:44px;border-radius:50%;object-fit:cover}
    .om-st .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:26px}
    .om-st .tile{padding:16px;border:1px solid var(--border);border-radius:10px;background:var(--surface)}
    .om-st .tile b{display:block;font-size:24px;margin:6px 0 2px;color:var(--text)}
    .om-st .tile span,.om-st .tile small{color:var(--muted);font-size:12px}
    .om-st .tile small{display:block;margin-top:2px}
    .om-st section{margin:0 0 30px}
    .om-st h2{font-size:17px;margin:0 0 12px;display:flex;align-items:center;gap:10px}
    .om-st .card{padding:16px;border:1px solid var(--border);border-radius:10px;background:var(--surface)}
    .om-st .two{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px}
    .om-st .bars{display:flex;align-items:flex-end;gap:3px;height:140px}
    .om-st .bars div{flex:1;min-width:2px;background:var(--accent);border-radius:3px 3px 0 0;opacity:.85;position:relative}
    .om-st .bars div:hover{opacity:1;outline:1px solid var(--text)}
    .om-st .bars div.zero{background:var(--border);height:2px!important;opacity:.6}
    .om-st .axis{display:flex;justify-content:space-between;color:var(--subtle);font-size:11px;margin-top:6px}
    .om-st .heat{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,1fr);gap:3px;overflow-x:auto;padding-bottom:4px}
    .om-st .heat i{width:12px;height:12px;border-radius:3px;background:var(--surface-raised);display:block}
    .om-st .rows .row{display:flex;align-items:center;gap:10px;margin:8px 0;font-size:13px}
    .om-st .rows .row .lbl{width:90px;color:var(--muted);text-transform:capitalize;flex:none}
    .om-st .rows .row .track{flex:1;height:8px;background:var(--surface-raised);border-radius:99px;overflow:hidden}
    .om-st .rows .row .track i{display:block;height:100%;background:var(--accent)}
    .om-st .rows .row .n{width:64px;text-align:right;color:var(--muted);flex:none}
    .om-st .top{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px}
    .om-st .top a{display:flex;gap:12px;align-items:center;padding:10px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:inherit;text-decoration:none}
    .om-st .top a:hover{border-color:var(--accent)}
    .om-st .top img,.om-st .top .ph{display:block;width:46px;height:66px;border-radius:6px;object-fit:cover;background:var(--surface-raised);flex:none}
    .om-st .top b{display:block;font-size:14px;margin-bottom:4px}
    .om-st .top small{color:var(--muted);font-size:12px}
    .om-st .top.games img{width:107px;height:50px}
    .om-st .artists{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:14px;margin-bottom:18px}
    .om-st .artists a{color:inherit;text-decoration:none;text-align:center;font-size:13px}
    .om-st .artists img,.om-st .artists .ph{display:block;width:100%;aspect-ratio:1;border-radius:50%;object-fit:cover;background:var(--surface-raised);margin-bottom:8px}
    .om-st .artists small{display:block;color:var(--muted);font-size:11px}
    .om-st .top.music img{width:56px;height:56px}
    .om-st .chips{display:flex;flex-wrap:wrap;gap:6px}
    .om-st .chips span{padding:4px 10px;border:1px solid var(--border);border-radius:99px;font-size:12px;color:var(--muted)}
    .om-st .rank{color:var(--subtle);font-weight:700;width:18px;text-align:center;flex:none}
    .om-st .seg{display:inline-flex;gap:2px;margin-left:auto;padding:3px;border:1px solid var(--border);border-radius:99px}
    .om-st .seg button{border:0;background:none;color:var(--muted);font:inherit;font-size:12px;padding:4px 10px;border-radius:99px;cursor:pointer}
    .om-st .seg button.on{background:var(--accent-soft);color:var(--accent)}
    .om-st .chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
    .om-st .chips span{padding:4px 10px;border-radius:99px;background:var(--surface-raised);font-size:12px;color:var(--muted)}
    .om-st .note{color:var(--subtle);font-size:12px;margin-top:8px}
    .om-st .err{color:var(--danger)}
    .om-st .goals{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}
    .om-st .goal{padding:14px 16px;border:1px solid var(--border);border-radius:10px;background:var(--surface)}
    .om-st .goal .lbl{display:flex;justify-content:space-between;font-size:13px;margin-bottom:8px}
    .om-st .goal .lbl span{color:var(--muted)}
    .om-st .goal .track{height:8px;border-radius:99px;background:var(--surface-raised);overflow:hidden}
    .om-st .goal .track i{display:block;height:100%;background:var(--accent);border-radius:99px;transition:width .4s}
    .om-st .goal.done .track i{background:var(--green)}
    .om-st .goal small{display:block;margin-top:6px;color:var(--muted);font-size:12px}
    .om-st form.goalform{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;margin-top:12px}
    .om-st form.goalform label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)}
    .om-st input.txt{padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-raised);color:var(--text);font:inherit}
    .om-st .btn{display:inline-flex;align-items:center;gap:6px;padding:8px 13px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
    .om-st .btn:hover{border-color:var(--accent)}
    .om-st .rowx{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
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
    root.innerHTML = `
      <span class="eyebrow">YOUR PROFILE</span>
      <div class="who" data-who><h1>Stats</h1></div>
      <p class="sub">Local library · ${since} Chapter counts include everything you've read in OmniReader.</p>
      <div class="tiles">
        <div class="tile"><span>Today</span><b>${time(r.seconds.today)}</b><small>${num(r.chapters.today)} chapters</small></div>
        <div class="tile"><span>Last 7 days</span><b>${time(r.seconds.week)}</b><small>${num(r.chapters.week)} chapters</small></div>
        <div class="tile"><span>This month</span><b>${time(r.seconds.month)}</b><small>${num(r.chapters.month)} chapters</small></div>
        <div class="tile"><span>All time reading</span><b>${time(r.seconds.all)}</b><small>${r.estimatedEarlierSeconds ? `+ about ${time(r.estimatedEarlierSeconds)} before tracking` : 'tracked'}</small></div>
        <div class="tile"><span>Chapters read</span><b>${num(r.chapters.all)}</b><small>${num(r.chapters.completed)} finished · ${num(r.series)} series</small></div>
        <div class="tile"><span>Streak</span><b>${stats.streak.current} day${stats.streak.current === 1 ? '' : 's'}</b><small>Best: ${stats.streak.longest} day${stats.streak.longest === 1 ? '' : 's'}</small></div>
        <div class="tile"><span>Anime watched</span><b>${num(stats.anime.episodes)} eps</b><small>about ${time(stats.anime.minutes * 60)} · ${num(stats.anime.titles)} shows</small></div>
      </div>
      <section><h2>Goals <button class="btn" data-edit-goals style="margin-left:auto">Edit goals</button></h2><div data-goals></div></section>
      <section><h2>Last 30 days <div class="seg" data-metric><button data-m="seconds" class="on">Time</button><button data-m="chapters">Chapters</button><button data-m="episodes">Episodes</button></div></h2>
        <div class="card"><div class="bars" data-bars></div><div class="axis"><span>${short(step(stats.today, -29))}</span><span>${short(step(stats.today, -15))}</span><span>Today</span></div></div></section>
      <section><h2>Activity this year</h2><div class="card"><div class="heat" data-heat></div><p class="note">Each square is a day: darker means more reading or watching.</p></div></section>
      <div class="two">
        <section><h2>When you read</h2><div class="card"><div class="bars" data-hours style="height:110px"></div><div class="axis"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div></div></section>
        <section><h2>What you read</h2><div class="card rows" data-formats></div></section>
      </div>
      <section><h2>Top series</h2><div class="top" data-top></div></section>
      <section data-anime-top hidden><h2>Top anime</h2><div class="top" data-atop></div></section>
      <section data-games hidden></section>
      <section data-spotify hidden></section>
      <section data-anilist hidden></section>
      <section data-backups><h2>Backups</h2><div class="card" data-bk>Loading…</div></section>`;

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
      root.querySelector('[data-anime-top]').hidden = false;
      root.querySelector('[data-atop]').innerHTML = stats.anime.top.map((t, i) => `<a href="/#/anime/${t.mediaId}" data-link><span class="rank">${i + 1}</span>${cover(t.coverUrl)}
        <span><b>${esc(t.title)}</b><small>${t.progress}${t.episodes ? '/' + t.episodes : ''} episodes · about ${time(t.minutes * 60)}</small></span></a>`).join('');
    }
    // Gaming: Steam totals and most-played, when Steam is connected (details live on Games).
    (async () => {
      const box = root.querySelector('[data-games]');
      try {
        if (!(await window.omViews.api('/api/games/status')).configured) return;
        const { games = [] } = await window.omViews.api('/api/games/summary');
        const total = games.reduce((a, g) => a + g.minutes, 0), recent = games.reduce((a, g) => a + g.recentMinutes, 0);
        const played = games.filter(g => g.minutes > 0);
        const top = [...played].sort((a, b) => b.minutes - a.minutes).slice(0, 6);
        box.hidden = false;
        box.innerHTML = `<h2>Gaming · <a href="/#/games" data-link style="color:var(--accent);font-size:14px">All games →</a></h2>
          <div class="tiles">
            <div class="tile"><span>Last 2 weeks</span><b>${time(recent * 60)}</b><small>on Steam</small></div>
            <div class="tile"><span>All time playing</span><b>${num(Math.round(total / 60))} h</b><small>${num(played.length)} of ${num(games.length)} games played</small></div>
          </div>
          <div class="top games">${top.map((g, i) => `<a href="/#/games" data-link><span class="rank">${i + 1}</span><img src="https://cdn.akamai.steamstatic.com/steam/apps/${g.appid}/header.jpg" alt="" loading="lazy" data-app-img="${g.appid}">
            <span><b>${esc(g.name)}</b><small>${num(Math.round(g.minutes / 60))} hours</small></span></a>`).join('')}</div>`;
      } catch { /* Steam not reachable: leave the section out */ }
    })();
    // Music: Spotify top artists, tracks and genres for a chosen period, and what you played lately.
    (async () => {
      const box = root.querySelector('[data-spotify]');
      const sp = window.omSpotify;
      if (!sp) return;
      box.hidden = false;
      const head = `<h2>Music · Spotify <div class="seg" data-range><button data-r="short_term" class="on">4 weeks</button><button data-r="medium_term">6 months</button><button data-r="long_term">All time</button></div></h2>`;
      if (!sp.signedIn() || !sp.hasScopes('user-top-read', 'user-read-recently-played')) {
        const again = sp.signedIn();
        box.innerHTML = `<h2>Music · Spotify</h2><div class="card"><p style="margin:0 0 10px">${again
          ? "Reconnect Spotify once to let OmniReader see your top artists, top tracks and what you've played recently."
          : sp.configured() ? 'Connect Spotify to see your top artists, top tracks and what you\'ve played recently.' : 'Set up Spotify in the music player first (the music note button), then come back here.'}</p>
          ${again || sp.configured() ? `<button class="btn" data-sp-connect>${again ? 'Reconnect' : 'Connect'} Spotify</button>` : ''}</div>`;
        box.querySelector('[data-sp-connect]')?.addEventListener('click', () => sp.connect());
        return;
      }
      box.innerHTML = head + '<div data-sp>Loading…</div>';
      const body = box.querySelector('[data-sp]');
      const ago = t => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 60 ? `${Math.max(1, m)}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
      const img = (list, cls = '') => list?.length ? `<img src="${esc(list[list.length > 1 ? 1 : 0].url)}" alt="" loading="lazy">` : `<span class="ph ${cls}"></span>`;
      let recent = null;
      async function show(range) {
        body.innerHTML = '<p class="note">Loading…</p>';
        try {
          const [artists, tracks] = await Promise.all([sp.get(`/me/top/artists?time_range=${range}&limit=20`), sp.get(`/me/top/tracks?time_range=${range}&limit=10`)]);
          recent = recent || await sp.get('/me/player/recently-played?limit=50').catch(() => ({ items: [] }));
          const genres = {};
          for (const a of artists.items || []) for (const g of a.genres || []) genres[g] = (genres[g] || 0) + 1;
          const topGenres = Object.entries(genres).sort((a, b) => b[1] - a[1]).slice(0, 10);
          const plays = recent.items || [];
          const recentMin = plays.reduce((a, p) => a + (p.track?.duration_ms || 0), 0) / 60000;
          const a0 = artists.items?.[0], t0 = tracks.items?.[0];
          body.innerHTML = !a0 && !t0 ? '<p class="note">Spotify has nothing for this period yet.</p>' : `
            <div class="tiles">
              <div class="tile"><span>Top artist</span><b style="font-size:20px">${esc(a0?.name || '—')}</b><small>${esc(a0?.genres?.[0] || '')}</small></div>
              <div class="tile"><span>Top track</span><b style="font-size:20px">${esc(t0?.name || '—')}</b><small>${esc(t0?.artists?.map(a => a.name).join(', ') || '')}</small></div>
              <div class="tile"><span>Last ${plays.length} plays</span><b>${time(recentMin * 60)}</b><small>${plays.length ? 'since ' + ago(plays[plays.length - 1].played_at) : 'nothing yet'}</small></div>
            </div>
            <div class="artists">${(artists.items || []).slice(0, 12).map((a, i) => `<a href="${esc(a.external_urls?.spotify || '#')}" target="_blank" rel="noopener">${img(a.images)}<b>${i + 1}. ${esc(a.name)}</b><small>${esc((a.genres || []).slice(0, 2).join(', '))}</small></a>`).join('')}</div>
            ${topGenres.length ? `<h2 style="font-size:15px;margin-top:0">Top genres</h2><div class="chips" style="margin-bottom:18px">${topGenres.map(([g, n]) => `<span>${esc(g)} · ${n}</span>`).join('')}</div>` : ''}
            <h2 style="font-size:15px">Top tracks</h2>
            <div class="top music" style="margin-bottom:18px">${(tracks.items || []).map((t, i) => `<a href="${esc(t.external_urls?.spotify || '#')}" target="_blank" rel="noopener"><span class="rank">${i + 1}</span>${img(t.album?.images)}<span><b>${esc(t.name)}</b><small>${esc(t.artists.map(a => a.name).join(', '))} · ${esc(t.album?.name || '')}</small></span></a>`).join('')}</div>
            ${plays.length ? `<h2 style="font-size:15px">Recently played</h2><div class="top music">${plays.slice(0, 8).map(p => `<a href="${esc(p.track.external_urls?.spotify || '#')}" target="_blank" rel="noopener">${img(p.track.album?.images)}<span><b>${esc(p.track.name)}</b><small>${esc(p.track.artists.map(a => a.name).join(', '))} · ${ago(p.played_at)}</small></span></a>`).join('')}</div>` : ''}`;
        } catch (error) { body.innerHTML = `<p class="note">Couldn't load Spotify: ${esc(error.message)}</p>`; }
      }
      box.querySelector('[data-range]').addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        for (const x of box.querySelectorAll('[data-range] button')) x.classList.toggle('on', x === b);
        show(b.dataset.r);
      });
      show('short_term');
    })();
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

    // Backups
    const bk = root.querySelector('[data-bk]');
    const drawBackups = async note => {
      try {
        const b = await window.omViews.api('/api/backups');
        const last = b.backups[0];
        bk.innerHTML = `<p style="margin:0 0 10px">${last ? `Last backup: <b>${new Date(last.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</b> · ${b.backups.length} kept (newest ${b.keep})` : 'No backups yet. The first one is made a minute after OmniReader starts.'}</p>
          <p class="note" style="margin:0 0 12px">Daily copies of your library, progress, history, stats and anime list, saved in <code>${esc(b.folder)}</code>. Add a second folder, such as OneDrive, so a copy survives if this PC doesn't.</p>
          <div class="rowx"><input class="txt" data-extra style="flex:1;min-width:260px" placeholder="Also copy to, e.g. C:\Users\you\OneDrive\OmniReader backups" value="${esc(b.extraDir)}">
          <button class="btn" data-save-extra>Save folder</button><button class="btn" data-now>Back up now</button></div>
          ${b.lastError ? `<p class="err" style="margin:8px 0 0">${esc(b.lastError)}</p>` : ''}${note ? `<p class="note" style="margin:8px 0 0">${esc(note)}</p>` : ''}`;
        bk.querySelector('[data-now]').addEventListener('click', async () => { try { await window.omViews.api('/api/backups/now', { method: 'POST' }); drawBackups('Backed up ✓'); } catch (error) { drawBackups(error.message); } });
        bk.querySelector('[data-save-extra]').addEventListener('click', async () => {
          try { await window.omViews.api('/api/backups/settings', { method: 'PUT', body: { extraDir: bk.querySelector('[data-extra]').value } }); drawBackups('Saved. The next backup is copied there too.'); }
          catch (error) { drawBackups(error.message); }
        });
      } catch (error) { bk.textContent = error.message; }
    };
    drawBackups();

    // Lifetime numbers from AniList, when this browser is connected.
    try {
      const status = await window.omViews.api('/api/anilist/status');
      if (!status.connected || !root.isConnected) return;
      const v = await window.omViews.api('/api/anilist/viewer-stats');
      const a = v.statistics?.anime || {}, m = v.statistics?.manga || {};
      const who = root.querySelector('[data-who]');
      who.innerHTML = `${v.avatar?.large ? `<img src="${esc(v.avatar.large)}" alt="">` : ''}<div><h1>Stats</h1></div>`;
      const box = root.querySelector('[data-anilist]');
      box.hidden = false;
      box.innerHTML = `<h2>All-time on AniList · <a href="${esc(v.siteUrl)}" target="_blank" rel="noopener" style="color:var(--accent);font-size:14px">${esc(v.name)} ↗</a></h2>
        <div class="tiles">
          <div class="tile"><span>Anime</span><b>${num(a.count)}</b><small>${num(a.episodesWatched)} episodes</small></div>
          <div class="tile"><span>Time watching</span><b>${(a.minutesWatched / 1440 || 0).toFixed(1)} days</b><small>${a.meanScore ? 'Mean score ' + a.meanScore : ''}</small></div>
          <div class="tile"><span>Manga</span><b>${num(m.count)}</b><small>${num(m.chaptersRead)} chapters</small></div>
          <div class="tile"><span>Manga mean score</span><b>${m.meanScore || '—'}</b><small>${num(m.volumesRead)} volumes</small></div>
        </div>
        <div class="two"><div class="card"><b>Top anime genres</b><div class="chips">${(a.genres || []).map(g => `<span>${esc(g.genre)} · ${g.count}</span>`).join('')}</div></div>
        <div class="card"><b>Top manga genres</b><div class="chips">${(m.genres || []).map(g => `<span>${esc(g.genre)} · ${g.count}</span>`).join('')}</div></div></div>`;
    } catch { /* AniList is optional */ }
  }

  const register = () => window.omViews.register({ id: 'stats', prefix: '/stats', title: 'Stats', mount });
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
