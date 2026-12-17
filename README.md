# Sekai

Your world of stories in one place: manga, manhwa, manhua, light novels and books, plus anime, YouTube, games and music stats. A Windows app that runs in the browser.

Sekai is a personal build of [OmniReader](https://github.com/TheProPizza/OmniReader) v3.0.8 by TheProPizza, used under the MIT licence (see [LICENSE](LICENSE)). It was called Jacks-Omnireader until December 2026.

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
| Search | Searching a title lists the series itself first, then its other editions, then spin-offs. Unrelated results are dropped when there are plenty of real matches. |
| Anime tab | Browse and search anime (AniList data), see where each show streams officially with your services first, play free full episodes from official YouTube channels, and track episodes. Syncs with your AniList anime list when AniList is connected. |
| Stats tab | Reading time, chapters, streaks, top series, when you read, and anime watched. Shows your lifetime AniList numbers when connected. |
| Updates | Checks your library for new chapters every 3 hours. Updates tab with an unread badge, optional desktop alerts, and a New chapters row on Home. |
| AniList | One connection shared by every device. Series link to AniList automatically, and reading updates your chapter count (never lowering it). Home shows a Continue from AniList row for manga you're reading on AniList but haven't opened here. |
| My library | Follows your AniList manga list: series you add on AniList appear here, and statuses sync both ways. |
| Goals and backups | Reading goals on the Stats tab. Daily backups of your library database, optionally copied to a second folder such as OneDrive. |
| YouTube tab | Latest uploads from channels you follow, plus theories, lore, reviews, openings and trailers for the shows on your AniList. |
| Home and sidebar | Home shows manga and anime together, with separate Manga and Anime tabs. Reorder or hide sidebar items with Edit sidebar. |
| Libraries | My library (manga and anime together), My books (OmniReader's library) and My shows (anime). |
| Games | Steam games, playtime and achievements, using your own Steam Web API key. |
| Ultrawide screens | From 2300px wide, pages use the full width and cover grids fit as many normal-sized cards as the row allows. |
| Updates | Upstream application update checks and installs are disabled, and the Settings panel for them is removed. Comic-source and LNReader plugin updates still run. |

See [CHANGELOG.md](CHANGELOG.md) for details, or the commit history for the exact edits.

## Running it

1. Put this folder somewhere permanent on a Windows 10/11 PC.
2. Open **Sekai.vbs**. It starts Sekai, opens it, and adds a Sekai icon to the system tray (next to the clock). The first launch downloads its Node.js runtime, packages and reading engines, so keep your internet connection on. It also adds **Sekai** shortcuts to the Start menu and desktop.
3. Right-click the tray icon for **Open**, **Restart**, **Stop**, **Start with Windows** and **Exit**. Double-click it to open Sekai. The icon is coloured while Sekai is running and grey while it's stopped.
4. Optional: in Chrome or Edge, use **Install Sekai** (menu or address bar) to give it its own app window.

Use the tray icon to stop or restart Sekai.

### On an always-on server (use it with your PC off)

Sekai can run on a small server instead of your PC, for example Oracle Cloud's free Ampere A1 VM, and you open it on your phone through Tailscale with a password.

1. Create the server (Ubuntu 24.04, Ampere A1 shape) and connect to it with SSH (Oracle's Cloud Shell works from a browser).
2. Run: `curl -fsSL https://raw.githubusercontent.com/finlaygk189/Sekai/main/deploy/install.sh | bash`. It installs everything, asks you to choose a Sekai password, and connects the server to your Tailscale account.
3. On your PC: **Settings → Move to a server → Save my Sekai for a server**. On the server's Sekai (open the address the installer printed): **Settings → This server → Import from your PC**.
4. Install Tailscale on your phone, sign in with the same account, and open the server's address.

The server updates itself from GitHub every night. Change the password with `cd /opt/sekai/app && DATA_DIR=/opt/sekai/data npm run password`. Discord status needs a computer with Discord open to pass it on: double-click **Sekai Discord.vbs** in the Sekai folder on your PC or laptop (a small tray app, no need to run Sekai) and paste the bridge link from the server's Settings → Discord. Everything else works on the server.

### Sources behind Cloudflare (server)

If a source fails on the server with Cloudflare errors, install FlareSolverr once; the comic engine uses it automatically:

```
sudo bash /opt/sekai/deploy/flaresolverr.sh
```

Some sites (MangaFire, for example) ban server addresses outright, which FlareSolverr can't fix. For those, turn on **Settings → Blocked sources → Use my PC's internet for manga sources** on the server. Whenever your PC is on with Sekai and Tailscale running and the Discord bridge link pasted, the server's comic engine connects to sources through your PC (a SOCKS5 relay that listens only on your Tailscale address, needs a password derived from the bridge key, and only passes web traffic to public sites). When the PC goes off, the server switches back to connecting directly. Allow Sekai through Windows Firewall if asked.

### Japanese text in manga (optional)

To look up words in manga pages, install text reading on the server once (about 10 minutes and 3 GB; friends' copies use it too):

```
sudo bash /opt/sekai/deploy/ocr.sh
```

### Friends on your server

Each friend gets their own Sekai on your server, with a separate library, password and connections. On the server:

```
sudo bash /opt/sekai/deploy/friend.sh add alex    # then: sudo sekai-friend list / password alex / remove alex
```

It prints their link (`https://sekai.<tailnet>.ts.net:8443`). Share the `sekai` machine with them in the Tailscale admin (Machines → ⋯ → Share); they install Tailscale, accept, open the link and sign in. "Update now" in your Sekai updates their copies too. Each copy uses about 1 GB of memory.

### On a Mac

Sekai's server also runs on macOS, without the tray icon.

1. Install **Node.js 24 or newer** from [nodejs.org](https://nodejs.org). For manga sources, also install **Java** from [adoptium.net](https://adoptium.net) (novels and everything else work without it).
2. Put the Sekai folder somewhere permanent, such as Documents.
3. Double-click **Sekai.command**. The first time, macOS may say it's from an unidentified developer: right-click it, choose **Open**, then **Open** again. The first launch installs what Sekai needs, then opens it in your browser.
4. Keep the Terminal window open while you use Sekai. Close it to stop Sekai.

Your library, progress, downloads and keys live in `data/`, which git ignores. Never commit it.

## Connecting AniList

1. In Sekai go to **Settings → AniList** and follow the one-time setup: create an app in AniList's developer settings, using the redirect URL shown, and paste its Client ID.
2. Press **Connect** and approve on AniList.

Connect once, on the PC. The connection is shared by your phone and laptop through Phone Access. The sign-in stays on your PC: Sekai's server talks to AniList for you.

## Notes

- `app/dist` holds the built web app. The upstream React source isn't published, so front-end changes are edits to the built bundle (`app/dist/assets/index-*.js` and `.css`) plus standalone add-on scripts in `app/dist` (`autoscroll.js`, `panels.js`, `music.js`, `jacks-nav.js`, `anime.js`, `stats.js` and others). Add-on pages live at `/#/anime` and `/#/stats`.
- After changing files in `app/dist`, reload the page with **Ctrl + F5**. When you edit the main bundle, rename it (and the two chunks that import it) to the next `-jacksNN.js` suffix, and update `index.html` and `sw.js`, so browsers don't keep the old copy for an hour. After changing anything in `app/server`, restart OmniReader.

## Credits and licence

OmniReader is by TheProPizza, released under the MIT licence (see [LICENSE](LICENSE)). Third-party components keep their own licences (`app/compat`, `app/dist/pdf-assets`, `app/server/novel-runtime/THIRD-PARTY-NOTICES.txt`).
