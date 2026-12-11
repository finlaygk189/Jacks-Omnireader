# Changelog

Changes in Jacks-Omnireader, newest first. The base is OmniReader 3.0.8.

## 2026-12-11 (later)

### Panel-by-panel reading
- New ▣ Panels button in the comic reader (or press P), like Marvel Unlimited's Smart Panels.
- Finds panels from the gutters between them and shows one at a time, zoomed to fit the screen, with the rest of the page hidden.
- Follows the reading direction (right-to-left for manga) and moves on to the next page automatically.
- Controls: → / Space / D / click right / scroll down for next; ← / A / click left / scroll up for previous; swipe on touch screens; Esc or P to close, which returns you to that page.

### Free panning
- Mouse-dragging sideways in the comic reader can now go past the edge of the page, up to three-quarters of a screen width either way, even when the page isn't zoomed.
- Double-click the page to re-centre it.

## 2026-12-11

### Ultrawide support
- Main content uses the full screen width from 2300px up, instead of stopping at 1900px.
- Book and discovery grids fill rows with ~200px cards instead of a fixed 6–8 columns. Home shelves load enough titles to fill the wider rows (up to 24 columns).
- Reader zoom limit raised from 400% to 800%, so fit-height pages can be zoomed well past the width of a 3440×1440 screen.

### Updates turned off
- OmniReader no longer checks TheProPizza/OmniReader releases and won't install them.
- The "Application updates" panel has been removed from Settings.
- Comic-source and LNReader plugin updates are unchanged.

### Autoscroll
- New ▶ Autoscroll control in the reader, with a speed readout.
- Settings for speed (10–600 px/s from the slider, up to 1,500 using the keys), step size and key bindings.
- Default keys: S start/stop, ] faster, [ slower.
- Scrolling or dragging by hand pauses it briefly.
- Settings are saved per device.

### Zoom and panning
- Zoom limit raised from 200% to 400% (now 800%, see above).
- Zoomed pages are positioned so you can drag to both edges.

### Fixes
- Added `@libs/pluginError` to the light-novel plugin runtime, which fixes the Novel Phoenix setup error.
