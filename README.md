# Jacks-Omnireader

A personal build of [OmniReader](https://github.com/TheProPizza/OmniReader) v3.0.8, a Windows app for reading manga, manhwa, manhua, light novels and books in the browser.

This copy has its own fixes and features and **does not receive upstream updates**. An upstream update would replace these files and undo the changes, so the built-in updater is switched off.

## Changes from OmniReader 3.0.8

| Area | Change |
| --- | --- |
| Light-novel sources | Adds the `@libs/pluginError` library that newer LNReader sources (such as Novel Phoenix) need, which fixes the "unsupported LNReader library" setup error. |
| Reader zoom | Zoom goes up to 800% (Ctrl + scroll or the Zoom slider). |
| Panning | Zoomed pages grow out to both sides, so drag-to-pan reaches both edges. Double-page spreads grow outwards. |
| Autoscroll | A ▶ Autoscroll button in the reader, with adjustable speed and rebindable keys (defaults: **S** start/stop, **]** faster, **[** slower). |
| Panel view | A ▣ Panels button (or **P**) that steps through the comic one panel at a time, zoomed to fit, like Marvel Unlimited. |
| Free panning | Drag sideways past the edge of the page. Double-click to re-centre. |
| Soundtrack | A ♪ Music button that plays a series' soundtrack through your Spotify app and follows the mood of the pages, using a free AI model that runs on your PC. |
| Ultrawide screens | From 2300px wide, pages use the full width and cover grids fit as many normal-sized cards as the row allows. |
| Updates | Upstream application update checks and installs are disabled, and the Settings panel for them is removed. Comic-source and LNReader plugin updates still run. |

See [CHANGELOG.md](CHANGELOG.md) for details, or the commit history for the exact edits.

## Running it

1. Put this folder somewhere permanent on a Windows 10/11 PC.
2. Open **OmniReader.vbs**. It starts OmniReader, opens it, and adds an OmniReader icon to the system tray (next to the clock). The first launch downloads its Node.js runtime, packages and reading engines, so keep your internet connection on. It also adds **OmniReader** shortcuts to the Start menu and desktop.
3. Right-click the tray icon for **Open**, **Restart**, **Stop**, **Start with Windows** and **Exit**. Double-click it to open OmniReader. The icon is coloured while OmniReader is running and grey while it's stopped.
4. Optional: in Chrome or Edge, use **Install OmniReader** (menu or address bar) to give it its own app window.

The original **Start OmniReader.vbs** and **Stop OmniReader.vbs** still work.

Your library, progress, downloads and keys live in `data/`, which git ignores. Never commit it.

## Notes

- `app/dist` holds the built web app. The upstream React source isn't published, so front-end changes are edits to the built bundle (`app/dist/assets/index-*.js` and `.css`) plus the standalone `app/dist/autoscroll.js`.
- After changing files in `app/dist`, reload the page with **Ctrl + F5**. After changing anything in `app/server`, restart OmniReader.

## Credits and licence

OmniReader is by TheProPizza, released under the MIT licence (see [LICENSE](LICENSE)). Third-party components keep their own licences (`app/compat`, `app/dist/pdf-assets`, `app/server/novel-runtime/THIRD-PARTY-NOTICES.txt`).
