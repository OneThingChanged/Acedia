import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { patchWebViewDownloadCookies } from "../plugins/withWebViewDownloadCookies.mjs";

test("Android DownloadManager reads cookies from the complete download URL", () => {
  const require = createRequire(import.meta.url);
  const webView = path.dirname(require.resolve("react-native-webview/package.json"));
  const manager = path.join(webView, "android/src/main/java/com/reactnativecommunity/webview/RNCWebViewManagerImpl.kt");
  const patched = patchWebViewDownloadCookies(fs.readFileSync(manager, "utf8"));
  const listener = patched.split("webView.setDownloadListener(")[1].split("return RNCWebViewWrapper")[0];

  assert.match(listener, /val cookie = CookieManager\.getInstance\(\)\.getCookie\(url\)/);
  assert.match(listener, /if \(!cookie\.isNullOrEmpty\(\)\) request\.addRequestHeader\("Cookie", cookie\)/);
  assert.doesNotMatch(listener, /getCookie\(baseUrl\)/);
  assert.equal(patchWebViewDownloadCookies(patched), patched);
  assert.throws(() => patchWebViewDownloadCookies("class UnrecognizedWebViewManager"), /cookie code changed/);
});
