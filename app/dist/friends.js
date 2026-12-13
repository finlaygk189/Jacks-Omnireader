// Sekai: Friends. People you follow on AniList: what they've been reading and watching,
// and what's on your list too. Follow people on anilist.co to fill it.
(() => {
  const api = (...a) => window.omViews.api(...a);
  const esc = v => window.omViews.esc(v);
  const num = n => Number(n || 0).toLocaleString('en-GB');
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${Math.max(1, m)}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
  const STATUS = { CURRENT: 'Watching/reading', PLANNING: 'Planning', COMPLETED: 'Completed', PAUSED: 'Paused', DROPPED: 'Dropped', REPEATING: 'Rewatching' };
  const mine = (m) => m.mine ? (STATUS[m.mine] || m.mine).replace('Watching/reading', m.type === 'ANIME' ? 'Watching' : 'Reading') : '';
  const href = m => m.type === 'ANIME' ? `/#/anime/${m.id}` : `/open/anilist/${m.id}?q=${encodeURIComponent(m.title)}${m.format === 'NOVEL' ? '&format=novel' : ''}`;

  const css = document.createElement('style');
  css.textContent = `
    .om-fr .note{color:var(--muted);font-size:13px}
    .om-fr .err{color:var(--danger);font-size:13px}
    .om-fr .people{display:flex;gap:12px;overflow-x:auto;padding-bottom:6px;margin-bottom:28px;scrollbar-width:thin}
    .om-fr .person{flex:none;width:150px;padding:14px 12px;border:1px solid var(--border);border-radius:12px;background:var(--surface);text-align:center;color:inherit;text-decoration:none}
    .om-fr .person:hover{border-color:var(--accent)}
    .om-fr .person img{width:56px;height:56px;border-radius:50%;object-fit:cover;margin:0 auto 8px;background:var(--surface-raised)}
    .om-fr .person b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-fr .person small{display:block;color:var(--muted);font-size:11px;margin-top:3px}
    .om-fr h2.sec{font-size:17px;margin:0 0 12px}
    .om-fr .cols{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:28px;align-items:start}
    @media(max-width:1100px){.om-fr .cols{grid-template-columns:1fr}}
    .om-fr .feed{display:flex;flex-direction:column;gap:10px}
    .om-fr .act{display:flex;gap:12px;align-items:center;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:inherit;text-decoration:none}
    .om-fr .act:hover{border-color:var(--accent)}
    .om-fr .act .cv{width:42px;height:60px;border-radius:5px;object-fit:cover;flex:none;background:var(--surface-raised)}
    .om-fr .act .who{width:22px;height:22px;border-radius:50%;object-fit:cover;vertical-align:-6px;margin-right:6px}
    .om-fr .act p{margin:0;font-size:13px;line-height:1.5;min-width:0}
    .om-fr .act small{color:var(--muted);font-size:12px}
    .om-fr .tag{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:99px;background:var(--accent-soft);color:var(--accent);font-size:11px;font-weight:600}
    .om-fr .shared{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:12px}
    .om-fr .shared a{color:inherit;text-decoration:none;font-size:12px}
    .om-fr .shared img{width:100%;aspect-ratio:2/3;object-fit:cover;border-radius:8px;background:var(--surface-raised);margin-bottom:6px}
    .om-fr .shared b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.3}
    .om-fr .shared small{display:block;color:var(--muted);margin-top:3px}
    .om-fr .person .av{position:relative;width:56px;margin:0 auto 8px}
    .om-fr .person .av img{margin:0}
    .om-fr .person .av i{position:absolute;right:0;bottom:2px;width:13px;height:13px;border-radius:50%;border:2px solid var(--surface);background:#6b7280}
    .om-fr .person.online .av i{background:#57cbde}.om-fr .person.playing .av i{background:#90ba3c}
    .om-fr .person.playing small.st{color:#90ba3c}.om-fr .person.online small.st{color:#57cbde}
    .om-fr .act .gm{width:92px;height:43px;border-radius:5px;object-fit:cover;flex:none;background:var(--surface-raised)}
    .om-fr .shared img.gm{aspect-ratio:460/215}
    .om-fr-modal{position:fixed;inset:0;z-index:2500;background:#000a;display:flex;align-items:flex-start;justify-content:center;padding:6vh 16px;overflow:auto}
    .om-fr-modal .box{width:min(860px,100%);background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:24px;box-shadow:0 24px 70px #000b}
    .om-fr-modal .top{display:flex;gap:16px;align-items:center;margin-bottom:18px}
    .om-fr-modal .top img{width:72px;height:72px;border-radius:12px;object-fit:cover}
    .om-fr-modal .top h2{margin:0 0 4px;font-size:22px}
    .om-fr-modal .top small{color:var(--muted)}
    .om-fr-modal .top .acts{margin-left:auto;display:flex;gap:8px}
    .om-fr-modal .top .acts a,.om-fr-modal .top .acts button{padding:7px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);font:inherit;font-size:12px;font-weight:600;cursor:pointer;text-decoration:none}
    .om-fr-modal .tl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:20px}
    @media(max-width:640px){.om-fr-modal .tl{grid-template-columns:repeat(2,minmax(0,1fr))}.om-fr-modal .top{flex-wrap:wrap}}
    .om-fr-modal .tl div{padding:12px 14px;border:1px solid var(--border);border-radius:10px}
    .om-fr-modal .tl b{display:block;font-size:20px}.om-fr-modal .tl span{color:var(--muted);font-size:12px}
    .om-fr-modal h3{font-size:14px;margin:18px 0 10px}
    .om-fr-modal .gl{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
    .om-fr-modal .gl div{display:flex;gap:10px;align-items:center;padding:8px;border:1px solid var(--border);border-radius:9px;min-width:0}
    .om-fr-modal .gl i{font-style:normal;color:var(--subtle);font-weight:700;width:18px;text-align:center;flex:none}
    .om-fr-modal .gl img{width:92px;height:43px;border-radius:5px;object-fit:cover;flex:none;background:var(--surface-raised)}
    .om-fr-modal .gl b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .om-fr-modal .gl small{color:var(--muted);font-size:12px}
    .om-fr-modal .note{color:var(--muted);font-size:13px}
    .om-fr .tabsrow{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
    .om-fr .tabsrow .pill-tabs{flex:1}
    .om-fr .ordbtn{display:flex;gap:8px;align-items:center}
    .om-fr .ordbtn button{padding:7px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface-raised);color:var(--text);font:inherit;font-size:12px;font-weight:600;cursor:pointer}
    .om-fr .ordbtn button:hover{border-color:var(--accent)}
    .om-fr .ordbtn button.on{background:var(--accent);border-color:var(--accent);color:#111}
    .om-fr .people.editing .person{cursor:grab;outline:1px dashed var(--border);position:relative;touch-action:none;user-select:none;-webkit-user-drag:none}
    .om-fr .people.editing .person.dragging{opacity:.45;cursor:grabbing;outline:2px solid var(--accent)}
    .om-fr .people.editing .person img,.om-fr .people.editing .person b{pointer-events:none}
    .om-fr .person .mv{display:none;justify-content:center;gap:6px;margin-top:8px}
    .om-fr .people.editing .person .mv{display:flex}
    .om-fr .person .mv button{width:30px;height:26px;border:1px solid var(--border);border-radius:6px;background:var(--surface-raised);color:var(--text);cursor:pointer;font-size:13px}
    .om-fr .person .mv button:hover{border-color:var(--accent);color:var(--accent)}
  `;
  document.head.appendChild(css);

  const TAB = 'omnireader:friends-tab';
  async function mount(host) {
    const page = document.createElement('div');
    page.className = 'page-enter om-fr';
    host.append(page);
    let tab = 'anilist';
    try { tab = localStorage.getItem(TAB) || tab; } catch { /* */ }
    const show = t => {
      tab = t; try { localStorage.setItem(TAB, t); } catch { /* */ }
      page.innerHTML = `<div class="page-heading"><div><span class="eyebrow">COMMUNITY</span><h1>Friends</h1><p data-sub>Loading…</p></div></div>
        <div class="tabsrow"><div class="pill-tabs library-tabs"><button type="button" data-t="anilist" class="${t === 'anilist' ? 'active' : ''}">AniList</button><button type="button" data-t="steam" class="${t === 'steam' ? 'active' : ''}">Steam</button></div>
        <div class="ordbtn" data-ord hidden><button type="button" data-edit>Edit order</button><button type="button" data-reset hidden>Reset to most active</button></div></div><div data-body></div>`;
      page.querySelector('.pill-tabs').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b && b.dataset.t !== tab) show(b.dataset.t); });
      (t === 'steam' ? steam : anilist)(page.querySelector('[data-body]'), text => { const p = page.querySelector('[data-sub]'); if (p) p.textContent = text; });
      orderControls(page, t, show);
    };
    show(tab);
    page.addEventListener('click', e => {
      const a = e.target.closest('a[data-go]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); window.omViews.go(a.getAttribute('href'));
    });
  }

  // Your own order for the friend cards (saved in Sekai, so it's the same on every device).
  let order = null;
  const loadOrder = async () => { if (!order) order = (await api('/api/anime/prefs/friends').catch(() => ({}))).value || { steam: [], anilist: [] }; return order; };
  const saveOrder = () => api('/api/anime/prefs/friends', { method: 'PUT', body: { steam: order.steam || [], anilist: order.anilist || [] } }).catch(() => {});
  const sortBy = (list, keys, key) => { const rank = new Map(keys.map((k, i) => [k, i])); return [...list].sort((a, b) => (rank.get(key(a)) ?? 1e9) - (rank.get(key(b)) ?? 1e9)); };
  function orderControls(page, tab, show) {
    const box = page.querySelector('[data-ord]'), edit = box.querySelector('[data-edit]'), reset = box.querySelector('[data-reset]');
    const people = () => page.querySelector('.people');
    // Shown once the cards are on the page.
    const wait = setInterval(() => { if (!page.isConnected) return clearInterval(wait); if (people()) { clearInterval(wait); box.hidden = false; reset.hidden = !(order?.[tab] || []).length; } }, 300);
    edit.addEventListener('click', () => {
      const list = people(); if (!list) return;
      const editing = list.classList.toggle('editing');
      edit.classList.toggle('on', editing);
      edit.textContent = editing ? 'Done (drag to reorder)' : 'Edit order';
      if (!editing) { order[tab] = [...list.querySelectorAll('.person')].map(p => p.dataset.key); saveOrder(); reset.hidden = false; }
    });
    reset.addEventListener('click', () => { order[tab] = []; saveOrder(); show(tab); });
  }
  const moveButtons = '<div class="mv"><button type="button" data-mv="-1" aria-label="Move left">◀</button><button type="button" data-mv="1" aria-label="Move right">▶</button></div>';
  // Drag cards (mouse or touch) to reorder while editing; the ◀ ▶ buttons still work too.
  document.addEventListener('pointerdown', e => {
    const list = e.target.closest('.om-fr .people.editing');
    const card = e.target.closest('.person');
    if (!list || !card || e.target.closest('[data-mv]') || e.button > 0) return;
    e.preventDefault();
    card.classList.add('dragging');
    card.setPointerCapture?.(e.pointerId);
    let scroll = 0;
    const timer = setInterval(() => { if (scroll) list.scrollLeft += scroll; }, 16);
    const move = ev => {
      const r = list.getBoundingClientRect();
      scroll = ev.clientX < r.left + 60 ? -12 : ev.clientX > r.right - 60 ? 12 : 0;
      const over = document.elementsFromPoint(ev.clientX, ev.clientY).find(el => el.classList?.contains('person') && el !== card && el.parentElement === list);
      if (!over) return;
      const box = over.getBoundingClientRect();
      list.insertBefore(card, ev.clientX < box.left + box.width / 2 ? over : over.nextElementSibling);
    };
    const up = () => { clearInterval(timer); card.classList.remove('dragging'); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });

  // Click a Steam friend to see their profile (Ctrl/Cmd-click still opens Steam).
  document.addEventListener('click', e => {
    const card = e.target.closest('.om-fr .people:not(.editing) .person[data-steam]');
    if (!card || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); steamProfile(card.dataset.key);
  });
  async function steamProfile(id) {
    document.querySelector('.om-fr-modal')?.remove();
    const wrap = document.createElement('div');
    wrap.className = 'om-fr-modal';
    wrap.innerHTML = '<div class="box"><p class="note">Loading…</p></div>';
    const close = () => { wrap.remove(); removeEventListener('keydown', key); };
    const key = e => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', key);
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
    document.body.append(wrap);
    const box = wrap.querySelector('.box');
    let d;
    try { d = await api(`/api/games/friend/${id}`); } catch (error) { box.innerHTML = `<p class="err">${esc(error.message)}</p>`; return; }
    const h = m => m >= 60 ? `${num(Math.round(m / 60))} h` : `${m} min`;
    const img = a => `<img src="https://cdn.akamai.steamstatic.com/steam/apps/${a}/header.jpg" alt="" loading="lazy" data-app-img="${a}">`;
    const list = (games, line, ranked) => `<div class="gl">${games.map((g, i) => `<div>${ranked ? `<i>${i + 1}</i>` : ''}${img(g.appid)}<span style="min-width:0"><b>${esc(g.name)}</b><small>${line(g)}</small></span></div>`).join('')}</div>`;
    const p = d.player;
    const status = p.state === 'playing' ? `Playing ${esc(p.playing)}` : p.state === 'online' ? 'Online' : p.lastOnline ? `Online ${ago(p.lastOnline)}` : 'Offline';
    box.innerHTML = `<div class="top"><img src="${esc(p.avatar || '')}" alt=""><div><h2>${esc(p.name)}</h2><small>${status}${p.level != null ? ` · Steam level ${num(p.level)}` : ''}${p.since ? ` · on Steam since ${new Date(p.since).getFullYear()}` : ''}</small></div>
        <div class="acts"><a href="${esc(p.url)}" target="_blank" rel="noopener">Steam profile ↗</a><button type="button" data-close>Close</button></div></div>
      ${d.hidden ? '<p class="note">Their game details are private on Steam, so their games can\'t be shown.</p>' : `
      <div class="tl"><div><b>${h(d.totals.minutes)}</b><span>played in total</span></div><div><b>${num(d.totals.games)}</b><span>games owned</span></div>
        <div><b>${num(d.totals.played)}</b><span>games played</span></div><div><b>${num(d.totals.shared)}</b><span>you both own</span></div></div>
      <h3>Top games</h3>${list(d.top, g => `${h(g.minutes)}${g.yours != null ? ` · You: ${h(g.yours)}` : ''}`, true)}
      ${d.recent.length ? `<h3>Last two weeks</h3>${list(d.recent, g => `${h(g.recentMinutes)} lately · ${h(g.minutes)} total`)}` : ''}
      ${d.shared.length ? `<h3>Games you both play</h3>${list(d.shared, g => `Them: ${h(g.minutes)} · You: ${h(g.yours)}`)}` : ''}`}`;
    box.querySelector('[data-close]').addEventListener('click', close);
  }
  document.addEventListener('click', e => {
    const list = e.target.closest('.om-fr .people');
    if (!list?.classList.contains('editing')) return;
    const card = e.target.closest('.person');
    if (card) e.preventDefault();
    const b = e.target.closest('[data-mv]');
    if (!b || !card) return;
    const to = b.dataset.mv === '-1' ? card.previousElementSibling : card.nextElementSibling?.nextElementSibling;
    if (b.dataset.mv === '-1') { if (to) list.insertBefore(card, to); } else list.insertBefore(card, to || null);
    card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, true);

  async function anilist(root, sub) {
    const head = text => { sub(text); return ''; };
    let data;
    await loadOrder();
    try { data = await api('/api/anilist/friends'); data.following = sortBy(data.following, order.anilist || [], f => f.name); }
    catch (error) { root.innerHTML = head("People you follow on AniList.") + `<p class="err">${esc(error.message)}${/connect/i.test(error.message) ? ' <a href="/settings" style="color:var(--accent)">Open Settings</a>' : ''}</p>`; return; }
    if (!root.isConnected) return;
    if (!data.following.length) {
      root.innerHTML = head('People you follow on AniList.') + `<div class="empty-state"><h3>You're not following anyone yet.</h3>
        <p>Follow friends on <a href="https://anilist.co" target="_blank" rel="noopener" style="color:var(--accent)">anilist.co</a> (open their profile and click Follow), then come back here to see what they're reading and watching.</p></div>`;
      return;
    }
    // AniList phrases these as "watched episode" + "3 - 5", "read chapter" + "1190", "completed", "plans to watch".
    const verb = a => {
      const s = String(a.status || '').replace(/^\w/, c => c.toUpperCase());
      return a.progress ? `${esc(s)} ${esc(a.progress)} of` : esc(s);
    };
    root.innerHTML = head(`What the ${data.following.length} ${data.following.length === 1 ? 'person' : 'people'} you follow on AniList are reading and watching.`) + `
      <div class="people">${data.following.map(f => `<a class="person" data-key="${esc(f.name)}" href="${esc(f.url)}" target="_blank" rel="noopener"><img src="${esc(f.avatar || '')}" alt=""><b>${esc(f.name)}</b>
        <small>${num(f.episodes)} episodes</small><small>${num(f.chapters)} chapters</small>${moveButtons}</a>`).join('')}</div>
      <div class="cols">
        <section><h2 class="sec">Recent activity</h2><div class="feed">${data.activity.map(a => `<a class="act" href="${esc(href(a.media))}" ${a.media.type === 'ANIME' ? 'data-go' : ''}>
          <img class="cv" src="${esc(a.media.cover || '')}" alt="" loading="lazy"><p><img class="who" src="${esc(a.user.avatar || '')}" alt=""><b>${esc(a.user.name)}</b> ${verb(a)} <b>${esc(a.media.title)}</b>
          ${a.media.mine ? `<span class="tag">You: ${esc(mine(a.media))}</span>` : ''}<br><small>${ago(a.at)}</small></p></a>`).join('') || '<p class="note">No recent activity.</p>'}</div></section>
        <section><h2 class="sec">On your list too</h2>${data.shared.length ? `<div class="shared">${data.shared.map(m => `<a href="${esc(href(m))}" ${m.type === 'ANIME' ? 'data-go' : ''}>
          <img src="${esc(m.cover || '')}" alt="" loading="lazy"><b>${esc(m.title)}</b><small>${esc(m.people.join(', '))}</small><small>You: ${esc(mine(m))}</small></a>`).join('')}</div>`
          : '<p class="note">Nothing in common in their recent activity yet.</p>'}</section>
      </div>`;
  }

  // Steam: who's online or in a game, what they've played in the last two weeks, and games you both have.
  async function steam(root, sub) {
    sub('Your Steam friends: who\'s playing and what they\'ve been into.');
    root.innerHTML = '<p class="note">Loading…</p>';
    let data;
    try {
      if (!(await api('/api/games/status')).configured) { root.innerHTML = '<div class="empty-state"><h3>Steam isn\'t connected.</h3><p>Connect it on the <a href="/#/games" data-go style="color:var(--accent)">Games</a> page first.</p></div>'; return; }
      await loadOrder();
      data = await api(`/api/games/friends?pin=${encodeURIComponent((order.steam || []).join(','))}`);
    } catch (error) { root.innerHTML = `<p class="err">${esc(error.message)}</p>`; return; }
    if (!root.isConnected) return;
    if (data.hidden) { root.innerHTML = '<div class="empty-state"><h3>Your friends list is private.</h3><p>On Steam, open your profile → Edit Profile → Privacy Settings, and set <b>Friends List</b> to Public. Then come back here.</p></div>'; return; }
    if (!data.friends.length) { root.innerHTML = '<div class="empty-state"><h3>No Steam friends yet.</h3></div>'; return; }
    const playingN = data.friends.filter(f => f.state === 'playing').length, onlineN = data.friends.filter(f => f.state !== 'offline').length;
    sub(`${data.total} Steam friends · ${onlineN} online${playingN ? `, ${playingN} in a game` : ''}.`);
    const img = id => `https://cdn.akamai.steamstatic.com/steam/apps/${id}/header.jpg`;
    const status = f => f.state === 'playing' ? `Playing ${esc(f.playing)}` : f.state === 'online' ? 'Online' : f.lastOnline ? `Online ${ago(f.lastOnline)}` : 'Offline';
    const hrs = m => m >= 60 ? `${Math.round(m / 6) / 10} h` : `${m} min`;
    const total = m => m == null ? '' : `${num(Math.round(m / 60))} h total`;
    root.innerHTML = `<div class="people">${data.friends.map(f => `<a class="person ${f.state}" data-steam data-key="${esc(f.id)}" title="See ${esc(f.name)}'s games" href="${esc(f.url)}" target="_blank" rel="noopener"><div class="av"><img src="${esc(f.avatar || '')}" alt=""><i></i></div><b>${esc(f.name)}</b>
        <small class="st">${status(f)}</small>${f.private ? '<small>Private profile</small>' : `<small>${[f.games != null ? num(f.games) + ' games' : '', total(f.totalMinutes)].filter(Boolean).join(' · ') || 'Games hidden'}</small><small>${hrs(f.recentMinutes)} in 2 weeks</small>`}${moveButtons}</a>`).join('')}</div>
      <div class="cols">
        <section><h2 class="sec">Played in the last two weeks</h2><div class="feed">${data.recent.map(r => `<a class="act" href="/#/games" data-go>
          <img class="gm" src="${img(r.appid)}" alt="" loading="lazy" data-app-img="${r.appid}"><p><img class="who" src="${esc(r.avatar || '')}" alt=""><b>${esc(r.who)}</b> played <b>${esc(r.name)}</b>
          ${r.owned ? '<span class="tag">You own it</span>' : ''}<br><small>${hrs(r.minutes)} in the last two weeks</small></p></a>`).join('') || '<p class="note">None of your friends with public profiles have played anything lately.</p>'}</div></section>
        <section><h2 class="sec">Games you both play</h2>${data.shared.length ? `<div class="shared" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr))">${data.shared.map(g => `<a href="/#/games" data-go>
          <img class="gm" src="${img(g.appid)}" alt="" loading="lazy" data-app-img="${g.appid}"><b>${esc(g.name)}</b><small>${esc(g.people.join(', '))}</small><small>You: ${hrs(g.yourMinutes)}</small></a>`).join('')}</div>`
          : '<p class="note">Nothing in common in their recent games yet.</p>'}</section>
      </div>
      <p class="note" style="margin-top:20px">Showing ${data.friends.length} of your ${data.total} friends: ${(order.steam || []).length ? 'your chosen order first, then the most active' : 'the most active first'}. Games and playtime only show for friends whose game details are public on Steam.</p>`;
  }

  const register = () => window.omViews.register({ id: 'friends', prefix: '/friends', title: 'Friends', mount });
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
