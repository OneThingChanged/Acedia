---
okf_version: "0.2"
---

# Acedia knowledge

`docs/` is the canonical OKF v0.2 knowledge bundle for Acedia (formerly
MultiAgent). Each linked document covers one durable concept and points to the
implementation or configuration that supports it. Concept documents come first,
grouped by topic; dated reviews and per-version release records follow. The
product version lives in `app/package.json`, and [log.md](log.md) records how
this bundle changed.

## Product and architecture

* [한국어 음성 입력](voice-input.md) - 데스크톱과 Remote의 받아쓰기 설정, 용어 보정과 세션 초안 검토.
* [Product overview](product-overview.md) - Product goals, runtime shape, capabilities, and variants.
* [System architecture](system-architecture.md) - Electron boundaries, workspace model, layout invariants, and IPC rules.
* [Shared user data](shared-user-data.md) - EXE/Store common profile, migration, and single active channel.
* [Project managed files](project-managed-files.md) - Acedia settings registry, Git/Perforce ignores, and read-only repair at local session startup.
* [사용 조건과 라이선스 범위](licensing.md) - 개인 비상업적 사용과 개인 수정, 기업 사용·재배포 사전 허가, 이전 MIT 및 제3자 권리.
* [Known limitations](known-limitations.md) - Confirmed constraints and explicitly unverified follow-up items.

## Workspace and sessions

* [Workspace interactions](workspace-interactions.md) - Entry point for desktop workspace behavior: Screens, tabs and splits, runtime and work state, transcript storage, files and Git, settings and notifications, with a map of the documents below.
* [Sidebar and navigation](sidebar-and-navigation.md) - Sidebar and titlebar layout, Quick Search and inline search, project folding, recent list order and filters, session row controls, Browser Hub entry, deactivation and deletion.
* [Project Board](project-board.md) - Board views and session/handoff tables, the review inbox, layout and visibility switches, delegated-work and background-agent waiting states, and the board window contract.
* [세션 현황 표](project-board.md#session-overview-tables-18218) - 1.8.2.18 EXE의 실제 세션·업무 전달 표, 원문 상세·전달 단계, 기존 보드 전환과 읽기 전용 MCP/API. 기존 설치본은 업데이트 후 사용.
* [Terminal view](terminal-view.md) - Terminal settings, Qwen synchronized output, path and URL link detection, deep-path performance, and the shared image viewer.
* [Desktop chat view](chat-view.md) - Chat history loading and layout, model and effort controls, file cards and links, composer and delivery modes, questions, approvals and validation.
* [Session organization](session-organization.md) - Project relationship boards and folder references, parent/child session trees, setting inheritance and independent execution.
* [데스크톱 새 세션 만들기](session-creation.md) - 도구·계정·권한 설정을 기억해 프로젝트·세션을 만들고 고급 실행 설정은 필요할 때 펼친다.
* [Pixel Office 이전 버전 기록](pixel-office.md) - 1.8.2.96에서 제거된 사무실 보기와 자산 출처.
* [세션별 개인 메모](session-notes.md) - 사람이 사용하는 세션별 메모, 채팅·터미널·Remote 공통 저장과 동시 편집 보호.
* [Session lifecycle and resume](session-lifecycle-and-resume.md) - PTY startup, hooks, cancellation, shutdown, and provider resume.
* [Codex·Claude 하위 실행](child-session-launch.md) - 자식 세션의 백그라운드 준비, 범위가 정해진 폴더 Trust, 공급자 설정과 영속 첫 지시 전달.
* [유휴 세션 자동 중지와 복원](idle-sessions.md) - Guarded idle suspension and exact account/conversation recovery.
* [에이전트 고급 실행 설정](agent-launch-options.md) - Local CLI launch options, safe model/effort editing, and the last session model/effort/known Fast state preserved across sleep and restart.

## Settings

* [세션·프로젝트 속성과 계정 한도 표시](properties-and-usage.md) - 넓은 속성창, 실행 옵션 저장, 대화 기록 분리와 하단바 다중 계정 선택.
* [개별 설정 검색과 적용 범위](settings-search.md) - Option-level search, navigation, highlighting and application timing.
* [Acedia 설정 확장 로드맵](settings-expansion-roadmap.md) - Completed stages, acceptance criteria and remaining verification boundaries.
* [설정 확장 일괄 확인](settings-review-1-8-0-15.md) - Six implementation commits, verification results and the combined review sequence.
* [브라우저 설정과 프로필](browser-preferences.md) - Defaults, profile isolation, tab restoration and unpacked extension management.
* [저장 명령과 프로젝트 시작 설정](saved-commands.md) - Scoped commands, execution targets and opt-in startup timing.
* [알림 조건과 절전 방지](notifications-and-power.md) - Persistent sidebar completion badges, Windows notification delivery and taskbar attention, completion/bell conditions, focus suppression and shared sleep prevention.
* [상태 표시줄 구성](status-bar-settings.md) - Provider filters, used/remaining quota display and local monitors.

## Accounts and usage

* [Acedia account pool](account-pool.md) - Account registration and routing; one-button quota refresh for all accounts, completion-aware outcomes and response/transcript token sources.
* [계정 등록 흐름](account-registration.md) - Account creation, login results, default selection, renaming and removal recovery.
* [Codex account profiles](codex-accounts.md) - Independent local logins, account-scoped recovery, fresh-conversation work handoff and quotas.
* [Claude account profiles](claude-accounts.md) - Separate local accounts, scoped recovery, fresh-conversation work handoff and usage windows.
* [Antigravity CLI terminal sessions](gemini-cli.md) - Installation, account quotas, personal-account migration and integration boundaries.
* [Usage accounting](usage-accounting.md) - Local token indexing, historical aggregation, live account quota refresh and failure states.
* [세션별 사용량](session-usage.md) - 세션별 토큰·USD 환산액, 정확한 대화 연결, 부모·자식 합계, 미산정 기록과 CSV.
* [API 단가 기준 환산액](usage-cost-comparison.md) - 중앙 서버·Remote의 USD 비교, 단가 기준, 제외 기록과 검증·적용 상태.
* [Central usage collector](central-usage-collector.md) - Employee/account attribution, company receiver, Acedia and standalone collection, plugin scope and ordinary-chat limitations.
* [사용량 수집 서버 운영 가이드](usage-server-operations.md) - 서버 소스·실행·배포 파일 위치, 설치와 계정 등록, 테마, 데이터 보관 및 검증 범위.

## Integrations and remote access

* [Workspace MCP](workspace-mcp.md) - Project/session creation and verified task delivery; [Codex·Claude 하위 실행](child-session-launch.md) covers background readiness, scoped Trust, provider settings and durable first-task handoff.
* [Acedia 내장 스킬과 연결 진단](acedia-skills.md) - 설치된 호스트가 관리하는 스킬, 세션 연결 상태와 지원 API 진단.
* [Embedded browser MCP](embedded-browser-mcp.md) - Always-on shared browser tabs, managed MCP startup, annotations, and isolation rules.
* [Embedded browser form automation plan](browser-form-automation-plan.md) - Implemented state-aware targeting and safe form controls, with remaining hardening and rollout tests.
* [MiraControl integration](miracontrol-integration.md) - Authenticated session state, activation, and guarded input API.
* [Local Dashboard](local-dashboard.md) - Loopback monitoring, terminal, documents and downloads, usage, session model/effort editing and visible waiting questions.
* [Remote service](remote-service.md) - Entry point for Remote/PWA/Android access: authentication and approval, network boundary, public address and startup, Android client, browser relay and code boundaries; [2026-10-12 desktop/Remote comparison](remote-service.md#remote-workspace-parity-2026-10-12-development) records existing features and remaining UI gaps.
* [Remote and Dashboard chat](remote-chat.md) - Waiting questions and approvals, composer keys and attachments, submission ordering and queues, history pagination, mobile layout, Qwen chat and chat performance.
* [Remote workspace shell and session navigation](remote-session-navigation.md) - The shared workspace shell, session filters, parent/child families and child visibility toggles, readability and display language.
* [Remote documents, media and Hosting](remote-documents-and-media.md) - Document endpoints, large HTML previews, result folder links, image zoom, original file downloads, video playback and Hosting of local pages.

## Delivery and maintenance

* [Development and build](development-and-build.md) - Local setup, tests, smoke checks, and desktop/mobile build entry points.
* [Release playbook](release-playbook.md) - Signing, artifact verification, publication, and updater invariants.
* [EXE와 Store 배포 채널](exe-release-workflow.md) - EXE 업데이트, 독립 설치·업데이트 경로, 공통 사용자 데이터와 릴리스 절차.
* [Store 배포 워크프로세스](store-release-workflow.md) - 요청별 범위, 최초 인증 설정, 일상 배포·재개 명령, 심사 상태와 개인정보/Git 보관 기준.
* [Store 자동 배포 실행기](store-release-automation.md) - One-request Store release scope, Windows credential/task setup, isolated builds, API submission and recovery.
* [Microsoft Store 배포 운영 가이드](microsoft-store-release-guide.md) - Store MSIX 빌드, WACK, Partner Center 제출, 공개, 인증 대응 및 업데이트 절차.
* [Microsoft Store MSIX delivery and certification record](microsoft-store-msix-plan.md) - Private pilot and public-update implementation history, validation evidence, certification status, and rollout decisions.
* [Acedia 보안 의존성 관리](security-maintenance.md) - 의존성 보안 권고 대응, `npm run security:audit` 범위와 갱신 기록.
* [Acedia 1.8.x release handoff](acedia-release-handoff-2026-09-08.md) - Current Partner Center draft, completed 1.8.0.0 release, unfinished language/settings work, and the exact next-session starting procedure.

## Reviews and design records

* [테스트 유효성 점검](test-quality-audit-2026-11-12.md) - 1,953개 실행 사례의 정적 조사, 대표 결함 탐지와 구조 검사 한계.
* [멀티세션 작업 분담 구현 기록](task-orchestration-handoff-2026-10-19.md) - A의 계획·배정·결과 검토, 전용 Codex 세션, 모델 자동 선택, 재시작 복구와 데스크톱·Remote 검사 및 남은 범위. [첫 한국어 초안](mockups/task-orchestration.html), [프로젝트 보드 확장 시안](mockups/project-board-task-flow.html).
* [사이드바 UX HTML 초안](mockups/sidebar-workspace.html) - 새 대화·검색 고정, 프로젝트 범위 선택, 최근 대화와 상태 필터, 분할 화면·항목 메뉴·다크/라이트 테마를 눌러보는 설계 초안. [미리보기](mockups/sidebar-workspace.png).
* [대화 UX HTML 초안 02](mockups/chat-workspace-v2.html) - 요청·답변 구분, 상단 Quick Search와 사이드바 프로젝트·세션 통합 검색. [기본 화면](mockups/chat-workspace-v2.png), [검색 화면](mockups/chat-workspace-v2-search.png), [관찰·앱 적용·검사](chat-ux-review-2026-10-08.md).
* [대화 UX 초안 02 — 요청과 답변 구분](chat-ux-review-2026-10-08.md) - ChatGPT 데스크톱 관찰을 바탕으로 한 채팅·검색 HTML 초안, 앱 적용 내용과 이미지 깜박임·검색 회귀 검사.
* [채팅 첫 요청 누락 조사](chat-first-request-review-2026-10-22.md) - 최초 세션 ID 연결 시 시작 대기 요청·초안 누락 수정과 격리 검증; 1.8.1.90 EXE 배포에 포함.
* [Chat submission and Codex transport refactor](refactor-chat-transport-2026-10-11.md) - Source 1.8.1.76 separates host submission coordination and bounded WebSocket transport; included in the 1.8.1.77 EXE release.
* [Remote 웹 개선 검증](remote-workspace-review-2026-10-12.md) - 공용 웹 기능·완료 상태 검증과 외부 접속 지연 조사: 잘못된 UNC 파일 조회와 큰 대화 기록 반복 전송.
* [Remote UI review — 1.8.1.6](remote-ui-review-2026-09-12.md) - Readability at normal zoom, desktop language synchronization and verification results.
* [Terminal launch and configuration review](terminal-launch-review-2026-09-12.md) - Review findings, refactoring boundaries, and regression evidence for terminal startup and managed account settings.

## Release records

Newest first. A record's own `status` says whether that version was published.

### Standard EXE

* [Acedia 1.8.2.90](release-1-8-2-90.md) - 발신 세션 종료 후 전달, 이전 대기열 보류와 재개, 수신 확인 순환 처리.
* [Acedia 1.8.2.88](release-1-8-2-88.md) - 터미널 입력 지연 개선, 즐겨찾기, 리소스 관리자, 받아쓰기.
* [Acedia 1.8.2.68](release-1-8-2-68.md) - HTML 영상 재생과 구간 이동, 로컬 Qwen 서버 자동 시작, 관련 파일 기본 접기.

* [Acedia 1.8.2.65](release-1-8-2-65.md) - 로컬 Qwen Dangerous 모드의 npm 설치 확인 자동 승인과 Windows 터미널 중복 표시 수정.

* [Acedia 1.8.2.64](release-1-8-2-64.md) - Qwen 세션별 로컬 모델 연결과 즉시 채팅 전송의 터미널 초안 처리.

* [Acedia 1.8.2.62](release-1-8-2-62.md) - Remote와 Dashboard 예약 대기열의 텍스트 선택 유지.

* [Acedia 1.8.2.61](release-1-8-2-61.md) - 데스크톱과 Remote 채팅의 추론 요약 및 도구 기록을 답변별로 접어 표시.

* [Acedia 1.8.2.60](release-1-8-2-60.md) - Remote 영상 전달, Active 유휴 세션 필터, 텍스트 첨부와 본문 이미지 태그.

* [Acedia 1.8.2.57](release-1-8-2-57.md) - Remote의 Claude 질문 답변과 웹 멀티계정 관리.

* [Acedia 1.8.2.55](release-1-8-2-55.md) - Android의 Remote 다운로드 인증 및 Claude 사용량 새로고침 수정.
* [Acedia 1.8.2.53](release-1-8-2-53.md) - Active 목록에서 작업 중인 하위 세션이 있는 그룹을 상단에 표시.
* [Acedia 1.8.2.52](release-1-8-2-52.md) - 로컬 HTML 링크 Ctrl+클릭과 미리보기의 폴더에서 보기.
* [Acedia 1.8.2.51](release-1-8-2-51.md) - 하위 세션 생성 시 실제 부모의 현재 모델·effort·Codex Fast 상속.
* [Acedia 1.8.2.50](release-1-8-2-50.md) - 초안을 비우고 세션 하달, Claude 모델·effort 즉시 적용, Remote 이미지 그리기, 세션 관리 MCP.
* [Acedia 1.8.2.49](release-1-8-2-49.md) - 하단바 계정 선택과 한도 확인, 프로젝트 보드 새 창과 세션 더블클릭, Antigravity 전환.
* [Acedia 1.8.2.48](release-1-8-2-48.md) - 세션 메시지의 완료 훅 전달과 본문 첨부, Codex 계정 분산 직접 연결, 변경 줄 검수 의견, 보드 질문 답변, 세션 worktree와 트레이 시작 옵션, 로컬 업데이터 제거.
* [Acedia 1.8.2.47](release-1-8-2-47.md) - 세션 재선택과 채팅·터미널 전환 시 터미널 키보드 포커스 복원.
* [Acedia 1.8.2.46](release-1-8-2-46.md) - 프로젝트 보드 상단 탭 고정, 입력기 조합 중 Esc·Tab 전달과 Codex 받은편지함 알림의 한 번 붙여넣기 전달.
* [Acedia 1.8.2.45](release-1-8-2-45.md) - 데스크톱 세션 행의 높이·들여쓰기 통일, 모델·Fast 표시와 최근 대화의 Sleeping·Idle 표시 토글.
* [Acedia 1.8.2.44](release-1-8-2-44.md) - Remote 채팅의 번호 목록이 모두 `1.`로 표시되는 문제 수정.
* [Acedia 1.8.2.43](release-1-8-2-43.md) - Chat과 Remote의 긴 붙여넣기를 UTF-8 TXT로 보존하고 Remote에서 TXT 첨부 지원.
* [Acedia 1.8.2.42](release-1-8-2-42.md) - 같은 대화로 재시작한 Claude의 세션 간 전달 정지 수정과 완료 훅 기준 전달 재개.
* [Acedia 1.8.2.41](release-1-8-2-41.md) - Remote 웹 푸시 해제, 최신순 내 확인 목록과 Codex 세션 수신함의 원문 조회.
* [Acedia 1.8.2.39](release-1-8-2-39.md) - 자동 배정 Codex 세션의 시작 시 계정 재확인, 계정 상태 구분 표시와 일시 제한 후 전달 재개.
* [Acedia 1.8.2.38](release-1-8-2-38.md) - LAN 로그인 안내의 주소 접속 설정, 한도 소진 Codex 세션의 다른 계정 재개.
* [Acedia 1.8.2.37](release-1-8-2-37.md) - 한 프로젝트 보드의 업무 보드·계층·Pixel Office 전환과 한 줄 Remote 세션 머리글.
* [Acedia 1.8.2.36](release-1-8-2-36.md) - 허용된 LAN에서 주소만으로 대시보드에 접속하는 옵션과 로그인 안내.
* [Acedia 1.8.2.35](release-1-8-2-35.md) - 하위 경로의 구형 Android APK 다운로드 차단과 브라우저 접속 안내.
* [Acedia 1.8.2.34](release-1-8-2-34.md) - 미확인 결과 일괄 처리와 보드 갱신 최적화, Codex Fast 복원과 입력 토큰 배지.
* [Acedia 1.8.2.33](release-1-8-2-33.md) - 보드에서 세션 생성·계층 편집, 연결선 선택, 작업 폴더 변경과 인계 발신자 표시.
* [Acedia 1.8.2.32](release-1-8-2-32.md) - 취소 후 명령 전달, 대기열·알림 처리와 세션 갱신 개선.
* [Acedia 1.8.2.31](release-1-8-2-31.md) - Remote 세션 재시작과 LAN 대시보드 접속 링크.
* [Acedia 1.8.2.30](release-1-8-2-30.md) - 세션 그리드와 읽기 참조선, Claude 중간 입력, JSONL 미리보기와 원본 다운로드.
* [Acedia 1.8.2.29](release-1-8-2-29.md) - 보드 접기·펼치기, 카드 확대, 세션 관리 메뉴.
* [Acedia 1.8.2.28](release-1-8-2-28.md) - Pixel Office 표시 스위치와 이동 렌더링, Codex 계정 툴팁, Dashboard·Remote 초기화 개선.
* [Acedia 1.8.2.27](release-1-8-2-27.md) - 부모의 자식 작업 대기 집계와 Codex CLI 업데이트 선택창에서의 입력 대기 수정.
* [Acedia 1.8.2.26](release-1-8-2-26.md) - 세션 현황의 Pixel Office 탭, Dashboard MCP 제어와 개인 수정 허용 라이선스 1.1.
* [Acedia 1.8.2.25](release-1-8-2-25.md) - 작업 중인 자식 우선 배치·하달 애니메이션·최종 리더 완료 알림, Claude 자동 활성화와 종료 후 복구 선택.
* [Acedia 1.8.2.24](release-1-8-2-24.md) - 터미널의 줄바꿈 폴더·파일 경로 복원과 색상 변경에 의한 링크 잘림 수정.
* [Acedia 1.8.2.23](release-1-8-2-23.md) - 기존 대화 재개·지시 전달 준비 수정, 검증된 후크 자동 확인과 활성 세션 필터.
* [Acedia 1.8.2.22](release-1-8-2-22.md) - Remote·Dashboard의 자식 세션 Idle·Stopped·Sleeping 표시 토글.
* [Acedia 1.8.2.21](release-1-8-2-21.md) - 세션 메시지 1,000건 한도 개선과 읽음·전달 완료 메시지 보관소.
* [Acedia 1.8.2.20](release-1-8-2-20.md) - Remote 공개 주소의 하위 경로 지원.
* [Acedia 1.8.2.19](release-1-8-2-19.md) - 리더의 자식 작업 대기 표시·회전 테두리와 보드 숨김·접기·축소 화면 자동 정렬, 저장 배치 보존.
* [Acedia 1.8.2.18](release-1-8-2-18.md) - 세션·업무 전달 표, 읽기 전용 현황 API, 원문 줄바꿈·인계 작성 지침과 Codex 하위 세션 Fast 설정 검증 수정.
* [Acedia 1.8.2.17](release-1-8-2-17.md) - 깊은 파일 경로 검사로 터미널이 멈추는 문제 수정.
* [Acedia 1.8.2.16](release-1-8-2-16.md) - 채팅의 세션 간 전달 메시지 카드.
* [Acedia 1.8.2.15](release-1-8-2-15.md) - 카드 배치에 따라 마주 보는 면을 고르는 프로젝트 보드 연결점.
* [Acedia 1.8.2.14](release-1-8-2-14.md) - 대화·문서·사용량 중심의 공통 화면.
* [Acedia 1.8.2.13](release-1-8-2-13.md) - 저장된 세션 이름이 UUID나 이전 별칭으로 덮어써지는 문제 수정.
* [Acedia 1.8.2.12](release-1-8-2-12.md) - 원본 기준 보드 카드, 노드 우회 연결선과 Remote 부모·자식 동기화 수정.
* [Acedia 1.8.2.11](release-1-8-2-11.md) - Codex·Claude 자동 하위 실행, 영속 첫 지시 전달과 테스트 품질 보강.
* [Acedia 1.8.2.10](release-1-8-2-10.md) - 프로젝트 보드 확인 목록·개별 결과 보존, 연보라색 Claude 백그라운드 대기 표시와 개인용·조직 사전허가 라이선스.
* [Acedia 1.8.2.09](release-1-8-2-09.md) - 프로젝트 보드 창 정리 중 `Object has been destroyed` 오류 수정.
* [Acedia 1.8.2.08](release-1-8-2-08.md) - 내장 브라우저의 페이지 수집·자산 캡처 MCP/API.
* [Acedia 1.8.2.07](release-1-8-2-07.md) - 추가 크레딧을 쓸 수 있는 Codex 계정의 라우팅 허용.
* [Acedia 1.8.2.06](release-1-8-2-06.md) - 전용 새 창으로 여는 프로젝트 보드.
* [Acedia 1.8.2.05](release-1-8-2-05.md) - 수동 Codex 계정 선택을 재시작에도 적용하고 취소 시 기존 세션 유지.
* [Acedia 1.8.2.04](release-1-8-2-04.md) - 새 세션 준비 상태 API, 첫 메시지 전 입력 준비 대기 및 시작 결과 구분.
* [Acedia 1.8.2.03](release-1-8-2-03.md) - Remote/Dashboard MD·HTML 첨부, 원본 바이트 보존 및 세션 파일 전달.
* [Acedia 1.8.2.02](release-1-8-2-02.md) - NSIS 설치 파일 오류 복구와 내부 CRC·압축 파일·실제 시작 검증.
* [Acedia 1.8.2.01](release-1-8-2-01.md) - Remote 대화 로딩, 소유자 검증, 세션 트리, 세로 영상 컨트롤 및 Claude 계정 한도 개선.
* [Acedia 1.8.2.00](release-1-8-2-00.md) - Windows 로그인 자동 실행·Remote 자동 활성화; 안정 EXE 게시·공개 다운로드 검증 완료.
* [Acedia 1.8.1.99](release-1-8-1-99.md) - 전용 폴더 Trust와 첫 대화 전 메시지 전달; 안정 EXE 게시·공개 다운로드 검증 완료.
* [Acedia 1.8.1.98](release-1-8-1-98.md) - 우측 Office 활성 세션과 필요한 부모만 표시; 안정 EXE 게시·공개 다운로드 검증 완료.
* [Acedia 1.8.1.97](release-1-8-1-97.md) - 공유 사무실·부서 이동·키보드 접근과 신규 Dangerous 기본 ON; 안정 EXE 게시·공개 다운로드 검증 완료.
* [Acedia 1.8.1.96](release-1-8-1-96.md) - UTF-8 세션 수신함·한글 전달, 조직도 API, 자식 작업 폴더, 휴면 자식 표시 선택과 Pixel Office; 안정 EXE 게시·공개 다운로드 검증 완료.
* [Acedia 1.8.1.95](release-1-8-1-95.md) - 자식 세션 문서의 상대경로 링크 수정.
* [Acedia 1.8.1.94](release-1-8-1-94.md) - Codex 라우팅 연결 준비 중 쌓인 요청 대기열 정리.
* [Acedia 1.8.1.93](release-1-8-1-93.md) - 휴대폰·폴드·패드의 채팅 전용 Remote 화면.
* [Acedia 1.8.1.92](release-1-8-1-92.md) - Electron 43.8.3 갱신과 의존성 보안 수정.
* [Acedia 1.8.1.91](release-1-8-1-91.md) - 프로젝트별 Codex 폴더 신뢰 자동 확인과 하위 작업의 시작 승인 대기·전달 개선; 안정 EXE 게시·공개 다운로드 검증 완료.
* [Acedia 1.8.1.90](release-1-8-1-90.md) - 세션별 개인 메모, Active 부모 아래 Sleeping 자식 표시와 채팅 첫 요청 보존; 안정 EXE 게시·공개 다운로드 검증 완료.
* [Acedia 1.8.1.89](release-1-8-1-89.md) - 창 활성화 없는 기존 세션 시작 API·MCP, 현재 부모 기준 사이드바 트리와 hook 없는 재개 세션의 작업 전달 보완.
* [Acedia 1.8.1.88](release-1-8-1-88.md) - 기존 비활성 세션의 프로젝트 소속·작업 경로 변경 API·MCP와 EXE 배포 검증 기록.
* [Acedia 1.8.1.87](release-1-8-1-87.md) - 기존·OFFLINE 세션 Dangerous 설정의 공개 로컬 API·MCP와 EXE 배포 검증 기록.
* [Acedia 1.8.1.86](release-1-8-1-86.md) - 이미지 우클릭 복사·Ctrl 클릭 파일 위치와 한 줄의 여러 링크 수정 및 EXE 배포 검증 기록.
* [Acedia 1.8.1.85](release-1-8-1-85.md) - 로컬 Codex 작업 분담·모델 정책·작업 흐름·사이드바 하위 세션과 Nogari 설정 수정의 EXE 배포 기록.
* [Acedia 1.8.1.84](release-1-8-1-84.md) - Codex 0.163에서 계정 라우팅 세션을 재개할 때 작업 폴더 누락으로 종료되는 문제 수정.
* [Acedia 1.8.1.83](release-1-8-1-83.md) - Qwen 채팅 지원, Claude 질문 답변, Remote ZIP 다운로드와 동영상 링크 수정.
* [Acedia 1.8.1.82](release-1-8-1-82.md) - Qwen 터미널 갱신 안정화, Claude 공통 자동 감지, 채팅 단계별 로딩·전송과 사이드바 개선.
* [Acedia 1.8.1.81 source changes](release-1-8-1-81.md) - Remote 터미널 마지막 줄 잘림과 이전 Luna 모델 표시 수정; 소스 검증 완료, 설치 파일 빌드·공개 배포 전.
* [Acedia 1.8.1.80 EXE release](release-1-8-1-80.md) - 앱 시작 시 업데이트 안내, 줄바꿈된 영상 링크와 내장 Git 설정 검사 보강; 안정 EXE 게시와 공개 다운로드 검증 완료.
* [Acedia 1.8.1.79 EXE release](release-1-8-1-79.md) - Remote 웹 기능, 완료 상태 수정과 문서·HTML 작업자 분배 제거; 안정 EXE 게시와 공개 다운로드 검증 완료.
* [Acedia 1.8.1.78 EXE release](release-1-8-1-78.md) - Preserve terminal model/effort changes with inline Fast and prevent stale routed settings from overwriting the latest selection; stable EXE published and public download verified.
* [Acedia 1.8.1.77 EXE release](release-1-8-1-77.md) - Configurable default models, effort and Codex Fast; sidebar hover actions, closed-console EPIPE protection, and the chat/transport refactor; stable EXE published and public download verified.
* [Acedia 1.8.1.75 EXE release](release-1-8-1-75.md) - Remember new-session agent and Dangerous mode, stabilize host PTY chat submission and preserve image-rich Codex history through bounded asynchronous HTTP decoding and fragmented WebSocket transport; stable EXE published and public download verified.
* [Acedia 1.8.1.74 EXE release](release-1-8-1-74.md) - Remember per-session model, effort and Fast settings; sidebar close and path search, a fixed Chat queue, and automatic routed quota updates with five-minute fallback polling; stable EXE published and public download verified.
* [Acedia 1.8.1.73 EXE release](release-1-8-1-73.md) - Persistent, visible unread completion, Windows notification and taskbar fixes, and Tab-selectable Chat steering or completion reservations; stable EXE published and public download verified.
* [Acedia 1.8.1.72 EXE release](release-1-8-1-72.md) - Color-coded split screens and matching session badges, dedicated Codex/Claude logos, and Codex questions during work; stable EXE published and public download verified.
* [Acedia 1.8.1.71 local build](release-1-8-1-71.md) - Async-question fix verified and built locally, then included in 1.8.1.72 before publication.
* [Acedia 1.8.1.70 EXE release](release-1-8-1-70.md) - Background browser creation by default, explicit display requests, preserved workspace/input focus and one Chat Working indicator; public EXE delivery verified.
* [Acedia 1.8.1.69 EXE release](release-1-8-1-69.md) - Changed-file summaries and diffs, faster Chat, reliable current-model lookup and one model/effort button; public EXE delivery verified.
* [Acedia 1.8.1.68 EXE release](release-1-8-1-68.md) - Chat model/effort controls, fitted image frames, response-specific files and searchable file dialogs; public EXE delivery verified.
* [Acedia 1.8.1.67 EXE release](release-1-8-1-67.md) - Centered Quick Search and inline sidebar project/session search, with saved folds, draft/scroll preservation and IME support; public EXE delivery verified.
* [Acedia 1.8.1.66 EXE release](release-1-8-1-66.md) - Readable chat roles, response quotation, request reuse and artifact previews; retain loaded images across transcript updates; public EXE delivery verified.
* [Acedia 1.8.1.65 EXE release](release-1-8-1-65.md) - Fold project conversations inline with saved expansion and compact session selection; send ZIP attachments from Remote and Dashboard; public EXE delivery verified.
* [Acedia 1.8.1.64 EXE release](release-1-8-1-64.md) - Correct Chat file links, inline image previews and visible work progress; repair Windows usage-client regression timing and verify public EXE delivery.
* [Acedia 1.8.1.63 EXE release](release-1-8-1-63.md) - Modern sidebar and conversation layout, shared Quick Open and notifications, clipboard actions and visible Codex startup questions in Chat.
* [Acedia 1.8.1.62 EXE release](release-1-8-1-62.md) - Stable LAN codes and client IPs, clear routing status, clickable file paths and desktop/Remote image viewing.
* [Acedia 1.8.1.61 EXE release](release-1-8-1-61.md) - Additional private Dashboard networks and saved-configuration guards for Remote and tunnels.
* [Acedia 1.8.1.60 EXE release](release-1-8-1-60.md) - Screen ungrouping, browser themes, Claude authentication prompts and generated project configuration management.
* [Acedia 1.8.1.59 EXE release](release-1-8-1-59.md) - Preserve Codex cache affinity and streamed usage, show active project folder hierarchy, and record publication plus live ToonShader and account-switch cache measurements.
* [Acedia 1.8.1.57 EXE release](release-1-8-1-57.md) - Automatically open local page links through Hosting and reliably clear Remote Codex conversations.
* [Acedia 1.8.1.56 EXE release](release-1-8-1-56.md) - Deliver tasks between live Codex sessions through MCP with verified receipt/start stages and persistent duplicate prevention.
* [Acedia 1.8.1.55 EXE release](release-1-8-1-55.md) - Retry Codex capacity failures with the same model and conversation; show countdown, cancellation and final failure alerts.
* [Acedia 1.8.1.54 EXE release](release-1-8-1-54.md) - Send Codex async question alerts to the phone while work continues, with call deduplication and existing notification preferences.
* [Acedia 1.8.1.53 EXE release](release-1-8-1-53.md) - Project parents and folder references on a movable board; Codex async questions in desktop and Remote chat.
* [Acedia 1.8.1.52 EXE release](release-1-8-1-52.md) - Session token usage and API baseline costs with exact conversation ownership, parent/child totals and CSV export.
* [Acedia 1.8.1.51 EXE release](release-1-8-1-51.md) - Organize real parent/child sessions with setting inheritance, independent conversations and persisted creation provenance.
* [Acedia 1.8.1.50 EXE release](release-1-8-1-50.md) - Restore Git changes with bundled Git, scoped ownership/long-path settings and persistent retry; improve large Remote HTML previews.
* [Acedia 1.8.1.49 EXE release](release-1-8-1-49.md) - Open file URLs from terminal output through the local file resolver and preserve the complete link target across wrapped lines.
* [Acedia 1.8.1.48 EXE release](release-1-8-1-48.md) - Preserve native tools for distributed Codex accounts and create projects and sessions through the managed MCP connection.
* [Acedia 1.8.1.46 EXE release](release-1-8-1-46.md) - Cyan question status and Chat answers, per-session alerts, local-network Dashboard access, and consistent Codex account quotas.
* [Acedia 1.8.1.45 EXE release](release-1-8-1-45.md) - Open Dashboard usage from stored totals and collect large transcript histories in bounded background batches, prioritizing active sessions.
* [Acedia 1.8.1.44 EXE release](release-1-8-1-44.md) - Recover automatically assigned sessions after account exclusion, refresh token usage and improve embedded verification-page compatibility.
* [Acedia 1.8.1.43 EXE release](release-1-8-1-43.md) - Published highlighted terminal path boundaries; native clicks and public updater/assets verified.
* [Acedia 1.8.1.42 EXE release](release-1-8-1-42.md) - Open a local session's project folder from the tab context menu; release verification and publication record.
* [Acedia 1.8.1.41 EXE release](release-1-8-1-41.md) - Published compact project/session dialogs with expandable settings, persistent footer and keyboard support; public updater and all asset hashes verified.
* [Acedia 1.8.1.40 candidate](release-1-8-1-40.md) - Unpublished candidate and CI runner findings before the 1.8.1.41 release.
* [Acedia 1.8.1.39 notification changes](release-1-8-1-39.md) - Published EXE and signed APK with Acedia branding, quiet connection status and expandable final-answer previews; updated-phone verification pending.
* [Acedia 1.8.1.38 EXE release](release-1-8-1-38.md) - Resume queued messages after activation, align Remote session filters, refresh all account limits and clarify completion/token accounting.
* [Acedia 1.8.1.37 EXE release](release-1-8-1-37.md) - Separate blue Sleeping sessions from Active with saved sidebar filters, counts and search.
* [Acedia 1.8.1.36 EXE release](release-1-8-1-36.md) - Widen the desktop new-session dialog with two columns and persistent header and action buttons.
* [Acedia 1.8.1.35 EXE release](release-1-8-1-35.md) - Download original Markdown/HTML/JSON, images and videos from Remote previews, Documents headers and document actions.
* [Acedia 1.8.1.34 EXE release](release-1-8-1-34.md) - Change Codex/Claude session model and effort from Remote; keep waiting questions visible in desktop and Remote chat.
* [Acedia 1.8.1.33 EXE release](release-1-8-1-33.md) - Configure automatic or manual Codex session account selection, with automatic distribution as the default.
* [Acedia 1.8.1.32 EXE release](release-1-8-1-32.md) - Restore live Remote conversations and queued messages, and improve session and document controls.
* [Acedia 1.8.1.29 EXE release](release-1-8-1-29.md) - Keep Remote session navigation open and name routed requests by project/session; show actual session account assignments and clarify stale quota readings.
* [Acedia 1.8.1.28 EXE and Android release](release-1-8-1-28.md) - Prevent accidental Remote page zoom while retaining touch scrolling.
* [Acedia 1.8.1.27 EXE release](release-1-8-1-27.md) - Remote full paths, account routing and login, and session server opening.
* [Acedia 1.8.1.26 EXE release](release-1-8-1-26.md) - Dashboard return flow and three-column account cards.
* [Acedia 1.8.1.25 EXE release](release-1-8-1-25.md) - Browser OAuth and device-code login for dedicated routing accounts.
* [Acedia 1.8.1.24 EXE release](release-1-8-1-24.md) - Multiple status-bar accounts with persistent checkbox selections.
* [Acedia 1.8.1.23 EXE release](release-1-8-1-23.md) - Independent worker model and reasoning selection; full model dropdown and custom IDs.
* [Acedia 1.8.1.22 EXE release](release-1-8-1-22.md) - Dashboard account routing, Remote Hosting and video playback; published on GitHub.
* [Acedia 1.8.1.21 source changes](release-1-8-1-21.md) - Remote MP4/WebM playback and Documents video entries; publication pending.
* [Acedia 1.8.1.20 source changes](release-1-8-1-20.md) - Remote Hosting for local HTML sites; EXE publication pending.
* [Acedia 1.8.1.19 EXE release](release-1-8-1-19.md) - Reload local HTML and relative assets when reopening an existing document tab.
* [Acedia 1.8.1.18 EXE release](release-1-8-1-18.md) - Wrapped terminal file links and external provider connection settings.
* [Acedia 1.8.1.17 EXE release](release-1-8-1-17.md) - Enter sends, Ctrl+Enter inserts a newline; includes the 1.8.1.16 source changes.
* [Acedia 1.8.1.16 source changes](release-1-8-1-16.md) - Browser extensions, browser skill and right-side display, deletion focus and Antigravity startup fixes. EXE publication pending.
* [Acedia 1.8.1.15](release-1-8-1-15.md) - Exact Antigravity conversation recovery per session.
* [Acedia 1.8.1.14](release-1-8-1-14.md) - Antigravity quota collection and Gemini five-hour/weekly status-bar display.
* [Acedia 1.8.1.13](release-1-8-1-13.md) - Gemini CLI removal and Antigravity CLI retention.
* [Acedia 1.8.1.12](release-1-8-1-12.md) - Google CLI terminal integration and Dashboard/Remote chat scroll preservation.
* [Acedia 1.8.1.11](release-1-8-1-11.md) - Release terminal colors and child Git repository selection.
* [Acedia 1.8.1.8](release-1-8-1-8.md) - 작업자 로그, 계정 자동 전환과 기록 묶음.
* [Acedia 1.8.1.7](release-1-8-1-7.md) - Codex central collection, session path search and workspace fixes.
* [Acedia 1.8.1.5 release](release-1-8-1-5-2026-09-12.md) - Default account selection, live quotas, large HTML previews and startup reliability.
* [Acedia 1.8.1.3 hotfix](release-1-8-1-3-2026-09-12.md) - Install the managed Codex browser MCP transport in each selected account home.
* [Acedia 1.8.1.2 hotfix](release-1-8-1-2-2026-09-12.md) - Scope the managed Codex browser MCP to Acedia-launched sessions.
* [Acedia 1.8.1.0 release](release-1-8-1-0-2026-09-12.md) - Account management, work handoff, quota selection, split browsers and release verification.

### Microsoft Store

* [Acedia 1.8.2.0 Store API 배포](store-release-1-8-2-0-2026-09-09.md) - Build and WACK passed; API submission reached Certification, automatic publication configured.
* [Acedia 1.8.1.0 Store 테스트 배포](store-release-1-8-1-0-2026-09-08.md) - Settings/language MSIX submitted through Partner Center UI; Submission 5 published, Store installation verification pending.
