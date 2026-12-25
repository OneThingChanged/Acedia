---
type: Integration
title: Codex account profiles
description: "Independent local Codex logins, per-session account selection, and account-scoped conversation recovery."
tags:
  - codex
  - accounts
  - sessions
status: stable
sources:
  - resource: ../app/electron/services/provider-accounts.mjs
  - resource: ../app/electron/services/codex-accounts.mjs
  - resource: ../app/electron/main.mjs
  - resource: ../app/src/components/CodexAccounts.tsx
  - resource: ../app/src/components/ProviderAccounts.tsx
  - resource: ../app/electron/services/account-identity.mjs
  - resource: ../app/src/lib/codexAccounts.ts
  - resource: ../app/src/lib/accountHandoff.ts
  - resource: ../app/src/lib/persistence.ts
  - resource: ../app/src/lib/spawn.ts
  - resource: ../app/electron/services/session-service.mjs
  - resource: ../app/electron/services/usage-service.mjs
---

# Codex account profiles

For Acedia-managed account routing, see [account pool](account-pool.md).
For browser logins, the local profile determines CLI home and transcript storage.
Acedia selects the upstream account. Local account quotas do not represent the
server pool.

## OpenAI API keys (desktop, 1.8.2.118)

1. Select the intended organization and project on [OpenAI Platform](https://platform.openai.com/api-keys) and create a project key.
2. In **Settings → Accounts & routing → Codex → Add API key**, enter a display name and paste the key into the masked field. Choose **Save key**. This leaves your current login and new-session default unchanged.
3. Select the named account in a local Codex session. To switch an existing session, deactivate it first, change the Codex account in session properties, save and reopen. The status bar picker changes the default for new sessions.
4. These accounts use direct API billing even when routing is enabled. A child session inheriting the account also bills that project. Automatic routing never chooses a key. ChatGPT quotas do not indicate API balance. The first request checks provider access. No billable prompt is sent during registration.

The desktop sends the key once over its local IPC bridge to the main process. It uses the native Codex CLI and `login --with-api-key` on stdin in a new profile with OS keyring storage. Only the display name, ID and authentication type return to the account UI. Registration and startup run `login status` without recording CLI output. Missing credentials block startup. Do not put keys in labels, chat, launch arguments, or environment settings.

Removing an API account runs `codex logout` in its own profile and keeps conversation files. Revoke or rotate keys on OpenAI Platform. To replace a key, add a new profile, switch sessions and remove the old one. See [Codex authentication](https://developers.openai.com/codex/auth/).

## Browser login workflow

Open **Settings → Agents → Codex → Login accounts → Add account**, enter a display
name, and choose **Add and sign in**. Complete browser authentication with the
intended account, then review the result and optionally use it as the default
for new sessions. Failed attempts retry the same profile. Cancellation and the
five-minute timeout have separate results. Reauthentication is blocked while a
local session is running with that profile. See [account registration](account-registration.md).

The display name is user supplied. A stored email is shown only when the selected
profile's ID token contains a usable email field; unavailable metadata stays unknown.
This does not validate token signatures, expiry or current server-side identity.

The Codex tab also stores the default account for new local sessions.
Additional accounts can be renamed or removed from their row. Removal returns
bound sessions and a matching new-session default to Existing login, stops affected
local sessions, cancels pending login and clears account-scoped resume references.
Browser login removal preserves local credential and transcript files and other accounts. See
[account editing and removal](account-registration.md#이름-변경과-삭제).
Select or override the account when creating a local project or session. For an existing
session, deactivate it first and select the account under **Session properties
→ Launch options**, then **Save changes**. A newly selected profile starts a new conversation. Switching
back restores that profile's last conversation, if its transcript is available.
Account changes leave the session inactive until explicitly opened.

When the target account has no saved conversation, **Hand off current work to the
new account** is enabled by default. The app builds a bounded local handoff from
recent user and assistant text, excluding reasoning and tool output, and supplies
it as the fresh conversation's first prompt. The handoff remains pending through
an app restart until a provider session ID confirms startup. If scoped lookup finds
an existing target-account conversation, that conversation is resumed and no
handoff prompt is sent. The checkbox can be cleared before saving the account change.

Different accounts can run simultaneously in separate sessions. The shared
account service/UI also implements [Claude account profiles](claude-accounts.md).
Managed Codex startup now rejects an unverifiable group pin or failed scoped
lookup instead of falling back to an unchecked conversation ID. Account selectors
refresh after account creation/login without requiring Settings to be reopened.

## Storage and process boundaries

**Existing login** retains the desktop process's `CODEX_HOME`, or `~/.codex`
when unset. Additional profiles live under Electron's user-data directory:
`codex-accounts/<uuid>/.codex`. Development and installed applications use
different user-data directories; accounts registered in the development app
must be registered and authenticated again in the installed app. The registry
contains UUIDs, labels and optional authentication and removal markers.
Store/MSIX virtualizes the logical AppData directory into the package's
`LocalCache/Roaming` tree. Added profile homes use `fs.realpathSync.native` before
passing `CODEX_HOME` to the external CLI, and the same physical home is used for
session startup, transcript lookup, and quota attribution. Ordinary
`fs.realpathSync` leaves the logical Store path unchanged on Windows and is not
sufficient here. The existing/default login home is not rewritten.
Browser authentication remains in each profile's Codex-managed `auth.json`. Credentials
and OAuth process output are never returned to the renderer or written to the
application logs by this integration. Only the selected stored email is returned
as local metadata. Login status indicates saved credentials, not a live validation
of token expiry or account identity.

Each additional browser profile receives its own `CODEX_HOME` and uses file credential
storage. Managed CLI launches also override `cli_auth_credentials_store=file`
and remove inherited API-key/access-token environment variables. The default
profile's environment is unchanged. Global settings, skills, plugins, and login
credentials are not copied from the existing home. Project-level configuration
and MultiAgent's existing project hook/MCP setup continue to apply.

Login failures may include a fixed `failureReason` code for an inaccessible
account home or missing saved credentials. OAuth output is never sent to the UI
or persisted; only a bounded in-memory tail is inspected for the known home-path
error and discarded on completion/cancellation. Retry clears the prior code.

Profile bindings and per-profile conversation IDs persist with the session.
Switching clears terminal scrollback and group session pins for that session.
The host rejects changes while its PTY is live, rejects stale spawn requests
for a previous profile, and invalidates in-flight startup generations. Resume
and manual relinking searches are restricted to the selected home. Conversation
views and transcript indexing recognize the additional homes.

## Usage and scope

Historical token totals include all indexed profiles. Codex quota snapshots are
stored under separate profile keys and shown with the profile label in the
usage bar. Refresh queries each registered account through account-only app-server
RPCs, including idle and hidden accounts, while transcript snapshots remain a
fallback. Failed refreshes preserve the last figures and identify login, timeout,
failure or unavailable states. Profiles without a quota snapshot appear as pending,
without a percentage bar. See [usage refresh](usage-accounting.md).
Registered profiles are listed even before a session is started; visibility can be
changed in Account quotas. See [profile display management](properties-and-usage.md).
Registering the same
ChatGPT account twice does not create separate provider quotas.

This feature covers local Codex sessions. SSH authentication remains on the
remote host. A handoff carries bounded work context into a fresh conversation;
it does not move the provider conversation, credentials, quota, or session ID
between accounts. Accounts are not switched automatically when a quota is exhausted.

## Verification

Unit tests cover isolated environments, registry reload/corruption, login
completion/cancellation without credential output, scoped transcript resolution,
per-account quota storage, account round trips, and cold-start persistence.
`npm run electron:account-onboarding-smoke` exercises the real account UI and
registry with a simulated authentication process in an isolated Electron
profile; `electron:new-session-smoke` and `electron:properties-smoke` cover
account selection for new and existing sessions, and `electron:settings-search-smoke`
covers the agent tabs and the default account surviving a tab remount. The older unregistered
`electron-codex-accounts-smoke.mjs` was removed on 2026-11-28. The user confirmed successful account login and use in the development app on
2026-09-07. See [session lifecycle](session-lifecycle-and-resume.md) and
[usage accounting](usage-accounting.md) for the shared runtime behavior.

On 2026-09-08, the installed 1.8.1.0 Store package reproduced a logical
`CODEX_HOME` path-not-found error. Running the corrected resolver under that
package identity produced the physical account path, and an external
`codex login status` reached the expected unauthenticated state instead of a
configuration error. This verifies path resolution, not completed browser OAuth;
the installed binary still requires an update for the correction.
