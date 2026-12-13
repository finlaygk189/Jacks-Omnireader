// Sekai: Ctrl+K (or Cmd+K) quick search. One box for pages, your books and shows, Steam games,
// YouTube channels and Films & TV, plus "search Discover / Anime for …" at the bottom.
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const go = p => window.omViews.go(p);

  const css = document.createElement('style');
  css.textContent = `
    #om-pal{position:fixed;inset:0;z-index:3000;background:#0009;display:flex;align-items:flex-start;justify-content:center;padding:12vh 16px 16px}
    #om-pal .box{width:min(640px,100%);background:var(--surface);border:1px solid var(--border);border-radius:14px;box-shadow:0 24px 70px #000b;overflow:hidden}
    #om-pal .in{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--border-subtle);color:var(--subtle)}
    #om-pal input{flex:1;border:0;background:none;font-size:16px;padding:0;min-height:0;color:var(--text);outline:none}
    #om-pal kbd{font-size:11px;border:1px solid var(--border);border-radius:5px;padding:2px 6px;color:var(--subtle)}
    #om-pal ul{list-style:none;margin:0;padding:6px;max-height:min(60vh,520px);overflow:auto}
    #om-pal li{display:flex;align-items:center;gap:12px;padding:8px 10px;border-radius:9px;cursor:pointer;min-width:0}
    #om-pal li.on{background:var(--accent-soft)}
    #om-pal li.on b{color:var(--accent)}
    #om-pal li .ic{width:30px;height:40px;border-radius:5px;object-fit:cover;flex:none;background:var(--surface-raised);display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:14px}
    #om-pal li .ic.wide{width:60px;height:28px}
    #om-pal li .ic.round{width:30px;height:30px;border-radius:50%}
    #om-pal li span.t{min-width:0;flex:1}
    #om-pal li b{display:block;font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    #om-pal li small{color:var(--muted);font-size:12px}
    #om-pal .kind{font-size:11px;color:var(--subtle);flex:none}
    #om-pal .empty{padding:18px;color:var(--muted);font-size:13px;text-align:center}
    #om-pal .foot{display:flex;gap:14px;padding:8px 14px;border-top:1px solid var(--border-subtle);color:var(--subtle);font-size:11px}
  `;
  document.head.appendChild(css);

  const PAGES = [
    ['Home', '/'], ['Discover', '/discover'], ['Anime', '/#/anime'], ['YouTube', '/#/youtube'], ['Friends', '/#/friends'],
    ['My library', '/#/collection'], ['My books', '/library'], ['My shows', '/#/shows'], ['Films & TV', '/#/films'],
    ['Updates', '/#/updates'], ['This week (calendar)', '/#/calendar'], ['Stats', '/#/stats'], [`${new Date().getFullYear()} Wrapped`, '/#/wrapped'],
    ['Games', '/#/games'], ['Settings', '/settings'], ['Sources', '/sources'], ['Offline downloads', '/downloads'],
  ].map(([title, href]) => ({ kind: 'Page', title, href, icon: '→' }));

  let index = null, loadedAt = 0;
  async function load() {
    if (index && Date.now() - loadedAt < 120_000) return index;
    const quiet = p => p.catch(() => null);
    const [books, shows, steam, yt, trakt] = await Promise.all([
      quiet(api('/api/library')), quiet(api('/api/anime/list')),
      quiet(api('/api/games/status').then(s => s.configured ? api('/api/games/summary') : null)),
      quiet(api('/api/anime/prefs/youtube')), quiet(api('/api/trakt/status').then(s => s.configured ? api('/api/trakt/summary') : null)),
    ]);
    index = [
      ...PAGES,
      ...(books?.entries || []).map(e => ({ kind: 'Book', title: e.title.title, sub: e.progress?.chapterNumber != null ? `Chapter ${e.progress.chapterNumber}` : (e.title.format || ''), href: `/title/${encodeURIComponent(e.title.id)}`, image: e.title.coverUrl })),
      ...(shows?.entries || []).map(e => ({ kind: 'Show', title: e.title, sub: `${e.progress || 0}${e.episodes ? '/' + e.episodes : ''} episodes`, href: `/#/anime/${e.mediaId}`, image: e.coverUrl })),
      ...(steam?.games || []).filter(g => g.minutes).map(g => ({ kind: 'Game', title: g.name, sub: `${Math.round(g.minutes / 60)} h on Steam`, href: '/#/games', image: `https://cdn.akamai.steamstatic.com/steam/apps/${g.appid}/header.jpg`, appid: g.appid, wide: 1 })),
      ...((yt?.value?.channels) || []).map(c => ({ kind: 'Channel', title: c.name || c.q, sub: 'YouTube', href: '/#/youtube', image: c.avatar, round: 1 })),
      ...[...(trakt?.shows || []), ...(trakt?.movies || [])].map(i => ({ kind: 'Film/TV', title: i.title, sub: String(i.year || ''), href: i.url, image: i.poster, ext: 1 })),
    ];
    loadedAt = Date.now();
    return index;
  }

  const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, '');
  function score(item, q) {
    const t = norm(item.title);
    if (!q) return item.kind === 'Page' ? 1 : 0;
    if (t === q) return 100;
    if (t.startsWith(q)) return 80;
    if (t.split(' ').some(w => w.startsWith(q))) return 60;
    if (t.includes(q)) return 40;
    let i = 0; for (const ch of t) if (ch === q[i]) i++;
    return i === q.length ? 10 : 0;
  }

  let open = null;
  async function show() {
    if (open) return;
    const wrap = document.createElement('div');
    wrap.id = 'om-pal';
    wrap.innerHTML = `<div class="box" role="dialog" aria-label="Quick search"><div class="in"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
      <input placeholder="Search pages, books, shows, games…" aria-label="Quick search" autocomplete="off"><kbd>Esc</kbd></div><ul></ul>
      <div class="foot"><span>↑↓ to move</span><span>Enter to open</span><span>Ctrl+K to open this anywhere</span></div></div>`;
    document.body.append(wrap);
    open = wrap;
    const input = wrap.querySelector('input'), ul = wrap.querySelector('ul');
    let results = [], sel = 0, items = PAGES;
    const close = () => { wrap.remove(); open = null; };
    const pick = r => {
      if (!r) return;
      close();
      if (r.ext) window.open(r.href, '_blank', 'noopener'); else go(r.href);
    };
    const draw = () => {
      const q = norm(input.value.trim());
      results = items.map(i => [i, score(i, q)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, q ? 12 : 17).map(([i]) => i);
      if (q) results.push(
        { kind: 'Search', title: `Search Discover for “${input.value.trim()}”`, href: `/discover?q=${encodeURIComponent(input.value.trim())}`, icon: '⌕' },
        { kind: 'Search', title: `Search anime for “${input.value.trim()}”`, href: `/#/anime?q=${encodeURIComponent(input.value.trim())}`, icon: '⌕' });
      sel = Math.min(sel, results.length - 1);
      ul.innerHTML = results.length ? results.map((r, n) => `<li data-n="${n}" class="${n === sel ? 'on' : ''}">${r.image ? `<img class="ic ${r.wide ? 'wide' : r.round ? 'round' : ''}" src="${esc(r.image)}" alt="" loading="lazy"${r.appid ? ` data-app-img="${r.appid}"` : ''}>` : `<span class="ic">${esc(r.icon || '•')}</span>`}
        <span class="t"><b>${esc(r.title)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span><span class="kind">${esc(r.kind)}</span></li>`).join('') : '<div class="empty">Nothing found.</div>';
      ul.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    };
    input.addEventListener('input', () => { sel = 0; draw(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
      else if (e.key === 'Enter') { e.preventDefault(); pick(results[sel]); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    ul.addEventListener('mousemove', e => { const li = e.target.closest('li'); if (li && Number(li.dataset.n) !== sel) { sel = Number(li.dataset.n); for (const x of ul.children) x.classList.toggle('on', x === li); } });
    ul.addEventListener('click', e => { const li = e.target.closest('li'); if (li) pick(results[Number(li.dataset.n)]); });
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
    draw(); input.focus();
    items = await load().catch(() => PAGES);
    if (open === wrap) draw();
  }

  addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault(); e.stopPropagation();
      if (open) open.remove(), open = null; else show();
    }
  }, true);
  window.omPalette = show;
})();
