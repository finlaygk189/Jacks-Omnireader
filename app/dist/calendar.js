// Jacks-Omnireader: release calendar. Exact AniList airing times for anime on your
// list, and estimated days for manga you're reading (from each series' release pattern).
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const css = document.createElement('style');
  css.textContent = `
    .om-cal .nav{display:flex;gap:8px;align-items:center;margin-bottom:16px;flex-wrap:wrap}
    .om-cal .nav button{padding:8px 13px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
    .om-cal .nav b{margin-left:6px}
    .om-cal .week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:10px}
    .om-cal .day{min-height:180px;border:1px solid var(--border);border-radius:10px;background:var(--surface);padding:10px}
    .om-cal .day.today{border-color:var(--accent)}
    .om-cal .day h3{font-size:13px;margin:0 0 10px;color:var(--muted);font-weight:600}
    .om-cal .day.today h3{color:var(--accent)}
    .om-cal .it{display:flex;gap:8px;align-items:center;padding:6px;border-radius:8px;color:inherit;text-decoration:none;margin-bottom:6px;background:var(--surface-raised)}
    .om-cal .it:hover{outline:1px solid var(--accent)}
    .om-cal .it img{width:34px;height:48px;border-radius:5px;object-fit:cover;flex:none;background:var(--bg)}
    .om-cal .it b{display:block;font-size:12px;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    .om-cal .it small{color:var(--muted);font-size:11px}
    .om-cal .it.est{border:1px dashed var(--border);background:transparent}
    .om-cal .tag{font-size:10px;font-weight:700;letter-spacing:.05em;margin-right:4px}
    .om-cal .tag.a{color:#3db4f2}.om-cal .tag.m{color:var(--accent)}.om-cal .tag.s{color:#b48cff}
    .om-cal .it.sug{background:transparent;border:1px solid color-mix(in srgb,#b48cff 45%,transparent)}
    .om-cal .it.sug img{opacity:.85}
    .om-cal .nav label{display:flex;gap:6px;align-items:center;font-size:13px;color:var(--muted);margin-left:auto;cursor:pointer}
    .om-cal .nav label input{width:16px;height:16px;min-height:0;margin:0;accent-color:#b48cff}
    .om-cal .none{color:var(--subtle);font-size:12px}
    .om-cal .legend{color:var(--muted);font-size:12px;margin-top:14px}
    @media(max-width:1100px){.om-cal .week{grid-template-columns:1fr}.om-cal .day{min-height:0}}
  `;
  document.head.appendChild(css);
  const startOfDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

  async function mount(host) {
    const root = document.createElement('div');
    root.className = 'om-cal';
    host.append(root);
    let offset = 0;
    let suggest = true; try { suggest = localStorage.getItem('omnireader:cal-suggest') !== '0'; } catch { /* */ }
    root.addEventListener('change', e => {
      if (!e.target.matches('[data-suggest]')) return;
      suggest = e.target.checked; try { localStorage.setItem('omnireader:cal-suggest', suggest ? '1' : '0'); } catch { /* */ }
      draw();
    });
    root.addEventListener('click', e => {
      const a = e.target.closest('a[data-go]');
      if (a && !(e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); window.omViews.go(a.getAttribute('href')); return; }
      const b = e.target.closest('[data-move]');
      if (b) { offset = b.dataset.move === '0' ? 0 : offset + Number(b.dataset.move); draw(); }
    });
    async function draw() {
      const start = startOfDay(new Date()); start.setDate(start.getDate() + offset * 7);
      const end = new Date(start); end.setDate(end.getDate() + 7);
      root.innerHTML = `<span class="eyebrow">WHAT'S COMING</span><h1>Calendar</h1>
        <p class="sub">Anime times come from AniList, for shows you're watching or planning. Manga days are estimates from each series' usual release pattern.</p>
        <div class="nav"><button data-move="-1">‹ Previous</button><button data-move="0">This week</button><button data-move="1">Next ›</button>
          <b>${start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${new Date(end - 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</b>
          <label><input type="checkbox" data-suggest ${suggest ? 'checked' : ''}> Suggestions for you</label></div>
        <div class="week"><p class="none">Loading…</p></div>`;
      let items = [];
      try { items = (await api(`/api/anime/calendar?from=${Math.floor(start / 1000)}&to=${Math.floor(end / 1000)}${suggest ? '&suggest=1' : ''}`)).items; }
      catch (error) { root.querySelector('.week').innerHTML = `<p class="none">${esc(error.message)}</p>`; return; }
      if (!root.isConnected) return;
      const today = startOfDay(new Date()).getTime();
      const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
      root.querySelector('.week').innerHTML = days.map(d => {
        const next = new Date(d); next.setDate(next.getDate() + 1);
        const list = items.filter(i => i.at >= d.getTime() && i.at < next.getTime());
        return `<div class="day ${d.getTime() === today ? 'today' : ''}"><h3>${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}</h3>
          ${list.length ? list.map(i => i.suggested
            ? `<a class="it sug" href="/#/anime/${i.mediaId}" data-go title="Not on your list: suggested from what you watch"><img src="${esc(i.coverUrl || '')}" alt="" loading="lazy"><div><b>${esc(i.title)}</b>
                <small><span class="tag s">FOR YOU</span>Ep ${i.episode}${i.total ? `/${i.total}` : ''} · ${new Date(i.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}${i.genres?.length ? ` · ${esc(i.genres.join(', '))}` : ''}</small></div></a>`
            : i.kind === 'anime'
            ? `<a class="it" href="/#/anime/${i.mediaId}" data-go><img src="${esc(i.coverUrl || '')}" alt="" loading="lazy"><div><b>${esc(i.title)}</b>
                <small><span class="tag a">ANIME</span>Ep ${i.episode}${i.total ? `/${i.total}` : ''} · ${new Date(i.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}${i.watching ? '' : ' · planned'}</small></div></a>`
            : `<a class="it est" href="/title/${encodeURIComponent(i.titleId)}" data-go><img src="${esc(i.coverUrl || '')}" alt="" loading="lazy"><div><b>${esc(i.title)}</b>
                <small><span class="tag m">MANGA</span>≈ ${i.chapter != null ? `Ch ${i.chapter}` : 'Next chapter'} · usually ${i.gapDays <= 8 ? 'weekly' : `every ${Math.round(i.gapDays)} days`}</small></div></a>`).join('')
          : '<p class="none">Nothing due</p>'}</div>`;
      }).join('');
      root.insertAdjacentHTML('beforeend', `<p class="legend">Dashed cards are estimates; a series can take a week off. Purple <b>For you</b> cards are airing shows that aren't on your list, picked from the genres you watch and rate highly. Manga show up once the chapter check has run (every 3 hours).</p>`);
    }
    await draw();
  }
  const register = () => window.omViews.register({ id: 'calendar', prefix: '/calendar', title: 'Calendar', mount });
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
