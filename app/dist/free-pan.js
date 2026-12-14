/* Jacks-Omnireader: free sideways panning in the comic reader.
   Dragging with the mouse keeps going past the edges of the page instead of
   stopping there, up to most of a screen width either way. Double-click the
   page to re-centre it. */
(() => {
  'use strict';
  const LIMIT = 0.75; // how far past either edge, as a fraction of the viewport width
  let drag = null;

  const style = document.createElement('style');
  style.textContent = '.reader-viewport .reader-comic{translate:var(--om-pan-x,0px) 0}'
    // Phones: pages fit the width, so a finger scroll should only go up and down (no sideways wobble).
    + '@media (max-width:760px){.reader-viewport.reader-pan-enabled:not(.reader-paged){overflow-x:hidden;touch-action:pan-y pinch-zoom;overscroll-behavior-x:none}}';
  document.head.appendChild(style);

  const offsetOf = v => parseFloat(v.style.getPropertyValue('--om-pan-x')) || 0;
  const setOffset = (v, px) => {
    if (Math.abs(px) < 0.5) v.style.removeProperty('--om-pan-x');
    else v.style.setProperty('--om-pan-x', `${Math.round(px)}px`);
  };

  // Capture phase: record where the drag started before the reader's own handler moves anything.
  document.addEventListener('pointerdown', e => {
    const v = e.target.closest?.('.reader-viewport.reader-pan-enabled');
    if (!v || e.pointerType !== 'mouse' || e.button !== 0) return;
    if (e.target.closest('a, button, input, select, textarea, iframe, label')) return;
    // Horizontal position measured from the left of the scroll area, minus the free offset.
    drag = { id: e.pointerId, v, x: e.clientX, start: v.scrollLeft - offsetOf(v) };
  }, true);

  // Bubble phase on window: runs after the reader has applied its own scroll, so ours wins.
  window.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const { v } = drag;
    const max = Math.max(0, v.scrollWidth - v.clientWidth);
    const lim = v.clientWidth * LIMIT;
    const pos = Math.min(max + lim, Math.max(-lim, drag.start - (e.clientX - drag.x)));
    if (pos < 0) { v.scrollLeft = 0; setOffset(v, -pos); }
    else if (pos > max) { v.scrollLeft = max; setOffset(v, max - pos); }
    else { v.scrollLeft = pos; setOffset(v, 0); }
  });
  const end = e => { if (drag && (!e || e.pointerId === drag.id)) drag = null; };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);

  document.addEventListener('dblclick', e => {
    const v = e.target.closest?.('.reader-viewport.reader-pan-enabled');
    if (v && offsetOf(v)) setOffset(v, 0);
  });
})();
