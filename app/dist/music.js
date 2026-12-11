/* Jacks-Omnireader: reader soundtrack.
   Plays a series' soundtrack through your own Spotify app (Premium) while you read,
   and switches between moods (calm, comedy, romantic, tense, sad) to suit the pages.
   Moods come from a local image model (music-worker.js) or the mood buttons.
   Spotify settings and sign-in are stored on this device only. */
(() => {
  'use strict';
  const KEY = 'omnireader:music';
  const TOKEN_KEY = 'omnireader:spotify-token';
  const PKCE_KEY = 'omnireader:spotify-pkce';
  const REDIRECT = `${location.origin}/`;
  const SCOPES = 'user-read-playback-state user-modify-playback-state playlist-read-private';
  const MOODS = ['calm', 'comedy', 'romantic', 'tense', 'sad'];
  const MOOD_LABEL = { calm: 'Calm', comedy: 'Comedy', romantic: 'Romantic', tense: 'Tense', sad: 'Sad', any: 'Any' };
  const GUESS = {
    romantic: /love|heart|kiss|date|blush|sweet|romance|confess|tender|feeling|honey|darling/i,
    comedy: /comic|funny|panic|silly|chaos|crazy|hurry|oops|trouble|fun|playful|gag|clumsy|mischie/i,
    tense: /battle|fight|crisis|danger|tension|chase|serious|threat|storm|rush|action|showdown|shock|suspense/i,
    sad: /sad|tear|cry|alone|lonel|farewell|goodbye|memor|rain|regret|pain|sorrow|loss/i,
    calm: /daily|morning|calm|peace|everyday|life|walk|cafe|café|town|quiet|relax|breeze|home|afternoon|sunny/i,
  };
  const SWITCH_AFTER_MS = 40_000;   // minimum time on a mood before auto mode changes it
  const WINDOW = 3;                 // pages averaged before deciding the mood
  const STANDOUT = 1.35;            // a mood must score this many times its usual level
  // The image model scores some moods high on almost every page (any girl reads a bit
  // "romantic"), so each mood is judged against its usual level for the series instead.
  // Starting levels come from a Rent-A-Girlfriend chapter; they adapt per series as you read.
  const PRIOR = { calm: 0.03, comedy: 0.18, romantic: 0.45, tense: 0.1, sad: 0.22 };

  /* ---------- state ---------- */
  const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return { ...d }; } };
  let cfg = load(KEY, { clientId: '', enabled: true, auto: true, autoPick: true, deviceId: '', titles: {} });
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* storage unavailable */ } };
  let token = load(TOKEN_KEY, {});
  const saveToken = () => { try { localStorage.setItem(TOKEN_KEY, JSON.stringify(token)); } catch { /* ignore */ } };

  const st = {
    titleId: null, titleName: '', mood: null, manual: false, playingMood: null, lastSwitch: 0,
    history: [], lastPage: null, status: '', devices: [], searching: null, results: [], modelNote: '',
  };

  /* ---------- Spotify auth (PKCE, no secret) ---------- */
  const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  async function connect() {
    if (!cfg.clientId) return;
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
    localStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, back: location.pathname + location.search }));
    location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({
      response_type: 'code', client_id: cfg.clientId, scope: SCOPES, redirect_uri: REDIRECT,
      code_challenge_method: 'S256', code_challenge: challenge, state,
    }));
  }
  async function tokenRequest(body) {
    const r = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: cfg.clientId, ...body }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(j.error_description || j.error || `Spotify sign-in failed (${r.status})`);
    token = { access: j.access_token, refresh: j.refresh_token || token.refresh, expires: Date.now() + (j.expires_in - 60) * 1000 };
    saveToken();
  }
  async function finishSignIn() {
    const q = new URLSearchParams(location.search);
    const pk = (() => { try { return JSON.parse(localStorage.getItem(PKCE_KEY) || 'null'); } catch { return null; } })();
    if (!pk || !q.get('state') || q.get('state') !== pk.state) return false;
    localStorage.removeItem(PKCE_KEY);
    const back = pk.back && pk.back.startsWith('/') ? pk.back : '/';
    if (q.get('code')) {
      try { await tokenRequest({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: REDIRECT, code_verifier: pk.verifier }); }
      catch (e) { sessionStorage.setItem('omnireader:spotify-error', e.message); }
    } else sessionStorage.setItem('omnireader:spotify-error', 'Spotify sign-in was cancelled.');
    location.replace(back);
    return true;
  }
  const signedIn = () => !!token.refresh;

  async function api(path, opts = {}, retry = true) {
    if (!signedIn()) throw Error('Connect Spotify first.');
    if (!token.access || Date.now() > token.expires) await tokenRequest({ grant_type: 'refresh_token', refresh_token: token.refresh });
    const r = await fetch('https://api.spotify.com/v1' + path, {
      ...opts, headers: { Authorization: `Bearer ${token.access}`, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    if (r.status === 401 && retry) { token.access = ''; return api(path, opts, false); }
    if (r.status === 429 && retry) { await sleep(1000 * (Number(r.headers.get('Retry-After')) || 2)); return api(path, opts, false); }
    if (r.status === 204 || r.status === 202) return null;
    const j = await r.json().catch(() => null);
    if (!r.ok) { const e = Error(j?.error?.message || `Spotify error ${r.status}`); e.status = r.status; e.reason = j?.error?.reason; throw e; }
    return j;
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- soundtrack per title ---------- */
  const titleCfg = () => st.titleId ? cfg.titles[st.titleId] : null;
  const guessMood = name => MOODS.find(m => GUESS[m].test(name)) || 'any';
  function parseSpotifyLink(text) {
    const m = String(text).match(/(album|playlist)[/:]([A-Za-z0-9]{10,})/);
    return m ? { type: m[1], id: m[2] } : null;
  }
  async function loadSource(src) {
    let name = '', tracks = [];
    if (src.type === 'album') {
      const album = await api(`/albums/${src.id}`);
      name = album.name;
      for (let offset = 0; offset < 500; offset += 50) {
        const page = await api(`/albums/${src.id}/tracks?limit=50&offset=${offset}`);
        tracks.push(...page.items.map(t => ({ uri: t.uri, name: t.name })));
        if (!page.next) break;
      }
    } else {
      const pl = await api(`/playlists/${src.id}?fields=name`);
      name = pl.name;
      for (let offset = 0; offset < 500; offset += 50) {
        const page = await api(`/playlists/${src.id}/items?limit=50&offset=${offset}`);
        for (const e of page.items || []) { const t = e.item || e.track; if (t?.uri?.startsWith('spotify:track:')) tracks.push({ uri: t.uri, name: t.name }); }
        if (!page.next) break;
      }
    }
    if (!tracks.length) throw Error('No playable tracks found there.');
    const old = titleCfg()?.tracks || [];
    cfg.titles[st.titleId] = {
      name: st.titleName, source: { ...src, name },
      tracks: tracks.map(t => ({ ...t, mood: old.find(o => o.uri === t.uri)?.mood || guessMood(t.name) })),
    };
    save();
  }

  /* ---------- pick a soundtrack automatically ---------- */
  const norm = s => String(s || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '');
  const OST = /soundtrack|\bo\.?s\.?t\b|original|サウンドトラック|サントラ|\bbgm\b|music collection|score/i;
  const COVER = /karaoke|cover|piano|lo-?fi|tribute|8-?bit|music box|orgel|remix|instrumental versions?|meditation|relax/i;
  const tried = new Set();
  async function altTitles(id) {
    try {
      const r = await fetch(`/api/titles/${encodeURIComponent(id)}?language=en`, { credentials: 'same-origin' });
      const j = await r.json();
      return [j.title?.title, ...(j.title?.altTitles || [])].filter(Boolean);
    } catch { return []; }
  }
  function scoreAlbum(album, names) {
    const an = norm(album.name);
    let score = 0;
    if (names.some(n => n.length >= 3 && an.includes(n))) score += 3;
    else {
      const words = names[0] ? names[0].split(/\s+/) : [];
      if (words.length && words.filter(w => w.length > 2 && an.includes(norm(w))).length >= Math.ceil(words.length * 0.7)) score += 2;
    }
    if (OST.test(album.name)) score += 2;
    if (COVER.test(album.name) || COVER.test((album.artists || []).map(a => a.name).join(' '))) score -= 3;
    if (album.album_type === 'album' || album.album_type === 'compilation') score += 1;
    if ((album.total_tracks || 0) >= 10) score += 1;
    return score;
  }
  async function autoPick(force = false) {
    const id = st.titleId;
    if (!id || !signedIn()) return;
    if (!force && (!cfg.autoPick || titleCfg()?.tracks?.length || tried.has(id))) return;
    tried.add(id);
    setStatus('Looking for this series\' soundtrack on Spotify…');
    const titles = [...new Set([st.titleName, ...(await altTitles(id))].filter(Boolean))].slice(0, 4);
    const names = titles.map(norm);
    const queries = [...new Set([`${titles[0]} original soundtrack`, ...titles.slice(1, 3).map(t => `${t} soundtrack`), `${titles[0]} OST`])];
    const seen = new Map();
    for (const q of queries) {
      try {
        const j = await api(`/search?${new URLSearchParams({ q, type: 'album', limit: '10' })}`);
        for (const a of j.albums?.items || []) if (a && !seen.has(a.id)) seen.set(a.id, { a, s: scoreAlbum(a, names) });
      } catch { /* try the next query */ }
      if (st.titleId !== id) return;
    }
    const best = [...seen.values()].sort((x, y) => y.s - x.s || (y.a.total_tracks || 0) - (x.a.total_tracks || 0))[0];
    if (!best || best.s < 5) { setStatus('Couldn\'t find a soundtrack automatically. Search or paste a link below.'); return; }
    try {
      await loadSource({ type: 'album', id: best.a.id });
      setStatus(`Picked "${best.a.name}" automatically. Not right? Search below.`);
      if (force && st.mood) playMood(st.mood);
      else if (cfg.enabled && !st.manual) { st.lastPage = null; if (!cfg.auto) setMood('calm', false); }
    } catch (e) { setStatus(e.message); }
  }

  /* ---------- playback ---------- */
  async function pickDevice() {
    const { devices } = await api('/me/player/devices');
    st.devices = devices || [];
    const chosen = st.devices.find(d => d.id === cfg.deviceId) || st.devices.find(d => d.is_active) || st.devices.find(d => d.type === 'Computer') || st.devices[0];
    return chosen || null;
  }
  async function fadeTo(dev, target) {
    if (!dev?.supports_volume) return;
    const from = dev.volume_percent ?? target;
    for (let i = 1; i <= 4; i++) {
      try { await api(`/me/player/volume?volume_percent=${Math.round(from + (target - from) * i / 4)}&device_id=${dev.id}`, { method: 'PUT' }); } catch { return; }
      await sleep(220);
    }
  }
  async function playMood(mood) {
    const t = titleCfg();
    if (!cfg.enabled || !t?.tracks?.length) return;
    let pool = t.tracks.filter(x => x.mood === mood);
    if (!pool.length) pool = t.tracks.filter(x => x.mood === 'any');
    if (!pool.length) pool = t.tracks;
    const uris = pool.map(x => x.uri).sort(() => Math.random() - 0.5);
    try {
      const dev = await pickDevice();
      if (!dev) { setStatus('Open Spotify on your PC or phone, then press ↻.'); return; }
      const vol = dev.volume_percent;
      if (st.playingMood && dev.is_active) await fadeTo(dev, Math.max(0, Math.round((vol ?? 60) * 0.25)));
      await api(`/me/player/play?device_id=${dev.id}`, { method: 'PUT', body: JSON.stringify({ uris }) });
      if (st.playingMood && vol != null) { await sleep(300); await fadeTo({ ...dev, volume_percent: Math.round(vol * 0.25) }, vol); }
      st.playingMood = mood; st.lastSwitch = Date.now();
      setStatus(`Playing ${MOOD_LABEL[mood] || mood} · ${dev.name}`);
    } catch (e) {
      setStatus(e.reason === 'PREMIUM_REQUIRED' ? 'Spotify Premium is needed for playback control.' : e.message);
    }
  }
  async function stopMusic() {
    st.playingMood = null;
    try { await api('/me/player/pause', { method: 'PUT' }); } catch { /* nothing playing */ }
  }
  function setMood(mood, manual) {
    st.manual = manual;
    if (mood === st.mood && st.playingMood === mood) { render(); return; }
    st.mood = mood;
    render();
    playMood(mood);
  }

  /* ---------- automatic mood ---------- */
  let worker = null, seq = 0;
  const pending = new Map();
  function classify(src) {
    if (!worker) {
      worker = new Worker('/music-worker.js', { type: 'module' });
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') { st.modelNote = `Downloading mood model (one time): ${Math.round(100 * data.loaded / data.total)}%`; render(); return; }
        const done = pending.get(data.id); pending.delete(data.id);
        if (st.modelNote) { st.modelNote = ''; render(); }
        if (done) data.type === 'result' ? done.resolve(data.scores) : done.reject(Error(data.message));
      };
      worker.onerror = e => { st.modelNote = 'Mood detection could not start: ' + (e.message || 'error'); render(); };
    }
    const id = ++seq;
    return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ type: 'classify', id, src }); });
  }
  function currentPageSrc() {
    const panel = document.documentElement.dataset.omPanelSrc;
    if (panel && document.getElementById('om-pv')) return panel;
    const v = document.querySelector('.reader .reader-viewport');
    if (!v) return null;
    const vr = v.getBoundingClientRect();
    let best = null, area = 0;
    for (const im of v.querySelectorAll('.reader-comic img')) {
      if (!im.complete || !im.naturalWidth) continue;
      const r = im.getBoundingClientRect();
      const seen = Math.max(0, Math.min(r.bottom, vr.bottom) - Math.max(r.top, vr.top));
      if (seen > area) { area = seen; best = im.currentSrc || im.src; }
    }
    return best;
  }
  let classifying = false;
  async function autoTick() {
    if (!cfg.enabled || !cfg.auto || st.manual || !titleCfg()?.tracks?.length || classifying || document.hidden) return;
    const src = currentPageSrc();
    if (!src || src === st.lastPage) return;
    st.lastPage = src;
    classifying = true;
    try {
      const scores = await classify(src);
      const t = titleCfg();
      const base = t.baseline || (t.baseline = { ...PRIOR, n: 0 });
      st.history.push(Object.fromEntries(MOODS.map(m => [m, (scores[m] || 0) / Math.max(base[m], 0.03)])));
      if (st.history.length > WINDOW) st.history.shift();
      // Learn this series' usual levels: quickly at first, then slowly.
      const a = base.n < 20 ? 0.15 : 0.04;
      for (const m of MOODS) base[m] = base[m] * (1 - a) + (scores[m] || 0) * a;
      base.n++; save();
      const avg = Object.fromEntries(MOODS.map(m => [m, st.history.reduce((s, h) => s + h[m], 0) / st.history.length]));
      // Calm is the default for ordinary pages; the other moods have to stand out.
      const [cand, lift] = MOODS.filter(m => m !== 'calm').map(m => [m, avg[m]]).sort((x, y) => y[1] - x[1])[0];
      const top = lift >= STANDOUT ? cand : 'calm';
      st.detected = top === 'calm' ? 'Calm (nothing stands out)' : `${MOOD_LABEL[top]} (${lift.toFixed(1)}× usual)`;
      const due = !st.playingMood || Date.now() - st.lastSwitch > SWITCH_AFTER_MS;
      if (top !== st.mood && due) setMood(top, false); else render();
    } catch (e) { st.modelNote = 'Mood detection error: ' + e.message; render(); }
    finally { classifying = false; }
  }
  setInterval(autoTick, 1500);

  /* ---------- UI ---------- */
  const css = `
  #om-mu-btn{font:13px Inter,system-ui,sans-serif;color:var(--r-text,#e9e5dd);background:var(--r-surface,#202123);border:1px solid var(--r-border,#ffffff22);border-radius:999px;padding:8px 14px;cursor:pointer;box-shadow:0 4px 16px #0004}
  #om-mu-btn.on{border-color:#1db954}
  #om-mu-btn.om-hidden,#om-mu.om-hidden{display:none}
  #om-mu{width:340px;box-sizing:border-box;font:13px Inter,system-ui,sans-serif;color:var(--r-text,#e9e5dd);background:var(--r-surface,#202123);border:1px solid var(--r-border,#ffffff22);border-radius:14px;padding:14px;box-shadow:0 10px 40px #0006}
  #om-mu h3{margin:0 0 8px;font-size:14px}
  #om-mu h4{margin:14px 0 6px;font-size:12px;color:var(--r-muted,#a2a39e);font-weight:600;text-transform:uppercase;letter-spacing:.06em}
  #om-mu p{margin:6px 0;line-height:1.45;color:var(--r-muted,#a2a39e)}
  #om-mu ol{margin:6px 0 6px 18px;padding:0;line-height:1.5;color:var(--r-muted,#a2a39e)}
  #om-mu code{background:#0004;padding:1px 5px;border-radius:4px;color:var(--r-text,#e9e5dd);user-select:all}
  #om-mu input[type=text],#om-mu select{width:100%;box-sizing:border-box;font:inherit;color:inherit;background:#0003;border:1px solid var(--r-border,#ffffff22);border-radius:8px;padding:7px 9px;margin:4px 0}
  #om-mu button{font:inherit;color:inherit;background:#0003;border:1px solid var(--r-border,#ffffff22);border-radius:8px;padding:6px 10px;cursor:pointer;margin:2px 2px 2px 0}
  #om-mu button:hover{border-color:var(--r-accent,#c8dd9b)}
  #om-mu button.sel{background:#1db954;color:#06140b;border-color:transparent}
  #om-mu .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
  #om-mu .tr{display:grid;grid-template-columns:1fr 96px;gap:6px;align-items:center;padding:2px 0}
  #om-mu .tr span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #om-mu .tr select{margin:0;padding:4px 6px}
  #om-mu .status{color:var(--r-text,#e9e5dd)}
  #om-mu label.chk{display:flex;gap:8px;align-items:center;margin:6px 0;color:var(--r-text,#e9e5dd)}`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.id = 'om-mu-btn'; btn.type = 'button'; btn.className = 'om-hidden'; btn.textContent = '♪ Music';
  const panel = document.createElement('div');
  panel.id = 'om-mu'; panel.className = 'om-pop om-hidden';
  for (const el of [btn, panel]) for (const t of ['click', 'pointerdown', 'touchstart', 'wheel']) el.addEventListener(t, e => e.stopPropagation());
  btn.addEventListener('click', () => { if (!panel.classList.toggle('om-hidden')) window.omDock?.opened('music'); render(); });
  window.omDock?.onOther('music', () => panel.classList.toggle('om-hidden', true));

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function setStatus(s) { st.status = s; render(); }

  function render() {
    btn.classList.toggle('on', !!st.playingMood);
    btn.textContent = st.playingMood ? `♪ ${MOOD_LABEL[st.playingMood]}` : '♪ Music';
    if (panel.classList.contains('om-hidden')) return;
    const t = titleCfg();
    let h = `<h3>Soundtrack</h3>`;
    const err = sessionStorage.getItem('omnireader:spotify-error');
    if (err) h += `<p class="status">${esc(err)}</p>`;
    if (!signedIn()) {
      h += `<p>Plays music through your Spotify app (Premium). One-time setup:</p>
      <ol><li>Open <b>developer.spotify.com/dashboard</b>, sign in and choose <b>Create app</b>.</li>
      <li>Any name and description. Redirect URI: <code>${esc(REDIRECT)}</code></li>
      <li>Tick <b>Web API</b>, save, then copy the <b>Client ID</b>.</li></ol>
      <input type="text" data-k="clientId" placeholder="Spotify Client ID" value="${esc(cfg.clientId)}">
      <div class="row"><button data-a="connect">Connect Spotify</button></div>
      <p>Open OmniReader at <code>${esc(location.origin)}</code> when connecting, the same address as the redirect URI.</p>`;
      panel.innerHTML = h; return;
    }
    h += `<label class="chk"><input type="checkbox" data-k="enabled" ${cfg.enabled ? 'checked' : ''}> Play music while reading</label>
    <label class="chk"><input type="checkbox" data-k="autoPick" ${cfg.autoPick ? 'checked' : ''}> Find each series' soundtrack automatically</label>
    <label class="chk"><input type="checkbox" data-k="auto" ${cfg.auto ? 'checked' : ''}> Follow the mood of the pages automatically</label>`;
    h += `<h4>Mood</h4><div class="row">${MOODS.map(m => `<button data-mood="${m}" class="${st.mood === m ? 'sel' : ''}">${MOOD_LABEL[m]}</button>`).join('')}
      ${st.manual && cfg.auto ? '<button data-a="resume-auto">Back to auto</button>' : ''}<button data-a="pause">Pause</button></div>`;
    if (st.detected && cfg.auto) h += `<p>Pages look: ${esc(st.detected)}${st.manual ? ' (auto paused, you picked a mood)' : ''}</p>`;
    if (st.modelNote) h += `<p>${esc(st.modelNote)}</p>`;
    if (st.status) h += `<p class="status">${esc(st.status)}</p>`;
    h += `<h4>Playing on</h4><div class="row" style="flex-wrap:nowrap"><select data-k="deviceId"><option value="">Automatic</option>${st.devices.map(d => `<option value="${esc(d.id)}" ${d.id === cfg.deviceId ? 'selected' : ''}>${esc(d.name)} (${esc(d.type)})</option>`).join('')}</select><button data-a="devices" title="Refresh devices">↻</button></div>`;
    h += `<h4>${esc(st.titleName || 'This series')}</h4>`;
    if (t?.source) h += `<p>${esc(t.source.name)} · ${t.tracks.length} tracks</p>`;
    h += `<input type="text" data-k="link" placeholder="Paste a Spotify album or playlist link">
      <div class="row"><button data-a="auto-pick">Find soundtrack automatically</button><button data-a="use-link">Use link</button><button data-a="search">Search Spotify for "${esc(st.titleName || 'soundtrack')} soundtrack"</button></div>`;
    if (st.searching) h += `<p>Searching…</p>`;
    for (const [i, r] of st.results.entries()) h += `<div class="tr"><span title="${esc(r.name)}">${esc(r.name)} <small>(${esc(r.type)}${r.by ? ', ' + esc(r.by) : ''})</small></span><button data-pick="${i}">Use</button></div>`;
    if (t?.tracks?.length) {
      h += `<h4>Track moods</h4><p>Guessed from track names. Fix any that feel wrong; "Any" plays for every mood.</p>`;
      for (const [i, tr] of t.tracks.entries())
        h += `<div class="tr"><span title="${esc(tr.name)}">${esc(tr.name)}</span><select data-track="${i}">${['any', ...MOODS].map(m => `<option value="${m}" ${tr.mood === m ? 'selected' : ''}>${MOOD_LABEL[m]}</option>`).join('')}</select></div>`;
    }
    h += `<div class="row" style="margin-top:10px"><button data-a="disconnect">Disconnect Spotify</button></div>`;
    const typed = panel.querySelector('[data-k=link]')?.value || '';
    const focused = document.activeElement?.dataset?.k === 'link';
    panel.innerHTML = h;
    const link = panel.querySelector('[data-k=link]');
    if (link) { link.value = typed; if (focused) link.focus(); }
  }

  panel.addEventListener('change', e => {
    const k = e.target.dataset.k, tr = e.target.dataset.track;
    if (k === 'autoPick') { cfg.autoPick = e.target.checked; save(); if (cfg.autoPick) { tried.delete(st.titleId); autoPick(); } render(); }
    else if (k === 'enabled' || k === 'auto') {
      cfg[k] = e.target.checked; save();
      if (k === 'enabled' && !cfg.enabled) stopMusic();
      if (k === 'auto' && cfg.auto) { st.manual = false; st.lastPage = null; }
      render();
    } else if (k === 'deviceId') { cfg.deviceId = e.target.value; save(); }
    else if (k === 'clientId') { cfg.clientId = e.target.value.trim(); save(); }
    else if (tr != null) { const t = titleCfg(); t.tracks[Number(tr)].mood = e.target.value; save(); }
  });
  panel.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    sessionStorage.removeItem('omnireader:spotify-error');
    const a = b.dataset.a;
    try {
      if (b.dataset.mood) setMood(b.dataset.mood, true);
      else if (b.dataset.pick != null) { const r = st.results[Number(b.dataset.pick)]; st.results = []; setStatus('Loading tracks…'); await loadSource(r); setStatus(''); if (st.mood) playMood(st.mood); }
      else if (a === 'connect') { cfg.clientId = panel.querySelector('[data-k=clientId]').value.trim(); save(); await connect(); }
      else if (a === 'auto-pick') { st.results = []; await autoPick(true); }
      else if (a === 'resume-auto') { st.manual = false; st.lastPage = null; render(); }
      else if (a === 'pause') { st.mood = null; st.manual = true; await stopMusic(); render(); }
      else if (a === 'devices') { await pickDevice(); render(); }
      else if (a === 'disconnect') { await stopMusic(); token = {}; saveToken(); render(); }
      else if (a === 'use-link') {
        const src = parseSpotifyLink(panel.querySelector('[data-k=link]').value);
        if (!src) { setStatus('That is not a Spotify album or playlist link.'); return; }
        setStatus('Loading tracks…'); await loadSource(src); setStatus(''); if (st.mood) playMood(st.mood);
      } else if (a === 'search') {
        st.searching = true; st.results = []; render();
        const q = `${st.titleName} soundtrack`;
        const j = await api(`/search?${new URLSearchParams({ q, type: 'album,playlist', limit: '10' })}`);
        st.results = [
          ...(j.albums?.items || []).filter(Boolean).map(x => ({ type: 'album', id: x.id, name: x.name, by: x.artists?.map(a => a.name).join(', ') })),
          ...(j.playlists?.items || []).filter(Boolean).map(x => ({ type: 'playlist', id: x.id, name: x.name, by: x.owner?.display_name })),
        ];
        st.searching = false; render();
      }
    } catch (err) { st.searching = false; setStatus(err.message); }
  });

  /* ---------- follow the reader ---------- */
  function readerTitle() {
    const m = location.pathname.match(/^\/read\/([^/]+)\//);
    if (!m) return null;
    const bar = document.querySelector('.reader-topbar');
    const name = (bar?.innerText || '').split('\n').map(s => s.trim()).find(s => s.length > 1) || '';
    return { id: decodeURIComponent(m[1]), name };
  }
  let lastReader = null;
  function sync() {
    const reader = document.querySelector('.reader');
    const comic = !!reader?.querySelector('.reader-viewport .reader-comic');
    btn.classList.toggle('om-hidden', !comic);
    if (!comic) panel.classList.toggle('om-hidden', true); // toggle(force) leaves the attribute alone when unchanged
    const t = comic ? readerTitle() : null;
    if ((t?.id || null) !== st.titleId) {
      const had = st.playingMood;
      st.titleId = t?.id || null; st.titleName = t?.name || ''; st.mood = null; st.manual = false;
      st.history = []; st.lastPage = null; st.results = []; st.detected = '';
      if (had) stopMusic();
      render();
    } else if (t && t.name && !st.titleName) { st.titleName = t.name; render(); }
    if (st.titleId && st.titleName) autoPick();
    if (reader && reader !== lastReader) {
      lastReader = reader;
      const cs = getComputedStyle(reader);
      for (const v of ['--r-surface', '--r-border', '--r-text', '--r-muted', '--r-accent']) { btn.style.setProperty(v, cs.getPropertyValue(v)); panel.style.setProperty(v, cs.getPropertyValue(v)); }
    }
    btn.style.opacity = reader?.classList.contains('reader-controls-hidden') && !st.playingMood ? '0.35' : '1';
  }
  // Start playing when a reader with a soundtrack opens and auto mood is off.
  setInterval(() => {
    if (cfg.enabled && !cfg.auto && !st.manual && !st.playingMood && titleCfg()?.tracks?.length && signedIn()) setMood('calm', false);
  }, 3000);

  async function start() {
    if (await finishSignIn()) return;
    if (window.omDock) { window.omDock.add(panel, 0); window.omDock.add(btn, 1); } else document.body.append(btn, panel);
    sync();
    new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    if (signedIn()) pickDevice().catch(() => {});
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
