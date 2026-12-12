// Jacks-Omnireader: "My library" (manga, novels and anime together) and "My shows" (anime).
// Built from the same parts as OmniReader's own library page ("My books"): heading, summary
// cards, AniList bar, status tabs, toolbar and cover grid, so the three look and work alike.
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const go = p => window.omViews.go(p);
  const bookGroup = { reading: 'current', planned: 'planned', completed: 'completed', 'on-hold': 'paused', dropped: 'dropped' };
  const showGroup = { CURRENT: 'current', REPEATING: 'current', PLANNING: 'planned', COMPLETED: 'completed', PAUSED: 'paused', DROPPED: 'dropped' };
  const ICON = {
    lib: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
    open: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
    tv: '<rect width="20" height="15" x="2" y="7" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/>',
    done: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  };
  const svg = (name, size = 20) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
  const css = document.createElement('style');
  css.textContent = `.om-lib2 .format-chip.anime{background:#3db4f2;color:#04121c}`;
  document.head.appendChild(css);

  async function syncAniList(kind) {
    const status = await api('/api/anilist/status').catch(() => ({}));
    if (!status.connected) return false;
    const jobs = [];
    if (kind !== 'book') jobs.push(api('/api/anilist/anime-list').then(({ entries }) => api('/api/anime/list/import', { method: 'POST', body: { entries, offset: -new Date().getTimezoneOffset() } })));
    if (kind !== 'show') jobs.push(api('/api/anilist-library/run', { method: 'POST' }));
    await Promise.allSettled(jobs);
    return true;
  }
  async function load(kind) {
    const [books, shows] = await Promise.all([
      kind === 'show' ? { entries: [] } : api('/api/library').catch(() => ({ entries: [] })),
      kind === 'book' ? { entries: [] } : api('/api/anime/list').catch(() => ({ entries: [] })),
    ]);
    const items = [];
    for (const e of books.entries) items.push({
      kind: 'book', group: bookGroup[e.status] || 'planned', title: e.title.title, cover: e.title.coverUrl, format: e.title.format && e.title.format !== 'unknown' ? e.title.format : 'manga',
      href: `/title/${encodeURIComponent(e.title.id)}`, at: Date.parse(e.lastReadAt || e.updatedAt || e.addedAt || 0) || 0, sub: (e.title.authors || []).join(', '),
      line: e.progress?.chapterNumber != null ? `Chapter ${e.progress.chapterNumber}` : e.progress?.chapterTitle || '', units: e.progress?.chapterNumber || 0,
      pct: e.title.chapterCount && e.progress?.chapterNumber ? Math.min(100, e.progress.chapterNumber / e.title.chapterCount * 100) : 0,
    });
    for (const e of shows.entries) items.push({
      kind: 'show', group: showGroup[e.status] || 'planned', title: e.title, cover: e.coverUrl, format: 'anime',
      href: `/#/anime/${e.mediaId}`, at: e.updatedAt || 0, sub: e.format ? e.format.replace('_', ' ') : '',
      line: e.progress ? `Episode ${e.progress}${e.episodes ? ` of ${e.episodes}` : ''}` : '', units: e.progress || 0, minutes: (e.progress || 0) * (e.duration || 24),
      pct: e.episodes && e.progress ? Math.min(100, e.progress / e.episodes * 100) : 0,
    });
    return items;
  }

  function page(kind) {
    const T = kind === 'show'
      ? { eyebrow: 'EVERYTHING YOU WATCH', h1: 'Your shows, all in one place.', noun: ['show', 'shows'], current: 'Watching', planned: 'Plan to watch', paused: 'Paused', all: 'All shows' }
      : { eyebrow: 'EVERYTHING YOU READ AND WATCH', h1: 'Your whole collection.', noun: ['story', 'stories'], current: 'In progress', planned: 'Plan to read & watch', paused: 'On hold', all: 'Everything' };
    return async (host, _path, params) => {
      const root = document.createElement('div');
      root.className = 'page-enter om-lib2';
      host.append(root);
      root.innerHTML = `<div class="page-heading"><div><span class="eyebrow">${T.eyebrow}</span><h1>${T.h1}</h1><p>Loading…</p></div></div>`;
      // Quick AniList refresh first (e.g. episodes watched in Stremio), but never wait long.
      await Promise.race([syncAniList('show').catch(() => false), new Promise(r => setTimeout(r, 3000))]);
      let items = await load(kind === 'show' ? 'show' : 'all');
      if (!root.isConnected) return;
      const state = { group: params.get('status') || 'all', type: '', sort: 'recent', q: '' };
      let synced = new Date();
      const draw = () => {
        const n = g => items.filter(i => (g === 'all' || i.group === g) && (!state.type || (state.type === 'show' ? i.kind === 'show' : i.kind === 'book' && (state.type === 'book' || i.format === state.type)))).length;
        const q = state.q.toLowerCase();
        let list = items.filter(i => (state.group === 'all' || i.group === state.group) && (!state.type || (state.type === 'show' ? i.kind === 'show' : i.kind === 'book' && (state.type === 'book' || i.format === state.type))) && (!q || i.title.toLowerCase().includes(q)));
        list = list.sort(state.sort === 'title' ? (a, b) => a.title.localeCompare(b.title) : state.sort === 'progress' ? (a, b) => b.pct - a.pct || b.units - a.units : (a, b) => b.at - a.at);
        const total = items.length, cur = items.filter(i => i.group === 'current').length, done = items.filter(i => i.group === 'completed').length;
        const fourth = kind === 'show'
          ? `<div>${svg('play')}<strong>${items.reduce((t, i) => t + i.units, 0).toLocaleString('en-GB')}</strong><span>Episodes watched</span></div>`
          : `<div>${svg('clock')}<strong>${items.filter(i => i.group === 'planned').length}</strong><span>Planned</span></div>`;
        const tabs = [['all', T.all], ['current', T.current], ['planned', T.planned], ['completed', 'Completed'], ['paused', T.paused], ['dropped', 'Dropped']];
        const books = items.filter(i => i.kind === 'book').length, shows = items.filter(i => i.kind === 'show').length;
        root.innerHTML = `<div class="page-heading"><div><span class="eyebrow">${T.eyebrow}</span><h1>${T.h1}</h1>
            <p>${kind === 'show' ? `${total} ${total === 1 ? T.noun[0] : T.noun[1]} on your list.` : `${books} manga and novels and ${shows} anime, together.`}</p></div></div>
          <div class="library-summary"><div>${svg(kind === 'show' ? 'tv' : 'lib')}<strong>${total}</strong><span>${kind === 'show' ? 'On your list' : 'In your library'}</span></div>
            <div>${svg(kind === 'show' ? 'play' : 'open')}<strong>${cur}</strong><span>${kind === 'show' ? 'Watching' : 'In progress'}</span></div>
            <div>${svg('done')}<strong>${done}</strong><span>Completed</span></div>${fourth}</div>
          <div class="om-al-bar"><span>Synced with <b>AniList</b> ${synced.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span><button type="button" data-sync>↻ Sync now</button></div>
          <div class="pill-tabs library-tabs">${tabs.map(([g, name]) => `<button type="button" data-g="${g}" class="${g === state.group ? 'active' : ''}">${esc(name)} <small style="opacity:.6">${n(g)}</small></button>`).join('')}</div>
          <div class="library-toolbar"><div class="input-icon">${svg('search', 18)}<input aria-label="Search" placeholder="Search your ${kind === 'show' ? 'shows' : 'library'}…" value="${esc(state.q)}"></div>
            ${kind === 'show' ? '' : `<select aria-label="Filter by type" data-type><option value="">Everything</option><option value="book" ${state.type === 'book' ? 'selected' : ''}>Manga & novels</option>${['manga', 'manhwa', 'manhua', 'novel'].map(f => `<option value="${f}" ${state.type === f ? 'selected' : ''}>${f === 'novel' ? 'Novels' : f[0].toUpperCase() + f.slice(1)}</option>`).join('')}<option value="show" ${state.type === 'show' ? 'selected' : ''}>Anime</option></select>`}
            <select aria-label="Sort" data-sort><option value="recent">Recently active</option><option value="title" ${state.sort === 'title' ? 'selected' : ''}>Title A–Z</option><option value="progress" ${state.sort === 'progress' ? 'selected' : ''}>Progress</option></select></div>
          ${list.length ? `<div class="book-grid discovery-grid">${list.map(i => `<div class="library-book-card"><a class="book-card" href="${esc(i.href)}" data-go>
              <div class="book-cover-wrap"><div class="cover cover-manga">${i.cover ? `<img alt="Cover of ${esc(i.title)}" loading="lazy" decoding="async" src="${esc(i.cover)}">` : ''}</div>
              <span class="format-chip ${i.kind === 'show' ? 'anime' : ''}">${esc(i.format)}</span><div class="book-progress"><span style="width:${i.pct}%"></span></div>
              <span class="book-hover">${svg(i.kind === 'show' ? 'play' : 'open')} ${i.kind === 'show' ? 'Open show' : 'Open title'}</span></div>
              <h3>${esc(i.title)}</h3>${i.sub ? `<p>${esc(i.sub)}</p>` : ''}${i.line ? `<small class="book-resume">${esc(i.line)}</small>` : ''}</a></div>`).join('')}</div>`
            : `<div class="empty-state"><h3>Nothing here yet.</h3><p>${state.q ? 'Try a different search.' : 'Pick another tab, or add something from Discover or the Anime tab.'}</p></div>`}`;
        const input = root.querySelector('.input-icon input');
        input.addEventListener('input', () => { state.q = input.value; const pos = input.selectionStart; draw(); const again = root.querySelector('.input-icon input'); again.focus(); again.setSelectionRange(pos, pos); });
        root.querySelector('[data-sort]').addEventListener('change', e => { state.sort = e.target.value; draw(); });
        root.querySelector('[data-type]')?.addEventListener('change', e => { state.type = e.target.value; draw(); });
      };
      root.addEventListener('click', async e => {
        const g = e.target.closest('[data-g]'), a = e.target.closest('a[data-go]'), sync = e.target.closest('[data-sync]');
        if (g) { state.group = g.dataset.g; draw(); }
        if (sync) {
          sync.disabled = true; sync.textContent = 'Syncing…';
          await syncAniList(kind === 'show' ? 'show' : 'all').catch(() => {});
          items = await load(kind === 'show' ? 'show' : 'all'); synced = new Date(); draw();
        }
        if (a && !(e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); go(a.getAttribute('href')); }
      });
      draw();
    };
  }
  const register = () => {
    window.omViews.register({ id: 'collection', prefix: '/collection', title: 'My library', mount: page('all') });
    window.omViews.register({ id: 'shows', prefix: '/shows', title: 'My shows', mount: page('show') });
  };
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
