/* Jacks-Omnireader: shared bottom-right dock for the reader add-ons.
   Autoscroll, Panels and Music put their buttons here so they stack neatly, their
   pop-ups open above the buttons instead of on top of them, and only one pop-up is
   open at a time. Hidden while the reader's own side panel is open. */
(() => {
  'use strict';
  const style = document.createElement('style');
  style.textContent = `
  #om-dock{position:fixed;right:max(16px,env(safe-area-inset-right));bottom:calc(92px + env(safe-area-inset-bottom));z-index:1003;display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none}
  #om-dock *{pointer-events:auto}
  #om-dock .om-pop{max-height:calc(100dvh - 330px);overflow:auto;overscroll-behavior:contain}
  body:has(.reader-panel-backdrop) #om-dock{display:none}`;
  document.head.appendChild(style);
  let dock = null;
  const el = () => {
    if (!dock) { dock = document.createElement('div'); dock.id = 'om-dock'; document.body.appendChild(dock); }
    return dock;
  };
  window.omDock = {
    // order: 0 = pop-ups (top), then buttons from top to bottom.
    add(node, order) { if (order != null) node.style.order = String(order); el().appendChild(node); },
    // Tell the other add-ons a pop-up opened so they close theirs.
    opened(id) { window.dispatchEvent(new CustomEvent('om-popover', { detail: id })); },
    onOther(id, close) { window.addEventListener('om-popover', e => { if (e.detail !== id) close(); }); },
  };
})();
