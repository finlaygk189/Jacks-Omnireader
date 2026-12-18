# Changelog

Changes in Sekai (formerly Jacks-Omnireader), newest first. The base is OmniReader 3.0.8 by TheProPizza.

## 2026-12-18
- **Yotei sees your downtime:** Yotei (my week planner on the same server) can now show how much of each week went on reading, anime and Steam games. It reads a private summary from Sekai with a key Sekai keeps in `data/yotei-token`, which nothing else can use.
- **Hub button:** a Hub item at the bottom of the sidebar (and in More on iPhone) goes back to the hub start page on the server, where Yotei and Sekai sit side by side. It only appears on my own copy (opened at its Tailscale name), not friends' copies or the PC.

## 2026-12-17
- **Each series shows once:** Japanese versions of a series you also have in English (the linked one, earlier picks, and ones the reader fell back to for a chapter) keep their progress but no longer appear as extra cards in your library and on the home page.
- **Smoother song changes on iPhone:** iOS doesn't let pages change a player's volume, so instead of fading, the next song now loads during the last second or so of the current one, which is nearly always silent, so the pause between songs is much shorter.
- **Soundtrack crossfades (YouTube):** changing song or mood no longer leaves a second of silence while YouTube loads. The next song starts quietly on a second player and the two crossfade over a few seconds; songs also start fading into the next one a few seconds before they end, which skips the quiet tail most uploads have. Skip buttons crossfade quickly. On iPhone and iPad, where a player can only start sound after a tap, it keeps the single player with fades.
- **Sekai Discord:** a small tray app that shows what you read and watch on your server as your Discord status, without running the whole of Sekai. Double-click `Sekai Discord.vbs` in the Sekai folder, paste the bridge link, and it starts with Windows from then on. It steps aside when the full Sekai is running on the same computer. Needs no Node, just Windows PowerShell.
- **Discord without spoilers:** new-chapter alerts in your channel put chapter names behind spoiler bars (tap to reveal), and the alert's heading only says the series and chapter number. Your profile status can't hide text, so it now shows "Chapter 172" or "Episode 5" without the chapter's name.
- **Panels for manhwa and webtoons:** ▣ Panels now treats a long-strip chapter as one tall picture, so a panel that runs over the edge of a slice is shown whole instead of in two pieces. Speech bubbles, sound effects and specks of white space floating between panels join the nearest panel instead of being shown on their own, and very tall panels are shown wider and stepped through in screen-sized parts. Swiping up or down works as well as left and right. Printed manga pages also fold stray words in the gutters into a panel.
- **Fix: long-strip pages of different sizes didn't line up.** Webtoon chapters are often cut into slices of different heights, and with "Fit to height" or "Original resolution" each slice got its own width. In the vertical reader every page now gets the same width (the chapter's typical one).
- **Fix: blank covers for Japanese and raw sources.** Some sites (Rawkuma, KLManga, Shonen Jump+) refuse to hand over cover images. When that happens Sekai now shows the cover from the series' other-language version, or failing that its AniList cover.
- **Fix: 文 and English | 日本語 covered the music player.** While something is playing, they now sit just above the now-playing card instead of on top of it, and drop back down when it closes.
- **Blocked sources through your PC:** sites that ban the server's address (MangaFire) can now be read through your PC's home internet. Turn on Settings → Blocked sources on the server; whenever the PC is on with Sekai, Tailscale and the bridge, the comic engine goes through a relay on the PC, and switches back to direct when the PC is off. The relay only listens on Tailscale, needs a key-derived password and only carries web traffic to public sites.
- **Tap a bubble:** after 文, just tap inside a speech bubble and Sekai finds its edges (drawing a box still works for text over artwork). Buttons like 文 and the language switch now work while a word pop-up is open.
- **Romaji, sentences and translation:** word pop-ups show the romaji under the reading, and the whole sentence (or speech bubble) with furigana on every word, its romaji and an English translation: DeepL if you add a free API key in Settings → Japanese & Anki, otherwise offline Argos Translate installed with text reading (`ocr.sh`). Readings come from kuromoji (new dependency).
- **Kanji details:** tap a kanji under a word for its meanings, on and kun readings, stroke count, JLPT level and school grade (KANJIDIC2; tap Update dictionary to add it). Cards get a line per kanji too.
- **Already in Anki:** words you've made cards for, or that are in your Sekai deck (the PC sends the list with your Anki numbers), show "✓ in Anki".
- **Japanese fixes from a review:** the word pop-up no longer closes when you scroll inside it; the reader's 日本語 switch comes back when you return to a chapter you've already opened; the switch finds your place in many-language sources (it read the English chapter list for a Japanese chapter); a dictionary that has just finished downloading works straight away instead of up to a minute later; Japanese sources you've turned off aren't searched; Escape no longer leaves stray listeners behind after reading a bubble.
- **Fix: 文 button, language switch and word pop-ups hidden in the reader.** The reader sits on top of the page (layer 1000) and these were drawn underneath it; they're now above it.
- **日本語 in the reader looks further:** if the linked Japanese version doesn't have that chapter (a raw site that starts at chapter 171, say), the switch tries your other Japanese sources for it before giving up.
- **Fix: "Too many requests" on the server.** When a chapter's pages fail, the reader searches your other sources for the same chapter, which takes a lot of requests and could hit the limit of 300 a minute. In server mode (one signed-in person per copy) the limit is now 3000 a minute; a PC shared on Wi-Fi keeps 300.
- **Pick a different Japanese version:** a ⋯ button beside English | 日本語 on a series page lists the other Japanese versions to switch to. The automatic pick now prefers Japanese-only sources (Shonen Jump+, Rawkuma) over many-language ones like MangaFire, and skips many-language sources you've turned off.
- **Fix: "Too many requests" while reading.** The reader's English ⇄ 日本語 switch could ask the server for the same thing over and over (whenever the page changed, when the chapter address had a ":" in it), using up the request limit. It now asks once per chapter.
- The 文 button now always shows in manga chapters (while tap-to-look-up is on) and says what's missing if the dictionary or text reading isn't set up yet, instead of staying hidden.
- **Cloudflare on a server:** sources behind Cloudflare checks failed on the server ("Cloudflare bypass currently disabled"), because the comic engine has no browser there. `sudo bash /opt/sekai/deploy/flaresolverr.sh` installs FlareSolverr, and the comic engine now uses it whenever it's running.

## 2026-12-15
- **English ⇄ 日本語:** a language switch on each series page and in the reader. Sekai finds the same series on a Japanese source (searching by its Japanese title from AniList), asks you to pick if it isn't sure, and remembers the pair. In the reader it opens the same chapter in the other language at about the same point, so you can peek at the English and flip back. Both versions share the AniList link.
- **Text in manga:** in a chapter, tap 文 and draw a box round a speech bubble. The server reads the Japanese (manga-ocr, installed once with `sudo bash /opt/sekai/deploy/ocr.sh`) and you tap where a word starts to look it up and add it to Anki.
- **Stats → Japanese:** Anki reviews per day, streak, deck size, mature and due cards (read from Anki desktop by the PC's Sekai and passed to the server through the bridge), plus words looked up, manga scans and cards made in Sekai.
- **Japanese & Anki:** Settings → Japanese & Anki downloads the JMdict dictionary (EDRDG, CC BY-SA 4.0, via jmdict-simplified). Tap a Japanese word in a novel or book to see its reading, meanings and how it was conjugated (食べなかった ← negative + past). **+ Anki** makes a card with the word, its sentence, reading, meanings and the book: on iPhone it opens in AnkiMobile; elsewhere it's added to Anki desktop on your PC through AnkiConnect, straight away on the PC or collected from your server through the bridge link. Deck, note type, fields and tags are settings.

## 2026-12-14
- **Phone bottom bar:** Home, Discover, Anime, Library and **More**. More opens a sheet with Updates, Stats, Games, YouTube, Friends, My library, This week, Offline, Sources and Settings (with the Updates count on the More button). Stats and Games weren't reachable on a phone before.
- **Calendar suggestions:** Updates → This week also shows up to 10 airing shows that aren't on your list (purple "For you" cards), picked from the genres you watch and rate highly, weighted by popularity. Untick "Suggestions for you" to hide them.
- **Discord "Watching" only when Stremio opens:** tapping the Stremio button only sets your status if Stremio actually opens (the page loses focus), not when the link goes nowhere.
- **Reading on a phone:** pages fit the screen width again. The comic zoom and "original size" settings are shared by all your devices, so a zoom set on a big monitor made pages wider than a phone; phones now cap it at fit-to-width. Finger scrolling in the vertical reader only moves up and down (no sideways wobble).
- **Anime pages on a phone:** Your progress and Where to watch come first, above Free on YouTube and About.
- **Stremio on iPhone/iPad:** the watch button opens Stremio Web there, because iPhone has no Stremio app for the link to open (Safari said "address is invalid"). Links open in Safari, so it also says what to search for if you use Stremio Web from your home screen.
- **Discord status from a server:** the server's Settings → Discord gives a private bridge link. Paste it into the Sekai on your PC and, whenever the PC is on with Discord open, it shows what you're reading or watching on the server (from any device) on your profile.
- **Friends on your server:** `sudo sekai-friend add <name>` gives a friend their own Sekai on your server (own library, password and connections) at their own address on your tailnet; `list`, `password` and `remove` too. Update now and the nightly update restart their copies onto the new version.
- **Update now (server):** Settings → This server → Updates shows the version, checks GitHub for updates, lists what's new and installs it with one tap. The nightly 04:20 update still runs.
- **Moving to a server keeps your manga working:** the export pauses the comic engine for a few seconds so its database (which your saved manga point at) comes across, and skips files Windows keeps locked instead of failing.

## 2026-12-13
- **Sekai Wrapped:** your year from AniList (chapters, episodes, hours, top reads and watches, genres, month by month), plus Spotify's past year, Steam and Trakt totals. Save it as an image. In Stats → Wrapped.
- **Up next on Home:** new chapters, the next episode of what you're watching and new videos from your YouTube channels, in one row. It replaces the separate New chapters and Continue watching rows.
- **Friends:** AniList and Steam tabs. AniList: people you follow, their recent activity and what's on your list too. Steam: who's online or in a game, what friends played in the last two weeks and games you both play. In the sidebar.
- **Ctrl+K quick search:** pages, books, shows, games, channels and films from anywhere, plus search Discover or Anime.
- **Films & TV (Trakt):** non-anime shows and films from Trakt, which Stremio can log to. In My library → Films & TV, and a Films & TV tab in Stats.
- **Mac:** Sekai.command starts Sekai on macOS (see README).
- **Renamed to Sekai.** New name in the sidebar logo, page titles, installed app, tray icon, notifications and Discord. Start menu, desktop and Start with Windows shortcuts are swapped for Sekai ones on the next tray launch; `OmniReader.vbs` still works. Your library and settings are unchanged.
- The logo reads **Sekai.** with a capital S.
- Tidied the folder: `OmniReader.vbs`, `Start/Stop OmniReader.vbs` and old bundle files are gone (the tray moves leftovers to the Recycle Bin once). Use **Sekai.vbs** and the tray icon.
- Shortcuts follow the folder: if the Sekai folder is moved or renamed, the tray repoints the Start menu, desktop and Start with Windows shortcuts the next time it starts.

## 2026-12-11 (night)

### Tray icon
- New **OmniReader.vbs** launcher: starts OmniReader, opens it, and adds a tray icon (coloured while running, grey while stopped) with Open, Restart, Stop, Start with Windows and Exit.
- Start with Windows starts OmniReader quietly in the background without opening a browser window.
- Adds OmniReader shortcuts to the Start menu and desktop on first run.

### Music fixes and controls
- **YouTube skipping fixed:** OmniReader now sends YouTube the page address that embedded players need, so far fewer videos are skipped. Videos that failed before now play.
- **Media controls:** previous, play/pause and next buttons plus a volume slider under the mini player in the bottom-left corner. They work with YouTube and Spotify.
- **More variety:** each mood plays through at least six different tracks (borrowing from similar moods if needed) and puts recently heard tracks last, so you don't hear the same song on repeat.
- **Spotify without a soundtrack album:** it collects matching songs from Spotify and plays them one by one.

## 2026-12-11 (evening)

### YouTube, now playing and album details
- The soundtrack can come from **Spotify or YouTube**; switch in the Music panel. YouTube needs no account and plays in a small player in the bottom-left corner (YouTube may show ads).
- A **now-playing card** in the bottom-left corner shows the track, the artist and the album or playlist it's from, linked to it. The bottom of the Music panel shows the same, with a link to the album.
- When it can't find a soundtrack automatically, it lists the closest matches and their scores so you can choose one.
- **Find soundtrack automatically** re-runs the search even if you've already chosen one.

### Tidier reader buttons and automatic soundtracks
- Autoscroll, Panels and Music sit in one stack in the bottom-right corner. Pop-ups open above the buttons instead of covering them, only one is open at a time, and the stack hides while the chapter list or reader settings are open.
- Soundtracks are found automatically: OmniReader searches Spotify for the series' official soundtrack under its English and Japanese titles and skips covers, piano and lo-fi versions. You can turn this off or pick a different album in the Music panel.

### Soundtrack while reading
- New ♪ Music button in the comic reader that plays a series' soundtrack through your own Spotify app (Premium needed, nothing else to pay for).
- Pick the soundtrack from a Spotify search or paste an album/playlist link. Tracks are sorted into calm, comedy, romantic, tense and sad by their names, and you can change any of them.
- Auto mode: a small image AI runs on your PC and judges the mood of the page you're on (or the panel, in panel view), and the music fades over to match. It changes at most every 40 seconds and goes by the last few pages, so it won't flip back and forth on every page. The model (about 150 MB) downloads once into `data/models`.
- Mood buttons let you choose the mood yourself; **Back to auto** hands control back.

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

## Search ranking
- Searching a title now lists the series itself first, then other editions of it (colour, official, fan, raw), then spin-offs and side stories.
- When there are plenty of real matches, results that don't match the name at all are dropped.
- Among equal matches, results with a cover, carried by more sources, and with more chapters come first.

## Anime tab
- New **Anime** tab in the sidebar, plus a Manga & novels / Anime switch on the home page.
- Shelves for this season, trending, all-time popular, top rated and next season. Live search, and My list by status.
- Each show page has your progress (status, episode count, "Mark episode N watched") and the next episode's air time. Lowering the count or removing a show the same day takes that watch time back off.
- **Where to watch**: official services from AniList, with the ones you tick under "My streaming services" (default Netflix and YouTube) listed first.
- **Free on YouTube**: full episodes and playlists from official channels (Muse Asia, Ani-One, Crunchyroll, TMS, Toei and others). They play on the page, and finishing an episode marks it watched. Uploads can be region-locked.
- Also on each show page: the Crunchyroll episode list with ✓ to mark episodes watched, the trailer, related anime, recommendations, and the source manga, which opens in OmniReader.
- With AniList connected, your AniList anime list is brought in (the newer change wins) and every change is saved back to AniList. The token never leaves the server.

## Stats tab
- New **Stats** tab: time read today, over the last 7 days, this month and all time; chapters; finished chapters; series; current and best streak; and anime episodes and hours watched.
- Charts: the last 30 days (time, chapters or episodes), a year heatmap, when in the day you read, and what formats you read.
- Lists of your top series and top anime.
- Reading time counts while a chapter is open, the window is visible and you've been active in the last 3 minutes. Autoscroll counts as active.
- Chapter counts come from the existing reading history, so they go back to the start. Time before tracking began is estimated and labelled as an estimate.
- With AniList connected, it also shows your lifetime AniList stats and top genres.

## Updates, AniList and backups
- **Updates:** every 3 hours, each series in your library is checked for new chapters. New ones go on the Updates tab (with a badge) and a New chapters row on Home. Desktop alerts are optional. The first check of a series just records what's already out.
- **AniList, shared:** the connection now belongs to your profile instead of one browser, so reading on your phone or laptop also syncs.
- **AniList, automatic:** unlinked series link themselves when exactly one AniList entry matches the title. Sync is on by default for new connections, and it never lowers your AniList count.
- **Continue from AniList:** a Home row for manga you're reading on AniList that OmniReader doesn't have yet. Opening one links it to that exact AniList entry.
- **Anime hand-off:** a finished show's page offers its source manga. First TV seasons also get a rough guide to where the season ends.
- **Music:** the mini player shows the Spotify song (album art, title, artist) when Spotify is playing, and the YouTube video when YouTube is.
- **Goals:** minutes a day, chapters a week or month, and episodes a week, with progress bars on Stats.
- **Backups:** the library database is backed up daily into data/backups (the newest 14 are kept), optionally also to a folder such as OneDrive. Find this at the bottom of Stats.

## My library and AniList
- My library follows your AniList manga list. Series you're reading, planning or have finished on AniList are added when a source has an exact title match, with the right status and AniList link. Status changes sync both ways, and the newer change wins.
- Series that couldn't be matched are listed under "Not in your library yet" on the My library page. Open one to pick a source, or press ✕ to never add it. A series you remove from your library isn't added back.
- The sync runs a few minutes after start and every 6 hours. There's also a "Sync now" button on the My library page.
- Manga, manhwa or novel is taken from AniList when the source doesn't say.

## Design and features round
- **Home:** a large Continue reading banner, using AniList banner art when the series is linked.
- **Title pages:** AniList banner, your AniList status, and "Continue at chapter N" when AniList is ahead of OmniReader.
- **New chapters:** "N new" badges on covers, and a "New chapters first" button in My library.
- **End of chapter:** an 8-second auto-next countdown (Cancel, or turn it off), or, on the latest chapter, when the next one is expected.
- **Accent colour:** a picker under the themes in Settings, saved per device.
- **Phone:** Updates in the bottom bar, and bigger reader and music controls on touch screens. Sources is hidden from the phone bar; it's still reachable from Discover.
- **Calendar tab:** AniList airing times for anime, and estimated release days for manga from each series' usual gap between chapters.
- **Discover:** "Because you read X" shelves from AniList recommendations.
- **Search:** the best AniList matches, with a "+ Plan to read" button that also adds the series to My library.
- **Auto-download:** keeps the next 1 to 10 chapters of everything you're reading saved on the device, and clears finished ones. Turn it on per device under Offline downloads. It needs HTTPS or the PC itself.
- **Fix:** offline downloads failed for comic and novel sources ("Only protected OmniReader content can be downloaded"). This affected the app's own Download button too.
- **Fix:** the patched app file is now named *-jacks02.js, so phones and browsers pick up changes straight away instead of after an hour.

## Home, Manga, sidebar and YouTube
- **Home** is now everything together: your manga rows plus anime Continue watching and Airing in the next 24 hours. The switch at the top goes between Everything, Manga & novels and Anime.
- **Manga** tab: the manga-only Home.
- **Edit sidebar** (under the sidebar items): reorder with ▲▼ and hide items with ●. Saved per device.
- **YouTube** tab, built from what you watch (YouTube doesn't let other apps read your personal recommendations):
  - Your channels (GrandLineReview to start with; add any by name or @handle), with their latest uploads.
  - Theories, lore and reviews for each show you're watching or have just finished.
  - Openings and endings from shows you're watching, and trailers for your Plan to watch.
  - Videos play in YouTube's own player with your sign-in, so Premium and your history apply.

## Libraries and games
- **My library:** manga, novels and anime together, with one set of statuses across both: in progress, plan to, completed, on hold and dropped. Each status shows its count. Filter by Everything, Manga & novels or Anime, filter by title, and sort.
- **My books:** OmniReader's own library, which keeps its collections, favourites and sources.
- **My shows:** anime only, with the same statuses.
- **Games:** Steam profile, Steam level, recently played, and all your games by last played, hours or name. Each game has its achievements with unlock dates and how rare each one is. It uses Steam's official Web API with your own free key, which stays on the PC. Your profile's Game details must be public. PlayStation has no public API, so it isn't connected.

## Discord and consistency
- **Discord status:** your profile shows what you're reading or watching (title, chapter or episode, AniList cover, a View on AniList button), through the Discord app on the PC. Titles can be hidden. Set it up in Settings → Discord.
- **Discord alerts:** new chapters and new episodes are posted to a channel through a webhook.
- **My library and My shows** use the same layout as My books: heading, summary cards, AniList sync bar, status tabs with counts, toolbar and cover grid.
- **Every add-on page** now uses the app's own margins and page heading, so all pages line up.
- **Tidier sidebar:** Home, Discover, Anime, YouTube, My library, Updates, Stats, Games, then More (Sources, Import a book, Offline downloads). My library switches between Everything, Books and Shows; Updates between New chapters and This week. Anime's My list opens My shows. Stats has a Gaming section.
- **Spotify stats:** Stats shows your top artists, tracks and genres (4 weeks, 6 months or all time) and what you've played recently. Reconnect Spotify once to allow it.
- **Stats redesign:** Overview, Reading, Anime, Gaming and Music tabs with even, colour-coded tiles and matching cards. Backups moved to Settings.
- **Discord + Stremio:** opening a show in Stremio sets your Discord status to Watching it for about an episode's length.
- **Back and forward buttons** next to the logo in the installed app window (it has no browser toolbar). Alt + ← / → and the mouse's side buttons work too.
- **Discover:** "Because you read" shelves fill the full width (up to 20 picks each) and their Plan to read buttons line up.
- **YouTube miniplayer:** choose Pop-up or Miniplayer at the top of the YouTube page. The miniplayer sits in a corner, keeps playing as you move around Sekai, can be dragged, resized (3 sizes) or enlarged, and remembers where you put it. The pop-up has a Miniplayer button too.
- **Covers per row:** Settings has a slider (Automatic, or 4–20) for how many covers sit in a row on Anime, My library, My books, My shows, search and browse pages. Home and Discover shelves keep their own layout.
- **Friends order and Steam playtime:** Edit order on the Friends page (AniList and Steam separately, saved in Sekai); Steam friend cards show total hours where their game details are public.
- **Phone Access over Tailscale:** Sekai also listens on your Tailscale address, so your phone can connect when the home network blocks it, and away from home. Settings → Phone Access shows a Tailscale QR code.
- **Friends:** drag cards to reorder in Edit order (mouse or touch). Click a Steam friend to see their top games, last two weeks, totals and games you both play.
- **Server mode:** run Sekai on an always-on server (e.g. Oracle Cloud free tier) so your PC can stay off. Password sign-in, private https address through Tailscale, nightly updates from GitHub. Settings → Move to a server saves everything into one file; the server's Settings → Import from your PC loads it. Install with `deploy/install.sh` (see README).
