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
  `;
  document.head.appendChild(css);

  async function mount(host) {
    const root = document.createElement('div');
    root.className = 'page-enter om-fr';
    host.append(root);
    const head = sub => `<div class="page-heading"><div><span class="eyebrow">COMMUNITY</span><h1>Friends</h1><p>${sub}</p></div></div>`;
    root.innerHTML = head('Loading…');
    let data;
    try { data = await api('/api/anilist/friends'); }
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
      <div class="people">${data.following.map(f => `<a class="person" href="${esc(f.url)}" target="_blank" rel="noopener"><img src="${esc(f.avatar || '')}" alt=""><b>${esc(f.name)}</b>
        <small>${num(f.episodes)} episodes</small><small>${num(f.chapters)} chapters</small></a>`).join('')}</div>
      <div class="cols">
        <section><h2 class="sec">Recent activity</h2><div class="feed">${data.activity.map(a => `<a class="act" href="${esc(href(a.media))}" ${a.media.type === 'ANIME' ? 'data-go' : ''}>
          <img class="cv" src="${esc(a.media.cover || '')}" alt="" loading="lazy"><p><img class="who" src="${esc(a.user.avatar || '')}" alt=""><b>${esc(a.user.name)}</b> ${verb(a)} <b>${esc(a.media.title)}</b>
          ${a.media.mine ? `<span class="tag">You: ${esc(mine(a.media))}</span>` : ''}<br><small>${ago(a.at)}</small></p></a>`).join('') || '<p class="note">No recent activity.</p>'}</div></section>
        <section><h2 class="sec">On your list too</h2>${data.shared.length ? `<div class="shared">${data.shared.map(m => `<a href="${esc(href(m))}" ${m.type === 'ANIME' ? 'data-go' : ''}>
          <img src="${esc(m.cover || '')}" alt="" loading="lazy"><b>${esc(m.title)}</b><small>${esc(m.people.join(', '))}</small><small>You: ${esc(mine(m))}</small></a>`).join('')}</div>`
          : '<p class="note">Nothing in common in their recent activity yet.</p>'}</section>
      </div>`;
    root.addEventListener('click', e => {
      const a = e.target.closest('a[data-go]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); window.omViews.go(a.getAttribute('href'));
    });
  }

  const register = () => window.omViews.register({ id: 'friends', prefix: '/friends', title: 'Friends', mount });
  if (window.omViews) register(); else addEventListener('DOMContentLoaded', register);
})();
