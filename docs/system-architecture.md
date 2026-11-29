---
type: Architecture
title: System architecture
description: "Production process boundaries, workspace domain model, layout invariants, persistence, and IPC extension rules."
tags:
  - architecture
  - electron
  - ipc
  - layout
status: stable
last_updated: 2026-11-28
stale_after: 2027-02-28
sources:
  - id: electron-main
    resource: ../app/electron/main.mjs
    title: "Electron main process"
  - id: terminal-launcher
    resource: ../app/electron/services/terminal-launcher.mjs
    title: "Terminal launch preparation and resource ownership"
  - id: chat-submission
    resource: ../app/electron/services/chat-message-submission.mjs
    title: "Chat conversation and question ownership before PTY submission"
  - id: codex-websocket
    resource: ../app/electron/services/codex-websocket.mjs
    title: "Bounded UTF-8 JSON WebSocket transport"
  - id: hook-service
    resource: ../app/electron/services/hook-service.mjs
    title: "Serialized agent configuration updates"
  - id: preload
    resource: ../app/electron/preload.cjs
    title: "Renderer preload bridge"
  - id: main-contract
    resource: ../app/electron/ipc-contract.cjs
    title: "Main-process IPC validation"
  - id: renderer-contract
    resource: ../app/src/platform/ipcContract.ts
    title: "Renderer IPC types"
  - id: shared-types
    resource: ../app/src/types.ts
    title: "Workspace domain types"
  - id: layout
    resource: ../app/src/lib/layout.ts
    title: "Layout tree algebra"
  - id: group-operations
    resource: ../app/src/lib/groupOps.ts
    title: "Screen and tab transitions"
  - id: persistence
    resource: ../app/src/lib/persistence.ts
    title: "Workspace persistence and migration"
---

# System architecture

## Process and trust boundaries

The Electron main process is the privileged owner of filesystem and process
access, PTYs, hooks, HTTP services, updates, notifications, tray lifetime, and
native `WebContentsView` browser instances.[^electron-main]

The normal renderer receives only the preload bridge. Command names and event
names are allowlisted; command arguments are validated again in the main
process. TypeScript IPC declarations improve caller safety but do not replace
runtime validation.[^preload][^main-contract][^renderer-contract]

External HTML does not execute in the trusted workspace renderer. Local preview
and web content use native views with a narrow annotation preload. Remote web
clients talk to desktop-owned services rather than spawning their own PTYs.

## Terminal launch boundary

The main process wires `createTerminalLauncher` to the browser broker, provider
accounts, shell resolver and native PTY implementation. The launcher prepares
the local or SSH command, account environment and hook configuration, then
transfers the running process to `TerminalSessionService`. Preparation errors
release reserved SSH ports; session teardown owns resources after registration.
Generation checks cancel stale launches both before preparation and before
native process creation.[^terminal-launcher]

Project and account-home configuration updates share one serialized merge
queue. All input files in an update are read and parsed before any are written.
Only a missing file is treated as empty; read errors and invalid JSON stop the
update without replacing the affected configuration. This is preflight
validation, not a transaction across multiple filesystem writes.[^hook-service]

## Chat submission and Codex transport boundaries

`createChatMessageSubmitter` checks the active process, conversation and pending
question before delegating paste timing and serialization to `submitPtyMessage`.
It checks ownership again after asynchronous question lookup and before Enter.
Conversation reset confirmation keeps the original process identity while
allowing the conversation ID to change. The main process injects runtime
services and owns transcript-cache invalidation and hook publication.
IPC validation and workspace-window ownership remain in the main process.
[^chat-submission]

`sendCodexJson` serializes one message and passes it to `sendCodexText`, which
owns the UTF-8 byte limit, the socket-buffer limit and text-message
fragmentation. `AccountPoolSession` owns native authentication,
RPCs, account notifications and lifecycle. HTTP decoding and WebSocket transport
share `codex-transport-limits.mjs`; tool-upload limits remain separately bounded.
[^codex-websocket]

## Workspace domain model

A project identifies a working folder and optional SSH target. An agent is a
configured session with a tool, alias, launch settings, and provider resume ID.
Configured state and a live PTY are separate concerns. The content-worker
configuration was removed in 1.8.1.79; saved worker settings are ignored.[^shared-types]

A Screen is stored as a `Group`. Its `LayoutNode` tree contains:

* leaf nodes with an ordered tab list and one active tab;
* horizontal or vertical split nodes with child sizes;
* terminal, document, and Git-history tabs in the same layout algebra.

Validation removes invalid or duplicate agent references, normalizes sizes,
collapses empty splits, and flattens one-child splits. One agent can occupy only
one layout location and one mounted terminal DOM host at a time.[^layout]

Moving a session to a tab or split removes it from the previous location.
Closing a terminal tab detaches it into a solo Screen; deactivation is the
separate action that terminates its PTY. Session-locked Screens reject unrelated
session moves.[^group-operations]

## Persistence and lifetime

Workspace models are versioned and normalized when loaded. Runtime PTY objects,
native browser views, bearer tokens, and process-local service state are never
serialized as workspace data.[^persistence]

Workspace windows may close while the tray-owned process continues. The main
process parks persistent browser views on an invisible host so their shared
profile, tabs, and authenticated loopback broker remain available to agent MCP
clients. Codex, Claude and Qwen PTYs start only after that browser integration
is ready, because a CLI reads its MCP configuration once at startup; other
tools wait for the hook service only. A full exit
uses coordinated teardown and provider resume metadata; see [Session lifecycle
and resume](session-lifecycle-and-resume.md) and [Embedded browser
MCP](embedded-browser-mcp.md).[^electron-main]

## Adding a privileged capability

1. Add a narrowly named command and validate all untrusted arguments in the
   main-process contract.
2. Add the matching renderer type and preload exposure.
3. Implement a capability-specific handler; do not expose generic shell,
   filesystem, or page-JavaScript execution.
4. Add success and rejection tests at the boundary.

Electron is the only desktop host and release target.

[^electron-main]: Electron main process
[^terminal-launcher]: Terminal launch preparation and resource ownership
[^chat-submission]: Chat conversation and question ownership before PTY submission
[^codex-websocket]: Bounded UTF-8 JSON WebSocket transport
[^hook-service]: Serialized agent configuration updates
[^preload]: Renderer preload bridge
[^main-contract]: Main-process IPC validation
[^renderer-contract]: Renderer IPC types
[^shared-types]: Workspace domain types
[^layout]: Layout tree algebra
[^group-operations]: Screen and tab transitions
[^persistence]: Workspace persistence and migration
