---
type: Product Behavior
title: Desktop chat view
description: "Transcript-backed chat for Codex, Claude and Qwen: history loading, layout, model and effort controls, file cards and links, composer and delivery modes, questions, approvals and validation."
tags:
  - ux
  - chat
  - sessions
status: stable
last_updated: 2026-11-28
stale_after: 2027-02-28
sources:
  - id: chat-submission
    resource: ../app/electron/services/chat-message-submission.mjs
    title: "Host chat submission and conversation reset coordination"
  - id: pane-slot
    resource: ../app/src/components/PaneSlot.tsx
    title: "Pane and tab host"
  - id: terminal-area
    resource: ../app/src/components/TerminalArea.tsx
    title: "Terminal and chat surface"
  - id: terminal-path-service
    resource: ../app/electron/services/terminal-path-service.mjs
    title: "Local filesystem and file URL resolution"
  - id: chat-view
    resource: ../app/src/components/ChatView.tsx
    title: "Persistent chat history and artifacts"
  - id: chat-styles
    resource: ../app/src/components/ChatView.css
    title: "Readable conversation columns and responsive composer"
  - id: chat-model-picker
    resource: ../app/src/components/ChatModelPicker.tsx
    title: "Chat model and reasoning-effort selection"
  - id: chat-model-change
    resource: ../app/src/lib/chatSessionModel.ts
    title: "Per-session model application and send locking"
  - id: chat-model-smoke
    resource: ../app/scripts/electron-chat-model-smoke.mjs
    title: "Native Chat picker and full workspace model application"
  - id: claude-question-responder
    resource: ../app/electron/services/claude-question-responder.mjs
    title: "Guarded native Claude structured question answers"
  - id: claude-question-cli-smoke
    resource: ../app/scripts/claude-question-cli-smoke.mjs
    title: "Installed Claude question, custom answer and checkbox verification"
  - id: chat-markdown
    resource: ../app/src/components/ChatMarkdown.tsx
    title: "Chat file links and fenced code rendering"
  - id: chat-paths
    resource: ../app/src/lib/chatPaths.ts
    title: "Normalized Chat links and pasted image paths"
  - id: chat-image
    resource: ../app/src/components/ChatImage.tsx
    title: "Inline image previews and attachment viewer"
  - id: chat-files
    resource: ../app/src/components/ChatFiles.tsx
    title: "Response-specific file cards and searchable file dialog"
  - id: chat-file-associations
    resource: ../app/src/lib/chatFiles.ts
    title: "Response ownership, file deduplication and history-page merging"
  - id: chat-file-evidence
    resource: ../app/electron/services/chat-files.mjs
    title: "Referenced file paths and confirmed write-tool results"
  - id: chat-files-smoke
    resource: ../app/scripts/electron-chat-files-smoke.mjs
    title: "Native image bounds and response file dialog verification"
  - id: chat-images
    resource: ../app/electron/services/chat-images.mjs
    title: "Bounded native transcript image extraction"
  - id: chat-work-state
    resource: ../app/src/lib/chatWorkState.ts
    title: "Live Chat work and completion precedence"
  - id: chat-transcript
    resource: ../app/electron/services/chat-transcript.mjs
    title: "Provider transcript lifecycle and timestamp extraction"
  - id: chat-copy
    resource: ../app/src/components/ChatCopyButton.tsx
    title: "Chat clipboard actions and feedback"
  - id: terminal-startup-prompt
    resource: ../app/src/lib/terminalStartupPrompt.ts
    title: "Live Codex startup questions and verified selection"
  - id: chat-question-smoke
    resource: ../app/scripts/electron-chat-question-smoke.mjs
    title: "Desktop, native terminal startup and Remote question verification"
  - id: command-approvals
    resource: ../app/electron/services/command-approval.mjs
    title: "Live Codex command approval recognition and guarded answers"
  - id: approval-ui-smoke
    resource: ../app/scripts/electron-chat-approval-smoke.mjs
    title: "Chat, Remote and Dashboard approval choices and stale-command verification"
  - id: approval-cli-smoke
    resource: ../app/scripts/codex-approval-cli-smoke.mjs
    title: "Isolated installed Codex allow-once and denial verification"
  - id: conversation-store
    resource: ../app/electron/services/conversation-store.mjs
    title: "Per-session conversation store"
  - id: qwen-chat
    resource: ../app/electron/services/qwen-chat.mjs
    title: "Qwen native transcript and lifecycle adapter"
  - id: electron-main
    resource: ../app/electron/main.mjs
    title: "Chat transcript paging and background ingestion"
---

# Desktop chat view

Behavior of the desktop chat view that sits beside the terminal for Codex,
Claude and Qwen sessions. Split out of
[Workspace interactions](workspace-interactions.md). The Remote and Dashboard
chat client is described in [Remote and Dashboard chat](remote-chat.md), and
terminal behavior in [Terminal view](terminal-view.md).

## Contents

* [Chat availability and history loading](#chat-availability-and-history-loading)
* [Local Qwen chat](#local-qwen-chat)
* [Chat host submission coordinator](#chat-host-submission-coordinator)
* [Lazy work details and pagination](#lazy-work-details-and-pagination)
* [Chat layout and fixed footer](#chat-layout-and-fixed-footer)
* [Session message cards](#session-message-cards)
* [Chat model and effort controls](#chat-model-and-effort-controls)
* [Model change apply rules](#model-change-apply-rules)
* [Message actions and file cards](#message-actions-and-file-cards)
* [Changed-file summaries and file lists](#changed-file-summaries-and-file-lists)
* [Chat inline-code path links](#chat-inline-code-path-links)
* [Chat file links and image previews](#chat-file-links-and-image-previews)
* [Pinned work indicator](#pinned-work-indicator)
* [Command approval prompts](#command-approval-prompts)
* [Chat composer and delivery modes](#chat-composer-and-delivery-modes)
* [Submission, steering and conversation binding](#submission-steering-and-conversation-binding)
* [Delivery and steering validation](#delivery-and-steering-validation)
* [Codex startup questions](#codex-startup-questions)
* [Claude question form](#claude-question-form)
* [Chat smoke and release validation](#chat-smoke-and-release-validation)

## Chat availability and history loading

All agents, including [Antigravity CLI](gemini-cli.md), have a terminal view. Codex, Claude and Qwen additionally have a
transcript-backed chat view; other tools remain terminal-only. Sending to an
inactive chat-capable session first activates it and then waits for startup
readiness before delivery.[^terminal-area]

Chat history is loaded from a durable SQLite index keyed by MultiAgent agent,
provider, and provider session ID. Chat initially requests the latest **five user
turns** with their complete assistant runs; scrolling near the top requests five
earlier turns. An independent latest-sequence cursor requests only new blocks
during live updates, preserving the older-history cursor. Prepending uses the
visible message's position as a scroll anchor, including when a live answer
arrives during the request. A failed older-page request preserves the thread and
offers retry. Loaded history is bounded to **120 user turns**; Jump to latest
refetches the latest page if its end has been evicted. Local composer text is recorded before PTY delivery then
confirmed against the provider transcript without duplication. Local files are
attached to the assistant response that created, modified or referenced them. The
rendered thread keeps tool calls in transcript order, groups only adjacent tool
work, labels assistant output by provider, and exposes a jump-to-latest control
when the operator reads above newly arriving output.[^chat-view][^chat-files][^conversation-store]

Cold provider transcripts with more than 256 KiB left to import are indexed in
the background with a yield between batches. Chat shows a compact recent tail
while indexing, then replaces it with sequenced history. Live work state and
questions remain available independently of the history page. This does not
delete or rewrite the provider transcript.[^electron-main][^conversation-store]

## Local Qwen chat

The 2026-10-15 source also enables local Qwen Chat. Its native message parts,
reasoning, tool calls/results and images feed the shared paged conversation
store; ordinary messages use the existing host submission path. Session identity
comes from the exact Qwen ID or the same agent's verified SessionStart note,
without choosing another conversation in the project. Managed hooks use the Node
helper, and background memory extraction no longer leaves completed chat in
Working. Existing Qwen processes need Restart after the host update to load the
new hooks. Structured Qwen questions retain the terminal answer action.
See [Qwen Remote chat](remote-chat.md#qwen-chat-2026-10-15-source) for root
configuration, scope and native CLI/browser validation. The release status is
tracked in [1.8.1.83](release-1-8-1-83.md).[^qwen-chat]

## Chat host submission coordinator

Chat's host submission coordinator is shared by desktop, Remote and Dashboard.
For a local Codex message, it checks that the actual terminal composer is empty
and ready before typing. Desktop Chat gives immediate and queued messages the
same priority. On an idle local Codex or Claude session it clears a recognized
terminal draft once and waits for the empty prompt before pasting. This discards
unsent terminal text, including text present when the queue drains. A changed
session, concurrent typing or pending approval blocks replacement. Unconfirmed
submissions pause the queue for review without replaying the message. Explicit steering
may proceed during work but still requires an empty native composer. Ordinary
single-line input sends one Enter after the 500ms paste-burst window even if
the terminal's footer continues repainting. Multiline render/settling and
process/conversation identity checks remain in force. The isolated
[native submission smoke](../app/scripts/codex-chat-submit-smoke.mjs) verifies
one actual Codex user record under simulated continuous repaint events, draft
rejection before any write and explicit retry after review. Publication remains
pending.[^chat-submission][^electron-main]

## Lazy work details and pagination

Paged history carries short tool labels, completion/error state and identity;
raw command output and diffs are fetched only when an individual work item is
expanded. Detail requests bind the block IDs to the owning agent, provider
session and stored conversation. Native attachment reads wait until the user
message approaches the viewport, while unchanged polling keeps loaded previews
in place.[^chat-view][^conversation-store]

2026-10-14 source validation uses an isolated 200-turn SQLite fixture: the
initial response falls from **703,351 bytes** (the previous 400-block request)
to **11,713 bytes** (five complete turns with compact work records), about 98%
less. The [pagination smoke](../app/scripts/electron-chat-pagination-smoke.mjs)
checks desktop plus Remote/Dashboard at 1024/390px, lazy details, delta polling,
scroll anchoring, concurrent live updates and retry. These are fixture results,
not a public-tunnel latency measurement. The change is published in
[EXE 1.8.1.82](release-1-8-1-82.md).

## Chat layout and fixed footer

Desktop Chat centers the conversation and composer in a shared 760px reading
column with a proportional UI font; code and tool output retain a monospace
font. User messages use right-aligned bubbles with a quiet author label below;
assistant narrative starts on the left with the Acedia icon and provider label.
Multiple user image previews wrap within the bubble. Consecutive tool work and reasoning remain collapsed
until opened, keeping their transcript position and full details. Reply copy
copies assistant narrative only; code-block copy preserves the plain source
without its language label or controls. Copy success and failure are announced
on the relevant button.[^chat-view][^chat-markdown][^chat-copy][^chat-styles]

Desktop Chat shows one live work indicator above the composer, with the current
tool, elapsed time and **Work details** action. The conversation does not repeat
the indicator. This same status bar covers session startup and recovery, remains
visible during an asynchronous question, and disappears when work completes.
The fixed footer orders **Working → message queue → composer** separately from
the conversation scroll area. Scrolling history leaves the queue in place;
long queues scroll within their own bounded area without moving the transcript.
[^chat-view]

## Session message cards

The 2026-11-13 source presents received Acedia session messages as readable cards
in desktop Chat and the shared Remote/Dashboard Chat. Each card shows the saved
sender and recipient names, the complete UTF-8 inbox body as Markdown, a body-copy
action and collapsed transport details. The ASCII terminal notification remains
unchanged; no extra input or model request is sent. Older direct-text handoffs
also use the card when their exact delivery envelope is still verifiable.

This is a read-only projection at the shared chat API boundary, after page
selection. Source text, durable conversation blocks, sequence cursors and runtime
receipt states stay intact. Resolution requires the target session, conversation,
envelope hash and original inbox request binding; rotated hot receipts can use
the inbox's exact delivery binding without scanning archives. Missing content is
labelled unavailable rather than inferred from the notification. The card's
**Received / 수신됨** means the envelope exists in that conversation, not that the
AI read its body or started work. Viewing/copying a card does not mark AI inbox
messages read or activate board reference-read lines. Empty delta and ordinary
chat pages skip mailbox lookup. Tests use isolated stores and both Codex/Claude
transcript decoders, plus Node/SSR renderer checks; the running user app and
operational sessions are not manipulated by these checks.

## Chat model and effort controls

Local Codex and Claude Chat composers show a single current-model button.
It opens a compact picker above the input for both model and reasoning effort;
choose a model and one of its supported effort values, then select **Apply**.
Changing the model retains a supported effort or uses the new model's default.
Codex options come from that session's logged-in or routed account. Claude
options come from installed CLI help, with availability checked by Claude at
launch. Unsupported providers and SSH retain their provider label.
[^chat-model-picker][^chat-model-smoke]

Unconfigured local sessions use the host's Acedia defaults, edited at
**Settings → Agents → Codex / Claude → Default model**. Model and effort are
configurable for both; Codex also has a default Fast toggle. Explicit session
choices and remembered terminal changes take priority. Saving a default takes
effect at a future unconfigured launch and preserves existing session choices.
See [Acedia model defaults](agent-launch-options.md#acedia-기본-모델).

## Model change apply rules

Apply is available after work and questions finish, with no queued message
waiting to send. The existing model service saves a session override, stops
model inheritance for that session, and resumes the same conversation with the
same account. Other sessions and provider defaults are unaffected. The host
checks the replacement CLI's start hook before acknowledging success. For Codex
with missing hooks, the host can also verify its empty native composer after
the input settles. This check rejects drafts, queued input, active work and
questions, and runs again immediately before restart. Merely having a live
process or an old completed transcript does not make it ready. Message
send and queue draining are held during the change, including a terminal/chat
toggle; draft text and attachments remain intact. Failure is visible in the
picker. Auxiliary workspace windows can inspect the settings; changes use the
main workspace. The local picker also works in Company without enabling Remote
or Tunnel. A stopped session can also apply a different model and resume its
existing conversation when the transcript is available. See
[session model execution rules](agent-launch-options.md#실행-규칙).
[^chat-model-change][^chat-model-smoke]

Unchanged settings, including an implicit default effort, keep Apply disabled
with an "already applied" explanation. Changed settings distinguish active
work/questions from readiness still being checked. An open picker refreshes
unconfirmed readiness every two seconds while retaining the user's selection.
The current effort remains in the model button's tooltip and the popup.

After resuming with an explicit model, older transcript turns cannot overwrite
the new launch label. A newer turn context can still reflect a model changed
through the CLI. The picker supports Escape, focus return, keyboard option
selection, outside dismissal, dark/light themes and narrow split panes.
Model lookup scans backward in bounded chunks and caches the last record, so
large image records or long tool runs do not turn the current model into
"defaults". The popup shows the current model above the choices and scrolls to
its selection. Active Chat also refreshes the model every 15 seconds to pick
up CLI changes without a lifecycle transition.
[^chat-model-picker][^chat-model-smoke]

## Message actions and file cards

The user message's edit icon reuses its text in the composer for a new request;
it preserves an existing draft and leaves stored conversation history intact.
The assistant quote icon references selected text within that answer, or the
answer text when no selection belongs to it, capped at 2,000 characters. The
composer shows a removable reference banner and retains it with the draft per
session. An empty request cannot send a quote by itself. Sending a quoted
request includes the reference as Markdown blockquote text. Conversation
files appear below the assistant response that used them, with filename, type
and size. Confirmed write/edit/patch or image-generation results are grouped as
**Created or modified files**; existing paths read or mentioned in the response
are **Related files**. Related files start collapsed. Select the heading with
the file count to show the cards and any **View all N files** button.
A proposed or failed edit does not prove a saved result.
Files whose creation cannot be confirmed remain related files. A later request
does not repeat the previous answer's file cards. Cards use the workspace opener
for document or image previews.[^chat-view][^chat-files][^chat-file-evidence][^pane-slot]

## Changed-file summaries and file lists

Confirmed code/document edits appear in an **Edited N files** summary with
three relative paths and **View changes**. Additional files open a searchable
dialog; expanding a file shows its recorded diff. Totals sum successful edits
within the answer, before preview truncation. Unknown baselines (whole-file
replacement, replace-all, old clipped inputs) omit totals. Deleted files remain
in the change summary. There is no Undo action without a reliable prior-file
snapshot. Images, HTML previews, archives and related files retain their cards.

The remaining files show up to three cards, prioritizing created/modified
files. Four or more add **View all N files**, opening a searchable dialog
with paths, separate groups, scrolling and file preview actions. Esc or an
outside click closes it; keyboard focus returns to the opener. Group counts and
the dialog reflect all files detected for that response rather than the three
inline cards. Loading older pages merges their file associations without
replacing more recent answers. Existing stored history is read per page without
reimporting transcripts, and no project-wide directory scan is performed.
File checks use asynchronous I/O (up to eight per page), deduplicate paths and
cache existing files for five seconds and misses for thirty seconds. A newly
confirmed write invalidates a cached miss. File association pages are cached;
ingestion does not synchronously inspect linked files. Paths are scoped to the
owning agent/session; missing references are omitted. Markdown and file URLs decode once,
while literal tool paths and code spans preserve percent characters.
[^chat-files][^chat-file-associations][^chat-file-evidence][^conversation-store]

Chat coalesces file-change notifications, ignores other sessions' events and
allows one refresh at a time. Indexed sequence IDs preserve unchanged history
and update an existing block without duplication. Closed tool groups and
individual diffs are rendered only when expanded; clock and status updates
reuse the conversation elements. See the [UX review](chat-ux-review-2026-10-08.md)
for measured timings and the source-only validation status.

## Chat inline-code path links

Desktop chat also turns inline-code file and folder paths into clickable links,
including project-relative output paths. Markdown links with Windows drive paths
use the same local open action; external HTTP links keep their normal browser action.
Fenced source remains selectable source text. When a short generated path omits
`output/`, the resolver checks that project output directory after direct project and
Docs matches, so a matching project-relative file takes precedence.

## Chat file links and image previews

Desktop Chat opens Markdown file links, inline-code paths and recognizable bare
file paths through the workspace file opener. Windows `/G:/...` notation is
normalized to its drive path; encoded Markdown targets decode once, while file
URLs retain their own decoder. Spaces, Korean names, literal percent escapes,
dot-relative paths and source line anchors are supported. Fenced source remains
source, HTTP links retain browser behavior, and executable URL schemes stay
blocked.[^chat-markdown][^chat-paths][^terminal-path-service]

Local image links and pasted image paths show inline thumbnails, resolved
against the session's project folder. Visible images load on demand and open
the existing zoom/pan/copy viewer when clicked. Codex and Claude attachments
already indexed in history can recover their bitmap from the original provider
record using the stored source offset. The separate image read checks the
owning agent, source generation and block content; bitmap data is excluded from
normal history polling. Each image is capped at 25 MB and source-record reads
at 36 MB. Missing originals show an unavailable preview. Native user images
remain user messages, including image-only turns.[^chat-view][^chat-image][^chat-images][^conversation-store]

Preview width follows the image's natural dimensions and aspect ratio while
respecting the available message width and height limit. The image, rounded
frame and background share the same size. Wide and portrait images remain
inside user bubbles and narrow panes. Sizing updates on image load and does not
restart reads during history or work-state polling.[^chat-image][^chat-styles]

The native file/image smoke checks frame bounds and preserved aspect ratios at
1440/390/300px, dark/light themes, 150 files in the searchable dialog, the
three-card threshold, file preview routing, focus/Esc, live list refresh,
older-page merges, session isolation and loaded-image identity. Source validation
passed all 1,214 tests in 180 files and the TypeScript/Vite build. The model,
image and file changes shipped in [EXE 1.8.1.68](release-1-8-1-68.md); the
[2026-10-08 review](chat-ux-review-2026-10-08.md) records UI evidence.[^chat-files-smoke]

Markdown renderer component types and transcript turn keys remain stable during
status polling, new answer blocks and older-history prepends. A loaded image is
not unmounted or reread merely because the conversation refreshes. Supplied
bitmap data paints directly; disk images retain on-demand loading. Thread size
changes follow the latest message only while the reader is already at the
bottom, keeping older-history reading in place.[^chat-view][^chat-markdown][^chat-image]

## Pinned work indicator

A pinned work indicator above the composer shows work state, the current action
and elapsed time while earlier messages are being read. Its work-details button
opens and reveals the latest tool group, or jumps to the latest message when
there is no tool group. Live transcript work
appears even before a work hook arrives; a timestamped completion ends stale
work, while a later work hook or a new submission starts the indicator again.
A markerless transcript tail remains inconclusive. Stop/Esc ends the local
indicator; closing an image viewer with Esc leaves the agent running. Synchronous
questions retain their answer controls, and asynchronous questions can coexist
with ongoing work. Codex's live queued-question hint accepts both `Shift+Tab`
and older `Shift+Up` forms. The answer service reads that hint to open the
native form with the corresponding shortcut before verifying its question and
sending only the user's answers. Ordinary queued messages or a missing hint
never receive answer keys. A tool call's proposed diff alone does not mark it completed;
its result is required.[^chat-view][^chat-work-state][^chat-transcript]

## Command approval prompts

Current source adds **Approval needed / 승인 필요** for recognized local Codex
command approvals. Chat displays the original reason, environment and command,
and the full recurring approval scope. **Allow once**, **Don't ask again for
this prefix** and **Deny** use the existing answer service, with a separate
terminal action. Full details scroll independently while the buttons stay
visible. The service assigns a current approval ID and verifies the process,
conversation, command, choices and selected row before confirmation. A changed
or partly submitted dialog stops key delivery; unknown forms and SSH retain
the terminal fallback. No command is approved automatically.[^command-approvals]

Isolated desktop Chat and Remote/Dashboard UI checks passed normal and narrow
layouts, all three desktop decisions, exact request identity, changed-command
rejection and verified native arrow delivery. The installed Codex **0.162.1**
fixture also passed allow-once execution of a harmless marker and denial that
cancels the turn, using only a local mock model and fresh profile. These changes
are published in [EXE 1.8.1.82](release-1-8-1-82.md).[^approval-ui-smoke][^approval-cli-smoke]

## Chat composer and delivery modes

The rounded composer has session project/connection context, file attachment,
provider label, queue/send and an interrupt button while work is active. The
context labels describe the current session. Enter sends or queues; Shift+Enter
and Ctrl/Cmd+Enter insert a newline. Text, image attachment and draft persistence
keep the existing delivery flow; choosing files does not submit a message.
For Codex/Claude, a delivery button selects **Steer current work / After
completion** while busy and **Send now / Send in order** when ready. Plain Tab
with a nonempty draft or attachment switches the selection without sending or
moving input focus; Enter or the send button submits using that selection.
The default retains completion reservations. When ready and the queue is empty,
either selection starts the next request immediately. Shift+Tab navigates focus;
autocomplete takes priority over Tab, and IME composition never changes delivery.

## Submission, steering and conversation binding

Desktop Chat sends one `submit_chat_message` request to the host. The host
serializes text and a discrete Enter, waits at least 500ms past the Windows
paste-burst window, and wraps multiline input as a bracketed paste. A working
spinner does not block steering while repainting. The active PTY, window owner
and conversation must remain the intended target. User messages are persisted
after the host submission succeeds. Failed or uncertain submissions retain the
message in an alert with a terminal action and pause the remaining queue until
reviewed; uncertain text is never retried automatically, including after a
Chat/terminal switch.

Steering sends text plus Enter to the provider's existing terminal;
it does not send Escape or restart the turn. Each CLI determines when it can
consume the instruction. Completion reservations stay in Acedia until work and
questions finish. A short input cooldown serializes rapid messages without
changing steering into a completion reservation; pending steers are shown as
such and precede future reservations. Steering preserves the current work timer.
Selection, draft and queue remain isolated per session/conversation across
Chat/terminal switches. Startup, question, dead-session and model-change guards
retain their existing submission restrictions.

A terminal's first provider session ID binds its previously unbound Chat state
to the same conversation. Queued startup requests, drafts, attachments, delivery
selection and submission errors follow that initial binding. An in-flight send
keeps its lock and records its receipt against the newly bound ID. Subsequent
known-conversation switches stay isolated, including the render before reset
effects run. `electron-chat-first-message-smoke.mjs` checks the startup queue,
draft/remount preservation, in-flight binding, queue isolation and failure review.
See the [2026-10-22 investigation](chat-first-request-review-2026-10-22.md) for
the reproduced timing, source verification and remaining installation checks.

## Delivery and steering validation

`electron-chat-delivery-smoke.mjs` verifies these choices, cooldown priority,
completion-only drain, cancellation, conversation/remount isolation, question
protection, autocomplete/newline/IME/focus behavior, Codex/Claude routing and
1024/420/320px dark/light layouts. `codex-steering-cli-smoke.mjs` uses the installed
Codex 0.162.0 with an isolated profile and a loopback model fixture: text plus
Enter reaches an ongoing native response in the same turn, while a follow-up
after completion starts the next turn. A long Korean multiline request reaches
the native transcript intact and starts exactly one additional turn. The UI
smoke also verifies settled multiline submission, no premature saved message,
failure/remount recovery, and no automatic replay. Claude's terminal timing is based on its
[interactive-mode documentation](https://code.claude.com/docs/en/interactive-mode#queue-messages-while-claude-works);
the native-Claude flow was not exercised. Codex's distinction follows the
[official follow-up behavior](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan).
Slash/file autocomplete opens above the card. A required Claude sign-in disables
composer submission and directs the user to the terminal. Startup questions,
structured questions and reserved messages retain their own pinned controls
above the composer.[^chat-view][^pane-slot][^chat-styles]

## Codex startup questions

Codex folder trust and hook-review dialogs appear before the transcript and
SessionStart hook. Desktop Chat reads the current fitted xterm screen and shows
these questions with the original warning, choices and a terminal fallback,
including during starting/recovering. The hidden terminal keeps its geometry so
a session first opened in Chat can attach and receive output. This does not
approve either dialog automatically. Selecting a choice moves from the current
terminal selection, verifies the resulting selection, then sends Enter. A
changed question, missing selector or failed write stops delivery; reviewing
hook details opens the terminal. Old scrollback and exited/inactive sessions do
not supply startup questions. Ordinary queued messages remain held while a
startup question is visible.[^chat-view][^pane-slot][^terminal-startup-prompt]

The native chat-question smoke covers transcript-free startup, the hook dialog's
default second selection, refusal/skip choices, duplicate clicks, changed
questions, first Chat attach, wrapped terminal rows and switching views without
restarting the PTY. Existing structured and asynchronous questions are also
checked on desktop and Remote.[^chat-question-smoke]

## Claude question form

The 2026-10-15 source extends this pinned question form to local Claude
`AskUserQuestion`: all questions appear together with radio choices, multiple
checkboxes where allowed, and a custom-answer field. **Send answers** submits
the completed form; **View terminal** is optional. The host verifies the
process, conversation, call ID, current question and selection before delivery,
then confirms each native movement and the final review. A changed form or
uncertain partial answer stops delivery and is never replayed automatically.
The Claude terminal stream remains byte-for-byte unchanged; a shadow xterm
tracks its current viewport for these checks. Timestamped Claude transcript
records are ordered by event time so a late-flushed earlier user prompt cannot
clear a live question.[^claude-question-responder][^chat-transcript]

Claude **2.1.292** passed actual native three-question, checkbox/custom-answer
and immediate single-question submission cases, followed by resumed work.
The test uses an isolated profile and loopback mock API without a live model.
Desktop Chat, Remote and Dashboard UI checks passed wide/narrow layouts,
failed submissions, exact answer identity and duplicate clicks. All **1,411
tests in 193 files** passed after rechecking three files with the required
tools on PATH and lower concurrency; the TypeScript/Vite build passed.
This feature is included in [1.8.1.83](release-1-8-1-83.md).
[^claude-question-cli-smoke][^chat-question-smoke]

## Chat smoke and release validation

The same smoke also verifies readable columns at 420/800/1280px, dark/light
themes, copy contents and failure feedback, file attachment, newline bindings,
queue/stop behavior, authentication guards and draft preservation across view
switches. It also covers normalized file-link targets, native and Markdown image
previews, attachment viewer/copy, progress during hook lag, completion and new
submission, and pinned status visibility in dark/light and narrow layouts.
Image regressions assert the same loaded DOM image survives status updates,
answer-block appends and older-history prepends without additional disk reads
or native-attachment reads. Conversation action checks cover role alignment,
request reuse, quote submission, per-session draft/reference isolation and
artifact preview routing.
Clipboard and file-picker delivery use fixtures; these checks do not
replace an installed-app OS dialog/clipboard test.[^chat-question-smoke]

2026-10-08 source validation passed 73 focused Chat/path/store/IPC checks,
the native desktop/startup/Remote chat-question smoke, and the TypeScript/Vite
build. The full app suite subsequently passed all 1,188 tests in 177 files.
The usage-client distribution failure was traced to its six-second polling
window: the independent watcher's account-quota probe and next collection cycle
could deliver the event after the test's last snapshot. The regression now waits
for fresh receiver state and verifies successful delivery and watcher shutdown.
Details are recorded in the [collector guide](central-usage-collector.md).

The subsequent chat UX implementation passed 18 focused tests in five files,
the TypeScript/Vite build, and the extended native desktop/startup/Remote smoke.
Remote was checked at 1024px and 390px; desktop theme and geometry checks cover
420/800/1280px. The earlier full-suite result above belongs to the previous
validation, not a rerun of all tests for this UX change. The implementation and
image-flicker reproduction are recorded in the
[chat UX review](chat-ux-review-2026-10-08.md).

Release 1.8.1.66 then verified all 1,193 tests in 177 files, 24 mobile checks,
the Standard build, packaged runtime/lifecycle checks and public download/update
delivery from 1.8.1.64 and 1.8.1.65. The Git-dependent test file required a rerun
after restoring Git to the test process PATH. The search-layout request is an
additional HTML draft; the released desktop search continues its existing flow.
Evidence and publication details are in the [release record](release-1-8-1-66.md).

[^pane-slot]: Pane and tab host
[^terminal-area]: Terminal and chat surface
[^terminal-path-service]: Local filesystem and file URL resolution
[^chat-view]: Persistent chat history and artifacts
[^chat-styles]: Readable conversation columns and responsive composer
[^chat-model-picker]: Chat model and reasoning-effort selection
[^chat-model-change]: Per-session model application and send locking
[^chat-model-smoke]: Native Chat picker and full workspace model application
[^chat-markdown]: Chat file links and fenced code rendering
[^chat-paths]: Normalized Chat links and pasted image paths
[^chat-image]: Inline image previews and attachment viewer
[^chat-files]: Response-specific file cards and searchable file dialog
[^chat-file-associations]: Response ownership, file deduplication and history-page merging
[^chat-file-evidence]: Referenced file paths and confirmed write-tool results
[^chat-files-smoke]: Native image bounds and response file dialog verification
[^chat-images]: Bounded native transcript image extraction
[^chat-work-state]: Live Chat work and completion precedence
[^chat-transcript]: Provider transcript lifecycle and timestamp extraction
[^chat-copy]: Chat clipboard actions and feedback
[^terminal-startup-prompt]: Live Codex startup questions and verified selection
[^chat-question-smoke]: Desktop, native terminal startup and Remote question verification
[^claude-question-responder]: Claude native form, answer and final review verification
[^claude-question-cli-smoke]: Isolated actual Claude CLI AskUserQuestion and resume smoke
[^command-approvals]: Live Codex command approval recognition and guarded answers
[^approval-ui-smoke]: Chat, Remote and Dashboard approval choices and stale-command verification
[^approval-cli-smoke]: Isolated installed Codex allow-once and denial verification
[^conversation-store]: Per-session conversation store
[^qwen-chat]: Qwen native transcript and lifecycle adapter
[^electron-main]: Chat transcript paging and background ingestion
[^chat-submission]: Host chat submission and conversation reset coordination
