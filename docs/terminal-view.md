---
type: Product Behavior
title: Terminal view
description: "Terminal settings, Qwen synchronized output, path and URL link detection in terminal output, deep-path performance, and the shared image viewer and context menu."
tags:
  - ux
  - terminal
  - links
status: stable
last_updated: 2026-11-28
stale_after: 2027-02-28
sources:
  - id: terminal-links
    resource: ../app/src/lib/terminal.ts
    title: "Terminal path matching and pointer ranges"
  - id: terminal-links-smoke
    resource: ../app/scripts/electron-terminal-links-smoke.mjs
    title: "Native terminal link pointer verification"
  - id: terminal-path-service
    resource: ../app/electron/services/terminal-path-service.mjs
    title: "Local filesystem and file URL resolution"
---

# Terminal view

Behavior of the xterm-based terminal view: settings, output handling and how
paths in terminal output become links. Split out of
[Workspace interactions](workspace-interactions.md). Chat behavior is in
[Desktop chat view](chat-view.md).

## Contents

* [Terminal settings](#terminal-settings)
* [Qwen synchronized output](#qwen-synchronized-output)
* [Highlighted path boundaries](#highlighted-path-boundaries)
* [Deep-path terminal freeze (2026-11-14 source)](#deep-path-terminal-freeze-2026-11-14-source)
* [Hard-wrapped terminal path recovery](#hard-wrapped-terminal-path-recovery)
* [File URL, video and multi-path links](#file-url-video-and-multi-path-links)
* [Image viewer and context menu](#image-viewer-and-context-menu)

## Terminal settings

The Terminal settings panel controls font, size, line height, cursor, scrollback,
selection copying and right-click pasting for local and SSH terminal views.
Preferences retain the legacy font-size value, share the Ctrl+wheel setting,
update existing views across windows and apply to new terminals. Lower scrollback
limits can trim screen history without deleting stored conversations. See the
[settings roadmap](settings-expansion-roadmap.md) for defaults, scope and validation.

## Qwen synchronized output

Source 1.8.1.82 enables Qwen's synchronized-output capability for local sessions.
The host forwards a complete repaint as one segment to desktop and Remote
terminals, including nested Qwen/Ink redraw boundaries, so a partial erase does
not briefly replace the visible footer. It preserves colors, cursor movement,
links and the CLI's scrollback semantics. Incomplete frames are released within
100 ms and buffering is bounded to 512 Ki characters; disposal cancels pending
callbacks so they cannot reach a restarted session. Explicit Qwen opt-outs remain
effective and SSH launches do not receive the local capability override.
The [Qwen terminal smoke](../app/scripts/electron-qwen-terminal-smoke.mjs) compares
the intermediate DOM against the old behavior and checks an isolated installed
Qwen 0.25.1 draft and cursor movement without sending a model request. The tested
68 PTY chunks became 31 output segments, with the same final terminal content.
Existing Qwen processes acquire the launch setting after session Restart; the
release publication is tracked in [1.8.1.82](release-1-8-1-82.md).
Since 1.8.2.65, Windows local Qwen sessions in the alternate screen also group
ConPTY's intermediate resize output with Qwen's next synchronized screen erase.
The host releases any buffered bytes after 250 ms if the repaint does not arrive.

## Highlighted path boundaries

Highlighted filesystem paths stop at the ANSI foreground-color boundary. For
example, green `03_Development/GitHub/SubStorage` followed by ordinary `는` opens
`SubStorage`; the particle has no link underline or click action. Hover links and
direct mouse hit detection use the same boundary. Palette and RGB highlights,
Korean folder names (including names ending in `는`), and wrapped paths retain
their full path text. Uncolored paths keep the existing filename matching;
URLs and OSC 8 hyperlinks keep their separate recognition.[^terminal-links][^terminal-links-smoke]

## Deep-path terminal freeze (2026-11-14 source)

Shipped in [Standard EXE 1.8.2.17](release-1-8-2-17.md); apply the host update to use the new scanner.

A reported freeze when selecting the already-running `PW_관리자` terminal exposed
exponential backtracking in the document/image link patterns. Their repeated
directory component also accepted path separators, so an ordinary deep JSON or
video path could spend unbounded CPU time proving that it was not a document
or image. The work ran in the renderer's synchronous link provider/hit detection.

An isolated worker reproduced the old document and image patterns taking about
110–116 ms for a synthetic 12-component path; 18- and 24-component cases hit the
1,000 ms worker deadline. Three separator-dense tokens from the target's recent
indexed blocks, 289–337 characters long, also exceeded that deadline in the old
document pattern. Tokens were read without changing the live database or session;
their original text and conversation contents are not included here.

The specialized link scanners now tokenize once and search the final filename
for the extension, preserving drive prefixes, Unicode, multiple links and
document line/column suffixes. Directory names containing `.md` or `.png` do not
become file links by themselves. The three recorded cases took 0.13–0.58 ms for
both new scanners together. These are component measurements, not end-to-end app
latency or proof that every possible freeze has the same cause.

Validation passed 54 tests in five files covering the scanner, mouse hit
detection, video/file handling, absolute boundaries, wrapped paths and terminal
delivery, plus TypeScript/Vite build. A worker deadline guards 512-component
paths and 128,000-character nonmatching tokens against recurrence. No GUI
automation, active task interruption, conversation cleanup or installed-app
modification was performed. The correction is in source; applying it to the
running application requires a later build/update, after which the user's exact
screen-switch scenario should be checked again.

## Hard-wrapped terminal path recovery

Development source as of 2026-10-13 also recovers parenthesized file paths when
the TUI reserves a right-hand gutter before a hard line break. Both the first
row and the indented continuation open the full path, including long MP4 names.
An explicitly bounded file path retains its continuation when the TUI changes
foreground colors across rows. Ordinary colored paths still stop before adjacent
prose; blank, unrelated or short rows are not joined. The native pointer regression
reproduced the truncated ProjectWitch video as a folder link before the fix and
now opens its full file target from either row. It covers palette/RGB continuations,
reserved padding, existing soft/hard wrapping, Unicode suffixes and file URL/OSC 8
links. The targeted 16 tests and TypeScript check passed. This source change is
included in source 1.8.1.80; publication is tracked in the
[release record](release-1-8-1-80.md).[^terminal-links-smoke]

Standard EXE 1.8.2.24 also recovers extensionless folder paths split by a TUI hard
line break, including the reported `Client/Saved/Recordings/ThreeBuildGameplay/Native24-20261116-QA-…`
prefix. Parentheses, brackets and quoted/code spans provide explicit boundaries;
bare highlighted paths require the same foreground run, a near-edge break and
an indented continuation. Both pointer hit detection and the hover link provider
receive the full path. Explicitly bounded folders, as well as files, survive a
foreground-color change across rows. Blank lines, ordinary prose, separate
absolute paths and distant columns do not become inferred continuations.

The regression uses the real xterm buffer in Node, with no GUI automation. It
checks hard/soft wraps, either-row hits and activation callbacks, three-row image
routing, Unicode cell positions and resolution to a real temporary folder.
Before the change, five cases reproduced the truncated folder target; after the
change, the related path checks pass. Published in [Standard EXE 1.8.2.24](release-1-8-2-24.md); apply the host update to use the correction.

## File URL, video and multi-path links

File URLs such as `file:///C:/Users/name/.codex/generated_images/result.png`
use the local filesystem resolver. Clicking the scheme, drive, or a wrapped
continuation opens the same target; OSC 8 links with a visible label follow the
same routing. Encoded spaces, Unicode and filename characters are decoded once,
including `file://localhost/` addresses. Images outside the project open in the
image viewer, while documents and folders use their existing open actions.

The 2026-11-06 source opens terminal video links (MP4, WebM, M4V, MOV, MKV,
AVI, WMV, MPG and MPEG) with the Windows default media application. Previously
these resolved successfully but fell through to the general file-location action,
so clicking an MP4 did not request playback. Ctrl/Cmd-click reveals the same file
in Explorer. The effective session folder remains the base for relative paths,
including child sessions with their own folders. Other general files retain their
existing reveal behavior. Failed media associations use the existing error toast.
The two reported Akane files were found on disk; 52 targeted non-GUI checks cover
link hit detection, child/parent filename conflicts, modifiers, existing path
resolution and wrapping. These checks do not launch a media application. This is
included in [release 1.8.2.07](release-1-8-2-07.md); updating and restarting the
installed application applies it.

The 2026-10-21 source also separates multiple absolute file links on the same
terminal line. The first drive path previously consumed the following labels
and paths, preventing later links from being recognized independently. Quoted
paths, enclosing punctuation and the next absolute root now bound each target,
while spaces, balanced filename parentheses and UNC paths remain supported.
Hover ranges and direct clicks share these bounds. Twenty absolute-path and
wrapped-path checks pass; the real Electron terminal smoke clicks all three
paths in a Korean-labeled line, with and without ANSI colors. The Chat image
smoke also checks two links in one paragraph at 1280px and 640px.

## Image viewer and context menu

The desktop image viewer supports zoom buttons and the mouse wheel, pointer dragging
to pan, and reset to fit with the percentage button, double click or `0`. The `+`/`-`
keys adjust zoom and Escape closes the viewer. The top-right copy icon copies the
full image as PNG bitmap data, independent of the zoom or visible crop, and reports
copy success or failure. Copy is disabled while loading and during a copy request.
The viewer continues to hide native browser views while open.

2026-10-21 source adds a shared image context menu to desktop Chat thumbnails,
image file cards, the viewer and terminal image links. **Copy image** copies
the original pixels as a PNG bitmap. Normal clicks open the viewer; Ctrl/Cmd-click
on a local image reveals and selects its resolved file in File Explorer. The
same modifier reaches plain paths, `file://` links and labeled OSC 8 links.
Resolution uses the session's effective working folder. Data-only attachments
still support preview and copy, and omit the file-location action.

The menu offers viewer and file-location actions where applicable, stays within
the viewport and appears above the image viewer. Escape closes the menu first;
afterward Escape closes the viewer even when xterm retains keyboard focus.
Right-click does not activate terminal links. Image menus take precedence over
right-click paste on image paths; plain-terminal paste settings remain effective.
Copy failures remain visible in
the menu. No recurring image reads are added to rendering or status updates.

The expanded `electron-image-viewer-smoke.mjs` verifies these interactions in
real Electron at 1280px and 640px, including original 1600×1000 PNG dimensions,
memory-only images and copy failure. Its clipboard and Explorer endpoints are
fixtures. TypeScript, Vite, the existing Chat-files and terminal-links smokes,
and 15 related path/delivery unit checks pass. EXE publication and public
download verification are tracked in [1.8.1.86](release-1-8-1-86.md).

For terminal image links that only show a basename (for example Codex's
`Viewed image desktop-times.png`), the desktop checks up to 5,000 recent chat
blocks for direct `view_image` tool inputs and uses their original path.
Different paths with the same basename produce an explicit ambiguity error.
If no matching tool path exists, the normal file resolver is used. The image
viewer displays the resolved full path under its title. Native OSC 8 links
continue to use their embedded full URL directly.

2026-10-07 source validation covers chat path rendering, blocked URL schemes,
fenced source, output path resolution and IPC contracts, plus real Electron at
1280px/640px for link clicks, zoom, wheel, drag, fit reset, copy payload and failure
feedback. Clipboard delivery is mocked in the UI fixture; this check does not replace
an installed-app clipboard paste test. Publication is recorded in [release verification](release-1-8-1-62.md).
Malformed URLs and missing targets fail without falling back to a shorter path.
HTTP links keep their configured browser behavior.[^terminal-links][^terminal-path-service][^terminal-links-smoke]

[^terminal-links]: Terminal path matching and pointer ranges
[^terminal-links-smoke]: Native terminal link pointer verification
[^terminal-path-service]: Local filesystem and file URL resolution
