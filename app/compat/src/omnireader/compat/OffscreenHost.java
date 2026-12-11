/*
 * Copyright (C) OmniReader contributors
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. See ../LICENSE-MPL-2.0 or https://mozilla.org/MPL/2.0/.
 */

package omnireader.compat;

import android.app.Presentation;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import java.util.Map;
import java.util.WeakHashMap;

/**
 * Android presentation lifecycle for a WebView already rendered offscreen by CEF. Pixel frames stay
 * in CEF; there is no second Android graphics pipeline to drain.
 */
public final class OffscreenHost {
  private OffscreenHost() {}

  private static final Map<View, Parent> PARENTS = new WeakHashMap<>();
  private static final Map<Presentation, View> CONTENTS = new WeakHashMap<>();

  public static synchronized ViewParent parent(View view, ViewParent original) {
    return PARENTS.containsKey(view) ? PARENTS.get(view) : original;
  }

  public static synchronized void attach(
      Presentation presentation, View view, ViewGroup.LayoutParams size) {
    if (!(view instanceof android.webkit.WebView) || size.width < 1 || size.height < 1)
      throw new IllegalArgumentException(
          "A browser and positive offscreen dimensions are required");
    detach(view);
    PARENTS.put(view, new Parent(view));
    CONTENTS.put(presentation, view);
  }

  public static synchronized void detach(View view) {
    Parent parent = PARENTS.remove(view);
    CONTENTS.values().removeIf(child -> child == view);
    if (parent != null) parent.removed(view);
  }

  public static synchronized void dismiss(Presentation presentation) {
    View view = CONTENTS.remove(presentation);
    if (view != null) detach(view);
  }

  private static final class Parent extends ViewGroup {
    private OnHierarchyChangeListener listener;

    Parent(View view) {
      super(view.getContext());
    }

    @Override
    protected void onLayout(boolean changed, int l, int t, int r, int b) {}

    @Override
    public void setOnHierarchyChangeListener(OnHierarchyChangeListener value) {
      listener = value;
    }

    @Override
    public void removeView(View view) {
      detach(view);
    }

    void removed(View view) {
      OnHierarchyChangeListener current = listener;
      listener = null;
      if (current != null) current.onChildViewRemoved(this, view);
    }
  }
}
