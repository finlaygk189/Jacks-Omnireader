/*
 * Copyright (C) OmniReader contributors
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. See ../LICENSE-MPL-2.0 or https://mozilla.org/MPL/2.0/.
 */

package omnireader.compat;

import android.content.res.Resources;
import android.util.DisplayMetrics;
import android.webkit.WebView;
import java.awt.GraphicsEnvironment;
import java.awt.Toolkit;

/** Resources needed to convert CSS pixels in the desktop-backed WebView. */
public final class BrowserResources extends Resources {
  private final DisplayMetrics metrics;

  private BrowserResources() {
    super(null, null, null);
    metrics = new DisplayMetrics();
    metrics.density = metrics.scaledDensity = 1f;
    metrics.densityDpi = DisplayMetrics.DENSITY_DEFAULT;
    metrics.xdpi = metrics.ydpi = DisplayMetrics.DENSITY_DEFAULT;
    if (!GraphicsEnvironment.isHeadless()) {
      java.awt.Dimension screen = Toolkit.getDefaultToolkit().getScreenSize();
      metrics.widthPixels = screen.width;
      metrics.heightPixels = screen.height;
    }
  }

  private static final Resources FALLBACK = new BrowserResources();

  public static Resources forView(WebView view) {
    Resources resources = view.getContext().getResources();
    return resources != null ? resources : FALLBACK;
  }

  @Override
  public DisplayMetrics getDisplayMetrics() {
    return metrics;
  }
}
