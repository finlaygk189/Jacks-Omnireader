/* OmniReader autoscroll add-on. Standalone: watches for the comic/novel reader and scrolls it.
   Settings are kept per device in localStorage. */
(() => {
  'use strict';
  const KEY = 'omnireader:autoscroll';
  const DEFAULTS = { speed: 120, step: 20, keys: { toggle: 's', faster: ']', slower: '[' } };
  const MIN = 10, MAX = 1500;
  const ACTIONS = { toggle: 'Start / stop', faster: 'Faster', slower: 'Slower' };

  const load = () => {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || '{}');
      return { ...DEFAULTS, ...v, keys: { ...DEFAULTS.keys, ...(v.keys || {}) } };
    } catch { return structuredClone(DEFAULTS); }
  };
  let cfg = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* storage unavailable */ } };
  const clamp = n => Math.min(MAX, Math.max(MIN, Math.round(n)));

  let running = false, raf = 0, last = 0, carry = 0, holdUntil = 0, capturing = null;
  const viewport = () => document.querySelector('.reader .reader-viewport');
  const keyLabel = k => k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k;

  /* ---------- UI ---------- */
  const css = `
  #om-as{display:contents;font:13px Inter,system-ui,sans-serif;color:var(--r-text,#e9e5dd)}
  #om-as>*{font:13px Inter,system-ui,sans-serif;color:var(--r-text,#e9e5dd)}
  #om-as.om-hidden{display:none}
  #om-as .om-row{order:3;display:flex;align-items:center;gap:6px;justify-content:flex-end}
  #om-as button{font:inherit;color:inherit;background:var(--r-surface,#202123);border:1px solid var(--r-border,#ffffff22);border-radius:999px;padding:8px 14px;cursor:pointer;box-shadow:0 4px 16px #0004}
  #om-as button:hover{border-color:var(--r-accent,#c8dd9b)}
  #om-as .om-main.on{background:var(--r-accent,#c8dd9b);color:#111;border-color:transparent}
  #om-as .om-speed{opacity:.85;min-width:72px;text-align:center;background:var(--r-surface,#202123);border:1px solid var(--r-border,#ffffff22);border-radius:999px;padding:8px 10px}
  #om-as .om-panel{order:0;width:270px;background:var(--r-surface,#202123);border:1px solid var(--r-border,#ffffff22);border-radius:14px;padding:14px;box-shadow:0 10px 40px #0006}
  #om-as .om-panel[hidden]{display:none}
  #om-as h3{margin:0 0 10px;font-size:14px;font-weight:600}
  #om-as label{display:block;margin:0 0 12px;color:var(--r-muted,#a2a39e)}
  #om-as input[type=range]{width:100%;accent-color:var(--r-accent,#c8dd9b)}
  #om-as .om-out{float:right;color:var(--r-text,#e9e5dd)}
  #om-as .om-key{display:flex;justify-content:space-between;align-items:center;margin:6px 0;color:var(--r-muted,#a2a39e)}
  #om-as .om-key button{border-radius:8px;padding:5px 10px;min-width:74px;box-shadow:none}
  #om-as .om-key button.om-wait{border-color:var(--r-accent,#c8dd9b);color:var(--r-accent,#c8dd9b)}
  #om-as .om-note{font-size:11px;color:var(--r-muted,#a2a39e);margin:10px 0 0;line-height:1.4}`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'om-as';
  root.className = 'om-hidden';
  root.innerHTML = `
    <div class="om-row">
      <span class="om-speed" title="Autoscroll speed"></span>
      <button type="button" class="om-gear" aria-label="Autoscroll settings" title="Autoscroll settings">⚙</button>
      <button type="button" class="om-main" aria-pressed="false">▶ Autoscroll</button>
    </div>
    <div class="om-panel om-pop" hidden>
      <h3>Autoscroll</h3>
      <label>Scroll speed <span class="om-out om-v-speed"></span>
        <input type="range" class="om-in-speed" min="${MIN}" max="600" step="10"></label>
      <label>Faster / slower step <span class="om-out om-v-step"></span>
        <input type="range" class="om-in-step" min="5" max="100" step="5"></label>
      <div class="om-keys"></div>
      <div class="om-row" style="justify-content:space-between;margin-top:8px">
        <button type="button" class="om-reset">Reset</button>
        <button type="button" class="om-close">Done</button>
      </div>
      <p class="om-note">Click a key box, then press the key you want (Esc cancels). Scrolling or dragging the page pauses autoscroll for a moment.</p>
    </div>`;
  const $ = s => root.querySelector(s);
  const mainBtn = $('.om-main'), panel = $('.om-panel'), speedOut = $('.om-speed');

  const renderKeys = () => {
    $('.om-keys').innerHTML = '';
    for (const [action, label] of Object.entries(ACTIONS)) {
      const row = document.createElement('div');
      row.className = 'om-key';
      const name = document.createElement('span');
      name.textContent = label;
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.action = action;
      b.textContent = capturing === action ? 'Press a key…' : keyLabel(cfg.keys[action]);
      if (capturing === action) b.classList.add('om-wait');
      b.addEventListener('click', () => { capturing = capturing === action ? null : action; renderKeys(); });
      row.append(name, b);
      $('.om-keys').appendChild(row);
    }
  };
  const render = () => {
    mainBtn.textContent = running ? '❚❚ Autoscroll' : '▶ Autoscroll';
    mainBtn.classList.toggle('on', running);
    mainBtn.setAttribute('aria-pressed', String(running));
    mainBtn.title = `Start/stop (${keyLabel(cfg.keys.toggle)}) · faster ${keyLabel(cfg.keys.faster)} · slower ${keyLabel(cfg.keys.slower)}`;
    speedOut.textContent = `${cfg.speed} px/s`;
    $('.om-in-speed').max = String(Math.max(600, cfg.speed));
    $('.om-in-speed').value = String(cfg.speed);
    $('.om-v-speed').textContent = `${cfg.speed} px/s`;
    $('.om-in-step').value = String(cfg.step);
    $('.om-v-step').textContent = `${cfg.step} px/s`;
    renderKeys();
  };

  /* ---------- scrolling ---------- */
  const frame = t => {
    if (!running) return;
    const v = viewport();
    if (!v) { stop(); return; }
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
    last = t;
    if (t >= holdUntil && dt > 0) {
      carry += cfg.speed * dt;
      const whole = Math.trunc(carry);
      if (whole) { v.scrollTop += whole; carry -= whole; }
    } else carry = 0;
    raf = requestAnimationFrame(frame);
  };
  const start = () => {
    if (running || !viewport()) return;
    running = true; last = 0; carry = 0;
    raf = requestAnimationFrame(frame);
    render();
  };
  const stop = () => { running = false; cancelAnimationFrame(raf); render(); };
  const setSpeed = n => { cfg.speed = clamp(n); save(); render(); };

  mainBtn.addEventListener('click', () => (running ? stop() : start()));
  $('.om-gear').addEventListener('click', () => { panel.hidden = !panel.hidden; capturing = null; if (!panel.hidden) window.omDock?.opened('autoscroll'); render(); });
  window.omDock?.onOther('autoscroll', () => { if (!panel.hidden) { panel.hidden = true; capturing = null; render(); } });
  $('.om-close').addEventListener('click', () => { panel.hidden = true; capturing = null; render(); });
  $('.om-reset').addEventListener('click', () => { cfg = structuredClone(DEFAULTS); capturing = null; save(); render(); });
  $('.om-in-speed').addEventListener('input', e => setSpeed(Number(e.target.value)));
  $('.om-in-step').addEventListener('input', e => { cfg.step = Number(e.target.value); save(); render(); });
  // Keep clicks inside the control from reaching the reader (which toggles its toolbars).
  for (const type of ['click', 'pointerdown', 'touchstart']) root.addEventListener(type, e => e.stopPropagation());

  /* ---------- keys (capture phase, so we see them before the reader) ---------- */
  window.addEventListener('keydown', e => {
    if (root.classList.contains('om-hidden')) return;
    if (capturing) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.key !== 'Escape' && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) {
        const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        for (const a of Object.keys(cfg.keys)) if (a !== capturing && cfg.keys[a] === k) cfg.keys[a] = cfg.keys[capturing];
        cfg.keys[capturing] = k; save();
      }
      capturing = null; render();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const action = Object.keys(cfg.keys).find(a => cfg.keys[a] === k);
    if (!action) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (action === 'toggle') running ? stop() : start();
    if (action === 'faster') setSpeed(cfg.speed + cfg.step);
    if (action === 'slower') setSpeed(cfg.speed - cfg.step);
  }, true);

  // Manual scrolling/dragging pauses autoscroll briefly instead of fighting the user.
  const pause = () => { holdUntil = performance.now() + 1200; };
  for (const type of ['wheel', 'pointerdown', 'touchstart']) {
    document.addEventListener(type, e => { if (running && e.target.closest?.('.reader-viewport')) pause(); }, { capture: true, passive: true });
  }

  /* ---------- show only while a reader with a scrollable page is open ---------- */
  let lastReader = null;
  const sync = () => {
    const reader = document.querySelector('.reader');
    const show = !!(reader && viewport() && !reader.querySelector('.reader-pdf-viewport'));
    root.classList.toggle('om-hidden', !show);
    if (!show && running) stop();
    if (reader && reader !== lastReader) {
      lastReader = reader;
      const cs = getComputedStyle(reader);
      for (const v of ['--r-surface', '--r-border', '--r-text', '--r-muted', '--r-accent']) root.style.setProperty(v, cs.getPropertyValue(v));
    }
    // Fade the button while the reader's own controls are hidden.
    const hiddenNow = !!reader?.classList.contains('reader-controls-hidden');
    $('.om-row').style.opacity = hiddenNow && panel.hidden && !running ? '0.35' : '1';
  };
  const mount = () => {
    if (window.omDock) window.omDock.add(root); else document.body.appendChild(root);
    render(); sync();
    new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  };
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
