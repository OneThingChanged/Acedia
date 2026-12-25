---
type: Integration
title: Claude account profiles
description: "Independent local Claude logins, simultaneous account-bound sessions, scoped resume and per-account usage windows."
tags:
  - claude
  - accounts
  - sessions
status: stable
last_updated: 2026-12-25
sources:
  - resource: ../app/electron/services/executable-path.mjs
  - resource: ../app/electron/services/executable-path.test.mjs
  - resource: ../app/electron/services/claude-cli-resolution.test.mjs
  - resource: ../app/electron/services/terminal-launcher.mjs
  - resource: ../app/electron/services/provider-accounts.mjs
  - resource: ../app/electron/services/claude-accounts.mjs
  - resource: ../app/electron/services/claude-routing.mjs
  - resource: ../app/electron/services/claude-routing.test.mjs
  - resource: ../app/electron/shared/claude-handoff.mjs
  - resource: ../app/src/lib/claudeRouting.ts
  - resource: ../app/electron/services/provider-accounts.test.mjs
  - resource: ../app/electron/main.mjs
  - resource: ../app/src/components/ProviderAccounts.tsx
  - resource: ../app/electron/services/account-identity.mjs
  - resource: ../app/src/lib/codexAccounts.ts
  - resource: ../app/src/lib/accountHandoff.ts
  - resource: ../app/src/lib/spawn.ts
  - resource: ../app/electron/services/session-service.mjs
  - resource: ../app/electron/services/usage-service.mjs
  - resource: ../app/scripts/electron-account-onboarding-smoke.mjs
---

# Claude account profiles

## Assigned sessions in 1.8.2.117

In **Settings → Accounts & routing → Claude**, expand **Assigned sessions**
to see the project and session names for each login. The owner can also expand
this list in **Remote / Dashboard → Accounts & routing → Claude** and select
a known session to open it. A launch can briefly appear by ID before the
workspace publishes its name.

The list includes local terminals and unexpired launch reservations, whether
the account was chosen manually or automatically. It excludes SSH sessions
and closed terminals. As each terminal registers, it replaces its reservation.
The owner response from `GET /api/claude-accounts` includes the corresponding
Acedia session IDs in `accounts[].sessionIds` when routing data is available.
Guest responses contain no account or session list.

## Accounts & routing in 1.8.2.116

Open **Settings → Accounts & routing → Claude**. Add and sign in to each local
login, then choose a default account or **Automatic routing**. These controls
share the profiles and new-session policy with **Settings → Agents → Claude**.
The desktop settings work with both web servers stopped.

**Account selection in Remote & Dashboard** controls whether a web owner can
register accounts and select a login when starting a local Claude session.
It has no effect on the desktop default, live terminals, or saved assignments.
In the web sidebar choose **Accounts & routing → Claude**. Complete sign-in on
the host PC. The account cards show eligibility, running and starting terminals,
and the smallest remaining percentage across recent common quota windows.
The launch decision also considers model-specific limits. A missing snapshot
is displayed without a guessed percentage. The account tabs can be bookmarked
with `?usage=1&accounts=claude`. Guests cannot read the account inventory or
change the web switch.

## Automatic routing in 1.8.2.115

1. In **Settings → Agents → Claude → Login accounts**, sign in to the local accounts you want to use. Automatic mode can use any eligible login on this PC. Use a fixed account for projects that must stay under one login.
2. Turn on **Automatic routing for new sessions**, or select **Automatic routing** in a new session or project. The default is off. Existing sessions keep their policy. To change one, deactivate it, open **Session properties → Launch options → Claude account**, select the desired policy and save.
3. The session header identifies the assigned login. A Claude child created through the workspace API inherits its Claude parent's policy. To override it for that child, supply a login ID or `accountId: "automatic"`. Remote owners can choose automatic assignment for new local sessions when Remote Claude account management is enabled. SSH sessions and external Claude Desktop conversations are outside this feature.
4. Call `acedia_session_routing` with a local Claude session ID to check its policy and running account. The response is read-only and omits the inventory of other logins.

### Selection and continuity

A single scheduler counts live local Claude terminals and startup reservations from all windows. It minimizes the highest applicable session, weekly or model usage percentage plus 20 points per active or starting terminal. Missing quota data counts as 100 points. A confirmed ceiling excludes the account until reset. A reservation lasts up to 30 seconds and is released after launch. The normal usage refresh is shared, with up to two seconds of waiting on the launch path.

A healthy conversation keeps its login. Exact restores and pinned conversations keep their identity. When an ordinary reopen needs a different account, Acedia starts a new thread with a short context-only message that asks Claude to wait. It records the old thread ID under its login. Manual account switching retains the existing behavior described below.

### Limit interruptions

A live handoff requires an explicit Claude API error in the current turn, a matching exhausted quota and another available login with known capacity. Acedia refreshes quota after the error and checks the conversation, process, input revision, empty composer, pending questions, workspace ownership and restart eligibility before stopping the original terminal. A full quota after a successful response does not trigger a live restart. A five-minute cooldown prevents repeated switches.

For an interrupted task Acedia sends the latest user request and most recent assistant text, up to 900 characters each, as the first prompt under the new login. The prompt asks Claude to verify progress and continue. Tool outputs, reasoning and attachments are omitted. Acedia stops the handoff if it cannot identify a text request, the current request includes an image or the last request is itself a handoff. The previous conversation remains on disk. This is a new Claude thread and does not reproduce the entire conversation or guarantee that an interrupted external operation can be safely repeated.

## User workflow

If a new local Claude session reports `CLI executable was not found` immediately
after installation, the desktop process may still have its earlier Windows PATH.
The 2026-10-15 source refreshes stored Windows user/machine PATH entries when
preparing local terminal children, without changing the parent process or
running sessions. It keeps inherited paths first, preserves account configuration
directories, and applies an explicit session PATH override afterwards. CLI
availability, account sign-in and model-help discovery also retry against the
current stored paths when the inherited PATH has no match. A missing explicitly
configured executable remains an error. Stored PATH reads are cached for five
seconds and an unavailable registry leaves the inherited environment intact.
Automatic detection is shared by all new, resumed and restarted local Claude
sessions, rather than requiring a saved executable path on each session.
Account sign-in and model-help children also receive the refreshed environment,
including the npm `.cmd` fallback and separate account configuration directories.

Source validation passed 61 launch/environment/account/login/model-help tests and discovered and
executed the installed WinGet Claude Code 2.1.292 with an intentionally stale
parent PATH. The change is published in [EXE 1.8.1.82](release-1-8-1-82.md).
Before updating the app, specifying
the installed `claude.exe` in the session's advanced executable setting avoids
the stale PATH without interrupting other sessions.

When the CLI reports `Login expired · Please run /login`, desktop and Remote chat
show **Claude 로그인 필요 / Claude sign-in required** instead of a question. Open
that session's terminal, run `/login`, complete browser authentication and resend
the request. The app does not submit a login command, clear credentials or switch
accounts automatically. A saved credential file alone does not prove a valid login.

Open **Settings → Agents → Claude → Login accounts → Add account**, enter a
display name, and choose **Add and sign in**. The app runs `claude auth login` with
that account's own configuration directory. Complete authentication in the browser,
then review the result and optionally set the new-session default in the completion
card. A display name is user supplied. An email is shown only when available in
the selected profile's local account metadata; it is not live identity verification.
See [account registration](account-registration.md) for retries and result states.

Select the default for new local Claude sessions in the same settings tab.
Each additional account also has Rename and Remove actions. Confirmed removal
returns bound sessions and a matching new-session default to Existing login, stops
affected local sessions and clears old resume references. Local login/conversation
files are preserved. See [account editing and removal](account-registration.md#이름-변경과-삭제).
New Session and New Project allow an override. Existing sessions retain their
own selection: deactivate the session before changing **Session properties →
Launch options → Claude account**, then choose **Save changes**. Account A and account B can run in separate
sessions simultaneously. Changing the new-session default does not change either
running process.

Switching a configured session to an account it has not used starts a new
conversation. Switching back restores that account's previous conversation when
its local transcript remains available. Account bindings and conversation maps
persist through full app restarts. The switch clears the session's terminal
buffer and group conversation pins and leaves it inactive.

For a target account without a saved conversation, Session properties offers a
default-enabled current-work handoff. It collects only bounded recent user and
assistant text from the local conversation view, excludes tool output and reasoning,
and passes the result as the first prompt when the fresh Claude conversation starts.
The pending prompt survives restart until Claude reports a session ID. A conversation
found by account-scoped lookup is resumed without receiving the handoff, and the user
can disable the handoff before saving the account change.

## Isolation and storage

Managed profiles live under the app's user-data directory at
`claude-accounts/<uuid>/.claude`. Each local PTY receives its own
`CLAUDE_CONFIG_DIR`; the shared default login is not overwritten. Native Windows
realpath resolution supplies the physical path to external CLI processes,
including when legacy MSIX paths are redirected. EXE and Store use the
[shared user profile](shared-user-data.md); explicit development/test profiles
remain separate.

The registry stores only IDs and labels. Claude owns `.credentials.json`,
settings and `projects/` transcripts inside each managed directory. Global
credentials, settings, skills and plugins are not copied from the default home.
Project hook/MCP setup still applies. **Existing login** retains the inherited
`CLAUDE_CONFIG_DIR`, or `~/.claude` if unset.

Managed launches remove inherited Anthropic API/OAuth credentials, custom
authorization headers, endpoint and alternate-provider environment overrides.
On Windows the removal also handles differently cased environment names.
Other accounts and the parent environment remain unchanged.

One managed login per provider can be pending at a time, with cancellation and
a five-minute deadline. Cancellation and timeout are reported separately, and
retry reuses the same profile. Reauthentication is rejected while that profile has a
live local PTY. A session cannot start while its selected profile is logging in.
OAuth process output is not returned to the renderer or persisted; only bounded
in-memory output is examined for a known configuration-path failure. Login status
reports saved credentials, not live token validation. The current credential
completion check targets the file storage used on Windows; macOS Keychain-only
authentication has not been implemented or verified.

## Conversation and usage scope

Automatic resume and manual relinking search only the selected account's
transcript root. Managed sessions fail startup when validation is unavailable or
a group pin cannot be verified for that account. Account-switch generations
reject stale startup requests. Hook/chat paths are constrained to the account
binding, and the transcript catalog includes all managed Claude roots.

Usage history includes locally indexed transcripts. Quota refresh uses each
profile's own saved credential and stores separate windows under account-specific
keys, labeled with the account name. An unavailable credential keeps the previous
snapshot. Quota collection does not refresh tokens or change account assignments. Opt-in handoffs use the interruption checks above.

Registered profiles appear individually in the status bar and Account quotas,
including profiles without a started session. Missing snapshots show a pending
message without an estimated percentage. Desktop and Remote/PWA share each profile's
visibility choice. See [profile display management](properties-and-usage.md).

SSH sessions use authentication on the remote host and do not receive these
local profiles. Provider conversations, credentials, quotas and session IDs are
not copied between accounts; the optional handoff carries only bounded work context.

## Verification

Unit coverage includes concurrent real child processes with distinct fixture
homes, unchanged default environment, scoped resume/relinking, persisted account
bindings, credential-output exclusion, physical-path resolution, and independent
quota snapshots. The hidden Electron account smoke covers both Codex and Claude
registration, simulated login, default selection, new-session creation and the
live-session account-change guard. Real provider OAuth, live simultaneous model
requests and packaged installation remain unverified for this change.

The upstream CLI documents [authentication commands](https://code.claude.com/docs/en/cli-usage)
and [CLAUDE_CONFIG_DIR](https://code.claude.com/docs/en/env-vars).
