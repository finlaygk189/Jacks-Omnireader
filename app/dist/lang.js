// Sekai: Japanese while you read. Tap a Japanese word in a novel or book to see its reading and meaning
// (JMdict), and add it to Anki with the sentence you found it in. Settings → Japanese & Anki sets it up.
(() => {
  const V = () => window.omViews;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const JA = /[぀-ヿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ々〆ヵヶ]/;
  const TAP = 'omnireader:ja-tap';
  const tapOn = () => { try { return localStorage.getItem(TAP) !== '0'; } catch { return true; } };
  let status = null, statusAt = 0;
  const getStatus = async (fresh = false) => {
    if (!fresh && status && Date.now() - statusAt < 60_000) return status;
    status = await V().api('/api/lang/status').catch(() => status); statusAt = Date.now();
    return status;
  };

  const css = document.createElement('style');
  css.textContent = `
    ::highlight(om-ja){background:color-mix(in srgb,var(--accent) 35%,transparent);color:inherit}
    .om-ja-pop{position:fixed;z-index:300;width:min(380px,calc(100vw - 20px));max-height:min(60vh,460px);overflow:auto;padding:14px 16px;border:1px solid var(--border);border-radius:16px;background:var(--surface);box-shadow:0 18px 50px rgba(0,0,0,.5);color:var(--text);font-size:14px;line-height:1.45;-webkit-overflow-scrolling:touch}
    .om-ja-pop .e{padding:10px 0;border-top:1px solid var(--border)}.om-ja-pop .e:first-child{border-top:0;padding-top:0}
    .om-ja-pop .w{display:flex;align-items:flex-end;gap:10px;flex-wrap:wrap}
    .om-ja-pop ruby{font-size:26px;font-weight:700;line-height:1.2}.om-ja-pop rt{font-size:12px;font-weight:500;color:var(--muted)}
    .om-ja-pop .kana{font-size:26px;font-weight:700}
    .om-ja-pop .tag{font-size:11px;padding:2px 7px;border-radius:999px;background:var(--surface-raised);color:var(--muted)}.om-ja-pop .tag.c{color:var(--green)}
    .om-ja-pop .why{font-size:12px;color:var(--muted);margin-top:2px}
    .om-ja-pop ol{margin:6px 0 0;padding-left:20px}.om-ja-pop li{margin:2px 0}.om-ja-pop li i{color:var(--muted);font-size:12px;font-style:normal;display:block}
    .om-ja-pop .other{font-size:12px;color:var(--muted);margin-top:4px}
    .om-ja-pop .add{margin-left:auto;border:1px solid var(--accent);background:none;color:var(--accent);border-radius:999px;padding:5px 12px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap}
    .om-ja-pop .add:disabled{opacity:.6;cursor:default}
    .om-ja-pop .none{color:var(--muted)}
    .om-ja-toast{position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:301;padding:9px 16px;border-radius:999px;background:var(--surface-raised);border:1px solid var(--border);font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,.4)}
    .om-ja .row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:10px 0}
    .om-ja .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;margin:10px 0}
    .om-ja .grid label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)}
    .om-ja input[type=text]{min-height:38px}
    .om-ja label.ck{display:flex;flex-direction:row!important;gap:8px;align-items:center;font-size:13px;color:var(--text)}
    .om-ja label.ck input{width:18px;height:18px;min-height:0;margin:0;accent-color:var(--accent)}
    .om-ja h3{margin:18px 0 4px;font-size:15px}
    .om-ja .st{font-size:12px;color:var(--muted)}.om-ja .st.ok{color:var(--green)}.om-ja .st.bad{color:var(--danger)}
    .om-ja .bar{height:6px;border-radius:3px;background:var(--surface-raised);overflow:hidden;max-width:320px}.om-ja .bar i{display:block;height:100%;background:var(--accent)}
    .om-ja ul.cards{list-style:none;padding:0;margin:8px 0;display:flex;flex-wrap:wrap;gap:6px}
    .om-ja ul.cards li{font-size:12px;padding:3px 9px;border-radius:999px;background:var(--surface-raised)}
    .om-ja ul.cards li.failed{color:var(--danger)}.om-ja ul.cards li.pending{color:var(--muted)}
  `;
  document.head.appendChild(css);

  const toast = msg => {
    document.querySelector('.om-ja-toast')?.remove();
    const t = document.createElement('div'); t.className = 'om-ja-toast'; t.textContent = msg; document.body.append(t);
    setTimeout(() => t.remove(), 2600);
  };

  // ---- Tap a word ----
  let pop = null;
  const close = () => { pop?.remove(); pop = null; try { CSS.highlights?.delete('om-ja'); } catch { /* */ } };
  const caretAt = (x, y) => {
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p && { node: p.offsetNode, offset: p.offset }; }
    const r = document.caretRangeFromPoint?.(x, y); return r && { node: r.startContainer, offset: r.startOffset };
  };
  // Text nodes of the paragraph, so a word can run across <ruby>, <b> and the like.
  const textNodes = block => { const out = []; const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement?.closest('rt, rp') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT }); while (w.nextNode()) out.push(w.currentNode); return out; };

  async function lookAt(e, prose) {
    const hit = caretAt(e.clientX, e.clientY);
    if (!hit || hit.node.nodeType !== Node.TEXT_NODE) return false;
    let { node, offset } = hit;
    const ch = i => node.data[i] || '';
    // The caret can land just after the tapped character.
    if (!JA.test(ch(offset)) && offset > 0 && JA.test(ch(offset - 1))) offset--;
    if (!JA.test(ch(offset))) return false;
    const block = node.parentElement.closest('p, li, h1, h2, h3, h4, blockquote, td, div') || prose;
    const nodes = textNodes(block);
    const at = nodes.indexOf(node);
    if (at < 0) return false;
    const before = nodes.slice(0, at).reduce((n, t) => n + t.data.length, 0);
    const all = nodes.map(t => t.data).join('');
    const start = before + offset;
    const text = all.slice(start, start + 20);
    const s = await getStatus();
    if (!s || s.dictionary.state !== 'ready') { toast('Download the Japanese dictionary in Settings → Japanese & Anki to look words up.'); return true; }
    const result = await V().api(`/api/lang/lookup?text=${encodeURIComponent(text)}`).catch(() => null);
    if (!result) return true;
    // Highlight what was matched.
    const range = document.createRange();
    const locate = pos => { let n = pos; for (const t of nodes) { if (n <= t.data.length) return [t, n]; n -= t.data.length; } const last = nodes[nodes.length - 1]; return [last, last.data.length]; };
    const surface = all.slice(start, start + (result.matched || 1));
    range.setStart(...locate(start)); range.setEnd(...locate(start + (result.matched || 1)));
    try { CSS.highlights?.set('om-ja', new Highlight(range)); } catch { /* older browsers: no highlight */ }
    // The sentence it's in, for the card.
    const ends = /[。！？!?…\n]/;
    let a = start; while (a > 0 && !ends.test(all[a - 1]) && start - a < 160) a--;
    let b = start; while (b < all.length && !ends.test(all[b]) && b - start < 200) b++;
    const sentence = all.slice(a, Math.min(all.length, b + 1)).trim();
    const article = prose.closest('article') || prose;
    const source = [article.querySelector('.reader-chapter-label')?.textContent, article.querySelector('h1')?.textContent].filter(Boolean).join(' · ');
    show(result, range.getBoundingClientRect(), { surface, sentence, source });
    return true;
  }

  function show(result, rect, ctx) {
    close();
    pop = document.createElement('div');
    pop.className = 'om-ja-pop'; pop.setAttribute('role', 'dialog');
    pop.innerHTML = result.results.length ? result.results.map((r, i) => `<div class="e">
      <div class="w">${r.reading ? `<ruby>${esc(r.word)}<rt>${esc(r.reading)}</rt></ruby>` : `<span class="kana">${esc(r.word)}</span>`}
        ${r.common ? '<span class="tag c">common</span>' : ''}
        <button type="button" class="add" data-i="${i}">${ios ? '+ AnkiMobile' : '+ Anki'}</button></div>
      ${r.reasons.length ? `<div class="why">${esc(ctx.surface.slice(0, r.len))} ← ${esc(r.reasons.join(' + '))}</div>` : ''}
      <ol>${r.senses.map(s => `<li>${s.pos.length ? `<i>${esc(s.pos.join(', '))}</i>` : ''}${esc(s.gloss.join('; '))}${s.info ? ` <span class="why">(${esc(s.info)})</span>` : ''}</li>`).join('')}</ol>
      ${r.other.length ? `<div class="other">Also written ${r.other.map(esc).join('、')}</div>` : ''}</div>`).join('')
      : '<div class="none">No dictionary entry for this.</div>';
    document.body.append(pop);
    const w = pop.offsetWidth, h = pop.offsetHeight, vw = innerWidth, vh = innerHeight;
    const left = Math.max(10, Math.min(vw - w - 10, rect.left + rect.width / 2 - w / 2));
    const below = rect.bottom + 10 + h < vh - 80;
    pop.style.left = `${left}px`;
    pop.style.top = `${below ? rect.bottom + 10 : Math.max(10, rect.top - h - 10)}px`;
    pop.addEventListener('click', async e => {
      const b = e.target.closest('button.add'); if (!b) return;
      const r = result.results[Number(b.dataset.i)];
      b.disabled = true;
      try {
        const out = await V().api('/api/lang/anki/add', { method: 'POST', body: {
          word: r.word, reading: r.reading, meanings: r.senses.map(s => s.gloss.slice(0, 3).join('; ')).slice(0, 4),
          surface: ctx.surface.slice(0, r.len), sentence: ctx.sentence || undefined, source: ctx.source || undefined, mobile: ios } });
        if (out.url) { location.href = out.url; b.textContent = 'Opened in AnkiMobile'; }
        else { b.textContent = 'Queued for Anki'; toast((await getStatus(true))?.anki.server ? 'Queued: your PC adds it to Anki when it\'s on.' : 'Adding to Anki…'); }
      } catch (error) { b.disabled = false; toast(error.message); }
    });
  }

  document.addEventListener('click', e => {
    if (pop && !pop.contains(e.target)) { close(); e.stopPropagation(); e.preventDefault(); return; }
    if (pop || !tapOn() || e.button || e.ctrlKey || e.metaKey) return;
    const prose = e.target.closest?.('.reader-prose');
    if (!prose || e.target.closest('a, button, input')) return;
    if (String(getSelection?.() || '').length) return;
    const hit = caretAt(e.clientX, e.clientY);
    const t = hit?.node?.nodeType === Node.TEXT_NODE ? hit.node.data : '';
    if (!t || !(JA.test(t[hit.offset] || '') || JA.test(t[hit.offset - 1] || ''))) return;
    // A Japanese character: this tap is a lookup, not a reader tap.
    e.stopPropagation(); e.preventDefault();
    void lookAt(e, prose);
  }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  addEventListener('popstate', close); addEventListener('hashchange', close);
  addEventListener('scroll', () => { if (pop) close(); }, { capture: true, passive: true });

  // ---- Settings → Japanese & Anki ----
  V()?.onPage(l => l.pathname === '/settings', async main => {
    if (!main || main.querySelector('.om-ja') || main.dataset.omJa) return;
    const anchor = main.querySelector('.om-dc') || main.querySelector('.settings-card');
    if (!anchor) return;
    main.dataset.omJa = '1';
    let s = await getStatus(true);
    delete main.dataset.omJa;
    if (!s || main.querySelector('.om-ja')) return;
    const box = document.createElement('section');
    box.className = 'settings-card om-ja';
    let poll = null;
    const draw = (msg = '', bad = false) => {
      const d = s.dictionary, a = s.anki, set = a.settings;
      const busy = d.state === 'downloading' || d.state === 'building';
      box.innerHTML = `<h2>Japanese &amp; Anki</h2>
        <p class="settings-description">Tap a Japanese word in a novel or book to see its reading and meaning, and add it to Anki with the sentence you found it in.</p>
        <h3>Dictionary</h3>
        ${d.state === 'ready' ? `<p class="st ok">● Ready: ${Number(d.entries).toLocaleString('en-GB')} words${d.version ? `, JMdict from ${esc(d.version)}` : ''}</p>`
          : busy ? `<p class="st">${d.state === 'downloading' ? `Downloading… ${d.progress}%` : 'Building the dictionary… (a minute or so)'}</p><div class="bar"><i style="width:${d.state === 'downloading' ? d.progress : 100}%"></i></div>`
          : `<p class="st ${d.error ? 'bad' : ''}">${d.error ? `● ${esc(d.error)}` : 'Not downloaded yet.'}</p>`}
        <div class="row">${busy ? '' : `<button type="button" class="button ${d.state === 'ready' ? 'button-outline' : 'button-primary'}" data-dl>${d.state === 'ready' ? 'Update dictionary' : 'Download Japanese dictionary (about 20 MB)'}</button>`}
          <label class="ck"><input type="checkbox" data-tap ${tapOn() ? 'checked' : ''}> Tap Japanese words to look them up</label></div>
        <p class="st">JMdict by the Electronic Dictionary Research and Development Group (CC BY-SA 4.0), via jmdict-simplified.</p>
        <h3>Anki cards</h3>
        <p class="settings-description">${ios ? 'On this iPhone, <b>+ AnkiMobile</b> opens the card in AnkiMobile to save. ' : ''}${a.server
          ? `${ios ? 'On a computer, cards' : 'Cards'} wait here until your PC collects them and adds them to Anki desktop: it needs Sekai and Anki open, the <b>AnkiConnect</b> add-on, and the bridge link from Settings → Discord pasted into the PC's Sekai. AnkiWeb sync then puts them on all your devices.`
          : 'Cards go straight into Anki on this PC through the <b>AnkiConnect</b> add-on (in Anki: Tools → Add-ons → Get Add-ons, code <b>2055492159</b>, then restart Anki). Anki needs to be open; cards wait until it is. AnkiWeb sync then puts them on your phone.'}</p>
        <div class="grid">
          <label>Deck<input type="text" data-f="deck" value="${esc(set.deck)}"></label>
          <label>Note type<input type="text" data-f="model" value="${esc(set.model)}"></label>
          <label>Front field<input type="text" data-f="front" value="${esc(set.front)}"></label>
          <label>Back field<input type="text" data-f="back" value="${esc(set.back)}"></label>
          <label>Tags<input type="text" data-f="tags" value="${esc(set.tags)}"></label>
          <label>AnkiMobile profile (optional)<input type="text" data-f="profile" value="${esc(set.profile)}" placeholder="e.g. User 1"></label>
        </div>
        <p class="st">The front has the word and its sentence; the back has the reading, meanings and where you found it. "Basic" with Front and Back works in every Anki.</p>
        <div class="row"><button type="button" class="button button-primary" data-save>Save</button>
          ${a.server ? '' : '<button type="button" class="button button-outline" data-check>Check Anki</button>'}
          ${a.recent.some(c => c.status === 'failed') ? '<button type="button" class="text-link" data-retry>Retry failed cards</button>' : ''}
          <span class="st ${bad ? 'bad' : 'ok'}">${esc(msg)}</span></div>
        <p class="st ${a.server ? (a.pc?.seen != null && a.pc.seen < 120_000 ? 'ok' : '') : a.desktop?.at ? (a.desktop.ok ? 'ok' : 'bad') : ''}">${a.server
          ? (a.pc?.seen != null && a.pc.seen < 120_000 ? '● Your PC is collecting cards' : '● Your PC hasn\'t collected cards recently') + (a.pending ? ` · ${a.pending} waiting` : '')
          : a.desktop?.at ? (a.desktop.ok ? '● Connected to Anki' : `● ${esc(a.desktop.error)}`) + (a.pending ? ` · ${a.pending} waiting` : '') : a.pending ? `${a.pending} waiting for Anki` : ''}</p>
        ${a.recent.length ? `<ul class="cards">${a.recent.map(c => `<li class="${esc(c.status)}" title="${esc(c.error || c.status)}">${esc(c.word)}${c.status === 'pending' ? ' · waiting' : c.status === 'failed' ? ' · failed' : c.status === 'mobile' ? ' · AnkiMobile' : ''}</li>`).join('')}</ul>` : ''}`;
      clearTimeout(poll);
      if (busy) poll = setTimeout(async () => { s = await getStatus(true); if (box.isConnected) draw(); }, 1200);
    };
    draw();
    box.addEventListener('change', e => { if (e.target.matches('[data-tap]')) { try { localStorage.setItem(TAP, e.target.checked ? '1' : '0'); } catch { /* */ } } });
    box.addEventListener('click', async e => {
      try {
        if (e.target.closest('[data-dl]')) { s.dictionary = (await V().api('/api/lang/dictionary/install', { method: 'POST' })).dictionary; s.dictionary.state = 'downloading'; draw(); }
        if (e.target.closest('[data-save]')) {
          const body = Object.fromEntries([...box.querySelectorAll('[data-f]')].map(i => [i.dataset.f, i.value.trim()]));
          s.anki.settings = (await V().api('/api/lang/anki/settings', { method: 'PUT', body })).settings; draw('Saved');
        }
        if (e.target.closest('[data-check]')) { draw('Checking…'); await V().api('/api/lang/anki/check', { method: 'POST' }); s = await getStatus(true); draw(); }
        if (e.target.closest('[data-retry]')) { await V().api('/api/lang/anki/retry', { method: 'POST' }); s = await getStatus(true); draw('Trying again'); }
      } catch (error) { draw(error.message, true); }
    });
    anchor.after(box);
  });
})();
