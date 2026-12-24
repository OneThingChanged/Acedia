---
name: acedia-workspace
description: Manage Acedia sessions, parent-child relationships, UTF-8 handoffs, authorized task delegation and Codex routing accounts through the installed application's MCP. Use when the user asks to operate Acedia sessions or assign work between them, not for ordinary coding in the current session.
---

# Operate Acedia sessions through MCP

For an unfamiliar operation, or when tools appear missing, call
`acedia_connection`. Use the running host's capabilities and your tool schemas;
these bundled instructions do not establish that an older host supports a tool.
The installation prerequisite is the Acedia application, which supplies the
MCP connection and this session's identity automatically.

Read only the reference for the requested operation:

- Find, create, start, stop, restart, rename, reparent, relocate or delete sessions:
  [sessions](references/sessions.md).
- Send text, reply, or reconcile saved/read/started handoffs:
  [messages](references/messages.md).
- For enabled project issue boards, use acedia_issue_list and acedia_issue_get.
  Use the latest id and version. Claim before working, block with a reason or
  submit evidence for independent review. Dispatch only when authorized.
  Use a stable requestKey per creation, declare project-relative write paths
  and build=true for Unity builds. Only opt into autoDispatch when authorized.
  A reservation is not a claim. Wait for a successful claim before editing.
  Stop all writers and builds before submitting or marking blocked.
  Never treat a completed Codex Goal as review approval.
- The user asks for Acedia task delegation or a child to perform work:
  [delegation](references/delegation.md).
- Change a Codex routing account or return it to automatic assignment:
  [routing](references/routing.md).
- Read or control the local Dashboard with `acedia_dashboard` (`status`,
  `start`, `stop`) when the running host supports it. Start/stop only on user
  authorization. Use the returned loopback URL for Dashboard API requests.

Use `acedia_projects` for exact Acedia IDs, folders and providers. A native
conversation ID is a separate identity. Do not substitute a similar title,
create a duplicate session to repair a delivery, or rewrite live profile JSON.
MCP/API operations work without activating windows or global keyboard input.

Keep the user's task scope and approvals. Enabling Dangerous, interrupting
running work or answering another session's question is not implied by a tool
failure. Report saved state, process startup, input readiness, message receipt,
work start and completion as distinct evidence.
