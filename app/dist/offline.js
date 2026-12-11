// Jacks-Omnireader: auto-download. Keeps the next few chapters of everything you're
// reading saved on this device, using OmniReader's own offline storage, and clears
// auto-downloaded chapters once you're past them. Per device; needs HTTPS or localhost.
(() => {
  const KEY = 'omnireader:auto-download';
  const MINE = 'omnireader:auto-downloaded';
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const settings = () => { try { return { on: false, ahead: 3, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { on: false, ahead: 3 }; } };
  const save = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* */ } };
  const mine = () => { try { return JSON.parse(localStorage.getItem(MINE) || '{}'); } catch { return {}; } };
  const setMine = v => { try { localStorage.setItem(MINE, JSON.stringify(v)); } catch { /* */ } };
  const supported = () => window.isSecureContext && 'caches' in window && !!window.__omOffline;
  let status = '', running = false;

  async function runOnce() {
    const s = settings();
    if (!s.on || running || !supported() || navigator.onLine === false) return;
    running = true; status = 'Checking…'; paint();
    let saved = 0, removed = 0;
    try {
      const have = new Set((await window.__omOffline.list()).filter(d => d.status === 'complete').map(d => d.chapterId));
      const tracked = mine();
      const { entries } = await api('/api/library');
      for (const entry of entries.filter(e => e.status === 'reading')) {
        const titleId = entry.title.id;
        if (/^(books|local):/.test(titleId)) continue;
        let detail;
        try { detail = await api(`/api/titles/${encodeURIComponent(titleId)}`); } catch { continue; }
        const chapters = (detail.chapters || []).filter(c => c.readable !== false && Number.isFinite(Number(c.number)));
        // One chapter per number, preferring the source language you read in.
        const byNumber = new Map();
        for (const c of chapters) if (!byNumber.has(Number(c.number)) || (c.language === 'en' && byNumber.get(Number(c.number)).language !== 'en')) byNumber.set(Number(c.number), c);
        const ordered = [...byNumber.values()].sort((a, b) => Number(a.number) - Number(b.number));
        const currentId = entry.progress?.chapterId;
        const current = currentId ? chapters.find(c => c.id === currentId) : null;
        const at = current ? Number(current.number) : Number(entry.progress?.chapterNumber ?? NaN);
        if (!Number.isFinite(at)) continue;
        const want = ordered.filter(c => Number(c.number) >= at && c.offlineAllowed).slice(0, s.ahead + 1);
        for (const c of want) {
          if (have.has(c.id)) continue;
          status = `Saving ${entry.title.title} chapter ${c.number}…`; paint();
          try {
            const content = await api(`/api/chapters/${encodeURIComponent(c.id)}?titleId=${encodeURIComponent(titleId)}`);
            await window.__omOffline.save(content, detail.title, detail);
            tracked[c.id] = { titleId, number: Number(c.number) };
            saved++;
          } catch { /* source refused or offline: try next time */ }
        }
        // Clear auto-downloads you've read past (more than one chapter behind).
        for (const [id, t] of Object.entries(tracked)) {
          if (t.titleId === titleId && t.number < at - 1 && have.has(id)) {
            try { await window.__omOffline.remove(id); removed++; } catch { /* */ }
            delete tracked[id];
          }
        }
        setMine(tracked);
      }
      status = `Up to date${saved ? ` · saved ${saved}` : ''}${removed ? ` · cleared ${removed}` : ''} · ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
      if (saved || removed) window.dispatchEvent(new CustomEvent('omnireader:offline-changed'));
    } catch (error) { status = 'Auto-download paused: ' + error.message; }
    finally { running = false; paint(); }
  }
  setTimeout(runOnce, 20_000);
  setInterval(runOnce, 30 * 60_000);
  addEventListener('online', () => setTimeout(runOnce, 5000));

  // Settings card on the Offline downloads page.
  function paint() {
    const card = document.querySelector('.om-autodl');
    if (!card) return;
    const s = settings();
    card.innerHTML = `<b>Auto-download</b>
      <p class="settings-description" style="margin:6px 0 12px">Keep the next chapters of everything you're reading saved on this device, so you can read without a connection. Chapters you've finished are cleared again.</p>
      ${supported() ? `<label style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" data-on ${s.on ? 'checked' : ''}> Keep
        <select data-ahead>${[1, 2, 3, 5, 10].map(n => `<option value="${n}" ${n === s.ahead ? 'selected' : ''}>${n}</option>`).join('')}</select> chapters ahead</label>
        <p class="settings-description" style="margin:0">${esc(s.on ? status || 'Runs every 30 minutes while OmniReader is open.' : 'Off on this device.')}</p>
        ${s.on ? '<button type="button" class="button button-outline" data-now style="margin-top:10px">Run now</button>' : ''}`
      : `<p class="settings-description" style="margin:0">This device opened OmniReader over plain http, and browsers only allow offline saving over HTTPS (or on the PC itself). Use the HTTPS address to turn this on.</p>`}`;
  }
  window.omViews?.onPage(l => l.pathname === '/downloads', main => {
    const page = main?.querySelector('.page-enter') || main?.firstElementChild;
    if (!page || page.querySelector('.om-autodl')) return;
    const card = document.createElement('section');
    card.className = 'om-autodl settings-card';
    card.style.cssText = 'margin:0 0 22px;padding:16px;border:1px solid var(--border);border-radius:10px;background:var(--surface)';
    (page.querySelector('.page-heading') || page.firstElementChild)?.after(card);
    card.addEventListener('change', e => {
      const s = settings();
      if (e.target.matches('[data-on]')) s.on = e.target.checked;
      if (e.target.matches('[data-ahead]')) s.ahead = Number(e.target.value);
      save(s); paint();
      if (s.on) runOnce();
    });
    card.addEventListener('click', e => { if (e.target.closest('[data-now]')) runOnce(); });
    paint();
  });
})();
