---
type: Product Behavior
title: Remote and Dashboard chat
description: "The shared web chat client: waiting questions and approvals, composer keys and attachments, submission ordering and queues, history pagination, mobile layout, Qwen chat and chat performance."
tags:
  - remote
  - dashboard
  - chat
status: stable
last_updated: 2027-01-01
stale_after: 2027-02-28
sources:
  - id: web-services
    resource: ../app/electron/services/web-services.mjs
    title: "Dashboard and Remote server"
  - id: web-tests
    resource: ../app/electron/services/web-services.test.mjs
    title: "Remote authentication and endpoint tests"
  - id: session-create-broker
    resource: ../app/electron/services/remote-session-create-broker.mjs
    title: "Acknowledged Remote session creation broker"
  - id: session-activation-broker
    resource: ../app/electron/services/remote-session-activation-broker.mjs
    title: "Acknowledged Remote activation and explicit Restart"
  - id: session-context-menu
    resource: ../app/electron/remote-pwa/model-editor.js
    title: "Session context-menu target and actions"
  - id: session-model-ui-smoke
    resource: ../app/scripts/electron-session-model-smoke.mjs
    title: "Remote model controls and context-menu Restart UI verification"
  - id: remote-client
    resource: ../app/electron/remote-pwa/app.js
    title: "Remote PWA client"
  - id: remote-terminal-smoke
    resource: ../app/scripts/electron-remote-terminal-smoke.mjs
    title: "Remote and Dashboard terminal footer and container-resize verification"
  - id: session-model-memory
    resource: ../app/electron/services/session-model-memory.mjs
    title: "Current native model observation and per-session model memory"
  - id: session-model-memory-tests
    resource: ../app/electron/services/session-model-memory.test.mjs
    title: "Native model repaint reconciliation and restart memory regression checks"
  - id: remote-attachments
    resource: ../app/electron/shared/remote-attachments.mjs
    title: "Shared image, document and ZIP attachment classification, limits and message paths"
  - id: remote-attachments-smoke
    resource: ../app/scripts/electron-remote-attachments-smoke.mjs
    title: "Real Remote and Dashboard attachment selection, upload and submission"
  - id: remote-submissions
    resource: ../app/electron/services/remote-submissions.mjs
    title: "Durable submission deduplication"
  - id: remote-requests
    resource: ../app/electron/remote-pwa/requests.js
    title: "Request deadlines and latest-response ordering"
  - id: chat-render
    resource: ../app/electron/remote-pwa/chat-render.js
    title: "Chat turn and tool DOM rendering"
  - id: chat-questions
    resource: ../app/electron/shared/chat-prompt.mjs
    title: "Shared question and permission card parsing"
  - id: chat-transcript
    resource: ../app/electron/services/chat-transcript.mjs
    title: "Transcript decoding and pending native questions"
  - id: qwen-chat
    resource: ../app/electron/services/qwen-chat.mjs
    title: "Qwen transcript, lifecycle and exact session identity adapter"
  - id: qwen-chat-cli-smoke
    resource: ../app/scripts/qwen-chat-cli-smoke.mjs
    title: "Installed Qwen CLI transcript and managed hook verification"
  - id: qwen-chat-ui-smoke
    resource: ../app/scripts/electron-qwen-chat-smoke.mjs
    title: "Remote and Dashboard Qwen chat on desktop and mobile layouts"
  - id: question-ui-smoke
    resource: ../app/scripts/electron-chat-question-smoke.mjs
    title: "Desktop, Remote and Dashboard question and answer verification"
  - id: claude-question-responder
    resource: ../app/electron/services/claude-question-responder.mjs
    title: "Verified Claude native radio, checkbox and custom answers"
  - id: claude-question-cli-smoke
    resource: ../app/scripts/claude-question-cli-smoke.mjs
    title: "Isolated installed Claude AskUserQuestion answer and resume verification"
  - id: command-approvals
    resource: ../app/electron/services/command-approval.mjs
    title: "Live Codex command approval identity and verified native selection"
  - id: approval-ui-smoke
    resource: ../app/scripts/electron-chat-approval-smoke.mjs
    title: "Desktop, Remote and Dashboard approval choices and changed-command checks"
  - id: approval-cli-smoke
    resource: ../app/scripts/codex-approval-cli-smoke.mjs
    title: "Isolated real Codex command approval allow and deny verification"
  - id: remote-queue-smoke
    resource: ../app/scripts/electron-remote-queue-smoke.mjs
    title: "Remote and Dashboard queue activation and completion smoke"
  - id: remote-styles
    resource: ../app/electron/remote-pwa/styles.css
    title: "Remote typography and responsive layout"
  - id: electron-main
    resource: ../app/electron/main.mjs
    title: "Desktop browser ownership and Remote frame provider"
  - id: conversation-store
    resource: ../app/electron/services/conversation-store.mjs
    title: "Session-bound history paging and deferred work details"
  - id: codex-turn-completion
    resource: ../app/electron/services/codex-turn-completion.mjs
    title: "Codex transcript completion fallback for missed hooks"
  - id: pty-submit
    resource: ../app/electron/services/pty-submit.mjs
    title: "Paste settling, discrete Enter and per-PTY submission exclusion"
  - id: mobile-remote-screen
    resource: ../mobile/src/screens/RemoteScreen.tsx
    title: "Android Remote WebView and back navigation"
  - id: remote-chat-ux-mockup
    resource: mockups/remote-chat-codex-style.html
    title: "Remote conversation and session-status UX prototype"
---

# Remote and Dashboard chat

Behavior of the chat client shared by Remote and the local Dashboard. Split
out of [Remote service](remote-service.md), which covers access and
authentication. The desktop counterpart is [Desktop chat view](chat-view.md).

## Contents

* [Session and content surface](#session-and-content-surface)
* [Qwen chat (2026-10-15 source)](#qwen-chat-2026-10-15-source)
* [Slow chat responses and external export access (1.8.2.01)](#slow-chat-responses-and-external-export-access-18201)
* [Conversation UX prototype](#conversation-ux-prototype)

## Session and content surface

### Finding a session in Remote and Dashboard

Search stays within the selected session filter. Exact names and full session IDs
come first, followed by names that start with or contain the query. When names
match, use **Show related sessions** to include other hits from the project,
path, folder, tool, prompt or partial ID. If only those fields match, the
results appear immediately. Changing the query or filter resets the expansion.

For example, searching for **webcanvas** in a project named WebCanvas puts the
matching session first. Its parent chain stays visible for context and only
matches count toward the total. Press **Enter** or tap the **↵** result below
the search box to open it. Opening a sleeping session leaves it asleep until
you choose **Activate**.

### Answer-needed question cards

Desktop Chat, Dashboard and Remote show an **Answer needed / 답변 대기 중**
card whenever a live session waits for a question or approval, including
free-text questions and waits without a question payload. The session chat card
stays above the composer while earlier messages are being read, and offers
**Answer in terminal / 터미널에서 답변**. It is also visible while chat history
loads or is unsupported. Work resuming clears the card; merely writing an answer
does not hide a session that is still waiting.[^remote-client][^chat-questions]

Native Codex `request_user_input` calls are recovered from the bounded live
transcript tail when their hook omitted the question. Tool call IDs identify
answers, so an unrelated tool result cannot clear the question. New turns,
completion and cancellation clear pending questions. All question text, choices
and descriptions remain visible; identified Codex structured forms support
guarded answers from Chat. Claude `AskUserQuestion` forms also support grouped
answers, radio choices, checkboxes and custom text, as described below. Explicit
numbered menus keep their buttons. Failed writes stop the remaining key sequence
and leave the terminal action available. Scheduled messages pause while an
answer is needed. Codex `request_user_input_async` questions now appear while
work continues: `title`, string choices and free-text answers are decoded, and
the immediate `{accepted:true}` tool result does not dismiss them. Matching
`send_user_message_question_reply` identities resolve the actual question.
The live terminal queue confirms that a resumed log's old question still
exists. Structured answers open the queued form with Shift+Up and verify the
question text before writing choices. A changed or unsupported form keeps the
terminal answer action available. Async questions preserve the real working
state and do not block ordinary queued messages. Remote cache v89 includes this
change, published in [Acedia 1.8.1.53](release-1-8-1-53.md).
The phone alert for each async question is added in [1.8.1.54](release-1-8-1-54.md):
it uses the existing authenticated native monitor and browser push transports,
honors question/session notification settings, and deduplicates by conversation
and call ID without changing the session's working hook. Partial answers do not
send another alert.
`npm --prefix app run electron:chat-question-smoke` verifies the actual desktop
Chat component and Remote client at 1024px and 390px using an isolated profile,
including fallback visibility, scrolling, terminal navigation, stale-state
clearing and failed answer writes. It does not call a live model.[^chat-transcript][^question-ui-smoke]

### Claude structured answers

The 2026-10-15 source adds local Claude structured answers to Desktop Chat,
Remote and Dashboard. Choose an answer for each question, optionally select
multiple checkboxes or enter a custom answer, then press **Send answers / 답변
보내기**. The existing authenticated `/api/session/answer` route carries the
conversation and question call ID; checkbox fields use zero-based
`optionIndices`. No account or session setup is required. The host checks the
live Claude viewport and selected rows after each movement and compares the
final review with the requested answers. Changed forms and uncertain partial
delivery stop without automatic replay; **View terminal / 터미널 보기** remains
available. SSH and unrecognized layouts retain the terminal fallback.
Claude transcript records are processed in timestamp order when available,
because a streamed tool call can be flushed before its preceding user prompt.
This prevents that older prompt from dismissing the current question.
[^claude-question-responder][^chat-transcript]

Installed Claude **2.1.292** passed three native cases: a three-question form
with Korean custom text, checkbox choices with a custom answer, and a single
question that submits immediately. The fixture uses an isolated profile and a
loopback mock API. Desktop and Remote/Dashboard UI checks passed narrow and
wide layouts, request identity, failed submissions and duplicate-click guards.
The TypeScript/Vite build and all **1,411 tests in 193 files** passed; three
files required a corrected tool PATH and lower test concurrency. These changes
and cache **v100** are included in [1.8.1.83](release-1-8-1-83.md).
[^claude-question-cli-smoke][^question-ui-smoke]

### Command execution approvals

Current source also renders local Codex **command execution approvals** in
Desktop Chat, Remote and Dashboard. The **Approval needed / 승인 필요** card
keeps the native environment, reason, complete command and recurring approval
scope visible, with **Allow once / 이번만 허용**, **Don't ask again for this
prefix / 이 접두어는 다시 묻지 않기**, **Deny / 거절**, and a terminal fallback.
Only a complete recognized live selector receives these actions; unsupported
layouts and SSH remain terminal actions. Choices are never selected automatically.
Long details scroll while the concise action buttons remain visible.[^command-approvals][^approval-ui-smoke]

The existing `/api/session/answer` route carries the agent, conversation and
current approval ID plus `approvalChoice` (zero-based). The host verifies the
same process, conversation, command and choices before every arrow and Enter;
it confirms the selected row and observes the dialog close. Concurrent requests
share the question lock. Repeated confirmed requests do not write keys again,
and an uncertain partial response requires terminal review. These approval IDs
describe the current viewport and are not saved as historical conversation
questions.[^command-approvals]

`npm --prefix app run electron:chat-approval-smoke` checks the real desktop
Chat component and Remote/Dashboard at 1024px and 390px with fixture sessions,
including full scope display, pinned controls, stale command rejection and no
raw approval input from clients. With `ACEDIA_CODEX_BINARY` set,
`npm --prefix app run electron:codex-approval-cli-smoke` checks the installed
Codex TUI against a local mock model transport and isolated profile. Codex
**0.162.1** passed allow-once command execution and denial; denial cancels the
turn rather than requesting another model response. No real user session or
credentials are involved. The PWA source cache was **v98** at this change, when
command approvals and context-menu Restart had not yet shipped in a public EXE;
the release records state the version that includes them.[^approval-ui-smoke][^approval-cli-smoke]

### Composer keyboard shortcuts

From 1.8.1.17, desktop chat and the Remote composer use Enter to send (or queue
while working) and Ctrl+Enter to insert a newline at the selection. The Remote
composer also accepts Cmd+Enter and Shift+Enter for a newline, and its
placeholder advertises Shift+Enter. Plain Enter/Tab accepts a visible
autocomplete item; a newline shortcut still inserts a newline while suggestions
are open. IME composition events, including keyCode 229, do not trigger
submission. Remote newline edits update the session draft, revision and textarea
height through the input event. The Remote service-worker cache was bumped to
v65 for this change so refreshed clients receive it.

### Session creation and draft isolation

Authenticated clients can read projected workspace/session state, stream
terminal output, submit input and attachments, cancel or activate work, create
or rename sessions, and view supported Codex/Claude chat transcripts. The
desktop resolves every mutation against its current PTY and lifecycle state.
Session creation is an acknowledged operation rather than a fire-and-forget
renderer event. The web request remains pending while the coordinator validates
the current project/tool catalog and claims ownership for the new agent ID. It
returns `201 Created` only after the session is inserted; missing coordinators,
stale projects, disabled tools, ownership failures, and timeouts remain visible
in the editor as errors.[^web-services][^session-create-broker]
Composer text and scheduled messages are isolated by agent ID for the lifetime
of the page, so changing the selected session does not move a draft or discard
an accepted queue. Selecting a session keeps the desktop/tablet navigation pane open. The pane
collapses only when the user uses its toggle; the mobile drawer still closes
after selection so the conversation is visible.

### Composer attachments

On phones and tablets, tap the **photo icon** to select several photos or the
**paperclip** to select a mix of supported files. The counter next to Send
includes files already in the draft. You can add to an existing selection up
to **four files total**. In Android's Files app, long-press the first file if
tapping opens it immediately, then tap the other files and confirm. The Android
app from 1.8.2.128 uses the system photo picker on Android 13+ and falls back to
Files. In a browser the picker depends on the browser and device.

Mobile uploads run one at a time per session to limit memory use. The composer
keeps the selected order, skips removed items still waiting to upload, and
discards a picker result if the active session changed. Retry or remove a failed
item before sending. Cancelling a picker preserves the existing draft.

The shared composer accepts PNG, JPEG, WebP and BMP images up to **8 MiB**, GIFs up to **25 MiB**,
text documents up to **8 MiB**, and ZIP archives up to **32 MiB**, with **four files**
per draft. Selection, file drop and browser-provided clipboard files use the same
upload path. Pasted text of 4 KiB or more, or text that would not fit in the
remaining input, is attached as `pasted-text.txt` instead of being inserted into
the composer. Images show thumbnails. Documents and archives show their original names.

Supported text formats include TXT, Markdown, HTML, JSON, JSONC, JSONL, NDJSON,
CSV, TSV, YAML, TOML, XML, INI, CFG, CONF, PROPERTIES, SQL, LOG, DIFF and PATCH.
Empty, generic and common browser MIME aliases are normalized using supported
extensions. Text documents must contain valid UTF-8 or BOM-marked UTF-16; empty
documents are accepted and original bytes are preserved. The host verifies image
and ZIP signatures, text encoding and size, then saves the original bytes under a
generated filename in its private `remote-attachments` directory. Text files keep
their format extension in the path passed to the session. Uploading HTML
does not execute it, and ZIPs are not extracted. Attaching an image inserts a
numbered tag such as `[Image1]` at the draft cursor. The tag on its attachment
can be clicked to insert it again. The first occurrence of each tag carries
the image's host path in the submitted message. Images without a tag in the
draft are referenced at the end. Document and ZIP paths use the file section.
Uploading keeps Send disabled. Failed
uploads remain removable, and unsupported or oversized files show an error.
SSH sessions retain their existing attachment restriction.[^remote-attachments][^remote-client][^web-services]

ZIP support is part of [EXE 1.8.1.65](release-1-8-1-65.md). The earlier picker, client
validation and server allowed images only. The server now bounds the JSON request
for a 32 MiB base64 payload, while preserving the 8 MiB image limit, Remote login
and same-origin checks. The shared module is allowlisted and included in the
PWA's network-first app-shell cache (v93). Document uploads use cache **v106**;
Remote and Dashboard share the same validation and authenticated upload APIs.[^web-tests]

2026-10-08 validation passed **1,193 tests in 177 files**, including the HTTP
regressions for Remote and Dashboard. `npm run electron:remote-attachments-smoke`
uses real Electron pages at **1024/390px**, a genuine uncompressed **9 MiB ZIP**,
an image and isolated mock sessions. It checks Chromium file selection, drop,
clipboard-file events, MIME normalization, saved-byte equality, thumbnails and
archive badges, draft removal, size/count limits, spoof rejection and file-only
submission. Clipboard events and the PTY recipient use fixtures; this does not
verify an OS clipboard or a deployed tunnel. Local evidence is in
`output/remote-zip-attachment-smoke.log`, `output/tests-remote-zip.log`,
`output/full-suite-exe-1.8.1.65.json` and the
four `output/remote-zip-{remote,dashboard}-{1024,390}.png` captures.[^remote-attachments-smoke]

### Chat submission and activation timeout

Normal chat submission uses one same-origin HTTP operation;
the desktop then writes the text and the discrete Enter key to the same verified
PTY. Multiline input, including image-tagged messages, is normalized and enclosed
as a terminal bracketed paste. Before the separate Enter, the backend waits at
least 500ms, observes PTY output, and then waits for 250ms of quiet output (bounded at 3 seconds). A nonresponsive terminal is not treated as a settled paste. The old
80ms delay could overlap a CLI's paste handling. A failed immediate
submission leaves the draft and attachments available,
while an activation timeout keeps its queued message and exposes retry instead
of silently deleting it. The 30-second activation limit applies only until the
CLI is running; resumed work or a question can then wait longer without expiring
activation. If startup finishes after the limit, the activation warning clears
automatically and queued messages send in order when work and questions finish.
Runtime availability is checked separately from a Done hook, so stale completion
metadata cannot authorize input to a session that is still starting. Failed or
uncertain submissions remain paused for explicit retry.[^web-services][^remote-client][^web-tests][^pty-submit]

### Session restart from context menu

Development source on 2026-10-13 adds **Restart** to the Remote/Dashboard session
context menu, using the right-clicked row's ID without changing the selected
conversation. The HTTP request includes `restart: true`; requests without that
flag retain their existing activation behavior and leave an active CLI running.
Explicit Restart stops and recreates the target through the desktop lifecycle,
retaining its known conversation, model/effort/Fast and assigned routed account.
Remote and Dashboard restart requests proceed in the background with the existing
account. An unavailable account blocks shutdown of the original CLI and returns
the cause to the browser. An expired request is reported separately. The host
acknowledges only after a replacement runtime exists. Startup, duplicate and
other-window ownership failures surface as errors. The browser holds queue draining during the request, retains
drafts and queue entries, and leaves failed/uncertain submissions paused for
explicit retry. PC/mobile UI checks at 1024/390px verify the clicked target and
selection preservation; both Remote and Dashboard HTTP tests distinguish Restart
from activation and reject invalid flags. An older host reporting an active
session without a confirmed restart produces an error rather than success;
the 1024/390px UI fixture verifies that case too. UI host calls are fixtures, and this
does not constitute a live user's CLI restart test. The source web cache was
**v98** at this change, before the feature shipped in a public EXE.
[^session-context-menu][^session-activation-broker][^session-model-ui-smoke]

### PTY write ordering and queue checks

`npm run electron:remote-queue-smoke` checks this behavior through the actual
Remote and Dashboard pages at desktop and phone widths, using isolated profiles,
ephemeral loopback ports and mock sessions. It covers a turn longer than the
activation limit, late startup, blocking questions, FIFO/session isolation and
failed or uncertain submissions, including legacy payloads without runtime
metadata. Both Codex and Claude fixtures passed, and the queue UI was inspected
at phone and landscape widths. The correction is included in EXE 1.8.1.38;
[release verification](release-1-8-1-38.md) and installation on the user's
desktop are separate checks.[^remote-queue-smoke]

Only one composer submission may write a given PTY at a time. Single-line input
sends one Enter after the 500ms Windows paste-burst delay; idle clock/footer
repaints do not postpone it. Bracketed multiline pastes still wait for their
visible render and, outside steering, settled output. If the terminal
changes or a multiline paste does not settle after text was written, the request is marked
uncertain and its request ID is retained: the backend does not resend the image
paths or blindly retry Enter. HTTP success means the Enter write completed, not
that a model response has finished. Codex 0.153.4's
[paste-burst implementation](https://github.com/openai/codex/blob/rust-v0.153.4/codex-rs/tui/src/bottom_pane/paste_burst.rs)
documents Windows burst handling and a 120ms Enter suppression window.

`npm run electron:remote-image-submit-smoke` (from `app/`) requires an installed
Codex CLI. It uses a temporary CODEX_HOME and a local mock model endpoint, uploads
a PNG through the loopback PWA API, submits its path, and verifies that Codex
initiates a model request. Repeating the HTTP request must not write a second
Enter. No real account or external model is used. This does not reproduce every
CLI/version or prove that an already-installed desktop build has this fix.

### Request ledger and uncertain outcomes

Submission handling locks each session while its composer request is pending.
The shared Dashboard/Remote chat preserves its scroll position through composer
resizing, attachment/queue changes and chat rerenders. A view within 80 pixels
of the bottom stays at the bottom; a user reading earlier messages retains the
current scroll offset. Restoration occurs synchronously so consecutive renders
cannot lose bottom-following between animation frames.
Successful replies clear only the accepted draft revision and attachments, preserving
new edits made while waiting. Queued entries retain a request ID across retries;
failed or uncertain queue heads pause until explicit retry, except for the
definitively unsent composer-readiness case described below. Both HTTP servers persist a bounded
seven-day request ledger before PTY submission, storing content hashes rather than
message text. Matching retries reuse the outcome, while an interrupted/unknown
outcome is rejected for manual conversation inspection. Older clients without a
request ID retain their previous submission behavior.[^remote-submissions]

When the backend cannot determine whether a submission reached the PTY, the
composer and queued-message UI keep the message and request ID, show an
uncertain-outcome warning, and require explicit confirmation before a new
request ID can be used. This avoids an automatic duplicate send. Desktop,
Dashboard and Remote share the same host Chat submission coordinator. Before
typing into local Codex, it checks the live composer for existing draft text
and readiness, including on an explicit retry. A working turn can accept an
explicit steering request only with an empty native composer. A pre-paste
rejection returns `outcome: "not-sent"` and `reason: "composer-not-ready"`;
its request ID can be reused because nothing was typed. The queue preserves
the message and offers **Check terminal** while waiting for an empty composer.
An unknown post-paste outcome retains the existing replay protection.

### Claude branch input

From 1.8.2.123, the upper line of a Claude input box may include a title
ending in `(Branch)` between horizontal rules. Acedia checks the input below
that title. The lower line must still be a plain rule, and the Claude footer
must be present. This applies to immediate Chat input, queued messages and
live model commands. An Idle badge alone cannot establish input readiness.

### Queued messages and input status

Local Codex and Claude queues use authenticated
`GET /api/session/input-status?id=<session>&sessionId=<conversation>` before
advancing. The host waits until the previous accepted turn has appeared and
finished, and checks the actual empty native composer rather than trusting a
delayed Working/Done badge. Polling occurs only for queued sessions, shares
in-flight reads and is limited to one check per second per session. This GET
does not paste text, clear drafts, send Enter or change the selected window.

A `composer-not-ready` rejection before any input no longer permanently pauses
the queue. After the read-only check confirms readiness, the same head and
request ID continue automatically. Drafts remain untouched until the user
clears them. Unknown send outcomes, closed sessions, changed conversations and
other send failures still require review. Cancelling/replacing a queue head or
changing the conversation while a readiness read is pending is rechecked before
any submission. Dashboard and Remote share the implementation.
Clients connected to older hosts or other CLI providers retain their original
submission path when native readiness inspection is unavailable.

In 1.8.2.122, local Claude queues can advance past a stale Working badge
only when the host returns both `ready` and `idleConfirmed`. Resumed history
alone cannot confirm completion. The client marks Claude reservations with
`queued: true` on `POST /api/session/submit`. The server rechecks the
conversation, input revision, questions, turn state and empty composer before
writing. Queued requests cannot steer or clear a draft. An immediate Chat
send retains its own draft-replacement behavior.

Remote keeps unsent reservations in the open page. Before refreshing the
page or updating the host, copy any pending text and check the conversation
for a receipt. An HTTP success alone does not prove Claude started a turn.

Regression tests use the actual queue-draining source in a Node VM, mocked PTY
turns and authenticated HTTP servers. They cover three-message FIFO, delayed
turn starts, quick completed turns, stale Working badges, drafts, cancellation,
conversation changes, read failures and duplicate protection without GUI control
or paid model requests. Installed-app deployment and visual verification remain separate.
Comparing the previous committed queue source against the corrected source under
the same delayed-status scenario reproduced one accepted message and two stuck
entries before the change, and three accepted messages with an empty queue after
the change. The five focused test files pass 76 checks; the TypeScript/Vite build
also passes. This is source validation rather than a live-user submission test.
The final regression run passes all 1,843 checks across 229 files, including the
existing desktop submission, request-ledger, authentication and native-input guards.

2026-10-14 source validation covers 102 focused submission/PTY/API/Chat checks,
and an isolated [native Codex HTTP smoke](../app/scripts/codex-chat-submit-smoke.mjs)
using a temporary profile and fake loopback model. Continuous repaint events
are simulated while the real native composer receives the single-line message
once. A parked native draft rejects a new HTTP send without typing anything;
after manually clearing it, explicit retry receives one matching user record.
The Remote/Dashboard queue smoke also passes at 1280/375px, covering the blocked
draft notice, terminal review, explicit retry, FIFO and paused unknown outcomes.
These changes are published in [EXE 1.8.1.82](release-1-8-1-82.md).

### New-session dialog and request deadlines

The Remote
new-session dialog closes with Cancel or Esc; clicking outside leaves the
draft and chosen account in place.[^remote-client]

State and submission requests have a 12-second deadline including body reads.
Only the latest state request may update the screen or connection indicator;
late successes and failures are ignored. The polling loop resumes after timeout.
These behaviors are covered by unit/API tests and the desktop/mobile Electron
composer smoke; real public-tunnel interruptions remain unverified.[^remote-requests]

### Chat history pagination

Remote chat reads from the desktop conversation store with bounded sequence
cursors. The browser keeps a rendering cache, but that cache is not the source
of truth: reaching the top requests older stored pages, and an app/WebView
reload can reconstruct the transcript from SQLite.[^electron-main][^remote-client]

As of the 2026-10-14 source, Remote and Dashboard initially request the latest
five complete user/assistant turns (`turns=5`). Scrolling near the top fetches
five older turns with `before`; live polling uses `after` and the stored
`conversation` identity. The two cursors remain independent so an arriving
answer does not overwrite the older-page boundary. A visible-message anchor
preserves the reader's position, failed older requests offer retry, and the
fixed **Jump to latest** control returns to the current answer. The browser
retains up to 120 user turns per conversation and eight recently used session
histories; the host keeps the durable history. Screen chat panes request the
same five-turn initial page and incremental updates.[^remote-client][^conversation-store]

Work records in paged responses are compact labels and state; opening an
individual item requests full output/diffs through authenticated
`POST /api/chat/details`. Agent, provider-session, conversation and block IDs
are checked together by the host. Closed work groups do not fetch details.
Stored attachment bitmap reads wait until the message approaches the viewport,
keeping the existing bounded image cache and loaded-image identity. Work,
questions/approvals and queued messages remain outside history pagination.
New optional page parameters preserve compatibility with older clients.
[^web-services][^conversation-store][^remote-client]

The isolated [pagination smoke](../app/scripts/electron-chat-pagination-smoke.mjs)
passes desktop and both web services at 1024/390px. Its 200-turn fixture reduces
the first chat response from 703,351 to 11,713 bytes (about 98%), verifies detail
reads on expansion, incremental polling, scroll anchoring and retry, and tests
a simultaneous older read/live update on desktop. This source was unpublished
when the fixture was measured; public-network speed and installed-app update
behavior were not measured by this fixture.

### Transcript identity and completion recovery

The desktop canonicalizes Codex transcript paths before checking the selected
account root, so a Windows junction and its physical target refer to the same
conversation without admitting a different account's file. A newly reported
hook session ID replaces the previous transcript, and Remote drops the old
rendering cache when the response changes session ID. If a completion hook is
missed, the desktop checks the bounded tail of that session's Codex rollout:
only a completion marker written after the latest working hook may release a
stale Working status and its queued messages. Missing or inconclusive evidence
keeps the session busy.[^electron-main][^codex-turn-completion][^remote-client]

### Mobile layout and chat-only mode

The mobile browser viewport uses the device width and permits page scaling for
reading conversation text. The terminal's own touch area retains its vertical
scroll handling. The Android client separately disables its built-in WebView
zoom controls; the shared web change does not replace that native policy.
[^remote-styles][^mobile-remote-screen]

The session header keeps the name and status on one line. **More** contains
session details, notifications, Rename, notes, and the last request captured
by the session's hook. Retry status has its own label. Phones, touch tablets,
unfolded phones and the native APK keep chat-only mode. Model, delivery mode
and task delegation remain available in **More**.

From 1.8.2.127, touch devices use a full-width editor with attachment, voice
input, voice settings and Send or Queue on a separate row. Each touch target
is at least 44px high. The draft grows to 32% of the visible viewport, up to
180 pixels, then scrolls internally. The queue, suggestions, attachments and
voice panel share a separate scroll area. When the keyboard reduces the phone
viewport, the bottom navigation and its system inset are hidden together.
Closing the keyboard restores both. Reload Remote after upgrading the host
to refresh cached assets. Dashboard and the APK's WebView share these assets.

Chat-only mode applies below 801 CSS pixels, when a coarse touch pointer is
available, or when the native APK flag is present. It overrides stale terminal
or browser preferences without overwriting the desktop's saved preference.
Above 800 CSS pixels, the sidebar remains available beside the conversation;
narrower screens use the existing drawer. Conversation turns are limited to
880px for readability on large tablets, and the composer to 920px. Folding,
unfolding and rotation retain the selected session, draft and chat-only mode.

The isolated workspace Electron fixture verifies 320/360/390/430px phone widths,
the full-width editor and separate toolbar, horizontal overflow, More actions, Escape
and outside dismissal, and a simulated Android visual viewport shrink/restore.
Remote and Dashboard interaction checks preserve model/effort edits, attachments,
image node retention, file previews, asynchronous questions and queued delivery.
The fixture saves its captures to
`output/workspace-{remote,dashboard}-390-mobile-idle.png`
and `-mobile-keyboard.png`. The keyboard fixture simulates viewport changes and
does not replace physical Android/iPhone keyboard or pinch-zoom verification.

`npm run electron:mobile-chat-layout-smoke` uses an isolated Remote service,
synthetic Korean conversation and Chromium touch emulation. It checks folded
344×882, unfolded 768×920, tablet portrait 820×1180, tablet landscape 1180×820
and large tablet 1366×1024 CSS-pixel viewports, stale desktop preferences,
absence of terminal streams on touch devices, More actions and draft retention
across fold/rotation sizes. A separate layout-flag transition checks APK
detection without simulating native authentication. Returning to a desktop
viewport restores its saved terminal mode. Captures and a self-contained HTML
comparison gallery are generated in `output/mobile-chat-device-review/`;
`verification.json` explicitly records that these are rendered viewport
simulations rather than physical device tests.

### Terminal fit and bottom clipping

Development source 1.8.1.81 on 2026-10-13 corrects the terminal's fitted content area:
`clientWidth` and `clientHeight` include padding, which previously let the
terminal extend 16px below the single-session content boundary and clip its
last row. Fitting now subtracts all four padding edges. A container
`ResizeObserver` schedules a refit when the composer or pane changes size,
including changes without a window resize; disposal disconnects the observer
and cancels the pending frame. The desktop PTY's row and column counts remain
unchanged.[^remote-client]

A real SSE fixture with a 120-column, 100-row terminal and a final-row footer
reproduced the clipping before the change. Afterward, Remote and Dashboard
passed 22 geometry/footer checks across 1440×1132, 1024×760 and 390×844 views,
composer growth/shrink before the next state poll, and desktop split panes.
The fixture sent no input to the host. Captures were visually checked, and
11 existing touch/mobile-layout checks passed. Evidence is retained in
`output/remote-terminal-bottom-baseline.log`,
`output/remote-terminal-bottom-fixed.log` and `output/remote-terminal-smoke/`.
The original source change used web cache v95; it is included in the
published [1.8.1.82 host](release-1-8-1-82.md), whose cache is v99.
[^remote-terminal-smoke]

### Session model memory

On 2026-10-13, read-only inspection of the reported ProjectWitch session
found `gpt-6.1-sol` / `xhigh` / Fast in the actual terminal and Sol / xhigh
in its latest turn context, while the running host's model API still returned
`gpt-5.6-luna` / `max` / priority. Saved settings were Sol; those settings alone
do not establish the currently running model. The installed host had not yet
received this source correction.

The native-model repaint guard now expires after two seconds. A thread snapshot
may arrive after the current footer has already repainted; waiting indefinitely
for that unchanged footer to change again could retain an older model. Once
the guard expires, a visible native footer reconciles the model, effort and
speed. Identical notifications do not restart the wait. When a popup hides the
footer, confirmed native settings remain authoritative over an older transcript.
Explicit next-start settings are preserved. Regression tests reproduce the
Sol-footer/Luna-snapshot mismatch and verify the correction; the focused model,
launcher and routed-session suites pass 111 checks. This change updates desktop,
Remote and Dashboard through the shared host model service and was unpublished
when this was recorded as [1.8.1.81 source](release-1-8-1-81.md).[^session-model-memory][^session-model-memory-tests]

## Qwen chat (2026-10-15 source)

Local Qwen sessions now support Chat in Remote and Dashboard, using the same
transcript adapter as desktop Chat. User and assistant messages, reasoning,
parallel tool calls and their matching results, related files and image messages
use the existing chat surface. Recent history loads first; earlier messages,
image bytes and work details load on demand. Ordinary messages use the existing
host submission coordinator and target the selected Qwen session. The assistant
label displays **Qwen**.[^qwen-chat][^chat-render]

Qwen's native `message.parts` JSONL records are adapted individually, preserving
the conversation store's original byte offsets and incremental ingestion.
Transcript roots use `QWEN_RUNTIME_DIR`, then `QWEN_HOME`, then `~/.qwen`, with
`projects` appended. Association requires the exact provider session ID or that
agent's persisted SessionStart hook note, matching the project folder and a
transcript inside the configured Qwen roots. No newest-file guess or Codex
transcript fallback is used. This does not add Qwen automatic session resume.
[^qwen-chat][^conversation-store]

Managed Qwen hooks now invoke the shared Node helper directly inside Qwen's
configured shell. The previous nested PowerShell invocation could fail before
sending SessionStart or work events. Unrelated project settings and user hooks
are preserved. After installing the host update, restart an existing Qwen
session so it reads the new managed hooks. A final assistant response ends the
displayed work state; background auto-memory request telemetry cannot turn it
back into Working. Qwen `ask_user_question` calls are detected and shown, but
native structured answers still use **Answer in terminal**. Qwen model/effort
editing is not added by this change.[^qwen-chat][^chat-transcript]

Installed Qwen **0.25.1** passed an isolated native CLI check against a loopback
mock API: SessionStart identity, native transcript ingestion and final idle state
passed, including a background memory request. Remote and Dashboard each passed
**1100px and 390px** browser checks for messages, images, file previews, parallel
tool results, earlier-history loading, message submission and Terminal switching.
The TypeScript/Vite build and the release **1,424-test / 195-file** suite passed,
including the added managed-hook regression. Real user sessions and external
model APIs were not used for these
checks. This source shares cache **v100** with the ZIP, Claude answer and video
fixes in [1.8.1.83](release-1-8-1-83.md).[^qwen-chat-cli-smoke][^qwen-chat-ui-smoke]

## Slow chat responses and external export access (1.8.2.01)

One latest read per session remains in flight while ordinary state polls reuse it.
Explicit latest/file refreshes coalesce into one follow-up; session changes and
hidden native pages abort superseded requests. Each network read has a 20-second
deadline. Slow responses are no longer repeatedly discarded by newer poll IDs.

Remote pages request `files=defer`. Indexed text and compact tool summaries wait
at most 150ms for file metadata; outstanding checks continue in the existing
eight-worker queue and reuse per-path promises. Bounded follow-up reads supplement
file cards without resetting the loaded history window. Older-page loading keeps
its existing scroll-anchor behavior. Tool JSON envelopes are decoded before path
discovery so escaped CR/LF fragments do not become accidental UNC shares.

Owner is a GitHub username, compared with OAuth's verified `login`. Email addresses,
profile URLs and invalid username syntax are rejected before saving and before
Remote/tunnel startup. Explicit exports outside projects still require the owner;
approved guests do not acquire this access. A corrected saved owner takes effect
at the next app start when applying the setting through an offline configuration.

## Conversation UX prototype

The interactive Remote prototype keeps the conversation as the primary surface
and shows a completed result in transcript order without requiring the operator
to expand its work log first. Tool activity remains collapsible, while long
answers constrain tables and code blocks to their own horizontal scroll areas.
Single-session, side-by-side, and long-result states are selectable in one file
for layout review.[^remote-chat-ux-mockup]

Files, source control, and session status share one right sidebar. The status
tab follows the active conversation pane and summarizes alias, provider, model,
connection, lifecycle, project path, and synchronization state. Completion,
question, and error events update the tab badge without forcing the sidebar
open. Desktop users can collapse the sidebar to recover conversation width;
mobile users open it as an overlay drawer. This file is a design prototype, not
an assertion that the production Remote client already implements every shown
interaction.[^remote-chat-ux-mockup]

[^web-services]: Dashboard and Remote server
[^web-tests]: Remote authentication and endpoint tests
[^session-create-broker]: Acknowledged Remote session creation broker
[^session-activation-broker]: Acknowledged Remote activation and explicit Restart
[^session-context-menu]: Session context-menu target and actions
[^session-model-ui-smoke]: Remote model controls and context-menu Restart UI verification
[^remote-client]: Remote PWA client
[^remote-terminal-smoke]: Remote and Dashboard terminal footer and container-resize verification
[^session-model-memory]: Current native model observation and per-session model memory
[^session-model-memory-tests]: Native model repaint reconciliation and restart memory regression checks
[^remote-attachments]: Shared image, text document and ZIP attachment classification, limits and message paths
[^remote-attachments-smoke]: Real Remote and Dashboard attachment selection, upload and submission
[^remote-submissions]: Durable submission deduplication
[^remote-requests]: Request deadlines and latest-response ordering
[^chat-render]: Chat turn and tool DOM rendering
[^chat-questions]: Shared question and permission card parsing
[^chat-transcript]: Transcript decoding and pending native questions
[^qwen-chat]: Qwen native records, lifecycle and session ownership
[^qwen-chat-cli-smoke]: Isolated installed Qwen CLI with managed hooks and a loopback model API
[^qwen-chat-ui-smoke]: Remote and Dashboard Qwen chat verification at 1100px and 390px
[^question-ui-smoke]: Desktop and Remote question visibility smoke
[^claude-question-responder]: Claude form identity, native selection and final review verification
[^claude-question-cli-smoke]: Actual Claude CLI with an isolated profile and local mock API
[^command-approvals]: Live Codex command approval identity and verified native selection
[^approval-ui-smoke]: Desktop, Remote and Dashboard approval choices and changed-command checks
[^approval-cli-smoke]: Isolated real Codex command approval allow and deny verification
[^remote-queue-smoke]: Remote and Dashboard queue activation and completion smoke
[^remote-styles]: Remote typography and responsive layout
[^electron-main]: Desktop browser ownership and Remote frame provider
[^conversation-store]: Session-bound history paging and deferred work details
[^codex-turn-completion]: Codex transcript completion fallback for missed hooks
[^pty-submit]: PTY message formatting and ordered submission
[^mobile-remote-screen]: Android Remote WebView and back navigation
[^remote-chat-ux-mockup]: Remote conversation and session-status UX prototype
