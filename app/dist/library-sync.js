// Jacks-Omnireader: AniList on the My library page: sync status, "Sync now", and the
// AniList series that couldn't be matched to a source automatically.
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const STATUS = { CURRENT: 'Reading', REPEATING: 'Rereading', PLANNING: 'Plan to read', COMPLETED: 'Completed', PAUSED: 'On hold', DROPPED: 'Dropped' };
  const css = document.createElement('style');
  css.textContent = `
    .om-al-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:-6px 0 18px;padding:10px 14px;border:1px solid var(--border);border-radius:10px;background:var(--surface);font-size:13px;color:var(--muted)}
    .om-al-bar b{color:#3db4f2}
    .om-al-bar button,.om-al-more button{margin-left:auto;padding:7px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);font:inherit;font-size:12px;font-weight:600;cursor:pointer}
    .om-al-bar button:hover{border-color:var(--accent)}
    .om-al-more{margin-top:34px}
    .om-al-more .continue-card{position:relative}
    .om-al-more .x{position:absolute;top:8px;right:8px;width:24px;height:24px;border-radius:50%;border:1px solid var(--border);background:var(--surface-raised);color:var(--muted);cursor:pointer;font-size:12px;line-height:1}
    .om-al-more .x:hover{color:var(--text)}
  `;
  document.head.appendChild(css);
  const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };

  let state = null, loadedAt = 0, busy = false;
  async function load(force) {
    if (!force && state && Date.now() - loadedAt < 30_000) return state;
    loadedAt = Date.now();
    state = await api('/api/anilist-library');
    return state;
  }
  function summaryText(s) {
    if (s.running) return 'Syncing with <b>AniList</b>…';
    if (!s.lastSync) return 'My library follows your <b>AniList</b> manga list: statuses sync both ways, and series you add on AniList are added here.';
    const x = s.summary || {};
    const bits = [x.added?.length ? `${x.added.length} added` : '', x.statusUpdated ? `${x.statusUpdated} status${x.statusUpdated === 1 ? '' : 'es'} updated` : '', x.linked ? `${x.linked} linked` : ''].filter(Boolean);
    return `Synced with <b>AniList</b> ${ago(s.lastSync)}${bits.length ? ` · ${bits.join(', ')}` : ''}${x.error ? ` · ${esc(x.error)}` : ''}`;
  }
  async function build(page) {
    if (busy) return;
    busy = true;
    try {
      const s = await load();
      if (!s.connected || !page.isConnected) return;
      const summary = page.querySelector('.library-summary');
      if (summary && !page.querySelector('.om-al-bar')) {
        summary.insertAdjacentHTML('afterend', `<div class="om-al-bar"><span>${summaryText(s)}</span><button type="button">↻ Sync now</button></div>`);
        const bar = page.querySelector('.om-al-bar');
        bar.querySelector('button').addEventListener('click', async e => {
          e.target.disabled = true; bar.querySelector('span').innerHTML = 'Syncing with <b>AniList</b>… adding series can take a minute.';
          const result = await api('/api/anilist-library/run', { method: 'POST' }).catch(error => ({ error: error.message }));
          if (result.error) { bar.querySelector('span').textContent = result.error; e.target.disabled = false; return; }
          // Reload so the library grid shows what changed.
          if (result.added?.length || result.statusUpdated || result.linked) location.reload();
          else { await load(true); bar.querySelector('span').innerHTML = summaryText(state); e.target.disabled = false; }
        });
      }
      const grid = page.querySelector('.book-grid');
      if (grid && s.unmatched.length && !page.querySelector('.om-al-more')) {
        grid.insertAdjacentHTML('afterend', `<section class="om-al-more"><div class="section-heading"><div><span class="eyebrow">ON YOUR ANILIST</span>
          <h2>Not in your library yet (${s.unmatched.length})</h2></div></div>
          <p class="note" style="color:var(--muted);font-size:13px;margin:-8px 0 14px">No source had an exact title match, so pick one yourself. Opening one searches your sources and links it to AniList.</p>
          <div class="continue-grid">${s.unmatched.map((u, i) => `<a class="continue-card" href="/open/anilist/${u.mediaId}?q=${encodeURIComponent(u.title)}${u.format === 'NOVEL' ? '&format=novel' : ''}" data-i="${i}">
            <div class="cover cover-manga">${u.coverUrl ? `<img alt="" loading="lazy" src="${esc(u.coverUrl)}">` : ''}</div>
            <div class="continue-copy"><span class="muted-label" style="color:#3db4f2">${esc(STATUS[u.status] || u.status)}</span><h3>${esc(u.title)}</h3>
            <p>${u.progress ? `Chapter ${u.progress} on AniList` : 'Not started'}</p><div class="continue-meta"><span>${u.format === 'NOVEL' ? 'Light novel' : 'Manga'}</span></div></div>
            <button class="x" type="button" title="Not interested: hide and never add" data-forget="${u.mediaId}">✕</button></a>`).join('')}</div></section>`);
        const more = page.querySelector('.om-al-more');
        more.addEventListener('click', async e => {
          const forget = e.target.closest('[data-forget]');
          const a = e.target.closest('a[data-i]');
          if (forget) {
            e.preventDefault(); e.stopPropagation();
            await api(`/api/anilist-library/forget/${forget.dataset.forget}`, { method: 'POST' }).catch(() => {});
            forget.closest('a').remove();
            state.unmatched = state.unmatched.filter(u => String(u.mediaId) !== forget.dataset.forget);
            return;
          }
          if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          const u = s.unmatched[Number(a.dataset.i)];
          await api('/api/anilist/hint', { method: 'POST', body: { mediaId: u.mediaId, names: [u.title, ...(u.altTitles || [])].slice(0, 12) } }).catch(() => {});
          window.omViews.go(a.getAttribute('href'));
        });
      }
    } catch { /* AniList optional */ } finally { busy = false; }
  }
  let frame = 0;
  new MutationObserver(() => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (location.pathname !== '/library' || location.hash.startsWith('#/')) return;
      const page = document.querySelector('.main-content .library-summary')?.parentElement;
      if (page && (!page.querySelector('.om-al-bar') || (state?.unmatched.length && !page.querySelector('.om-al-more')))) build(page);
    });
  }).observe(document.body, { childList: true, subtree: true });
})();
