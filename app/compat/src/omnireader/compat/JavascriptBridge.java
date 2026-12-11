/*
 * Copyright (C) OmniReader contributors
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. See ../LICENSE-MPL-2.0 or https://mozilla.org/MPL/2.0/.
 */
package omnireader.compat;

import org.json.JSONObject;

/** Android evaluateJavascript returns JSON text for every JavaScript value.
 * The pinned CEF message router accepts only strings. Serialize before crossing
 * that boundary, including null/undefined and exceptions, so callbacks finish.
 */
public final class JavascriptBridge {
  private JavascriptBridge() {}

  public static String script(org.cef.browser.CefBrowser browser, String script) {
    ChapterStream.observe(browser, script);
    if (script.startsWith("javascript:")) script = script.substring(11);
    return "(function(){try{var value=(0,eval)("
        + JSONObject.quote(script)
        + ");var json=JSON.stringify(value);return json===undefined?'null':json;}"
        + "catch(e){return 'null';}})()";
  }
}
