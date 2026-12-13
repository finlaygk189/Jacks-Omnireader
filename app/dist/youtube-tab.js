// Jacks-Omnireader: YouTube tab. YouTube doesn't let other apps read your personal
// recommendations, so this builds a feed from what you actually watch: creators you
// follow here, plus theories/lore/reviews, openings and trailers for the shows on your
// AniList. Videos play in YouTube's own player, so your sign-in and Premium apply.
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const CACHE = 'omnireader:yt-cache2';
  const DEFAULT_CHANNELS = [{ q: '@GrandLineReview', name: 'GrandLineReview' }];

  const css = document.createElement('style');
  css.textContent = `
    .om-yt section{margin:0 0 28px}
    .om-yt .head{display:flex;align-items:center;gap:10px;margin-bottom:10px}
    .om-yt h2{font-size:17px;margin:0}
    .om-yt .head img{width:28px;height:28px;border-radius:50%}
    .om-yt .head .x{margin-left:auto;border:1px solid var(--border);background:var(--surface-raised);color:var(--muted);border-radius:7px;padding:4px 9px;cursor:pointer;font:inherit;font-size:12px}
    .om-yt .row{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:18px 14px}
    .om-yt .row.clip>.v.over{display:none}
    .om-yt .more{margin-top:12px;padding:7px 14px;border:1px solid var(--border);border-radius:999px;background:none;color:var(--muted);font:inherit;font-size:12px;font-weight:600;cursor:pointer}
    .om-yt .more:hover{color:var(--text);border-color:var(--accent)}
    .om-yt .v{display:block;color:inherit;text-decoration:none;min-width:0;cursor:pointer;background:none;border:0;padding:0;text-align:left;font:inherit}
    .om-yt .v{display:block;width:100%}
    .om-yt .v .th{display:block;position:relative;aspect-ratio:16/9;border-radius:9px;overflow:hidden;background:var(--surface-raised)}
    .om-yt .v img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .25s}
    .om-yt .v:hover img{transform:scale(1.04)}
    .om-yt .v .len{position:absolute;right:6px;bottom:6px;background:#000c;color:#fff;font-size:11px;font-weight:700;padding:1px 6px;border-radius:4px}
    .om-yt .v b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:13px;line-height:1.35;margin:8px 0 3px}
    .om-yt .v small{color:var(--muted);font-size:12px}
    .om-yt .add{display:flex;gap:8px;flex-wrap:wrap;margin:-4px 0 18px}
    .om-yt .add input{flex:1;min-width:220px;width:auto}
    .om-yt .head img{object-fit:cover;background:var(--surface-raised)}
    .om-yt .btn{padding:9px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
    .om-yt .note{color:var(--muted);font-size:13px}
    .om-yt-modal{position:fixed;inset:0;z-index:2000;background:#000d;display:flex;align-items:center;justify-content:center;padding:20px}
    .om-yt-modal .box{width:min(1200px,100%);}
    .om-yt-modal .frame{position:relative;aspect-ratio:16/9;background:#000;border-radius:10px;overflow:hidden}
    .om-yt-modal iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
    .om-yt-modal .bar{display:flex;gap:12px;align-items:center;margin-top:10px;color:#ddd;font-size:14px}
    .om-yt-modal .bar b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .om-yt .mode{display:flex;align-items:center;gap:10px;margin:-6px 0 20px;font-size:13px;color:var(--muted)}
    .om-yt .seg{display:inline-flex;gap:2px;padding:3px;border:1px solid var(--border);border-radius:99px}
    .om-yt .seg button{border:0;background:none;color:var(--muted);font:inherit;font-size:12px;padding:5px 12px;border-radius:99px;cursor:pointer}
    .om-yt .seg button.on{background:var(--accent-soft);color:var(--accent)}
    #om-mini{position:fixed;z-index:1005;width:var(--w,420px);background:#000;border-radius:12px;overflow:hidden;box-shadow:0 18px 50px #000a;border:1px solid #ffffff1f}
    #om-mini .frame{position:relative;aspect-ratio:16/9}
    #om-mini iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
    #om-mini .bar{display:flex;align-items:center;gap:4px;padding:6px 6px 6px 12px;background:#141518;color:#ddd;font-size:12px;cursor:grab;user-select:none}
    #om-mini .bar b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
    #om-mini .bar button,#om-mini .bar a{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:26px;border:0;border-radius:6px;background:none;color:#bbb;font:inherit;font-size:14px;cursor:pointer;text-decoration:none}
    #om-mini .bar button:hover,#om-mini .bar a:hover{background:#ffffff1a;color:#fff}
    #om-mini.dragging .bar{cursor:grabbing}#om-mini.dragging iframe{pointer-events:none}
    .om-yt-modal .bar a,.om-yt-modal .bar button{color:#fff;background:#ffffff1a;border:0;border-radius:8px;padding:8px 12px;font:inherit;font-size:13px;cursor:pointer;text-decoration:none}
  `;
  document.head.appendChild(css);

  // Results are cached for an hour so the tab opens quickly and YouTube isn't asked twice.
  const cache = (() => { try { return JSON.parse(sessionStorage.getItem(CACHE) || '{}'); } catch { return {}; } })();
  async function cached(key, load) {
    const hit = cache[key];
    if (hit && Date.now() - hit.at < 3600_000) return hit.data;
    const data = await load();
    cache[key] = { at: Date.now(), data };
    try { sessionStorage.setItem(CACHE, JSON.stringify(cache)); } catch { /* full */ }
    return data;
  }
  const search = (q, newest) => cached(`s:${newest ? 1 : 0}:${q}`, () => api(`/api/yt/search?q=${encodeURIComponent(q)}${newest ? '&newest=1' : ''}`).then(r => r.items.filter(i => i.type === 'video')));
  const channel = q => cached(`c:${q}`, () => api(`/api/yt/channel?q=${encodeURIComponent(q)}`));

  const card = v => `<button class="v" data-v="${esc(v.id)}" data-t="${esc(v.name)}"><span class="th"><img src="https://i.ytimg.com/vi/${esc(v.id)}/hqdefault.jpg" alt="" loading="lazy">${v.length ? `<span class="len">${esc(v.length)}</span>` : ''}</span>
    <b>${esc(v.name)}</b><small>${esc([v.by, v.views, v.when].filter(Boolean).join(' · '))}</small></button>`;

  // How videos open: 'popup' (big, centred) or 'mini' (small player that stays while you browse). Saved on this device.
  const MODE = 'omnireader:yt-player';
  const mode = () => { try { return localStorage.getItem(MODE) || 'popup'; } catch { return 'popup'; } };
  const embed = id => `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&playsinline=1`;
  const frame = id => `<iframe src="${embed(id)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;

  function popup(id, title) {
    document.querySelector('.om-yt-modal')?.remove();
    const modal = document.createElement('div');
    modal.className = 'om-yt-modal';
    modal.innerHTML = `<div class="box"><div class="frame">${frame(id)}</div>
      <div class="bar"><b>${esc(title)}</b><button type="button" data-mini>Miniplayer ⧉</button><a href="https://www.youtube.com/watch?v=${encodeURIComponent(id)}" target="_blank" rel="noopener">Open on YouTube ↗</a><button type="button" data-close>Close ✕</button></div></div>`;
    const close = () => { modal.remove(); removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    modal.addEventListener('click', e => {
      if (e.target.closest('[data-mini]')) { close(); mini(id, title); return; }
      if (e.target === modal || e.target.closest('[data-close]')) close();
    });
    addEventListener('keydown', onKey);
    document.body.append(modal);
  }

  // Miniplayer: stays in the corner (drag it anywhere) and keeps playing as you move around Sekai.
  const POS = 'omnireader:yt-mini-pos';
  const SIZES = [340, 420, 560];
  function mini(id, title) {
    document.querySelector('.om-yt-modal')?.remove();
    let box = document.getElementById('om-mini');
    if (!box) {
      box = document.createElement('div');
      box.id = 'om-mini';
      document.body.append(box);
    }
    let pos = null;
    try { pos = JSON.parse(localStorage.getItem(POS) || 'null'); } catch { /* */ }
    const size = pos?.w && SIZES.includes(pos.w) ? pos.w : 420;
    box.style.setProperty('--w', size + 'px');
    box.innerHTML = `<div class="bar" title="Drag to move"><b>${esc(title)}</b>
      <button type="button" data-size title="Change size" aria-label="Change size">⤢</button>
      <button type="button" data-big title="Bigger view" aria-label="Bigger view">⛶</button>
      <a href="https://www.youtube.com/watch?v=${encodeURIComponent(id)}" target="_blank" rel="noopener" title="Open on YouTube" aria-label="Open on YouTube">↗</a>
      <button type="button" data-close title="Close" aria-label="Close">✕</button></div><div class="frame">${frame(id)}</div>`;
    const place = (x, y) => {
      const r = box.getBoundingClientRect();
      x = Math.min(Math.max(8, x), innerWidth - r.width - 8); y = Math.min(Math.max(8, y), innerHeight - r.height - 8);
      box.style.left = x + 'px'; box.style.top = y + 'px'; box.style.right = box.style.bottom = 'auto';
      return { x, y };
    };
    const save = extra => { try { localStorage.setItem(POS, JSON.stringify({ ...(JSON.parse(localStorage.getItem(POS) || '{}')), ...extra })); } catch { /* */ } };
    requestAnimationFrame(() => place(pos?.x ?? innerWidth - box.offsetWidth - 24, pos?.y ?? 24));
    box.querySelector('[data-close]').onclick = () => box.remove();
    box.querySelector('[data-big]').onclick = () => { box.remove(); popup(id, title); };
    box.querySelector('[data-size]').onclick = () => {
      const w = SIZES[(SIZES.indexOf(parseInt(getComputedStyle(box).getPropertyValue('--w')) || 420) + 1) % SIZES.length];
      box.style.setProperty('--w', w + 'px'); save({ w });
      requestAnimationFrame(() => { const r = box.getBoundingClientRect(); save(place(r.left, r.top)); });
    };
    const bar = box.querySelector('.bar');
    bar.addEventListener('pointerdown', e => {
      if (e.target.closest('button,a')) return;
      const r = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      box.classList.add('dragging'); bar.setPointerCapture(e.pointerId);
      const move = ev => place(ev.clientX - dx, ev.clientY - dy);
      const up = ev => { bar.removeEventListener('pointermove', move); box.classList.remove('dragging'); save(place(ev.clientX - dx, ev.clientY - dy)); };
      bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up, { once: true });
    });
  }
  addEventListener('resize', () => { const b = document.getElementById('om-mini'); if (b) { const r = b.getBoundingClientRect(); b.style.left = Math.min(r.left, innerWidth - r.width - 8) + 'px'; b.style.top = Math.min(r.top, innerHeight - r.height - 8) + 'px'; } });

  function play(id, title) {
    if (mode() === 'mini') mini(id, title); else popup(id, title);
    window.dispatchEvent(new CustomEvent('omnireader:video-playing'));
  }
  window.omYtPlay = play;
  window.omYtChannel = q => channel(q);

  // Show two rows of whatever fits the screen, with "Show more" for the rest.
  function fill(box, videos, empty = 'Nothing found this time.') {
    if (!videos.length) { box.innerHTML = `<p class="note">${esc(empty)}</p>`; return; }
    box.innerHTML = videos.map(card).join('');
    const cols = getComputedStyle(box).gridTemplateColumns.split(' ').length || 1;
    const keep = cols * 2;
    [...box.children].forEach((el, i) => el.classList.toggle('over', i >= keep));
    box.classList.toggle('clip', videos.length > keep);
    box.nextElementSibling?.classList.contains('more') && box.nextElementSibling.remove();
    if (videos.length > keep) {
      const more = document.createElement('button');
      more.type = 'button'; more.className = 'more'; more.textContent = `Show ${videos.length - keep} more`;
      more.addEventListener('click', () => { const open = box.classList.toggle('clip'); more.textContent = open ? `Show ${videos.length - keep} more` : 'Show less'; });
      box.after(more);
    }
  }
  const dedupe = (list, seen) => list.filter(v => !seen.has(v.id) && seen.add(v.id));
  // Clips of whole episodes and music-only uploads aren't what these rows are for.
  const noise = /\b(full episode|episode \d+ (eng|english) (sub|dub)|ost|soundtrack|asmr)\b/i;

  async function mount(host) {
    const root = document.createElement('div');
    root.className = 'om-yt';
    host.append(root);
    root.innerHTML = `<span class="eyebrow">WATCH</span><h1>YouTube</h1>
      <p class="sub">Picked from what you watch: creators you follow, plus theories, lore, reviews, openings and trailers for the shows on your AniList. Videos play with your YouTube sign-in, so Premium and your watch history apply. (YouTube doesn't let other apps read your personal recommended feed.)</p>
      <div class="mode">Play videos in <div class="seg" data-mode><button type="button" data-m="popup">Pop-up</button><button type="button" data-m="mini">Miniplayer</button></div></div>
      <section data-channels><div class="head"><h2>Your channels</h2></div>
        <div class="add"><input placeholder="Add a channel: @GrandLineReview or a name" aria-label="Channel to add"><button class="btn" type="button" data-add>Add</button></div><div data-chlist></div></section>
      <div data-shows><p class="note">Finding videos for your shows…</p></div>`;
    const modeBox = root.querySelector('[data-mode]');
    const showMode = () => { for (const b of modeBox.children) b.classList.toggle('on', b.dataset.m === mode()); };
    showMode();
    modeBox.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; try { localStorage.setItem(MODE, b.dataset.m); } catch { /* */ } showMode(); });
    root.addEventListener('click', e => {
      const v = e.target.closest('[data-v]');
      if (v) play(v.dataset.v, v.dataset.t);
    });

    // ----- channels -----
    let prefs = (await api('/api/anime/prefs/youtube').catch(() => ({}))).value;
    if (!prefs) prefs = { channels: DEFAULT_CHANNELS };
    const list = root.querySelector('[data-chlist]');
    const savePrefs = () => api('/api/anime/prefs/youtube', { method: 'PUT', body: prefs }).catch(() => {});
    async function drawChannel(entry, i) {
      const sec = document.createElement('section');
      sec.innerHTML = `<div class="head"><h2>${esc(entry.name || entry.q)}</h2><button class="x" type="button" title="Remove this channel">Remove</button></div><div class="row"><p class="note">Loading…</p></div>`;
      list.append(sec);
      sec.querySelector('.x').addEventListener('click', () => { prefs.channels = prefs.channels.filter(c => c !== entry); savePrefs(); sec.remove(); });
      try {
        const r = await channel(entry.q);
        if (!r.channel) { sec.querySelector('.row').innerHTML = `<p class="note">Couldn't find "${esc(entry.q)}" on YouTube. Try its @handle.</p>`; return; }
        // Remember the exact @handle once found, so the channel can't drift to a similar one.
        const stable = /^@/.test(r.channel.handle || '') ? r.channel.handle : entry.q;
        if (r.channel.name !== entry.name || stable !== entry.q || (r.channel.avatar && r.channel.avatar !== entry.avatar)) { entry.name = r.channel.name; entry.avatar = r.channel.avatar; entry.q = stable; savePrefs(); }
        sec.querySelector('h2').textContent = r.channel.name;
        if (r.channel.avatar) sec.querySelector('h2').insertAdjacentHTML('beforebegin', `<img src="${esc(r.channel.avatar.replace(/^\/\//, 'https://'))}" alt="" onerror="this.remove()">`);
        fill(sec.querySelector('.row'), r.videos, 'No videos found.');
      } catch (error) { sec.querySelector('.row').innerHTML = `<p class="note">${esc(error.message)}</p>`; }
    }
    // The starter channel is looked up by its exact @handle (an earlier name search could pick a look-alike).
    if (prefs.channels.some(c => c.q === 'GrandLineReview')) { prefs.channels = prefs.channels.map(c => c.q === 'GrandLineReview' ? { q: '@GrandLineReview', name: 'GrandLineReview' } : c); savePrefs(); }
    prefs.channels.forEach(drawChannel);
    const input = root.querySelector('.add input');
    const add = () => {
      const q = input.value.trim();
      if (!q || prefs.channels.some(c => c.q.toLowerCase() === q.toLowerCase())) return;
      const entry = { q };
      prefs.channels.push(entry); savePrefs(); input.value = '';
      drawChannel(entry, prefs.channels.length - 1);
    };
    root.querySelector('[data-add]').addEventListener('click', add);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });

    // ----- shows from your list -----
    const shows = root.querySelector('[data-shows]');
    let entries = [];
    try { entries = (await api('/api/anime/list')).entries; } catch { /* none */ }
    const name = e => e.title;
    const watching = entries.filter(e => ['CURRENT', 'REPEATING'].includes(e.status)).sort((a, b) => b.updatedAt - a.updatedAt);
    const recentDone = entries.filter(e => e.status === 'COMPLETED').sort((a, b) => b.updatedAt - a.updatedAt);
    const planning = entries.filter(e => e.status === 'PLANNING').sort((a, b) => b.updatedAt - a.updatedAt);
    const picks = [...watching.slice(0, 5), ...recentDone.slice(0, 2)];
    if (!picks.length) { shows.innerHTML = '<p class="note">Add shows to your list on the Anime tab (or AniList) and videos about them show up here.</p>'; return; }
    shows.innerHTML = '';
    const seen = new Set();
    const row = (title, sub) => {
      const sec = document.createElement('section');
      sec.innerHTML = `<div class="head"><h2>${esc(title)}</h2>${sub ? `<span class="note">${esc(sub)}</span>` : ''}</div><div class="row"><p class="note">Loading…</p></div>`;
      shows.append(sec);
      return sec.querySelector('.row');
    };
    // One row per show: theories, lore and reviews (newest first, then most relevant).
    for (const e of picks) {
      const box = row(`${name(e)}: theories, lore & reviews`, e.status === 'COMPLETED' ? 'recently finished' : `episode ${e.progress}${e.episodes ? '/' + e.episodes : ''}`);
      const queries = [`${name(e)} theory`, `${name(e)} lore explained`, `${name(e)} review`];
      Promise.allSettled(queries.map((q, i) => search(q, i === 0))).then(results => {
        const words = name(e).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2).slice(0, 3);
        const vids = results.flatMap(r => r.status === 'fulfilled' ? r.value : [])
          .filter(v => !noise.test(v.name) && words.every(w => v.name.toLowerCase().includes(w)));
        const unique = dedupe(vids, seen).slice(0, 16);
        fill(box, unique);
      });
    }
    // Openings, endings and trailers across your shows.
    const music = row('Openings & endings', 'from shows you\'re watching');
    Promise.allSettled(watching.slice(0, 6).map(e => search(`${name(e)} opening`, false))).then(results => {
      const vids = results.flatMap(r => r.status === 'fulfilled' ? r.value.slice(0, 3) : []).filter(v => /op|opening|ending|ed\b|creditless|ノンクレジット/i.test(v.name));
      const unique = dedupe(vids, seen);
      fill(music, unique);
    });
    if (planning.length) {
      const trailers = row('Trailers for your Plan to watch');
      Promise.allSettled(planning.slice(0, 8).map(e => search(`${name(e)} official trailer`, false))).then(results => {
        const vids = results.flatMap(r => r.status === 'fulfilled' ? r.value.slice(0, 1) : []).filter(v => /trailer|pv|teaser/i.test(v.name));
        const unique = dedupe(vids, seen);
        fill(trailers, unique);
      });
    }
  }
  const register = () => window.omViews.register({ id: 'youtube', prefix: '/youtube', title: 'YouTube', mount });
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
