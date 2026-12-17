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
    // A lone word, a bubble or a speck of white space isn't a panel: fold small pieces into their nearest neighbour.
    const area = r => (r.x1 - r.x0) * (r.y1 - r.y0);
    for (let guard = 0; found.length > 1 && guard < 40; guard++) {
      const i = found.findIndex(r => area(r) < W * H * 0.025);
      if (i < 0) break;
      const a = found[i], cx = (a.x0 + a.x1) / 2, cy = (a.y0 + a.y1) / 2;
      let best = -1, bd = Infinity;
      found.forEach((b, j) => { if (j === i) return; const d = Math.hypot((b.x0 + b.x1) / 2 - cx, (b.y0 + b.y1) / 2 - cy); if (d < bd) { bd = d; best = j; } });
      const b = found[best];
      found[best] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
      found.splice(i, 1);
    }
    return found.map(r => ({ x: r.x0 / W, y: r.y0 / H, w: (r.x1 - r.x0) / W, h: (r.y1 - r.y0) / H }));
  }

  const pageData = new Map(); // src -> Promise<{ im, panels }>
  function panelsFor(img) {
    const src = img.currentSrc || img.src;
    if (!pageData.has(src)) {
      const rtl = !!img.closest('.reader-rtl');
      pageData.set(src, loadImage(src).then(im => ({ im, panels: detect(im, rtl) })));
    }
    return pageData.get(src);
  }

  /* ---------- long strips (webtoons / manhwa): the chapter is one tall picture cut into slices ----------
     Panels are found across the whole strip, so a panel that runs over a slice edge stays whole. Gutters are
     bands of plain colour (white, black or any flat tone) at least a few rows tall; bits between them that are
     too small or nearly empty (a speech bubble or a sound effect floating in the gutter) join the nearest panel. */
  const PW = 360; // profile width
  const profiles = new Map(); // src -> Promise<{ im, rows: Float32Array (ink per row), gut: Uint8Array }>
  function profileFor(src) {
    if (!profiles.has(src)) profiles.set(src, loadImage(src).then(im => {
      const nw = im.naturalWidth, nh = im.naturalHeight;
      const H = Math.max(1, Math.round(nh * PW / Math.max(1, nw)));
      const c = document.createElement('canvas'); c.width = PW; c.height = H;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(im, 0, 0, PW, H);
      let data = null;
      try { data = ctx.getImageData(0, 0, PW, H).data; } catch { /* unreadable: treat as all content */ }
      const ink = new Float32Array(H), gut = new Uint8Array(H), bins = new Uint16Array(32);
      for (let y = 0; y < H; y++) {
        if (!data) { ink[y] = 1; continue; }
        bins.fill(0);
        const o = y * PW * 4;
        for (let x = 0; x < PW; x++) { const i = o + x * 4; bins[(data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 11]++; }
        let top = 0; for (let b = 1; b < 32; b++) if (bins[b] > bins[top]) top = b;
        const near = bins[top] + (top > 0 ? bins[top - 1] : 0) + (top < 31 ? bins[top + 1] : 0);
        ink[y] = 1 - near / PW;
        gut[y] = ink[y] <= 0.012 ? 1 : 0;
      }
      return { im, ink, gut, H };
    }));
    return profiles.get(src);
  }

  async function buildStrip(pages, onProgress) {
    const list = new Array(pages.length);
    let done = 0, next = 0;
    const worker = async () => {
      while (next < pages.length) {
        const i = next++;
        try { list[i] = await profileFor(pages[i].currentSrc || pages[i].src); } catch { list[i] = null; }
        onProgress?.(++done, pages.length);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    const slices = []; let row = 0;
    list.forEach((p, i) => { if (p) { slices.push({ el: pages[i], im: p.im, p, r0: row, r1: row + p.H }); row += p.H; } });
    if (!slices.length) return null;
    const total = row, ink = new Float32Array(total), gut = new Uint8Array(total);
    for (const sl of slices) { ink.set(sl.p.ink, sl.r0); gut.set(sl.p.gut, sl.r0); }
    // Content runs separated by gutters at least minGap rows tall.
    const minGap = Math.round(PW * 0.035);
    let runs = [], start = -1, gap = 0;
    for (let y = 0; y < total; y++) {
      if (!gut[y]) { if (start < 0) start = y; gap = 0; continue; }
      if (start >= 0 && ++gap >= minGap) { runs.push({ a: start, b: y - gap + 1 }); start = -1; gap = 0; }
    }
    if (start >= 0) runs.push({ a: start, b: total - gap });
    const inkOf = r => { let t = 0; for (let y = r.a; y < r.b; y++) t += ink[y]; return t / Math.max(1, r.b - r.a); };
    const small = r => r.b - r.a < PW * 0.14 || (r.b - r.a < PW * 0.5 && inkOf(r) < 0.1);
    for (let guard = 0; runs.length > 1 && guard < 5000; guard++) {
      const i = runs.findIndex(small);
      if (i < 0) break;
      const up = i > 0 ? runs[i].a - runs[i - 1].b : Infinity, down = i < runs.length - 1 ? runs[i + 1].a - runs[i].b : Infinity;
      const j = up <= down ? i - 1 : i + 1;
      runs[Math.min(i, j)] = { a: Math.min(runs[i].a, runs[j].a), b: Math.max(runs[i].b, runs[j].b) };
      runs.splice(Math.max(i, j), 1);
    }
    if (!runs.length) runs = [{ a: 0, b: total }];
    // A little breathing room above and below each panel, without reaching into the next one.
    const pad = Math.round(PW * 0.012);
    const panels = runs.map((r, i) => ({
      a: Math.max(i ? Math.ceil((runs[i - 1].b + r.a) / 2) : 0, r.a - pad),
      b: Math.min(i < runs.length - 1 ? Math.floor((r.b + runs[i + 1].a) / 2) : total, r.b + pad),
    }));
    return { slices, panels, total };
  }

  /* ---------- views: what one step shows ---------- */
  // A view is a box in "units" with the image parts that fill it. In long strips, panels much taller than the screen are
  // shown wider and stepped through in screen-sized pieces instead of being shrunk to a sliver.
  function stripView(strip, a, b) {
    const parts = [];
    for (const sl of strip.slices) {
      const top = Math.max(a, sl.r0), bot = Math.min(b, sl.r1);
      if (bot <= top) continue;
      const nh = sl.im.naturalHeight, h = sl.r1 - sl.r0;
      parts.push({ im: sl.im, sx: 0, sw: sl.im.naturalWidth, sy: (top - sl.r0) / h * nh, sh: (bot - top) / h * nh, dx: 0, dw: PW, dy: top - a, dh: bot - top });
    }
    const mid = (a + b) / 2, home = strip.slices.find(sl => mid >= sl.r0 && mid < sl.r1) || strip.slices[0];
    return { w: PW, h: b - a, parts, el: home.el, src: home.im.src, at: (a - home.r0) / (home.r1 - home.r0), y: a };
  }
  function pageView(data, el, p) {
    const { im } = data, nw = im.naturalWidth, nh = im.naturalHeight;
    const sx = p.x * nw, sy = p.y * nh, sw = p.w * nw, sh = p.h * nh;
    return { w: sw, h: sh, parts: [{ im, sx, sy, sw, sh, dx: 0, dy: 0, dw: sw, dh: sh }], el, src: im.src, at: p.y };
  }
  const box = () => { const pad = 18, barH = 64; return { x: pad, y: pad, w: Math.max(50, innerWidth - pad * 2), h: Math.max(50, innerHeight - pad * 2 - barH) }; };
  // Split a view into screen-sized pieces when fitting it whole would leave it as a narrow column.
  function pieces(v, cut) {
    const vp = box();
    const whole = Math.min(vp.w / v.w, vp.h / v.h), target = Math.min(vp.w, 720);
    if (v.w * whole >= target * 0.75) return [v];
    const s = Math.min(target / v.w, 8), win = vp.h / s, stride = win * 0.85, out = [];
    for (let t = 0; ; t += stride) {
      const top = Math.min(t, v.h - win);
      out.push(Object.assign(cut(top, top + win), { piece: true }));
      if (top + win >= v.h - 1) break;
    }
    return out;
  }
  const stripPieces = (strip, a, b) => pieces(stripView(strip, a, b), (t0, t1) => stripView(strip, a + t0, a + t1));
  const pagePieces = (data, el, p) => [pageView(data, el, p)]; // printed pages: a tall panel is shown whole

  /* ---------- viewer ---------- */
  const css = `
  #om-pv{position:fixed;inset:0;z-index:1004;background:#050506;overflow:hidden;user-select:none;-webkit-user-select:none;touch-action:none}
  #om-pv canvas{position:absolute;inset:0;width:100%;height:100%;transition:opacity .18s ease}
  #om-pv canvas.fade{opacity:.25}
  #om-pv .om-pv-bar{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;gap:10px;padding:12px max(16px,env(safe-area-inset-right)) calc(12px + env(safe-area-inset-bottom));font:13px Inter,system-ui,sans-serif;color:#e9e5dd;background:linear-gradient(transparent,#000c);opacity:.9}
  #om-pv button{font:inherit;color:inherit;background:#202123;border:1px solid #ffffff26;border-radius:999px;padding:7px 14px;cursor:pointer}
  #om-pv button:hover{border-color:#c8dd9b}
  #om-pv .om-pv-info{min-width:170px;text-align:center;opacity:.85}
  #om-pv .om-pv-close{position:absolute;top:max(14px,env(safe-area-inset-top));right:max(14px,env(safe-area-inset-right))}
  #om-pv-btn{font:13px Inter,system-ui,sans-serif;color:var(--r-text,#e9e5dd);background:var(--r-surface,#202123);border:1px solid var(--r-border,#ffffff22);border-radius:999px;padding:8px 14px;cursor:pointer;box-shadow:0 4px 16px #0004}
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

  // view: { root, canvas, info, pages, strip?, views, i, page, label }
  let view = null;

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
  // Long strip = the vertical reader showing a webtoon: slices much taller than a printed page, or artwork that
  // carries on from the bottom of one slice into the top of the next (printed pages have margins).
  async function isStrip(pages, start) {
    if (!document.querySelector('.reader .reader-comic-vertical')) return false;
    const r = pages.filter(im => im.naturalWidth).map(im => im.naturalHeight / im.naturalWidth).sort((a, b) => a - b);
    if (r.length && r[r.length >> 1] > 1.7) return true;
    const from = Math.max(0, Math.min(start, pages.length - 8)), near = pages.slice(from, from + 8);
    if (near.length < 2) return false;
    const ps = await Promise.all(near.map(im => profileFor(im.currentSrc || im.src).catch(() => null)));
    let joins = 0, seen = 0;
    for (let i = 0; i + 1 < ps.length; i++) {
      if (!ps[i] || !ps[i + 1]) continue;
      seen++;
      const edge = (p, from, dir) => { let n = 0; for (let k = 0, y = from; k < 3 && y >= 0 && y < p.H; k++, y += dir) if (!p.gut[y]) n++; return n >= 2; };
      if (edge(ps[i], ps[i].H - 1, -1) || edge(ps[i + 1], 0, 1)) joins++;
    }
    return seen > 0 && joins / seen >= 0.3;
  }

  function draw() {
    if (!view) return;
    const v = view.views[view.i];
    const c = view.canvas, dpr = Math.min(devicePixelRatio || 1, 3);
    c.width = Math.round(innerWidth * dpr); c.height = Math.round(innerHeight * dpr);
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (!v) return;
    const vp = box(), s = Math.min(vp.w / v.w, vp.h / v.h, v.piece ? Math.min(vp.w, 720) / v.w : 8, 8);
    const ox = vp.x + (vp.w - v.w * s) / 2, oy = vp.y + (vp.h - v.h * s) / 2;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    for (const p of v.parts) {
      try { ctx.drawImage(p.im, p.sx, p.sy, p.sw, p.sh, ox + p.dx * s, oy + p.dy * s, p.dw * s, p.dh * s); } catch { /* skip a broken slice */ }
    }
    document.documentElement.dataset.omPanelSrc = v.src; // lets the soundtrack follow panel view
    view.info.textContent = view.strip
      ? `Panel ${view.views[view.i].n + 1} of ${view.count}${view.views[view.i].of > 1 ? ` · part ${view.views[view.i].k + 1}/${view.views[view.i].of}` : ''}`
      : `Page ${view.page + 1} of ${view.pages.length} · ${view.views.length > 1 ? `Panel ${view.i + 1} of ${view.views.length}` : 'Whole page'}`;
  }
  function show(i) {
    view.i = i;
    view.canvas.classList.add('fade');
    requestAnimationFrame(() => { draw(); requestAnimationFrame(() => view?.canvas.classList.remove('fade')); });
  }

  function stripViews(strip) {
    const out = [];
    strip.panels.forEach((p, n) => { const ps = stripPieces(strip, p.a, p.b); ps.forEach((v, k) => out.push(Object.assign(v, { n, k, of: ps.length }))); });
    return out;
  }
  async function openStrip(start) {
    view.info.textContent = 'Finding panels…';
    const strip = await buildStrip(view.pages, (d, t) => { if (view) view.info.textContent = `Finding panels… ${d}/${t}`; });
    if (!view) return;
    if (!strip) { view.info.textContent = 'The pages could not be loaded'; return; }
    view.strip = strip; view.views = stripViews(strip); view.count = strip.panels.length;
    const sl = strip.slices.find(x => x.el === view.pages[start]) || strip.slices[0];
    const i = view.views.findIndex(v => v.y + v.h > sl.r0 + 2);
    show(Math.max(0, i));
  }
  async function loadPage(index, which) {
    view.info.textContent = 'Finding panels…';
    let data;
    try { data = await panelsFor(view.pages[index]); } catch { data = null; }
    if (!view) return;
    if (!data) { view.info.textContent = `Page ${index + 1} could not be loaded`; return; }
    view.page = index;
    view.views = data.panels.flatMap(p => pagePieces(data, view.pages[index], p));
    show(which === 'last' ? view.views.length - 1 : 0);
    if (view.pages[index + 1]) panelsFor(view.pages[index + 1]).catch(() => {});
  }

  async function step(dir) {
    if (!view?.views.length) return;
    const next = view.i + dir;
    if (next >= 0 && next < view.views.length) { show(next); return; }
    // Pages may have been added below (next chapter) since the viewer opened.
    const fresh = pageImages();
    if (view.strip) {
      if (dir < 0) { view.info.textContent = 'Start of the loaded pages'; return; }
      if (fresh.length <= view.pages.length) { view.info.textContent = 'End of the loaded pages · press Esc to return'; return; }
      const here = view.views[view.i], end = here.y + here.h;
      view.pages = fresh;
      view.info.textContent = 'Finding panels…';
      const strip = await buildStrip(fresh);
      if (!view || !strip) return;
      view.strip = strip; view.views = stripViews(strip); view.count = strip.panels.length;
      const i = view.views.findIndex(v => v.y >= end - 2);
      show(i < 0 ? view.views.length - 1 : i);
      return;
    }
    view.pages = fresh;
    const cur = fresh.indexOf(view.current) >= 0 ? fresh.indexOf(view.current) : view.page;
    const np = cur + dir;
    if (np < 0) { view.info.textContent = 'Start of the loaded pages'; return; }
    if (np >= fresh.length) { view.info.textContent = 'End of the loaded pages · press Esc to return'; return; }
    view.current = fresh[np];
    loadPage(np, dir > 0 ? 0 : 'last');
  }

  function open() {
    if (view) return;
    const pages = pageImages();
    if (!pages.length) return;
    const root = document.createElement('div');
    root.id = 'om-pv';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Panel view');
    root.innerHTML = `<canvas aria-label="Current panel"></canvas>
      <button type="button" class="om-pv-close" aria-label="Close panel view">✕</button>
      <div class="om-pv-bar"><button type="button" class="om-pv-prev">‹ Prev</button><span class="om-pv-info"></span><button type="button" class="om-pv-next">Next ›</button></div>`;
    document.body.appendChild(root);
    const start = mostVisible(pages);
    view = { root, canvas: root.querySelector('canvas'), info: root.querySelector('.om-pv-info'), pages, views: [], i: 0, page: start, current: pages[start], strip: null };
    root.querySelector('.om-pv-close').addEventListener('click', e => { e.stopPropagation(); close(); });
    root.querySelector('.om-pv-prev').addEventListener('click', e => { e.stopPropagation(); step(-1); });
    root.querySelector('.om-pv-next').addEventListener('click', e => { e.stopPropagation(); step(1); });
    root.addEventListener('click', e => step(e.clientX < innerWidth * 0.4 ? -1 : 1));
    root.addEventListener('wheel', e => { e.preventDefault(); if (Math.abs(e.deltaY) > 4) step(e.deltaY > 0 ? 1 : -1); }, { passive: false });
    let touch = null;
    root.addEventListener('touchstart', e => { touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null; }, { passive: true });
    root.addEventListener('touchend', e => {
      if (!touch) return;
      const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
      if (Date.now() - touch.t < 700 && Math.max(Math.abs(dx), Math.abs(dy)) > 50) {
        e.preventDefault();
        step(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : -1) : (dy < 0 ? 1 : -1));
      }
      touch = null;
    });
    view.info.textContent = 'Finding panels…';
    isStrip(pages, start).catch(() => false).then(strip => { if (view) { if (strip) openStrip(start); else loadPage(start, 0); } });
  }

  function close() {
    if (!view) return;
    const v = view.views[view.i];
    const target = v?.el || view.current || view.pages[view.page];
    view.root.remove();
    delete document.documentElement.dataset.omPanelSrc;
    view = null;
    if (!target) return;
    target.scrollIntoView({ block: 'start' });
    const vp = document.querySelector('.reader .reader-viewport');
    if (vp && v?.at > 0) vp.scrollTop += v.at * target.getBoundingClientRect().height;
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
  window.addEventListener('resize', () => { if (view?.views.length) draw(); });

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
    if (window.omDock) window.omDock.add(btn, 2); else document.body.appendChild(btn);
    sync();
    new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  };
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
