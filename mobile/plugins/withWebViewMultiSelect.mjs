import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { withDangerousMod } from "expo/config-plugins.js";

const require = createRequire(import.meta.url);
const callback = `        mFilePathCallback = callback;
        Activity activity = mContext.getCurrentActivity();`;
const multiPhotoPicker = `
        // Acedia Remote uses a separate image-only input for the gallery.
        if (activity != null && allowMultiple && !isCaptureEnabled
                && acceptTypes.length == 1 && "image/*".equals(acceptTypes[0])) {
            if (Build.VERSION.SDK_INT >= 33) {
                Intent photos = new Intent(MediaStore.ACTION_PICK_IMAGES);
                photos.setType("image/*");
                photos.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 4);
                try {
                    activity.startActivityForResult(photos, PICKER);
                    return true;
                } catch (android.content.ActivityNotFoundException | SecurityException unavailable) {
                    // A device without Photo Picker can still select several images in Files.
                }
            }
            Intent images = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            images.addCategory(Intent.CATEGORY_OPENABLE);
            images.setType("image/*");
            images.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try {
                activity.startActivityForResult(images, PICKER);
                return true;
            } catch (android.content.ActivityNotFoundException | SecurityException unavailable) {
                // Fall through to the WebView chooser.
            }
        }`;

// GET_CONTENT can open a third-party app that returns only one URI. Keep
// WebView's chooser (including camera), ClipData handling and cancel callback.
const fileIntent = `    private Intent getFileChooserIntent(String[] acceptTypes, boolean allowMultiple) {
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);`;
const multiFileIntent = fileIntent.replace("Intent.ACTION_GET_CONTENT",
  "allowMultiple ? Intent.ACTION_OPEN_DOCUMENT : Intent.ACTION_GET_CONTENT");

export function patchWebViewMultiSelect(source) {
  const java = source.replaceAll("\r\n", "\n");
  if (java.includes(callback + multiPhotoPicker) && java.includes(multiFileIntent)) return source;
  if (!java.includes(callback) || !java.includes(fileIntent) || java.includes(multiPhotoPicker)
      || !java.includes("intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple);")
      || !java.includes("data.getClipData().getItemAt(i).getUri()")) {
    throw new Error("WebView file picker code changed. Verify multi-select and ClipData handling.");
  }
  const patched = java.replace(callback, callback + multiPhotoPicker).replace(fileIntent, multiFileIntent);
  return source.includes("\r\n") ? patched.replaceAll("\n", "\r\n") : patched;
}

export default function withWebViewMultiSelect(config) {
  return withDangerousMod(config, ["android", (result) => {
    const webView = path.dirname(require.resolve("react-native-webview/package.json", {
      paths: [result.modRequest.projectRoot],
    }));
    const module = path.join(webView, "android/src/main/java/com/reactnativecommunity/webview/RNCWebViewModuleImpl.java");
    const source = fs.readFileSync(module, "utf8");
    const patched = patchWebViewMultiSelect(source);
    if (patched !== source) fs.writeFileSync(module, patched);
    return result;
  }]);
}
