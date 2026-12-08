import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { withDangerousMod } from "expo/config-plugins.js";

const require = createRequire(import.meta.url);
const downloadCookieBlock = `            //Attempt to add cookie, if it exists
            var urlObj: URL? = null
            try {
                urlObj = URL(url)
                val baseUrl = urlObj.protocol + "://" + urlObj.host
                val cookie = CookieManager.getInstance().getCookie(baseUrl)
                request.addRequestHeader("Cookie", cookie)
            } catch (e: MalformedURLException) {
                Log.w(TAG, "Error getting cookie for DownloadManager", e)
            }`;
const scopedCookieLookup = "val cookie = CookieManager.getInstance().getCookie(url)";

export function patchWebViewDownloadCookies(source) {
  const kotlin = source.replaceAll("\r\n", "\n");
  if (!kotlin.includes(downloadCookieBlock)) {
    if (kotlin.includes(scopedCookieLookup) && !kotlin.includes("getCookie(baseUrl)")) return source;
    throw new Error("WebView download cookie code changed. Verify path-scoped cookies in the Android DownloadListener.");
  }
  const patched = kotlin.replace(downloadCookieBlock, [
    "            // Remote login cookies can be scoped to a mounted path such as /acedia/.",
    `            ${scopedCookieLookup}`,
    "            if (!cookie.isNullOrEmpty()) request.addRequestHeader(\"Cookie\", cookie)",
  ].join("\n"))
    .replace(/^import java\.net\.(?:MalformedURLException|URL)\n/gm, "");
  return source.includes("\r\n") ? patched.replaceAll("\n", "\r\n") : patched;
}

export default function withWebViewDownloadCookies(config) {
  return withDangerousMod(config, ["android", (result) => {
    const webView = path.dirname(require.resolve("react-native-webview/package.json", {
      paths: [result.modRequest.projectRoot],
    }));
    const manager = path.join(webView, "android/src/main/java/com/reactnativecommunity/webview/RNCWebViewManagerImpl.kt");
    const source = fs.readFileSync(manager, "utf8");
    const patched = patchWebViewDownloadCookies(source);
    if (patched !== source) fs.writeFileSync(manager, patched);
    return result;
  }]);
}
