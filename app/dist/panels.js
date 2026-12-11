/* Jacks-Omnireader: panel-by-panel comic reading (like Marvel Unlimited's Smart Panels).
   Finds the panels on each page from the gutters between them, then shows one
   panel at a time, zoomed to fit the screen, stepping through the chapter.
   Keys: P open/close · → / Space / D next · ← / A previous · Esc close. */
(() => {
  'use strict';
  const SAMPLE_WIDTH = 480;   // detection works on a downscaled copy of the page
  const cache = new Map();    // image src -> panels (fractions of the page)

  /* ---------- panel detection (recursive XY-cut along gutters) ---------- */
  const loadImage = src => new Promise((resolve, reject) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => resolve(im);
    im.onerror = () => reject(Error('Page could not be loaded'));
    im.src = src;
  });

  function detect(im, rtl) {
    const nw = im.naturalWidth, nh = im.naturalHeight;
    const whole = [{ x: 0, y: 0, w: 1, h: 1 }];
    if (!nw || !nh) return whole;
    const W = Math.min(SAMPLE_WIDTH, nw), H = Math.max(1, Math.round(nh * W / nw));
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(im, 0, 0, W, H);
    let data;
    try { data = ctx.getImageData(0, 0, W, H).data; } catch { return whole; }
    const g = new Uint8Array(W * H);
    for (let i = 0; i < g.length; i++) g[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;

    // Background (gutter) colour: median of the page border.
    const border = [];
    for (let x = 0; x < W; x++) border.push(g[x], g[(H - 1) * W + x]);
    for (let y = 0; y < H; y++) border.push(g[y * W], g[y * W + W - 1]);
    border.sort((a, b) => a - b);
    const bg = border[border.length >> 1];
    const isBg = v => Math.abs(v - bg) <= 40;

    const lineBg = (rows, r, i) => {
      let n = 0, total;
      if (rows) { total = r.x1 - r.x0; const o = i * W; for (let x = r.x0; x < r.x1; x++) if (isBg(g[o + x])) n++; }
      else { total = r.y1 - r.y0; for (let y = r.y0; y < r.y1; y++) if (isBg(g[y * W + i])) n++; }
      return n / Math.max(1, total);
    };
    // Shrink a region to the part that actually has content.
    const trim = r => {
      let { x0, y0, x1, y1 } = r;
      while (y0 < y1 && lineBg(true, { x0, x1 }, y0) > 0.98) y0++;
      while (y1 > y0 && lineBg(true, { x0, x1 }, y1 - 1) > 0.98) y1--;
      while (x0 < x1 && lineBg(false, { y0, y1 }, x0) > 0.98) x0++;
      while (x1 > x0 && lineBg(false, { y0, y1 }, x1 - 1) > 0.98) x1--;
      return { x0, y0, x1, y1 };
    };
    // Split a region into content runs separated by gutters across its full width/height.
    const split = (r, rows) => {
      const a0 = rows ? r.y0 : r.x0, a1 = rows ? r.y1 : r.x1;
      const minGap = Math.max(2, Math.round((rows ? H : W) * 0.004));
      const parts = []; let start = -1, gap = 0;
      for (let i = a0; i < a1; i++) {
        const gutter = lineBg(rows, r, i) >= 0.985;
        if (!gutter) { if (start < 0) start = i; gap = 0; continue; }
        if (start >= 0 && ++gap >= minGap) { parts.push([start, i - gap + 1]); start = -1; gap = 0; }
      }
      if (start >= 0) parts.push([start, a1]);
      const out = parts.filter(([s, e]) => e - s >= 3).map(([s, e]) => trim(rows ? { x0: r.x0, x1: r.x1, y0: s, y1: e } : { y0: r.y0, y1: r.y1, x0: s, x1: e }));
      return !rows && rtl ? out.reverse() : out;
    };
    const rec = (r, rowsFirst, depth) => {
      if (depth > 6) return [r];
      const a = split(r, rowsFirst);
      if (a.length > 1) return a.flatMap(s => rec(s, !rowsFirst, depth + 1));
      const b = split(r, !rowsFirst);
      if (b.length > 1) return b.flatMap(s => rec(s, rowsFirst, depth + 1));
      return [r];
    };
    const page = trim({ x0: 0, y0: 0, x1: W, y1: H });
    let found = rec(page, true, 0).filter(r => (r.x1 - r.x0) * (r.y1 - r.y0) >= W * H * 0.006 && r.x1 - r.x0 >= 8 && r.y1 - r.y0 >= 8);
    if (!found.length || found.length > 40) found = [page];
    return found.map(r => ({ x: r.x0 / W, y: r.y0 / H, w: (r.x1 - r.x0) / W, h: (r.y1 - r.y0) / H }));
  }

  async function panelsFor(img) {
    const src = img.currentSrc || img.src;
    if (!cache.has(src)) {
      const rtl = !!img.closest('.reader-rtl');
      cache.set(src, loadImage(src).then(im => ({ im, panels: detect(im, rtl) })));
    }
    return cache.get(src);
  }

  /* ---------- viewer ---------- */
  const css = `
  #om-pv{position:fixed;inset:0;z-index:1004;background:#050506;overflow:hidden;user-select:none;-webkit-user-select:none;touch-action:none}
  #om-pv img{position:absolute;left:0;top:0;transform-origin:0 0;max-width:none;max-height:none;transition:transform .38s ease,clip-path .38s ease;will-change:transform}
  #om-pv .om-pv-bar{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;gap:10px;padding:12px max(16px,env(safe-area-inset-right)) calc(12px + env(safe-area-inset-bottom));font:13px Inter,system-ui,sans-serif;color:#e9e5dd;background:linear-gradient(transparent,#000c);opacity:.9}
  #om-pv button{font:inherit;color:inherit;background:#202123;border:1px solid #ffffff26;border-radius:999px;padding:7px 14px;cursor:pointer}
  #om-pv button:hover{border-color:#c8dd9b}
  #om-pv .om-pv-info{min-width:170px;text-align:center;opacity:.85}
  #om-pv .om-pv-close{position:absolute;top:max(14px,env(safe-area-inset-top));right:max(14px,env(safe-area-inset-right))}
  #om-pv-btn{position:fixed;right:max(16px,env(safe-area-inset-right));bottom:calc(138px + env(safe-area-inset-bottom));z-index:1003;font:13px Inter,system-ui,sans-serif;color:var(--r-text,#e9e5dd);background:var(--r-surface,#202123);border:1px solid var(--r-border,#ffffff22);border-radius:999px;padding:8px 14px;cursor:pointer;box-shadow:0 4px 16px #0004}
  #om-pv-btn:hover{border-color:var(--r-accent,#c8dd9b)}
  #om-pv-btn.om-hidden{display:none}`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.id = 'om-pv-btn';
  btn.type = 'button';
  btn.className = 'om-hidden';
  btn.textContent = '▣ Panels';
  btn.title = 'Read panel by panel (P)';

  let view = null; // { root, img, info, pages, page, panel, data }

  const pageImages = () => [...document.querySelectorAll('.reader .reader-viewport .reader-comic img')]
    .filter(im => !im.closest('.reader-image-error'));

  function mostVisible(pages) {
    const v = document.querySelector('.reader .reader-viewport');
    const vr = v ? v.getBoundingClientRect() : { top: 0, bottom: innerHeight };
    let best = 0, bestArea = -1;
    pages.forEach((im, i) => {
      const r = im.getBoundingClientRect();
      const seen = Math.max(0, Math.min(r.bottom, vr.bottom) - Math.max(r.top, vr.top));
      if (seen > bestArea) { bestArea = seen; best = i; }
    });
    return best;
  }

  function place(animate = true) {
    if (!view?.data) return;
    const { im, panels } = view.data;
    const p = panels[view.panel];
    const nw = im.naturalWidth, nh = im.naturalHeight;
    const pad = 18, barH = 64;
    const vw = innerWidth - pad * 2, vh = innerHeight - pad * 2 - barH;
    const px = p.x * nw, py = p.y * nh, pw = p.w * nw, ph = p.h * nh;
    const s = Math.min(vw / pw, vh / ph, 8);
    const tx = pad + vw / 2 - (px + pw / 2) * s;
    const ty = pad + vh / 2 - (py + ph / 2) * s;
    const img = view.img;
    if (!animate) img.style.transition = 'none';
    img.style.width = `${nw}px`;
    img.style.height = `${nh}px`;
    img.style.transform = `translate(${tx}px,${ty}px) scale(${s})`;
    // Hide the rest of the page around the current panel (with a little breathing room).
    const m = 4 / s;
    img.style.clipPath = `inset(${Math.max(0, py - m)}px ${Math.max(0, nw - px - pw - m)}px ${Math.max(0, nh - py - ph - m)}px ${Math.max(0, px - m)}px)`;
    if (!animate) { void img.offsetWidth; img.style.transition = ''; }
    view.info.textContent = `Page ${view.page + 1} of ${view.pages.length} · Panel ${view.panel + 1} of ${panels.length}`;
  }

  async function showPage(index, panel) {
    const target = view.pages[index];
    view.info.textContent = 'Finding panels…';
    let data;
    try { data = await panelsFor(target); } catch { data = null; }
    if (!view) return;
    if (!data) { view.info.textContent = `Page ${index + 1} could not be loaded`; return; }
    const changed = view.page !== index;
    view.page = index;
    view.data = data;
    view.panel = panel === 'last' ? data.panels.length - 1 : panel;
    if (changed || !view.img.src) view.img.src = data.im.src;
    document.documentElement.dataset.omPanelSrc = data.im.src; // lets the soundtrack follow panel view
    place(!changed);
    // Warm up the next page so stepping onto it is instant.
    if (view.pages[index + 1]) panelsFor(view.pages[index + 1]).catch(() => {});
  }

  function step(dir) {
    if (!view?.data) return;
    const next = view.panel + dir;
    if (next >= 0 && next < view.data.panels.length) { view.panel = next; place(true); return; }
    // Pages may have been added below (next chapter) since the viewer opened.
    view.pages = pageImages();
    const cur = view.pages.indexOf(view.current) >= 0 ? view.pages.indexOf(view.current) : view.page;
    const np = cur + dir;
    if (np < 0) { view.info.textContent = 'Start of the loaded pages'; return; }
    if (np >= view.pages.length) { view.info.textContent = 'End of the loaded pages · press Esc to return'; return; }
    view.current = view.pages[np];
    showPage(np, dir > 0 ? 0 : 'last');
  }

  function open() {
    if (view) return;
    const pages = pageImages();
    if (!pages.length) return;
    const root = document.createElement('div');
    root.id = 'om-pv';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Panel view');
    root.innerHTML = `<img alt="Current panel">
      <button type="button" class="om-pv-close" aria-label="Close panel view">✕</button>
      <div class="om-pv-bar"><button type="button" class="om-pv-prev">‹ Prev</button><span class="om-pv-info"></span><button type="button" class="om-pv-next">Next ›</button></div>`;
    document.body.appendChild(root);
    const start = mostVisible(pages);
    view = { root, img: root.querySelector('img'), info: root.querySelector('.om-pv-info'), pages, page: -1, panel: 0, data: null, current: pages[start] };
    root.querySelector('.om-pv-close').addEventListener('click', e => { e.stopPropagation(); close(); });
    root.querySelector('.om-pv-prev').addEventListener('click', e => { e.stopPropagation(); step(-1); });
    root.querySelector('.om-pv-next').addEventListener('click', e => { e.stopPropagation(); step(1); });
    root.addEventListener('click', e => step(e.clientX < innerWidth * 0.4 ? -1 : 1));
    root.addEventListener('wheel', e => { e.preventDefault(); if (Math.abs(e.deltaY) > 4) step(e.deltaY > 0 ? 1 : -1); }, { passive: false });
    let touch = null;
    root.addEventListener('touchstart', e => { touch = e.touches.length === 1 ? { x: e.touches[0].clientX, t: Date.now() } : null; }, { passive: true });
    root.addEventListener('touchend', e => {
      if (!touch) return;
      const dx = e.changedTouches[0].clientX - touch.x;
      if (Math.abs(dx) > 50 && Date.now() - touch.t < 700) { e.preventDefault(); step(dx < 0 ? 1 : -1); }
      touch = null;
    });
    showPage(start, 0);
  }

  function close() {
    if (!view) return;
    const target = view.current || view.pages[view.page];
    view.root.remove();
    delete document.documentElement.dataset.omPanelSrc;
    view = null;
    target?.scrollIntoView({ block: 'start' });
  }

  btn.addEventListener('click', e => { e.stopPropagation(); open(); });
  btn.addEventListener('pointerdown', e => e.stopPropagation());

  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!view) {
      if (k === 'p' && !btn.classList.contains('om-hidden')) { e.preventDefault(); e.stopImmediatePropagation(); open(); }
      return;
    }
    const map = { ArrowRight: 1, ArrowDown: 1, ' ': 1, d: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, a: -1, PageUp: -1 };
    if (k === 'Escape' || k === 'p') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    if (map[k]) { e.preventDefault(); e.stopImmediatePropagation(); step(map[k]); return; }
    e.stopImmediatePropagation(); // keep reader shortcuts from acting behind the viewer
  }, true);
  window.addEventListener('resize', () => place(false));

  /* ---------- show the button only in the comic reader ---------- */
  let lastReader = null;
  const sync = () => {
    const reader = document.querySelector('.reader');
    const show = !!(reader && reader.querySelector('.reader-viewport .reader-comic img'));
    btn.classList.toggle('om-hidden', !show);
    if (!reader && view) close();
    if (reader && reader !== lastReader) {
      lastReader = reader;
      const cs = getComputedStyle(reader);
      for (const v of ['--r-surface', '--r-border', '--r-text', '--r-accent']) btn.style.setProperty(v, cs.getPropertyValue(v));
    }
    btn.style.opacity = reader?.classList.contains('reader-controls-hidden') ? '0.35' : '1';
  };
  const mount = () => {
    document.body.appendChild(btn);
    sync();
    new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  };
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
