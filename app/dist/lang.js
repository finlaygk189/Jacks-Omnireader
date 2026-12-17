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
    .om-ja-pop{position:fixed;z-index:1100;width:min(380px,calc(100vw - 20px));max-height:min(60vh,460px);overflow:auto;padding:14px 16px;border:1px solid var(--border);border-radius:16px;background:var(--surface);box-shadow:0 18px 50px rgba(0,0,0,.5);color:var(--text);font-size:14px;line-height:1.45;-webkit-overflow-scrolling:touch}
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
    .om-ja-pop .tag.a{color:var(--accent)}
    .om-ja-pop .ro{font-size:12px;color:var(--muted);font-style:italic;margin-top:2px}
    .om-ja-pop .kjs{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
    .om-ja-pop .kj{border:1px solid var(--border);background:var(--surface-raised);color:var(--text);border-radius:8px;padding:2px 9px;font:inherit;font-size:16px;cursor:pointer;min-height:0}
    .om-ja-pop .kj.on{border-color:var(--accent);color:var(--accent)}
    .om-ja-pop .kjd{flex-basis:100%;font-size:13px;line-height:1.5}.om-ja-pop .kjd b{font-size:20px;margin-right:4px}.om-ja-pop .kjd small{display:block;color:var(--muted)}
    .om-ja-pop .snt-b{margin-top:8px;font-size:12px}
    .om-ja-pop .sntbox:not(:empty){border-top:1px solid var(--border);margin-top:8px;padding:8px 0}
    .om-ja-pop .snt-l{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:4px}
    .om-ja-pop .snt{font-size:17px;line-height:2}.om-ja-pop .snt ruby{font-size:inherit;font-weight:400;line-height:inherit}.om-ja-pop .snt rt{font-size:10px;color:var(--muted)}
    .om-ja-pop .tr{margin-top:6px}.om-ja-pop .tr small{color:var(--muted);font-size:11px}
    .om-ja-toast{position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:1120;padding:9px 16px;border-radius:999px;background:var(--surface-raised);border:1px solid var(--border);font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,.4)}
    body:not(:has(.reader-viewport)) .om-scan{display:none}
    .om-scan{position:fixed;left:12px;bottom:calc(var(--om-ja-base,calc(84px + env(safe-area-inset-bottom))) + 48px);z-index:1005;width:46px;height:46px;border-radius:50%;border:1px solid var(--border);background:var(--surface);color:var(--accent);font-size:20px;font-weight:700;box-shadow:0 6px 20px rgba(0,0,0,.4);cursor:pointer;opacity:.9;padding:0;min-height:0}
    .om-scan-layer{position:fixed;inset:0;z-index:1050;cursor:crosshair;touch-action:none;background:rgba(0,0,0,.15)}
    .om-scan-layer .tip{position:absolute;top:calc(14px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);display:flex;gap:10px;align-items:center;padding:8px 10px 8px 16px;border-radius:999px;background:var(--surface);border:1px solid var(--border);font-size:13px;white-space:nowrap}
    .om-scan-layer .tip button{border:0;border-radius:999px;padding:5px 12px;background:var(--surface-raised);color:var(--text);font:inherit;cursor:pointer;min-height:0}
    .om-scan-layer .box{position:absolute;border:2px solid var(--accent);background:color-mix(in srgb,var(--accent) 12%,transparent);border-radius:6px}
    .om-scan-layer.busy{cursor:progress}
    .om-ja-pop .ocr{font-size:22px;line-height:1.6;letter-spacing:.02em;word-break:break-all}
    .om-ja-pop .ocr span{cursor:pointer;border-radius:3px}.om-ja-pop .ocr span.on{background:color-mix(in srgb,var(--accent) 35%,transparent)}
    .om-ja-pop .hint{font-size:12px;color:var(--muted);margin:2px 0 8px}
    .om-ja-pop .res:not(:empty){border-top:1px solid var(--border);padding-top:10px}
    .om-lv{display:inline-flex;align-items:center;border:1px solid var(--border);border-radius:999px;padding:3px;gap:2px;background:var(--surface);vertical-align:middle}
    .om-lv button{border:0;background:none;color:var(--muted);font:inherit;font-size:13px;font-weight:700;padding:6px 12px;border-radius:999px;cursor:pointer;min-height:0}
    .om-lv button.on{background:var(--accent-soft);color:var(--accent)}
    .om-lv button:disabled{opacity:.6}
    body:not(:has(.reader-viewport)) .om-lv.om-lv-reader{display:none}
    .om-lv.om-lv-reader{position:fixed;left:12px;bottom:var(--om-ja-base,calc(84px + env(safe-area-inset-bottom)));z-index:1005;box-shadow:0 6px 20px rgba(0,0,0,.4);opacity:.85}
    .om-lv-bg{position:fixed;inset:0;z-index:1110;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px}
    .om-lv-pick{width:min(520px,100%);max-height:80vh;overflow:auto;padding:18px;border:1px solid var(--border);border-radius:18px;background:var(--surface);color:var(--text)}
    .om-lv-pick h2{margin:0 0 6px;font-size:18px}.om-lv-pick p{color:var(--muted);font-size:13px;margin:0 0 12px}
    .om-lv-pick .c{display:flex;gap:12px;align-items:center;width:100%;padding:8px;border:1px solid var(--border);border-radius:12px;background:var(--surface-raised);color:var(--text);font:inherit;text-align:left;cursor:pointer;margin:6px 0}
    .om-lv-pick .c img{width:44px;height:62px;object-fit:cover;border-radius:6px;background:var(--surface)}
    .om-lv-pick .c small{display:block;color:var(--muted)}
    .om-lv-pick .x{margin-top:10px}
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
    let s = await getStatus();
    if (s && s.dictionary.state !== 'ready') s = await getStatus(true);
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

  const kanjiLine = k => `<b lang="ja">${esc(k.c)}</b> ${esc(k.m.slice(0, 4).join(', '))}${k.on.length ? ` · <span lang="ja">${esc(k.on.join('、'))}</span>` : ''}${k.kun.length ? ` · <span lang="ja">${esc(k.kun.join('、'))}</span>` : ''}<small>${[k.s ? `${k.s} strokes` : '', k.j ? `JLPT N${k.j}` : '', k.g ? (k.g <= 6 ? `grade ${k.g}` : 'secondary school') : ''].filter(Boolean).join(' · ')}</small>`;
  const entriesHtml = (result, surface) => result.results.length ? result.results.map((r, i) => `<div class="e">
      <div class="w">${r.reading ? `<ruby>${esc(r.word)}<rt>${esc(r.reading)}</rt></ruby>` : `<span class="kana">${esc(r.word)}</span>`}
        ${r.common ? '<span class="tag c">common</span>' : ''}${r.inAnki ? '<span class="tag a">✓ in Anki</span>' : ''}
        <button type="button" class="add" data-i="${i}">${r.inAnki ? '+ again' : ios ? '+ AnkiMobile' : '+ Anki'}</button></div>
      ${r.romaji ? `<div class="ro">${esc(r.romaji)}</div>` : ''}
      ${r.reasons.length ? `<div class="why">${esc(surface.slice(0, r.len))} ← ${esc(r.reasons.join(' + '))}</div>` : ''}
      <ol>${r.senses.map(s => `<li>${s.pos.length ? `<i>${esc(s.pos.join(', '))}</i>` : ''}${esc(s.gloss.join('; '))}${s.info ? ` <span class="why">(${esc(s.info)})</span>` : ''}</li>`).join('')}</ol>
      ${r.kanji?.length ? `<div class="kjs">${r.kanji.map(k => `<button type="button" class="kj" lang="ja" data-kj="${esc(k.c)}">${esc(k.c)}</button>`).join('')}<div class="kjd" hidden></div></div>` : ''}
      ${r.other.length ? `<div class="other">Also written ${r.other.map(esc).join('、')}</div>` : ''}</div>`).join('')
    : '<div class="none">No dictionary entry for this.</div>';
  // Kanji buttons under a word: tap one for its meaning, readings, strokes and level.
  function bindKanji(box, current) {
    box.addEventListener('click', e => {
      const b = e.target.closest('button.kj'); if (!b) return;
      e.stopPropagation();
      const entry = b.closest('.e'), d = entry.querySelector('.kjd');
      const r = current().result.results[[...box.querySelectorAll('.e')].indexOf(entry)];
      const k = r?.kanji?.find(x => x.c === b.dataset.kj);
      const open = !d.hidden && d.dataset.k === b.dataset.kj;
      entry.querySelectorAll('.kj').forEach(x => x.classList.toggle('on', !open && x === b));
      d.hidden = open || !k; d.dataset.k = b.dataset.kj; if (k) d.innerHTML = kanjiLine(k);
    });
  }
  // The whole sentence: each word with its reading, the romaji, and a translation.
  async function loadSentence(el, text) {
    el.innerHTML = '<div class="snt-l">Sentence</div><div class="why">Reading…</div>';
    const [read, tr] = [V().api('/api/lang/sentence', { method: 'POST', body: { text } }).catch(e => ({ error: e.message })), V().api('/api/lang/translate', { method: 'POST', body: { text } }).catch(e => ({ error: e.message }))];
    const r = await read;
    if (!el.isConnected) return;
    el.innerHTML = `<div class="snt-l">Sentence</div>${r.error ? `<div class="why">${esc(r.error)}</div>` : `<div class="snt" lang="ja">${r.tokens.map(t => t.r ? `<ruby>${esc(t.s)}<rt>${esc(t.r)}</rt></ruby>` : esc(t.s)).join('')}</div><div class="ro">${esc(r.romaji)}</div>`}<div class="tr why">Translating…</div>`;
    const t = await tr;
    const box = el.querySelector('.tr'); if (!box) return;
    box.className = t.error ? 'tr why' : 'tr';
    box.innerHTML = t.error ? esc(t.error) : `${esc(t.text)} <small>${esc(t.by)}</small>`;
    if (pop) place(pop._rect);
  }
  // + Anki buttons: `current()` gives the result and context they belong to.
  function bindAdd(box, current) {
    box.addEventListener('click', async e => {
      const b = e.target.closest('button.add'); if (!b) return;
      const { result, ctx } = current();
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
  function place(rect) {
    pop._rect = rect;
    const w = pop.offsetWidth, h = pop.offsetHeight, vw = innerWidth, vh = innerHeight;
    pop.style.left = `${Math.max(10, Math.min(vw - w - 10, rect.left + rect.width / 2 - w / 2))}px`;
    pop.style.top = `${rect.bottom + 10 + h < vh - 80 ? rect.bottom + 10 : Math.max(10, rect.top - h - 10)}px`;
  }
  function show(result, rect, ctx) {
    close();
    pop = document.createElement('div');
    pop.className = 'om-ja-pop'; pop.setAttribute('role', 'dialog');
    pop.innerHTML = entriesHtml(result, ctx.surface) + (ctx.sentence ? '<button type="button" class="text-link snt-b" data-snt>Show the whole sentence</button><div class="sntbox"></div>' : '');
    document.body.append(pop);
    place(rect);
    bindAdd(pop, () => ({ result, ctx }));
    bindKanji(pop, () => ({ result }));
    pop.querySelector('[data-snt]')?.addEventListener('click', e => { e.target.remove(); loadSentence(pop.querySelector('.sntbox'), ctx.sentence); });
  }

  document.addEventListener('click', e => {
    // A tap outside an open pop-up closes it. On the page itself it does nothing else (no page turn by accident);
    // on a button (文, the language switch, the reader's own) the button still works.
    if (pop && !pop.contains(e.target)) { close(); if (!e.target.closest?.('button, a, input, select, [role=button]')) { e.stopPropagation(); e.preventDefault(); } return; }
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
  addEventListener('scroll', e => { if (pop && !pop.contains(e.target)) close(); }, { capture: true, passive: true });



  // ---- Text in manga pages: draw a box round a speech bubble, then tap its words ----
  const pageImages = () => [...document.querySelectorAll('.reader-viewport img')].filter(i => i.naturalWidth && i.getBoundingClientRect().height > 40);
  async function crop(rect) {
    let best = null, area = 0;
    for (const img of pageImages()) {
      const r = img.getBoundingClientRect();
      const w = Math.min(rect.right, r.right) - Math.max(rect.left, r.left), h = Math.min(rect.bottom, r.bottom) - Math.max(rect.top, r.top);
      if (w > 0 && h > 0 && w * h > area) { area = w * h; best = { img, r }; }
    }
    if (!best) throw new Error('Draw the box over a page.');
    const { img, r } = best, sx = img.naturalWidth / r.width, sy = img.naturalHeight / r.height;
    const x = Math.max(rect.left, r.left) - r.left, y = Math.max(rect.top, r.top) - r.top;
    const w = Math.min(rect.right, r.right) - r.left - x, h = Math.min(rect.bottom, r.bottom) - r.top - y;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(16, Math.round(w * sx)); canvas.height = Math.max(16, Math.round(h * sy));
    const draw = source => canvas.getContext('2d').drawImage(source, x * sx, y * sy, w * sx, h * sy, 0, 0, canvas.width, canvas.height);
    draw(img);
    const blob = () => new Promise((ok, no) => { try { canvas.toBlob(b => b ? ok(b) : no(new Error('Couldn\'t copy the page.')), 'image/png'); } catch (e) { no(e); } });
    try { return await blob(); }
    catch { // the page came from another site: fetch it through Sekai instead
      const bitmap = await createImageBitmap(await (await fetch(img.currentSrc || img.src)).blob());
      draw(bitmap); return blob();
    }
  }
  // Tap inside a speech bubble: flood-fill the white around the tap to find the bubble's edges.
  async function bubbleAt(x, y) {
    const img = pageImages().find(i => { const r = i.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
    if (!img) return null;
    const r = img.getBoundingClientRect();
    const W = Math.min(img.naturalWidth, 900), H = Math.round(img.naturalHeight * W / img.naturalWidth);
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx2 = canvas.getContext('2d', { willReadFrequently: true });
    let data;
    try { ctx2.drawImage(img, 0, 0, W, H); data = ctx2.getImageData(0, 0, W, H).data; }
    catch { ctx2.drawImage(await createImageBitmap(await (await fetch(img.currentSrc || img.src)).blob()), 0, 0, W, H); data = ctx2.getImageData(0, 0, W, H).data; }
    const light = i => data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114 >= 170;
    let sx = Math.round((x - r.left) / r.width * W), sy = Math.round((y - r.top) / r.height * H), seed = -1;
    // Tapped on the lettering: start from the nearest white nearby.
    for (let d = 0; d <= 14 && seed < 0; d++) for (let dy = -d; dy <= d && seed < 0; dy++) for (let dx = -d; dx <= d; dx++) {
      const px = sx + dx, py = sy + dy;
      if (px >= 0 && py >= 0 && px < W && py < H && light(py * W + px)) { seed = py * W + px; break; }
    }
    if (seed < 0) return null;
    const seen = new Uint8Array(W * H), stack = [seed], limit = W * H * 0.3;
    let n = 0, minX = W, minY = H, maxX = 0, maxY = 0;
    seen[seed] = 1;
    while (stack.length) {
      const i = stack.pop(), px = i % W, py = (i - px) / W;
      if (++n > limit) return null; // ran out into the page: not a bubble
      if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py;
      for (const j of [px > 0 ? i - 1 : -1, px < W - 1 ? i + 1 : -1, py > 0 ? i - W : -1, py < H - 1 ? i + W : -1])
        if (j >= 0 && !seen[j] && light(j)) { seen[j] = 1; stack.push(j); }
    }
    if (n < 150 || maxX - minX < 12 || maxY - minY < 12) return null;
    const k = r.width / W, pad = 3;
    return new DOMRect(r.left + (minX - pad) * k, r.top + (minY - pad) * k, (maxX - minX + pad * 2) * k, (maxY - minY + pad * 2) * k);
  }
  function ocrPopup(text, rect, ctx) {
    close();
    pop = document.createElement('div');
    pop.className = 'om-ja-pop'; pop.setAttribute('role', 'dialog');
    const chars = [...text];
    pop.innerHTML = `<div class="ocr" lang="ja">${chars.map((c, i) => `<span data-c="${i}">${esc(c)}</span>`).join('')}</div><div class="hint">Tap where a word starts.</div><div class="sntbox"></div><div class="res"></div>`;
    document.body.append(pop);
    let state = { result: { results: [] }, ctx };
    const res = pop.querySelector('.res');
    const at = async i => {
      const rest = chars.slice(i).join('');
      for (const sp of pop.querySelectorAll('[data-c]')) sp.classList.remove('on');
      const result = await V().api(`/api/lang/lookup?text=${encodeURIComponent(rest.slice(0, 20))}`).catch(error => { toast(error.message); return null; });
      if (!result || !pop) return;
      for (let k = i; k < i + (result.matched || 1); k++) pop.querySelector(`[data-c="${k}"]`)?.classList.add('on');
      state = { result, ctx: { ...ctx, surface: rest } };
      res.innerHTML = entriesHtml(result, rest);
      place(rect);
    };
    pop.addEventListener('click', e => { const c = e.target.closest('[data-c]'); if (c) at(Number(c.dataset.c)); });
    bindAdd(pop, () => state);
    bindKanji(pop, () => state);
    place(rect);
    loadSentence(pop.querySelector('.sntbox'), text);
    const first = chars.findIndex(c => JA.test(c));
    if (first >= 0) at(first);
  }
  function scanMode() {
    if (document.querySelector('.om-scan-layer')) return;
    const layer = document.createElement('div');
    layer.className = 'om-scan-layer';
    layer.innerHTML = '<div class="tip">Tap a speech bubble, or draw a box round the text <button type="button" data-x>Cancel</button></div><div class="box" hidden></div>';
    const box = layer.querySelector('.box');
    let start = null;
    const done = () => { layer.remove(); removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') done(); };
    layer.addEventListener('pointerdown', e => {
      if (e.target.closest('[data-x]')) { done(); return; }
      start = { x: e.clientX, y: e.clientY }; layer.setPointerCapture(e.pointerId); box.hidden = false;
      Object.assign(box.style, { left: `${start.x}px`, top: `${start.y}px`, width: '0px', height: '0px' });
    });
    layer.addEventListener('pointermove', e => {
      if (!start) return;
      Object.assign(box.style, { left: `${Math.min(start.x, e.clientX)}px`, top: `${Math.min(start.y, e.clientY)}px`, width: `${Math.abs(e.clientX - start.x)}px`, height: `${Math.abs(e.clientY - start.y)}px` });
    });
    layer.addEventListener('pointerup', async e => {
      if (!start) return;
      let rect = new DOMRect(Math.min(start.x, e.clientX), Math.min(start.y, e.clientY), Math.abs(e.clientX - start.x), Math.abs(e.clientY - start.y));
      start = null;
      if (rect.width < 14 || rect.height < 14) { // a tap: find the bubble around it
        const found = await bubbleAt(e.clientX, e.clientY).catch(() => null);
        if (!found) { box.hidden = true; toast('Couldn\'t find a bubble there. Draw a box round the text instead.'); return; }
        rect = found;
        Object.assign(box.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      }
      layer.classList.add('busy'); layer.querySelector('.tip').textContent = 'Reading…';
      try {
        const image = await crop(rect);
        const r = await fetch('/api/lang/ocr', { method: 'POST', headers: { 'X-OmniReader': '1', 'Content-Type': 'image/png' }, body: image, credentials: 'same-origin' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error?.message || 'Couldn\'t read that.');
        done();
        if (!j.text) { toast('No text found there. Try a tighter box.'); return; }
        ocrPopup(j.text, rect, { sentence: j.text, source: document.querySelector('.reader-heading, .reader-topbar h1, .reader-topbar strong')?.textContent?.trim() || '' });
      } catch (error) { done(); toast(error.message); }
    });
    addEventListener('keydown', onKey);
    document.body.append(layer);
  }
  V()?.onPage(l => l.pathname.startsWith('/read/'), async () => {
    if (document.querySelector('.om-scan') || !tapOn()) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'om-scan'; b.lang = 'ja'; b.title = 'Read Japanese text on the page'; b.textContent = '文';
    b.addEventListener('click', async () => {
      const st = await getStatus(true);
      if (!st) { toast('Couldn\'t reach Sekai. Try again.'); return; }
      if (st.dictionary.state !== 'ready') { toast(/downloading|building/.test(st.dictionary.state) ? 'The Japanese dictionary is still downloading. Try again in a minute.' : 'First download the Japanese dictionary: Settings → Japanese & Anki.'); return; }
      if (!st.ocr.ready) { toast(st.ocr.loading ? 'Text reading is still starting on the server. Try again in a minute.' : st.anki.server ? 'Text reading isn\'t installed on your server yet. See Settings → Japanese & Anki.' : 'Text reading runs on a Sekai server, not on this PC.'); return; }
      if (!pageImages().length) { toast('This works on manga pages. For novels, just tap a word.'); return; }
      scanMode();
    });
    document.body.append(b);
  });

  // ---- English ⇄ 日本語: the same series on a Japanese source ----
  const local = id => /^(local|books):/.test(id);
  const versionOf = id => V().api(`/api/lang/version?titleId=${encodeURIComponent(id)}`);
  function pick(v, from) {
    return new Promise(done => {
      const bg = document.createElement('div'); bg.className = 'om-lv-bg';
      const want = v.want === 'ja' ? 'Japanese' : 'English';
      bg.innerHTML = `<div class="om-lv-pick" role="dialog"><h2>Pick the ${want} version</h2>
        ${!v.providers ? `<p>${v.want === 'ja' ? 'You have no Japanese manga source yet. In Sources, set the extension language to Japanese (日本語), install one or two that have the series, then try again.' : 'You have no English sources turned on.'}</p>`
          : v.candidates?.length ? `<p>${v.enId ? `Pick the Japanese version of <b>${esc(from)}</b> to use from now on. If one source won't load pages, try another.` : `Sekai wasn't sure which of these is <b>${esc(from)}</b>. Pick it and it'll remember.`}</p>${v.candidates.map((c, i) => `<button type="button" class="c" data-i="${i}">${c.coverUrl ? `<img src="${esc(c.coverUrl)}" alt="" loading="lazy">` : '<img alt="">'}<span>${esc(c.title)}<small>${esc(c.provider)}</small></span></button>`).join('')}`
          : `<p>None of your ${want} sources have it. Try installing another ${want} source.</p>`}
        <button type="button" class="button button-outline x" data-x>Cancel</button></div>`;
      bg.addEventListener('click', async e => {
        const c = e.target.closest('[data-i]');
        if (c) { const other = v.candidates[Number(c.dataset.i)].id; bg.remove(); done(other); return; }
        if (e.target === bg || e.target.closest('[data-x]')) { bg.remove(); done(null); }
      });
      document.body.append(bg);
    });
  }
  async function partner(titleId, titleName) {
    let v = await versionOf(titleId);
    if (v.other) return { ...v };
    toast(v.lang === 'ja' ? 'Looking for the English version…' : 'Looking for the Japanese version…');
    v = await V().api(`/api/lang/version?titleId=${encodeURIComponent(titleId)}&find=1`);
    if (v.other) return v;
    const other = await pick(v, titleName);
    if (!other) return null;
    await V().api('/api/lang/version', { method: 'POST', body: { titleId, otherId: other } });
    return { ...v, other };
  }
  const switcher = (lang, extra = '') => `<div class="om-lv ${extra}" role="group" aria-label="Language"><button type="button" data-l="en" class="${lang === 'en' ? 'on' : ''}">English</button><button type="button" data-l="ja" class="${lang === 'ja' ? 'on' : ''}" lang="ja">日本語</button></div>`;
  const busy = (el, on) => el.querySelectorAll('button').forEach(b => { b.disabled = on; });

  V()?.onPage(l => l.pathname.startsWith('/title/'), async main => {
    const actions = main?.querySelector('.title-hero .title-actions');
    if (!actions || actions.querySelector('.om-lv') || actions.dataset.omLv) return;
    const titleId = decodeURIComponent(location.pathname.split('/')[2] || '');
    if (!titleId || local(titleId)) return;
    actions.dataset.omLv = '1';
    const v = await versionOf(titleId).catch(() => null);
    if (!v || !actions.isConnected || actions.querySelector('.om-lv')) return;
    actions.insertAdjacentHTML('beforeend', switcher(v.lang));
    const el = actions.querySelector('.om-lv');
    // Linked to the wrong one, or a source that won't load? Pick another Japanese version.
    if (v.other) {
      el.insertAdjacentHTML('beforeend', '<button type="button" data-again title="Choose a different Japanese version" aria-label="Choose a different Japanese version">⋯</button>');
      el.querySelector('[data-again]').addEventListener('click', async e => {
        e.stopPropagation(); busy(el, true);
        try {
          toast('Looking for Japanese versions…');
          const a = await V().api(`/api/lang/version?titleId=${encodeURIComponent(titleId)}&again=1`);
          const picked = await pick({ ...a, candidates: a.candidates }, main.querySelector('.title-hero h1')?.textContent || '');
          if (picked) {
            await V().api('/api/lang/version', { method: 'POST', body: { titleId: a.enId, otherId: picked } });
            readerVersions.clear();
            V().go(`/title/${encodeURIComponent(picked)}`);
          }
        } catch (error) { toast(error.message); }
        busy(el, false);
      });
    }
    el.addEventListener('click', async e => {
      const b = e.target.closest('button[data-l]'); if (!b || b.classList.contains('on')) return;
      busy(el, true);
      try {
        const p = await partner(titleId, main.querySelector('.title-hero h1')?.textContent || '');
        if (p?.other) V().go(`/title/${encodeURIComponent(p.other)}`);
      } catch (error) { toast(error.message); }
      busy(el, false);
    });
  });

  // In the reader: jump to the same chapter in the other language, at about the same place.
  const JUMP = 'omnireader:lang-jump';
  const readerVersions = new Map(); // titleId → answer (or null if it failed): one request per series per visit
  const scroller = () => { const v = document.querySelector('.reader-viewport'); return v && v.scrollHeight > v.clientHeight + 20 ? v : document.scrollingElement; };
  V()?.onPage(l => l.pathname.startsWith('/read/'), async main => {
    const [, , rawTitle, rawChapter] = location.pathname.split('/');
    const titleId = decodeURIComponent(rawTitle || ''), chapterId = decodeURIComponent(rawChapter || '');
    // Arriving from the other language: go to the same point.
    let jump = null; try { jump = JSON.parse(sessionStorage.getItem(JUMP) || 'null'); } catch { /* */ }
    if (jump?.to === chapterId) {
      sessionStorage.removeItem(JUMP);
      let tries = 0; const t = setInterval(() => { const sc = scroller(); if (sc) sc.scrollTop = jump.fraction * (sc.scrollHeight - sc.clientHeight); if (++tries > 8) clearInterval(t); }, 600);
    }
    const old = document.querySelector('.om-lv.om-lv-reader');
    // Page hooks run on every change to the page: ask the server once per chapter, even if it fails.
    if (!titleId || local(titleId) || old?.dataset.ch === chapterId) return;
    old?.remove();
    if (!readerVersions.has(titleId)) { readerVersions.set(titleId, undefined); readerVersions.set(titleId, await versionOf(titleId).catch(() => null)); }
    const v = readerVersions.get(titleId);
    if (!v || location.pathname.split('/')[3] !== rawChapter || document.querySelector('.om-lv.om-lv-reader')) return;
    document.body.insertAdjacentHTML('beforeend', switcher(v.lang, 'om-lv-reader'));
    const el = document.querySelector('.om-lv.om-lv-reader');
    el.dataset.ch = chapterId;
    el.addEventListener('click', async e => {
      const b = e.target.closest('button[data-l]'); if (!b || b.classList.contains('on')) return;
      busy(el, true);
      try {
        const here = await V().api(`/api/titles/${encodeURIComponent(titleId)}?background=1&language=${v.lang}`);
        const chapter = (here.chapters || []).find(c => c.id === chapterId);
        const p = await partner(titleId, here.title?.title || '');
        if (!p?.other) { busy(el, false); return; }
        const want = v.lang === 'ja' ? 'en' : 'ja';
        const find = async id => {
          const there = await V().api(`/api/titles/${encodeURIComponent(id)}?language=${want}`).catch(() => null);
          return (there?.chapters || []).filter(c => chapter && Number(c.number) === Number(chapter.number) && c.readable !== false)
            .sort((a, c) => (c.language === want) - (a.language === want))[0];
        };
        let target = p.other, same = await find(target);
        // Not on the linked Japanese version (e.g. a raw site that starts at chapter 171): try the other Japanese versions for this chapter.
        if (!same && want === 'ja') {
          toast(`Looking for chapter ${chapter?.number} on your other Japanese sources…`);
          const a = await V().api(`/api/lang/version?titleId=${encodeURIComponent(titleId)}&again=1`).catch(() => null);
          for (const c of (a?.candidates || []).slice(0, 5)) { const hit = await find(c.id); if (hit) { target = c.id; same = hit; break; } }
          // Remember it as another version of this series, so the library lists the series once.
          if (same && a?.enId) V().api('/api/lang/version/also', { method: 'POST', body: { enId: a.enId, jaId: target } }).catch(() => {});
        }
        if (!same) { toast(`Chapter ${chapter?.number ?? ''} isn't on your ${want === 'ja' ? 'Japanese' : 'English'} sources yet.`); V().go(`/title/${encodeURIComponent(p.other)}`); return; }
        const sc = scroller();
        sessionStorage.setItem(JUMP, JSON.stringify({ to: same.id, fraction: sc ? sc.scrollTop / Math.max(1, sc.scrollHeight - sc.clientHeight) : 0 }));
        el.remove();
        V().go(`/read/${encodeURIComponent(target)}/${encodeURIComponent(same.id)}`);
      } catch (error) { toast(error.message); busy(el, false); }
    });
  });


  // ---- keep 文 and English | 日本語 above the music player's now-playing card (same corner) ----
  (() => {
    let np = null, ro = null;
    const place = () => {
      const r = np && !np.classList.contains('om-hidden') ? np.getBoundingClientRect() : null;
      const root = document.documentElement.style;
      if (r && r.height) root.setProperty('--om-ja-base', `${Math.round(innerHeight - r.top + 10)}px`);
      else root.removeProperty('--om-ja-base');
    };
    const watch = () => {
      const el = document.getElementById('om-np');
      if (!el || el === np) return;
      np = el;
      new MutationObserver(place).observe(np, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
      ro = window.ResizeObserver ? new ResizeObserver(place) : null; ro?.observe(np);
      place();
    };
    addEventListener('resize', place);
    new MutationObserver(watch).observe(document.body, { childList: true });
    watch();
  })();

  // ---- Settings → This server: use the PC's home internet for sources that block the server ----
  V()?.onPage(l => l.pathname === '/settings', async main => {
    const srv = main?.querySelector('.om-srv');
    if (!srv || srv.parentElement.querySelector('.om-relay') || srv.dataset.omRelay) return;
    srv.dataset.omRelay = '1';
    let st = await V().api('/api/relay').catch(() => null);
    if (!st || srv.parentElement.querySelector('.om-relay')) return;
    const box = document.createElement('section');
    box.className = 'settings-card om-relay';
    const ago = ms => ms == null ? '' : ms < 90_000 ? 'just now' : `${Math.round(ms / 60_000)} min ago`;
    const draw = (msg = '') => {
      box.innerHTML = `<h2>Blocked sources</h2>
        <p class="settings-description">Some manga sites (MangaFire, some raw sites) refuse servers outright. With this on, your server reaches sources through your PC's home internet whenever the PC is on with Sekai and Tailscale running and the bridge link pasted (Settings → Discord). When the PC is off, sources go back to connecting directly. Each switch restarts the comic engine, so reading pauses for about half a minute.</p>
        <label class="ck"><input type="checkbox" data-relay ${st.enabled ? 'checked' : ''}> Use my PC's internet for manga sources</label>
        <p class="st ${st.active ? 'ok' : st.error ? 'bad' : ''}">${st.active ? '● Going through your PC now' : st.enabled ? (st.pc?.seen < 60_000 ? (st.pc.reachable ? '● Your PC is ready: switching over…' : '● Your PC checked in but can\'t be reached on Tailscale') : '● Waiting for your PC') : 'Off: sources connect directly from the server'}${st.pc ? ` · PC last seen ${ago(st.pc.seen)}` : ''}${st.error ? ` · ${esc(st.error)}` : ''}</p>
        <span class="st ok">${esc(msg)}</span>`;
    };
    draw();
    box.addEventListener('change', async e => {
      if (!e.target.matches('[data-relay]')) return;
      try { await V().api('/api/relay', { method: 'PUT', body: { enabled: e.target.checked } }); st = await V().api('/api/relay'); draw('Saved'); }
      catch (error) { draw(error.message); }
    });
    srv.after(box);
  });

  // ---- Settings → Japanese & Anki ----
  V()?.onPage(l => l.pathname === '/settings', async main => {
    if (!main || main.querySelector('.om-ja') || main.dataset.omJa) return;
    const anchor = main.querySelector('.om-dc') || main.querySelector('.settings-card');
    if (!anchor) return;
    main.dataset.omJa = '1';
    let s = await getStatus(true);
    if (!s) return; // leave the flag set: don't ask again on every page change
    delete main.dataset.omJa;
    if (main.querySelector('.om-ja')) return;
    const box = document.createElement('section');
    box.className = 'settings-card om-ja';
    let poll = null;
    const draw = (msg = '', bad = false) => {
      const d = s.dictionary, a = s.anki, set = a.settings;
      const busy = d.state === 'downloading' || d.state === 'building';
      box.innerHTML = `<h2>Japanese &amp; Anki</h2>
        <p class="settings-description">Tap a Japanese word in a novel or book to see its reading and meaning, and add it to Anki with the sentence you found it in.</p>
        <h3>Dictionary</h3>
        ${d.state === 'ready' ? `<p class="st ok">● Ready: ${Number(d.entries).toLocaleString('en-GB')} words${d.kanji ? ` and ${Number(d.kanji).toLocaleString('en-GB')} kanji` : ''}${d.version ? `, JMdict from ${esc(d.version)}` : ''}</p>${d.kanji ? '' : '<p class="st">Tap <b>Update dictionary</b> to add kanji details (meanings, readings, strokes).</p>'}`
          : busy ? `<p class="st">${d.state === 'downloading' ? `Downloading… ${d.progress}%` : 'Building the dictionary… (a minute or so)'}</p><div class="bar"><i style="width:${d.state === 'downloading' ? d.progress : 100}%"></i></div>`
          : `<p class="st ${d.error ? 'bad' : ''}">${d.error ? `● ${esc(d.error)}` : 'Not downloaded yet.'}</p>`}
        <div class="row">${busy ? '' : `<button type="button" class="button ${d.state === 'ready' ? 'button-outline' : 'button-primary'}" data-dl>${d.state === 'ready' ? 'Update dictionary' : 'Download Japanese dictionary (about 20 MB)'}</button>`}
          <label class="ck"><input type="checkbox" data-tap ${tapOn() ? 'checked' : ''}> Tap Japanese words to look them up</label></div>
        <p class="st">JMdict by the Electronic Dictionary Research and Development Group (CC BY-SA 4.0), via jmdict-simplified.</p>
        <h3>Text in manga</h3>
        <p class="settings-description">In a manga chapter, tap <b lang="ja">文</b> and draw a box round a speech bubble: Sekai reads the text (manga-ocr) so you can tap its words.</p>
        <p class="st ${s.ocr?.ready ? 'ok' : s.ocr?.error ? 'bad' : ''}">${s.ocr?.ready ? '● Ready' : s.ocr?.loading ? '● Starting (the first start downloads its model)…' : s.ocr?.error ? `● ${esc(s.ocr.error)}`
          : a.server ? 'Not installed. Install it once on the server: connect with SSH and run <code>sudo bash /opt/sekai/deploy/ocr.sh</code> (about 10 minutes and 3 GB; your friends\' copies use it too).' : 'This runs on your Sekai server rather than on this PC.'}</p>
        <h3>Sentence translation</h3>
        <p class="settings-description">Word pop-ups can show the whole sentence with readings, romaji and an English translation. ${s.translate?.deepl ? '' : 'For better translations, add a free DeepL API key (deepl.com/pro-api → DeepL API Free, 500,000 characters a month).'}</p>
        <p class="st ${s.translate?.deepl || s.translate?.local ? 'ok' : ''}">${s.translate?.deepl ? '● Using DeepL' : s.translate?.local ? '● Using offline translation on your server (Argos Translate)' : a.server ? 'Not set up: add a DeepL key, or run <code>sudo bash /opt/sekai/deploy/ocr.sh</code> again on the server for offline translation.' : 'Not set up: add a DeepL key.'}</p>
        <div class="row"><input type="password" data-deepl placeholder="${s.translate?.deepl ? 'DeepL key saved (paste a new one to replace)' : 'DeepL API key'}" autocomplete="off" style="flex:1;min-width:200px">
          <button type="button" class="button button-outline" data-deepl-save>Save key</button>${s.translate?.deepl ? '<button type="button" class="text-link" data-deepl-rm>Remove</button>' : ''}</div>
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
        if (e.target.closest('[data-deepl-save]')) {
          const key = box.querySelector('[data-deepl]').value.trim(); if (!key) return;
          await V().api('/api/lang/translate/settings', { method: 'PUT', body: { deeplKey: key } }); s = await getStatus(true); draw('Key saved');
        }
        if (e.target.closest('[data-deepl-rm]')) { await V().api('/api/lang/translate/settings', { method: 'PUT', body: { deeplKey: '' } }); s = await getStatus(true); draw('Key removed'); }
        if (e.target.closest('[data-check]')) { draw('Checking…'); await V().api('/api/lang/anki/check', { method: 'POST' }); s = await getStatus(true); draw(); }
        if (e.target.closest('[data-retry]')) { await V().api('/api/lang/anki/retry', { method: 'POST' }); s = await getStatus(true); draw('Trying again'); }
      } catch (error) { draw(error.message, true); }
    });
    anchor.after(box);
  });
})();
