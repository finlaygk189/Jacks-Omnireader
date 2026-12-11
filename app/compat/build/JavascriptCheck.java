/*
 * Copyright (C) OmniReader contributors
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. See ../LICENSE-MPL-2.0 or https://mozilla.org/MPL/2.0/.
 */
import android.os.*;
import android.webkit.*;
import java.util.concurrent.*;
import xyz.nulldev.androidcompat.androidimpl.CustomContext;

/** Real CEF check: the unpatched provider never completes array/object callbacks. */
public class JavascriptCheck {
  public static void main(String[] args) throws Exception {
    new Thread(() -> suwayomi.tachidesk.MainKt.main()).start();
    for (int i = 0; i < 120; i++) {
      try (var socket = new java.net.Socket("127.0.0.1", 4792)) { break; }
      catch (Exception e) { Thread.sleep(500); }
    }
    CountDownLatch done = new CountDownLatch(1);
    var failure = new java.util.concurrent.atomic.AtomicReference<Throwable>();
    new Handler(Looper.getMainLooper()).post(() -> {
      WebView web = new WebView(new CustomContext());
      web.getSettings().setJavaScriptEnabled(true);
      web.setWebViewClient(new WebViewClient() {
        @Override public void onPageFinished(WebView view, String url) {
          String[][] cases = {
            {"[56,0]", "[56,0]"},
            {"({count:2,ok:true})", "{\"count\":2,\"ok\":true}"},
            {"'line\\n\\\"quoted\\\"'", "\"line\\n\\\"quoted\\\"\""},
            {"true", "true"}, {"42", "42"}, {"null", "null"},
            {"undefined", "null"}, {"throw new Error('fixture')", "null"},
            {"var list=[2,3];\nlist.map(x=>x*2)", "[4,6]"},
            {"javascript:[1,2]", "[1,2]"},
          };
          CountDownLatch results = new CountDownLatch(cases.length);
          for (String[] entry : cases) {
            view.evaluateJavascript(entry[0], value -> {
              if (!entry[1].equals(value)) failure.compareAndSet(null,
                new AssertionError(entry[0] + " expected " + entry[1] + " received " + value));
              results.countDown();
            });
          }
          new Thread(() -> {
            try {
              if (!results.await(15, TimeUnit.SECONDS))
                failure.compareAndSet(null, new AssertionError("JavaScript callbacks did not finish: " + results.getCount()));
            } catch (Throwable e) { failure.set(e); }
            new Handler(Looper.getMainLooper()).post(() -> { view.destroy(); done.countDown(); });
          }).start();
        }
      });
      web.loadDataWithBaseURL("http://127.0.0.1/", "<html><body>Callback fixture</body></html>",
        "text/html", "UTF-8", null);
    });
    if (!done.await(45, TimeUnit.SECONDS)) throw new AssertionError("Browser check timed out");
    if (failure.get() != null) { failure.get().printStackTrace(); System.exit(1); }
    System.out.println("PASS: real CEF JavaScript array, object, string, boolean, number, null, undefined, exception and multiline callbacks");
    System.exit(0);
  }
}
