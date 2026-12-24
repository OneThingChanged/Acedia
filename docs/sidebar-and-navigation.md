---
type: Product Behavior
title: Sidebar and navigation
description: "Desktop sidebar layout, Quick Search and inline search, project folding, recent list ordering and filters, session row controls, Browser Hub entry, deactivation and deletion."
tags:
  - ux
  - sidebar
  - navigation
  - sessions
status: stable
last_updated: 2026-12-25
stale_after: 2027-02-28
sources:
  - id: app-shell
    resource: ../app/src/App.tsx
    title: "Workspace shell and actions"
  - id: session-lifecycle-actions
    resource: ../app/src/hooks/useSessionLifecycleActions.ts
    title: "Session deletion and runtime lifecycle actions"
  - id: session-restart-smoke
    resource: ../app/scripts/electron-session-restart-smoke.mjs
    title: "Context-menu Restart clicks, session identity and lifecycle failure verification"
  - id: workspace-focus
    resource: ../app/src/lib/workspaceFocus.ts
    title: "Active terminal focus recovery"
  - id: sidebar
    resource: ../app/src/components/Sidebar.tsx
    title: "Workspace navigation and recent conversations"
  - id: sidebar-project-tree
    resource: ../app/src/components/SidebarProjectTree.tsx
    title: "Project folders, SSH machines and session picker"
  - id: sidebar-navigation
    resource: ../app/src/lib/sidebarNavigation.ts
    title: "Recent conversation ordering, scopes and saved preferences"
  - id: sidebar-smoke
    resource: ../app/scripts/electron-sidebar-workspace-smoke.mjs
    title: "Native sidebar actions, persistence, themes and geometry"
  - id: topbar
    resource: ../app/src/components/TopBar.tsx
    title: "Centered Quick Search and native window controls"
  - id: quick-search
    resource: ../app/src/components/QuickOpen.tsx
    title: "Global search, keyboard navigation and input composition"
  - id: pane-slot
    resource: ../app/src/components/PaneSlot.tsx
    title: "Pane and tab host"
  - id: context-menus
    resource: ../app/src/components/Menus.tsx
    title: "Workspace context menus"
---

# Sidebar and navigation

How the desktop sidebar and titlebar let you find, filter and act on projects
and sessions. Split out of [Workspace interactions](workspace-interactions.md);
the Remote and Dashboard equivalents are in
[Remote workspace shell and session navigation](remote-session-navigation.md).

## Navigation and visibility

### Sidebar and titlebar layout

The desktop sidebar header holds collapse/expand and notifications beside the
Acedia brand. The bell opens the existing notification center and displays its
unread count. **Quick Search** sits in the center of the window titlebar and
opens the existing global search dialog with the same configured shortcut
(default Ctrl+K). The command's persisted ID remains `quick-open`. The titlebar
reserves space for native window controls and contains no duplicate brand,
sidebar toggle or notification button.[^topbar][^quick-search]
**New conversation**, **All conversations**, **Browsers**, and **Project board**
sit below the header, with an inline **Search sessions and projects** input
below New conversation. Projects form a compact folder/SSH
navigation tree. Clicking a project toggles its inline conversation list and
scopes the recent-conversation list to that project. Clicking it again folds
the inline list while keeping that scope; **All conversations** or the scope's
**All** link returns to the global recent list. Folding a project or its parent
folder does not hide conversations from the recent list.
Split views have a separate, initially collapsed section. Archived conversations
stay in the footer while the middle list scrolls; the footer is absent when there
are no archived conversations. Settings open from the window's top-right button.
Multi-account
usage remains in the existing bottom status bar, with no sidebar account card or
routing status. The sidebar header uses the application's Acedia icon and owns
the collapse/expand button; the window titlebar omits duplicate brand/navigation
controls.

### Split colors and provider logos

Each numbered split screen has a palette color. Its icon, S number and selected
row use the same color as the left rail and S badge of its member conversations
in recents, expanded projects and search results. Colors follow screen numbers
and the six-color palette repeats after S6. Renaming a screen preserves its
number/color; removing a screen can renumber the remaining screens. Status dots
keep their work-state meaning, and S numbers remain visible independently of
color. The light theme darkens the small colored labels for contrast.

Codex and Claude conversations show their dedicated SVG logos before the title,
including expanded projects, search results, archived conversations and the
session picker. Provider names remain available through the logo tooltip and
accessible name. Logos are bundled locally; other providers retain their existing
symbols. See [1.8.1.72](release-1-8-1-72.md) for asset provenance and verification.
The approved [interactive HTML draft](mockups/sidebar-workspace.html) remains
available as a design reference.[^sidebar][^sidebar-project-tree]

### Search scope, paths and selection

Typing in the inline search replaces the visible browse list with grouped
project and session results across the catalog, independently of the selected
project and All/Active/Sleeping filter. It searches names, local/remote paths,
virtual folder names and session providers using metadata; it does not load
conversation transcripts. Archived sessions stay in the archive dialog and
sessions owned by another window remain visible but unavailable. Matching names
are highlighted. Empty projects are searchable and retain their New conversation
action when opened.[^sidebar][^sidebar-navigation]

Both the sidebar and Quick Search accept pasted project or session working
paths, including `G:\AI\01_GameDev\Unreal\PureProject\NiagaraLab`. Matching
ignores case, treats `\` and `/` as equivalent separators, and removes surrounding
quotes and trailing separators. A project path also finds its sessions even
when their working folders differ. Quick Search includes local and remote paths
for both kinds of result; pasted paths use contiguous matching rather than fuzzy
character matching. `/ build` remains the document-search shortcut.[^sidebar-navigation][^quick-search]

Selecting a project clears the query, selects All, opens the project section,
unfolds its machine/folder/project and focuses that project row. Other projects
retain their fold state; later catalog updates do not reopen the revealed
project. Selecting a session clears the query and uses the existing session
selection path. Up/Down moves between enabled results, Enter opens a result,
and Esc or the clear button restores the browse filter, scope and scroll
position. The browse tree stays mounted during search, and typing/canceling
does not replace the conversation composer or its draft. Both search surfaces
ignore selection keys during IME composition.[^sidebar][^sidebar-project-tree][^quick-search]

### Drag text selection policy

Desktop windows disable native drag text selection by default across navigation,
including both sidebars, file/repository rows, toolbars, dialogs and detached
board windows. This is a CSS policy rather than a global pointer/keyboard
interceptor: row selection, drag/reorder, links and scrolling keep their existing
handlers. Text inputs, textareas and contenteditable editors remain selectable;
conversation text/code, tool output, document contents and terminal selection
remain available for deliberate copying. Browser pages hosted in separate native
views are outside this workspace CSS policy.

### Project folding and inline conversations

Each project starts folded on first use. Its expanded state is saved separately
from the session picker's expansion and restored after reopening; selecting a
conversation or receiving session updates does not reopen a deliberately folded
project. Several projects can remain open at once. Inline conversations use
compact, indented title rows with status dots, selected state, completion
highlights, split badges and the existing conversation menu; they sort by sidebar pin and recent
visit time and omit archived entries. Pointer selection and Enter/Space open the
same conversation as the recent list, respecting sessions in use in other
windows. Hover/focus shows a chevron on the project icon and exposes its menu
and **New conversation** button. The new-conversation button expands that
project and opens its existing creation flow; an empty project also offers
**Start a conversation**. Project-only navigation changes do not start or stop
terminal processes.[^sidebar][^sidebar-project-tree][^sidebar-navigation]

### Recent order, pins and archive

Recent conversations sort by the last time the user opened them, falling back
to creation time; background progress does not reorder the list. Sidebar pins
appear first, followed by Today, Yesterday, This week and Earlier. A name-sort
toggle is also available. Sidebar pins are independent of terminal-tab pins.
The item menu exposes pin/unpin, rename, archive and the existing session/layout
actions. Archiving hides a conversation from sidebar navigation while retaining
its history, layout and runtime; the footer's Archived conversations dialog can
restore it. Pin/archive flags and visit times survive reopening and synchronize
through the shared session catalog.[^sidebar][^sidebar-navigation][^app-shell]

### Session row hover controls

Active sessions also have an **×** button in recent conversations, expanded
projects and search results. Session screen badges, Dangerous mode markers and
the menu/stop controls appear on row hover or keyboard focus; selecting a row
does not keep those controls visible after the mouse leaves. Hidden controls
take no layout space, giving the session title the full available row width.
Touch devices retain visible controls. The Done badge is removed; unread
completion highlights and the colored screen rail remain visible.
The **×** button immediately deactivates that session and removes
its open pane while retaining the conversation in the catalog; other sessions
keep running. Sleeping or stopped sessions and sessions owned by another window
do not show the button. Double-clicking a session no longer opens rename; use
**Rename** in the right-click or item menu.[^sidebar][^sidebar-project-tree]

### Session restart from menus

Development source on 2026-10-13 adds **Restart** to the session right-click
and item menu in recent conversations and expanded projects. The clicked
session restarts even when another conversation is selected; its pane, Screen
placement and the current selection are preserved. Unopened sessions restart
in the background. Restart interrupts current work. Starting/recovering sessions,
overlapping requests and sessions owned by another window are blocked.
[^context-menus][^session-lifecycle-actions]

For local Codex/Claude, the host verifies a known conversation ID, group pin,
account and routed owner before stopping the process, captures its latest
model/effort/Fast settings, then resumes that exact conversation. Model-change
restart continues to require completed work; the context-menu action explicitly
allows interruption. Preparation failure leaves the existing terminal view in
place. A launch failure reports an error with saved history available for retry.
An isolated Electron fixture uses actual right-click/Restart pointer input and
checks target identity, settings/history, duplicate clicks, failed preparation,
ownership and sleeping sessions. Host calls in that UI fixture are mocked, so
it does not interrupt a user's real CLI. Evidence is in
`output/session-context-restart-smoke.log` and `output/session-restart-smoke/`.
The feature is published in [EXE 1.8.1.82](release-1-8-1-82.md).
[^session-restart-smoke][^app-shell]

Focused model, launcher, IPC, HTTP, activation-broker, menu and window-ownership
verification passed **127 checks in seven files**. TypeScript and the frontend
Vite build passed; the existing large-chunk warning remains. These checks are
recorded in `output/session-restart-focused-tests.log` and
`output/session-restart-frontend-build.log`.

### Recent list filters

The recent-list filters offer **All / Active / Sleeping**, with counts for the
selected project scope, excluding archived entries.
Active includes running,
starting, recovering, working, and question/permission-waiting sessions.
Sleeping means the steady blue, deferred session that can start or resume when
selected; it has no active process. Never-started, explicitly deactivated,
exited, and unreachable entries remain available in All. **Hide idle sessions** hides gray idle entries in the
project and recent lists. A green running session stays visible even when the
CLI is waiting for input or has no recent activity signal. The separate
**Hide sleeping sessions** button hides sleeping entries and switches the
Sleeping filter back to All. Favorites and search ignore these toggles.[^sidebar]

In the 2026-10-27 source update, Active hides sleeping, stopped, exited and
never-started descendants by default. Right-click a parent session and choose
**Show sleeping and stopped children** or **Hide sleeping and stopped children**.
The choice is saved per parent and applies to both project and recent trees;
nested parents can override it. Active children and the ancestors needed to
connect them remain visible. All, Sleeping and search retain their existing
results. This changes visibility without starting or stopping a process or
changing status counts. See [session organization](session-organization.md).

Projects, virtual folders, and machines with no matching sessions are hidden
under Active or Sleeping. An empty result offers a reset to All. The selected
status survives reopening the app; the previous active-only preference migrates
to Active. Split shortcuts remain available independently of status. Global
Quick Search searches sessions and projects independently of the recent-list
filters. Filtering and folder/project collapse change
visibility without deleting or activating sessions.[^sidebar]

### Dashboard and Remote filters

The shared Dashboard/Remote sidebar uses these same All/Active/Sleeping categories,
with global counts and a browser-local saved selection. Search stays within the
category; empty results can reset to All. See [Remote session filters](remote-session-navigation.md#session-filters)
for state projection and source validation.

### Sidebar width and collapsed rail

The sidebar collapses to a 66px navigation rail and resizes from 244px to 360px,
with a saved default of 286px. Drag the edge or focus it and use Left/Right to
resize. Quick Search and New conversation show the user's configured shortcuts.
The inline field is hidden in the collapsed rail; global Quick Search remains
available in the titlebar and by shortcut. The
header actions also remain available in the collapsed rail. The sidebar follows
the current application theme. The Electron sidebar smoke uses a separate
profile and checks pin/archive/restore, scopes, independent project folds,
project menus/new conversations, nested pointer/keyboard selection, direct session
stop from project/recent/search rows without deleting history or selecting a
background session, context-menu-only rename, Quick Search,
notifications, split rename/ungroup, collapse/resize, settings, reload and
800–1440px layouts. IPC is simulated: no real terminal processes or user
accounts are used. Source validation for project folding passed 33 focused
sidebar/navigation tests, TypeScript checking and the native sidebar smoke;
captures are in `output/sidebar-workspace-app/`. Project folding is recorded in
the [1.8.1.65 release notes](release-1-8-1-65.md). The later search implementation
and verification are recorded in the [2026-10-08 UX review](chat-ux-review-2026-10-08.md).
[^sidebar][^sidebar-smoke]

### Browser Hub and background tabs

A fixed Browser Hub entry sits above the project tree and reports the global
browser count. Opening it preserves the active Screen layout but replaces the
center surface with tabs for every application-owned browser, including parked
background tabs. Selecting a session or Screen, or opening a project document
or Git history, returns the center surface to the preserved session layout.
Browser creation and closure in the Hub update every workspace window through
the main-process browser catalog.[^app-shell][^sidebar]

Agent research and automation create background browser tabs on the hidden host;
opening a page does not create a visible split. Only an explicit user display
request connects the existing tab to the workspace. These connection requests
prepare the owning Screen's browser layout
while preserving the user's current Screen, selected pane and tab. Repeated
requests retain existing placement, including a browser moved to another Screen
or workspace window. Browser Hub/tab clicks and explicit user opens still select
the requested browser. See [embedded browser connections](embedded-browser-mcp.md#showing-a-browser-beside-chat).
[^app-shell]

### Deactivation and sleeping state

The session menu's Deactivate action stops its live PTY. Permanent session
deletion is a separate confirmed action from that menu. Project
creation can create an initial session using the tool and dangerous-mode choice
made in the creation flow.[^app-shell]

After a full restart, saved Screen layouts appear without starting processes.
Only previously activated or already-standby sessions have a steady blue Sleeping dot;
never-started and explicitly deactivated sessions remain gray/inactive.
Standby eligibility is persisted separately from the allocation guard, so an
unclicked standby session stays blue through repeated restarts. Explicit
deactivation clears that eligibility. Selecting a session, tab, or pane
starts only that session; merely displaying other panes in a split does not
start their processes. Sleeping entries appear under All or Sleeping and are
excluded from Active. Returning from the tray reconnects sessions confirmed live by
the host and keeps the others dormant.[^app-shell][^pane-slot][^sidebar]

### In-app deletion confirmation

Project, project-folder and session deletion use in-app confirmation instead
of blocking native dialogs. Deletion-blocked notices also remain in the
renderer. Context-menu and drag backdrops are cleared before confirmation;
asynchronous PTY cleanup must not clear a new menu opened in the meantime.
The surviving pane's deferred terminal focus and deletion focus restoration
both respect open modals, menus, inputs, selects and editable controls.
Confirmation rechecks ownership and guards against duplicate deletion requests.
Layout state and imperative refs advance together. The Electron deletion smoke
checks cancellation and confirmation with real pointer input and native select
keyboard interaction, in addition to React lifecycle assertions.
[^session-lifecycle-actions][^workspace-focus]

[^app-shell]: Workspace shell and actions
[^session-lifecycle-actions]: Session deletion and runtime lifecycle actions
[^session-restart-smoke]: Context-menu Restart clicks, session identity and lifecycle failure verification
[^workspace-focus]: Active terminal focus recovery
[^sidebar]: Workspace navigation and recent conversations
[^sidebar-project-tree]: Project folders, SSH machines and session picker
[^sidebar-navigation]: Recent conversation ordering, scopes and saved preferences
[^sidebar-smoke]: Native sidebar actions, persistence, themes and geometry
[^topbar]: Centered Quick Search and native window controls
[^quick-search]: Global search, keyboard navigation and input composition
[^pane-slot]: Pane and tab host
[^context-menus]: Workspace context menus
