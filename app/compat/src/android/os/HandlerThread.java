/*
 * Copyright (C) OmniReader contributors
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. See ../LICENSE-MPL-2.0 or https://mozilla.org/MPL/2.0/.
 */

package android.os;

/** A Java thread owning an Android-compatible message loop. */
public class HandlerThread extends Thread {
  private Looper looper;

  public HandlerThread(String name) {
    super(name);
  }

  public HandlerThread(String name, int priority) {
    super(name);
  }

  protected void onLooperPrepared() {}

  @Override
  public void run() {
    Looper.prepare();
    synchronized (this) {
      looper = Looper.myLooper();
      notifyAll();
    }
    onLooperPrepared();
    Looper.loop();
  }

  public synchronized Looper getLooper() {
    while (isAlive() && looper == null) {
      try {
        wait();
      } catch (InterruptedException interrupted) {
        Thread.currentThread().interrupt();
        return null;
      }
    }
    return isAlive() ? looper : null;
  }

  public boolean quit() {
    Looper value = getLooper();
    if (value == null) return false;
    value.quit();
    return true;
  }

  public boolean quitSafely() {
    Looper value = getLooper();
    if (value == null) return false;
    value.quitSafely();
    return true;
  }

  public int getThreadId() {
    return isAlive() ? (int) getId() : -1;
  }
}
