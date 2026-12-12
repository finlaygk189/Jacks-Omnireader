// Jacks-Omnireader: Discord status heartbeats from this device, and the Discord section in Settings.
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  let settings = null, watching = null;

  const load = async () => { try { settings = await api('/api/discord'); } catch { settings = null; } return settings; };
  load();
  window.addEventListener('omnireader:video-playing', e => { if (e.detail?.mediaId) watching = { ...e.detail, at: Date.now() }; });
  // Opened in Stremio: show it for one episode's length (plus a little), or until you start reading.
  const EXT = 'omnireader:discord-stremio';
  let external = null;
  try { external = JSON.parse(localStorage.getItem(EXT) || 'null'); } catch { /* */ }
  window.addEventListener('omnireader:stremio-watch', e => {
    if (!e.detail?.mediaId) return;
    external = { ...e.detail, start: Date.now(), until: Date.now() + ((e.detail.minutes || 24) + 6) * 60_000 };
    try { localStorage.setItem(EXT, JSON.stringify(external)); } catch { /* */ }
    beat();
  });

  function now() {
    const read = location.pathname.match(/^\/read\/([^/]+)\//);
    if (read && !document.hidden) {
      const name = document.querySelector('.reader-heading > span')?.textContent?.trim();
      const chapter = document.querySelector('.reader-heading > small')?.textContent?.split('·')[0]?.trim();
      if (name) return { kind: 'reading', title: name, detail: chapter || undefined, titleId: decodeURIComponent(read[1]) };
    }
    const anime = location.hash.match(/^#\/anime\/(\d+)/);
    if (watching && anime && Number(anime[1]) === watching.mediaId && Date.now() - watching.at < 4 * 3600_000)
      return { kind: 'watching', title: watching.title, detail: watching.episode ? `Episode ${watching.episode}` : undefined, mediaId: watching.mediaId };
    if (external && Date.now() < external.until)
      return { kind: 'watching', title: external.title, detail: external.episode ? `Episode ${external.episode}` : 'on Stremio', mediaId: external.mediaId };
    return null;
  }
  let last = '';
  async function beat() {
    if (!settings?.presence) return;
    const a = now();
    const key = JSON.stringify(a);
    if (!a && !last) return;
    if (!a) { last = ''; api('/api/discord/activity', { method: 'POST', body: { kind: 'none' } }).catch(() => {}); return; }
    last = key;
    api('/api/discord/activity', { method: 'POST', body: a }).catch(() => {});
  }
  setInterval(beat, 45_000);
  // React quickly when you open or leave something.
  let t = 0;
  const soon = () => { clearTimeout(t); t = setTimeout(beat, 2500); };
  addEventListener('popstate', soon); addEventListener('hashchange', soon);
  window.addEventListener('omnireader:video-playing', soon);
  new MutationObserver(() => { const k = document.querySelector('.reader-heading > small')?.textContent || ''; if (k !== soon.k) { soon.k = k; soon(); } })
    .observe(document.body, { childList: true, subtree: true, characterData: true });

  // ---------- Settings: Discord section ----------
  const css = document.createElement('style');
  css.textContent = `
    .om-dc{margin-top:22px}
    .om-dc .row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:10px 0}
    .om-dc .row input[type=text]{flex:1;min-width:240px}
    .om-dc label.ck{display:flex;gap:8px;align-items:center;font-size:13px}
    .om-dc label.ck input{width:18px;height:18px;min-height:0;margin:0;accent-color:var(--accent)}
    .om-dc ol{color:var(--muted);font-size:12px;line-height:1.8;padding-left:18px;margin:6px 0}
    .om-dc .st{font-size:12px;color:var(--muted)}
    .om-dc .st.ok{color:var(--green)}.om-dc .st.bad{color:var(--danger)}
    .om-dc h3{margin:18px 0 4px;font-size:15px}
  `;
  document.head.appendChild(css);
  window.omViews?.onPage(l => l.pathname === '/settings', async main => {
    const anchor = main?.querySelector('.om-accent')?.closest('section, .settings-card') || main?.querySelector('.settings-card');
    if (!anchor || main.querySelector('.om-dc') || main.dataset.omDc) return;
    main.dataset.omDc = '1';
    const s = await load();
    delete main.dataset.omDc;
    if (!s || main.querySelector('.om-dc')) return;
    const box = document.createElement('section');
    box.className = 'settings-card om-dc';
    const draw = (msg = '', bad = false) => {
      const x = settings;
      box.innerHTML = `<h2>Discord</h2>
        <h3>Status on your profile</h3>
        <p class="settings-description">Shows what you're reading or watching on your Discord profile, through the Discord app on this PC (works when you read on your phone too).</p>
        <ol><li>Open <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">discord.com/developers/applications</a> → <b>New Application</b>, name it <b>OmniReader</b> (that name is what your profile shows).</li>
          <li>Copy its <b>Application ID</b> and paste it here.</li></ol>
        <div class="row"><input type="text" data-app placeholder="Application ID" value="${esc(x.appId)}"></div>
        <div class="row"><label class="ck"><input type="checkbox" data-presence ${x.presence ? 'checked' : ''}> Show my status</label>
          <label class="ck"><input type="checkbox" data-titles ${x.showTitles ? 'checked' : ''}> Show titles and chapters (off: just "Reading manga")</label></div>
        <p class="st ${x.presence ? (x.connected ? 'ok' : 'bad') : ''}">${x.presence ? (x.connected ? '● Connected to Discord' : `● Not connected${x.error ? `: ${esc(x.error)}` : ''}`) : 'Off'}</p>
        <h3>Alerts in a channel</h3>
        <p class="settings-description">Posts new chapters (series in your library) and new episodes (shows you're watching) to a Discord channel. In Discord: channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL.</p>
        <div class="row"><input type="text" data-hook placeholder="${x.webhook ? 'Webhook saved (paste a new one to replace)' : 'https://discord.com/api/webhooks/…'}" value=""></div>
        <div class="row"><label class="ck"><input type="checkbox" data-ch ${x.chapterAlerts ? 'checked' : ''}> New chapters</label>
          <label class="ck"><input type="checkbox" data-ep ${x.episodeAlerts ? 'checked' : ''}> New episodes</label>
          ${x.webhook ? '<button type="button" class="button button-outline" data-test>Send a test</button><button type="button" class="text-link" data-unhook>Remove webhook</button>' : ''}</div>
        <div class="row"><button type="button" class="button button-primary" data-save>Save</button><span class="st ${bad ? 'bad' : 'ok'}">${esc(msg)}</span></div>`;
    };
    draw();
    anchor.after(box);
    const save = async extra => {
      const body = { appId: box.querySelector('[data-app]').value.trim(), presence: box.querySelector('[data-presence]').checked, showTitles: box.querySelector('[data-titles]').checked,
        chapterAlerts: box.querySelector('[data-ch]').checked, episodeAlerts: box.querySelector('[data-ep]').checked, ...extra };
      const hook = box.querySelector('[data-hook]').value.trim();
      if (hook) body.webhook = hook;
      try { settings = await api('/api/discord', { method: 'PUT', body }); draw('Saved'); beat(); }
      catch (error) { draw(error.message, true); }
    };
    box.addEventListener('click', async e => {
      if (e.target.closest('[data-save]')) save();
      if (e.target.closest('[data-unhook]')) save({ webhook: '' });
      if (e.target.closest('[data-test]')) { try { const r = await api('/api/discord/test', { method: 'POST' }); draw(r.ok ? 'Test sent. Check the channel.' : 'Discord didn\'t accept the test. Check the webhook.', !r.ok); } catch (error) { draw(error.message, true); } }
    });
  });
})();
