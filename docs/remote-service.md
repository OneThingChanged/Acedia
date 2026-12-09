---
type: Interface
title: Remote service
description: "Entry point for authenticated external access to desktop-owned sessions: authentication and approval, network boundary, public address and startup, the Android client, the browser relay and code boundaries, with links to the chat, navigation and document guides."
tags:
  - remote
  - pwa
  - android
  - security
status: stable
last_updated: 2026-11-28
stale_after: 2027-02-28
sources:
  - id: queue-delivery
    resource: ../app/electron/remote-pwa/queue-delivery.js
    title: "Read-only native queue readiness gate"
  - id: queue-delivery-tests
    resource: ../app/electron/remote-pwa/queue-delivery.test.mjs
    title: "Actual Remote queue source regressions without GUI control"
  - id: input-status-tests
    resource: ../app/electron/services/remote-input-status.test.mjs
    title: "Authenticated Dashboard and Remote input-status HTTP tests"
  - id: web-services
    resource: ../app/electron/services/web-services.mjs
    title: "Dashboard and Remote server"
  - id: web-tests
    resource: ../app/electron/services/web-services.test.mjs
    title: "Remote authentication and endpoint tests"
  - id: remote-client
    resource: ../app/electron/remote-pwa/app.js
    title: "Remote PWA client"
  - id: remote-documents
    resource: ../app/electron/services/remote-documents.mjs
    title: "Shared project document routes and preview capabilities"
  - id: document-download-tests
    resource: ../app/electron/services/remote-document-download.test.mjs
    title: "Original download bytes, filenames and access boundaries"
  - id: document-download-smoke
    resource: ../app/scripts/electron-document-download-smoke.mjs
    title: "Actual desktop/mobile browser downloads"
  - id: remote-http
    resource: ../app/electron/services/remote-http.mjs
    title: "Shared HTTP JSON response framing"
  - id: remote-workspace-api
    resource: ../app/electron/services/remote-workspace-api.mjs
    title: "Authenticated image reads, default models and session close"
  - id: remote-workspace-smoke
    resource: ../app/scripts/electron-remote-workspace-smoke.mjs
    title: "Remote and Dashboard workspace interaction verification"
  - id: mobile-chat-layout-smoke
    resource: ../app/scripts/electron-mobile-chat-layout-smoke.mjs
    title: "Chat-only phone, fold and tablet layouts with preview gallery"
  - id: electron-main
    resource: ../app/electron/main.mjs
    title: "Desktop browser ownership and Remote frame provider"
  - id: device-monitor
    resource: ../app/electron/services/remote-device-monitor-service.mjs
    title: "Android foreground-monitor token service"
  - id: notification-preview
    resource: ../app/electron/services/remote-notification-preview.mjs
    title: "Bounded final-answer previews for native notifications"
  - id: native-monitor
    resource: ../mobile/native/android/MultiAgentMonitorService.kt
    title: "Android notification channels and expandable completion notifications"
  - id: mobile-builder
    resource: ../mobile/scripts/build-apk.mjs
    title: "Android source refresh before signed release compilation"
  - id: runtime-variant
    resource: ../app/electron/runtime-variant.cjs
    title: "Runtime variant restrictions"
  - id: mobile-manifest
    resource: ../mobile/package.json
    title: "Android client manifest"
  - id: mobile-shell
    resource: ../mobile/App.tsx
    title: "Android profile and retained WebView shell"
  - id: mobile-remote-screen
    resource: ../mobile/src/screens/RemoteScreen.tsx
    title: "Android Remote WebView and back navigation"
---

# Remote service

Remote exposes desktop-owned sessions to an authenticated browser, the
installable PWA and the Android client. This document covers access,
authentication and the service boundary. What the web client shows and does is
split by area:

| Area | Document |
| --- | --- |
| Conversation view, composer, questions, approvals and queues | [Remote and Dashboard chat](remote-chat.md) |
| Workspace shell, session filters, families and display language | [Remote workspace shell and session navigation](remote-session-navigation.md) |
| Document previews, downloads, video and Hosting | [Remote documents, media and Hosting](remote-documents-and-media.md) |
| Loopback and LAN monitoring without external access | [Local Dashboard](local-dashboard.md) |

## Contents

* [Authentication and approval](#authentication-and-approval)
* [Network boundary](#network-boundary)
* [Full public address with a service path (2026-11-16 source)](#full-public-address-with-a-service-path-2026-11-16-source)
* [앱 시작 시 자동 활성화 (2026-11-02, 소스 구현)](#앱-시작-시-자동-활성화-2026-11-02-소스-구현)
* [Android client](#android-client)
* [Shared browser relay](#shared-browser-relay)
* [Code boundaries](#code-boundaries)
* [Remote workspace parity (2026-10-12 development)](#remote-workspace-parity-2026-10-12-development)

## Authentication and approval

Starting an external tunnel requires a saved GitHub Client ID and owner username.
The Remote PWA Start action also requires these saved fields and rejects unsaved edits.
The settings screen guides users to enter and save these fields before starting;
unsaved edits also block startup. Named tunnels additionally require a public
hostname and a fixed local port (1–65535). Client Secret and the tunnel token
remain optional for quick tunnels. The IPC handler validates saved configuration
before starting the Remote server, and the tunnel service validates before
downloading cloudflared or spawning a process.

GitHub OAuth establishes identity; it does not by itself grant workspace access.
The desktop owner must approve the account in MultiAgent. OAuth state expires
after ten minutes and Android return tickets after two minutes. The signed
session cookie lasts up to seven days and carries no expiry of its own, but its
signing key is generated for each app process, so restarting Acedia invalidates
every existing cookie. All three are validated by the server.[^web-services][^web-tests]

Remote configuration, approval state, tunnel metadata, and device tokens live
under local application data. Credentials, signing keys, and OAuth secrets must
not be committed to the repository.

## Network boundary

Loopback HTTP is acceptable inside the desktop boundary. Public Remote access
is expected to terminate TLS at the configured Cloudflare tunnel. For PCs on
the same local subnet, the Dashboard has a separate opt-in connection-code flow;
see [LAN setup](local-dashboard.md#같은-공유기의-다른-pc에서-접속). It does not change
Remote's GitHub authentication or publish the Dashboard through a tunnel.

Company runtime rejects external Remote and tunnel operations and does not
package the downloadable APK. It retains only the loopback Dashboard.[^runtime-variant]

Operational Dashboard behavior is documented separately in
[Local Dashboard](local-dashboard.md).

## Full public address with a service path (2026-11-16 source)

The single **Public address** setting accepts `agent.example.com/acedia` or
`https://agent.example.com/acedia/`. The host and mount path are derived from
that value; there is no separate path field. Existing host-only settings retain
the root deployment. Path case is preserved, trailing slashes are canonicalized,
and credentials, queries, fragments and unsafe/encoded path segments are rejected
before saving. The persisted/API field remains `public_hostname` for compatibility.

For that example the browser URL is `https://agent.example.com/acedia/` and the
GitHub OAuth callback is `https://agent.example.com/acedia/auth/github/callback`.
Settings shows the derived callback; the GitHub OAuth App must use that URL.
Requests to `/acedia` redirect to `/acedia/`, while sibling service paths and
unprefixed APIs are not served by Remote. The source correction after 1.8.2.21
also leaves the domain root `/` unclaimed: Remote returns 404 without a redirect
when mounted beneath a path. Only its own bare mount receives the trailing-slash
redirect, for both GET and HEAD, preserving the query. Route a root homepage or
Hub separately at the ingress. A host-only configuration still serves Remote at
`/`. The local status URL also includes the mount. Saving configuration does not
start Remote or expose a tunnel.

The root-route correction is included in [1.8.2.22](release-1-8-2-22.md).
Targeted HTTP/auth tests and packaged HTTP checks passed, covering GET/HEAD,
query preservation, authenticated/unauthenticated requests, `/acedia`, `/dddd`,
nested mounts and host-only root deployment. Existing hosts need the update.

Cloudflare must separately route the hostname **and** the original path to the
local port, for example:

```yaml
hostname: agent.example.com
path: ^/acedia(/.*)?$
service: http://localhost:18800
```

Do not strip `/acedia` before forwarding. Other path rules may target different
ports on the same hostname. Entering the address in Acedia does not create or
modify Cloudflare ingress rules. Named and quick-tunnel links retain the mount;
a quick tunnel connects to the local origin, not a path-bearing upstream URL.

HTML assets, API requests, terminal SSE, downloads, document/Hosting previews,
OAuth redirects and logout use the mount. Cookies have a path-specific name and
Path attribute; origin checks compare the public origin rather than the full
address. Preview isolation and authorization checks remain in place. The PWA
manifest, install URL, shortcuts, service-worker scope, offline assets and
notification navigation use the same prefix. Cache cleanup removes only this
Remote scope's old caches, not another service's caches.

Android source also preserves the path in profiles, OAuth ticket exchange,
native-bridge navigation and monitor-token revocation. Existing APKs do not
gain these changes without a new APK build. Browser/PWA access needs the updated
desktop host. These changes are included in 1.8.2.20; publication and artifact
verification are tracked in [the release record](release-1-8-2-20.md).

The Android new-PC check also needs the service path. In APK 1.8.1.39, URL
normalization discarded the path. The later Android source preserved the URL
but still checked the root `/auth/mode` before saving a profile, which returned
404 on path-only ingress. The corrected check requests `<base>/auth/mode` and
saves the same checked base URL. Saved PC labels show the hostname and service
path so that old root profiles can be distinguished from mounted ones. The
check is covered for a root path, `/acedia`, and nested paths. This change
requires a new APK to reach devices. Standard builds record the bundled APK's
verified Android version. A Remote service mounted below the hostname root
offers a browser-use message when its bundled APK predates this fix. APK
downloads remain available for root deployments and compatible builds.

The native foreground monitor and session list also receive the full profile
URL, and the external HTML preview bridge recognizes token routes inside that
profile's service path. This keeps each native request on the selected service
when several services share a hostname.

Validation: 264 app test files / 2,124 tests passed, including isolated mounted
HTTP authentication, OAuth, SSE, asset, preview and tunnel-link checks. The
production desktop build and mobile typecheck passed; all 26 mobile tests passed.
No live Cloudflare route, OAuth App, stored credential or running session was
changed. The public hostname was not tested externally.

Validation uses isolated HTTP services and Node tests; it does not change the
user's Cloudflare routes, OAuth App, saved Remote credentials or running sessions.

## 앱 시작 시 자동 활성화 (2026-11-02, 소스 구현)

**설정 → Remote → Acedia 시작 시 Remote 자동 활성화**를 체크하고 **Save**로 저장하면
다음 앱 실행에서 기존 GitHub Client ID·Owner·포트로 서버를 시작한다. 기본은 OFF이며
기존 config나 예전 클라이언트가 이 항목을 보내지 않으면 저장값을 유지한다. 저장하거나
설정을 검색하는 것만으로 현재 서버를 켜거나 끄지 않는다. 수동 Stop도 다음 실행의
자동 시작 선택을 지우지 않는다. Windows 로그인 시 앱 실행은 일반 설정의 별도 항목이다.

**저장된 외부 터널도 자동 연결**은 독립 선택이며 Remote 자동 시작을 켰을 때 편집한다.
named tunnel의 토큰·호스트 이름·고정 포트가 필요하다. 비어 있는 토큰으로 부팅 때마다
새 quick tunnel을 만들지 않는다. 기존 수동 quick tunnel 시작 동작은 유지한다.

서버·네트워크 연결은 앱 창 생성 뒤 백그라운드에서 한 번 시도한다. 설정 오류·포트 충돌·
터널 연결 실패가 앱 창을 막지 않으며, Remote 화면에 진행·실패를 표시하고 Start로
재시도한다. 오류 표시에는 토큰이나 공급자 원문을 넣지 않는다. 중복 Start는 한 서버만
만들고 Stop·앱 종료 중 준비되던 터널은 뒤늦게 실행하지 않는다. Company 채널과 기존
packaged smoke에서는 자동 실행하지 않는다.

Standard EXE **1.8.2.00**에 포함됐다. [게시·검증 기록](release-1-8-2-00.md)을 따른다. 실제 사용자 계정이나 Remote 설정을 켜지 않고
격리 프로필의 OFF·ON·잘못된 설정으로 실제 main 시작과 loopback 로그인 응답을 검사한다.
Windows 시작 프로그램 등록은 모의 OS 어댑터로 검증하며 실제 부팅·로그인 검증은 포함하지 않는다.

실제 main/coordinator의 격리 시작 검사에서 기본 OFF, 정상 ON, 잘못된 GitHub 설정을
각각 확인했다. ON에서는 loopback `/login` 응답과 중복 Start의 동일 포트 재사용, Stop 후
자동 시작 저장값 유지도 확인했다. 세 경우 모두 살아 있는 사용자 CLI 0개와 Windows 등록
호출 0회를 확인했다. `npm run electron:app-startup-smoke`와 `output/app-startup/main-electron-final.log`.
외부 Cloudflare의 실제 연결은 이 검증에 포함하지 않으며, named tunnel의 선택·검증·
실패 처리·다운로드 중 취소는 모의 서비스와 단위 검사로 확인했다.

Remote is an authenticated external projection of the same sessions owned by
the Electron desktop process. It reuses the web-service core and static client
of the loopback Dashboard, then adds identity, approval, tunnel, mobile-return,
and device-monitoring controls.[^web-services][^remote-client]

## Android client

The Android package stores multiple Remote server profiles and returns from web
authentication through an app link/ticket flow. A foreground monitor can keep
an authenticated connection while the app is backgrounded and display local
completion notifications without Firebase.[^mobile-manifest][^device-monitor]

The Android app label is Acedia. Its release builder refreshes native resources
and Kotlin templates before compilation, preventing an existing generated
project from keeping the older MultiAgent Mobile branding. The connection
service uses a silent, low-importance channel with vibration and badges disabled
and secret lock-screen visibility. Android still requires its ongoing entry in
the notification drawer while this transport runs.[^native-monitor][^mobile-builder]

Native completion notifications contain a plain-text preview of the assistant's
final reply, bounded to 2,000 characters and expandable through Android BigText.
The server prefers the completion hook's reply and otherwise reads the last
assistant text in the matching session, with a 1.5-second lookup deadline. A
session mismatch or missing reply keeps the generic completion message. Tool
output and reasoning are never selected as preview text. The project/session
title remains the primary label and the PC profile is secondary text. Reply
previews live only in the bounded in-memory monitor event queue, require both
the updated desktop and APK, and are available only to approved native-monitor
bearer tokens. The separate browser Web Push payload remains generic.
Phone-level notification settings still determine lock-screen visibility.
[^notification-preview][^device-monitor][^native-monitor][^web-services]

In the Remote browser or installed PWA, the notification button toggles web
notifications for the current Remote address. Turning it off removes that
browser's push registration from the PC and unsubscribes it in the browser.
The off setting survives a reload and takes effect on other open tabs of the
same Remote address. The button remains available to resubscribe. Other browsers
and the Android app's separate background monitor have their own subscriptions.

Opening a profile lazily creates one WebView for that PC. The APK keeps an opened
profile view mounted but hidden when the operator returns to the combined Session
Hub or switches PCs, preserving page state and that WebView's navigation history
for the lifetime of the app process. Hidden profile pages receive a native
visibility signal and suspend workspace polling, terminal SSE, chat refresh, and
browser-frame capture until selected again; the native foreground notification
monitor remains independent. Only the visible profile handles Android Back. Its
managed Remote route history is traversed first, then control returns to the
Session Hub without revisiting OAuth redirects. Views remain origin-bound, and
deleting a profile destroys its retained view and revokes its native access
tokens.[^mobile-shell][^mobile-remote-screen]

The frequently polled workspace snapshot carries only a bounded terminal
fallback per agent; full terminal output continues over snapshot/SSE endpoints.
Session navigation retains a stable project/name order and updates existing rows
in place so hook status changes do not reorder the operator's tap targets.

Foreground-monitor bearer tokens are individually revocable. Revoking an
account or changing the configured owner removes its device-monitor access.

## Shared browser relay

The session view includes a browser mode that controls the desktop-owned shared
browser profile. It lists the same stable tab IDs used by the embedded browser
and MCP integration, so switching sessions does not create an isolated browser
or lose authenticated browser state. Navigation runs on the desktop; therefore
an approved Remote client can view and operate a site such as
`http://localhost:3000` even though that address would refer to the phone if it
were opened locally.[^electron-main][^remote-client]

The relay captures the current browser viewport as a bounded, adaptive-quality
JPEG in memory. Frames carry source dimensions for coordinate scaling and are
served with `no-store` and `nosniff`; they are not written to the annotation or
attachment directories. The client maps taps, drag scrolling, wheel input,
allowlisted keys, and explicit text entry back to Electron input events. It can
open, activate, navigate, reload, and traverse shared tabs.[^electron-main]

Browser status and frame endpoints require the same approved Remote session as
workspace state. Browser mutations additionally require same-origin JSON
requests. This human-control surface never returns cookies, browser storage,
DOM snapshots, password values, or the browser profile. MCP selector automation
remains a separate authenticated loopback interface with stricter password
control blocking.[^web-services][^web-tests]

## Code boundaries

The PWA is a dependency-free browser ES module application. It is shared by the
loopback Dashboard, authenticated Remote site, and Android's retained WebView.
It does not use the desktop React/Vite entry point. The main client still owns
navigation, mutable session state, polling, terminal lifecycle, and event wiring;
the extracted modules have these responsibilities:

| Module (under `app/electron/`) | Responsibility |
| --- | --- |
| `remote-pwa/dom.js` | Small text and DOM creation helpers; no page initialization |
| `remote-pwa/chat-markup.js` | Escaping, Markdown fragments and project file-link markup |
| `remote-pwa/chat-render.js` | User/assistant turns, tool details and diffs |
| `remote-pwa/chat-history.js` | Pure sequence deduplication, ordering and overlapping-page merging |
| `remote-pwa/i18n.js`, `remote-pwa/translations.js` | App-language messages, trusted initial-shell bindings and locale-aware usage dates |
| `shared/remote-attachments.mjs` (served as `/pwa/attachments.js`) | Shared image, text document and ZIP format classification, file picker filters, size limits, long-paste detection and attachment paths |
| `services/remote-documents.mjs` | Project-root checks, bounded document/image reads, original file downloads, HTML capabilities and one shared document API dispatcher |
| `services/remote-http.mjs` | JSON headers, body length and response serialization |
| `services/web-services.mjs` | Server lifecycle, authentication, session APIs, static asset allowlist and tunnel orchestration |

Both server variants call the document dispatcher **after their existing access
checks**. Each server retains its own preview-token map. Capability preview URLs
keep their separate token gate; extraction does not make workspace files public.
Full paths in chat can open files under registered project roots. When a registered
Unreal plugin has a `.uproject` ancestor, its enclosing Unreal workspace is also
allowed, so `Saved` images and JSON reports can be previewed from Remote. Other
absolute paths remain blocked for approved visitors and LAN code users; the owner
and direct loopback Dashboard users can read an explicitly requested absolute
path, as described under [Result folder links](remote-documents-and-media.md#result-folder-links-18162). JSON
files open from chat links without being added to the Documents index. Remote PWA
cache v87 first included the large HTML preview UI.
The client modules are individually allowlisted as JavaScript assets and included
in the service-worker precache and network-first application assets. Additions
must update both the server map and worker asset list.[^remote-documents][^remote-http]

The live cache name is set in `remote-pwa/sw.js` and increases whenever shipped
web assets change; it was `multiagent-remote-v128` on 2026-11-28. Cache versions
quoted in the dated sections of this document record the value at that change,
not the current one.

## Remote workspace parity (2026-10-12 development)

1.8.1.78과 비교해 확인한 차이를 개발 소스에 반영했다. Dashboard·Remote·Android
WebView는 같은 `remote-pwa`를 사용한다. 새 웹 화면과 API는 변경된 데스크톱 호스트를
배포한 뒤 함께 제공되며, Android의 실제 기기 검증은 별도로 필요하다.

| 영역 | 웹에서 제공하는 동작 |
| --- | --- |
| 모델·effort·Fast | 채팅 입력창의 모델 버튼과 우클릭 메뉴. 현재값을 저장값보다 먼저 선택하고, 호스트의 재시작 가능 여부를 사용한다. 모델 기본 effort는 생략하며, Fast를 직접 바꾸지 않으면 기존 속도를 유지한다. |
| Acedia 기본 모델 | 사이드바의 기본 모델 창에서 Codex·Claude 기본값을 호스트에 저장한다. revision 검사로 다른 창의 변경을 덮어쓰지 않으며 세션별 모델 선택은 우선한다. |
| 이미지·파일 | 사용자 이미지 블록을 말풍선에 표시하고, 답변별 수정 파일·증감·diff를 보여준다. 첫 3개 이후에는 검색 가능한 모든 파일 창을 사용한다. 코드·텍스트 링크, 기존 확대·이동 뷰어와 PNG 복사를 지원한다. |
| 대화 갱신 | 단일 채팅과 Screen의 변경 없는 대화 DOM을 유지한다. 변경된 대화에서도 이미지와 접힘 상태를 유지한다. 이미지 읽기를 중복하지 않고 캐시에 용량 제한을 둔다. 이전 페이지의 파일 정보도 병합한다. |
| Working·큐 | 단일 채팅의 Working과 큐를 본문 스크롤 밖에 순서대로 둔다. 로컬 Codex는 Tab으로 작업 중 추가 입력/완료 후 예약을 선택한다. 비동기 질문 중 작업은 계속 표시하고, 응답이 필요한 blocking 질문에는 큐로 보류한다. 대화 ID가 바뀌거나 세션을 닫으면 예약 전송을 멈춘다. |
| 사이드바 | 프로젝트 접기·복원, Codex/Claude 로고, Screen과 같은 고정 색상. Screen 배지·닫기 버튼은 호버/키보드 포커스에서만 표시하며 숨긴 영역의 너비도 반환해 세션명을 길게 보여준다. 터치에서는 버튼을 표시한다. Done 표시는 제거하고 미확인 완료의 초록색 강조를 유지한다. 우클릭으로 이름·모델 변경과 종료를 제공한다. Windows 경로 구분자를 통일해 세션·프로젝트를 검색하며 세션 없는 프로젝트도 결과에 나온다. |
| 완료·생성 옵션 | 완료를 읽을 때까지 강조하고 새로고침 후에도 유지한다. 지원하는 브라우저의 앱 배지에 질문·미확인 완료를 반영한다. 생성이 성공한 경우에만 마지막 agent와 agent별 Dangerous 선택을 해당 브라우저에 저장한다. |

완료 후에도 Working으로 남는 상태 충돌은 `resolveSessionWorkStatus`로 호스트와 웹에서
같이 해소한다. 실행 중인 세션의 최신 `done` hook은 renderer의 오래된 `working`보다
우선하며, 다음 `working`·tool hook은 이전 Done 상태보다 우선한다. 종료·비활성 및
시작·복구 상태는 유지한다. 헤더·사이드바·완료 알림·큐가 같은 판정을 사용한다.
최종 답변의 문구나 일정 시간 경과만으로 완료를 추측하지 않는다.

`/api/chat/images`는 세션 ID와 저장소 sequence를 묶어 이미지 원본을 읽고, 이미지 데이터를
일반 state/chat 폴링에 넣지 않는다. `/api/session/defaults`와 `/api/session/close`는
기존 인증 검사 후 JSON·동일 origin·요청 크기·세션 소속을 확인한다. 종료는 작업창의
기존 deactivate 흐름으로 pane을 먼저 제거하고 CLI를 휴면 처리한다. 새 모듈 3개를
서버 allowlist와 서비스 워커 **v94**에 함께 등록했다.[^remote-workspace-api]

이미지 복사는 HTTPS 또는 loopback의 Clipboard API를 지원하는 브라우저에서 사용한다.
일반 LAN HTTP나 일부 WebView는 확대·파일 미리보기를 사용할 수 있어도 이미지 복사를
제한할 수 있다. 웹 완료 표시는 브라우저 알림·앱 배지를 사용한다.

구현·검증 범위와 재현 명령은 [Remote 웹 개선 검증 기록](remote-workspace-review-2026-10-12.md)에
정리했다.[^remote-workspace-smoke]

[^web-services]: Dashboard and Remote server
[^web-tests]: Remote authentication and endpoint tests
[^remote-client]: Remote PWA client
[^remote-documents]: Shared project document routes and preview capabilities
[^remote-http]: Shared HTTP JSON response framing
[^remote-workspace-api]: Authenticated image reads, default models and session close
[^remote-workspace-smoke]: Remote and Dashboard workspace interaction verification
[^electron-main]: Desktop browser ownership and Remote frame provider
[^device-monitor]: Android foreground-monitor token service
[^notification-preview]: Bounded final-answer previews for native notifications
[^native-monitor]: Android notification channels and expandable completion notifications
[^mobile-builder]: Android source refresh before signed release compilation
[^runtime-variant]: Runtime variant restrictions
[^mobile-manifest]: Android client manifest
[^mobile-shell]: Android profile and retained WebView shell
[^mobile-remote-screen]: Android Remote WebView and back navigation
