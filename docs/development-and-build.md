---
type: Playbook
title: Development and build
description: "Local development, verification, desktop packaging, and Android build entry points."
tags:
  - build
  - development
  - electron
  - android
status: stable
last_updated: 2026-11-28
stale_after: 2027-02-28
sources:
  - id: desktop-manifest
    resource: ../app/package.json
    title: "Desktop scripts and Electron Builder configuration"
  - id: dev-runner
    resource: ../app/scripts/electron-dev.mjs
    title: "Electron development runner"
  - resource: ../app/electron/services/stdio-logging.mjs
  - resource: ../app/scripts/electron-stdio-smoke.mjs
  - id: standard-builder
    resource: ../app/scripts/build-electron-standard.mjs
    title: "Standard desktop build"
  - id: company-builder
    resource: ../app/scripts/build-electron-company.mjs
    title: "Company desktop build"
  - id: exe-updater
    resource: ../app/electron/services/github-exe-update.mjs
    title: "Standard EXE GitHub update discovery and verification"
  - id: git-runtime
    resource: ../app/electron/services/git-runtime.mjs
    title: "Git executable resolution"
  - id: vite-config
    resource: ../app/vite.config.ts
    title: "Renderer build chunks and test timeout"
  - id: store-builder
    resource: ../app/scripts/build-electron-store.mjs
    title: "Microsoft Store MSIX build"
  - id: store-verifier
    resource: ../app/scripts/verify-electron-store-msix.mjs
    title: "Microsoft Store MSIX verifier"
  - id: mobile-manifest
    resource: ../mobile/package.json
    title: "Android scripts"
  - id: mobile-builder
    resource: ../mobile/scripts/build-apk.mjs
    title: "Android APK build and verification"
---

# Development and build

Commands below are relative to the repository root. Publication steps are in
[EXE and Store channels](exe-release-workflow.md) and the
[Release playbook](release-playbook.md).

## Requirements

Use a supported Node.js/npm installation on Windows. Native `node-pty`
installation or rebuild may also require the normal Windows C++ build-tool
chain. Release APK signing requires a local keystore and passwords outside the
repository.[^desktop-manifest][^mobile-builder]

Git does not have to be on `PATH`. The host, the Store release runner and the
tests resolve it from `ACEDIA_GIT_EXECUTABLE`, `PATH`, the usual Windows install
folders, the packaged MinGit, then `.build-tools/mingit` in the repository.[^git-runtime]

Install each package independently:

```powershell
cd app
npm install

cd ../mobile
npm install
```

## Desktop development

```powershell
cd app
npm run electron:dev
```

The development runner starts Vite on port `4420` and the Electron host. It
should reuse/clean its own child processes rather than requiring a second Vite
instance.[^dev-runner]

The development runner removes inherited `NO_COLOR` from the Electron child's
environment. All desktop channels also clear it at PTY creation, including
packaged releases and Electron's own relaunch path, using the same helper.
Automation consoles can set it to `1`, which otherwise reaches the interactive
GUI PTYs and disables Codex colors despite `TERM=xterm-256color`. The launching
console and Vite retain their own environment. Restart the dev app through this
runner to apply the fix, or install a release containing it and restart the
session; an already running CLI process retains its old environment.
Previously stored plain output cannot regain missing ANSI
sequences automatically, but resuming a saved CLI conversation can render its
history again with colors. The dev host retries renderer loading for up to 30
seconds while a replacement Vite server starts.[^dev-runner]

`npm run electron:terminal-colors-smoke` optionally compares real local Codex
startup output with and without `NO_COLOR`. It uses temporary homes and a
loopback model provider, does not sign in or submit model requests, and requires
an installed Codex CLI. `npm run electron:terminal-settings-smoke` checks ANSI
palette/truecolor preservation through settings updates and serialized restore,
alongside preferences, resizing, clipboard behavior and cross-window persistence.

Renderer-only preview is available with `npm run dev`, but it cannot validate
PTY, preload, native browser, tray, updater, or packaged-resource behavior.

### Closed console output

Included in [Acedia 1.8.1.77](release-1-8-1-77.md).

The Electron host can outlive the console that launched it. If that console
closes its stdout/stderr pipes, logging previously raised `EPIPE: broken pipe,
write` and displayed a JavaScript main-process error dialog. The host now guards
those two logging streams: closed-pipe errors disable subsequent console writes
to the affected stream; unrelated exceptions remain visible. This does not change
PTY input/output or provider connections.

`npm run electron:stdio-smoke` starts an isolated Electron process, deliberately
disconnects both output pipes, and verifies actual `EPIPE` events and successful
continued execution without an uncaught error. On Windows, launch a background
Electron check through a supervising Node runner or `Start-Process -WindowStyle
Hidden -Wait` with output redirected to files. Keep the supervisor and temporary
profile alive until Electron exits; a direct GUI executable invocation from a
short-lived PowerShell tool call may return before the app finishes.

## Verification

Run checks in proportion to the change:

```powershell
cd app
npm test
npm run build
npm run electron:smoke
```

`npm test` runs every Vitest file once. Many service tests start child processes
or temporary Git repositories, so the per-test limit is 20 seconds instead of
Vitest's 5-second default. Running the suite beside another heavy job, such as a
packaging build, can still time out individual cases; rerun those files alone
before treating them as failures. The renderer build splits xterm, React and the
remaining libraries into separate chunks from application code.[^vite-config]

Lifecycle, single-instance, bridge, and packaged smokes have dedicated package
scripts. A release candidate should run the packaged Standard and Company smoke
paths documented in [Release playbook](release-playbook.md).[^desktop-manifest]

Settings changes have focused checks: `electron:settings-search-smoke` covers
navigation and editors; `electron:terminal-settings-smoke` covers xterm display
and standby resume; `electron:browser-profiles-smoke` verifies cookies and tabs
across two Electron processes. Native saved-command, power and idle-session
checks run inside `electron:bridge-smoke`. The [combined settings review](settings-review-1-8-0-15.md)
records the complete command list, results for 1.8.0.15 and manual follow-up.

App model defaults are covered by `electron:settings-search-smoke` (use
`--model-defaults-only` for its focused editor path), the native bridge check,
and model defaults/memory/launcher tests. See [model defaults](agent-launch-options.md#acedia-기본-모델)
for priority and scope.

`electron:new-session-smoke` verifies the [desktop session creation dialog](session-creation.md):
account/launch payloads, keyboard focus and cancellation, fixed header/footer,
and desktop/narrow/landscape layouts across Korean/English and dark/light themes.
It uses an isolated Electron profile and fixture account responses.

## Desktop packaging

```powershell
cd app
npm run electron:dist          # Standard NSIS
npm run electron:dist:company  # Company NSIS
npm run electron:dist:all      # Standard then Company
npm run electron:dist:store:dev # Locally signed development MSIX
```

Standard and Company use NSIS; Microsoft Store uses an isolated x64 MSIX.
Portable executables are not built.
The Standard build fails closed unless it verifies the configured release APK,
package name, architecture, hash, and signing certificate. The Company build
uses a distinct identity and excludes the APK.[^standard-builder][^company-builder]

Build output is under `app/electron-dist/`. It is generated material and must
not be treated as source documentation.

### Standard EXE updates

An installed Standard build updates from the public GitHub Release channel. It
checks at startup and from **Settings → About → Update**, compares all four
version parts against `latest-exe.json`, verifies the downloaded installer's
name, size and SHA-256, saves open sessions, and then launches it.[^exe-updater]

To try an unpublished build, run `npm run electron:dist` and start the produced
`app/electron-dist/Acedia-Setup-X.Y.Z.R-x64.exe` by hand. The earlier in-app
"local output folder" updater was removed on 2026-11-28: no build variant had
selected it since the 2026-09-10 channel change, and it kept an installer-launching
IPC surface that nothing used.

Small changes increment the fourth product-version component at the Git commit
boundary, for example `1.8.2.37` → `1.8.2.38`. Rebuilding the same commit retains
its version. The npm compatibility version stays at the first three parts.

### Microsoft Store package

The development path uses a placeholder identity and a self-signed certificate
whose private key stays in `Cert:\CurrentUser\My`:

```powershell
cd app
npm run electron:dist:store:dev
npm run electron:verify:store:dev
npm run electron:store-packaged-smoke
npm run electron:store-packaged-lifecycle-smoke
```

Installing that development package and running WACK require an administrator
PowerShell because Windows must trust the public development certificate at the
machine level:

```powershell
npm run electron:install:store:dev
npm run electron:wack:store:dev
```

Production builds require the exact Partner Center fields in ignored
`app/store/store-identity.local.json`. `npm run electron:dist:store` fails before
building when the file is absent or invalid. The production MSIX remains
unsigned for Partner Center to sign; it never contains the Android APK, signing
keys, or Store credentials.[^store-builder][^store-verifier]

## Android APK

```powershell
cd mobile
npm run typecheck
npm test
npm run apk
```

`npm run signing:setup` creates the local release keystore only when initially
provisioning a build PC. Back up the keystore and password separately. Never
commit `.env`, keystores, passwords, or local signing metadata.[^mobile-manifest][^mobile-builder]

The Android package is a Remote client, not a replacement desktop runtime. Its
profile/authentication model is documented in [Remote service](remote-service.md).

[^desktop-manifest]: Desktop scripts and Electron Builder configuration
[^dev-runner]: Electron development runner
[^standard-builder]: Standard desktop build
[^company-builder]: Company desktop build
[^exe-updater]: Standard EXE GitHub update discovery and verification
[^git-runtime]: Git executable resolution
[^vite-config]: Renderer build chunks and test timeout
[^store-builder]: Microsoft Store MSIX build
[^store-verifier]: Microsoft Store MSIX verifier
[^mobile-manifest]: Android scripts
[^mobile-builder]: Android APK build and verification
