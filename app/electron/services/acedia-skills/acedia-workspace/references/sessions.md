# Session operations

1. Read `acedia_projects` and identify the exact project and Acedia session ID.
   Preserve the chosen provider, existing conversation and dedicated folder.
   Use `acedia_sessions_list` to filter by project, parent, provider, session
   name or active state. Continue with `nextAfter` and the same filters.
2. For a new child with a first task, prefer `acedia_session_run` with a stable
   requestKey and the appropriate project/folder. For registration only use
   `acedia_session_create` with `start:false`. In both tools, omit `aiToolId`
   and `modelSettings` unless the user requests a specific provider or model
   configuration. The child then inherits the actual parent's provider, current
   model, effort and Codex Fast tier at creation. An explicitly different provider
   uses its own defaults.
3. Start an existing OFFLINE target with `acedia_session_start`. An active
   target is retained. The background API does not select a pane or focus a
   window. A successful start is not evidence that a prompt was accepted.
   When the user authorized a task for that existing session, a supported
   `acedia_session_message_send` call with `startIfOffline:true` combines durable
   storage, background start and readiness-gated notification. Use the separate
   start API when starting without a task. Check the current tool schema first.
4. Read `acedia_session_status` by the Acedia ID, even before its first native
   conversation exists. Inspect phase/reason and input readiness. Bounded
   waitMs may wait for initialization. Trust within the registered folder can
   be handled by the host; login, questions and command approvals remain explicit.

For a user-authorized interruption/restart, use `acedia_session_stop`, then
`acedia_session_start` on the same ID and recheck readiness. Preserve dormant
sessions unless the user requested starting them. Never stop the calling session.

For a directly authorized restart of an idle local Codex or Claude session,
use `acedia_session_restart` with its Acedia `sessionId` and observed
`expectedConversationId`. Check `acedia_session_status` after the new PTY starts.
If the session is busy, let the work finish or ask about interruption.

Use `acedia_sessions_organize` for name and parent changes, supplying the observed
expectedName/expectedParentSessionId. Parent changes stay within a project.
Use `acedia_sessions_relocate` for project/folder changes, supplying the observed
expectedProjectId/expectedFolder; targets must be inactive. Relocation changes
registration, not physical directories. Do not stop a working target merely to
make relocation pass unless that interruption is authorized.

Use `acedia_session_delete` only when the user authorizes deleting the exact
inactive local session from Acedia. Read `acedia_projects`, then pass its
`sessionId`, `expectedProjectId` and `expectedName`. Success includes
`deleted: true` and `saved: true`. The provider's conversation files and the
project's files stay in place. The desktop deletion rules preserve child
sessions and their effective settings.

`acedia_session_settings` reads/saves Dangerous for supported providers. Changes
need the observed expectedDangerous and apply on next start. A task request
does not by itself authorize changing permission policy.

After a timeout, re-read the exact target before retrying. Inspect any saved
result; a failed acknowledgement does not prove that nothing was persisted.
