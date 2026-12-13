// Sekai: Films & TV from Trakt (non-anime shows and films; Stremio can scrobble to Trakt).
// Part of My library (Everything / Books / Shows / Films & TV). Setup lives on this page.
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const num = n => Number(n || 0).toLocaleString('en-GB');
  const hours = m => m >= 120 ? `${num(Math.round(m / 60))} h` : `${num(m)} min`;
  const ago = t => { const d = Math.round((Date.now() - Date.parse(t)) / 86400_000); return d < 1 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const ICON = {
    tv: '<rect width="20" height="15" x="2" y="7" rx="2"/><polyline points="17 2 12 7 7 2"/>',
    film: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18M3 7.5h4M3 12h18M3 16.5h4M17 3v18M17 7.5h4M17 16.5h4"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  };
  const svg = (k, s = 22) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

  const css = document.createElement('style');
  css.textContent = `
    .om-films .setup{max-width:720px;padding:18px;border:1px solid var(--border);border-radius:12px;background:var(--surface)}
    .om-films .setup ol{color:var(--muted);font-size:13px;line-height:1.8;padding-left:18px}
    .om-films .setup label{display:flex;flex-direction:column;gap:6px;font-size:13px;margin:12px 0}
    .om-films .note{color:var(--muted);font-size:13px}
    .om-films .err{color:var(--danger);font-size:13px}
    .om-films .cover .ph{display:flex;align-items:center;justify-content:center;height:100%;padding:12px;text-align:center;color:var(--muted);font-size:13px;font-weight:600;background:linear-gradient(160deg,var(--surface-raised),var(--surface))}
    .om-films .hist{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:10px}
    .om-films .hist a{display:flex;gap:12px;align-items:center;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:inherit;text-decoration:none;min-width:0}
    .om-films .hist a:hover{border-color:var(--accent)}
    .om-films .hist img,.om-films .hist .ph{width:40px;height:60px;border-radius:5px;object-fit:cover;background:var(--surface-raised);flex:none}
    .om-films .hist b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-films .hist small{color:var(--muted);font-size:12px}
    .om-films .foot{margin-top:24px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
  `;
  document.head.appendChild(css);

  function setup(root, status, message) {
    root.innerHTML = `<div class="page-heading"><div><span class="eyebrow">YOUR LIBRARY</span><h1>Films & TV</h1><p>Non-anime shows and films, from Trakt.</p></div></div>
      <div class="setup"><b>Connect Trakt</b>
        <ol><li>Make a free account at <a href="https://trakt.tv" target="_blank" rel="noopener">trakt.tv</a>. To log what you watch in Stremio automatically, open Stremio → Settings → <b>Trakt</b> and connect it there.</li>
          <li>Go to <a href="https://trakt.tv/oauth/applications/new" target="_blank" rel="noopener">trakt.tv/oauth/applications/new</a>, name it <b>Sekai</b>, and use <code>urn:ietf:wg:oauth:2.0:oob</code> as the Redirect URI. Save, then copy the <b>Client ID</b> (not the secret).</li>
          <li>Keep your Trakt profile public (Settings → Privacy) so Sekai can read your history.</li></ol>
        <label>Trakt username<input data-user placeholder="the part after trakt.tv/users/" value="${esc(status?.username || '')}"></label>
        <label>Client ID<input data-client autocomplete="off" placeholder="64 letters and numbers"></label>
        <button class="button button-primary" type="button" data-save>Connect</button> <span class="note" data-msg>${esc(message || '')}</span></div>`;
    root.querySelector('[data-save]').addEventListener('click', async () => {
      const msg = root.querySelector('[data-msg]');
      msg.className = 'note'; msg.textContent = 'Connecting…';
      try {
        await api('/api/trakt/settings', { method: 'PUT', body: { username: root.querySelector('[data-user]').value, clientId: root.querySelector('[data-client]').value } });
        mount(root.parentElement, '', new URLSearchParams(), root);
      } catch (error) { msg.textContent = error.message; msg.className = 'err'; }
    });
  }

  const poster = (i, size = '') => i.poster ? `<img alt="" loading="lazy" decoding="async" src="${esc(i.poster)}"${size}>` : '';
  async function mount(host, _path, _params, reuse) {
    const root = reuse || document.createElement('div');
    root.className = 'page-enter om-films';
    if (!reuse) host.append(root);
    root.innerHTML = '<div class="page-heading"><div><span class="eyebrow">YOUR LIBRARY</span><h1>Films & TV</h1><p>Loading…</p></div></div>';
    let status;
    try { status = await api('/api/trakt/status'); } catch (error) { root.innerHTML += `<p class="err">${esc(error.message)}</p>`; return; }
    if (!status.configured) return setup(root, status);
    let data;
    try { data = await api('/api/trakt/summary'); } catch (error) { return setup(root, status, error.message); }
    if (!root.isConnected) return;
    const st = data.stats;
    const state = { tab: 'shows', q: '', sort: 'recent' };
    const draw = () => {
      const q = state.q.toLowerCase();
      const list = (state.tab === 'movies' ? data.movies : data.shows).filter(i => !q || i.title.toLowerCase().includes(q))
        .sort(state.sort === 'title' ? (a, b) => a.title.localeCompare(b.title) : state.sort === 'plays' ? (a, b) => b.plays - a.plays : (a, b) => String(b.last).localeCompare(String(a.last)));
      const body = state.tab === 'history'
        ? (data.history.length ? `<div class="hist">${data.history.map(h => `<a href="${esc(h.url || '#')}" target="_blank" rel="noopener">${h.poster ? `<img src="${esc(h.poster)}" alt="" loading="lazy">` : '<span class="ph"></span>'}
            <span style="min-width:0"><b>${esc(h.title)}</b><small>${h.kind === 'episode' && h.episode ? `S${h.episode.season} E${h.episode.number}${h.episode.title ? ` · ${esc(h.episode.title)}` : ''}` : `Film${h.year ? ` · ${h.year}` : ''}`} · ${ago(h.at)}</small></span></a>`).join('')}</div>`
          : '<div class="empty-state"><h3>Nothing watched yet.</h3><p>Connect Trakt in Stremio, and what you watch will appear here.</p></div>')
        : list.length ? `<div class="book-grid discovery-grid">${list.map(i => `<div class="library-book-card"><a class="book-card" href="${esc(i.url || '#')}" target="_blank" rel="noopener">
            <div class="book-cover-wrap"><div class="cover cover-manga">${poster(i) || `<div class="ph">${esc(i.title)}</div>`}</div>
            <span class="format-chip">${state.tab === 'movies' ? 'Film' : 'TV'}</span><span class="book-hover">${svg('play', 16)} Open on Trakt</span></div>
            <h3>${esc(i.title)}</h3><p>${[i.year, i.plays ? `${num(i.plays)} ${state.tab === 'movies' ? (i.plays === 1 ? 'watch' : 'watches') : (i.plays === 1 ? 'episode' : 'episodes')}` : ''].filter(Boolean).join(' · ')}</p>
            <small class="book-resume">${i.last ? 'Last watched ' + ago(i.last) : ''}</small></a></div>`).join('')}</div>`
          : `<div class="empty-state"><h3>Nothing here yet.</h3><p>${state.q ? 'Try a different search.' : 'Watch something with Trakt connected in Stremio and it will show here.'}</p></div>`;
      root.innerHTML = `<div class="page-heading"><div><span class="eyebrow">YOUR LIBRARY</span><h1>Films & TV</h1><p>From <a href="https://trakt.tv/users/${encodeURIComponent(data.username)}" target="_blank" rel="noopener" style="color:var(--accent)">${esc(data.username)} on Trakt</a>. Anime lives in Shows.</p></div></div>
        <div class="library-summary"><div>${svg('tv')}<strong>${num(st.shows.watched)}</strong><span>Shows</span></div>
          <div>${svg('play')}<strong>${num(st.episodes.watched)}</strong><span>Episodes · ${hours(st.episodes.minutes)}</span></div>
          <div>${svg('film')}<strong>${num(st.movies.watched)}</strong><span>Films · ${hours(st.movies.minutes)}</span></div>
          <div>${svg('clock')}<strong>${hours(st.episodes.minutes + st.movies.minutes)}</strong><span>Watched in total</span></div></div>
        <div class="pill-tabs library-tabs">${[['shows', 'TV shows', data.shows.length], ['movies', 'Films', data.movies.length], ['history', 'Recently watched', data.history.length]]
          .map(([k, n, c]) => `<button type="button" data-tab="${k}" class="${state.tab === k ? 'active' : ''}">${n} <small style="opacity:.6">${c}</small></button>`).join('')}</div>
        ${state.tab === 'history' ? '' : `<div class="library-toolbar"><div class="input-icon">${svg('search', 18)}<input aria-label="Search" placeholder="Search ${state.tab === 'movies' ? 'films' : 'shows'}…" value="${esc(state.q)}"></div>
          <select aria-label="Sort" data-sort><option value="recent">Recently watched</option><option value="plays" ${state.sort === 'plays' ? 'selected' : ''}>Most watched</option><option value="title" ${state.sort === 'title' ? 'selected' : ''}>Title A–Z</option></select></div>`}
        ${body}
        <div class="foot"><span class="note">Data from Trakt, refreshed every 30 minutes.</span><button class="button button-outline" type="button" data-change>Change Trakt account</button></div>`;
      const input = root.querySelector('.input-icon input');
      input?.addEventListener('input', () => { state.q = input.value; const pos = input.selectionStart; draw(); const again = root.querySelector('.input-icon input'); again.focus(); again.setSelectionRange(pos, pos); });
      root.querySelector('[data-sort]')?.addEventListener('change', e => { state.sort = e.target.value; draw(); });
      root.querySelector('[data-change]').addEventListener('click', () => setup(root, status));
    };
    root.addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) { state.tab = t.dataset.tab; state.q = ''; draw(); } });
    draw();
  }

  const register = () => window.omViews.register({ id: 'films', prefix: '/films', title: 'Films & TV', mount });
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
