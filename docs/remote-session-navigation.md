---
type: Product Behavior
title: Remote workspace shell and session navigation
description: "The Remote and Dashboard workspace shell, session filters, parent/child families and child visibility toggles, family metadata, readability and display language."
tags:
  - remote
  - dashboard
  - navigation
  - sessions
status: stable
last_updated: 2026-12-21
stale_after: 2027-02-28
sources:
  - id: web-services
    resource: ../app/electron/services/web-services.mjs
    title: "Dashboard and Remote server"
  - id: remote-client
    resource: ../app/electron/remote-pwa/app.js
    title: "Remote PWA client"
  - id: session-filters
    resource: ../app/electron/shared/session-state.mjs
    title: "Shared Remote session lifecycle filters and PTY projection"
  - id: session-filter-tests
    resource: ../app/electron/shared/session-state.test.mjs
    title: "Desktop classification parity and runtime projection checks"
  - id: session-filter-smoke
    resource: ../app/scripts/electron-remote-session-filter-smoke.mjs
    title: "Remote and Dashboard session filter runtime verification"
  - id: chat-markup
    resource: ../app/electron/remote-pwa/chat-markup.js
    title: "Chat markup escaping and project file links"
  - id: chat-render
    resource: ../app/electron/remote-pwa/chat-render.js
    title: "Chat turn and tool DOM rendering"
  - id: chat-history
    resource: ../app/electron/remote-pwa/chat-history.js
    title: "Chat page merging and sequence ordering"
  - id: remote-ui-smoke
    resource: ../app/scripts/electron-remote-pwa-smoke.mjs
    title: "Desktop and mobile Remote PWA runtime smoke"
  - id: remote-language
    resource: ../app/electron/remote-pwa/i18n.js
    title: "Remote display language and locale formatting"
  - id: remote-styles
    resource: ../app/electron/remote-pwa/styles.css
    title: "Remote typography and responsive layout"
  - id: electron-main
    resource: ../app/electron/main.mjs
    title: "Desktop browser ownership and Remote frame provider"
---

# Remote workspace shell and session navigation

How the Remote and Dashboard web clients lay out the workspace and list
sessions. Split out of [Remote service](remote-service.md). The desktop
counterpart is [Sidebar and navigation](sidebar-and-navigation.md).

## Contents

* [Shared workspace UX (1.8.2.14)](#shared-workspace-ux-18214)
* [Session filters](#session-filters)
* [Session families in navigation (1.8.2.01)](#session-families-in-navigation-18201)
* [Child visibility toggles (1.8.2.22)](#child-visibility-toggles-18222)
* [Remote family metadata follow-up (1.8.2.12)](#remote-family-metadata-follow-up-18212)
* [Readability and display language](#readability-and-display-language)

## Shared workspace UX (1.8.2.14)

Remote and Dashboard now use the same conversation-first shell. Chat returns to
the last viewed session; Documents opens that session's registered project, and
Usage separates account limits, session accounting and account/routing management.
Hosting, task flow and default-model controls remain under Tools/settings. Empty
Screen navigation is hidden. Session names retain their own first row, with
provider/status/parent/actions below. A session's working folder is shown in its
desktop header; the document tree explicitly labels its **project** folder rather
than claiming to be a session-only file tree.

The production `workspace-shell.css` is shared across both services. Desktop
offers review, human notes and documents beside the conversation. On touch devices
these quick tools move into the existing overflow menu; the header remains Chat
only. Notes keep their existing revision/conflict handling and are not sent to AI.
The review panel uses existing question states and unread response receipts. It
does not infer failures, external file reads or verified task completion. Opening
a result uses normal session navigation/read acknowledgement; questions remain
until their observed state changes. No approvals or messages are sent by opening
the panel. Polling reconciles unchanged rows without moving keyboard focus.

Chat and document Markdown share safe block structure in `markdown-blocks.js`:
tables, fenced code, headings, ordered/unordered/task lists and block quotes.
Each view keeps its original scoped link renderer. Tables scroll inside their own
container; code-copy buttons copy only literal code. Document **Source/Preview**
switching uses already loaded text, does not refetch or execute HTML, and cannot
copy markup into executable DOM. Raw HTML remains escaped. Existing HTML previews
still open using expiring, isolated server URLs; ZIP downloads and file permissions
are unchanged. The HTML design draft's example files, archive-entry list, account
values and sessions are not runtime data or additional backend capabilities.

Account limits appear before historical usage. Session totals retain existing
cache/ordinary-input semantics and API-price basis labels. Recent routed requests
use a table with time, session, account, completion state and recorded token data;
missing token evidence remains unknown. The redesign adds no automatic session
launches, quota polls or cross-session instructions.

Regression checks run the actual desktop projections through JSON and authenticated
HTTP, plus the production navigation and breadcrumb functions in Node DOM doubles.
Earlier UI fixtures supplied parent fields directly and did not catch the missing
desktop projection. No GUI automation is needed for these checks. Publication and
public-download evidence are tracked in [1.8.2.12](release-1-8-2-12.md).

## Favorites and navigation performance (1.8.2.91)

Select the star in a session's metadata row to add or remove it. The Favorites
tab lists only starred, non-archived sessions, including sleeping sessions.
A starred child whose parent is unstarred appears at the top level inside its
project. Search stays within Favorites. Opening the tab does not start a session.

The desktop sidebar imports its existing local favorites once. Desktop windows,
Remote and Dashboard then share one list per host profile in `session-favorites.json`.
The host applies each individual change and publishes a revision to desktop
windows. Web clients receive only visible session IDs in the existing state
response. Authenticated same-origin clients use `POST /api/session/favorite`
with a JSON body containing a session `id` and a boolean `favorite`. The server
checks workspace membership before updating. A missing or malformed preference
file does not block live terminal data.

The Remote PWA uses cache v142. Each state update reuses merged session and
project maps. The monitor sorts once across lanes. Sidebar rows keep their DOM
nodes while structure is stable and skip unchanged status, selection and preview
updates. The selected tab stays local to each client.

## Session filters

Dashboard and Remote offer **All / Active / Favorites / Sleeping**. Each button shows the
count across all configured sessions, even while searching. Active includes
working sessions, questions and approvals, background waits, completions with a
live process, startup, recovery and live terminals waiting for user input.
In Active, live idle children remain visible even if the Idle child toggle in
All is off. Stopped and sleeping ancestors may appear as context. Sleeping means
`deferredStart === true` and `resumeEligible === true`:
a restored or suspended session that can start or resume and has a steady blue
dot. Never-started, explicitly deactivated, exited and unreachable sessions
remain in All.[^session-filters][^session-filter-tests]

The desktop publishes runtime and standby flags to both web projections. The
host's actual PTY presence overrides delayed metadata: a live process cannot
remain Sleeping, and an old running/hook status without a process cannot remain
Active. Explicit startup/recovery can appear in Active before PTY allocation.
Filtering changes visibility only; it does not start or resume sessions.
[^session-filters][^electron-main]

The selected filter is saved in the browser's local storage, independently of
the desktop selection. Explicit URL filters take priority, and Back restores
the category from the URL. Previous working, question, starting, recovery and
done links map to Active; previous idle/offline links map to All. Search by
project, session, folder or path stays within the selected category. Project
headings without matches disappear; desktop Screen shortcuts remain available.
Empty results offer **Show all sessions**, which clears the search and returns
to All. The shared UI also applies to Android's retained WebView.
[^remote-client][^remote-styles]

2026-10-01 source validation: 60 related tests and the TypeScript/Vite build
passed. Isolated Electron runs cover Remote and loopback Dashboard at 1280px and
375px, with landscape checks at 844px: labels/counts, lifecycle classification,
saved selection, old links, Back, keyboard selection, search/reset, state changes,
steady blue dots and absence of activation requests. Desktop/mobile Remote PWA
smoke also passed, covering chat, documents, account UI and six display locales.
These changes are included in EXE 1.8.1.38 with cache v81; release verification
is recorded in [the release notes](release-1-8-1-38.md), and user installation
remains separate.[^session-filter-smoke][^remote-ui-smoke]

## Session families in navigation (1.8.2.01)

Remote and Dashboard group each project's sessions by the editable
`sessionHierarchy.parentId`, including grandchildren. The disclosure buttons
collapse or expand a family without starting or closing sessions; collapsed
families are remembered in this browser. Opening a linked child reveals its
ancestor path. A search temporarily expands matches within the selected filter.
Clearing the search restores the saved folds.

Active keeps the required parents of running children even when those parents
are sleeping or stopped. Additional inactive children were first governed by the
desktop's `sidebarShowInactiveChildren` preference; since 1.8.2.22 Remote ignores
that preference and uses its own child visibility toggles, described below. All
and Sleeping remain discoverable, archived
sessions stay hidden, and missing, cross-project or cyclic parents cannot hide
their children. Creation provenance does not override a later parent change.
Navigation counts describe session lifecycles; contextual parents can add rows
to an Active result. The new module ships in the **v105** static cache with
[1.8.2.01](release-1-8-2-01.md).

Validation: 64 related tests in four files, TypeScript checking, and
`node app/scripts/electron-remote-session-tree-smoke.mjs`. The latter covers
Remote and Dashboard at 1100px, 390px and 820px, with nested selection, remembered
folds, filtered search, inactive ancestor/child visibility and live reparenting.

## Child visibility toggles (1.8.2.22)

Remote·Dashboard의 세션 필터 아래에 **자식 세션 표시**와 독립적인 **Idle / Stopped /
Sleeping** 토글을 제공한다. 기본값은 모두 표시이며 브라우저의
`multiagent.remote.childSessionVisibility.v1`에 선택을 저장한다. 손상된 값이나 저장소
접근 오류는 표시 기본값으로 복원한다. 토글은 탐색 목록만 갱신하며 세션을 시작·중지·
휴면 전환하거나 현재 대화를 바꾸지 않는다. 데스크톱의 세션별 숨김 설정도 수정하지 않는다.

Idle은 입력 대기 또는 아직 실행되지 않은 세션, Stopped는 종료·오프라인·연결 불가,
Sleeping은 호스트가 확인한 재개 가능한 휴면 상태다. 실행 중인 세션의 작업·질문·승인
대기·백그라운드 대기·완료 상태와 시작/복구 상태는 이 세 토글로 숨기지 않는다. 활성 런타임이
보고된 경우 오래된 휴면 표시보다 현재 실행 상태를 우선한다.

토글은 유효한 부모 관계가 있는 자식에 적용한다. 표시 중인 자식의 상위 경로는 유지하고,
하위 항목이 모두 숨겨지면 불필요한 문맥용 부모 행도 없앤다. 표시 개수와 접기 버튼은
필터 결과로 다시 계산한다. 1.8.2.91부터 Active에서는 실행 중인 입력 대기 세션도 표시한다.
Idle 토글은 전체 탭에서 설정하며 Active의 실행 중인 하위 세션을 숨기지 않는다.
즐겨찾기 탭은 별표를 붙인 세션만 표시한다. Remote의 자식 표시 설정은
이전의 `sidebarShowInactiveChildren` 상속에 의존하지 않는다. 검색은 숨김을 잠시 풀어
일치하는 세션과 부모 경로를 찾고, 검색을 지우면 저장된 토글을 다시 적용한다. **전체 세션
보기** 초기화 버튼은 검색·상위 필터와 자식 토글을 모두 표시 상태로 복원한다.

이 변경 시점의 PWA 캐시는 **v118**이었다. 1.8.2.22에 포함하며 운영 세션이나 사용자 프로필을 수정하지
않고 Node의 실제 탐색 렌더러·클릭 처리와 격리 HTTP로 검증했다. 게시 근거는
[배포 기록](release-1-8-2-22.md)에 유지한다.

검증: 관련 5개 파일의 33개 검사와 전체 267개 테스트 파일의 **2,171개 검사**,
TypeScript/Vite 빌드를 통과했다. 개별 토글·저장 복원·저장소 오류·검색·상태 변화·
부모 경로 유지·표시 개수·선택 대화 유지와 서비스가 제공하는 버튼 마크업을 확인했다.

## Remote family metadata follow-up (1.8.2.12)

The tree renderer was present, but the desktop's `sync_remote_agents` and
`sync_remote_view` projections omitted the editable parent and sidebar visibility
fields. Both now use `remoteSessionProjection.ts` and carry `projectId`,
`sessionHierarchy.parentId`, `sidebarArchived` and `sidebarShowInactiveChildren`.
An explicit null hierarchy clears a detached parent; navigation does not copy
instructions or substitute the session's creator for its current parent.

The list shows indentation, connecting rails, immediate-parent labels and visible
child counts. Chat headers expose ancestor links using Remote navigation only.
Required inactive ancestors remain contextual rows in Active; they are not counted
as active sessions. Deep mobile trees cap visual indentation while retaining the
actual ancestry. Static cache v113 refreshes shared workspace modules network-first.

Session navigation gives the name its own full-width first row, wrapping up to
two lines with the complete name in its tooltip and accessible label. Disclosure,
provider/status icons, status text, child count, parent/preview text and hover
actions share the separate metadata row below. Hovering or revealing touch actions
does not reduce the title width. Existing hierarchy rails, selection, folding and
close actions remain intact. Remote and local Dashboard share this renderer.

## Readability and display language

Remote and Local Dashboard share a 16px base with 14–16px body/control text and
12px minimum captions and chart labels. Usage cards use larger totals, spaced
sections and responsive columns. Buttons use at least 40px height for primary
actions, with 44px usage controls on mobile. The usage page has a 1600px content
limit on wide displays; period selectors wrap on narrow screens. Font sizing
does not scale the whole page or xterm canvas. Terminal text uses 15px in session
view and 14px in split panes.[^remote-styles]

The coordinator includes the resolved desktop `language` in Remote view,
Monitor state and usage-catalog synchronization. `/api/state` exposes it to the
shared browser client. A normal state poll applies a changed language without
reloading the page; Remote has no independent language selector. System default
is resolved on the desktop, not from the visiting browser. The public
`/auth/mode` response also supplies the language for the sign-in page without
exposing session data.[^remote-client][^web-services]

Korean and English UI messages are catalogued explicitly. Chinese, Traditional
Chinese, Japanese and Spanish use translated entries where available and the
desktop's English fallback policy for remaining messages. Dates, month labels,
compact token counts and reset times use the resolved locale; chart labels no
longer depend on Korean display labels in usage history responses. Only trusted
initial-shell nodes and explicit UI message calls are translated. Project and
account names, chat content, document content and provider output retain their
original text. Language changes preserve composer drafts.[^remote-language]

Chat helper tests import the production modules directly instead of slicing
functions out of the main source. `npm --prefix app run electron:remote-pwa-smoke`
starts an isolated Remote server and checks the real module graph, chat rendering,
document-link preview, history ordering and service-worker activation at desktop
and mobile widths. The readability checks render populated usage history at
1920, 1280 and 390px, measure caption/control sizes, reject horizontal overflow,
and change the source language while checking draft and user-content preservation.
The smoke also checks all six resolved locale settings and English sign-in.
This does not verify live GitHub OAuth, public tunnels, or an installed Android
WebView. Version-specific results are recorded in the
[Remote UI review](remote-ui-review-2026-09-12.md).[^chat-markup][^chat-render][^chat-history][^remote-ui-smoke]

[^web-services]: Dashboard and Remote server
[^remote-client]: Remote PWA client
[^session-filters]: Shared Remote session lifecycle filters and PTY projection
[^session-filter-tests]: Desktop classification parity and runtime projection checks
[^session-filter-smoke]: Remote and Dashboard session filter runtime verification
[^chat-markup]: Chat markup escaping and project file links
[^chat-render]: Chat turn and tool DOM rendering
[^chat-history]: Chat page merging and sequence ordering
[^remote-ui-smoke]: Desktop and mobile Remote PWA runtime smoke
[^remote-language]: Remote display language and locale formatting
[^remote-styles]: Remote typography and responsive layout
[^electron-main]: Desktop browser ownership and Remote frame provider
