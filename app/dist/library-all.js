// Jacks-Omnireader: "My library" (manga, novels and anime together) and "My shows"
// (anime only). "My books" is OmniReader's own library page.
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const go = p => window.omViews.go(p);
  // One set of statuses for both: manga uses reading/planned/on-hold, AniList uses CURRENT/PLANNING/PAUSED.
  const GROUPS = [
    ['current', 'In progress', { book: 'Reading', show: 'Watching' }],
    ['planned', 'Plan to', { book: 'Plan to read', show: 'Plan to watch' }],
    ['completed', 'Completed', { book: 'Completed', show: 'Completed' }],
    ['paused', 'On hold', { book: 'On hold', show: 'Paused' }],
    ['dropped', 'Dropped', { book: 'Dropped', show: 'Dropped' }],
  ];
  const bookGroup = { reading: 'current', planned: 'planned', completed: 'completed', 'on-hold': 'paused', dropped: 'dropped' };
  const showGroup = { CURRENT: 'current', REPEATING: 'current', PLANNING: 'planned', COMPLETED: 'completed', PAUSED: 'paused', DROPPED: 'dropped' };

  const css = document.createElement('style');
  css.textContent = `
    .om-lib h1{font-size:28px;margin:4px 0 16px}
    .om-lib .bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:20px}
    .om-lib .pills{display:inline-flex;flex-wrap:wrap;gap:4px;padding:4px;border:1px solid var(--border);border-radius:999px;background:var(--surface)}
    .om-lib .pills button{border:0;background:none;padding:7px 14px;border-radius:999px;color:var(--muted);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
    .om-lib .pills button.on{background:var(--accent-soft);color:var(--accent)}
    .om-lib .pills button small{opacity:.7;margin-left:5px;font-weight:500}
    .om-lib select,.om-lib input{min-height:38px;padding:7px 10px}
    .om-lib input{flex:1;min-width:180px;width:auto}
    .om-lib .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:20px 14px}
    .om-lib .c{display:block;color:inherit;text-decoration:none;min-width:0}
    .om-lib .c .cv{display:block;position:relative;aspect-ratio:2/3;border-radius:9px;overflow:hidden;background:var(--surface-raised);border:1px solid var(--border-subtle)}
    .om-lib .c img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .25s}
    .om-lib .c:hover img{transform:scale(1.04)}
    .om-lib .chip{position:absolute;left:7px;top:7px;padding:2px 7px;border-radius:5px;font-size:10px;font-weight:800;letter-spacing:.04em;white-space:nowrap}
    .om-lib .chip.book{background:#000b;color:#fff}.om-lib .chip.show{background:#3db4f2;color:#04121c}
    .om-lib .prog{position:absolute;left:0;right:0;bottom:0;height:4px;background:#0008}.om-lib .prog i{display:block;height:100%;background:var(--accent)}
    .om-lib .c h3{font-size:13px;margin:8px 0 2px;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    .om-lib .c p{margin:0;color:var(--muted);font-size:12px}
    .om-lib .empty{color:var(--muted);font-size:13px}
    .om-lib .tiles{display:flex;gap:10px;flex-wrap:wrap;margin:-4px 0 18px}
    .om-lib .tiles span{padding:6px 12px;border-radius:999px;background:var(--surface);border:1px solid var(--border);font-size:12px;color:var(--muted)}
    .om-lib .tiles b{color:var(--text)}
  `;
  document.head.appendChild(css);

  async function load(kind) {
    const [books, shows] = await Promise.all([
      kind === 'show' ? { entries: [] } : api('/api/library').catch(() => ({ entries: [] })),
      kind === 'book' ? { entries: [] } : api('/api/anime/list').catch(() => ({ entries: [] })),
    ]);
    const items = [];
    for (const e of books.entries) items.push({
      kind: 'book', group: bookGroup[e.status] || 'planned', title: e.title.title, cover: e.title.coverUrl, format: e.title.format,
      href: `/title/${encodeURIComponent(e.title.id)}`, at: Date.parse(e.lastReadAt || e.updatedAt || e.addedAt || 0) || 0,
      line: e.progress?.chapterNumber != null ? `Chapter ${e.progress.chapterNumber}` : e.progress?.chapterTitle || (e.status === 'planned' ? 'Not started' : ''),
      pct: e.title.chapterCount && e.progress?.chapterNumber ? Math.min(100, e.progress.chapterNumber / e.title.chapterCount * 100) : null,
    });
    for (const e of shows.entries) items.push({
      kind: 'show', group: showGroup[e.status] || 'planned', title: e.title, cover: e.coverUrl, format: e.format,
      href: `/#/anime/${e.mediaId}`, at: e.updatedAt || 0,
      line: e.progress ? `Episode ${e.progress}${e.episodes ? ` of ${e.episodes}` : ''}` : 'Not started',
      pct: e.episodes && e.progress ? Math.min(100, e.progress / e.episodes * 100) : null,
    });
    return items;
  }

  function page(kind, heading, eyebrow) {
    return async (host, _path, params) => {
      const root = document.createElement('div');
      root.className = 'om-lib';
      host.append(root);
      root.innerHTML = `<span class="eyebrow">${eyebrow}</span><h1>${heading}</h1><p class="empty">Loading…</p>`;
      // Bring in AniList changes (e.g. from Stremio) before showing anime.
      if (kind !== 'book') {
        try {
          const status = await api('/api/anilist/status');
          if (status.connected) {
            const sync = api('/api/anilist/anime-list').then(({ entries }) => api('/api/anime/list/import', { method: 'POST', body: { entries, offset: -new Date().getTimezoneOffset() } }));
            await Promise.race([sync, new Promise(r => setTimeout(r, 3000))]);
          }
        } catch { /* optional */ }
      }
      const items = await load(kind);
      if (!root.isConnected) return;
      const state = { group: params.get('status') || 'current', type: 'all', sort: 'recent', q: '' };
      const label = (g, type) => {
        const names = GROUPS.find(x => x[0] === g)[2];
        return kind === 'book' ? names.book : kind === 'show' ? names.show : g === 'current' ? 'Reading & watching' : g === 'planned' ? 'Plan to read & watch' : names.book;
      };
      const draw = () => {
        const counts = Object.fromEntries(GROUPS.map(([g]) => [g, items.filter(i => i.group === g && (state.type === 'all' || i.kind === state.type)).length]));
        const q = state.q.toLowerCase();
        let list = items.filter(i => i.group === state.group && (state.type === 'all' || i.kind === state.type) && (!q || i.title.toLowerCase().includes(q)));
        list = list.sort(state.sort === 'title' ? (a, b) => a.title.localeCompare(b.title) : (a, b) => b.at - a.at);
        const books = items.filter(i => i.kind === 'book').length, shows = items.filter(i => i.kind === 'show').length;
        root.innerHTML = `<span class="eyebrow">${eyebrow}</span><h1>${heading}</h1>
          ${kind === 'all' ? `<div class="tiles"><span><b>${books}</b> manga & novels</span><span><b>${shows}</b> anime</span><span><b>${items.filter(i => i.group === 'completed').length}</b> completed</span></div>` : ''}
          <div class="bar"><div class="pills" data-groups>${GROUPS.map(([g]) => `<button type="button" data-g="${g}" class="${g === state.group ? 'on' : ''}">${esc(label(g))}<small>${counts[g]}</small></button>`).join('')}</div></div>
          <div class="bar">${kind === 'all' ? `<div class="pills" data-types>${[['all', 'Everything'], ['book', 'Manga & novels'], ['show', 'Anime']].map(([t, n]) => `<button type="button" data-t="${t}" class="${t === state.type ? 'on' : ''}">${n}</button>`).join('')}</div>` : ''}
            <input type="search" placeholder="Filter by title…" value="${esc(state.q)}" aria-label="Filter by title">
            <select aria-label="Sort"><option value="recent" ${state.sort === 'recent' ? 'selected' : ''}>Recently active</option><option value="title" ${state.sort === 'title' ? 'selected' : ''}>Title A–Z</option></select></div>
          ${list.length ? `<div class="grid">${list.map(i => `<a class="c" href="${esc(i.href)}" data-go><span class="cv">${i.cover ? `<img src="${esc(i.cover)}" alt="" loading="lazy">` : ''}
            <span class="chip ${i.kind}">${i.kind === 'show' ? 'ANIME' : esc((i.format && i.format !== 'unknown' ? i.format : 'manga').toUpperCase())}</span>${i.pct != null ? `<span class="prog"><i style="width:${i.pct}%"></i></span>` : ''}</span>
            <h3>${esc(i.title)}</h3><p>${esc(i.line)}</p></a>`).join('')}</div>` : '<p class="empty">Nothing here yet.</p>'}`;
        const input = root.querySelector('input');
        input.addEventListener('input', () => { state.q = input.value; const pos = input.selectionStart; draw(); const again = root.querySelector('input'); again.focus(); again.setSelectionRange(pos, pos); });
        root.querySelector('select').addEventListener('change', e => { state.sort = e.target.value; draw(); });
      };
      root.addEventListener('click', e => {
        const g = e.target.closest('[data-g]'), t = e.target.closest('[data-t]'), a = e.target.closest('a[data-go]');
        if (g) { state.group = g.dataset.g; draw(); }
        if (t) { state.type = t.dataset.t; draw(); }
        if (a && !(e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); go(a.getAttribute('href')); }
      });
      draw();
    };
  }
  const register = () => {
    window.omViews.register({ id: 'collection', prefix: '/collection', title: 'My library', mount: page('all', 'My library', 'MANGA, NOVELS & ANIME') });
    window.omViews.register({ id: 'shows', prefix: '/shows', title: 'My shows', mount: page('show', 'My shows', 'ANIME') });
  };
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
