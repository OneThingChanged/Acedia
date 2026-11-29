# OneThingChanged Acedia

**English** | [한국어](README.ko.md)

[![Version](https://img.shields.io/github/v/release/OneThingChanged/Acedia?label=version&color=blue)](https://github.com/OneThingChanged/Acedia/releases/latest)
[![License: Personal Use](https://img.shields.io/badge/license-Personal_Use%20%2F%20Permission_Required-purple)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-lightgrey)](https://github.com/OneThingChanged/Acedia)

**One workspace for every AI agent terminal.** Acedia runs and organizes multiple AI-agent CLI sessions — Claude Code, Codex, Qwen, Cline — as project-scoped tabs and split panes in a single Windows desktop app, with hook-based status detection, session resume, a chat view, remote phone access, and token-usage tracking.

Instead of juggling a pile of terminal windows, you register each project once, then launch named sessions inside it — switching, splitting, and monitoring everything from one window.

---

## Features

### Sessions & Layout
- **Independent project board window** — grouped project/session trees, separate current work and persistent result review, a question/error/result inbox, stable filtering and observed message-read references. Claude background-agent waiting has a light-purple orbit and count in the sidebar and board. See [Organization](docs/session-organization.md).
- **Project-first workflow** — register a project folder, then create aliased sessions under it in the collapsible sidebar tree
- **Project relationship board** — connect or detach parent projects, reference folders across branches, and arrange cards with drag, pan, zoom and undo. Shared settings apply on the next launch while conversations remain independent. See [Organization](docs/session-organization.md).
- **Session status filters** — choose All, Active, or Sleeping below sidebar search. Blue Sleeping sessions wait to start or resume; search stays within the saved filter and hides projects without matches. See [workspace navigation](docs/sidebar-and-navigation.md#navigation-and-visibility).
- **Compact project and session creation** — arrange the basic settings across the dialog, expand worker and advanced options when needed, and keep Create/Cancel visible on smaller screens. See [session creation](docs/session-creation.md).
- **Tabs & nested splits** — horizontal/vertical panes, 5-zone drag-and-drop (center = merge as tab, edges = split), resizable splitters
- **Open current project** — right-click a local session tab to open its project folder in Windows File Explorer, including when another project is active
- **Highlighted terminal paths** — click the highlighted path without including adjacent Korean particles; Korean folder names and wrapped paths remain supported
- **Screens** — every session belongs to exactly one split group; sidebar summaries like `Screen 1 (A+B+C)` jump straight to that layout
- **Session management** — restart, deactivate (kill the PTY but keep the session), rename, relink to the latest on-disk session, pin a group to specific session IDs

### Agent Status & Notifications
- **Working/done detection** — Claude Code / Codex / Qwen hooks report over a local HTTP channel; every session shows a live status dot (idle / starting / running / working / exited)
- **Completion alerts** — in-app toast, Windows notification, and a configurable sound (system sound / custom file / off)
- **Desktop Pet** — an always-on-top, non-focusable mascot showing idle/working/done, running & completed counts, and the latest prompt; click to jump to the session

### Chat View
- A readable conversation view alongside the raw terminal (for transcript-based tools): provider-labelled assistant cards, chronological tool groups with status, structured Markdown, and a jump-to-latest control
- Per-session SQLite history restores prior conversation blocks after restart, pages older turns on demand, and catalogs referenced output files without mixing agents
- Composer with `/` command and `@` file autocomplete, clipboard-image paste, large-paste collapsing, message queueing while the agent works, Esc to cancel
- Codex async questions stay visible during ongoing work, with choices or free-text answers and a guarded connection to the native question form.

### Session Resume
- `SessionStart` hooks capture each tool's session ID; reopening a session runs `codex resume <id>` / `claude --resume <id>` automatically
- Scrollback snapshots restore the terminal view after an app restart
- **Relink to current session** recovers a lost resume target by scanning the newest on-disk transcript
- Session properties separate identity, JSONL storage, and launch-only options into focused tabs with independent scrolling

### Files, Docs & Git
- **File tree sidebar** — lazy-loaded project explorer with git status badges, find-files filter, and full file operations (new/duplicate/rename/delete/copy path)
- **Source Control view** — branch & ahead/behind, staged vs. changes, per-file +/− counts, commit box, recent commits
- **Document tabs** — Markdown (GFM + syntax highlight), sandboxed HTML, images, and read-only text open next to your terminals; clicking paths in terminal output opens them inline

### Remote Access
- **Remote PWA / Android app** — monitor and nudge sessions over a Cloudflare Tunnel, protected by GitHub login + owner approval; browser Web Push and configured native APK builds can report completion or required answers in the background (standard builds only)
- **SSH remote sessions** — run agents on another machine over SSH; Windows remotes get full status dots and resume via a reverse hook tunnel

### Monitoring & Usage
- **Local dashboard** (`127.0.0.1:4421`) — live sessions, hook state, project docs, and token usage on one web page
- **Usage tracking** — transcript JSONL parsed into SQLite; per-project/session token stats with charts
- **Account rate limits** — Codex (transcript) and Claude (OAuth usage endpoint) limits in the status bar, with warning colors at 70%/90%
- **Resource manager & Ports monitor** — per-session CPU/memory process tree, and open TCP ports attributed to projects

### Productivity
- **Quick Open** (`Ctrl+K`) — projects, sessions, Screens, docs, and commands in one search
- **Attention Center** — unread waiting/blocked/completed items that jump to the session
- Customizable keyboard shortcuts, four themes (Soft / GitHub / Warm / Light), multi-window, always-on-top
- Separate updates by build: EXE installs update from GitHub Releases using four-part versions; Store installs are updated by Microsoft Store. Both channels share user data, with one active channel per profile. See [shared data and migration](docs/shared-user-data.md).

## Supported Agents

| Agent | Status hooks | Session resume | Chat view |
|---|:---:|:---:|:---:|
| Claude Code | ✅ | ✅ (`--resume`) | ✅ |
| Codex | ✅ | ✅ (`resume`) | ✅ |
| Qwen | ✅ | — | ✅ |
| Antigravity CLI | — | — | — (terminal-only) |
| Cline | — | — | — (terminal-only) |
| Shell only | — | — | — |

Any CLI works in **Shell only** mode — you get the terminal without hooks, resume, or chat.

## Requirements

**Runtime:** Windows 10/11, plus the agent CLIs you plan to use (`claude`, `codex`, … on PATH)

**Development:**

| Tool | Version |
|---|---|
| Node.js | 24.22.1+ on the 24.x line, or 26.12.1+ on the 26.x line |
| Visual Studio 2022 Build Tools | "Desktop development with C++" workload |
| PowerShell | 7+ recommended (falls back to 5.1) |

## Quick Start

```bash
cd app
npm install

npm run electron:dev    # Electron shell (dev, HMR on port 4420)
```

### Build & Test

```bash
npm test                       # vitest unit/integration tests
npm run security:audit         # all dependencies, including the shipped Electron runtime

npm run electron:dist          # Electron installer (standard)
npm run electron:dist:all      # Electron standard + company
```

Electron installers, blockmaps, and updater manifests land in `app/electron-dist/`.
Standard Electron packaging requires an external release-signed Android APK plus its
allowed certificate SHA-256 in `MULTIAGENT_MOBILE_APK_PATH` and
`MULTIAGENT_ANDROID_CERT_SHA256`; it fails before packaging rather than bundling a
source-tree or debug APK. Company packaging remains APK-free.

## Build Variants

| Variant | Identifier | Remote PWA / Tunnel |
|---|---|---|
| **standard** | `com.jintae.multiagent.electron` | ✅ included |
| **company** | `com.jintae.multiagent.company.electron` | ❌ removed (UI and backend) |

The variants share the same code and product version while keeping identifiers, data, updater channels, and Remote availability separate. Release verification and update procedures are documented in [docs/release-playbook.md](docs/release-playbook.md).

## Project Structure

```text
├─ app/                    # Desktop app
│  ├─ src/                 # React 19 + TypeScript renderer
│  ├─ electron/            # Production main process + services (node-pty)
│  ├─ assets/              # Electron packaging assets
│  └─ scripts/             # Build / release scripts
├─ docs/                   # OKF v0.2 project knowledge
├─ SETUP.md                # Setup guide
└─ LICENSE                 # Personal use / organization permission
```

## Documentation

The canonical OKF v0.2 knowledge index is [`docs/index.md`](docs/index.md):

- [product-overview.md](docs/product-overview.md) — product goals, runtime shape, capabilities, and variants
- [system-architecture.md](docs/system-architecture.md) — Electron boundaries, workspace model, layout, and IPC
- [workspace-interactions.md](docs/workspace-interactions.md) — workspace behavior entry point, with guides for the [sidebar](docs/sidebar-and-navigation.md), [Project Board](docs/project-board.md), [terminal](docs/terminal-view.md) and [chat](docs/chat-view.md)
- [remote-service.md](docs/remote-service.md) — authenticated Remote PWA and Android access, with guides for [chat](docs/remote-chat.md), [session navigation](docs/remote-session-navigation.md) and [documents and media](docs/remote-documents-and-media.md)
- [session-lifecycle-and-resume.md](docs/session-lifecycle-and-resume.md) — PTY lifecycle, hooks, cancellation, and provider resume
- [local-dashboard.md](docs/local-dashboard.md) / [usage-accounting.md](docs/usage-accounting.md) — local Dashboard and usage accounting
- [development-and-build.md](docs/development-and-build.md) / [release-playbook.md](docs/release-playbook.md) — development, packaging, signing, and publication
- [exe-release-workflow.md](docs/exe-release-workflow.md) / [store-release-workflow.md](docs/store-release-workflow.md) — EXE and Microsoft Store release procedures
- [known-limitations.md](docs/known-limitations.md) — confirmed constraints and review triggers

## License

The [Acedia Personal Use and Organization Permission License 1.1](LICENSE) permits free personal, non-commercial use and private modification. Redistribution of original or modified copies and any organization or business use require prior written permission. Earlier MIT grants and third-party rights continue to apply. See [usage conditions and license boundaries](docs/licensing.md).

Privacy information is available in [PRIVACY.md](PRIVACY.md).
