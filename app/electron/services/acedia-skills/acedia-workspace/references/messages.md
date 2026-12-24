# UTF-8 handoffs and receipts

Use `acedia_session_message_send` for original text, including Korean. Supply
one of message, messageBase64 or an existing UTF-8 messageFile, a stable
requestKey, the exact receiving Acedia sessionId and, when known, its native
expectedConversationId. Do not shell-interpolate Unicode into a CLI input.

## Write a readable handoff

Identify an interim update or final handoff in the first sentence and state the
outcome in plain language. For a substantial report, separate **Conclusion**,
**Completed**, **Remaining work**, **Issues**, and **Evidence** with Markdown
headings or bullets and blank lines; omit sections that add nothing. In Korean,
use 결론, 완료한 일, 남은 일, 발견한 문제, 근거. Keep normal word spacing and
explain abbreviations on first use instead of joining counters, English terms
and Korean into compressed strings.

Put document links, run IDs, hashes and log locations under Evidence rather
than packing them into the conclusion. Distinguish a completed check from a
completed task and a final handoff; retain failures and unverified scope. Link
to a detailed report when the evidence is long. Do not rewrite an already
stored original to improve its presentation or silently change its meaning.

## Delivery and waiting

Delivery is automatic. An idle receiver is notified at once. A receiver that is
working is notified right after its current turn ends, in the order sent. A
text of up to about 7,000 characters is attached to the notification, so the
receiver reads and acts on it in the same prompt.

To wait for a reply, finish your turn. The reply is delivered to you the same
way, and a message that arrived while you worked is delivered when you stop.
Do not poll the inbox, sleep, re-read the board or resend to wait: those calls
keep your session busy, which delays the very delivery you are waiting for.

When a notification arrives with attached text, act on that text. Call
`acedia_session_message_receive` with the messageId only when no attached text
is visible, which is the case for long messages. Do not infer a body from the
notification line itself. Replies can reference replyTo.

## Transport and receipts

For an authorized instruction to an existing inactive local Codex/Claude session,
set `startIfOffline:true` with the same message and stable requestKey. The host
saves the original before starting that exact registered session in the background,
then checks input readiness and queues/notifies in order. Existing active sessions
are retained. The default is false; `notify:false` never starts a session.
Inspect `activation` separately from `delivery`: a process starting does not prove
the instruction was received or the work began. Login, questions, drafts and
approvals remain explicit. An interrupted startup becomes unconfirmed; reconcile
the same session/key before an explicit retry. Never use another key just to retry.

When `acedia_session_status` reports `composer-draft` and the user authorizes
discarding that draft, repeat the exact original text and `requestKey` with
`replaceDraft:true`. This authorizes only the current attempt. The host confirms
the empty composer before typing and reports `draftCleared` on the delivery
receipt. Questions, approvals and running turns are handled separately.

The inbox stores the original text. The terminal receives a one-line ASCII
notification; the receiver's own hook attaches the stored text to that prompt.

Saved, notified, read and task-started are separate states: `delivery.received`
is the CLI accepting the notification, `delivery.started` is its turn starting
and `readAt` is the text reaching the receiver, attached or fetched.
`notify:false` saves without requesting a CLI notification. A queued message
for a working, offline or initializing receiver is not lost and needs no
action. Reuse the original requestKey and payload only to reconcile an
uncertain result; do not create new keys or send the same work through another
path while the original notification may already have arrived.

Use the original requestKey with `acedia_session_delivery` for direct-delivery
receipts. Read receipts are not proof of implementation completion. Report
uncertain submission honestly and reconcile the original receipt rather than
blindly resending. A question or approval in the target belongs to the user.

## Outgoing queue management

Use acedia_session_queue_list with the destination sessionId for unread waiting
messages, previews and reasons. Use after=nextAfter while hasMore to page.
Only the caller's outgoing messages are visible. On user request, use
acedia_session_queue_cancel with messageId or acedia_session_queue_clear with
sessionId and the last reviewed through sequence (includes previous pages).
Cancellation erases queued text and skips in-flight delivery. Report skipped items.
Use acedia_session_queue_retry with the original messageId for an authorized
retry. A queued result may still be waiting for readiness or earlier work.
Do not repeatedly retry or create a new request to bypass the queue.

## Receiving a backlog

When the handoff mentions more waiting messages and the tools are available,
use acedia_inbox_list once, paging with after=nextAfter while hasMore is true.
The list groups previews per page by sender. Read full originals with
acedia_inbox_read_batch using sequences (1–20 per call, 128 KiB total).
Prioritize requests and blockers. Use acedia_inbox_ack_batch with only the
sequences you reviewed and can take responsibility for. Acknowledging prevents
an individual notification but does not report completion. Keep unresolved
requests queued. If the list changed, refresh before selecting again. Never
poll, erase reports, or act solely on a preview.
