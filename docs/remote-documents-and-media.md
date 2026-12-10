---
type: Product Behavior
title: Remote documents, media and Hosting
description: "Document endpoints and file actions, large HTML previews, result folder links, image zoom, original file downloads, video playback and Hosting of local pages in Remote and Dashboard."
tags:
  - remote
  - dashboard
  - documents
  - media
status: stable
last_updated: 2026-11-28
stale_after: 2027-02-28
sources:
  - id: web-services
    resource: ../app/electron/services/web-services.mjs
    title: "Dashboard and Remote server"
  - id: web-tests
    resource: ../app/electron/services/web-services.test.mjs
    title: "Remote authentication and endpoint tests"
  - id: remote-client
    resource: ../app/electron/remote-pwa/app.js
    title: "Remote PWA client"
  - id: video-preview
    resource: ../app/electron/remote-pwa/video-preview.js
    title: "Video access checks, playback errors and cancellation"
  - id: video-ui-smoke
    resource: ../app/scripts/electron-remote-video-smoke.mjs
    title: "Remote and Dashboard MP4/WebM playback and file resolution verification"
  - id: remote-documents
    resource: ../app/electron/services/remote-documents.mjs
    title: "Shared project document routes and preview capabilities"
  - id: chat-markup
    resource: ../app/electron/remote-pwa/chat-markup.js
    title: "Chat markup escaping and project file links"
---

# Remote documents, media and Hosting

How Remote and the local Dashboard read, preview and download files and host
local pages. Split out of [Remote service](remote-service.md); every route
described here runs after that document's authentication and approval checks.

## Contents

* [Document endpoints and file actions](#document-endpoints-and-file-actions)
* [Large HTML previews (1.8.1.50 EXE)](#large-html-previews-18150-exe)
* [Result folder links (1.8.1.62)](#result-folder-links-18162)
* [Image zoom (1.8.1.62)](#image-zoom-18162)
* [Draw on a chat image](#draw-on-a-chat-image)
* [Original file downloads](#original-file-downloads)
* [Hosting (1.8.1.20 source, published in 1.8.1.22)](#hosting-18120-source-published-in-18122)
* [Remote video playback (1.8.1.21 source, published in 1.8.1.22)](#remote-video-playback-18121-source-published-in-18122)

## Document endpoints and file actions

Document endpoints expose bounded project-local Markdown, images, linked assets,
and isolated HTML preview capabilities. Approved visitors cannot read arbitrary
absolute filesystem paths; only the owner and direct loopback Dashboard users can
open an explicitly requested absolute path outside registered projects. A chat or Markdown hyperlink to HTML opens its short-lived
preview capability directly instead of first navigating through Documents and
requiring a second launch action. Root-relative HTML asset
URLs are rebound to the same capability token so they cannot escape into the
Remote application root. An HTML preview link to `.md` or `.markdown` now opens
a readable Markdown page under that same token. Relative links and images stay
within the registered project root; Markdown source cannot run scripts and keeps
the existing 2 MB document limit. Unreal Automation reports that only export
`index.html` and `index.json` are rendered by a dependency-free compatibility
view; missing Bower packages therefore do not leave the public preview blank.
The compatibility view escapes report text and keeps artifact resolution inside
the canonical project root.[^web-services][^web-tests]

In Documents, right-click a file or use its action button to view and copy
project-relative and absolute paths. Deletion asks for confirmation and moves
the file to the desktop recycle bin. These actions keep the same registered
project-root checks and authenticated, same-origin request boundary as the
other document routes.[^remote-documents][^remote-client]

## Large HTML previews (1.8.1.50 EXE)

Remote·Dashboard의 채팅 HTML 링크와 Documents의 **새 창에서 HTML 열기**는
일반 문서 읽기와 별도로 최대 **32MiB** HTML을 지원한다. 기존 2MiB 제한으로
막히던 8MiB HTML도 열 수 있다. `/api/docs/read`와 Markdown·JSON·CSS·JS 등
텍스트 자산의 2MiB 제한은 유지한다. 발급할 때와 실제 HTML을 제공할 때 크기를
확인하고, 읽는 도중 파일이 커져도 32MiB를 넘으면 중단한다.

미리보기 주소를 준비하는 동안 파일명·경로와 로딩 표시를 보여준다. 브라우저에서는
클릭 시 새 탭을 먼저 확보하고 준비 완료 후 미리보기로 이동한다. 새 창이 차단되면
**새 창에서 HTML 열기** 링크를 제공한다. Android는 기존 외부 미리보기 브리지를
사용하며 주소 전달 후 문서 수신과 렌더링은 외부 브라우저가 관리한다. 준비 중 창을
닫거나 다른 파일을 열면 요청을 취소하고, 늦게 응답한 주소로 창을 열지 않는다.

32MiB를 초과하면 오류 토스트 대신 파일명과 한도를 표시한 창에서 **다운로드**를
제공한다. 기존 `/api/docs/download` 스트리밍으로 원본을 저장한다. 오류 응답은
`HTML_PREVIEW_TOO_LARGE`, `limitBytes`, `sizeBytes`를 포함해 안내를 번역할 수 있다.

HTML 응답은 클라이언트의 `Accept-Encoding`에 따라 gzip을 스트리밍한다.
압축 응답에는 원본 크기의 `Content-Length`를 사용하지 않으며 `Vary: Accept-Encoding`을
포함한다. `gzip;q=0`이면 압축하지 않고, HEAD는 해당 전송 형식의 헤더만 반환한다.
HTML의 루트 경로 보정은 크기를 제한한 본문을 메모리에서 처리하므로 압축이
서버의 HTML 처리 메모리나 브라우저의 렌더링 비용까지 줄이는 것은 아니다.
기존 인증, 프로젝트·실제 경로 검사, 15분 토큰, opaque-origin sandbox를 유지한다.

검증: `remote-html-preview.test.mjs`는 Remote·Dashboard의 8MiB HTML, 실제 gzip
바이트와 협상, 정확히 32MiB 경계, 발급 후 커진 파일, 한도 초과 원본 다운로드와
인증을 확인한다. `npm --prefix app run electron:remote-html-smoke`는 375×812·844×375의
로딩·다운로드 배치, 외부 미리보기 브리지, 이미지·상대 CSS·JS·버튼 동작과 격리,
취소, 브라우저 새 창 차단 및 일반 새 창 열기를 확인한다. 실제 Android 기기 검증은
별도이며 전체 소스 테스트 **154개 파일·993개 테스트**와 TypeScript·Vite 빌드도
통과했다. 이 변경은 [1.8.1.50 EXE](release-1-8-1-50.md)에 게시됐으며 기존 서명 APK
1.8.1.39를 재사용한다. 공개 업데이트 감지·다운로드·해시 검증 결과도 릴리스 문서에 기록했다.

## Result folder links (1.8.1.62)

Windows absolute folder links in chat, such as `[결과 폴더](K:/Exports/SummerSix-20261007)`,
and folders in inline code open a read-only folder browser in Remote and Dashboard.
The dialog lists immediate children, opens subfolders, provides a parent button within
the opened folder tree, and previews supported images, HTML, Markdown, JSON and video.
Other files such as FBX appear by name without a preview action. Each list is capped
at 500 entries; symbolic links and the existing skipped directories are omitted.

An authenticated Remote owner, or direct loopback Dashboard user, can read explicitly
requested absolute result paths outside registered projects. This also lets image links
to exported results open directly. Approved non-owner users and LAN code users retain
the registered project/Unreal workspace boundary. No project is created by opening a
result folder, and external result access does not widen deletion or listed-document
path actions. HTML previews retain isolated, expiring capability URLs.

An MP4 or WebM linked in a session's assistant response can also stream and
download from that session's registered local working folder. Remote validates
the session, project and resolved file before serving the bytes. This lets the
same chat link work from a separate task workspace without copying the video
or sharing adjacent files.

2026-10-07 source checks cover owner/non-owner/unauthenticated requests, external folder
listing and images, deletion rejection, missing paths, and real Electron folder browsing,
parent navigation and image display at desktop and mobile sizes with fixture files.
Publication is recorded in [release verification](release-1-8-1-62.md); installed-app verification remains separate.

## Image zoom (1.8.1.62)

Remote and Dashboard image previews show zoom-out, percentage/fit and zoom-in
buttons after the image loads. Mouse wheel zoom preserves the point under the cursor;
pointer dragging pans the image. Two-finger touch gestures zoom and pan inside the
viewer without zooming the app shell. The percentage button, double click or `0`
restores fit; `+`/`-` adjusts zoom. New images start fitted, and closing or changing
preview type clears the image transform and hides zoom controls. Download continues
to save the original file. Scale is bounded to 5%–1600%.

The image controller is an app-shell module served and cached with the PWA; service
worker cache v92 includes it. Source validation covers wheel/pinch anchor math and
scale bounds, existing document layout and service endpoints, and real Electron
375px/844px/1280px image buttons, mouse wheel, drag, CDP-generated touch pinch,
fit reset and transition to HTML previews. This does not claim an installed APK test.

## Draw on a chat image

Open an image in a Remote chat and select **Draw** in the preview toolbar. Draw
with a mouse, stylus, or finger. The toolbar lets you pick a pen color and width,
and undo the last stroke. Toggle **Draw** off to pan the image while keeping the
strokes visible.

**Attach to chat** creates a separate PNG in the same chat's message draft. Send
the draft when it is ready. The original file is preserved. The PNG keeps its
aspect ratio and is scaled down as needed to fit the 4096-pixel longest side and
the chat attachment size limit.

## Original file downloads

### Office/PDF downloads (1.8.2.22)

PPT/PPTX·PPS/PPSX·DOC/DOCX·XLS/XLSX·PDF, Office의 DOTX/XLTX/POTX 템플릿,
ODT/ODS/ODP·RTF·HWP/HWPX를 원본 다운로드 형식으로 지원한다. 채팅의 링크·경로·
관련 파일 카드, 결과 폴더와 Markdown 문서 링크에서 선택하면 텍스트 미리보기 대신
기존 `HEAD` 확인과 `/api/docs/download` 스트리밍을 사용한다. 미리보기용 외부
서비스에 파일을 보내지 않으며 문서 내용이나 매크로를 실행하지 않는다.

이전 소스에서는 이 형식들이 다운로드 허용 목록에 없었고, 관련 파일 카드는 텍스트로
열어 415 오류를 표시했다. 다운로드와 미리보기의 지원 범위를 구분하고 PWA 캐시를
**v118**로 갱신했다. 원본 파일명·바이트, 2MiB 미리보기 제한과 별개의 다운로드,
Remote 인증·소유자·프로젝트 경계와 하위 서비스 경로를 유지한다. 실행 중인 설치본에는
1.8.2.22 업데이트 적용이 필요하며 게시·검증 결과는 [배포 기록](release-1-8-2-22.md)에 유지한다.

검증: 전체 267개 테스트 파일의 **2,165개 검사**와 TypeScript/Vite 빌드를 통과했다.
격리 Remote·Dashboard·하위 경로의 HTTP에서 GET/HEAD·한글 파일명·원본 바이트와
인증·경로 제한을 확인했고, 클라이언트 실행 검사에서 텍스트 오분류의 다운로드 전환과
실패 후 같은 파일 재시도를 확인했다. 실제 운영 서버나 사용자 브라우저의 저장 경로는
조작하지 않았다.

### Existing document and ZIP downloads

Remote와 Dashboard에서 채팅 파일 미리보기 또는 Documents의 상단 **다운로드**를
누르면 원본 파일을 저장한다. 문서 목록 우클릭 메뉴와 모바일 **⋮ 문서 작업**에도
다운로드가 있다. Markdown은 원본 `.md`/`.markdown`, HTML은 원본 HTML 파일
한 개로 저장하며 JSON·이미지·MP4/WebM도 같은 동작을 사용한다.

2026-10-15 소스부터 ZIP도 채팅 Markdown 링크·인라인 코드·일반 경로와 관련 파일
카드에서 누르면 바로 다운로드한다. 결과 폴더 목록과 Markdown 문서의 상대 ZIP 링크도
같은 다운로드 처리기를 사용한다. Windows 전체 경로, `file://` 링크, 한글·공백 파일명과
대문자 `.ZIP`을 지원한다. ZIP은 텍스트 미리보기로 읽거나 서버에서 압축을 풀지 않는다.
기존 `HEAD` 확인 뒤 원본을 스트리밍하며, 없는 파일은 다운로드를 시작하지 않고 안내한다.
인증·소유자·프로젝트 경계와 기존 실행 파일 형식 제한은 유지한다. 이 변경 시점의 PWA 캐시는 **v100**이었다.

이 수정 전에는 ZIP이 링크 인식·클릭 분기·다운로드 허용 목록에서 모두 누락됐다.
회귀 검사 59개와 [실제 브라우저 검사](../app/scripts/electron-remote-zip-smoke.mjs)에서
Remote·Dashboard 각각 1280px/390px의 채팅·관련 파일·폴더·문서 링크 다운로드 24건을
확인했다. UTF-8 파일명과 원본 ZIP 바이트를 검증했으며 실제 사용 중인 서버에는 연결하지
않았다. [1.8.1.83 EXE](release-1-8-1-83.md)에 포함하며, 해당 호스트 설치 후 제공된다.

`GET /api/docs/download`는 기존 `projectId`, `path`, 선택적 `agentId`로 파일을
해석한다. 프로젝트·세션 상대 경로와 등록된 프로젝트/Unreal 작업공간의 전체 경로를
지원한다. Remote 인증·승인 뒤 실행하며 일반 접속자의 프로젝트 밖 경로, 외부로 향한 링크, SSH와
지원하지 않는 형식은 거부한다. `Content-Disposition`의 UTF-8 파일명으로 한글을
보존하고 `application/octet-stream`, `nosniff`, `no-store`로 원본 바이트를 전송한다.

클라이언트는 `HEAD`로 접근·존재 여부를 먼저 확인하고 브라우저의 파일 다운로드를
시작한다. 준비 중 중복 요청을 막고 실패 후 버튼을 복구한다. 본문을 PWA 메모리에
모으지 않고 서버에서 스트리밍하므로 일반 문서 2MiB·HTML 32MiB 미리보기 제한을
넘는 파일도 저장할 수 있다.
준비 완료 안내는 다운로드 시작을 뜻하며 실제 저장 진행은 브라우저가 관리한다.

소스 검증: 다운로드와 기존 웹 서비스 **22개 테스트**가 원본 바이트·한글 파일명·
HEAD·큰 문서·빈 파일·경로 제한·인증을 확인했다.
`npm --prefix app run electron:document-download-smoke`는 1024×850, 390×850,
375×812와 844×375에서 실제 파일 저장, 미리보기/상단/메뉴 진입, 오류 복구와 모바일
배치를 확인한다. 전체 소스 테스트는 **865개**가 통과했다. 설치 파일 검증은
[1.8.1.35 릴리스 기록](release-1-8-1-35.md)에 정리한다. 실제 Android WebView 저장은
별도 검증이다.

## Hosting (1.8.1.20 source, published in 1.8.1.22)

**도구 · 설정** 묶음의 **Hosting**에서 이름과 개발 PC의 HTTP 로컬 URL을 등록한다.
예: `http://127.0.0.1:4410/docs/ux-dnf-exporter/dnf-exporter-draft.html`.
등록한 이름을 누르면 Remote 안에서 열고, 새 창으로 열기와 페이지 다시 열기도 제공한다.
`127.0.0.1`, `localhost`, `::1` 및 명시된 포트만 지원한다. 원본 서버와 Acedia가
실행 중이어야 한다. 등록 목록은 공통 로컬 데이터의 `remote-hosting.json`에 저장한다.

Remote 로그인·승인을 통과한 사용자가 등록·목록·열기 API를 사용한다. 열린 페이지는
30분 유효한 무작위 capability 링크로 제공한다. 링크를 가진 사람은 만료 전까지 볼 수
있으므로 공개 공유용 링크로 취급하지 않는다. 등록 제거와 서비스 종료는 링크를 무효화한다.
HTML·상대경로 이미지·CSS·JS를 중계하며 루트 경로를 보정한다. 원본에 Remote 쿠키나
Authorization을 전달하지 않고, 외부 리다이렉트와 쓰기 요청은 막는다. 미리보기는
opaque-origin sandbox로 Remote DOM·로그인 저장소에서 격리하며 API 연결을 허용하지 않는다.
로그인·폼 제출·WebSocket·API 앱이나 LocalStorage 의존 페이지의 완전한 실행은 지원하지 않는다.

구현: `app/electron/services/remote-hosting.mjs`, `app/electron/remote-pwa/hosting.js`.

### 자동 Hosting 등록 및 대화 초기화 (published in 1.8.1.57)

Remote·Dashboard 채팅의 로컬 HTTP 링크를 누르면 `open-url`이 해당 페이지를
Hosting에 등록하고 바로 연다. Markdown·일반 URL·코드 안의 URL과 터미널 URL을
지원하며, 같은 URL은 기존 등록을 재사용한다. query·fragment를 유지하고 클릭마다
새 30분 미리보기 링크를 발급한다. 서버 연결 실패는 입력 창의 미리보기 메시지로
알리며, 기존 인증·loopback·포트·64개 등록 제한은 그대로 적용한다. APK 외부 열기
브리지의 지원 범위에 의존하지 않도록 앱에서는 Hosting의 격리 iframe에서 연다.

정확한 slash 명령은 Enter 한 번으로 전송한다. Codex `/clear`·`/new`는 실제 새
대화 ID를 확인한 뒤 성공을 보고한다. Codex 0.160.1은 해당 명령에서 SessionStart
이벤트를 보내지 않아, 같은 PTY 전송 잠금 안에서 `/status`를 읽어 새 ID를 연결한다.
이는 모델 요청을 추가하지 않는다. 확인 실패는 불확실한 전송으로 남겨 자동 재전송과
화면만 지우기를 막는다. Remote는 전송 전 ID를 기준으로 이전 응답을 버리고, 빈 새
대화도 캐시하여 세션 전환 후 이전 기록이 붙지 않게 한다. 저장된 과거 기록은 유지한다.

명령의 의도는 [OpenAI 공식 명령 문서](https://learn.chatgpt.com/docs/developer-commands?surface=cli)의
`/clear`·`/new` 설명을 따르며, 이벤트 미전달은 설치된 CLI로 별도 재현한 결과다.

검증: `npm run codex:clear-smoke`는 격리된 프로필·가짜 응답 서버와 설치된 Codex로
새 ID·새 문맥·기존 기록 보존을 확인한다. `npm run electron:remote-clear-hosting-smoke`는
Remote·Dashboard 1280px·390px에서 자동 등록·중복 재사용·격리 미리보기·전송 실패 시
입력 보존·Enter 초기화·늦은 이전 응답 차단·세션 재선택·새로고침과 기존 APK 경로를 확인한다.
검증: `node app/scripts/electron-remote-hosting-smoke.mjs`는 1280px·390px에서 등록·열기,
상대 이미지와 스크립트 실행, Remote DOM 접근 차단을 확인한다. 서비스 테스트는 인증,
교차 출처 등록 차단과 제거 후 링크 만료를 확인한다. 2026-09-21 확인 시 위 예시의
4410 서버는 연결 거부 상태였으므로 실제 DNF 페이지는 검증하지 못했다.

## Remote video playback (1.8.1.21 source, published in 1.8.1.22)

Remote chat recognizes local MP4 and WebM paths and opens a video preview with
native playback, volume, seeking and fullscreen controls. Documents includes
these files as VIDEO entries and plays the selected file in its preview panel.
Closing the chat preview releases the video source; leaving Documents pauses playback.
Unsupported codecs and inaccessible chat video files show an error.

The authenticated `/api/files/video` endpoint resolves files within registered
local project roots, including session-relative paths. It supports GET, HEAD,
single byte ranges (206) and unsatisfiable-range responses (416). Videos stream
from disk without the image endpoint's 25MB limit. Local HTML preview MP4/WebM
assets use the same streaming path, retaining the preview capability check.
This does not extend the separate local website hosting proxy.

Verification: focused HTTP/link tests cover a 30MB file, range and suffix requests,
invalid ranges and path traversal. `app/scripts/electron-remote-video-smoke.mjs`
generates H.264 MP4 and WebM fixtures, or accepts a supplied MP4 through
`ACEDIA_VIDEO_FIXTURE`. It checks chat playback, preview cleanup, Documents
playback and seeking on Remote and Dashboard. Actual Android
WebView/device codec coverage and deployed tunnel playback remain unverified.

2026-10-15 source fixes filename-only links such as `clip.mp4` in an assistant
answer. Previously, a video saved under an Unreal workspace's `Saved/...`
directory was requested from the plugin session directory and returned 404.
The generic player error made this look like a codec problem. A supplied
1280×720 H.264/yuv420p MP4 reproduced the missing filename request; its complete
path returned a valid 206 range response and played in the isolated browser.

Assistant turns now resolve filename-only links against their own existing
file associations. A unique recorded path is used while the displayed name
stays unchanged. Explicit relative/full paths, ambiguous names and names without
evidence remain unchanged; no filesystem scan or cross-session search is added.
This applies to supported file links, including videos and ZIPs. Existing API
authentication and filesystem boundaries still authorize the resolved path.
Chat and Documents verify access with HEAD before assigning a video source,
and distinguish missing files, access denial, HTTP errors, network interruption
and decoder/format errors. Closing or replacing a preview cancels the pending
check and prevents stale media loads.[^chat-markup][^video-preview]

Validation passed **76 tests in 10 files** and four actual browser cases
(Remote/Dashboard, 1100px/390px) using an isolated copy of the supplied MP4.
Each browser case checks filename resolution, playback/seeking, 404 feedback,
invalid-video feedback, closing during a delayed check and Documents WebM.
Original media and user sessions were unchanged. These changes share the
**v100** cache with the ZIP and Claude answer fixes in [1.8.1.83](release-1-8-1-83.md).
[^video-ui-smoke]

### Portrait video controls (1.8.2.01)

Chat's video player now fills the preview body below the header rather than
using the browser's viewport height. Portrait media keeps its aspect ratio with
letterboxing, and native playback, seeking and fullscreen controls remain within
the visible dialog. This also applies to Dashboard. Inline Documents videos keep
their existing sizing. The Remote static cache advances to **v105**.

`node app/scripts/electron-portrait-video-smoke.mjs` generates isolated portrait
and landscape WebM fixtures in Chromium. It verifies playback, the player bounds,
pointer access at the control edge and source release on close across Remote and
Dashboard at five desktop, phone and tablet sizes (20 cases). Related video and
web-service tests pass 31 assertions across three files.

[^web-services]: Dashboard and Remote server
[^web-tests]: Remote authentication and endpoint tests
[^remote-client]: Remote PWA client
[^video-preview]: Video HTTP access checks, media error classification and cancellation
[^video-ui-smoke]: Isolated Remote and Dashboard video playback and failure verification
[^remote-documents]: Shared project document routes and preview capabilities
[^chat-markup]: Chat markup escaping and project file links
