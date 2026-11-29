---
type: Playbook
title: Release playbook
description: "Signing, verification, publication, and updater invariants for Standard, Company, Store, and Android artifacts."
tags:
  - release
  - signing
  - updater
status: stable
last_updated: 2026-11-28
stale_after: 2027-02-28
sources:
  - id: desktop-manifest
    resource: ../app/package.json
    title: "Desktop version, scripts, and publish configuration"
  - id: standard-config
    resource: ../app/electron-builder.standard.cjs
    title: "Standard package configuration"
  - id: company-config
    resource: ../app/electron-builder.company.cjs
    title: "Company package configuration"
  - id: store-config
    resource: ../app/electron-builder.store.cjs
    title: "Microsoft Store package configuration"
  - id: store-builder
    resource: ../app/scripts/build-electron-store.mjs
    title: "Microsoft Store MSIX build"
  - id: standard-builder
    resource: ../app/scripts/build-electron-standard.mjs
    title: "Standard build and APK verification"
  - id: mobile-builder
    resource: ../mobile/scripts/build-apk.mjs
    title: "Signed Android build"
  - id: runtime-variant
    resource: ../app/electron/runtime-variant.cjs
    title: "Runtime update-provider separation"
  - id: exe-updater
    resource: ../app/electron/services/github-exe-update.mjs
    title: "Standard EXE manifest and download verification"
---

# Release playbook

This playbook defines the invariants that every release must keep. Step-by-step
procedures live with their channel:

* Standard EXE on GitHub: [EXE and Store channels](exe-release-workflow.md).
* Microsoft Store: [Store release workflow](store-release-workflow.md) and
  [Store release automation](store-release-automation.md).
* Build mechanics without publication: [Development and build](development-and-build.md).

The Standard channel changed on 2026-09-10 from an owner-only local build to the
public GitHub EXE channel. Sections of older records that describe a local
developer updater or a Store-only public channel are history, not procedure.

## Artifact model

| Channel | Artifacts | Updates through |
| --- | --- | --- |
| Standard EXE | `Acedia-Setup-X.Y.Z.R-x64.exe`, its `.blockmap`, `latest-exe.json` | Public GitHub Release of `OneThingChanged/Acedia` |
| Company | `AcediaCompany-Setup-X.Y.Z.R-x64.exe`, blockmap, `latest-company.yml` | Electron Updater on its private GitHub channel |
| Microsoft Store | x64 MSIX signed by Microsoft after certification | Microsoft Store |
| Android | Signed APK plus non-secret verification metadata | Bundled in the Standard installer and served by Remote |

Portable executables are intentionally excluded. The Standard installer and its
`latest-exe.json` must come from the same build.[^desktop-manifest][^standard-config][^company-config][^store-config]

## Secrets and signing

Android keystores and passwords live outside Git. Public certificate
fingerprints and artifact hashes may be published; private keys and
credential-bearing `.env` files may not.

The Windows pipeline does not configure a trusted Authenticode certificate. The
Standard updater verifies the installer's file name, version, size and SHA-256
against `latest-exe.json`; Company's Electron Updater verifies the SHA-512 in its
YAML manifest. Neither replaces code signing, and Windows may still show an
unknown-publisher warning. Do not describe a Windows artifact as code-signed
unless `Get-AuthenticodeSignature` independently reports `Valid`.[^exe-updater]

The Store upload MSIX is intentionally unsigned and receives Microsoft's
signature after certification. Never publish or upload the locally signed
development MSIX.

The Standard desktop build verifies the Android package name, architectures,
APK hash, and certificate fingerprint before copying the APK into the release
staging directory. Verification failure stops the build. A `--desktop-only`
build reuses an already verified APK and records its version as
`bundledMobileVersion` in the manifest.[^standard-builder][^mobile-builder]

## Release request scope

A request to **deploy live** ("라이브 배포") means the Git repository and the
GitHub Release channel only. It does not authorize a Store MSIX build,
verification, Partner Center upload, or certification submission. Microsoft
Store delivery starts only after a separate, explicit Store deployment request.
When both are requested, each channel is verified and executed independently.

Product versions use four parts, `X.Y.Z.R`. Small fixes and improvements
increment only `R`, once per Git commit containing the change, and the version
update belongs in that same commit. Rebuilding or re-verifying a commit does not
increment the version. npm compatibility versions keep `X.Y.Z`; desktop product
metadata, installer names, and Android `versionName` keep all four parts.
Increment Android `versionCode` whenever a new APK is produced.

Channel constraints differ. The Standard EXE updater compares all four parts.
Company's updater metadata uses three-part semver. Store versions must end in
`.0` and be higher than the version already in Partner Center, so a Store
release is promoted to the next `X.Y.Z.0`. A fourth-digit revision alone never
authorizes a Company or Store publication.

## Standard EXE release

Follow [EXE and Store channels](exe-release-workflow.md). The invariants are:

1. Update the version and run the source checks from `app/`:

   ```powershell
   npm test
   npm run build
   npm run electron:smoke
   ```

2. Build with `npm run release:build:github -- --desktop-only`, or without the
   option when a new signed APK ships in the same release.
3. Run the packaged checks and record the Windows signature status explicitly:

   ```powershell
   npm run electron:packaged-smoke
   npm run electron:packaged-lifecycle-smoke
   Get-AuthenticodeSignature .\electron-dist\Acedia-Setup-X.Y.Z.R-x64.exe
   ```

4. Commit and push the source, create the `vX.Y.Z.R` release as a draft, upload
   the installer, blockmap and `latest-exe.json`, verify them, then publish it
   as a stable release. Reject stale files from another version before upload.
5. Download the published assets through their public URLs and verify hashes,
   the manifest, the installer version, and update detection from an earlier
   installed version.

Publishing a release does not install it anywhere. Updating the user's own
installation and confirming retained data are separate checks.

## Company release

Company keeps its explicit build and packaged checks:

```powershell
npm run electron:dist:company
npm run electron:company-packaged-smoke
npm run electron:company-packaged-lifecycle-smoke
Get-AuthenticodeSignature .\electron-dist\company\AcediaCompany-Setup-X.Y.Z.R-x64.exe
```

It rejects external Remote and tunnel operations and never contains the APK.
A Standard or Store request does not publish Company artifacts.

## Microsoft Store release

The Store channel is built and submitted separately from GitHub releases. A
Store release never produces or consumes GitHub updater manifests, APKs or
GitHub releases. Partner Center fields, `runFullTrust` text and certification
follow-up are in the [Microsoft Store release guide](microsoft-store-release-guide.md).

1. Start with `node app/scripts/release-store.mjs doctor --online` to confirm
   credentials, tools and the current submission. Do not cancel or overwrite a
   submission that is in certification.
2. Run `npm run release:store -- deploy --notes <JSON> --background` from `app/`
   with Korean and English release notes. The runner preserves the working tree,
   builds from its own isolated source commit, and promotes the version to
   `X.Y.Z.0`.
3. The runner builds and verifies the production MSIX, runs the packaged smokes
   and WACK, uploads only the verified package, and submits it. A missing
   credential, a failed check or an uncertain submission result stops the run
   before submission.
4. Report accepted, in certification, published and installation-verified as
   different states. An API status of `Published` does not prove that a Store
   installation or update works; verify the version, retained data, and
   terminal, browser and Remote behavior from a Store install.

## Updater rules

Standard, Company, and Store update providers must never cross.[^runtime-variant]

* Standard reads `latest-exe.json` from stable releases of the official
  repository only. Draft and prerelease entries, and releases without an EXE
  manifest, are never selected. A file name, version, size, SHA-256 or tag URL
  mismatch blocks installation.[^exe-updater]
* Company continues to use Electron Updater with its private YAML and blockmap
  channel and derived three-part semver.
* Store disables Electron Updater and delegates acquisition and updates to
  Microsoft Store. It must be built from the exact Partner Center identity file,
  and its settings page only opens the Store product page.[^store-builder]

EXE and Store installations keep separate install identities and update paths
but share one user profile, so only one of them runs at a time. See
[Shared user data](shared-user-data.md).

Do not publish a manifest before its binary exists at the referenced URL. Do
not mark a partial release Latest. A release is complete only after installation
and update paths have been checked from published assets, not just local output.

[^desktop-manifest]: Desktop version, scripts, and publish configuration
[^standard-config]: Standard package configuration
[^company-config]: Company package configuration
[^store-config]: Microsoft Store package configuration
[^store-builder]: Microsoft Store MSIX build
[^standard-builder]: Standard build and APK verification
[^mobile-builder]: Signed Android build
[^runtime-variant]: Runtime update-provider separation
[^exe-updater]: Standard EXE manifest and download verification
