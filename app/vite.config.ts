/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const appDir = fileURLToPath(new URL(".", import.meta.url));
const packageMetadata = JSON.parse(
  readFileSync(`${appDir}/package.json`, "utf8")
) as { version: string; multiAgentReleaseVersion: string };
const require = createRequire(import.meta.url);
const { resolveReleaseVersions } = require("./scripts/release-version.cjs") as {
  resolveReleaseVersions(metadata: typeof packageMetadata): {
    releaseVersion: string;
    updaterVersion: string;
  };
};
const { releaseVersion } = resolveReleaseVersions(packageMetadata);

const voiceAssets = new Map(["dictation-worker.js", "voice-capture.js", "transformers.min.js",
  "ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"].map(file =>
  [file, appDir + (file === "dictation-worker.js" || file === "voice-capture.js" ? "electron/remote-pwa/" : "node_modules/@huggingface/transformers/dist/") + file]));

export default defineConfig(async () => ({
  plugins: [react(), {
    name: "local-dictation",
    generateBundle() {
      for (const [file, source] of voiceAssets) {
        this.emitFile({ type: "asset", fileName: "voice/" + file, source: readFileSync(source) });
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = req.url?.split("?")[0] ?? "";
        const source = file.startsWith("/voice/") && voiceAssets.get(file.slice(7));
        if (!source) return next();
        res.setHeader("Content-Type", file.endsWith(".wasm") ? "application/wasm" : "text/javascript");
        res.end(readFileSync(source));
      });
    },
  }],
  define: {
    __MULTIAGENT_APP_VERSION__: JSON.stringify(releaseVersion),
  },
  // The packaged Electron renderer loads through file://. Absolute /assets
  // URLs make that window render blank.
  base: "./",

  build: {
    rollupOptions: {
      output: {
        // Keep the large, rarely changing libraries in their own chunks so the
        // renderer bundle is not one 2 MB file and vendor code is not re-emitted
        // on every app change. Each group below has no dependency on app code.
        manualChunks(id: string) {
          if (!/[\\/]node_modules[\\/]/.test(id)) return undefined;
          if (/[\\/]node_modules[\\/]@xterm[\\/]/.test(id)) return "xterm";
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return "react";
          return "vendor";
        },
      },
    },
  },

  // Many service tests start real child processes or temporary Git repositories.
  // Vitest's 5 s default flakes on a busy machine; CI already runs with a longer limit.
  test: {
    testTimeout: 20_000,
  },

  clearScreen: false,
  server: {
    port: 4420,
    strictPort: true,
    watch: {
      // Watching electron-builder output kills the dev watcher with EBUSY when
      // a release build runs while electron:dev is open.
      ignored: ["**/electron-dist/**"],
    },
  },
}));
