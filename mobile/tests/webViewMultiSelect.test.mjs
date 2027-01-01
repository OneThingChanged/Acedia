import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { patchWebViewMultiSelect } from "../plugins/withWebViewMultiSelect.mjs";
import { MAX_REMOTE_ATTACHMENTS } from "../../app/electron/shared/remote-attachments.mjs";

const require = createRequire(import.meta.url);
const webView = path.dirname(require.resolve("react-native-webview/package.json"));
const src = path.join(webView, "android/src/main/java/com/reactnativecommunity/webview");
const original = fs.readFileSync(path.join(src, "RNCWebViewModuleImpl.java"), "utf8");

test("Android routes multi-image input to Photos with a Files fallback and keeps camera capture", () => {
  const client = fs.readFileSync(path.join(src, "RNCWebChromeClient.java"), "utf8");
  assert.match(client, /FileChooserParams.MODE_OPEN_MULTIPLE/);
  const java = patchWebViewMultiSelect(original);
  assert.match(java, /allowMultiple && !isCaptureEnabled\s+&& acceptTypes.length == 1 && "image\/\*".equals/);
  assert.match(java, /SDK_INT >= 33[\s\S]+MediaStore.ACTION_PICK_IMAGES/);
  assert.ok(java.includes(`MediaStore.EXTRA_PICK_IMAGES_MAX, ${MAX_REMOTE_ATTACHMENTS})`));
  assert.match(java, /images.setType\("image\/\*"\);\s+images.putExtra\(Intent.EXTRA_ALLOW_MULTIPLE, true\)/);
  assert.match(java, /allowMultiple \? Intent.ACTION_OPEN_DOCUMENT : Intent.ACTION_GET_CONTENT/);
  assert.match(java, /if \(isCaptureEnabled\) \{\s+chooserIntent = photoIntent/);
  assert.match(java, /mFilePathCallback.onReceiveValue\(getSelectedFiles\(data, resultCode\)\)/);
  assert.match(java, /mFilePathCallback.onReceiveValue\(null\)/);
  assert.equal(patchWebViewMultiSelect(java), java);
  assert.throws(() => patchWebViewMultiSelect("class Unknown {}"), /file picker code changed/);
});
