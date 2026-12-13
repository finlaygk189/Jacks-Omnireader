// Sekai Wrapped: your year in reading, watching, gaming and music, with an image to share.
// AniList gives the year's chapters and episodes; Steam and Trakt only report all-time totals,
// and Spotify's longest range is roughly the past year, so those are labelled as such.
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const num = n => Number(n || 0).toLocaleString('en-GB');
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const css = document.createElement('style');
  css.textContent = `
    .om-wr{--c1:#7c5cff;--c2:#ff5c8a;--c3:#ffb35c}
    .om-wr .hero{position:relative;overflow:hidden;border-radius:20px;padding:44px 40px;margin-bottom:22px;background:linear-gradient(135deg,var(--c1),var(--c2) 55%,var(--c3));color:#fff}
    .om-wr .hero .kicker{display:block;font-size:12px;font-weight:700;letter-spacing:.16em;opacity:.85;margin-bottom:10px}
    .om-wr .hero h1{font-size:clamp(34px,5vw,64px);line-height:1.05;margin:0 0 10px;color:#fff}
    .om-wr .hero p{margin:0;font-size:16px;opacity:.9;max-width:640px}
    .om-wr .hero .yr{position:absolute;right:28px;bottom:-30px;font-size:clamp(90px,16vw,220px);font-weight:900;opacity:.16;letter-spacing:-6px;line-height:1}
    .om-wr .hero .acts{display:flex;gap:10px;margin-top:22px;flex-wrap:wrap}
    .om-wr .hero button,.om-wr .hero select{border:0;border-radius:99px;padding:10px 18px;font:inherit;font-size:13px;font-weight:700;cursor:pointer;background:#fff;color:#2a1640;min-height:0}
    .om-wr .hero select{background:#ffffff2e;color:#fff}
    .om-wr .hero select option{color:#000}
    .om-wr .big{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:22px}
    @container (max-width:800px){.om-wr .big{grid-template-columns:repeat(2,minmax(0,1fr))}}
    .om-wr{container-type:inline-size}
    .om-wr .stat{padding:22px 20px;border-radius:16px;background:var(--surface);border:1px solid var(--border)}
    .om-wr .stat b{display:block;font-size:clamp(28px,3.4vw,46px);line-height:1.05;font-weight:800;background:linear-gradient(120deg,var(--c1),var(--c2));-webkit-background-clip:text;background-clip:text;color:transparent}
    .om-wr .stat span{display:block;margin-top:8px;color:var(--muted);font-size:13px}
    .om-wr .grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:18px;margin-bottom:22px}
    .om-wr .card{padding:22px;border-radius:16px;background:var(--surface);border:1px solid var(--border);min-width:0}
    .om-wr .card h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:0 0 16px}
    .om-wr .rank{display:flex;flex-direction:column;gap:12px}
    .om-wr .rank a{display:flex;gap:14px;align-items:center;color:inherit;text-decoration:none;min-width:0}
    .om-wr .rank i{font-style:normal;font-size:22px;font-weight:800;width:26px;color:var(--subtle);flex:none}
    .om-wr .rank a:first-child i{color:var(--c2)}
    .om-wr .rank img{width:46px;height:66px;border-radius:7px;object-fit:cover;background:var(--surface-raised);flex:none}
    .om-wr .rank img.sq{height:46px;border-radius:50%}
    .om-wr .rank img.wide{width:98px;height:46px;border-radius:6px}
    .om-wr .rank b{display:block;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-wr .rank small{color:var(--muted);font-size:12px}
    .om-wr .months{display:flex;align-items:flex-end;gap:6px;height:150px}
    .om-wr .months div{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end}
    .om-wr .months i{display:block;width:100%;border-radius:6px 6px 2px 2px;background:linear-gradient(180deg,var(--c2),var(--c1));min-height:3px}
    .om-wr .months div.top i{background:linear-gradient(180deg,var(--c3),var(--c2))}
    .om-wr .months small{font-size:11px;color:var(--subtle)}
    .om-wr .chips{display:flex;flex-wrap:wrap;gap:8px}
    .om-wr .chips span{padding:8px 14px;border-radius:99px;background:var(--surface-raised);font-weight:600;font-size:14px}
    .om-wr .chips span:first-child{background:linear-gradient(120deg,var(--c1),var(--c2));color:#fff}
    .om-wr .note{color:var(--muted);font-size:12px}
    .om-wr .err{color:var(--danger);font-size:13px}
  `;
  document.head.appendChild(css);

  const settle = p => p.then(v => v, () => null);
  async function spotifyYear() {
    const sp = window.omSpotify;
    if (!sp?.signedIn() || !sp.hasScopes('user-top-read')) return null;
    const [artists, tracks] = await Promise.all([sp.get('/me/top/artists?time_range=long_term&limit=5'), sp.get('/me/top/tracks?time_range=long_term&limit=5')]);
    return { artists: artists.items || [], tracks: tracks.items || [] };
  }

  async function mount(host, _path, params) {
    const root = document.createElement('div');
    root.className = 'page-enter om-wr';
    host.append(root);
    const now = new Date();
    const year = Number(params.get('year')) || now.getFullYear();
    root.innerHTML = `<div class="hero"><span class="kicker">SEKAI WRAPPED</span><h1>Your ${year}</h1><p>Putting your year together…</p><div class="yr">${year}</div></div>`;
    const today = window.omViews.today(now);
    const [al, stats, steam, spotify, trakt] = await Promise.all([
      settle(api(`/api/anilist/wrapped?year=${year}`)),
      settle(api(`/api/stats?today=${today}&offset=${-now.getTimezoneOffset()}`)),
      settle(api('/api/games/status').then(s => s.configured ? api('/api/games/summary') : null)),
      settle(year === now.getFullYear() ? spotifyYear() : Promise.resolve(null)),
      settle(api('/api/trakt/status').then(s => s.configured ? api('/api/trakt/summary') : null)),
    ]);
    if (!root.isConnected) return;
    if (!al) { root.querySelector('.hero p').textContent = 'Connect AniList in Settings to build your Wrapped.'; return; }

    const hoursWatched = Math.round(al.minutes / 60);
    const readMinutes = Math.round((stats?.reading?.seconds?.year || 0) / 60);
    const games = steam?.games ? [...steam.games].filter(g => g.minutes).sort((a, b) => b.minutes - a.minutes) : [];
    const steamHours = Math.round(games.reduce((t, g) => t + g.minutes, 0) / 60);
    const maxMonth = Math.max(1, ...al.months.map(m => m.episodes + m.chapters));
    const topGenre = al.genres[0]?.genre;
    const headline = al.busiestMonth != null ? `${MONTHS[al.busiestMonth]} was your biggest month${topGenre ? `, and ${topGenre} was your genre` : ''}.` : 'Here’s how it went.';
    const rank = (items, line, img = 'img') => `<div class="rank">${items.map((x, i) => `<a ${x.href ? `href="${esc(x.href)}" ${x.ext ? 'target="_blank" rel="noopener"' : 'data-go'}` : ''}><i>${i + 1}</i>${x.image ? `<img class="${img}" src="${esc(x.image)}" alt="" loading="lazy">` : ''}<span style="min-width:0"><b>${esc(x.title)}</b><small>${esc(line(x))}</small></span></a>`).join('')}</div>`;

    root.innerHTML = `
      <div class="hero"><span class="kicker">SEKAI WRAPPED</span>
        <h1>${esc(al.user.name)}'s ${year}</h1><p>${esc(headline)}</p>
        <div class="acts"><button type="button" data-save>Save as image</button>
          <select data-year aria-label="Year">${[now.getFullYear(), now.getFullYear() - 1, now.getFullYear() - 2].map(y => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
        <div class="yr">${year}</div></div>
      <div class="big">
        <div class="stat"><b>${num(al.chapters)}</b><span>chapters read</span></div>
        <div class="stat"><b>${num(al.episodes)}</b><span>episodes watched · about ${num(hoursWatched)} hours</span></div>
        <div class="stat"><b>${num(al.completed.anime + al.completed.manga)}</b><span>series finished (${num(al.completed.anime)} anime, ${num(al.completed.manga)} manga)</span></div>
        <div class="stat"><b>${num(al.titles.anime + al.titles.manga)}</b><span>different titles on the go</span></div>
      </div>
      <div class="grid2">
        ${al.topManga.length ? `<div class="card"><h2>Top reads</h2>${rank(al.topManga.map(m => ({ ...m, image: m.cover, href: `/open/anilist/${m.id}?q=${encodeURIComponent(m.title)}` })), m => `${num(m.count)} chapters`)}</div>` : ''}
        ${al.topAnime.length ? `<div class="card"><h2>Top watches</h2>${rank(al.topAnime.map(m => ({ ...m, image: m.cover, href: `/#/anime/${m.id}` })), m => `${num(m.count)} episodes`)}</div>` : ''}
      </div>
      <div class="grid2">
        <div class="card"><h2>Your year, month by month</h2><div class="months">${al.months.map((m, i) => `<div class="${i === al.busiestMonth ? 'top' : ''}" title="${MONTHS[i]}: ${num(m.chapters)} chapters, ${num(m.episodes)} episodes"><i style="height:${Math.round((m.episodes + m.chapters) / maxMonth * 100)}%"></i><small>${MONTHS[i][0]}</small></div>`).join('')}</div></div>
        ${al.genres.length ? `<div class="card"><h2>Your genres</h2><div class="chips">${al.genres.map(g => `<span>${esc(g.genre)}</span>`).join('')}</div>
          ${readMinutes ? `<p class="note" style="margin-top:18px">Sekai has timed ${num(readMinutes)} minutes of reading this year (it started timing on ${esc(stats.trackingSince || '')}).</p>` : ''}</div>` : ''}
      </div>
      <div class="grid2">
        ${spotify?.artists?.length ? `<div class="card"><h2>On repeat · Spotify, past year</h2>${rank(spotify.artists.map(a => ({ title: a.name, image: a.images?.[1]?.url || a.images?.[0]?.url, href: a.external_urls?.spotify, ext: 1, genres: a.genres })), a => (a.genres || []).slice(0, 2).join(', ') || 'Artist', 'sq')}
          ${spotify.tracks[0] ? `<p class="note" style="margin-top:14px">Top song: <b>${esc(spotify.tracks[0].name)}</b> by ${esc(spotify.tracks[0].artists.map(a => a.name).join(', '))}</p>` : ''}</div>` : ''}
        ${games.length ? `<div class="card"><h2>Most played · Steam, all time</h2>${rank(games.slice(0, 5).map(g => ({ title: g.name, image: `https://cdn.akamai.steamstatic.com/steam/apps/${g.appid}/header.jpg`, href: '/#/games', minutes: g.minutes })), g => `${num(Math.round(g.minutes / 60))} hours`, 'wide')}
          <p class="note" style="margin-top:14px">${num(steamHours)} hours across ${num(games.length)} games. Steam only shares all-time totals, not a single year.</p></div>` : ''}
        ${trakt ? `<div class="card"><h2>Films & TV · Trakt, all time</h2><div class="big" style="grid-template-columns:1fr 1fr;margin:0"><div class="stat"><b>${num(trakt.stats.movies.watched)}</b><span>films</span></div><div class="stat"><b>${num(trakt.stats.episodes.watched)}</b><span>TV episodes</span></div></div></div>` : ''}
      </div>
      <p class="note">Chapters and episodes come from your AniList activity in ${year}, including what Stremio logged there.</p>`;

    root.querySelector('[data-year]').addEventListener('change', e => window.omViews.go(`/#/wrapped?year=${e.target.value}`));
    root.querySelector('[data-save]').addEventListener('click', () => saveImage({ year, al, hoursWatched, spotify, games, steamHours }));
    root.addEventListener('click', e => { const a = e.target.closest('a[data-go]'); if (a && !e.ctrlKey && !e.metaKey) { e.preventDefault(); window.omViews.go(a.getAttribute('href')); } });
  }

  // A 1080×1920 story image, drawn with text only (cover art from other sites can't go into a saved canvas).
  function saveImage({ year, al, hoursWatched, spotify, games }) {
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
    const g = c.getContext('2d');
    const bg = g.createLinearGradient(0, 0, 1080, 1920); bg.addColorStop(0, '#7c5cff'); bg.addColorStop(.55, '#ff5c8a'); bg.addColorStop(1, '#ffb35c');
    g.fillStyle = bg; g.fillRect(0, 0, 1080, 1920);
    g.fillStyle = 'rgba(255,255,255,.12)'; g.font = '900 420px system-ui,sans-serif'; g.fillText(String(year).slice(2), 420, 1880);
    g.fillStyle = '#fff';
    g.font = '700 40px system-ui,sans-serif'; g.fillText('SEKAI WRAPPED', 80, 150);
    g.font = '900 92px system-ui,sans-serif'; g.fillText(`${al.user.name}'s ${year}`.slice(0, 22), 80, 260);
    const big = (value, label, y) => { g.font = '900 120px system-ui,sans-serif'; g.fillText(value, 80, y); g.font = '600 38px system-ui,sans-serif'; g.fillText(label, 80, y + 54); };
    big(num(al.chapters), 'chapters read', 470);
    big(num(al.episodes), `episodes watched · ${num(hoursWatched)} hours`, 680);
    const list = (title, items, y) => {
      g.font = '700 34px system-ui,sans-serif'; g.globalAlpha = .85; g.fillText(title.toUpperCase(), 80, y); g.globalAlpha = 1;
      items.slice(0, 3).forEach((t, i) => { g.font = `${i ? 600 : 800} ${i ? 44 : 52}px system-ui,sans-serif`; g.fillText(`${i + 1}. ${t}`.slice(0, 34), 80, y + 70 + i * 66); });
    };
    let y = 880;
    if (al.topManga.length) { list('Top reads', al.topManga.map(m => m.title), y); y += 300; }
    if (al.topAnime.length) { list('Top watches', al.topAnime.map(m => m.title), y); y += 300; }
    if (spotify?.artists?.length && y < 1500) { list('On repeat', spotify.artists.map(a => a.name), y); y += 300; }
    else if (games.length && y < 1500) { list('Most played', games.map(x => x.name), y); y += 300; }
    if (al.genres[0]) { g.font = '700 40px system-ui,sans-serif'; g.fillText(`Genre of the year: ${al.genres[0].genre}`, 80, Math.min(y + 20, 1800)); }
    c.toBlob(async blob => {
      const file = new File([blob], `Sekai Wrapped ${year}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ files: [file], title: `Sekai Wrapped ${year}` }); return; } catch { /* fall back to download */ } }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/png');
  }

  const register = () => window.omViews.register({ id: 'wrapped', prefix: '/wrapped', title: 'Wrapped', mount });
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
