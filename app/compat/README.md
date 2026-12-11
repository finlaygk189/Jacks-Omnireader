# Embedded browser compatibility

`comic-webview.jar` supplies Android browser operations missing from the pinned
Suwayomi **v2.4.2366** provider. The original throws `RuntimeException: Stub!`;
current Comix details/chapter requests exercise these methods and fail with HTTP 500.

The managed engine loads this small classpath overlay before its original,
unmodified checksummed server JAR. OmniReader verifies the overlay's SHA-256
before launch. Configured external engines retain their own browser implementation.
Account, chapter identities, installed extensions and browser files are unchanged.

The helper awaits two animation frames through Chromium's internal DevTools
API, then posts completion with the original request ID on the Android handler.
A failed or timed-out evaluation never reports successful completion. Display
metrics use CSS-pixel scale with desktop screen dimensions. Single-pointer input
is delivered as native Chromium mouse input. Android offscreen presentations map
to the existing CEF renderer: no duplicate Android pixel buffers are produced.
The presentation parent lifecycle removes listeners and stops the extension's
drain thread when its WebView is destroyed. This is a narrow desktop browser
adapter; Android image capture and the whole Android SDK are not implemented.
The JavaScript bridge returns Android-compatible JSON callback text for arrays,
objects, strings, primitives, null, undefined and exceptions. The pinned provider
previously sent raw values into a string-only router, silently losing callbacks
and logging `Invalid request received` for valid array/object results.
No visible
browser/control panel is opened. TLS, site verification, content access and
extension settings are unchanged.

## Source and rebuild

- Original provider: [Suwayomi AndroidCompat](https://github.com/Suwayomi/Suwayomi-Server/blob/v2.4.2366/AndroidCompat/src/main/java/xyz/nulldev/androidcompat/webkit/KcefWebViewProvider.kt).
- Complete modified provider: `source/KcefWebViewProvider.kt`.
- Helper: `src/omnireader/compat/VisualStateBridge.java`.
- JavaScript result adapter: `src/omnireader/compat/JavascriptBridge.java`.
- Display/input/lifecycle helpers: `src/omnireader/compat/` and `src/android/os/HandlerThread.java`.
- Deterministic replacements: `build/PatchWebView.java` and `build/PatchOffscreen.java`.
- Original Android SDK portions retain [Apache-2.0](LICENSE-APACHE-2.0); see [NOTICE](NOTICE).
- Suwayomi modifications/new helpers are distributed under [MPL-2.0](LICENSE-MPL-2.0).
  The builder is the exact source of the bytecode changes; corresponding upstream
  Kotlin/Java files are supplied in `source/`.

Use Java 21+, the official pinned engine JAR at `work/suwayomi-server.jar`, and
[Eclipse ECJ 3.42.0](https://repo.maven.apache.org/maven2/org/eclipse/jdt/ecj/3.42.0/ecj-3.42.0.jar)
at `work/ecj.jar`. Run `node scripts/build-comic-compat.mjs` from the repository
root. Both input checksums are verified. `OMNI_RUNTIME_JAR`, `OMNI_ECJ_JAR` and
`OMNIREADER_JAVA` can override local paths. No compiler/download is needed by users.
Rebuilding must reproduce the hash exported by `server/comic-runtime.ts`.

## Browser regression

`build/VisualStateCheck.java` runs the real embedded browser, loads local HTML,
changes DOM state and checks asynchronous completion plus the original callback
ID, display metrics, native pointer dispatch and offscreen host/thread cleanup.
Compile it against the pinned engine with ECJ, into a separate class directory.
Run it with Java 21+, a display, `-Djava.awt.headless=false`, a disposable Suwayomi
root configured for port 4791 and `server.kcefEnabled=true`, and classpath
`<test classes>:compat/comic-webview.jar:<server.jar>` (`;` on Windows).
It downloads the engine's browser on first use. Never use an existing account's
native state for this check. The process exits after the assertion.

Removing only `compat/comic-webview.jar` from that classpath must reproduce a
`Stub!` failure. The initial callback-only check reproduced the exact reported
`insertVisualStateCallback` failure. Both ran against the real Linux CEF engine;
the patched run passed. Native Windows and physical iPhone execution are separate
device checks. This regression alone does not verify every source website.

`build/JavascriptCheck.java` separately exercises the real CEF callback contract
on local HTML, including array/object results and multiline scripts. Use port
4792 in the disposable engine config. The original overlay fails this test with
missing callbacks and invalid router messages; the updated overlay passes it.

## Progressive catalogue publication (1.3.0)

`ChapterStream` observes chapter rows already rendered by the normal Comix
extension browser. It inserts observed chapters into the engine's existing DB
without deleting or updating existing chapter IDs, read state, bookmarks or pages.
The original full update is fenced against in-flight inserts, then runs normally.
The original engine JAR and extension APK remain unchanged. Source/group ownership,
URL checks and prepared statements constrain publication to the matching title.
Duplicate-merging preferences retain their original full-list behavior; scanlator
blacklists are respected. Observers stop on completion/browser disposal.

The app polls persisted rows while the full request is pending and displays an
explicit incomplete-list notice. Images resolve chapter indices by immutable ID
and check again after loading, because the final source update can reorder rows.
The modified native Chapter source is in `source/Chapter.kt`; its exact bytecode
patch is in `build/PatchWebView.java`.
