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
    .om-dc label.ck{display:flex;flex-direction:row!important;gap:8px;align-items:center;font-size:13px}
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
    let bridgeLink = '';
    const draw = (msg = '', bad = false) => {
      const x = settings;
      box.innerHTML = `<h2>Discord</h2>
        <h3>Status on your profile</h3>
        ${x.server ? `<p class="settings-description">Discord only lets apps on the same computer set your status, so a computer with Discord open passes it on for this server, whenever it's on. It works when you read on your phone too.</p>
        <ol><li>Click <b>Get bridge link</b> and copy it.</li>
          <li>On your PC or laptop (with Tailscale on), either double-click <b>Sekai Discord.vbs</b> in the Sekai folder and paste the link when it asks (a small tray app, no need to run Sekai), or open Sekai at <b>127.0.0.1:3000</b> → Settings → Discord and paste it under <b>Sekai on a server?</b></li></ol>
        <div class="row"><button type="button" class="button button-outline" data-key>${x.bridgeKey ? 'Get a new bridge link' : 'Get bridge link'}</button></div>
        ${bridgeLink ? `<div class="row"><input type="text" readonly data-link value="${esc(bridgeLink)}"><button type="button" class="button button-outline" data-copy>Copy</button></div><p class="st">Keep it private. Getting a new link stops the old one working.</p>` : ''}
        <div class="row"><label class="ck"><input type="checkbox" data-presence ${x.presence ? 'checked' : ''}> Show my status</label>
          <label class="ck"><input type="checkbox" data-titles ${x.showTitles ? 'checked' : ''}> Show titles and chapters (off: just "Reading manga")</label></div>
        <p class="st ${x.presence ? (x.bridgeSeen != null && x.bridgeSeen < 60_000 ? 'ok' : 'bad') : ''}">${!x.presence ? 'Off' : x.bridgeSeen != null && x.bridgeSeen < 60_000 ? '● Your computer is showing your status' : x.bridgeKey ? '● Waiting for your PC (on, with Discord open and Sekai Discord or Sekai running)' : '● Not set up yet'}</p>`
        : `<p class="settings-description">Shows what you're reading or watching on your Discord profile, through the Discord app on this PC (works when you read on your phone too).</p>
        <ol><li>Open <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">discord.com/developers/applications</a> → <b>New Application</b>, name it <b>Sekai</b> (that name is what your profile shows).</li>
          <li>Copy its <b>Application ID</b> and paste it here.</li></ol>
        <div class="row"><input type="text" data-app placeholder="Application ID" value="${esc(x.appId)}"></div>
        <div class="row"><label class="ck"><input type="checkbox" data-presence ${x.presence ? 'checked' : ''}> Show my status</label>
          <label class="ck"><input type="checkbox" data-titles ${x.showTitles ? 'checked' : ''}> Show titles and chapters (off: just "Reading manga")</label></div>
        <p class="st ${x.presence ? (x.connected ? 'ok' : 'bad') : ''}">${x.presence ? (x.connected ? '● Connected to Discord' : `● Not connected${x.error ? `: ${esc(x.error)}` : ''}`) : 'Off'}</p>
        <p class="settings-description" style="margin-top:12px"><b>Sekai on a server?</b> Paste the bridge link from the server's Settings → Discord to show what you read there. Keep Sekai running on this PC for it.</p>
        <div class="row"><input type="text" data-bridge placeholder="${x.bridge ? 'Bridge link saved (paste a new one to replace)' : 'https://sekai.….ts.net/#sekai-bridge=…'}" value="">${x.bridge ? '<button type="button" class="text-link" data-unbridge>Remove bridge</button>' : ''}</div>
        ${x.bridge ? `<p class="st ${x.bridge.ok ? 'ok' : 'bad'}">${x.bridge.ok ? `● Bridged to ${esc(x.bridge.url.replace(/^https:\/\//, ''))}` : `● Bridge not working${x.bridge.error ? `: ${esc(x.bridge.error)}` : ' yet'}`}</p>` : ''}`}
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
      const body = { ...(box.querySelector('[data-app]') ? { appId: box.querySelector('[data-app]').value.trim() } : {}), presence: box.querySelector('[data-presence]').checked, showTitles: box.querySelector('[data-titles]').checked,
        chapterAlerts: box.querySelector('[data-ch]').checked, episodeAlerts: box.querySelector('[data-ep]').checked, ...extra };
      const hook = box.querySelector('[data-hook]').value.trim();
      if (hook) body.webhook = hook;
      const bridge = box.querySelector('[data-bridge]')?.value.trim();
      if (bridge) body.bridge = bridge;
      try { settings = await api('/api/discord', { method: 'PUT', body }); draw('Saved'); beat(); }
      catch (error) { draw(error.message, true); }
    };
    box.addEventListener('click', async e => {
      if (e.target.closest('[data-save]')) save();
      if (e.target.closest('[data-unhook]')) save({ webhook: '' });
      if (e.target.closest('[data-unbridge]')) save({ bridge: '' });
      if (e.target.closest('[data-key]')) {
        if (settings.bridgeKey && !confirm('Make a new bridge link? The old one stops working, so paste the new one on your PC.')) return;
        try { bridgeLink = (await api('/api/discord/bridge-key', { method: 'POST' })).link; settings.bridgeKey = true; draw(); } catch (error) { draw(error.message, true); }
      }
      if (e.target.closest('[data-copy]')) { const i = box.querySelector('[data-link]'); i.select(); navigator.clipboard?.writeText(i.value).then(() => draw('Copied'), () => draw('Copy it from the box', true)); }
      if (e.target.closest('[data-test]')) { try { const r = await api('/api/discord/test', { method: 'POST' }); draw(r.ok ? 'Test sent. Check the channel.' : 'Discord didn\'t accept the test. Check the webhook.', !r.ok); } catch (error) { draw(error.message, true); } }
    });
  });
})();
