// Sekai: "Up next" on Home. One row with what's waiting for you: new chapters of series in
// your library, the next episode of what you're watching, and new uploads from your YouTube channels.
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const go = p => window.omViews.go(p);

  const css = document.createElement('style');
  css.textContent = `
    .om-upnext{margin:0 0 30px}
    .om-upnext .row{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(290px,1fr);gap:14px;overflow-x:auto;padding-bottom:6px;scrollbar-width:thin}
    .om-upnext .u{display:flex;gap:14px;align-items:center;padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:inherit;text-decoration:none;cursor:pointer;min-width:0;text-align:left;font:inherit}
    .om-upnext .u:hover{border-color:var(--accent)}
    .om-upnext .u img,.om-upnext .u .ph{width:56px;height:80px;border-radius:7px;object-fit:cover;flex:none;background:var(--surface-raised)}
    .om-upnext .u.v img{width:128px;height:72px;object-fit:cover}
    .om-upnext .u span.t{min-width:0;flex:1}
    .om-upnext .u small.k{display:block;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;margin-bottom:4px}
    .om-upnext .u.c small.k{color:var(--accent)}.om-upnext .u.e small.k{color:#3db4f2}.om-upnext .u.v small.k{color:#ff5c5c}
    .om-upnext .u b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:14px;line-height:1.3}
    .om-upnext .u small.m{display:block;color:var(--muted);font-size:12px;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  `;
  document.head.appendChild(css);

  const chapterName = c => c.number != null ? `Chapter ${c.number}` : (c.title || 'New chapter');
  const readUrl = (titleId, chapterId) => `/read/${encodeURIComponent(titleId)}/${encodeURIComponent(chapterId)}`;
  const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 60 ? `${Math.max(1, m)}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
  // YouTube gives "3 days ago"-style text; keep uploads from the last week.
  const recent = when => { const m = String(when || '').match(/(\d+)\s*(second|minute|hour|day|week)/i); if (!m) return false; const n = Number(m[1]), u = m[2].toLowerCase(); return u === 'week' ? n <= 1 : u === 'day' ? n <= 7 : true; };

  let cache = null, cacheAt = 0, building = false;
  async function load() {
    if (cache && Date.now() - cacheAt < 90_000) return cache;
    cacheAt = Date.now();
    const [updates, list] = await Promise.all([
      api('/api/updates?limit=60').catch(() => ({ items: [] })),
      api('/api/anime/list').catch(() => ({ entries: [] })),
    ]);
    const chapters = [], seen = new Set();
    for (const i of updates.items || []) if (!i.read && !seen.has(i.titleId)) { seen.add(i.titleId); chapters.push(i); }
    const episodes = (list.entries || []).filter(e => ['CURRENT', 'REPEATING'].includes(e.status) && (!e.episodes || e.progress < e.episodes)).sort((a, b) => b.updatedAt - a.updatedAt);
    cache = { chapters: chapters.slice(0, 6), episodes: episodes.slice(0, 6), videos: cache?.videos || [] };
    return cache;
  }
  async function loadVideos() {
    const prefs = (await api('/api/anime/prefs/youtube').catch(() => ({}))).value;
    const channels = (prefs?.channels || []).slice(0, 5);
    if (!channels.length || !window.omYtChannel) return [];
    const results = await Promise.all(channels.map(c => window.omYtChannel(c.q).catch(() => null)));
    return results.flatMap(r => (r?.videos || []).filter(v => recent(v.when)).slice(0, 2).map(v => ({ ...v, channel: r.channel?.name || v.by }))).slice(0, 6);
  }

  const cards = ({ chapters, episodes, videos }) => {
    // Interleave so each kind gets a look-in at the start of the row.
    const lists = [
      chapters.map(i => `<a class="u c" href="${esc(readUrl(i.titleId, i.chapter.id))}" data-go>${i.coverUrl ? `<img src="${esc(i.coverUrl)}" alt="" loading="lazy">` : '<span class="ph"></span>'}
        <span class="t"><small class="k">New chapter</small><b>${esc(i.title)}</b><small class="m">${esc(chapterName(i.chapter))} · ${ago(i.foundAt)}</small></span></a>`),
      episodes.map(e => `<a class="u e" href="/#/anime/${e.mediaId}" data-go>${e.coverUrl ? `<img src="${esc(e.coverUrl)}" alt="" loading="lazy">` : '<span class="ph"></span>'}
        <span class="t"><small class="k">Next episode</small><b>${esc(e.title)}</b><small class="m">Episode ${e.progress + 1}${e.episodes ? ` of ${e.episodes}` : ''}</small></span></a>`),
      videos.map(v => `<button class="u v" type="button" data-v="${esc(v.id)}" data-t="${esc(v.name)}"><img src="https://i.ytimg.com/vi/${esc(v.id)}/hqdefault.jpg" alt="" loading="lazy">
        <span class="t"><small class="k">New video</small><b>${esc(v.name)}</b><small class="m">${esc([v.channel, v.when].filter(Boolean).join(' · '))}</small></span></button>`),
    ];
    const out = [];
    for (let i = 0; out.length < lists.reduce((t, l) => t + l.length, 0); i++) for (const l of lists) if (l[i]) out.push(l[i]);
    return out.join('');
  };

  function place(dash, box) {
    const anchor = dash.querySelector('.om-hero') || dash.querySelector('.om-switch') || dash.querySelector('.home-search-container');
    if (anchor) anchor.after(box); else dash.prepend(box);
  }
  window.omViews?.onHome?.(async dash => {
    if (location.hash === '#manga') { dash.querySelector('.om-upnext')?.remove(); return; }
    const box0 = dash.querySelector('.om-upnext');
    // Keep it right under the banner even if the banner arrives later.
    if (box0) { const hero = dash.querySelector('.om-hero'); if (hero && hero.nextElementSibling !== box0) hero.after(box0); return; }
    if (building) return;
    building = true;
    try {
      const data = await load();
      if (!dash.isConnected || dash.querySelector('.om-upnext') || location.hash === '#manga') return;
      const box = document.createElement('section');
      box.className = 'om-upnext';
      const draw = () => {
        const any = data.chapters.length + data.episodes.length + data.videos.length;
        box.innerHTML = any ? `<div class="section-heading"><div><span class="eyebrow">FOR YOU</span><h2>Up next</h2></div><a class="text-link" href="/#/updates" data-go>All updates</a></div><div class="row">${cards(data)}</div>` : '';
      };
      draw();
      box.addEventListener('click', e => {
        const v = e.target.closest('[data-v]');
        if (v) { window.omYtPlay?.(v.dataset.v, v.dataset.t); return; }
        const a = e.target.closest('a[data-go]');
        if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault(); go(a.getAttribute('href'));
      });
      place(dash, box);
      if (!data.videos.length) loadVideos().then(videos => { if (!videos.length) return; data.videos = videos; if (cache) cache.videos = videos; if (box.isConnected) draw(); }).catch(() => {});
    } finally { building = false; }
  });
})();
