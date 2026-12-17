/* Jacks-Omnireader: reader soundtrack.
   Plays a series' soundtrack while you read, from Spotify (your Spotify app, Premium)
   or YouTube (an embedded player in the corner), and switches between moods
   (calm, comedy, romantic, tense, sad) to suit the pages. Moods come from a local image
   model (music-worker.js) or the mood buttons. Settings are stored on this device only. */
(() => {
  'use strict';
  const KEY = 'omnireader:music';
  const TOKEN_KEY = 'omnireader:spotify-token';
  const PKCE_KEY = 'omnireader:spotify-pkce';
  const REDIRECT = `${location.origin}/`;
  const SCOPES = 'user-read-playback-state user-modify-playback-state playlist-read-private user-top-read user-read-recently-played';
  const MOODS = ['calm', 'comedy', 'romantic', 'tense', 'sad'];
  const MOOD_LABEL = { calm: 'Calm', comedy: 'Comedy', romantic: 'Romantic', tense: 'Tense', sad: 'Sad', any: 'Any' };
  const PROVIDER_LABEL = { spotify: 'Spotify', youtube: 'YouTube' };
  // Guessing a track's mood from its title (English and common Japanese OST words).
  const GUESS = {
    romantic: /love|heart|kiss|date|blush|sweet|romance|confess|tender|feeling|honey|darling|girlfriend|boyfriend|together|aquarium|picture|beautiful|precious|like you|want to tell|who she|blushing|summer|spring has come|恋|愛|好き|告白|デート|ときめ/i,
    comedy: /comic|funny|panic|silly|chaos|crazy|hurry|oops|trouble|\bfun\b|playful|gag|clumsy|mischie|cheer|happy|lively|bright|excit|party|hooray|what\?!|!{2,}|yeah|awesome|idiot|strongest|jealous|come on|show us|\bspy\b|lucky|sukebe|guitar|money|baby|new year|ドタバタ|コミカル|楽し|元気|ワクワク/i,
    tense: /battle|fight|crisis|danger|tension|chase|serious|threat|storm|rush|action|showdown|shock|suspense|worst|anxi|unease|uneasy|doubt|conflict|dilemma|despair|enemy|rival|confront|secret|\bvs\b|attack|what will happen|緊張|ピンチ|不穏|危機|対決|戦/i,
    sad: /sad|tear|cry|alone|lonel|farewell|goodbye|memor|rain|regret|pain|sorrow|loss|future|past|melanchol|wish|apart|distance|miss you|it's over|used to be|don't know|wonder|i did it|悲し|涙|切な|別れ|想い出|思い出|寂し/i,
    calm: /daily|morning|calm|peace|everyday|life|walk|cafe|café|town|quiet|relax|breeze|home|afternoon|sunny|school|days|stroll|gentle|warm|日常|穏やか|のんびり|朝/i,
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
  let cfg = load(KEY, { provider: 'spotify', clientId: '', enabled: true, auto: true, autoPick: true, deviceId: '', volume: 60, titles: {} });
  // Older settings kept one Spotify soundtrack directly on each title.
  for (const t of Object.values(cfg.titles)) if (t.source && !t.spotify) { t.spotify = { source: t.source, tracks: t.tracks }; delete t.source; delete t.tracks; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* storage unavailable */ } };
  let token = load(TOKEN_KEY, {});
  const saveToken = () => { try { localStorage.setItem(TOKEN_KEY, JSON.stringify(token)); } catch { /* ignore */ } };

  const st = {
    titleId: null, titleName: '', mood: null, manual: false, playingMood: null, playingProvider: null, lastSwitch: 0,
    history: [], lastPage: null, status: '', devices: [], searching: false, results: [], resultsNote: '', modelNote: '',
    detected: '', now: null,
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const provider = () => cfg.provider === 'youtube' ? 'youtube' : 'spotify';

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
    token = { access: j.access_token, refresh: j.refresh_token || token.refresh, scope: j.scope ?? token.scope ?? '', expires: Date.now() + (j.expires_in - 60) * 1000 };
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
  async function local(path) {
    const r = await fetch(path, { credentials: 'same-origin' });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw Error(j?.error?.message || `Request failed (${r.status})`);
    return j;
  }

  /* ---------- soundtrack per title and source ---------- */
  const titleRec = () => st.titleId ? (cfg.titles[st.titleId] ||= { name: st.titleName }) : null;
  const titleCfg = () => st.titleId ? cfg.titles[st.titleId]?.[provider()] || null : null;
  const guessMood = name => MOODS.find(m => GUESS[m].test(name)) || 'any';
  function sourceLink(p, src, videoId) {
    if (!src) return '';
    if (p === 'spotify') return src.type === 'search' ? `https://open.spotify.com/search/${encodeURIComponent(src.id)}` : `https://open.spotify.com/${src.type}/${src.id}`;
    if (src.type === 'search') return videoId ? `https://www.youtube.com/watch?v=${videoId}` : `https://www.youtube.com/results?search_query=${encodeURIComponent(src.id)}`;
    if (src.type === 'playlist') return videoId ? `https://www.youtube.com/watch?v=${videoId}&list=${src.id}` : `https://www.youtube.com/playlist?list=${src.id}`;
    return `https://www.youtube.com/watch?v=${src.id}`;
  }
  function parseLink(text) {
    const s = String(text).trim();
    let m = s.match(/spotify[./:].*?(album|playlist)[/:]([A-Za-z0-9]{10,})/);
    if (m) return { p: 'spotify', type: m[1], id: m[2] };
    m = s.match(/[?&]list=([A-Za-z0-9_-]{10,})/);
    if (m) return { p: 'youtube', type: 'playlist', id: m[1] };
    m = s.match(/(?:youtu\.be\/|[?&]v=)([A-Za-z0-9_-]{11})/);
    if (m) return { p: 'youtube', type: 'video', id: m[1] };
    return null;
  }
  async function loadSource(p, src) {
    let name = src.name || '', tracks = [];
    if (p === 'spotify') {
      if (src.type === 'album') {
        const album = await api(`/albums/${src.id}`);
        name = album.name; src.by = album.artists?.map(a => a.name).join(', ');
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
    } else if (src.type === 'playlist') {
      let pl = null;
      try { pl = await local(`/api/yt/playlist/${encodeURIComponent(src.id)}`); } catch { /* fall back below */ }
      name = pl?.name || name;
      tracks = (pl?.tracks || []).map(t => ({ uri: t.id, name: t.name }));
      // Couldn't read the track list (YouTube's embedded player won't play a playlist by id),
      // so use the top soundtrack videos for the series instead.
      if (!tracks.length) {
        const q = `${st.titleName} OST`;
        const j = await local(`/api/yt/search?${new URLSearchParams({ q })}`);
        tracks = (j.items || []).filter(i => i.type === 'video' && !NOT_MUSIC.test(i.name) && !COVER.test(i.name)).slice(0, 20).map(i => ({ uri: i.id, name: i.name }));
        if (tracks.length) { name = `YouTube results for "${q}"`; src = { ...src, type: 'search', id: q, by: '' }; }
      }
    } else {
      tracks = [{ uri: src.id, name: name || 'YouTube video' }];
    }
    if (p === 'youtube' && tracks.length > 1) {
      try {
        const ids = tracks.map(t => t.uri).filter(u => /^[A-Za-z0-9_-]{11}$/.test(u));
        const { ok } = await local(`/api/yt/embeddable?ids=${ids.join(',')}`);
        if (Array.isArray(ok) && ok.length) tracks = tracks.filter(t => !ids.includes(t.uri) || ok.includes(t.uri));
      } catch { /* the player skips blocked videos anyway */ }
    }
    if (!tracks.length) throw Error('No playable tracks found there.');
    const rec = titleRec();
    const old = rec[p]?.tracks || [];
    rec.name = st.titleName;
    rec[p] = {
      source: { type: src.type, id: src.id, name, by: src.by || '' },
      // Moods you set yourself are kept; guessed ones are re-guessed with the latest rules.
      tracks: tracks.map(t => { const o = old.find(x => x.uri === t.uri); return o?.manual ? { ...t, mood: o.mood, manual: true } : { ...t, mood: guessMood(t.name) }; }),
    };
    save();
  }

  /* ---------- pick a soundtrack automatically ---------- */
  const norm = s => String(s || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '');
  const OST = /soundtrack|\bo\.?s\.?t\b|original|サウンドトラック|サントラ|\bbgm\b|music collection|score/i;
  const COVER = /karaoke|cover|piano|lo-?fi|tribute|8-?bit|music box|orgel|remix|nightcore|slowed|reverb|instrumental versions?|meditation|relax|reaction/i;
  // Episode uploads, explainers and the like aren't soundtracks even if they mention 'OST'.
  const NOT_MUSIC = /episode|full series|complete series|explanation|explained|recap|reaction|review|\bamv\b|\[?english sub|\bdub(bed)?\b|trailer|\bpv\b/i;
  const tried = new Set();
  async function altTitles(id) {
    try { const j = await local(`/api/titles/${encodeURIComponent(id)}?language=en`); return [j.title?.title, ...(j.title?.altTitles || [])].filter(Boolean); }
    catch { return []; }
  }
  function score(item, names) {
    const n = norm(item.name);
    let s = 0;
    if (names.some(x => x.length >= 3 && n.includes(x))) s += 3;
    if (OST.test(item.name)) s += 2;
    if (COVER.test(item.name) || COVER.test(item.by || '')) s -= 3;
    if (NOT_MUSIC.test(item.name)) s -= 4;
    if (item.kind === 'album' || item.kind === 'compilation') s += 1;
    if ((item.count || 0) >= 10) s += 1;
    return s;
  }
  async function candidates(p, titles) {
    const names = titles.map(norm);
    const seen = new Map();
    let lastError = null;
    const add = it => { if (it.id && !seen.has(it.id)) seen.set(it.id, { ...it, score: score(it, names), rank: seen.size }); };
    if (p === 'spotify') {
      const qs = [...new Set([`${titles[0]} original soundtrack`, `${titles[0]} soundtrack`, ...titles.slice(1, 3).map(t => `${t} soundtrack`), `${titles[0]} OST`])];
      for (const q of qs) {
        try {
          const j = await api(`/search?${new URLSearchParams({ q, type: 'album', limit: '10' })}`);
          for (const a of j.albums?.items || []) if (a) add({ type: 'album', id: a.id, name: a.name, by: a.artists?.map(x => x.name).join(', '), kind: a.album_type, count: a.total_tracks });
        } catch (e) { lastError = e; }
      }
    } else {
      const qs = [...new Set([`${titles[0]} OST`, `${titles[0]} original soundtrack`, ...titles.slice(1, 2).map(t => `${t} OST`)])];
      for (const q of qs) {
        try {
          const j = await local(`/api/yt/search?${new URLSearchParams({ q, playlists: '1' })}`);
          for (const it of j.items || []) if (it.type === 'playlist') add({ ...it, kind: it.count >= 8 ? 'album' : '' });
        } catch (e) { lastError = e; }
      }
    }
    if (!seen.size && lastError) throw lastError;
    // Ties go to the search engine's own order (more relevant first).
    return [...seen.values()].sort((a, b) => b.score - a.score || a.rank - b.rank);
  }
  // No soundtrack album: gather individual matching songs from Spotify instead.
  async function spotifyTracks(titles) {
    const names = titles.map(norm).filter(n => n.length >= 3);
    const found = new Map();
    const qs = [...new Set([`${titles[0]} OST`, `${titles[0]} soundtrack`, `${titles[0]} anime`, ...titles.slice(1, 3).map(t => `${t} OST`)])];
    for (const q of qs) for (const offset of [0, 10]) {
      try {
        const j = await api(`/search?${new URLSearchParams({ q, type: 'track', limit: '10', offset: String(offset) })}`);
        for (const t of j.tracks?.items || []) {
          if (!t?.uri || found.has(t.uri)) continue;
          const where = `${t.name} ${t.album?.name || ''}`;
          const by = (t.artists || []).map(a => a.name).join(', ');
          const related = names.some(n => norm(where).includes(n));
          if (!related || COVER.test(where) || COVER.test(by) || NOT_MUSIC.test(where)) continue;
          found.set(t.uri, { uri: t.uri, name: t.name, album: t.album?.name || '' });
        }
      } catch { /* next query */ }
    }
    return [...found.values()];
  }
  async function autoPick(force = false) {
    const id = st.titleId, p = provider();
    if (!id || (p === 'spotify' && !signedIn())) return;
    const key = `${p}:${id}`;
    // An old fallback (search results instead of a real soundtrack) gets one automatic upgrade attempt.
    const upgradable = titleCfg()?.source?.type === 'search';
    if (!force && (!cfg.autoPick || (titleCfg()?.tracks?.length && !upgradable) || tried.has(key))) return;
    tried.add(key);
    st.results = []; st.resultsNote = '';
    setStatus(`Looking for this series' soundtrack on ${PROVIDER_LABEL[p]}…`);
    const titles = [...new Set([st.titleName, ...(await altTitles(id))].filter(Boolean))].slice(0, 4);
    let list;
    try { list = await candidates(p, titles); }
    catch (e) {
      tried.delete(key);
      setStatus(`${PROVIDER_LABEL[p]} search failed: ${e.message}${p === 'youtube' && /404|not found/i.test(e.message) ? '. Restart Sekai to turn on YouTube search.' : ''}`);
      return;
    }
    if (st.titleId !== id || provider() !== p) return;
    const good = list.filter(c => c.score >= (p === 'spotify' ? 5 : 4));
    for (const best of good.slice(0, 3)) {
      try {
        await loadSource(p, best);
        setStatus(`Picked "${titleCfg().source.name}" automatically.`);
        if (st.playingMood || (cfg.enabled && !st.manual && !cfg.auto)) playMood(st.mood || 'calm');
        st.lastPage = null;
        return;
      } catch { /* e.g. an empty YouTube playlist: try the next one */ }
    }
    if (p === 'spotify') {
      setStatus('No soundtrack album found on Spotify; collecting matching songs one by one…');
      const songs = await spotifyTracks(titles);
      if (st.titleId !== id || provider() !== p) return;
      if (songs.length >= 3) {
        const rec = titleRec(), old = rec.spotify?.tracks || [];
        rec.spotify = {
          source: { type: 'search', id: `${titles[0]} soundtrack`, name: `Songs matching "${titles[0]}"`, by: `${songs.length} tracks from ${new Set(songs.map(x => x.album)).size} albums` },
          tracks: songs.map(t => ({ uri: t.uri, name: t.album ? `${t.name} (${t.album})` : t.name, mood: old.find(o => o.uri === t.uri)?.mood || guessMood(t.name) })),
        };
        save();
        setStatus(`No soundtrack album on Spotify, so playing ${songs.length} matching songs one by one.`);
        if (st.playingMood || (cfg.enabled && !st.manual && !cfg.auto)) playMood(st.mood || 'calm');
        st.lastPage = null;
        return;
      }
    }
    st.results = list.slice(0, 6);
    st.resultsNote = list.length ? 'Closest matches (score out of 7; 5+ is picked automatically):' : '';
    setStatus(list.length
      ? `No confident match on ${PROVIDER_LABEL[p]}. The official soundtrack may not be there; pick one of the closest results below, or try ${PROVIDER_LABEL[p === 'spotify' ? 'youtube' : 'spotify']}.`
      : `Nothing came up on ${PROVIDER_LABEL[p]} for "${titles[0]}".`);
  }

  /* ---------- YouTube player ---------- */
  let ytApiPromise = null, yt = null, ytIds = [];
  const ytApi = () => ytApiPromise ||= new Promise((resolve, reject) => {
    if (window.YT?.Player) { resolve(window.YT); return; }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { ytApiPromise = null; reject(Error('The YouTube player could not load.')); };
    document.head.appendChild(s);
  });
  // Two players take turns: the next song starts on the spare one underneath while the current one fades
  // out, so a change of song or mood is a crossfade instead of a second of silence while YouTube loads.
  // iPhones and iPads only let a player start sound after a tap, so there it stays one player with fades.
  const CAN_CROSSFADE = !(/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  let ytOther = null, ytOtherP = null, ytFading = false, ytBusy = false;
  async function ytPlayer() {
    if (yt) return yt;
    const YT = await ytApi();
    corner.classList.toggle('has-yt', true);
    corner.classList.toggle('om-hidden', false); // the player must be on screen to start
    const holder = corner.querySelector('.om-np-video');
    holder.replaceChildren(Object.assign(document.createElement('div'), { className: 'yt-slot' }));
    yt = await ytMake(YT, holder.firstChild);
    return yt;
  }
  async function ytSpare() {
    if (ytOther) return ytOther;
    return ytOtherP ||= (async () => {
      const YT = await ytApi();
      const slot = Object.assign(document.createElement('div'), { className: 'yt-slot spare' });
      corner.querySelector('.om-np-video').append(slot);
      ytOther = await ytMake(YT, slot.appendChild(document.createElement('div')));
      return ytOther;
    })().finally(() => { ytOtherP = null; });
  }
  function ytMake(YT, box) {
    if (box.className === 'yt-slot') box = box.appendChild(document.createElement('div'));
    return new Promise(resolve => {
      const p = new YT.Player(box, {
        // Standard (not privacy-mode) host so your YouTube sign-in, and Premium, apply: no ads with Premium.
        width: '240', height: '135', host: 'https://www.youtube.com',
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, modestbranding: 1 },
        events: {
          onReady: () => resolve(p),
          onError: () => { /* handled by ytCheck, which also counts failures */ },
          onStateChange: e => {
            if (e.target !== yt) return; // the spare player's events don't drive the queue
            if (e.data === 0 && !ytBusy) ytLoad(ytPos + 1);
            if (e.data === 1) { heard(ytIds[ytPos]); if (!ytFading) try { yt.setVolume(cfg.volume ?? 60); } catch { /* ignore */ } }
            updateNow();
          },
        },
      });
    });
  }
  const ytWaitPlaying = async (p, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
      try { if (p.getPlayerState() === 1) return true; if (p.getVideoData()?.errorCode) return false; } catch { /* loading */ }
    }
    return false;
  };
  // Play queue position i with a crossfade from what's playing now (equal-power curve, so the overlap
  // doesn't dip or bulge in loudness). Falls back to a straight change if the spare can't start in time.
  async function ytCross(i, secs = 3) {
    if (!yt || !ytIds.length) return;
    const old = yt;
    let playing = false; try { playing = old.getPlayerState() === 1; } catch { /* not ready */ }
    if (!CAN_CROSSFADE || !playing || ytBusy) { if (!ytBusy) ytLoad(i); return; }
    ytBusy = true;
    const pos = ((i % ytIds.length) + ytIds.length) % ytIds.length;
    try {
      const next = await ytSpare();
      try { next.setVolume(0); next.unMute?.(); next.loadVideoById(ytIds[pos]); } catch { /* not ready */ }
      if (!(await ytWaitPlaying(next, 9000)) || yt !== old) {
        try { next.stopVideo(); } catch { /* ignore */ }
        if (yt === old) { ytBusy = false; ytLoad(pos); }
        return;
      }
      // Swap roles: the queue and the corner now follow the new song.
      yt = next; ytOther = old; ytPos = pos; ytStuckSince = Date.now(); ytSkipped = 0;
      const slots = [...corner.querySelectorAll('.om-np-video .yt-slot')];
      for (const sl of slots) sl.classList.toggle('spare', !sl.contains(next.getIframe?.()));
      heard(ytIds[ytPos]); updateNow();
      ytFading = true;
      const vol = cfg.volume ?? 60;
      let from = vol; try { from = old.getVolume(); } catch { /* ignore */ }
      const steps = Math.max(8, Math.round(secs * 1000 / 80));
      for (let k = 1; k <= steps; k++) {
        const f = k / steps, v = cfg.volume ?? vol;
        try { next.setVolume(Math.round(v * Math.sin(f * Math.PI / 2))); } catch { /* ignore */ }
        try { old.setVolume(Math.round(from * Math.cos(f * Math.PI / 2))); } catch { /* ignore */ }
        await sleep(secs * 1000 / steps);
      }
      try { old.pauseVideo(); } catch { /* ignore */ }
      try { old.setVolume(cfg.volume ?? vol); } catch { /* ignore */ }
    } finally { ytFading = false; ytBusy = false; updateNow(); }
  }
  // OmniReader keeps its own queue (YouTube's playlist index goes to -1 after an error) and
  // skips videos that refuse to play when embedded (sign-in/bot checks, owner settings).
  let ytWatch = null, ytPos = 0, ytSkipped = 0, ytAuth = false, ytStuckSince = 0, ytWidened = false;
  function ytLoad(i) {
    if (!yt || !ytIds.length) return;
    ytPos = ((i % ytIds.length) + ytIds.length) % ytIds.length;
    ytStuckSince = Date.now();
    try { yt.loadVideoById(ytIds[ytPos]); } catch { /* player not ready */ }
  }
  function ytQueue(ids, cross) {
    ytIds = ids; ytSkipped = 0; ytAuth = false; ytWidened = false;
    if (cross) ytCross(0, 3.5); else ytLoad(0);
    clearInterval(ytWatch);
    ytWatch = setInterval(ytCheck, CAN_CROSSFADE ? 1500 : 500);
  }
  function ytCheck() {
    if (!st.playingMood || st.playingProvider !== 'youtube' || !yt) { clearInterval(ytWatch); return; }
    let state, err;
    try { state = yt.getPlayerState(); err = yt.getVideoData()?.errorCode; } catch { return; }
    if (state === 1 && !ytBusy && CAN_CROSSFADE && ytIds.length > 1) {
      let left = Infinity, dur = 0; try { dur = yt.getDuration(); left = dur - yt.getCurrentTime(); } catch { /* ignore */ }
      if (dur > 30 && left < 4.5) { ytCross(ytPos + 1, 3.5); return; }
    }
    // iPhone/iPad: no second player and no volume control (iOS ignores it), so load the next song during the
    // last second or so, which is nearly always silent anyway; the loading pause then mostly overlaps it.
    if (state === 1 && !CAN_CROSSFADE && ytIds.length > 1) {
      let left = Infinity, dur = 0; try { dur = yt.getDuration(); left = dur - yt.getCurrentTime(); } catch { /* ignore */ }
      if (dur > 30 && left < 1.6) { ytLoad(ytPos + 1); return; }
    }
    if (ytBusy) return;
    if (state === 1 || state === 2 || state === 3) { ytSkipped = 0; ytStuckSince = Date.now(); return; }
    if (state === 0) { ytLoad(ytPos + 1); return; }               // finished: next track
    if (err === 'auth') ytAuth = true;
    else if (err) { const tr = titleCfg()?.tracks?.find(x => x.uri === ytIds[ytPos]); if (tr && !tr.broken) { tr.broken = true; save(); } }
    // Allow time for slow starts and (without Premium) pre-roll ads before skipping.
    if (!err && Date.now() - ytStuckSince < 12000) { if (state === 5) try { yt.playVideo(); } catch { /* ignore */ } return; }
    if (++ytSkipped < ytIds.length) { ytLoad(ytPos + 1); return; }
    // Nothing in this mood would play: widen to the whole soundtrack once before giving up.
    const all = (titleCfg()?.tracks || []).map(t => t.uri).filter(u => !ytIds.includes(u));
    if (!ytWidened && all.length) { ytWidened = true; ytIds = [...ytIds, ...all.sort(() => Math.random() - 0.5)]; ytLoad(ytPos + 1); return; }
    clearInterval(ytWatch);
    setStatus(ytAuth ? 'YouTube wants a signed-in viewer for these videos. Sign in at youtube.com in this browser, then pick a mood again.' : 'YouTube would not play these videos here. Try another playlist or Spotify.');
  }
  async function ytFade(p, to) {
    const from = p.getVolume();
    for (let i = 1; i <= 6; i++) { p.setVolume(Math.round(from + (to - from) * i / 6)); await sleep(70); }
  }

  /* ---------- playback ---------- */
  async function pickDevice() {
    const { devices } = await api('/me/player/devices');
    st.devices = devices || [];
    return st.devices.find(d => d.id === cfg.deviceId) || st.devices.find(d => d.is_active) || st.devices.find(d => d.type === 'Computer') || st.devices[0] || null;
  }
  async function spotifyFade(dev, target) {
    if (!dev?.supports_volume) return;
    const from = dev.volume_percent ?? target;
    if (from === target) return;
    for (let i = 1; i <= 4; i++) {
      try { await api(`/me/player/volume?volume_percent=${Math.round(from + (target - from) * i / 4)}&device_id=${dev.id}`, { method: 'PUT' }); } catch { return; }
      await sleep(220);
    }
  }
  // Moods that sit well next to each other, used to pad out a mood with few tracks.
  const NEAR = { calm: ['romantic', 'comedy'], comedy: ['calm'], romantic: ['calm', 'sad'], tense: ['sad'], sad: ['romantic', 'calm'] };
  const MIN_POOL = 6;
  const recent = [];   // recently played track ids, played last when a mood comes round again
  function moodQueue(mood) {
    const tracks = (titleCfg()?.tracks || []).filter(x => !x.uri.startsWith('list:') && !x.broken);
    const shuffle = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    const take = list => shuffle(list.filter(x => !pool.includes(x)));
    let pool = [];
    pool.push(...take(tracks.filter(x => x.mood === mood)));
    if (pool.length < MIN_POOL) pool.push(...take(tracks.filter(x => x.mood === 'any')));
    for (const m of NEAR[mood] || []) if (pool.length < MIN_POOL) pool.push(...take(tracks.filter(x => x.mood === m)));
    if (pool.length < MIN_POOL) pool.push(...take(tracks));
    const ids = pool.map(x => x.uri);
    // Fresh tracks first; anything heard recently goes to the back of the queue.
    return [...ids.filter(i => !recent.includes(i)), ...ids.filter(i => recent.includes(i))];
  }
  function heard(id) {
    if (!id) return;
    const i = recent.indexOf(id); if (i >= 0) recent.splice(i, 1);
    recent.push(id); if (recent.length > 30) recent.shift();
  }
  async function playMood(mood) {
    const t = titleCfg(), p = provider();
    if (!cfg.enabled || !t?.tracks?.length) return;
    const ids = moodQueue(mood);
    if (!ids.length) return;
    if (st.playingProvider && st.playingProvider !== p) await stopMusic();
    const vol = cfg.volume ?? 60;
    try {
      if (p === 'spotify') {
        const dev = await pickDevice();
        if (!dev) { setStatus('Open Spotify on your PC or phone, then press ↻.'); return; }
        if (st.playingMood && dev.is_active) await spotifyFade(dev, Math.round(vol * 0.25));
        await api(`/me/player/play?device_id=${dev.id}`, { method: 'PUT', body: JSON.stringify({ uris: ids }) });
        // Our list is already shuffled; play it through in order and loop the whole list, not one song.
        try { await api(`/me/player/shuffle?state=false&device_id=${dev.id}`, { method: 'PUT' }); } catch { /* optional */ }
        try { await api(`/me/player/repeat?state=context&device_id=${dev.id}`, { method: 'PUT' }); } catch { /* optional */ }
        await sleep(300);
        await spotifyFade({ ...dev, volume_percent: st.playingMood ? Math.round(vol * 0.25) : dev.volume_percent }, vol);
        setStatus(`Playing ${MOOD_LABEL[mood] || mood} on ${dev.name}`);
      } else {
        const player = await ytPlayer();
        const playing = player.getPlayerState?.() === 1;
        const same = playing && ids.length === ytIds.length && ids.every(i => ytIds.includes(i));
        if (!same && st.playingMood && playing && CAN_CROSSFADE) ytQueue(ids, true);
        else if (!same) {
          if (st.playingMood && playing) await ytFade(player, Math.round(vol * 0.25));
          ytQueue(ids);
          if (st.playingMood) { await sleep(600); await ytFade(player, vol); } else player.setVolume(vol);
        }
        setStatus(`Playing ${MOOD_LABEL[mood] || mood} on YouTube`);
      }
      st.playingMood = mood; st.playingProvider = p; st.lastSwitch = Date.now(); st.paused = false;
      updateNow();
    } catch (e) {
      setStatus(e.reason === 'PREMIUM_REQUIRED' ? 'Spotify Premium is needed for playback control.' : e.message);
    }
  }

  /* ---------- media controls ---------- */
  async function control(action) {
    const p = st.playingProvider || provider();
    try {
      if (!st.playingMood) { if (action === 'toggle') { st.manual = st.manual && !!st.mood; await playMood(st.mood || 'calm'); st.mood ||= 'calm'; } return; }
      if (p === 'youtube') {
        if (!yt) return;
        if (action === 'next') ytCross(ytPos + 1, 1.2);
        else if (action === 'prev') (yt.getCurrentTime?.() > 5 ? yt.seekTo(0, true) : ytCross(ytPos - 1, 1.2));
        else if (action === 'toggle') { if (yt.getPlayerState() === 1) { yt.pauseVideo(); st.paused = true; } else { yt.playVideo(); st.paused = false; } }
      } else {
        if (action === 'next') await api('/me/player/next', { method: 'POST' });
        else if (action === 'prev') await api('/me/player/previous', { method: 'POST' });
        else if (action === 'toggle') {
          if (st.paused) { await api('/me/player/play', { method: 'PUT' }); st.paused = false; }
          else { await api('/me/player/pause', { method: 'PUT' }); st.paused = true; }
        }
      }
    } catch (e) { setStatus(e.message); }
    setTimeout(updateNow, 600);
    renderCorner();
  }
  let volTimer = null;
  function setVolume(v) {
    cfg.volume = Math.max(0, Math.min(100, Math.round(v))); save();
    const p = st.playingProvider || provider();
    if (p === 'youtube') { try { yt?.setVolume(cfg.volume); if (cfg.volume) yt?.unMute(); } catch { /* not ready */ } return; }
    // Spotify rate-limits volume calls, so send only the last value while dragging.
    clearTimeout(volTimer);
    volTimer = setTimeout(async () => {
      try {
        const dev = st.devices.find(d => d.id === cfg.deviceId) || st.devices.find(d => d.is_active) || await pickDevice();
        if (dev) await api(`/me/player/volume?volume_percent=${cfg.volume}&device_id=${dev.id}`, { method: 'PUT' });
      } catch (e) { setStatus(e.reason === 'VOLUME_CONTROL_DISALLOW' ? 'This Spotify device doesn\'t allow volume control; change it in the Spotify app.' : e.message); }
    }, 250);
  }
  async function stopMusic() {
    const was = st.playingProvider;
    st.playingMood = null; st.playingProvider = null; st.now = null;
    if (was === 'youtube' || yt) { for (const pl of [yt, ytOther]) try { pl?.pauseVideo(); } catch { /* not ready */ } }
    if (was === 'spotify') { try { await api('/me/player/pause', { method: 'PUT' }); } catch { /* nothing playing */ } }
    renderCorner(); render();
  }
  function setMood(mood, manual) {
    st.manual = manual;
    if (mood === st.mood && st.playingMood === mood) { render(); return; }
    st.mood = mood;
    render();
    playMood(mood);
  }

  /* ---------- now playing ---------- */
  async function updateNow() {
    const p = st.playingProvider || provider();
    try {
      if (p === 'youtube') {
        if (!yt?.getVideoData) { st.now = null; }
        else {
          const d = yt.getVideoData(), src = titleCfg()?.source;
          const playing = [1, 3].includes(yt.getPlayerState());
          st.now = d?.title && (playing || st.playingMood) ? { track: d.title, by: d.author || '', album: src?.name || 'YouTube', link: sourceLink('youtube', src, d.video_id), linkLabel: src?.type === 'playlist' ? 'Open playlist on YouTube' : 'Open on YouTube' } : null;
        }
      } else if (signedIn()) {
        const j = await api('/me/player');
        const it = j?.item;
        if (it?.uri && j.is_playing) heard(it.uri);
        if (j) st.paused = !j.is_playing;
        st.now = it && (j.is_playing || st.playingMood) ? {
          track: it.name, by: (it.artists || []).map(a => a.name).join(', '),
          album: it.album?.name || '', art: (it.album?.images || []).slice(-2)[0]?.url || it.album?.images?.[0]?.url || '', link: it.album?.external_urls?.spotify || (it.album?.id ? `https://open.spotify.com/album/${it.album.id}` : ''),
          linkLabel: 'Open album on Spotify',
        } : null;
      } else st.now = null;
    } catch { /* keep the last value */ }
    renderCorner(); render();
  }
  setInterval(() => { if (st.titleId && (st.playingMood || !panel.classList.contains('om-hidden'))) updateNow(); }, 5000);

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
    const pv = document.documentElement.dataset.omPanelSrc;
    if (pv && document.getElementById('om-pv')) return pv;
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
      const rec = titleRec();
      const base = rec.baseline || (rec.baseline = { ...PRIOR, n: 0 });
      st.history.push(Object.fromEntries(MOODS.map(m => [m, (scores[m] || 0) / Math.max(base[m], 0.03)])));
      if (st.history.length > WINDOW) st.history.shift();
      const a = base.n < 20 ? 0.15 : 0.04;   // learn this series' usual levels: quickly at first, then slowly
      for (const m of MOODS) base[m] = base[m] * (1 - a) + (scores[m] || 0) * a;
      base.n++; save();
      const avg = Object.fromEntries(MOODS.map(m => [m, st.history.reduce((s, h) => s + h[m], 0) / st.history.length]));
      const [cand, lift] = MOODS.filter(m => m !== 'calm').map(m => [m, avg[m]]).sort((x, y) => y[1] - x[1])[0];
      const top = lift >= STANDOUT ? cand : 'calm';   // calm is the default for ordinary pages
      st.detected = top === 'calm' ? 'Calm (nothing stands out)' : `${MOOD_LABEL[top]} (${lift.toFixed(1)}× usual)`;
      const due = !st.playingMood || Date.now() - st.lastSwitch > SWITCH_AFTER_MS;
      if (top !== st.mood && due) setMood(top, false); else render();
    } catch (e) { st.modelNote = 'Mood detection error: ' + e.message; render(); }
    finally { classifying = false; }
  }
  setInterval(autoTick, 1500);
  // Without auto mood, start on calm once a soundtrack is available.
  setInterval(() => {
    if (cfg.enabled && !cfg.auto && !st.manual && !st.playingMood && titleCfg()?.tracks?.length && (provider() === 'youtube' || signedIn())) setMood('calm', false);
  }, 3000);

  /* ---------- UI ---------- */
  const css = `
  #om-mu-btn{font:13px Inter,system-ui,sans-serif;color:var(--r-text,#e9e5dd);background:var(--r-surface,#202123);border:1px solid var(--r-border,#ffffff22);border-radius:999px;padding:8px 14px;cursor:pointer;box-shadow:0 4px 16px #0004}
  #om-mu-btn.on{border-color:#1db954}
  #om-mu-btn.om-hidden,#om-mu.om-hidden,#om-np.om-hidden{display:none}
  #om-mu{width:340px;box-sizing:border-box;font:13px Inter,system-ui,sans-serif;color:var(--r-text,#e9e5dd);background:var(--r-surface,#202123);border:1px solid var(--r-border,#ffffff22);border-radius:14px;padding:14px;box-shadow:0 10px 40px #0006}
  #om-mu h3{margin:0 0 8px;font-size:14px}
  #om-mu h4{margin:14px 0 6px;font-size:12px;color:var(--r-muted,#a2a39e);font-weight:600;text-transform:uppercase;letter-spacing:.06em}
  #om-mu p{margin:6px 0;line-height:1.45;color:var(--r-muted,#a2a39e)}
  #om-mu ol{margin:6px 0 6px 18px;padding:0;line-height:1.5;color:var(--r-muted,#a2a39e)}
  #om-mu code{background:#0004;padding:1px 5px;border-radius:4px;color:var(--r-text,#e9e5dd);user-select:all}
  #om-mu a{color:var(--r-accent,#c8dd9b)}
  #om-mu input[type=text],#om-mu select{width:100%;box-sizing:border-box;font:inherit;color:inherit;background:#0003;border:1px solid var(--r-border,#ffffff22);border-radius:8px;padding:7px 9px;margin:4px 0}
  #om-mu button{font:inherit;color:inherit;background:#0003;border:1px solid var(--r-border,#ffffff22);border-radius:8px;padding:6px 10px;cursor:pointer;margin:2px 2px 2px 0}
  #om-mu button:hover{border-color:var(--r-accent,#c8dd9b)}
  #om-mu button.sel{background:#1db954;color:#06140b;border-color:transparent}
  #om-mu .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
  #om-mu .tr{display:grid;grid-template-columns:1fr 96px;gap:6px;align-items:center;padding:2px 0}
  #om-mu .tr span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #om-mu .tr select{margin:0;padding:4px 6px}
  #om-mu .status{color:var(--r-text,#e9e5dd)}
  #om-mu .now{margin-top:12px;padding-top:10px;border-top:1px solid var(--r-border,#ffffff22)}
  #om-mu .now b{color:var(--r-text,#e9e5dd)}
  #om-mu label.chk{display:flex;gap:8px;align-items:center;margin:6px 0;color:var(--r-text,#e9e5dd)}
  #om-mu label.chk{flex-direction:row;justify-content:flex-start;text-align:left;font-weight:400;font-size:13px}
  #om-mu label.chk input{width:16px;height:16px;min-height:0;padding:0;margin:0;flex:0 0 16px;accent-color:#1db954}
  #om-np{position:fixed;left:max(16px,env(safe-area-inset-left));bottom:calc(92px + env(safe-area-inset-bottom));z-index:1003;max-width:min(360px,calc(100vw - 32px));font:12px Inter,system-ui,sans-serif;color:var(--r-text,#e9e5dd);background:var(--r-surface,#202123);border:1px solid var(--r-border,#ffffff22);border-radius:12px;padding:8px 10px;box-shadow:0 4px 16px #0005}
  #om-np .om-np-video{display:none;margin-bottom:6px;border-radius:8px;overflow:hidden;line-height:0}
  #om-np.has-yt .om-np-video{display:block}
  #om-np .om-np-art{display:none;gap:10px;align-items:center;width:240px;margin-bottom:6px}
  #om-np.has-sp .om-np-art{display:flex}
  #om-np .om-np-art img{width:64px;height:64px;border-radius:6px;object-fit:cover;flex:none;background:#0003}
  #om-np .om-np-art .big{font-size:14px;font-weight:700;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  #om-np .om-np-art .by{opacity:.8;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #om-np .om-np-art .src{font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:#1ed760;margin-bottom:2px}
  #om-np .om-np-video iframe{width:240px;height:135px;border:0}
  #om-np .om-np-video{position:relative;isolation:isolate}
  #om-np .om-np-video .yt-slot.spare{position:absolute;inset:0;opacity:.01;pointer-events:none;z-index:-1}
  #om-np .t{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #om-np .a{opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #om-np a{color:inherit;text-decoration:none}
  #om-np .om-np-ctrl{display:flex;align-items:center;gap:4px;margin-top:6px}
  #om-np .om-np-ctrl button{font:14px/1 system-ui,sans-serif;color:inherit;background:#0003;border:1px solid var(--r-border,#ffffff22);border-radius:8px;width:32px;height:28px;cursor:pointer;padding:0}
  #om-np .om-np-ctrl button:hover{border-color:var(--r-accent,#c8dd9b)}
  #om-np .om-np-vol{display:flex;align-items:center;gap:4px;margin-left:6px;flex:1;min-width:90px;font-size:12px}
  #om-np .om-np-vol input{flex:1;min-width:60px;width:auto;height:auto;margin:0;accent-color:var(--r-accent,#c8dd9b)}
  #om-np a:hover{text-decoration:underline}
  body:has(.reader-panel-backdrop) #om-np{display:none}`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.id = 'om-mu-btn'; btn.type = 'button'; btn.className = 'om-hidden'; btn.textContent = '♪ Music';
  const panel = document.createElement('div');
  panel.id = 'om-mu'; panel.className = 'om-pop om-hidden';
  // The corner card is always in the page once music is set up, so YouTube's player keeps running.
  const corner = document.createElement('div');
  corner.id = 'om-np'; corner.className = 'om-hidden';
  corner.innerHTML = `<div class="om-np-video"></div><div class="om-np-art"></div><div class="om-np-text"></div>
    <div class="om-np-ctrl"><button type="button" data-c="prev" title="Previous" aria-label="Previous track">⏮</button><button type="button" data-c="toggle" class="om-np-play" title="Play/pause" aria-label="Play or pause">⏸</button><button type="button" data-c="next" title="Next" aria-label="Next track">⏭</button>
    <span class="om-np-vol" title="Volume">🔊<input type="range" min="0" max="100" step="1" aria-label="Music volume"></span></div>`;
  corner.querySelector('.om-np-ctrl').addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (b) control(b.dataset.c); });
  const volInput = corner.querySelector('.om-np-vol input');
  volInput.value = String(cfg.volume ?? 60);
  volInput.addEventListener('input', () => setVolume(Number(volInput.value)));
  for (const t of ['keydown']) volInput.addEventListener(t, e => e.stopPropagation());
  for (const el of [btn, panel, corner]) for (const t of ['click', 'pointerdown', 'touchstart', 'wheel']) el.addEventListener(t, e => e.stopPropagation());
  btn.addEventListener('click', () => { if (!panel.classList.toggle('om-hidden')) { window.omDock?.opened('music'); updateNow(); } render(); });
  window.omDock?.onOther('music', () => panel.classList.toggle('om-hidden', true));
  // For the Stats page: read-only Spotify calls with the same sign-in.
  window.omSpotify = {
    signedIn,
    configured: () => !!cfg.clientId,
    hasScopes: (...need) => need.every(x => (token.scope || '').split(' ').includes(x)),
    get: path => api(path),
    connect,
  };

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function setStatus(s) { st.status = s; render(); }

  function renderCorner() {
    const inReader = !!st.titleId;
    const show = inReader && cfg.enabled && (!!st.now || !!st.playingProvider || !!titleCfg()?.tracks?.length);
    corner.classList.toggle('om-hidden', !show);
    const playBtn = corner.querySelector('.om-np-play');
    const playing = !!st.playingMood && !st.paused;
    if (playBtn.textContent !== (playing ? '⏸' : '▶')) playBtn.textContent = playing ? '⏸' : '▶';
    if (document.activeElement !== volInput && volInput.value !== String(cfg.volume ?? 60)) volInput.value = String(cfg.volume ?? 60);
    const n = st.now;
    // The box at the top follows what's playing: the YouTube video, or the Spotify song.
    const active = st.playingProvider || provider();
    corner.classList.toggle('has-yt', active === 'youtube' && !!yt);
    const sp = active === 'spotify' && !!n;
    corner.classList.toggle('has-sp', sp);
    if (sp) {
      const html = `${n.art ? `<img src="${esc(n.art)}" alt="">` : ''}<div style="min-width:0"><div class="src">Spotify</div><div class="big" title="${esc(n.track)}">${esc(n.track)}</div><div class="by">${esc(n.by)}</div></div>`;
      const art = corner.querySelector('.om-np-art');
      if (art.dataset.key !== n.track + n.art) { art.innerHTML = html; art.dataset.key = n.track + n.art; }
    }
    if (active === 'spotify' && yt?.pauseVideo && [1, 3].includes(yt.getPlayerState?.())) try { yt.pauseVideo(); } catch { /* ignore */ }
    corner.querySelector('.om-np-text').innerHTML = sp
      ? `<div class="a">${n.link ? `<a href="${esc(n.link)}" target="_blank" rel="noreferrer" title="${esc(n.linkLabel)}">${esc(n.album)}</a>` : esc(n.album)}</div>`
      : n
      ? `<div class="t" title="${esc(n.track)}">♪ ${esc(n.track)}</div><div class="a">${n.link ? `<a href="${esc(n.link)}" target="_blank" rel="noreferrer" title="${esc(n.linkLabel)}">${esc(n.album)}</a>` : esc(n.album)}${n.by ? ` · ${esc(n.by)}` : ''}</div>`
      : `<div class="a">${st.playingMood ? 'Loading…' : `Music ready: ${esc(titleCfg()?.source?.name || '')}`}</div>`;
  }

  function render() {
    btn.classList.toggle('on', !!st.playingMood);
    btn.textContent = st.playingMood ? `♪ ${MOOD_LABEL[st.playingMood]}` : '♪ Music';
    if (panel.classList.contains('om-hidden')) return;
    const p = provider(), t = titleCfg();
    let h = `<h3>Soundtrack</h3><div class="row">${['spotify', 'youtube'].map(x => `<button data-provider="${x}" class="${p === x ? 'sel' : ''}">${PROVIDER_LABEL[x]}</button>`).join('')}</div>`;
    const err = sessionStorage.getItem('omnireader:spotify-error');
    if (err) h += `<p class="status">${esc(err)}</p>`;
    if (p === 'spotify' && !signedIn()) {
      h += `<p>Plays music through your Spotify app (Premium). One-time setup:</p>
      <ol><li>Open <b>developer.spotify.com/dashboard</b>, sign in and choose <b>Create app</b>.</li>
      <li>Any name and description. Redirect URI: <code>${esc(REDIRECT)}</code></li>
      <li>Tick <b>Web API</b>, save, then copy the <b>Client ID</b>.</li></ol>
      <input type="text" data-k="clientId" placeholder="Spotify Client ID" value="${esc(cfg.clientId)}">
      <div class="row"><button data-a="connect">Connect Spotify</button></div>
      <p>Open Sekai at <code>${esc(location.origin)}</code> when connecting, the same address as the redirect URI. Or choose YouTube above, which needs no account.</p>`;
      panel.innerHTML = h; return;
    }
    if (p === 'youtube') h += `<p>Plays in a small YouTube player in the bottom-left corner. With YouTube Premium, sign in at youtube.com in this browser and it plays without ads. Some videos can't be played outside YouTube; those are skipped.</p>`;
    h += `<label class="chk"><input type="checkbox" data-k="enabled" ${cfg.enabled ? 'checked' : ''}> Play music while reading</label>
    <label class="chk"><input type="checkbox" data-k="autoPick" ${cfg.autoPick ? 'checked' : ''}> Find each series' soundtrack automatically</label>
    <label class="chk"><input type="checkbox" data-k="auto" ${cfg.auto ? 'checked' : ''}> Follow the mood of the pages automatically</label>`;
    h += `<h4>Mood</h4><div class="row">${MOODS.map(m => `<button data-mood="${m}" class="${st.mood === m ? 'sel' : ''}">${MOOD_LABEL[m]}</button>`).join('')}
      ${st.manual && cfg.auto ? '<button data-a="resume-auto">Back to auto</button>' : ''}<button data-a="pause">Pause</button></div>`;
    if (st.detected && cfg.auto) h += `<p>Pages look: ${esc(st.detected)}${st.manual ? ' (auto paused, you picked a mood)' : ''}</p>`;
    if (st.modelNote) h += `<p>${esc(st.modelNote)}</p>`;
    if (st.status) h += `<p class="status">${esc(st.status)}</p>`;
    if (p === 'spotify') h += `<h4>Playing on</h4><div class="row" style="flex-wrap:nowrap"><select data-k="deviceId"><option value="">Automatic</option>${st.devices.map(d => `<option value="${esc(d.id)}" ${d.id === cfg.deviceId ? 'selected' : ''}>${esc(d.name)} (${esc(d.type)})</option>`).join('')}</select><button data-a="devices" title="Refresh devices">↻</button></div>`;
    h += `<h4>${esc(st.titleName || 'This series')}</h4>`;
    if (t?.source) h += `<p>${({ album: 'Album', playlist: 'Playlist', search: 'Search', video: 'Video' })[t.source.type] || 'Source'}: <b>${esc(t.source.name)}</b>${t.source.by ? ` by ${esc(t.source.by)}` : ''} · ${t.tracks.length} track${t.tracks.length === 1 ? '' : 's'}</p>`;
    else h += `<p>No soundtrack chosen on ${PROVIDER_LABEL[p]} yet.</p>`;
    h += `<input type="text" data-k="link" placeholder="Paste a ${p === 'spotify' ? 'Spotify album or playlist' : 'YouTube playlist or video'} link">
      <div class="row"><button data-a="auto-pick">Find soundtrack automatically</button><button data-a="use-link">Use link</button><button data-a="search">Search ${PROVIDER_LABEL[p]}</button></div>`;
    if (st.searching) h += `<p>Searching…</p>`;
    if (st.resultsNote) h += `<p>${esc(st.resultsNote)}</p>`;
    for (const [i, r] of st.results.entries()) h += `<div class="tr"><span title="${esc(r.name)}${r.by ? ' · ' + esc(r.by) : ''}">${esc(r.name)} <small>(${esc(r.type)}${r.count ? `, ${r.count}` : ''}${r.by ? ', ' + esc(r.by) : ''}${r.score != null ? `, score ${r.score}` : ''})</small></span><button data-pick="${i}">Use</button></div>`;
    if (t?.tracks?.length > 1) {
      h += `<h4>Track moods</h4><p>Guessed from track names. Fix any that feel wrong; "Any" plays for every mood.</p>`;
      for (const [i, tr] of t.tracks.entries())
        h += `<div class="tr"><span title="${esc(tr.name)}">${esc(tr.name)}</span><select data-track="${i}">${['any', ...MOODS].map(m => `<option value="${m}" ${tr.mood === m ? 'selected' : ''}>${MOOD_LABEL[m]}</option>`).join('')}</select></div>`;
    }
    const n = st.now;
    const albumLink = n?.link || (t?.source ? sourceLink(p, t.source) : '');
    h += `<div class="now"><h4 style="margin-top:0">Now playing</h4>${n
      ? `<p><b>${esc(n.track)}</b>${n.by ? ` · ${esc(n.by)}` : ''}<br>from <b>${esc(n.album)}</b></p>`
      : '<p>Nothing playing.</p>'}${albumLink ? `<p><a href="${esc(albumLink)}" target="_blank" rel="noreferrer">${esc(n?.linkLabel || (p === 'spotify' ? `Open ${t?.source?.type || 'album'} on Spotify` : 'Open on YouTube'))} ↗</a></p>` : ''}</div>`;
    if (p === 'spotify') h += `<div class="row" style="margin-top:6px"><button data-a="disconnect">Disconnect Spotify</button></div>`;
    const typed = panel.querySelector('[data-k=link]')?.value || '';
    const focused = document.activeElement?.dataset?.k === 'link';
    panel.innerHTML = h;
    const link = panel.querySelector('[data-k=link]');
    if (link) { link.value = typed; if (focused) link.focus(); }
  }

  panel.addEventListener('change', e => {
    const k = e.target.dataset.k, tr = e.target.dataset.track;
    if (k === 'autoPick') { cfg.autoPick = e.target.checked; save(); if (cfg.autoPick) { tried.delete(`${provider()}:${st.titleId}`); autoPick(); } render(); }
    else if (k === 'enabled' || k === 'auto') {
      cfg[k] = e.target.checked; save();
      if (k === 'enabled' && !cfg.enabled) stopMusic();
      if (k === 'auto' && cfg.auto) { st.manual = false; st.lastPage = null; }
      render();
    } else if (k === 'deviceId') { cfg.deviceId = e.target.value; save(); }
    else if (k === 'clientId') { cfg.clientId = e.target.value.trim(); save(); }
    else if (tr != null) { const x = titleCfg().tracks[Number(tr)]; x.mood = e.target.value; x.manual = true; save(); }
  });
  panel.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    sessionStorage.removeItem('omnireader:spotify-error');
    const a = b.dataset.a, p = provider();
    try {
      if (b.dataset.provider) {
        if (b.dataset.provider === p) return;
        const resume = st.mood && st.playingMood;
        await stopMusic();
        cfg.provider = b.dataset.provider; save();
        st.results = []; st.resultsNote = ''; st.status = '';
        render();
        if (titleCfg()?.tracks?.length) { if (resume) playMood(st.mood); } else autoPick();
      } else if (b.dataset.mood) setMood(b.dataset.mood, true);
      else if (b.dataset.pick != null) {
        const r = st.results[Number(b.dataset.pick)]; st.results = []; st.resultsNote = '';
        setStatus('Loading tracks…'); await loadSource(p, r); setStatus(''); playMood(st.mood || 'calm');
      }
      else if (a === 'connect') { cfg.clientId = panel.querySelector('[data-k=clientId]').value.trim(); save(); await connect(); }
      else if (a === 'auto-pick') await autoPick(true);
      else if (a === 'resume-auto') { st.manual = false; st.lastPage = null; render(); }
      else if (a === 'pause') { st.mood = null; st.manual = true; await stopMusic(); }
      else if (a === 'devices') { await pickDevice(); render(); }
      else if (a === 'disconnect') { await stopMusic(); token = {}; saveToken(); render(); }
      else if (a === 'use-link') {
        const src = parseLink(panel.querySelector('[data-k=link]').value);
        if (!src || src.p !== p) { setStatus(`That isn't a ${PROVIDER_LABEL[p]} ${p === 'spotify' ? 'album or playlist' : 'playlist or video'} link.`); return; }
        setStatus('Loading tracks…'); await loadSource(p, src); setStatus(''); playMood(st.mood || 'calm');
      } else if (a === 'search') {
        st.searching = true; st.results = []; st.resultsNote = ''; render();
        const q = `${st.titleName} soundtrack`;
        if (p === 'spotify') {
          const j = await api(`/search?${new URLSearchParams({ q, type: 'album,playlist', limit: '10' })}`);
          st.results = [
            ...(j.albums?.items || []).filter(Boolean).map(x => ({ type: 'album', id: x.id, name: x.name, by: x.artists?.map(a => a.name).join(', '), count: x.total_tracks })),
            ...(j.playlists?.items || []).filter(Boolean).map(x => ({ type: 'playlist', id: x.id, name: x.name, by: x.owner?.display_name })),
          ];
        } else {
          const j = await local(`/api/yt/search?${new URLSearchParams({ q: `${st.titleName} OST` })}`);
          st.results = (j.items || []).slice(0, 12);
        }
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
      st.history = []; st.lastPage = null; st.results = []; st.resultsNote = ''; st.detected = ''; st.status = '';
      if (had) stopMusic();
      renderCorner(); render();
    } else if (t && t.name && !st.titleName) { st.titleName = t.name; render(); }
    if (st.titleId && st.titleName) autoPick();
    if (reader && reader !== lastReader) {
      lastReader = reader;
      const cs = getComputedStyle(reader);
      for (const v of ['--r-surface', '--r-border', '--r-text', '--r-muted', '--r-accent']) for (const el of [btn, panel, corner]) el.style.setProperty(v, cs.getPropertyValue(v));
    }
    btn.style.opacity = reader?.classList.contains('reader-controls-hidden') && !st.playingMood ? '0.35' : '1';
  }

  async function start() {
    if (await finishSignIn()) return;
    if (window.omDock) { window.omDock.add(panel, 0); window.omDock.add(btn, 1); } else document.body.append(btn, panel);
    document.body.appendChild(corner);
    sync();
    new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    if (signedIn()) pickDevice().catch(() => {});
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
