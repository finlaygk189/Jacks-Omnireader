// Jacks-Omnireader: Updates page (new chapters for series in your library), desktop
// alerts, and two Home rows: "New chapters" and "Continue from AniList".
(() => {
  const ALERTS = 'omnireader:update-alerts';
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const go = p => window.omViews.go(p);

  const css = document.createElement('style');
  css.textContent = `
    .om-up h1{font-size:28px;margin:4px 0 6px}
    .om-up .sub{color:var(--muted);font-size:13px;margin:0 0 18px}
    .om-up .bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:22px}
    .om-up .btn{display:inline-flex;align-items:center;gap:6px;padding:9px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
    .om-up .btn:hover{border-color:var(--accent)}
    .om-up .btn:disabled{opacity:.5;cursor:default}
    .om-up h2{font-size:15px;color:var(--muted);margin:22px 0 10px;font-weight:600}
    .om-up .item{display:flex;gap:12px;align-items:center;padding:10px;border:1px solid var(--border);border-radius:10px;background:var(--surface);margin-bottom:8px;color:inherit;text-decoration:none}
    .om-up .item:hover{border-color:var(--accent)}
    .om-up .item img,.om-up .item .ph{width:44px;height:62px;border-radius:6px;object-fit:cover;background:var(--surface-raised);flex:none;display:block}
    .om-up .item b{display:block;font-size:14px}
    .om-up .item span{color:var(--muted);font-size:12px}
    .om-up .item .when{margin-left:auto;color:var(--subtle);font-size:12px;white-space:nowrap}
    .om-up .item.read{opacity:.55}
    .om-up .dot{width:8px;height:8px;border-radius:50%;background:var(--accent);flex:none}
    .om-up .empty{color:var(--muted);font-size:13px}
    .om-home-extra .continue-card .muted-label.al{color:#3db4f2}
  `;
  document.head.appendChild(css);

  const ago = iso => {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    return m < 60 ? `${Math.max(1, m)}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
  };
  const chapterName = c => [c.number != null ? `Chapter ${c.number}` : '', c.title && !/^chapter\s*[\d.]+$/i.test(c.title) ? c.title : ''].filter(Boolean).join(': ') || c.title || 'New chapter';
  const readUrl = (titleId, chapterId) => `/read/${encodeURIComponent(titleId)}/${encodeURIComponent(chapterId)}`;

  // ---------- badge + desktop alerts ----------
  let lastUnread = 0;
  async function poll() {
    try {
      const { unread } = await api('/api/updates/count');
      window.omViews.badge('updates', unread);
      const notified = Number(localStorage.getItem(ALERTS + ':count') || 0);
      if (unread > notified && localStorage.getItem(ALERTS) === 'on' && 'Notification' in window && Notification.permission === 'granted') {
        const n = new Notification('OmniReader: new chapters', { body: `${unread} new chapter${unread === 1 ? '' : 's'} in your library`, icon: '/icons/icon-192.png', tag: 'omnireader-updates' });
        n.onclick = () => { window.focus(); go('/updates'); n.close(); };
      }
      localStorage.setItem(ALERTS + ':count', String(unread));
      if (unread !== lastUnread) { lastUnread = unread; window.dispatchEvent(new CustomEvent('omnireader:updates', { detail: unread })); }
    } catch { /* offline or not ready */ }
  }
  setTimeout(poll, 4000);
  setInterval(poll, 10 * 60_000);

  // ---------- Updates page ----------
  async function mount(host) {
    const root = document.createElement('div');
    root.className = 'om-up';
    host.append(root);
    root.addEventListener('click', e => {
      const a = e.target.closest('a[data-go]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); go(a.getAttribute('href'));
    });
    const alertsOn = () => localStorage.getItem(ALERTS) === 'on' && 'Notification' in window && Notification.permission === 'granted';
    const draw = async () => {
      let data;
      try { data = await api('/api/updates'); } catch (error) { root.innerHTML = `<p class="empty">${esc(error.message)}</p>`; return; }
      if (!root.isConnected) return;
      const groups = new Map();
      for (const item of data.items) {
        const day = new Date(item.foundAt).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
        if (!groups.has(day)) groups.set(day, []);
        groups.get(day).push(item);
      }
      root.innerHTML = `<span class="eyebrow">YOUR LIBRARY</span><h1>Updates</h1>
        <p class="sub">${data.checking ? `Checking your series for new chapters… ${data.progress.done}/${data.progress.total}` : data.lastCheck ? `Last checked ${ago(data.lastCheck)}. Checks run every 3 hours while OmniReader is running.` : 'The first check runs a couple of minutes after OmniReader starts.'}
        ${data.lastError ? ` ${esc(data.lastError)}.` : ''}</p>
        <div class="bar"><button class="btn" data-check ${data.checking ? 'disabled' : ''}>↻ Check now</button>
          <button class="btn" data-alerts>${alertsOn() ? '🔔 Desktop alerts on' : '🔕 Turn on desktop alerts'}</button></div>
        ${data.items.length ? [...groups].map(([day, items]) => `<h2>${esc(day)}</h2>${items.map(i => `
          <a class="item ${i.read ? 'read' : ''}" href="${readUrl(i.titleId, i.chapter.id)}" data-go>${i.isNew && !i.read ? '<span class="dot"></span>' : ''}
            ${i.coverUrl ? `<img src="${esc(i.coverUrl)}" alt="" loading="lazy">` : '<span class="ph"></span>'}
            <div><b>${esc(i.title)}</b><span>${esc(chapterName(i.chapter))}${i.read ? ' · read' : ''}</span></div><span class="when">${ago(i.foundAt)}</span></a>`).join('')}`).join('')
        : '<p class="empty">No new chapters yet. New chapters for series in your library show up here (the first check of each series just learns what\'s already out).</p>'}`;
      root.querySelector('[data-check]').addEventListener('click', async e => { e.target.disabled = true; await api('/api/updates/check', { method: 'POST' }).catch(() => {}); setTimeout(draw, 1500); });
      root.querySelector('[data-alerts]').addEventListener('click', async () => {
        if (alertsOn()) { localStorage.setItem(ALERTS, 'off'); draw(); return; }
        if (!('Notification' in window)) { alert('This browser does not support desktop alerts.'); return; }
        const permission = await Notification.requestPermission();
        localStorage.setItem(ALERTS, permission === 'granted' ? 'on' : 'off');
        if (permission === 'granted') new Notification('OmniReader', { body: "You'll get an alert when new chapters come out.", icon: '/icons/icon-192.png' });
        draw();
      });
      if (data.checking) setTimeout(() => { if (root.isConnected) draw(); }, 4000);
    };
    await draw();
    api('/api/updates/seen', { method: 'POST' }).then(() => window.omViews.badge('updates', 0)).catch(() => {});
    localStorage.setItem(ALERTS + ':count', '0');
  }

  // ---------- Home rows ----------
  const card = ({ href, cover, label, labelClass = '', title, line, pct, meta, attrs = '' }) => `
    <a class="continue-card" href="${esc(href)}" ${attrs}><div class="cover cover-manga">${cover ? `<img alt="" loading="lazy" src="${esc(cover)}">` : ''}</div>
      <div class="continue-copy"><span class="muted-label ${labelClass}">${esc(label)}</span><h3>${esc(title)}</h3><p>${esc(line)}</p>
      ${pct != null ? `<div class="mini-progress"><span style="width:${pct}%"></span></div>` : ''}<div class="continue-meta"><span>${esc(meta)}</span></div></div></a>`;
  const section = (id, eyebrow, title, link) => `<section class="om-home-extra" data-om-home="${id}"><div class="section-heading"><div><span class="eyebrow">${eyebrow}</span><h2>${title}</h2></div>${link || ''}</div><div class="continue-grid"></div></section>`;

  let homeData = null, homeAt = 0;
  async function loadHome() {
    if (homeData && Date.now() - homeAt < 60_000) return homeData;
    homeAt = Date.now();
    const [updates, anilist] = await Promise.all([
      api('/api/updates?limit=60').catch(() => ({ items: [] })),
      api('/api/anilist/status').then(s => s.connected ? api('/api/anilist/reading') : { entries: [] }).catch(() => ({ entries: [] })),
    ]);
    homeData = { updates, anilist };
    return homeData;
  }
  window.addEventListener('omnireader:updates', () => { homeAt = 0; });

  let building = false;
  window.omViews?.onHome?.(async dash => {
    if (dash.querySelector('.om-home-extra') || building) return;
    building = true;
    try {
      const data = await loadHome();
      if (!dash.isConnected || dash.querySelector('.om-home-extra')) return;
      const anchor = [...dash.children].find(el => el.querySelector?.('.continue-grid')) || dash.querySelector('.home-search-container') || dash.firstElementChild;
      let html = '';
      // Newest unread chapter per series.
      const perSeries = new Map();
      for (const item of data.updates.items) if (!item.read && !perSeries.has(item.titleId)) perSeries.set(item.titleId, { ...item, more: 0 });
      for (const item of data.updates.items) if (!item.read && perSeries.get(item.titleId)?.chapter.id !== item.chapter.id && perSeries.has(item.titleId)) perSeries.get(item.titleId).more++;
      if (perSeries.size) html += section('updates', 'FRESH OFF THE PRESS', 'New chapters', '<a class="text-link" href="/#/updates" data-om-go>All updates</a>');
      if (data.anilist.entries.length) html += section('anilist', 'FROM YOUR ANILIST', 'Continue from AniList');
      if (!html) return;
      anchor.insertAdjacentHTML('afterend', html);
      const up = dash.querySelector('[data-om-home="updates"] .continue-grid');
      if (up) up.innerHTML = [...perSeries.values()].slice(0, 6).map(i => card({ href: readUrl(i.titleId, i.chapter.id), cover: i.coverUrl, label: 'New chapter', title: i.title,
        line: chapterName(i.chapter), meta: `${ago(i.foundAt)}${i.more ? ` · +${i.more} more` : ''}`, attrs: 'data-om-go' })).join('');
      const al = dash.querySelector('[data-om-home="anilist"] .continue-grid');
      if (al) al.innerHTML = data.anilist.entries.slice(0, 6).map((e, n) => card({ href: `/open/anilist/${e.mediaId}?q=${encodeURIComponent(e.title)}${e.format === 'NOVEL' ? '&format=novel' : ''}`,
        cover: e.coverUrl, label: 'AniList', labelClass: 'al', title: e.title, line: `Next: chapter ${e.progress + 1}`,
        pct: e.chapters ? Math.min(100, Math.round(e.progress / e.chapters * 100)) : null,
        meta: `Read ${e.progress}${e.chapters ? ` of ${e.chapters}` : ''} chapters on AniList`, attrs: `data-om-go data-al="${n}"` })).join('');
      for (const a of dash.querySelectorAll('.om-home-extra [data-om-go]')) a.addEventListener('click', async ev => {
        if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
        ev.preventDefault();
        const n = a.dataset.al;
        if (n !== undefined) {
          const e = data.anilist.entries[Number(n)];
          // So reading it here links to this exact AniList entry and keeps your count in sync.
          await api('/api/anilist/hint', { method: 'POST', body: { mediaId: e.mediaId, names: [e.title, ...e.altTitles].slice(0, 12) } }).catch(() => {});
        }
        go(a.getAttribute('href'));
      });
    } finally { building = false; }
  });

  const register = () => window.omViews.register({ id: 'updates', prefix: '/updates', title: 'Updates', mount });
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
