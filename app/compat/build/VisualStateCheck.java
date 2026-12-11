/*
 * Copyright (C) OmniReader contributors
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. See ../LICENSE-MPL-2.0 or https://mozilla.org/MPL/2.0/.
 */

import android.os.*;
import android.webkit.*;
import java.util.concurrent.*;
import xyz.nulldev.androidcompat.androidimpl.CustomContext;

public class VisualStateCheck {
  public static void main(String[] args) throws Exception {
    new Thread(() -> suwayomi.tachidesk.MainKt.main()).start();
    for (int i = 0; i < 120; i++) {
      try (var s = new java.net.Socket("127.0.0.1", 4791)) {
        break;
      } catch (Exception e) {
        Thread.sleep(500);
      }
    }
    CountDownLatch done = new CountDownLatch(1);
    java.util.concurrent.atomic.AtomicReference<Throwable> failure =
        new java.util.concurrent.atomic.AtomicReference<>();
    new Handler(Looper.getMainLooper())
        .post(
            () -> {
              try {
                WebView view = new WebView(new CustomContext());
                android.util.DisplayMetrics metrics = view.getResources().getDisplayMetrics();
                if (metrics.density != 1f || metrics.densityDpi != 160 || metrics.widthPixels < 1)
                  throw new AssertionError("Invalid browser display metrics");
                android.media.ImageReader images =
                    android.media.ImageReader.newInstance(
                        metrics.widthPixels, metrics.heightPixels, 1, 2);
                HandlerThread drain = new HandlerThread("fixture-drain");
                drain.start();
                images.setOnImageAvailableListener(
                    reader -> {
                      if (reader.acquireLatestImage() != null)
                        throw new AssertionError("Unexpected Android pixel frame");
                    },
                    new Handler(drain.getLooper()));
                android.hardware.display.DisplayManager displayManager =
                    (android.hardware.display.DisplayManager)
                        view.getContext().getSystemService("display");
                android.hardware.display.VirtualDisplay display =
                    displayManager.createVirtualDisplay(
                        "fixture",
                        metrics.widthPixels,
                        metrics.heightPixels,
                        160,
                        images.getSurface(),
                        10);
                android.app.Presentation presentation =
                    new android.app.Presentation(
                        view.getContext().getApplicationContext(), display.getDisplay());
                if (view.getParent() != null)
                  throw new AssertionError("Unexpected original parent");
                presentation.setContentView(
                    view,
                    new android.view.ViewGroup.LayoutParams(
                        metrics.widthPixels, metrics.heightPixels));
                presentation.show();
                ((android.view.ViewGroup) view.getParent())
                    .setOnHierarchyChangeListener(
                        new android.view.ViewGroup.OnHierarchyChangeListener() {
                          @Override
                          public void onChildViewAdded(
                              android.view.View parent, android.view.View child) {}

                          @Override
                          public void onChildViewRemoved(
                              android.view.View parent, android.view.View child) {
                            presentation.dismiss();
                            display.release();
                            images.close();
                            drain.quitSafely();
                          }
                        });
                view.getSettings().setJavaScriptEnabled(true);
                view.setWebViewClient(
                    new WebViewClient() {
                      @Override
                      public void onPageFinished(WebView web, String url) {
                        web.evaluateJavascript(
                            "document.body.dataset.testState='updated';'updated'",
                            result -> {
                              try {
                                web.postVisualStateCallback(
                                    771,
                                    new WebView.VisualStateCallback() {
                                      @Override
                                      public void onComplete(long id) {
                                        if (id != 771) {
                                          failure.set(new AssertionError("Wrong callback ID"));
                                          done.countDown();
                                          return;
                                        }
                                        android.view.MotionEvent.PointerProperties property =
                                            new android.view.MotionEvent.PointerProperties();
                                        property.id = 0;
                                        property.toolType = 1;
                                        android.view.MotionEvent.PointerCoords coord =
                                            new android.view.MotionEvent.PointerCoords();
                                        coord.x = 40;
                                        coord.y = 40;
                                        coord.pressure = 1;
                                        coord.size = 1;
                                        long now = System.currentTimeMillis();
                                        for (int action : new int[] {0, 1}) {
                                          android.view.MotionEvent event =
                                              android.view.MotionEvent.obtain(
                                                  now,
                                                  now,
                                                  action,
                                                  1,
                                                  new android.view.MotionEvent.PointerProperties[] {
                                                    property
                                                  },
                                                  new android.view.MotionEvent.PointerCoords[] {
                                                    coord
                                                  },
                                                  0,
                                                  0,
                                                  1f,
                                                  1f,
                                                  0,
                                                  0,
                                                  4098,
                                                  0);
                                          web.dispatchTouchEvent(event);
                                          event.recycle();
                                        }
                                        web.postVisualStateCallback(
                                            772,
                                            new WebView.VisualStateCallback() {
                                              @Override
                                              public void onComplete(long ignored) {
                                                web.evaluateJavascript(
                                                    "document.body.dataset.testState + ':' +"
                                                        + " (window.tapCount || 0)",
                                                    value -> {
                                                      if (!"updated:1".equals(value)
                                                          && !"\"updated:1\"".equals(value))
                                                        failure.set(
                                                            new AssertionError(
                                                                "DOM/touch state mismatch: "
                                                                    + value));
                                                      web.destroy();
                                                      if (web.getParent() != null)
                                                        failure.set(
                                                            new AssertionError(
                                                                "Offscreen parent leaked"));
                                                      try {
                                                        drain.join(2000);
                                                      } catch (InterruptedException interrupted) {
                                                        failure.set(interrupted);
                                                      }
                                                      if (drain.isAlive())
                                                        failure.set(
                                                            new AssertionError(
                                                                "Offscreen drain thread leaked"));
                                                      done.countDown();
                                                    });
                                              }
                                            });
                                      }
                                    });
                              } catch (Throwable e) {
                                failure.set(e);
                                done.countDown();
                              }
                            });
                      }
                    });
                view.loadDataWithBaseURL(
                    "http://127.0.0.1/",
                    "<html><body style='background:blue'>Visual state"
                        + " fixture<script>window.tapCount=0;window.addEventListener('mouseup',()=>window.tapCount++);</script></body></html>",
                    "text/html",
                    "UTF-8",
                    null);
              } catch (Throwable e) {
                failure.set(e);
                done.countDown();
              }
            });
    if (!done.await(360, TimeUnit.SECONDS)) {
      System.err.println("Visual state check timed out");
      System.exit(1);
    }
    if (failure.get() != null) {
      failure.get().printStackTrace();
      System.exit(1);
    }
    System.out.println(
        "VISUAL STATE PASS: real embedded browser, display resources, DOM update, asynchronous"
            + " callback, callback ID and native tap");
    System.exit(0);
  }
}
