/*
 * Copyright (C) OmniReader contributors
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. See ../LICENSE-MPL-2.0 or https://mozilla.org/MPL/2.0/.
 */

package omnireader.compat;

import android.view.MotionEvent;
import java.awt.Component;
import java.awt.event.InputEvent;
import java.awt.event.MouseEvent;
import java.util.Collections;
import java.util.Map;
import java.util.WeakHashMap;
import org.cef.browser.CefBrowser;

/** Single-pointer Android taps/drags delivered as native Chromium input. */
public final class TouchBridge {
  private TouchBridge() {}

  private static final Map<MotionEvent, double[]> EVENTS =
      Collections.synchronizedMap(new WeakHashMap<>());

  public static MotionEvent initialize(
      MotionEvent event, int action, long time, MotionEvent.PointerCoords[] coords) {
    if (coords == null || coords.length != 1)
      throw new IllegalArgumentException("Only single-pointer browser input is supported");
    EVENTS.put(event, new double[] {action, time, coords[0].x, coords[0].y});
    return event;
  }

  public static int action(MotionEvent event) {
    return (int) EVENTS.get(event)[0];
  }

  public static long time(MotionEvent event) {
    return (long) EVENTS.get(event)[1];
  }

  public static float x(MotionEvent event) {
    return (float) EVENTS.get(event)[2];
  }

  public static float y(MotionEvent event) {
    return (float) EVENTS.get(event)[3];
  }

  public static void recycle(MotionEvent event) {
    EVENTS.remove(event);
  }

  public static boolean dispatch(CefBrowser browser, MotionEvent event) {
    int action = action(event) & MotionEvent.ACTION_MASK;
    int type;
    if (action == MotionEvent.ACTION_DOWN) type = MouseEvent.MOUSE_PRESSED;
    else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL)
      type = MouseEvent.MOUSE_RELEASED;
    else if (action == MotionEvent.ACTION_MOVE) type = MouseEvent.MOUSE_DRAGGED;
    else return false;
    Component component = browser.getUIComponent();
    int modifiers = type == MouseEvent.MOUSE_RELEASED ? 0 : InputEvent.BUTTON1_DOWN_MASK;
    int button = type == MouseEvent.MOUSE_DRAGGED ? MouseEvent.NOBUTTON : MouseEvent.BUTTON1;
    browser.sendMouseEvent(
        new MouseEvent(
            component,
            type,
            time(event),
            modifiers,
            Math.round(x(event)),
            Math.round(y(event)),
            1,
            false,
            button));
    return true;
  }
}
