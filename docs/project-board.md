---
type: Product Behavior
title: Project Board
description: "Project Board views, session and handoff tables, the review inbox, board layout and visibility, delegated-work and background-agent waiting states, and the board window contract."
tags:
  - ux
  - project-board
  - sessions
  - delegation
status: stable
last_updated: 2026-11-28
stale_after: 2027-02-28
sources:
  - id: board-page
    resource: ../app/src/components/ProjectBoardPage.tsx
    title: "Project Board views, switches and inbox"
  - id: session-table
    resource: ../app/src/components/SessionTableView.tsx
    title: "Session and handoff tables"
  - id: board-service
    resource: ../app/electron/services/project-board.mjs
    title: "Board snapshot, review journal and preferences"
  - id: board-window
    resource: ../app/electron/services/project-board-window.mjs
    title: "Board window lifecycle and command allow-list"
  - id: work-board
    resource: ../app/src/lib/workBoard.ts
    title: "Board state projection"
  - id: board-edges
    resource: ../app/src/lib/boardEdgeRouting.ts
    title: "Connection routing between board cards"
  - id: background-work
    resource: ../app/electron/services/background-work.mjs
    title: "Background-agent and linked job waiting state"
---

# Project Board

What the Project Board shows and how it behaves. Split out of
[Workspace interactions](workspace-interactions.md). Parent/child relationships
and project hierarchy editing are in [Session organization](session-organization.md).

## Contents

* [Session overview tables (1.8.2.18)](#session-overview-tables-18218)
* [Project Board window lifecycle (2026-11-10 source)](#project-board-window-lifecycle-2026-11-10-source)
* [Project Board review inbox (1.8.2.10)](#project-board-review-inbox-18210)
* [Leader waiting for child work (1.8.2.19)](#leader-waiting-for-child-work-18219)
* [Native background-agent waiting (1.8.2.10)](#native-background-agent-waiting-18210)
* [작업 분담과 모델 정책 (2026-10-19, 배포 전 소스)](#작업-분담과-모델-정책-2026-10-19-배포-전-소스)

## 프로젝트 보드 탭 안내 (1.8.2.96)

- **보드**에서 프로젝트별 작업 상태, 위임 관계, 질문과 미확인 결과를 확인한다. 보드 도구의 **계층**에서 부모·자식 관계와 설정 상속을 관리한다. 별도 창의 계층 편집은 작업창으로 연결된다.
- **세션**에서 세션을 선택하면 오른쪽에 수신 큐가 나타난다. 전달 대기와 보류를 구분하고 원문을 확인할 수 있다.
- **메시지**는 최근 전달 기록을 보여 준다. 전달 대기, 보류, 실패·확인 필요, 원문 읽음으로 필터링하고 기록을 선택해 발신자와 수신자, 전달 단계를 확인한다. 이전 버전에서 보류된 메시지에는 재시도 버튼이 표시되지 않는다. 남은 큐 전체는 세션 탭에서 확인한다.

보드가 보이는 동안 2초마다 변경을 확인한다. 창이 숨겨지거나 계층 화면에 들어가면 보드 조회 타이머를 해제하고 돌아오면 즉시 조회한다. 사이드바의 하위 작업 대기 집계도 숨겨진 창에서는 멈춘다. 세션 메시지 전달은 화면과 독립적으로 계속된다.

## Session overview tables

The desktop Project Board offers **Board**, **Sessions** and **Messages**.
**Hierarchy** is a tool on Board. **Open in new window** in the workspace
board header opens or focuses the dedicated board window. The system tray's
**프로젝트 보드** menu opens the same window. Until a view has been saved, the board
page inside the workspace opens on Board and the separate board window
opens on Sessions. **Messages** shows the retained incoming-request history, and
**Board** preserves the existing canvas, placement and navigation. The
selected view is saved in the host's local board preferences; switching views
does not change sessions or their parents.

The compact session list groups registered Acedia sessions by project. Each row shows a status icon, name, model and effort when known. Select a row to inspect its incoming queue, handoffs and last activity. Opening queued text does not mark it read. Saved Pixel Office views reopen on Board from 1.8.2.96. Project,
state, request-sender, task and folder filters work together. Sleeping/stopped
visibility keeps the required parents of matching children. A parent is an
organizational relationship, not evidence of who sent a request. An incoming
request can be historical, and an unrecorded source is shown as unknown. CLI
internal agents are not registered Acedia child sessions and are not invented as
table rows. The canvas layout and connection routing are computed only in Board
view.

Single-click a table row to select its details. Double-click a row or a session
card on the Board to open the existing conversation. A single click on a
parent session card folds or unfolds its children.
Request selection stays pinned to its exact ID while new records arrive. The
request detail shows separately observed save, notification-send,
notification-receipt, original-text-read and response-start timestamps. Missing
stages stay unconfirmed, even if a later stage is observed. A response start or
received message does not establish task completion. Existing result review
still acknowledges only captured result IDs, leaving later responses and
questions intact.

The bounded snapshot includes at most 100 handoffs with a 200-character title;
full request bodies are loaded only on explicit detail selection through
`project_board_transfer_detail`. That operation does not mark the recipient's
inbox read, submit input, start/stop a session or activate a window. Model and
account labels use known running-session metadata, with unknown values left
unknown. Table content and original requests are escaped React text. Narrow
windows scroll the table horizontally and stack the detail panel below it.

The same data is available to agents through `acedia_board` and the authenticated
`POST /integration/v1/workspace/board` API, with separate snapshot and exact
request-detail calls. The desktop table ships in 1.8.2.18. Existing installations
need an update; Remote uses its separate workspace view. The handoff line-break
fix ships on desktop, Remote and Dashboard.

Validation: 259 Vitest files / 2,086 tests and the TypeScript/Vite production
build passed. Tests cover exact historical selection during polling, delayed
detail responses, independent receipt stages, escaped content, ancestor/filter
behavior, preserved result identities, IPC restrictions and the real stdio MCP /
authenticated HTTP path. The full run uses the bundled Git on its process PATH
and four workers to avoid Windows process-start contention. The frozen EXE
package passed authenticated HTTP, unchanged polling, exact original retrieval,
read-receipt preservation and persisted view-mode checks. See the
[1.8.2.18 release record](release-1-8-2-18.md) for package and publication evidence.
No GUI automation or production session input was performed.

## Project Board window lifecycle (2026-11-10 source)

Released in [Acedia 1.8.2.09](release-1-8-2-09.md); applying it to an installed
app requires that update and restart.

The standalone board captures its renderer ID while creating the native window.
On `closed`, it removes only that saved registration key; it never reads
`webContents` from the destroyed window. Geometry persistence remains debounced
during move/resize, saves normal bounds/maximized state on a normal close, and
cancels timers and late display callbacks when the window is destroyed. Closing
or reopening the board leaves workspace/PTY ownership unchanged.

Canvas panning captures each move's coordinates before scheduling a React state
update. Queued updates remain valid after pointerup, cancellation or lost pointer
capture clears the drag anchor. The regression checks reproduce both the native
`Object has been destroyed` cleanup error using the actual main-process wiring
and the delayed-updater null-reference error without GUI automation.

## Project Board review inbox (1.8.2.10)

### Working-child priority and delegated completion (Standard EXE 1.8.2.25)

Published in [Standard EXE 1.8.2.25](release-1-8-2-25.md); update the installed host to use this behavior.

#### Working-branch ordering and start/stop controls

The Board temporarily brings a working child's whole branch above inactive
siblings under the same parent. Manual `sessionOrder` stays unchanged and returns
when work ends. Newly visible workers outside a project's scroll viewport are
revealed once; later manual scrolling is preserved. Project placement and parent
relationships stay unchanged. Hierarchy strokes are slightly thicker. Retained
observed-read references flow in purple; an outstanding parent-to-child handoff
also pulses the hierarchy line. Motion off and reduced-motion settings disable
both animations.

Board and session-organization context menus provide **Start session** and
**Stop session** through `project_board_session_action` with exact `id`,
`action: start | stop`, and `expectedActive: boolean`. The host rejects stale
state and reuses the existing local-session start and acknowledged registry stop
services. The board renderer gains no raw PTY/spawn/kill access. Opening a
conversation still does not start it.

#### Delegation ledger and completion notices

A leader's handoff turn is not a workflow completion. The host retains a separate
metadata ledger (`local/delegated-work.json`) for new parent-to-child handoffs,
including queued/offline targets, beyond the UI's recent-transfer limit. It waits
for actual original-text reads (or direct-handoff starts), child final completion
and result return/read by the leader. A child that has its own pending delegation
has not finalized. `replyTo` correlates results to an exact request; without it,
return receipts cover earlier started requests between the same two sessions.
Task orchestration also retains pending dispatch and result verification.

Intermediate leader turns and assigned workers' completion reports retain their
conversation/results but suppress completion attention, pet, desktop and Remote
push notifications. After all outstanding work is collected, the leader's final
turn may notify. No final completion is synthesized just because a child stops,
a message is saved, or a result is read. Questions retain their notifications.
The ledger survives restarts, does not reinterpret old history as new commands,
and suppresses completion with a visible board error if its state cannot be
saved/read. External/unrecorded delegation cannot be inferred.

### Project dragging and session reordering

Board placement supports free project-header dragging and sibling session-row
reordering with a handle (or its Up/Down keys). Dragging a parent keeps its subtree
together without reparenting sessions. Project positions and session display order
are saved immediately on drop through `project_board_preferences` as
`projectPositions: { [projectId]: { x, y } }` and `sessionOrder: string[]` in the
host's **local** `project-board.json`. Reopening the board/application restores
them; polling, search and status filters do not replace placement. Viewport saves
exclude these keys to avoid overwriting a recent drop with an older debounce.
Failed writes remain visible with a retry action. **Reset layout** clears only
placement/order, retaining review history and registered relationships. Pointer
capture, a movement threshold, click suppression and Escape cancellation keep
dragging distinct from project folding and canvas panning. Connection routes
follow moved coordinates; overlapping drops settle beside existing cards.

### Board visibility switches

Top-right **Sleeping** and **Idle / stopped** switches default to hidden and save
`showSleeping` / `showStopped` booleans immediately in the same local preference
file. A third **Active only** switch (`activeOnly`) limits the board to running
sessions; with Sleeping also on, it keeps sleeping descendants of active parents. Sleeping has its own category; the second switch covers non-sleeping Idle,
paused, interrupted and stopped sessions. Ancestors of visible sessions remain,
including parents in a different project. Hidden rows are compacted and empty
project cards disappear, while necessary project ancestors are retained.
References to hidden sessions are hidden too. Inbox items
and summary counts still cover the complete selected-project data. Locating a
hidden inbox session temporarily reveals only it and its ancestors, without
changing the saved switches; **Hide again** clears the exception. Reset layout
does not reset visibility preferences.

### Automatic layout of filtered views

1.8.2.19: hiding Sleeping or Idle/stopped sessions, folding projects or
session subtrees, and the zoomed-out header overview automatically arrange the
visible board. Project layout measures the actual retained rows or header-only
height; it no longer reserves expanded-card space or copies full-board origins
into the hidden view. Project/session relationships and inbox records are intact.
Search and state highlighting still do not move matching rows.

Saved full-board project positions remain separate. Automatic views start from
compact positions, with temporary drag placement for the current visibility and
folding combination. Changing visibility does not save those positions over the
full board. Showing everything, unfolding and returning to detailed zoom restores
the full-board placement. Align by work and Reset layout operate on the automatic
view while preserving the full-board project positions; deliberate session-order
changes remain shared. The legend identifies temporary placement.

Layout version 3 migrates the viewport once so old large offsets do not leave
the new compact layout offscreen. Version 2 preferences remain readable. Fit
board retains the current overview density to avoid fitting to short headers
and immediately expanding them again. This ships in
[1.8.2.19](release-1-8-2-19.md); existing installations need an update.

Validation: all 261 Vitest files / 2,113 tests and the TypeScript/Vite production
build passed. Node interaction checks exercise visibility toggles, temporary
dragging, alignment, full-board position restoration and deferred viewport
migration. Geometry cases cover folded/overview header heights, compact project
hierarchies and unchanged input records. No GUI automation or installation was
performed.

### Board structure and attention counts

The saved session catalog now owns display names when merging live PTYs for the
board and integration API. UUID defaults or stale launch-time aliases cannot
overwrite current user labels; unnamed/new runtime records still have a fallback.

The standalone board now uses project containers with nested session rows and a
right-hand **Your attention / 내 확인** inbox, following the supplied v2 board
prototype. The prototype's example sessions and simulated answer/retry controls
are not product data or commands. Session rows show the current state separately
from badges for earlier unreviewed results. Blue execution rings, amber questions,
red errors and mint result checks include text and icons as well as color.

The summary counts working **sessions** separately from attention **items**. One
working session can have several unreviewed results. Questions + errors + results
make up the attention total; working sessions are not added to it. Counts cover
the selected project's complete data (or all projects), including folded rows and
items beyond the first 50 inbox entries. Search and type filters preserve these
totals and dim unrelated nodes without moving them. Project/session folds also
preserve other node positions. **Locate on board** explicitly unfolds ancestors
and centers the session; polling never pans, zooms or takes keyboard focus.

### Result review and read marking

Opening a result now marks that exact result read while retaining its detail.
Opening a conversation captures current result IDs/fingerprints and acknowledges
only that set after successful navigation. A node's context menu offers the same
captured-set result review. New arrivals, questions and errors are not consumed.
In **Your attention → Results**, **Mark N results reviewed** covers all results
matching the current project and search, including entries past the first page.
The button sends only the exact result IDs and fingerprints captured at the click.
The response's display changes to **Response read / 응답 확인됨** once no response
results remain, while native work state stays independent. Reading never approves,
publishes or executes work. Response termination,
partial task submission and verified task completion have distinct labels. A new
turn does not discard earlier results. Questions open the existing session
composer for the user to answer; error notices have a separate explicit dismissal
that does not repair or restart the worker. **Open conversation** navigates to the
session's current conversation; historical message/line deep links and artifact
downloads remain in the existing conversation interface.

### Panning, alignment and delivery badges

Middle-button dragging pans even over cards and suppresses native auto-scroll.
Summary rings stop at zero; the state guide explains direct execution versus CLI
background completion wait. Inactive titles are muted while attention badges stay
legible. **Align by work** sorts sibling subtrees and project geometry once,
retaining ancestors of urgent children; later polling preserves manual placement.
Delivery badges/detail use bounded host metadata, distinguishing notification
turn start from original UTF-8 text read; they do not infer external file reads.

### Inbox notification delivery and retries

Durable UTF-8 inbox notifications now queue on startup, busy input, drafts and
questions. The native input gates stay unchanged. A bounded host scheduler retries
only proven non-input outcomes, with 1-30 second backoff and at most five actual
notification attempts; waiting for input does not consume attempts.
An explicit same-key send after the retry limit can start another bounded cycle
only with a proven non-input outcome; polling and restart cannot reset the limit. Destination
conversation changes stop delivery, and offline sessions are never auto-started.
Queued intent survives restart; sending/unknown intent is never automatically
replayed. Existing legacy failures without pinned identity remain for inspection.
The 1,000-entry hot delivery history rotates terminal receipts into per-request
files in `session-deliveries.json.archive`, preserving signature/idempotency even
after rotation and restart. Unresolved receipts are never discarded; capacity
and corrupt/unavailable history have separate error codes. The original mailbox's
1,000-message / 16 MiB content limit still fails visibly without deleting unread
text; since 1.8.2.21 read and delivered messages are first moved to an indexed
archive, so the limit is reached only when unread or pending messages fill it. The board receives metadata only, not message bodies or notification keys.

### Review journal storage and refresh

The host's existing `project-board.json` filename now stores schema version 2,
including a journal with independent result IDs, fingerprints and review times.
Version 1 review settings migrate without reopening acknowledged results. Hook
completion replays share an execution/result identity, and legacy desktop notices
are correlated by their exact hook receipt time rather than a fuzzy time window
or translated notification text. The journal retains up to 1,500 results within
4 MiB. At either limit it removes the oldest result records, including unreviewed
ones, to keep newer results. The pruning boundary is saved with the journal so
replayed notices cannot refill it with expired results. Conversation transcripts,
artifacts, questions, and errors have separate storage or state. Write and corruption
errors still report storage failure, and corrupt files are preserved.

The host applies each refresh's result candidates in one pass over the journal.
The sidebar's delegated-wait request uses the same session state and result
evidence and skips full-board serialization and live model/account lookups.

### State signals, read lines and motion

Current states use explicit runtime, hook and task signals. External/tool waiting,
explicit pause, idle and unreachable states are separate; elapsed silence alone
does not turn an executing worker into idle or completed. Execution elapsed time
uses an observed user-turn start when available. The latest state sample time is
separate from the last work activity time. Failed polling displays last-known
data and stops motion rather than presenting it as a fresh execution signal.

Hierarchy lines are static. Purple directional lines show **observed Acedia inbox
reads**, from the receiving/reading session to the message's source session. Only
the actual `SessionMessages.receive` content-read promise can activate their
motion, and `finally` stops it on success or failure, including concurrent reads.
Outbox/delivery polling does not create reference activity. A read never starts
the source session or changes its runtime state. Completed reference observations
are kept in host memory (up to 300), not persisted across an app restart. Generic
transcript/file reads and external tools' internal references are not instrumented
or inferred. Short reads can finish between the two-second board polls and appear
only as a static last-read relation; no artificial active period is added.

Overview zoom shows project summaries; normal zoom shows session rows. The motion
switch is saved with project/session folds and viewport preferences, and honors
the operating system's reduced-motion preference. Arrival emphasis is finite;
only live execution/read indicators repeat. The inbox has keyboard focus styles,
detail/back navigation with restored focus and list position, and a stacked
layout on narrow windows. Polling pauses while the board document is hidden and
does not subscribe to PTY streams or copy transcripts/images.

### Board IPC contract and validation

At 1.8.2.10 the board-only IPC contract was restricted to snapshots,
preferences, exact review and session navigation. Later releases widened it: the
current allow-list is `BOARD_COMMANDS` in `project-board-window.mjs`, which also
permits session start/stop and session and project management from the board. `project_board_ack` accepts optional `itemId`
(SHA-256) along with `id` and `fingerprint`; the host checks all three against the
current inbox. Questions cannot be acknowledged as results. Preferences add
`collapsedProjects` (up to 2,000 bounded IDs) and boolean `motion`; the legacy
arguments remain compatible. No task-start, user-answer or retry permission was
introduced in that release. Node regression checks exercise exact review, restore/migration,
capacity/write errors, explicit wait/pause, reference termination, stable layout,
IPC validation and component navigation without GUI automation.

Validation on 2026-11-11: the focused board/IPC/mailbox checks passed 96 tests;
the complete Vitest run passed 237 files / 1,919 tests, and `npm run build`
passed TypeScript and the production Vite build. These are source and Node
checks, not an installed-app GUI or deployment verification. A static preview
rendered from the actual component is available at
`output/project-board-v2-preview.html` locally (ignored output, example data,
non-interactive).

## Leader waiting for child work (1.8.2.19)

A leader waiting for actual Acedia child work has a purple status dot, a
`Waiting for N child tasks` label and a light travelling around its border once
every 3.6 seconds. Project and recent conversation rows share the same state;
the existing board also shows the waiting count and border. Earlier unread
results remain available. Reduced-motion preferences use a stationary outline.

This display needs the current running task attempt with a confirmed start, or
the latest started handoff to a current child. Durable messages additionally
need an actual original-text read receipt. A live child or organizational parent
alone does not establish delegation. Child turn completion retires the old
handoff even when the child later starts unrelated work. This is a display of
pending child work, not acceptance of the result or proof that the task passed.

Foreground work, questions, failures, suspension and stopped sessions take
precedence. The authenticated owner's active `task_wait` is observed against
its exact runtime, including calls through generic tool wrappers. Operator/UI
polling does not mark the owner as waiting. Explicit Acedia wait/receipt tools
can also retain the waiting display while a delegated child is working.
Uncertain or disconnected state clears the
display; a newly observed local work/stop event wins before the next poll.

The sidebar polls `project_board_delegated_wait` every two seconds, receiving
only a revision and the waiting leaders' counts, child IDs and observation
times. It pauses polling while hidden/collapsed and clears stale observations
after six seconds. The same optional `delegatedWait` metadata is available in
the existing read-only `acedia_board` / workspace board HTTP snapshot. This ships
in [1.8.2.19](release-1-8-2-19.md); existing installations need an update.

Validation: all 261 Vitest files / 2,113 tests, TypeScript/Vite production build
and Electron service syntax checks passed. Regression cases cover receipt and
turn boundaries, newer foreground activity, completed/stopped children,
concurrent owner waits and runtime replacement, restart retention, both sidebar
lists and the board's separate unread-result inbox. No GUI automation or
installation was performed.

## Native background-agent waiting (1.8.2.10)

Claude's native **Waiting for N background agent(s) to finish** is a separate
`background` execution state. The sidebar shows a magenta tint, a slowly
orbiting outline and a readable waiting count. Foreground work and completed
results keep their existing colors. Earlier unreviewed completion evidence is
retained, and the magenta outline shows the current state. The board
uses the same waiting state, outline and count, with a separate **Background**
summary/filter and project-header aggregate. The summary counts waiting Acedia
sessions. A row counts the native Claude background agents and explicitly linked
Extract Studio jobs for that session.

To associate an Extract Studio job, save a JSON array in
`.acedia/background-jobs.json` in the Claude session's working folder. Each
entry accepts `provider: "extract-studio"`, the registered Acedia `sessionId`,
the native Claude `conversationId`, and the 24-character Extract Studio
`jobId`. Record the ID returned by job submission before publishing the
foreground response. Keep the file local.

Acedia checks matching receipts at Claude session start and foreground
completion, then reads the exact job from the local Extract Studio API while it
is queued or running. A transient read failure keeps a previously verified
pending job visible. Success releases the held foreground completion, and
failure or review-required results surface as blocked for review after the
remaining jobs settle.

The host observes the existing parsed Claude viewport after PTY output, coalesced
to one scan per 200 ms. It does not start another emulator, reread transcripts,
poll the whole terminal continuously, or inspect another application's screen.
A native spinner-prefixed waiting line immediately above the current composer,
together with a recognizable native footer, provides the evidence. Wrapped rows
are supported; historical/quoted text and incomplete frames do not establish or
clear waiting. Unrecognized CLI layouts retain the existing status rather than
guessing a background count. This currently instruments Claude's visible native
waiting indicator, not all providers' internal task activity.

State transitions use the existing hook transport: `event: "background-wait"`,
`hook_event_name: "BackgroundWorkWait"`, and bounded integer `background_count`.
The monitor/session API exposes the event/count in `hook`; board snapshots expose
`state: "background"` and `backgroundCount`. No new execution permission or
automatic task-start API is introduced. Explicit foreground work, questions,
permission requests, errors and cancellation remain authoritative. A parent Stop
received while a verified background wait remains visible is held separately;
when the parent resumes thinking the state returns to foreground work, and when
the native wait ends without resumed foreground work that held response-complete
event can be released. Mere silence is not a completion signal.

Background waiting remains active for power/idle policies and Chat/Remote queue
gates even when the foreground response transcript is idle. The Remote sidebar
and progress bar recognize it as well. Closing, restarting or replacing the PTY
cancels its pending observer, and observer errors cannot interrupt terminal byte
delivery. Reduced-motion settings stop the orbit; the board's motion switch and
disconnected state stop it too. Node tests exercise native ANSI repaints through
the real tracked terminal filter, changed counts, burst coalescing, partial and
quoted frames, foreground resumption, held completion, questions/cancellation,
PTY replacement, durable prior results, UI labels and Remote queue classification.

Validation on 2026-11-12: the complete run passed 239 files / 1,932 tests. After
the final idle-pose/dead-runtime compatibility adjustments and board render check,
the affected 10 suites passed 87 tests. The desktop production build passed; no
installed application, native window or user session was operated during these
Node/SSR checks. Publication and public-download verification are tracked in [1.8.2.10](release-1-8-2-10.md).

## 작업 분담과 모델 정책 (2026-10-19, 배포 전 소스)

로컬 Codex 대화의 **작업 분담** 토글은 이후 전송하는 요청에 A의 계획·배정·결과 검토 지침을 붙인다. 새 모델 호출을 자동으로 만들거나 이미 실행 중인 A의 모델·계정을 변경하지 않는다. **작업 흐름 → 모델 정책**에서 경량·일반·고성능 등급의 모델, effort와 Fast를 설치된 카탈로그에 맞춰 설정한다. 별도 정책이 없으면 기존 Codex 기본 모델을 세 등급 모두에 사용하며 특정 모델 이름·가격을 추가로 고정하지 않는다. 정책 변경은 다음 실행부터 적용된다. 시작 전 작업과 실패한 작업의 다음 시도 모델을 개별 지정할 수 있다.

이 화면의 일시 정지는 새 배정을 멈추며 이미 배정 중이거나 실행 중인 CLI를 중단하지 않는다. 취소는 실제 종료를 확인하고 실패하면 **상태 확인 필요**로 남긴다. 하위 세션 생성과 결과 도착은 현재 탭·분할·포커스·입력 초안을 바꾸지 않는다. **하위 대화 열기**를 사용자가 누를 때만 이동한다. A는 저장된 결과를 wait/get 도구로 회수하며 유휴 턴에 결과를 강제로 붙여넣지 않는다.

자세한 검사 근거와 후속 범위는 [작업 분담 구현 기록](task-orchestration-handoff-2026-10-19.md)을 참고한다.

