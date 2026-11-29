---
type: Product Behavior
title: Workspace interactions
description: "Entry point for desktop workspace behavior: Screens, tabs and splits, runtime state, transcript storage, files and Git, settings and notifications, with links to the sidebar, Project Board, terminal and chat documents."
tags:
  - ux
  - workspace
  - sessions
status: stable
last_updated: 2026-11-28
stale_after: 2027-02-28
sources:
  - id: app-shell
    resource: ../app/src/App.tsx
    title: "Workspace shell and actions"
  - id: pane-slot
    resource: ../app/src/components/PaneSlot.tsx
    title: "Pane and tab host"
  - id: context-menus
    resource: ../app/src/components/Menus.tsx
    title: "Workspace context menus"
  - id: terminal-file-actions
    resource: ../app/src/lib/terminalFileActions.ts
    title: "Desktop terminal video playback and file reveal actions"
  - id: terminal-video-link-tests
    resource: ../app/src/lib/terminalVideoLinks.test.mjs
    title: "Buffer hit detection, child folder resolution and media action checks without GUI automation"
  - id: chat-delivery-smoke
    resource: ../app/scripts/electron-chat-delivery-smoke.mjs
    title: "Chat steering, completion reservations and keyboard delivery selection"
  - id: codex-steering-cli-smoke
    resource: ../app/scripts/codex-steering-cli-smoke.mjs
    title: "Isolated installed Codex current-turn steering verification"
  - id: file-tree
    resource: ../app/src/components/FileTreePanel.tsx
    title: "File tree panel"
  - id: git-discovery
    resource: ../app/electron/services/git-submodules.mjs
    title: "Child Git repository discovery"
  - id: git-runtime
    resource: ../app/electron/services/git-runtime.mjs
    title: "Installed and bundled Git executable selection"
  - id: git-command
    resource: ../app/electron/services/git-command.mjs
    title: "Scoped Git commands and typed failures"
  - id: git-bundle
    resource: ../app/scripts/bundle-git-runtime.mjs
    title: "Pinned Windows MinGit packaging"
  - id: startup-update-ui
    resource: ../app/src/components/StartupUpdatePrompt.tsx
    title: "Startup EXE update prompt, progress and retry"
  - id: startup-update-service
    resource: ../app/electron/services/startup-update.mjs
    title: "One startup update check and prompt owner per app launch"
  - id: startup-update-smoke
    resource: ../app/scripts/electron-startup-update-smoke.mjs
    title: "Native startup update actions and dismissal verification"
  - id: document-viewer
    resource: ../app/src/components/DocViewer.tsx
    title: "Document viewer"
  - id: agent-settings
    resource: ../app/src/components/AgentsSettings.tsx
    title: "Per-tool settings tabs"
  - id: agent-defaults
    resource: ../app/src/lib/agentDefaults.ts
    title: "New session launch defaults"
  - id: settings
    resource: ../app/src/components/SettingsModal.tsx
    title: "Settings surface"
  - id: app-language
    resource: ../app/src/lib/appLanguage.tsx
    title: "Application language preference"
  - id: session-storage-ui
    resource: ../app/src/components/SessionStorageList.tsx
    title: "Session JSONL storage catalog UI"
  - id: session-storage-service
    resource: ../app/electron/services/session-service.mjs
    title: "Session JSONL metadata catalog"
  - id: conversation-store
    resource: ../app/electron/services/conversation-store.mjs
    title: "Per-session conversation store"
---

# Workspace interactions

This is the entry point for how the desktop workspace behaves. The larger
areas have their own documents; this one keeps the rules that span the whole
workspace.

| Area | Document |
| --- | --- |
| Sidebar, search, recent list, filters and session rows | [Sidebar and navigation](sidebar-and-navigation.md) |
| Project Board views, review inbox, layout and waiting states | [Project Board](project-board.md) |
| Terminal settings, link detection and the image viewer | [Terminal view](terminal-view.md) |
| Chat history, composer, model controls, questions and approvals | [Desktop chat view](chat-view.md) |
| Parent/child sessions and project relationships | [Session organization](session-organization.md) |
| Remote and Dashboard web clients | [Remote service](remote-service.md) |

## Contents

* [Screens, tabs, and splits](#screens-tabs-and-splits)
* [Runtime and work state](#runtime-and-work-state)
* [Runtime performance (2026-11-07 source)](#runtime-performance-2026-11-07-source)
* [Session transcript storage](#session-transcript-storage)
* [Startup updates](#startup-updates)
* [Files, Git, and documents](#files-git-and-documents)
* [Settings and notifications](#settings-and-notifications)

## Screens, tabs, and splits

Expand **분할 화면 / Split views** and use a shortcut's item menu or right-click it.
**분할 화면 이름 변경 / Rename split view** saves a descriptive name with the
workspace layout. Unnamed shortcuts show their project and conversation names.
Choose **스크린 해제 / Ungroup screen**
to turn each split pane into an independent screen. Tabs within a pane, including
documents and Git history, stay together. The currently selected pane stays visible;
ungrouping another screen does not switch the current screen. Session processes,
conversations, and pane-specific session pins remain intact. The resulting screens
use the normal saved workspace layout and no longer appear as split shortcuts.

The center workspace uses one layout tree for terminal, document, and Git
history tabs. Dragging can reorder tabs, move a tab to another pane, or create a
split. Moving an agent removes its previous layout placement; the same terminal
cannot be rendered in two panes simultaneously.[^pane-slot]

Separate browser tabs can be active in separate split panes at the same time.
Each pane owns the visibility and bounds of its native browser view, so selecting
or navigating one pane does not blank the browser beside it.[^pane-slot]

Closing a terminal tab changes layout ownership but does not mean “delete this
session.” Process activation/deactivation and tab placement remain separate
operations.

Right-clicking a local session tab offers **Open current project** to open its
own project's root folder in Windows File Explorer. The target comes from the
clicked session, even when another project is selected. Sessions without a
local project folder and SSH sessions omit this action. Document tabs retain
their separate **Reveal in File Explorer** action. The menu closes after the
click, and a failed folder open reports a toast.[^app-shell][^context-menus]

## Runtime and work state

Runtime state and work state are distinct. Starting/recovering describes the
process lifecycle; working/waiting/blocked/done comes from hooks. A completion
highlight clears when the user opens the session or submits new work.

## Runtime performance (2026-11-07 source)

Read-only OS and authenticated host API sampling found intermittent host delay
in the running **1.8.2.05** instance: 25 health reads had a median 2.8 ms,
p95 409.9 ms and maximum 976.3 ms. The machine still had about 34 GB free RAM.
This confirms variable host responsiveness during sampling, not a complete CPU
profile or proof of a single cause for every freeze. No workspace, GUI, session
input, routing settings or installed runtime files were changed.

The current hook log also showed five sessions using a previous host endpoint.
Managed PowerShell and Node helpers now prefer the validated port/token pair
from **their own profile's** `hook-info.json` before sending. Missing or invalid
metadata retains the environment fallback; a host rotating during a failed
request can still use the latest metadata. This avoids waiting on an obsolete
host for every tool event, without mixing credentials from different sources.
SSH-bootstrap helpers always retain environment-based forwarding and do not read
an unrelated remote machine's local metadata, even if a same-named file exists.

Codex's headless terminal model batches adjacent text/ANSI parts, flushing before
viewport-dependent clears and synchronized-frame comparisons and before returning
to readiness consumers. Scrolling, colors, links and the output stream remain
covered by regression checks. An unchanged `readSince` cursor returns no data
without joining the retained scrollback; truncated and old-generation cursors
still receive the required reset.

Isolated Windows/Node measurements on 2026-11-07:

| Workload | Baseline | Current source |
| --- | ---: | ---: |
| PowerShell hook with obsolete environment and a live profile endpoint | 2,475.7 ms, 1 stale request | 508.1 ms, 0 stale requests |
| 150 colored clear/redraw frames, interleaved median of 8 runs | 108.60 ms | 79.97 ms |
| Headless parse calls per redraw frame | 508 | 4 |
| 4,000 unchanged polls of 512,000 retained characters, median of 3 runs | 895.78 ms | 0.41 ms |

These are component benchmarks, not a claimed 26% speedup for the whole app.
`node --expose-gc app/scripts/runtime-performance-bench.mjs` runs only synthetic
headless buffers; an optional saved baseline module path alternates old and new
code in the same process. The hook comparison uses temporary fixture servers and
helpers. Related regression checks cover current/missing/invalid metadata,
Unicode questions, native terminal scrollback, clear ordering and cursor resets.
All 1,885 checks across 233 files passed, including targeted reruns after adding
the missing Git executable to the test environment; the frontend build passed.
The running application was not restarted during diagnosis. These changes are
included in [1.8.2.08](release-1-8-2-08.md) and require the installed app update;
confirmation of intermittent freezes in regular use remains separate.

## Session transcript storage

MultiAgent keeps a metadata-only catalog of local Codex and Claude JSONL
transcripts under Electron user data. Project ownership is derived from each
transcript's `cwd` and session ID instead of the provider's date-based folder
layout. Multiple files with one session ID, including Claude child-agent
records, are grouped into one session total.[^session-storage-service]

Project properties separate overview, current sessions, commands/startup and history
management. History distinguishes currently linked records from past conversations
and supports name/ID/path/tool filtering. Session properties separate basic identity,
launch options and conversation history. Options remain a local draft until explicitly
saved. Both property dialogs use a responsive 1120px layout with fixed actions and
wrapping paths. See [property dialogs](properties-and-usage.md). The history tab exposes the
current record's aggregate size, file count, last modification time, and primary
path. Each panel scrolls independently while dialog actions remain available.
Remote session storage is not scanned.[^session-storage-ui]

Deletion requires confirmation and moves the matched JSONL files to the OS
Recycle Bin. MultiAgent refuses deletion while the associated session has a
live terminal, then removes the deleted paths from its catalog after a
successful move.[^session-storage-ui][^session-storage-service]

## Startup updates

Starting with source 1.8.1.80, a packaged Standard EXE checks for a newer public
EXE in the background after the workspace loads. One window owns the prompt
for the application process, including concurrent windows and React remounts.
**Update now** begins the verified download and shows progress, then uses the
existing close coordinator to save open sessions before installing and
restarting. Failed downloads or cancelled close preparation keep the prompt
open with retry and Later actions. **Later** dismisses the prompt for this
process; the next app launch checks again. A current version, failed check or
offline network shows no startup dialog. Development, packaged smoke, Company
and Store runs do not use this EXE prompt. Manual settings checks remain
available. Native actions and Korean/English prompts were verified at 1280px
and 390px widths.[^startup-update-ui][^startup-update-service][^startup-update-smoke]

See [EXE updates](exe-release-workflow.md) and the
[1.8.1.80 release record](release-1-8-1-80.md).

## Files, Git, and documents

### Inspect a changed line and send review notes

In Desktop Chat, open **View changes** on a response and select `＋` on an added
or deleted line. Write each note, then queue the batch for that same active
conversation. Acedia includes the reviewed text with each location. If an
added line moved or can no longer be located unambiguously, confirm the updated
location before queuing. The conversation's existing queue controls delivery.

On the work board, a current Codex or Claude question can open its choices in
the inspector. The answer stays bound to the displayed conversation and
question IDs. The handoff inspector can recheck an unread queued inbox message
without creating a new request or re-running an uncertain submission.

The new-session dialog can create a separate worktree from the selected local
Git project's current `HEAD`. It creates branch `acedia/session-<id>` beside
the repository under `.acedia-worktrees`. Other sessions keep their current
folders. The worktree starts with committed files and remains available for
review after the session stops.

The right sidebar follows the selected session's effective working folder,
including custom child folders outside the registered project or on another
drive. The header shows its session name and working path. Users can also select
the registered project root or a discovered child Git repository. Folder pins
retain their session target across selection changes and restarts; legacy project
pins retain their project target. Tree caches, expansion and repository choices
are separated by working folder. Files outside the project use a document tab
with an explicit saved root, and document/history selection preserves the session
folder context. See [session folder details](session-organization.md).
The sidebar
filters the file tree, opens the native Explorer location, and exposes Git
changes/history. Filtered folders with no matching descendants are omitted.[^file-tree]

The repository selector also works when the project root itself is not a Git
repository. Discovery includes nested `.git` directories and worktree `.git`
files, while retaining declared submodules (uninitialized ones stay disabled).
The scan skips common dependency, build and Unreal generated folders, does not
traverse directory symlinks, and is limited to 10,000 directories and 200 entries.
Selecting a child scopes both files and Source Control to that repository; the
selection is remembered per project.[^file-tree][^git-discovery]

The 1.8.1.50 EXE update resolves Git from installed executable paths before
falling back to the Windows x64 package's bundled MinGit. Builds verify the
official archive's pinned size and SHA256, include the complete runtime and
licenses, and check that it runs without Git on PATH. The development tree can
also use its local `.build-tools/mingit` cache; no Git binaries are committed.
[^git-runtime][^git-bundle]

On 2026-10-13 the installed 1.8.1.79 Git panel failed with `bad config line 1`:
the bundled `etc/gitconfig` and 15 other bundled Git files contained only NUL
bytes. All 16 files were backed up and restored from the matching unpacked
build after comparison with the SHA256-verified official MinGit archive. The
installed runtime's 374 files then matched the build, and the panel's host
query read ProjectWitch's branch, 26 changes and eight recent commits. The EXE's
embedded archive also contained the correct bytes; isolated NSIS extraction
and copying did not reproduce the damage, so its original cause remains
undetermined. Local evidence and backups are retained under
`output/git-runtime-recovery-20261013-092122/`. Bundle verification now also
parses the packaged system configuration explicitly, without external includes,
so an inherited `GIT_CONFIG_NOSYSTEM` cannot hide this failure. This verification
change is included in source 1.8.1.80; publication is tracked in the
[release record](release-1-8-1-80.md).[^git-bundle]

Git commands trust the selected, canonical worktree only for that invocation,
including submodule/worktree `.git` files and projects opened below the root.
On Windows they enable `core.longpaths` for the same invocation. Acedia does not
write either setting to the user's global Git configuration. Ownership errors,
invalid metadata, missing executables, timeouts, and oversized output remain
query failures instead of being presented as a non-repository.[^git-command]

Source Control keeps query errors and a retry button visible until the next
successful query. Loading disables retry. Switching project/repository removes
the previous rows and selections; older results or errors cannot replace the
new repository's state. The actual Electron Git panel smoke checks error
persistence beyond five seconds, retry, slow queries, and project switching.
[^file-tree]

The 1.8.1.50 update was verified on 2026-10-04: the Electron panel displayed all
34 changes from an existing submodule project with different-owner Git metadata;
the full suite passed 155 files / 1,002 tests, and TypeScript/Vite built
successfully. A Standard unpacked build included verified MinGit and passed the
packaged bridge/Dashboard smoke, including staged files with paths longer than
260 characters and untracked files. The EXE was published and the public updater
verified detection from 1.8.1.48/49, actual downloads, and all asset hashes; see
[the release record](release-1-8-1-50.md). Installation on a running PC uses the
app's Check → Update action.

Markdown renders in the React document viewer, images use the image viewer, and
HTML opens in the isolated embedded browser. Document and Git tabs participate
in the same Screen layout without becoming agents.[^document-viewer]

## Settings and notifications

Settings covers the entire workspace below the window title bar with an opaque
screen. The left navigation contains search and **Back to app**; the selected
category occupies the main content area. There is no centered popup, outer
click-to-dismiss area, or Done button. **Back to app** and Escape restore the
workspace. Covered sessions remain mounted and keep running; their controls are
inert and workspace keyboard shortcuts are suspended. Native browser views stay
occluded until settings (and any nested guide) closes. The SSH guide handles
Escape independently so it does not also dismiss settings.[^settings][^app-shell]

Application display language has its own **Language** navigation tab next to
General. System default, Korean, English, Simplified Chinese, Traditional Chinese
(Taiwan), Japanese, and Spanish apply immediately and persist on this PC.
General contains theme, notification sound, and Desktop Pet settings.

Agents settings has General, Codex, Claude, Antigravity CLI, Qwen, and Cline tabs with keyboard
arrow/Home/End navigation. General owns the usage-bar toggle and installation
status overview. Each tool owns its enabled toggle; Codex contains account
management, Claude contains independent local account management, Qwen contains
region selection, and Cline describes its existing CLI login environment.
Codex and Claude can run different accounts in separate sessions simultaneously;
see [Claude account profiles](claude-accounts.md).

New-session defaults are stored in `multiagent.agentDefaults.v1`. Codex supports
a default local account, Dangerous mode and Alt-screen;
Claude supports a default local account and Dangerous mode; Qwen supports
Dangerous mode. New Session and New Project creation
load these defaults and allow overrides. Existing sessions retain their own accounts and options. Local
Codex and Claude accounts are not applied to SSH sessions. Failed preference writes are
shown as errors rather than reported as saved.

New Session remembers the tool used for the last successfully created session
and each tool's last Dangerous mode choice in
`multiagent.newSessionPreferences.v1`, including an explicit off choice. The next
dialog reads these preferences after reopening or reloading the app. The
remembered Dangerous choice is used only when that tool's **Default Dangerous
mode** setting is **Remember last choice**; **On by default**, which is what an
unconfigured tool resolves to, and **Off by default** ignore it. Tools
without Dangerous mode always submit it as off; disabled/removed tools fall
back to an enabled choice. Child-session creation prefers its enabled parent
tool. Cancelled or failed creation does not replace the remembered choices.
Accounts, Alt-screen and advanced launch options still come from the
per-tool Settings defaults; this preference does not modify those defaults.

Settings govern available tools, hooks, shortcuts, Remote, SSH, appearance,
session defaults, and the conversation-store directory. Moving that directory
uses a verified database migration; resetting returns to the application-data
default. Launch-only settings apply on the next PTY start rather than mutating
an existing process.[^settings][^conversation-store]

The Language page stores the preference in `multiagent.appLanguage.v1` and updates
the document language. System default uses the first supported OS/browser language;
Chinese Hant/Taiwan/Hong Kong/Macau resolves to `zh-TW`, while Hans and other Chinese
locales resolve to `zh-CN`. An explicit script takes priority over the region.
Unsupported languages fall back to English; isolated previews retain Korean.
The catalogs in `app/src/lib/locales/` translate settings navigation, account
management, session/project creation, and common workspace controls. Some legacy
technical help, dynamic messages, and backend errors still use English fallback.
User-entered account/project names and terminal output are not translated.
Electron smoke coverage exercises all four added languages, account-name
preservation, preference persistence across remounts, and switching back to Korean.
[^settings][^app-language]

Completion attention is visual and can also drive desktop/Remote notifications.
Unread completions highlight sidebar conversation rows without a Done badge.
Recent rows retain a green background and outline after three short pulses;
reduced-motion preferences disable the pulses. Sleeping or exiting does not
acknowledge completion. Selecting the conversation, reading its attention item,
or starting new work clears the marker while screen colors remain independent.
Windows alerts follow the saved focus policy and report native delivery errors.
An unfocused owning window requests taskbar attention independently of the
Windows popup toggle, and clears attention on focus. See
[notification conditions and verification](notifications-and-power.md).
Notification state must never be treated as authoritative work completion; hook
state remains the source for activity.

The domain invariants behind these interactions are documented in
[System architecture](system-architecture.md).

### Removed content-worker presets

Acedia 1.8.1.79 removes Acedia's document/HTML worker presets.
Settings, creation dialogs and session properties no longer offer content-worker
routing. Legacy workerSettings values are ignored on load and omitted on save;
launches no longer generate worker role files, force subagent defaults or inject
content-delegation instructions. User-authored project/session instructions,
ordinary model/effort/Fast settings, account routing and native subagent monitoring
remain independent. Previously generated role files are left in place so running
sessions and historical records are preserved. The change applies to subsequent
CLI launches from a build containing this source.[^app-shell]

[^app-shell]: Workspace shell and actions
[^pane-slot]: Pane and tab host
[^context-menus]: Workspace context menus
[^file-tree]: File tree panel
[^git-discovery]: Child Git repository discovery
[^git-runtime]: Installed and bundled Git executable selection
[^git-command]: Scoped Git commands and typed failures
[^git-bundle]: Pinned Windows MinGit packaging
[^startup-update-ui]: Startup EXE update prompt, progress and retry
[^startup-update-service]: One startup update check and prompt owner per app launch
[^startup-update-smoke]: Native startup update actions and dismissal verification
[^document-viewer]: Document viewer
[^settings]: Settings surface
[^app-language]: Application language preference
[^session-storage-ui]: Session JSONL storage catalog UI
[^session-storage-service]: Session JSONL metadata catalog
[^conversation-store]: Per-session conversation store
