/*
 * Copyright (C) OmniReader contributors
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. See ../LICENSE-MPL-2.0 or https://mozilla.org/MPL/2.0/.
 */

package omnireader.compat;

import android.os.Handler;
import android.webkit.WebView;
import java.util.concurrent.TimeUnit;
import org.cef.browser.CefBrowser;

/**
 * Android visual-state barrier backed by Chromium's own rendering lifecycle. No network,
 * site-verification or certificate behavior is changed.
 */
public final class VisualStateBridge {
  private VisualStateBridge() {}

  public static void await(
      CefBrowser browser, Handler handler, long requestId, WebView.VisualStateCallback callback) {
    if (browser == null)
      throw new IllegalStateException("Visual state requested before browser creation");
    // Runtime.evaluate awaits the Promise in the current main-frame context.
    // Two animation frames advance beyond DOM/style/layout work queued before
    // the request. Android promises this state is ready for a subsequent draw.
    String params =
        "{\"expression\":\"new Promise(resolve => requestAnimationFrame(() =>"
            + " requestAnimationFrame(() =>"
            + " resolve(true))))\",\"awaitPromise\":true,\"returnByValue\":true}";
    browser
        .getDevToolsClient()
        .executeDevToolsMethod("Runtime.evaluate", params)
        .orTimeout(15, TimeUnit.SECONDS)
        .whenComplete(
            (result, error) -> {
              if (error != null || result == null || result.contains("\"exceptionDetails\"")) {
                System.err.println(
                    "OmniReader: visual state barrier failed; completion was not reported.");
                return;
              }
              handler.post(() -> callback.onComplete(requestId));
            });
  }
}
