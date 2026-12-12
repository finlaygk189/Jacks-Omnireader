// Jacks-Omnireader: Games tab (Steam). Profile, recently played, your library by hours,
// and achievements per game with how rare each one is.
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const img = id => `https://cdn.akamai.steamstatic.com/steam/apps/${id}/header.jpg`;
  const hours = m => m >= 600 ? `${Math.round(m / 60).toLocaleString('en-GB')} h` : m >= 60 ? `${(m / 60).toFixed(1)} h` : `${m} min`;

  const css = document.createElement('style');
  css.textContent = `
    .om-gm h1{font-size:28px;margin:4px 0 14px}
    .om-gm .note{color:var(--muted);font-size:13px}
    .om-gm .err{color:var(--danger);font-size:13px}
    .om-gm .me{display:flex;gap:16px;align-items:center;padding:16px;border:1px solid var(--border);border-radius:12px;background:var(--surface);margin-bottom:22px;flex-wrap:wrap}
    .om-gm .me img{width:64px;height:64px;border-radius:10px}
    .om-gm .me h2{margin:0 0 4px;font-size:20px}
    .om-gm .me .tiles{display:flex;gap:10px;margin-left:auto;flex-wrap:wrap}
    .om-gm .me .tiles span{padding:8px 12px;border-radius:9px;background:var(--surface-raised);font-size:12px;color:var(--muted)}
    .om-gm .me .tiles b{display:block;color:var(--text);font-size:17px}
    .om-gm .dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#57cbde;margin-right:6px}
    .om-gm section{margin:0 0 28px}
    .om-gm h3.sec{font-size:17px;margin:0 0 12px}
    .om-gm .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:14px}
    .om-gm .g{display:block;text-align:left;padding:0;border:1px solid var(--border);border-radius:10px;overflow:hidden;background:var(--surface);color:inherit;font:inherit;cursor:pointer}
    .om-gm .g:hover,.om-gm .g.on{border-color:var(--accent)}
    .om-gm .g img{width:100%;aspect-ratio:460/215;object-fit:cover;display:block;background:var(--surface-raised)}
    .om-gm .g div{padding:9px 11px}
    .om-gm .g b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-gm .g small{color:var(--muted);font-size:12px}
    .om-gm .bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px}
    .om-gm .bar input{flex:1;min-width:200px;width:auto}
    .om-gm .btn{padding:9px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
    .om-gm .btn.primary{background:var(--accent);border-color:var(--accent);color:#0b0c0e}
    .om-gm .setup{max-width:720px;padding:18px;border:1px solid var(--border);border-radius:12px;background:var(--surface)}
    .om-gm .setup ol{color:var(--muted);font-size:13px;line-height:1.8;padding-left:18px}
    .om-gm .setup label{display:flex;flex-direction:column;gap:6px;font-size:13px;margin:12px 0}
    .om-gm .ach{position:fixed;inset:0;z-index:2000;background:#000c;display:flex;justify-content:flex-end}
    .om-gm .ach .panel{width:min(560px,100%);height:100%;overflow:auto;background:var(--bg);border-left:1px solid var(--border);padding:0 0 30px}
    .om-gm .ach .top img{width:100%;display:block}
    .om-gm .ach .head{padding:16px 20px;display:flex;gap:12px;align-items:center}
    .om-gm .ach .head h2{margin:0;font-size:19px;flex:1}
    .om-gm .ach .meter{height:8px;border-radius:99px;background:var(--surface-raised);overflow:hidden;margin:0 20px 6px}
    .om-gm .ach .meter i{display:block;height:100%;background:var(--accent)}
    .om-gm .ach .list{padding:8px 20px}
    .om-gm .a{display:flex;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid var(--border-subtle)}
    .om-gm .a img{width:48px;height:48px;border-radius:6px;flex:none}
    .om-gm .a.locked{opacity:.55}
    .om-gm .a b{display:block;font-size:13px}
    .om-gm .a small{color:var(--muted);font-size:12px}
    .om-gm .a .r{margin-left:auto;text-align:right;font-size:12px;color:var(--muted);white-space:nowrap}
    .om-gm .a .rare{color:#f0b429;font-weight:700}
  `;
  document.head.appendChild(css);

  function setup(root, status, message) {
    root.innerHTML = `<span class="eyebrow">PLAY</span><h1>Games</h1>
      <div class="setup"><b>Connect Steam</b>
        <ol><li>Get a free Steam Web API key at <a href="https://steamcommunity.com/dev/apikey" target="_blank" rel="noopener">steamcommunity.com/dev/apikey</a> (sign in with Steam, domain name can be <code>localhost</code>).</li>
          <li>Make sure your Steam profile's <b>Game details</b> are set to Public (Steam → Edit Profile → Privacy Settings), or games and achievements can't be read.</li>
          <li>Paste the key and your profile link below. The key stays on this PC.</li></ol>
        <label>Steam Web API key<input data-key type="password" autocomplete="off" placeholder="${status.hasKey ? 'Saved (leave blank to keep it)' : '32 letters and numbers'}"></label>
        <label>Your Steam profile link, custom URL name or SteamID<input data-profile placeholder="https://steamcommunity.com/id/yourname" value="${esc(status.steamId || '')}"></label>
        <button class="btn primary" type="button" data-save>Connect</button> <span class="note" data-msg>${esc(message || '')}</span>
        <p class="note" style="margin-top:14px">PlayStation has no public API, so it can't be connected safely.</p></div>`;
    root.querySelector('[data-save]').addEventListener('click', async () => {
      const msg = root.querySelector('[data-msg]');
      msg.textContent = 'Connecting…';
      const apiKey = root.querySelector('[data-key]').value.trim();
      try {
        await api('/api/games/settings', { method: 'PUT', body: { ...(apiKey ? { apiKey } : {}), profile: root.querySelector('[data-profile]').value } });
        mount(root.parentElement, '', new URLSearchParams(), root);
      } catch (error) { msg.textContent = error.message; msg.className = 'err'; }
    });
  }

  async function openGame(root, game) {
    const layer = document.createElement('div');
    layer.className = 'ach';
    layer.innerHTML = `<div class="panel"><div class="top"><img src="${img(game.appid)}" alt="" data-app-img="${game.appid}"></div><div class="head"><h2>${esc(game.name)}</h2><button class="btn" type="button" data-close>Close</button></div>
      <p class="note" style="padding:0 20px">${hours(game.minutes)} played${game.lastPlayed ? ` · last played ${new Date(game.lastPlayed).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</p>
      <div data-body><p class="note" style="padding:0 20px">Loading achievements…</p></div></div>`;
    const close = () => { layer.remove(); removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    layer.addEventListener('click', e => { if (e.target === layer || e.target.closest('[data-close]')) close(); });
    addEventListener('keydown', onKey);
    root.append(layer);
    try {
      const a = await api(`/api/games/achievements/${game.appid}`);
      const body = layer.querySelector('[data-body]');
      if (!a.total) { body.innerHTML = '<p class="note" style="padding:0 20px">This game has no Steam achievements.</p>'; return; }
      const pct = Math.round(a.unlocked / a.total * 100);
      body.innerHTML = `<p style="padding:0 20px;margin:6px 0"><b>${a.unlocked} / ${a.total}</b> achievements · ${pct}%</p><div class="meter"><i style="width:${pct}%"></i></div>
        <div class="list">${a.achievements.map(x => `<div class="a ${x.unlocked ? '' : 'locked'}"><img src="${esc(x.icon)}" alt="" loading="lazy">
          <div><b>${esc(x.name)}</b><small>${esc(x.description)}</small></div>
          <div class="r">${x.rarity != null ? `<span class="${x.rarity < 10 ? 'rare' : ''}">${x.rarity.toFixed(1)}% of players</span>` : ''}${x.unlockedAt ? `<br>${new Date(x.unlockedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</div></div>`).join('')}</div>`;
    } catch (error) { layer.querySelector('[data-body]').innerHTML = `<p class="err" style="padding:0 20px">${esc(error.message)}</p>`; }
  }

  // Newer games keep their artwork under store_item_assets; fall back to that, then hide.
  document.addEventListener('error', e => {
    const im = e.target;
    if (!(im instanceof HTMLImageElement) || !im.dataset.appImg) return;
    const id = im.dataset.appImg, step = Number(im.dataset.step || 0);
    const next = [`https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/header.jpg`, `/api/games/art/${id}`][step];
    if (next) { im.dataset.step = String(step + 1); im.src = next; } else im.style.visibility = 'hidden';
  }, true);

  async function mount(host, _path, _params, reuse) {
    const root = reuse || document.createElement('div');
    root.className = 'om-gm';
    if (!reuse) host.append(root);
    root.innerHTML = '<span class="eyebrow">PLAY</span><h1>Games</h1><p class="note">Loading…</p>';
    let status;
    try { status = await api('/api/games/status'); } catch (error) { root.innerHTML += `<p class="err">${esc(error.message)}</p>`; return; }
    if (!status.configured) return setup(root, status);
    let data;
    try { data = await api('/api/games/summary'); } catch (error) { return setup(root, status, error.message); }
    if (!root.isConnected) return;
    const p = data.player, games = data.games;
    const total = games.reduce((t, g) => t + g.minutes, 0), fortnight = games.reduce((t, g) => t + g.recentMinutes, 0);
    const played = games.filter(g => g.minutes > 0).length;
    const state = { q: '', sort: 'recent' };
    const card = g => `<button class="g" type="button" data-app="${g.appid}"><img src="${img(g.appid)}" alt="" loading="lazy" data-app-img="${g.appid}">
      <div><b>${esc(g.name)}</b><small>${hours(g.minutes)}${g.recentMinutes ? ` · ${hours(g.recentMinutes)} in the last 2 weeks` : ''}</small></div></button>`;
    root.innerHTML = `<span class="eyebrow">PLAY</span><h1>Games</h1>
      <div class="me"><img src="${esc(p.avatar)}" alt=""><div><h2><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a></h2>
        <span class="note">${p.playing ? `<span class="dot"></span>Playing ${esc(p.playing)}` : p.online ? '<span class="dot"></span>Online' : 'Offline'}${p.level != null ? ` · Steam level ${p.level}` : ''}</span></div>
        <div class="tiles"><span><b>${games.length.toLocaleString('en-GB')}</b>games</span><span><b>${played}</b>played</span><span><b>${hours(total)}</b>total</span><span><b>${hours(fortnight)}</b>last 2 weeks</span></div></div>
      ${data.private ? '<p class="err">Your Steam game details look private, so games and achievements can\'t be read. Set Game details to Public in Steam\'s privacy settings.</p>' : ''}
      ${data.recent.length ? `<section><h3 class="sec">Recently played</h3><div class="grid">${data.recent.map(r => card({ ...games.find(g => g.appid === r.appid), ...r })).join('')}</div></section>` : ''}
      <section><h3 class="sec">Your games</h3><div class="bar"><input type="search" placeholder="Filter games…" aria-label="Filter games">
        <select aria-label="Sort"><option value="recent">Last played</option><option value="hours">Most played</option><option value="name">A–Z</option></select>
        <button class="btn" type="button" data-change>Change Steam account</button></div><div class="grid" data-all></div></section>
      <p class="note">Click a game for its achievements. Data from Steam, refreshed every 10 minutes.</p>`;
    const all = root.querySelector('[data-all]');
    const draw = () => {
      const q = state.q.toLowerCase();
      const list = games.filter(g => !q || g.name.toLowerCase().includes(q)).sort(
        state.sort === 'hours' ? (a, b) => b.minutes - a.minutes : state.sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || b.minutes - a.minutes);
      all.innerHTML = list.slice(0, 120).map(card).join('') + (list.length > 120 ? `<p class="note">Showing 120 of ${list.length}. Filter to find others.</p>` : '');
    };
    draw();
    root.querySelector('input[type=search]').addEventListener('input', e => { state.q = e.target.value; draw(); });
    root.querySelector('select').addEventListener('change', e => { state.sort = e.target.value; draw(); });
    root.querySelector('[data-change]').addEventListener('click', () => setup(root, status));
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-app]');
      if (!b) return;
      const g = games.find(x => String(x.appid) === b.dataset.app) || data.recent.find(x => String(x.appid) === b.dataset.app);
      if (g) openGame(root, g);
    });
  }
  const register = () => window.omViews.register({ id: 'games', prefix: '/games', title: 'Games', mount });
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
