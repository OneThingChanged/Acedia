---
type: Integration
title: Acedia 프로젝트·세션 MCP
description: 기존 MCP 연결에서 프로젝트·세션과 조직도를 관리하고, UTF-8 전용 수신함·한글 메시지·답장·읽음 확인과 Codex 작업 전달을 지원한다.
status: stable
last_updated: 2026-12-31
sources:
  - resource: ../app/electron/services/workspace-management.mjs
  - resource: ../app/electron/services/workspace-management.test.mjs
  - resource: ../app/electron/services/session-launch-settings.mjs
  - resource: ../app/electron/services/session-start.mjs
  - resource: ../app/electron/services/session-start.test.mjs
  - resource: ../app/electron/services/session-routing.mjs
  - resource: ../app/electron/services/session-routing.test.mjs
  - resource: ../app/scripts/fixtures/session-routing-workspace.mjs
  - resource: ../app/electron/services/session-launch-settings.test.mjs
  - resource: ../app/electron/services/session-relocation.mjs
  - resource: ../app/electron/services/session-registry.mjs
  - resource: ../app/electron/services/session-registry.test.mjs
  - resource: ../app/src/lib/sessionOrganization.ts
  - resource: ../app/src/lib/sessionOrganization.test.ts
  - resource: ../app/src/lib/sessionRelocation.ts
  - resource: ../app/electron/services/browser-mcp-server.mjs
  - resource: ../app/electron/services/hook-service.mjs
  - resource: ../app/electron/services/remote-session-create-broker.mjs
  - resource: ../app/src/App.tsx
  - resource: ../app/scripts/electron-workspace-mcp-smoke.mjs
  - resource: ../app/electron/services/session-delivery.mjs
  - resource: ../app/electron/services/session-delivery.test.mjs
  - resource: ../app/electron/services/hook-endpoint.test.mjs
  - resource: ../app/electron/services/acedia-skills/acedia-workspace/references/messages.md
  - resource: ../app/electron/services/session-messages.mjs
  - resource: ../app/electron/services/session-messages.test.mjs
  - resource: ../app/electron/services/session-message-archive.mjs
  - resource: ../app/electron/services/session-message-archive.test.mjs
  - resource: ../app/electron/services/pty-submit.mjs
  - resource: ../app/src/components/SessionDeliveryNotice.tsx
  - resource: ../app/scripts/codex-session-delivery-smoke.mjs
---

# Acedia 프로젝트·세션 MCP

소스 1.8.1.48부터 제공한다. Acedia에서 실행한 CLI의 기존 `multiagent_browser`
MCP 연결에 아래 도구가 함께 등록된다. 별도 MCP 서버 설정 없이 업데이트 후 세션을
다시 시작하면 도구 목록에 나타난다. 원격 웹 기능을 켜지 않아도 로컬 MCP는 동작한다.

[Standard EXE 1.8.2.17](release-1-8-2-17.md)에 [내장 스킬 자동 설치와 연결 진단](acedia-skills.md)을 포함했다.
별도 플러그인 없이 Codex·Claude 계정 홈에 사용 절차를 설치하고 `acedia_connection`으로
실제 호스트 버전·지원 API·스킬 상태를 조회한다. 호스트 업데이트 후 기존 CLI를 다시 시작해 목록을 갱신한다.

## 읽기 전용 연결·응답 지연 확인

같은 실행 프로필의 `shared-v1/local/hook-info.json`에서 현재 loopback 포트와 인증 쌍을
읽고, Bearer 인증으로 `GET /integration/v1/health`와 `GET /integration/v1/sessions`를
조회할 수 있다. 포트나 인증값을 문서·대화에 복사하거나 이전 실행의 포트를 고정하지 않는다.
health는 호스트 PID를, sessions는 앱 버전·PID와 세션 상태를 반환한다. 이 GET은 세션을
시작·선택하거나 창을 활성화하지 않는다. 브라우저 Origin 요청은 거부한다.
2026-11-07 현재 실행 앱에서 두 경로의 인증된 HTTP 200을 확인했다.
상태 조회의 왕복 시간은 OS 스케줄링·IPC·다른 요청을 포함하므로 함수별 CPU 프로파일로
해석하지 않는다. [성능 확인과 재현 범위](workspace-interactions.md#runtime-performance-2026-11-07-source)를 따른다.

## 프로젝트·세션 도구

### 읽기 쉬운 인계문 (1.8.2.18)

보내는 세션은 첫 문장에서 중간 보고와 최종 인계를 구분하고 결론을 적는다.
긴 보고는 결론·완료한 일·남은 일·발견한 문제·근거로 나누며, 문장 띄어쓰기와
Markdown 목록·빈 줄을 사용한다. 경로·실행 ID·해시·로그 위치는 근거에 모으고
검사 완료를 전체 업무 완료로 확대하지 않는다. 이 지침은 내장 스킬과 전송 도구
설명에 포함된다. 과거 저장 원문은 재작성하지 않는다.

데스크톱·Remote·Dashboard의 메시지 카드는 단일 개행도 보존한다. 기존 표·코드·
링크와 일반 대화의 Markdown 문단 규칙은 유지하며 원문 복사·수신함 내용은 같다.

### 직접 전달 요약과 과거 기록 구분 (1.8.2.22)

새 직접 전달은 첫 내용 줄을 공백 정리한 최대 200자의 요약으로 저장한다. 전체 원문
필드를 추가하지 않으며 기존 전달 해시·요청 키·수신·착수 판정은 유지한다. 메시지함
참조 알림의 내부 문구는 직접 전달 요약으로 저장하지 않는다.

요약을 저장하지 않았던 과거 기록은 추정한 본문을 채우지 않는다. 업무 전달 표와
오른쪽 목록에 발신자·시각·짧은 전달 번호를 표시해 서로 다른 기록을 구분한다.
요약이 있는 기록도 전달 번호로 구분할 수 있으며 선택 상세에는 정확한 전달 번호,
요청 요약과 원문 보관 여부를 별도로 표시한다. 이 표시는 기록을 합치거나 재전송,
읽음·착수·확인 처리하지 않는다.

### 세션 현황 표 조회 (1.8.2.18)

`acedia_board({})`는 데스크톱 세션 표와 같은 프로젝트·세션 상태, 부모 관계,
미확인 결과와 최근 전달 단계의 제한된 스냅샷을 반환한다. `revision`을 다시
주면 동일한 스냅샷에서 `unchanged`를 반환한다. `transferId`를 지정한 별도
호출은 해당 스냅샷에 남아 있는 원문 한 건을 반환한다. 스냅샷에는 전체
원문을 포함하지 않는다. 직접 전달처럼 원문을 보관하지 않는 방식은
`message: null`이다. `revision`과 `transferId`를 함께 지정할 수 없다.

공식 HTTP 경로는 `POST /integration/v1/workspace/board`이며 본문은 위 도구와
동일하다. 기존 Bearer·본인 `x-acedia-agent-id` 인증과 실행 중인 호출자 검증을
사용하며 브라우저 Origin을 거부한다. 원문 조회는 받는 세션을 가장하지 않고
데스크톱 보드의 명시적 상세 조회와 같은 경로로 읽는다. 원문 읽음 영수증,
응답 착수, 결과 확인, 세션 실행·중지·선택 상태를 변경하지 않는다.

격리 호스트의 인증된 HTTP와 실제 stdio MCP에서 조회·revision·원문·오류 및
비인증/Origin/비활성 호출자 거부를 확인했다. 1.8.2.18 EXE 패키지의 인증된
HTTP에서도 검증했다. 기존 설치본은 업데이트하고 CLI를 다시 시작해야 새
도구를 검색한다. [배포·검증 기록](release-1-8-2-18.md)을 따른다.

1.8.2.19에서는 해당 스냅샷의 리더 세션에 선택적 `delegatedWait`
(`count`, `childIds`, `observedAt`)를 제공한다. 현재 작업 시도의 시작 증거 또는
자식에게 전달한 최신 지시의 착수·원문 읽음과 진행 상태로 표시하며, 단순한
부모 관계로 대기를 추정하지 않는다. 원문 읽음·결과 확인·작업 완료 상태는
변경하지 않는다. 고정 EXE 패키지의 인증된 작업 대기·보드 HTTP 조회에서도
확인했다. [리더 대기 표시와 검증 범위](project-board.md#leader-waiting-for-child-work-18219),
[배포 기록](release-1-8-2-19.md)을 따른다.

| 도구 | 기능 |
| --- | --- |
| `acedia_connection` | 읽기 전용 연결 진단. 실제 호스트 버전·호출 세션·지원 API·스킬 상태·bridge 도구 목록 차이 조회 |
| `acedia_dashboard` | 로컬 Dashboard 상태 조회·시작·종료. `action: status/start/stop`, 등록된 활성 로컬 세션 전용. [Dashboard 제어 계약](local-dashboard.md#세션-mcp에서-로컬-dashboard-제어) |
| `acedia_projects` | 프로젝트·세션 ID, 폴더, 터미널 실행 상태, 사용 가능한 AI 도구 조회 |
| `acedia_sessions_list` | 프로젝트·직계 부모·도구·실행 상태·이름으로 세션을 좁혀 페이지 단위로 조회 |
| `acedia_project_create` | 기존 절대 경로 폴더를 등록하고 첫 세션 생성. 같은 폴더는 기존 프로젝트 반환 |
| `acedia_session_create` | 부모·작업 폴더를 지정한 추가 세션 생성. `start: false`로 실행 없이 등록 가능 |
| `acedia_session_start` | 기존 비활성 로컬 세션을 화면·창 활성화 없이 백그라운드에서 시작. 실행 중이면 유지 |
| `acedia_session_status` | Acedia 세션 ID로 첫 대화 전에도 CLI 준비·Trust·질문·작업 상태 조회. `waitMs`로 신규 세션 준비를 최대 10초 대기 |
| `acedia_session_stop` | 기존 로컬 세션 프로세스를 종료하고 대기로 저장. 대화·설정·화면 배치 유지 |
| `acedia_session_restart` | 사용자가 승인한 유휴 로컬 Codex·Claude 세션을 같은 대화로 백그라운드에서 재시작 |
| `acedia_session_delete` | 정확히 지정한 비활성 로컬 세션의 Acedia 등록을 영구 삭제. 자식 세션, CLI 원본 대화, 프로젝트 파일 보존 |
| `acedia_sessions_organize` | 기존 세션들의 이름 변경과 부모 지정·변경·해제를 한 번에 저장. 실행·비활성 모두 지원 |
| `acedia_session_settings` | 기존 세션의 Dangerous 조회·저장. OFFLINE 대상 지원, 다음 실행부터 반영 |
| `acedia_session_routing` | 기존 로컬 Codex의 계정 목록·지정 계정·실제 실행 계정 조회, 다음 실행의 라우팅 계정 지정·자동 배정 복귀 |
| `acedia_sessions_relocate` | 앱 실행 중 기존 OFFLINE 세션들의 소속 프로젝트·작업 폴더를 묶어 변경 |
| `acedia_session_send` | 다른 실행 중인 로컬 Codex 세션에 승인된 작업 전달 및 수신·작업 시작 확인 |
| `acedia_session_delivery` | 같은 호출 세션이 보낸 요청의 상태 조회. 입력·재전송 없음 |
| `acedia_session_message_send` | UTF-8 원문을 전용 수신함에 저장하고 터미널에 발신 세션과 원문 조회 안내를 표시. Base64·파일 입력과 답장 지원 |
| `acedia_session_message_receive` | 현재 세션의 수신함·발신함 조회와 원문 읽음 확인. 메시지 ID로 직접 읽기 가능 |
| `acedia_task_plan` | A의 계획 검증·저장 후 전용 로컬 Codex 작업 세션 자동 배정 |
| `acedia_task_list` / `acedia_task_get` | 실행 목록 페이지와 작업·시도·대화·턴·질문·검증 결과 조회 |
| `acedia_task_wait` | revision이 바뀌거나 최대 10초가 될 때까지 비동기 대기. 터미널 입력 없음 |
| `acedia_task_result` | 현재 담당 하위 세션이 정확한 시도·대화·턴의 구조화된 결과 제출 |
| `acedia_task_control` | A의 실행 정지·재개·취소, 결과 검토, 제한된 재시도, 상태 대조와 최종 요약 |

`acedia_task_*`는 2026-10-19 배포 전 소스에 추가됐다. 기존 조직도·생성 broker·전달 기록·모델 서비스를 사용한다. 일반 `session_create`의 실행 중 메모리 키와 달리 계획 키와 각 시도의 생성 ID·전달 키는 `task-orchestration.json`에 저장된다. 앱 재시작 후 미확인 작업을 자동으로 다시 생성·전송하지 않는다.

작업 계획은 `requestKey`, `title`, `request`, `tasks`와 선택적인 `concurrency`(기본 2, 1~4)를 받는다. 각 작업은 `id`, `title`, `goal`, `acceptance`, `dependsOn`, `writeScopes`를 지정한다. `writeScopes: []`는 읽기 전용이며 프로젝트의 실제 실행 폴더를 기준으로 경로를 검증한다. 난도·위험·문맥·도구 요구의 `assessment`에 따라 설정된 세 등급의 모델을 고르고 사용자 `modelOverride`를 우선한다. 호스트는 순환·외부 의존 관계와 추가 위임을 거부한다.

하위 결과는 `runId`, `taskId`, `attemptId`, `conversationId`, `turnId`, `result`에 연결한다. 결과에는 `summary`, `changedFiles`, `checks[{command, passed, output}]`와 선택적인 `artifacts`, `issues`가 들어간다. 실제 모델·턴을 확인하고 저장한 뒤 A의 `review`를 기다린다. 제출한 worker의 턴이 아직 진행 중이면 검토 완료를 거부해 파일 충돌 잠금을 유지한다. 필수 작업이 모두 완료돼야 `finish(summary)`가 성공한다. 질문·승인 답변은 사용자 화면 전용이다.

전용 세션의 첫 대화 ID가 아직 없을 때의 내부 전달 경로는 새 세션·빈 입력창·실제 모델을 확인하고, 정확한 전달 해시와 새 턴 증거로만 대화 ID를 연결한다. 일반 `acedia_session_send`의 필수 대화 ID·초안/질문/작업 중 거부 규칙은 유지된다. 자세한 예외와 검사 결과는 [구현 기록](task-orchestration-handoff-2026-10-19.md)을 참고한다.

데스크톱·Remote의 `get(view: "board")`는 카드별 digest인 `taskVersions`를 받아 변경된 카드만 반환한다. `detailTaskId`와 `detailVersion`으로 선택한 작업의 상세만 지연 조회하며 다른 작업의 긴 검사 출력은 보드 갱신에 포함하지 않는다. MCP의 일반 `get`은 A의 결과 검토에 필요한 구조화된 실행 정보를 반환한다. 두 경로 모두 전체 대화와 이미지를 복제하지 않는다.

조회·생성 도구는 1.8.1.48부터 제공한다. 전달 도구는 1.8.1.56부터 제공하며,
이 버전의 EXE 업데이트 후 호출하는 CLI를 다시 시작해야 도구 목록에 나타난다.

예를 들어 `acedia_project_create`에 아래 인수를 전달한다. 폴더는 Acedia가 실행되는
PC에 이미 있어야 하며, 폴더 자체를 새로 만들지는 않는다.

```json
{"folder":"G:\\AI\\03_Development\\Tools\\PixelDev","name":"PixelDev","aiToolId":"codex"}
```

추가 세션은 반환된 `projectId`와 새 `requestKey`를 사용한다. 같은 요청을 재시도할
때는 같은 키를 유지한다. 실행 중인 앱은 최근 200개의 생성 결과를 기억하며,
확인 응답이 시간 초과된 요청도 같은 키로 다시 생성하지 않는다. 그 경우 목록을 조회해
실제 저장 상태를 확인한다. 앱 재시작을 넘는 영구 멱등 키는 제공하지 않는다.

```json
{"projectId":"반환된 ID","name":"이미지 작업","aiToolId":"codex","requestKey":"pixeldev-images-1"}
```

인증된 loopback 통합 API만 사용하며 브라우저 Origin과 실행 종료된 호출 세션을 거부한다.
기존 coordinator 창의 프로젝트·세션 생성, 창 소유권, 기본 실행 설정을 재사용한다.
생성 도구에는 별도 Dangerous 인수가 없으며 아래 신규 세션 정책을 사용한다. 기존 세션의 변경은 아래 설정 도구를 사용한다. 생성 도구는 프롬프트를 보내지 않으며 작업 전달은 아래
별도 도구를 사용한다.

### 신규 세션 Dangerous 기본값 (1.8.1.97)

설정이 없는 지원 도구(Codex·Claude·Qwen·Antigravity)의 신규 세션은 Dangerous가 기본 ON이다.
일반 생성 창, 프로젝트 첫 세션, 위 MCP·loopback workspace API와 작업 분담 전용 Codex 생성은
coordinator의 같은 새 세션 정책을 사용한다. Cline·Shell 등 미지원 도구는 OFF다.

설정의 명시적 ON/OFF가 마지막 생성 선택보다 우선한다. `remember`는 도구별 마지막 성공한
생성 선택을 사용하며, 선택 기록이 없으면 기존 설정의 boolean 값을 사용한다. 모드 없이 저장된
이전 boolean 설정도 `remember`로 유지한다. 생성 창에서 직접 바꾼 체크박스는 해당 세션에
우선 적용하며 설정의 고정 ON/OFF를 덮어쓰지 않는다.

기존 저장 세션의 권한, 실행 중인 CLI와 사용자 프로필은 자동 변경하지 않는다. 부모의 권한도
복사하지 않는다. 이 기본 정책 변경은 승인·질문에 답을 보내거나 대기 중인 승인을 처리하지 않는다.
원격 대시보드 `/api/session/create`도 권한 필드가 생략되면 coordinator의 기본값을 사용한다.
명시적 boolean은 보존하고 잘못된 자료형은 거부한다. 원격 생성 창은 브라우저의 기억값이
없으면 ON이며, 브라우저별 명시적 OFF 선택과 체크 해제를 유지한다.

검증은 `output/dangerous-defaults/`에 기록한다. `electron:new-session-smoke`는 실제 생성 창의
기본 ON·체크 해제·고정 ON/OFF·remember와 재로딩을 확인한다.
`node app/scripts/electron-workspace-mcp-smoke.mjs --dangerous-defaults`는 숨김 실제 main/App과
임시 프로필·모의 CLI에서 프로젝트 첫 세션·추가 API 세션·작업 세션 factory payload의
저장값과 실제 실행 인수를 확인한다. 작업 payload는 fixture가 직접 전달하며, 전체 작업 실행·모델
검증·결과 회수의 실서비스 검사를 대체하지 않는다. 기존 OFF 세션·CLI·포커스 보존도 검사한다.

## Claude 세션의 수신 대기와 재시작 확인 (1.8.2.126)

수신 세션의 `acedia_inbox_list`는 상단 수신 대기열과 같은 전체 건수
(`sessionQueue.count`)와 그중 보류된 건수(`sessionQueue.held`)를 제공한다.
`total`과 `groups`에는 현재 대화에서 일괄로 읽을 수 있는 건만 들어간다.
예를 들어 전달을 시도 중인 건은 전체 수에 포함돼도 목록에는 없을 수 있다.
조회만으로 읽음 상태는 바뀌지 않는다. `acedia_session_queue_list`는 발신함 기준이다.

Claude의 모델·사용량·도구 내역이 여러 줄로 늘어나면 입력 모드 안내가 다섯째 줄
이하에 표시될 수 있다. Acedia는 입력창 아래 이어진 상태 표시에서 안내를 찾는다.
작성 중인 글이 있으면 기본 자동 전달은 `composer-draft`로 대기한다. 사용자가
입력을 마치고 세션이 다시 준비되면 기존 요청을 재확인한다.

1. 발신 세션에서 `acedia_session_queue_list`로 아직 대기하는 요청을 확인한다.
   목록에서 빠지면 `acedia_session_message_receive`에 `direction: "outbox"`와
   원래 `messageId`를 넣어 `delivery.status`, `delivery.reason`, `readAt`을 확인한다.
   목록에서 사라진 것만으로 전달이나 삭제 여부를 알 수 없다.
2. 수신 Claude가 재시작할 때 전송 전에 확인하던 대화 ID가 일시적으로 비거나 터미널이
   교체되면 기존 요청을 `conversation-restoring` 또는 `target-offline`으로 대기시킨다.
   기존 대화 ID로 돌아온 뒤 입력 가능 여부를 다시 확인한다. 대화나 도구가 바뀌면
   자동 전달을 중단한다. 대화 ID를 아직 확인한 적이 없는 새 세션의 요청은 다른 실행으로
   옮기지 않는다. 기존 24시간 대기 만료 기준은 유지한다.
3. `acedia_session_status`의 `phase`가 `starting`이나 `blocked`인 로컬 Claude 세션은
   `reason`과 함께 `inputCheck`를 확인한다. `prompt-frame-missing`은 입력창을 찾지 못한 경우,
   `footer-unrecognized`는 하단 상태 표시를 확인하지 못한 경우, `draft`는 작성 중인 입력이
   있는 경우다. `frame-ready`도 입력창 모양만 확인한 상태라서 실제 준비 여부는 `ready`로 판단한다.
   이 진단 필드에는 터미널 원문이 들어가지 않는다.
4. `sent`는 입력 전송, `received`는 수신 확인, `started`는 응답 시작을 뜻한다.
   결과가 `unconfirmed`이면 새 키로 다시 보내지 않는다. 반복 재시작이나 초안 지우기도
   복구 절차에 포함되지 않는다.

## 한글 원문 전송·수신 API (2026-10-27, 1.8.1.96)

한글과 여러 줄의 지시는 `acedia_session_message_send`를 권장한다. 본문을 UTF-8로
호스트의 `session-messages-v1.json`에 저장한다. 터미널 알림은 발신자, 메시지 ID,
수신 도구 호출 안내를 ASCII 한 줄로 전달한다. 발신자 이름에 한글 등이 포함되면
터미널에서는 세션 ID를 사용하고, 앱과 받은편지함에는 원래 이름을 표시한다.
받는 AI는 `acedia_session_message_receive`로 원문을 읽는다. 1.8.2.48부터는 짧은
본문을 알림 프롬프트에 첨부해 이 호출을 생략한다([완료 훅 전달과 본문 첨부](#완료-훅-전달과-본문-첨부-18248)).
기존 실행 옵션, 대화·모델·effort·Fast, 창 포커스와 입력 초안을 유지하며 자동 재시작하지 않는다.

보내는 세션은 정확한 대상 ID와 중복 방지 키만 지정하면 된다. 실행 중인 로컬 Codex의
현재 대화 ID는 호스트가 조회하며, 특정 대화에 고정하려면 `expectedConversationId`도
지정한다. 기존 직접 전달의 대화 변경·작업 중·초안·질문·승인 대기 검사를 유지한다.

2026-10-30 보완(Standard EXE 1.8.1.99): 첫 대화를 시작하지 않아 대화 ID가 없는 새 로컬 Codex도
같은 메시지 API로 알림을 받을 수 있다. 호스트는 새 PTY인지, 재개한 대화가 아닌지,
이전 채팅 입력·전달이 없는지와 빈 native 입력창을 확인한다. 직접 입력한 초안을 지운
경우도 첫 대화로 간주하지 않는다. 시작 화면에서 사람이 선택한 항목과 폴더 자동 확인은
채팅 입력과 구분하며, 질문·훅·명령 승인을 대신 선택하지 않는다. 실제 알림 본문의 해시,
수신 기록과 새 턴이 일치해야 첫 대화 ID를 연결한다. 관리 중인 작업 분담 세션의 생성
확인·모델 검증 조건도 유지한다. `acedia_session_send`의 기존 대화 ID 필수 계약은 그대로다.

```json
{"sessionId":"받는 세션 ID","message":"전용 폴더의 문서를 읽고 한글 작업 지시를 진행해 주세요.\n결과도 한글로 알려 주세요.","requestKey":"korean-task-1"}
```

메시지 ID 알림을 받은 세션은 다음 인수로 `acedia_session_message_receive`를 호출한다.

```json
{"messageId":"알림에 나온 메시지 ID"}
```

메시지는 원문 `message`, 발신·수신 세션 ID, `sha256`, UTF-8 `bytes`, `readAt`,
알림 전달 상태인 `delivery`를 포함한다. `includeBase64: true`로 조회하면 원문 UTF-8의
Base64도 함께 반환한다. 기본 조회 `{}`는 자신의 안 읽은 메시지를 순서대로 읽는다.
`markRead: false`는 미리보기이며 읽음으로 기록하지 않는다. `unreadOnly: false`는 읽은
메시지도 포함한다. `messageId`로 지정하면 이미 읽은 메시지도 다시 조회할 수 있다.

원문 조회와 읽음 기록은 CLI 입력창이나 알림 수신 확인을 기다리지 않는다. 수신함의
`delivery`는 마지막으로 저장된 알림 상태이며, 발신함 조회는 최신 알림 수신 기록을 확인한다.
Codex 자동 알림은 Acedia가 넣은 알림 문장 전체가 입력창에 표시된 뒤 제출한다.

발신함은 `{"direction":"outbox"}`로 조회한다. 발신자나 수신자에게 속한 메시지만
조회할 수 있고, 다른 세션의 수신함을 대신 조회하는 인수는 제공하지 않는다. 답장은
새 `requestKey`를 사용해 원래 발신자에게 보내고 원래 메시지 ID를 `replyTo`로 지정한다.

```json
{"sessionId":"원래 발신 세션 ID","message":"작업 내용을 확인했습니다.","replyTo":"받은 메시지 ID","requestKey":"korean-task-1-reply","notify":false}
```

1.8.2.69부터 로컬 Codex 부모가 기존 직속 Qwen 자식에 `acedia_session_message_send`로
최대 7,000자의 텍스트를 보낼 수 있다. `startIfOffline: true`는 동일 세션을 시작한다.
`active`는 터미널 실행 여부다. `acedia_session_status`에서 대화 ID와 현재 실행의
시작·완료 훅, 영문 Qwen 입력창, 작업 및 질문 상태가 확인돼야 `ready`가 된다.
초안·승인 대기·작업 중이면 큐에 보존한다. 초안 교체와 직접 전송은 지원하지 않는다.

Qwen의 `bodyDelivery: terminal`은 원문에 메시지 식별자를 붙여 입력한다.
발신함에서 `saved`는 저장, `sentAt`은 입력, `receivedAt`과 `readAt`은 동일한 사용자
기록 확인, `startedAt`은 모델 요청 또는 응답 확인을 뜻한다. `replyMessageId`는
부모 수신함에 저장한 최종 답변의 ID다. 답변의 `replyTo`로 원래 요청을 확인한다.
답변은 작업 성공을 보장하지 않는다. 부모가 꺼져 있으면 수신함에만 저장한다.
중단된 턴과 도구 호출, 추론은 답변으로 보내지 않는다. 대화 기록을 확인할 수 없으면
같은 지시를 다시 입력하지 않는다. 회신 상한은 64 KiB다.

`notify`의 기본값은 `true`이며, 준비된 로컬 Codex·Claude에도 자동 알림을
보낸다. 자동 알림을 사용하지 않을 때는 `notify: false`로 수신함에 저장할 수
있다. 이 경우 자동 CLI 시작이나 터미널 입력은 없으며, 받는 세션이 실행된 뒤 수신
도구로 읽는다. 작업 중 등의 이유로 알림이 거부되더라도 저장된 원문은 수신함에 남는다.

상태는 다음처럼 구분한다.

| 값 | 확인한 내용 |
| --- | --- |
| `saved: true` | UTF-8 원문을 디스크에 저장 |
| `delivery.status: received` | CLI가 알림 입력을 받아들임. 1.8.2.48부터 프롬프트 제출 훅으로 먼저 확인 |
| `delivery.status: started` | 알림을 받은 CLI의 새 턴 시작. 원문 조회와 작업 완료는 별도로 확인 |
| `delivery.status: inbox` | 알림 없이 수신함에 저장 |
| `delivery.status: notification-error` / `unconfirmed` | 알림 처리 실패 또는 불확실. 원문은 보존하며 자동 재전송하지 않음 |
| `readAt` | 원문이 받는 세션에 전달된 시간. 수신 도구로 읽었거나, `readVia: hook`이면 알림 프롬프트에 본문을 첨부 |

같은 `requestKey`는 앱 재시작 후에도 같은 메시지를 반환하며 알림을 다시 보내지 않는다.
본문·대상·답장 연결·알림 옵션이 달라지면 거부한다. 알림 수락 뒤 수신함 상태를 저장하기
전에 앱이 종료됐어도 기존 전달 기록으로 대조한다. 불확실한 결과를 새 키로 재전송하지
말고 같은 키 또는 발신함에서 확인한다. 실제 작업 완료는 담당 세션의 결과로 확인한다.

본문은 최대 64 KiB이다. `message`, `messageBase64`, `messageFile` 중 하나를 지정한다.
`messageFile`은 이 호스트에 이미 존재하는 UTF-8 파일의 절대 경로다. Base64와 파일은
잘못된 UTF-8 바이트를 거부하며 선두 UTF-8 BOM은 제거한다. 선택적인 `expectedSha256`은
BOM 제거 뒤 원문 UTF-8의 SHA-256과 비교하고, 다르면 저장·알림 전에 거부한다. 원문에는
탭·줄바꿈·이모지를 보존하며 셸 명령으로 평가하지 않는다. 한 번에 최대 20개·본문 합계
128 KiB까지 조회하고 `nextAfter`와 `hasMore`로 이어 읽는다. 1.8.2.73부터 1,000건·16 MiB는
새 메시지를 거절하는 한도가 아니라 자동 보관을 시작하는 기준이다.

### 메시지 자동 보관 (1.8.2.73)

기존 `session-messages-v1.json`은 최근 기록과 미확인·진행 중 기록을 유지한다. 건수 또는
크기 한도에 도달하면 이미 저장된 읽음 기록 중 `inbox`·`started`·`failed` 상태를 오래된
순서로 `session-messages-v1.json.archive.sqlite`에 보관하고, 가능한 범위에서 활성 기록을
800건·12 MiB 이하로 줄인다. 읽음은 업무 완료를 뜻하지 않으며 원문은 계속 조회할 수 있다.
원문을 읽은 알림 오류와 6시간의 재확인 기간이 지난 읽음 상태의 수신 미확인 기록도 보관한다.
미열람·전달 대기·전송 중·Qwen 답변 대기 및 현재 저장 중인 변경은 활성 상태로 유지한다.

보관 후에도 기준을 초과하면 같은 SQLite의 별도 활성 테이블에 대기열을 원래 순서대로 저장하고
JSON에는 전환 표시와 식별자를 기록한다. 이후에는 변경된 행을 저장하고 보관 이관도 같은
트랜잭션에서 처리한다. 전환 후에는 1.8.2.73 이상에서 열어야 한다. 저장 실패 시 전송하지 않는다.

보관소는 Electron/Node의 내장 [SQLite API](https://nodejs.org/api/sqlite.html)를 사용한다.
메시지 ID, 발신 세션+요청 키, 수신 세션+순번에 색인을 두어 과거 본문 전체를 매번 읽지
않는다. `messageId` 조회, 발신함·전체 수신함의 순번 페이지, `replyTo`, 최근 전달 목록과
과거 Chat 카드의 원문 복원은 보관 후에도 유지한다. 다른 세션의 수신함 권한은 확장하지
않으며 화면 열람은 AI 읽음 영수증을 새로 만들지 않는다.

보관 트랜잭션을 먼저 완료한 뒤 활성 JSON을 교체한다. 중간 종료로 양쪽에 같은 기록이
남아도 조회에서 중복을 제거하고 같은 요청 키를 새 작업으로 실행하지 않는다. 원문·해시·
읽음·전달 상태를 보존하며, 보관소가 필요한 상태임을 `.archive.sqlite.required` 파일로
기록한다. 보관소 누락·손상·충돌은 전송을 차단한다. 프로필 백업·복원 시 활성 JSON,
보관 SQLite와 required 파일을 함께 보존한다. 실행 중인 프로필을 수동 편집하지 않는다.
보관된 기록은 1.8.2.21 이상 호스트에서 조회한다. 이전 호스트는 활성 JSON만 읽으므로
채널 변경 시에도 보관을 지원하는 버전을 사용한다.

작업 중인 대상의 알림은 기존 준비 확인과 순서 있는 대기열을 사용한다. 이전 버전에서
저장 한도로 거부된 본문은 대기열에도 없으므로 자동 복구·재전송하지 않는다. 발신자가
기존 요청 키와 같은 본문으로 다시 보내고, 저장·읽음·착수·완료를 각각 확인해야 한다.

### 세션 수신 대기열 (1.8.2.90)

이전 버전에서 `sender-offline`으로 대기가 확인된 수신 세션은 업데이트 첫 실행 시
기존 미전달 묶음만 `legacy-backlog`로 보류한다. 보류된 원문은 기록에 남으며
자동 전달과 기본 미열람 조회에서 빠진다. 새 요청은 보류 묶음 뒤에서 기다리지 않는다.
프로젝트 보드의 **세션** 표에서 수신 대기·보류 건수를 확인하고 세션을 선택하면
오른쪽 **수신 큐**에 저장 순서로 목록이 표시된다. 경계를 끌어 너비를 조절하고
두 번 클릭하면 기본 폭으로 돌아간다. 목록은 최근 업무 전달 기록의 건수 제한을 받지 않는다.
메시지를 펼쳐도 읽음 처리하거나 전달을 재개하지 않는다.
과거 지시를 확인하려면 수신자가 `acedia_session_message_receive`에
`unreadOnly:false`, `markRead:false`를 지정한다. 원문을 확인한 뒤 작업창의
**이전 보류 N건 전달 재개**를 누르면 만료되지 않은 보류 건의 자동 전달이 다시 시작된다.
**대기열 비우기**는 보류 건과 새 대기 건을 모두 포함하므로 표시된 건수를 확인한다.
재개 IPC는 `session_queue_resume({id, through})`다.

수신 확인은 한 번에 최대 8건을 순환하며 확인 결과가 불분명한 건이 있으면 한 자리를 배정한다.
확인을 기다리는 동안 더 최신 영수증이 도착하면 먼저 시작한 조회 결과로 덮어쓰지 않는다.
저장 시 변경된 메시지만 다시 직렬화한다. 목록의 최근 20건이나 보드의 최근 50건은
전체 대기 건수를 나타내지 않는다. 수신 세션의 대기열 표시에서 전체 건수를 확인한다.

저장된 자동 알림은 발신 터미널이 종료돼도 등록된 발신 세션을 기준으로 전달한다.
직접 입력은 계속 활성 발신자가 필요하다. 발신 세션이 삭제되면 해당 알림을 실패로
종료한다. 수신자가 작업 중이거나 승인 질문이 열려 있으면 순서를 유지하고 기다린다.

미전달 자동 알림은 생성 후 24시간이 지나면 만료된다. 만료된 원문은 기록에 보존하며
기본 미열람 조회와 자동 전달에서 제외한다. 수동 보관 메시지와 전송 중인 알림은 제외한다.
작업창 상단에 수신 대기 건수와 첫 차단 사유가 표시된다. 대기열 비우기는 확인 시점까지
해당 수신 세션에 쌓인 미전달 원문을 지우고 중복 방지용 요청 키와 취소 기록을 남긴다.
처리 중인 메시지와 이후 도착한 메시지는 유지한다. 작업창 IPC 명령은
`session_queue_get({id})`와 `session_queue_clear({id, through})`이며 through는 조회한 마지막 순번이다.

### Claude 재시작 후 전달 대기 복구 (1.8.2.42)

`saved:true`와 `delivery.status:queued`는 원문이 수신함에 저장됐고 자동 알림이
대기 중이라는 뜻이다. Claude의 수신과 응답 착수는 `readAt`과 전달 영수증에서 각각
확인한다. 같은 대화로 재시작하면 이전 실행의 미완료 기록을 현재 `turn-working`
판정에서 제외한다. 실제 작업, 백그라운드 작업, 질문, 승인 또는 작성 중인 초안이
있으면 알림을 대기한다. 현재 실행의 완료 훅이 마지막 작업 기록보다 최신이고 빈
입력창이 확인되면, 최종 대화 기록이 저장되기 전에도 알림을 전달할 수 있다.

기존 대기열은 같은 메시지 ID와 순서를 사용해 다시 준비 상태를 확인한다. 급히
원문을 확인해야 하면 수신 세션에서 `acedia_session_message_receive`에 기존
`messageId`를 지정한다. 전달 결과가 `unconfirmed`인 기존 요청은 중복 실행을 막기
위해 자동 재전송하지 않는다.

### 완료 훅 전달과 본문 첨부 (1.8.2.48)

운영 기록 48시간을 측정한 결과에 따른 변경이다. 알림 입력 자체는 0.8초였지만,
알림 대상 메시지의 51%는 받는 세션이 턴 진행 중이라 알림을 받지 못하고 스스로
수신함을 훑어 중앙값 64초 뒤에 읽었다. 알림을 받은 나머지는 본문을 가져오는 호출에
중앙값 6초를 더 썼다. Codex 세션의 도구 호출 중 34%가 이런 확인과 대기였다.

전달 규칙은 다음과 같다.

- **수신함이 기준이다.** 보낸 원문은 항상 수신함에 먼저 저장한다. 받는 세션이
  쉬고 있으면 바로 알리고, 작업 중이면 대기한다.
- **완료 훅이 대기열을 깨운다.** 받는 세션의 완료(`Stop`) 또는 세션 시작 훅이 오면
  그 세션의 가장 오래된 대기 메시지를 즉시 다시 시도한다. 완료 훅 직후에는 입력창과
  대화 기록이 조금 늦게 갱신되므로 약 1.75초 동안 네 번 시도한다. 기존 1.5초 주기
  확인은 안전망으로 남는다. 준비 확인 조건은 바꾸지 않았다.
- **짧은 본문은 알림에 첨부한다.** 본문이 7,000자 이하이면 `bodyDelivery: attached`로
  기록한다. 터미널에는 지금처럼 ASCII 한 줄 알림만 입력하고, 받는 CLI의 프롬프트 제출
  훅(`UserPromptSubmit`)이 호스트에 물어 같은 프롬프트의 추가 컨텍스트로 원문을
  받는다. 파일을 만들지 않으며, 받는 AI는 수신 도구를 부르지 않고 바로 작업한다.
  훅 출력은 비ASCII 문자를 모두 `\uXXXX`로 바꾼 JSON이라 콘솔 코드 페이지의 영향을
  받지 않는다. 호스트는 첨부한 시점을 `readAt`과 `readVia: hook`으로 기록한다.
- **긴 본문과 훅이 없는 경우는 기존 방식이다.** 7,000자를 넘으면 기존 알림 문장으로
  수신 도구 호출을 안내한다. 첨부 알림에도 "첨부가 보이지 않으면 수신 도구로 읽으라"는
  문장이 있어, 훅이 동작하지 않는 환경에서는 이전과 같은 두 단계로 동작한다.

수신 확인도 훅을 쓴다. 프롬프트 제출 훅의 입력이 Acedia가 넣은 알림의 전달 ID로
시작하면 `delivery.status: received`와 `receivedVia: hook`을 바로 기록하고, 약 0.4초와
1.2초 뒤에 대화 기록을 읽어 새 턴 시작을 확인한다. 보내는 쪽의 전송 호출은 `received`가
확인되면 반환한다. `started`는 이후 같은 메시지 기록에 반영된다. 터미널 전달 기록의
변화는 메시지 기록으로 직접 전달하며, 주기적으로 다시 조회해 복사하지 않는다.

대기하는 방법도 정했다. 답장을 기다리는 세션은 턴을 끝내면 된다. 답장은 같은 방식으로
전달된다. 수신함을 반복 조회하거나 `sleep`으로 기다리면 그 세션이 작업 중으로 남아
전달이 늦어진다. 이 안내는 스킬 참조 문서, 두 메시지 도구의 설명, 전송 응답의 `hint`와
빈 수신함 조회 응답의 `hint`에 들어 있다.

저장 부담도 줄였다. 같은 이유로 계속 대기 중인 메시지는 다시 확인할 때마다 저장소를
새로 쓰거나 화면 이벤트를 내지 않는다. 저장할 때 각 기록을 한 번만 직렬화한다.
6시간이 지난 `unconfirmed` 기록은 주기 확인에서 빼고, 조회할 때만 대조한다.

검증 범위: 단위 검사로 깨우기, 첨부 대상·대화 일치, 읽음 기록, 영수증 반영, 훅 수신
확인을 확인했고, 실제 PowerShell 훅 도우미가 호스트의 출력을 바이트 그대로 내보내는
것을 확인했다. 설치된 Codex 0.172.0 실행 파일에는 `UserPromptSubmit` 출력의
`hookSpecificOutput.additionalContext` 스키마가 있다. 실제 Codex·Claude 세션에서 첨부한
본문이 모델에 보이는지는 아직 확인하지 않았다. `acedia_session_send` 직접 전달과 작업
분담의 전달은 이번에 바꾸지 않았다.

### Codex의 네이티브 전달 선택

1.8.2.98부터 `acedia_session_message_send`는 이미 실행 중인 로컬 분산 Codex의 대화 ID와
연결된 App Server 채널이 있으면 자동으로 네이티브 전달을 선택한다. 채널이 사용 중이면
같은 큐에서 기다린다. 메시지를 처음 저장할 때 경로를 고정하므로 같은 요청을 재확인할 때
다른 경로로 전송하지 않는다. 채널이 없거나 초안 교체를 명시한 경우 기존 경로를 사용한다.
기존 큐는 유지한다. 네이티브 전달만 허용하려면
`transport:"native"`와 `expectedConversationId`를 지정할 수 있다. 명령 원문은 기존
UTF-8 수신함에 저장하고 알림은 수신 Codex가 연결한 App Server의 같은 대화로 제출한다.
입력창에 타이핑하거나 작성 중인 초안을 덮어쓰지 않는다. 첫 메시지와 비활성 세션은
기존 전달 경로를 사용한다.

데스크톱에서 발신·수신 세션의 최신 전달 배너에 있는 **원문 보기**를 누르면 보관된 수신함 메시지를 조회한다. 채팅 카드에서는 원문과 시각, 원문 읽음 및 응답 시작 여부를 확인한다. 사용자가 열어 보는 동작은 AI의 읽음 영수증을 생성하지 않는다. 네이티브 전달은 두 화면에 **Native API**로 표시된다.

실행 중인 턴, 질문, 인증 문제, 또는 서버의 유휴 상태를 확인할 수 없는 경우 기존
메시지를 대기시킨다. `acedia_session_status`의 `nativeReady:true`는 해당 대화의
네이티브 전달 준비를 뜻한다. 응답의 `nativeTurnId`는 App Server가 반환한 ID다. 알림의 실제
착수는 같은 턴과 메시지 영수증을 대조하며 `readAt`은 원문 읽음 확인으로 남는다.
타임아웃 같은 불확실한 제출은 같은 대화를 확인할 때까지 자동 재전송이나 터미널
폴백을 하지 않는다. 보드에서는 원문에 연결된 기존 대기 중 메시지만 재확인할 수 있다.

### 비활성 세션 시작 후 지시 전달 (1.8.2.22)

기존 등록 세션에 실행할 작업이 승인된 경우 메시지 전송에 `startIfOffline:true`를
지정할 수 있다. 기본값은 false이며 로컬 Codex·Claude와 `notify:true`에만 지원한다.

```json
{"sessionId":"기존 등록 세션 ID","message":"문서를 확인하고 검증 결과를 보고하세요.","requestKey":"existing-worker-task-1","startIfOffline":true,"waitMs":10000}
```

원문 저장을 먼저 완료한 뒤 동일 ID의 비활성 세션을 백그라운드로 시작한다. 저장 실패나
활성 저장소 한도 오류가 있으면 시작하지 않는다. 기존 폴더·제공자·대화의 세션을 재사용하며
새 세션을 대신 만들거나 이미 실행 중인 세션을 재시작하지 않는다. 입력 준비 전에는 알림을
대기시키고 기존 전달 순서를 보존한다. 질문·로그인·승인·초안은 자동 처리하지 않는다.

실행 중인 로컬 Codex·Claude에서 세션 상태가 `composer-draft`이면 입력창에 초안이
확인된 상태다. 사용자가 그 초안을 버리도록 지시한 경우 기존 메시지 본문과
`requestKey`를 그대로 보내면서 `replaceDraft:true`를 지정한다. 호출한 시점에 같은 대화가
입력을 받을 수 있으면 초안을 한 번 비우고, 빈 입력창을 확인한 뒤 원래 알림을 전달한다.
응답의 `delivery.draftCleared`는 빈 입력창 확인을 뜻한다. 중복 메시지는 저장하지 않으며,
자동 큐 재시도에는 초안 비우기 권한이 넘어가지 않는다. 직접 전달 `acedia_session_send`도
같은 옵션을 지원한다.

응답의 `activation`은 시작 상태이며 `delivery`의 수신·착수와 구분한다. 시작 호출 도중
앱이 종료되면 `activation.status`가 `unconfirmed`가 되고 알림은 자동 진행하지 않는다.
기존 세션 상태와 원래 요청 키를 확인한 뒤 같은 본문·키로 명시적으로 재시도할 수 있다.
시작 옵션·본문·대상·고정 대화를 같은 키에서 바꾸면 거부한다. `notify:false`는 계속
저장 전용으로 동작한다. 현재 호스트와 MCP 입력 스키마의 옵션 지원 여부를 먼저 확인한다.

2026-11-16 소스 검증: 전체 266개 테스트 파일의 2,158개 검사와 TypeScript/Vite 빌드를
통과했다. 격리된 인증 HTTP에서 기존 세션 시작·준비 후 전달을 확인했고, 저장 실패 시
미시작, 동시 같은 키의 한 번 시작·전달, 시작 중 종료의 미확인 복원, 기존 알림 순서와
과거 기록 표시를 검증했다. 이 소스 검사에서 운영 세션 시작·지시 전송은 하지 않았다.
1.8.2.22 고정 EXE 패키지의 Codex·Claude 시작·준비 후 전달과 공개 다운로드도 확인했다.
게시 근거는 [배포 기록](release-1-8-2-22.md)에 유지한다. 기존 설치 호스트는 업데이트하고
새 MCP 입력 옵션 검색을 위해 CLI를 재연결해야 할 수 있다.

### 기존 대화 재개 후 입력 준비 (Standard EXE 1.8.2.23)

비활성 세션을 재개하면 새 입력 전까지 기존 대화 로그가 바뀌지 않거나 새 `SessionStart`
후크가 오지 않을 수 있다. 이때 대화 재개 정보를 호스트에 전달하지 않고 로그 수정 시각만
새 PTY 시작 시각과 비교하면 빈 입력창에서도 `first-message-initializing` 대기가 계속됐다.

화면에서 시작하거나 백그라운드로 시작하는 두 경로 모두 재개 정보를 전달한다. 호스트는
실제 실행 인수의 재개 ID와 일치하는 정보만 보관하고, 현재 계정의 정확한 대화 경로에서만
이전 로그의 제한된 끝부분을 읽는다. 새 후크 전에도 같은 대화의 입력 준비를 확인할 수 있으며
`firstMessageReady`는 false로 유지한다. 다른 대화·계정, 작업 중·질문·승인·초안·로그인 대기는
계속 차단한다. 초안을 지운 뒤에는 현재 빈 입력창으로 다시 판정한다.

검증: 수정 전 재현 검사 3개가 실패했고 수정 후 통과했다. 전체 268개 테스트 파일의
**2,182개 검사**와 TypeScript/Vite 빌드, 다음 개발 앱 검사를 통과했다.

```powershell
npm --prefix app run build
npm --prefix app run electron:resumed-delivery-smoke
```

이 검사는 실제 Electron 개발 앱의 main·renderer·PTY·인증 HTTP·원문 수신·착수 영수증을
연결한다. 독립 프로필과 시험용 CLI를 사용하고 모델 API를 호출하지 않는다. 기존 대화를
가진 동일 세션을 중지·재개한 뒤 한 번만 원문을 읽고 착수하는 경우와, 초안을 유지해 차단한
후 초안을 지워 전달하는 경우를 확인한다. 보고는 `output/resumed-development-app.json`에
저장한다. 운영 세션의 원문·대기열은 변경하지 않았으며 설치본 배포는 별도다.

### 메시지 HTTP 계약

HTTP 경로는 `POST /integration/v1/workspace/messages/send`와
`POST /integration/v1/workspace/messages/receive`다. 기존 loopback 인증·Origin 거부와
실행 중인 호출 세션 검증을 사용한다. 잘못된 UTF-8 JSON 바이트를 치환 문자로 읽지 않고
400으로 거부한다. Windows PowerShell에서 JSON 문자열을 기본 인코딩으로 전송하는
재현 검사는 400, 명시적인 UTF-8 바이트 본문은 200과 원문 SHA-256 일치를 확인했다.
실제 사용자 보고의 모든 원인을 특정한 것은 아니며, 이미 `???` 등으로 변한 원문을
복원하는 기능은 아니다. MCP 직접 호출을 우선하고 HTTP는 다음처럼 UTF-8 바이트로 보낸다.

```powershell
$json = @{ sessionId = '대상 ID'; message = '한글 작업 지시'; requestKey = 'task-1'; notify = $false } | ConvertTo-Json
$headers = @{ Authorization = "Bearer $env:MULTIAGENT_TOKEN"; 'x-acedia-agent-id' = $env:MULTIAGENT_AGENT_ID }
$uri = "http://127.0.0.1:$env:MULTIAGENT_PORT/integration/v1/workspace/messages/send"
Invoke-RestMethod -Uri $uri -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json))
```

검증: 관련 8개 파일의 93개 테스트, TypeScript·Vite build, 실제 stdio MCP의 UTF-8 분할 입력·권한 경계,
Windows PowerShell의 SHA-256 비교, 격리 Electron main의 원문·읽음·답장 저장과 포커스
보존을 확인했다. 격리된 설치 Codex에서도 ASCII 알림의 새 턴 시작, 수신 API의 원문
일치·한글 답장·중복 방지를 확인했다. 이 CLI 검사는 모델의 자동 도구 선택을 평가하는
검사가 아니라 수신 HTTP API를 별도로 호출해 원문을 대조하는 전송 검사다. 기존 직접
Unicode 전달도 실제 CLI에서 회귀 검사했다. 두 native 검사는 기능 assertion과 종료
코드 0을 통과했으며, 종료 정리 시 node-pty의 `AttachConsole failed` helper 출력이
남았다. 제품 전송 실패로 판정하지 않았으며 기록에 보존했다.

기록은 `output/session-messages-adjacent-tests.log`, `output/session-messages-powershell.log`,
`output/session-messages-native-final.log`, `output/session-messages-legacy-native-regression.log`,
`output/session-messages-electron.log`, `output/session-messages-build.log`다. 사용자 세션에는
테스트 명령을 보내지 않았다. Standard EXE 1.8.1.96 업데이트 후 보내는 세션과 받는 세션의 CLI를
다시 시작해야 새 MCP 도구 목록을 사용할 수 있다.

## 조직도 관리와 실행 전 등록 (2026-10-27, 1.8.1.96)

조직도 화면에 있던 부모 연결과 이름 변경을 공개 MCP·loopback HTTP API로도 제공한다.
`acedia_projects`로 정확한 이름·부모·프로젝트를 조회한 뒤 `acedia_sessions_organize`에
최대 20개의 변경을 전달한다. 이름을 바꿀 때는 `name`과 조회한 `expectedName`, 부모를
바꿀 때는 `parentSessionId`와 조회한 `expectedParentSessionId`를 함께 지정한다.
부모가 없거나 연결을 해제할 때는 `null`이다. 목록에서 부모 필드가 생략된 경우에도
기대 값은 `null`로 보낸다. 기대 값과 현재 값이 다르면 409로 거부하지만, 이미 원하는
값으로 저장된 같은 요청은 재시도할 수 있다.

```json
{"changes":[{"sessionId":"관리자 ID","name":"PCG 관리자","expectedName":"기존 이름"},{"sessionId":"기존 자식 ID","parentSessionId":"관리자 ID","expectedParentSessionId":null}]}
```

부모는 같은 로컬 프로젝트에 있어야 하며 자기 자신·자손을 부모로 연결할 수 없다.
묶음의 최종 관계를 검증하므로 기존 연결을 풀고 관리자·부하를 함께 바꾸는 것도 가능하다.
실행 중·Sleeping·정지 상태에서 모두 조직도만 바꾸며 CLI를 재시작하지 않는다.
기존 대화 ID, 원래 작업 폴더, 계정, Dangerous, 실제 상속된 모델·effort·Fast·지침을
유지한다. 부모를 바꾼 세션은 기존 유효 설정을 자기 설정으로 고정하여 새 부모의 폴더나
모델로 갑자기 바뀌지 않는다. UI에서 상속을 다시 켤 수 있다. 생성자 기록과 대화 복원용
원래 폴더도 유지한다. 프로젝트 자체를 옮기는 작업은 기존 `acedia_sessions_relocate`를
사용한다.

`acedia_session_create`는 다음 선택 인수를 추가로 받는다.

| 인수 | 동작 |
| --- | --- |
| `parentSessionId` | 같은 프로젝트의 기존 부모 ID. `null`이면 독립 세션. 생략하면 기존처럼 같은 프로젝트의 호출 세션을 부모로 사용 |
| `aiToolId` | 생략하면 실제 부모의 제공자 사용. 부모가 없으면 Codex 사용 |
| `modelSettings` | 생략하면 같은 제공자인 부모의 현재 모델·effort·Codex Fast를 생성 시점에 복사. 다른 제공자를 지정하면 그 제공자의 기본값 사용 |
| `folder` | 호스트 PC에 이미 존재하는 로컬 절대 작업 경로. 지정하면 부모 폴더 상속 대신 이 폴더 사용 |
| `start` | 기본 `true`. `false`면 CLI 시작 없이 대기 세션으로 영구 저장 |

```json
{"projectId":"AIHub 프로젝트 ID","name":"PCGLab","parentSessionId":"관리자 ID","folder":"D:\\AI2\\PCGLab","start":false,"requestKey":"pcglab-setup-1"}
```

폴더는 자동 생성하거나 이동하지 않는다. 부모와 다른 작업 폴더를 지정해도 같은 프로젝트의
자식 관계를 유지한다. `acedia_project_create`에도 `start: false`를 사용할 수 있다.
기존 등록 폴더를 다시 생성 요청하면 원래 프로젝트만 반환하며 기존 세션을 시작하지 않는다.
새 인수도 중복 생성 검사에 포함하므로 같은 `requestKey`로 다른 폴더·부모·시작 옵션을
보내면 거부한다. 대기로 만든 뒤에는 `acedia_session_settings`에서 Dangerous를 지정하고
`acedia_session_start`로 시작할 수 있다.

실행 중인 기존 세션의 작업 폴더를 바꾸려면 다음 순서를 사용한다.

1. `acedia_session_stop({"sessionId":"대상 ID"})`로 종료한다. 진행 중인 CLI 작업도 중단되므로 종료를 요청받은 대상에 사용한다.
2. `acedia_projects`에서 기존 프로젝트·폴더를 다시 조회하고 `acedia_sessions_relocate`로 등록 경로를 변경한다.
3. 필요하면 `acedia_sessions_organize`로 이름·부모를 변경한다.
4. `acedia_session_start`로 같은 세션과 대화를 재개한다.

종료는 등록 삭제가 아니며 대화·모델·effort·Fast·계정·Dangerous·부모 연결을 보존한다.
현재 화면 배치와 입력 초안을 유지하고, 프로세스가 사라진 것과 저장된
`resumeEligible: false`를 모두 확인해야 `saved: true, active: false`로 응답한다.
이미 꺼진 대상도 대기로 저장할 수 있다. 호출한 자기 세션 종료, 다른 창이 소유한 대상,
진행 중인 작업 분담에서 예약한 대상과 충돌하는 변경은 거부한다.

HTTP 경로는 각각 `POST /integration/v1/workspace/organize-sessions`,
`POST /integration/v1/workspace/stop`이다. 기존 인증·브라우저 Origin 거부·실행 중인
호출 세션 검증을 유지한다. coordinator가 저장을 마친 뒤 main 프로세스가 디스크
스냅샷을 다시 확인하며, 응답 직후 목록에서도 변경된 이름·부모를 조회할 수 있다.
시간 초과는 성공을 의미하지 않는다. 목록을 다시 확인한 뒤 동일한 변경을 재시도한다.
어느 경로도 창 `show/focus/restore`나 세션 화면 선택을 호출하지 않는다.

검증: 관련 9개 파일의 116개 테스트와 TypeScript/Vite 빌드 통과. 격리된 실제
Electron coordinator에서 대기 자식 생성, 이름·부모 변경·해제·재연결, 순환 거부,
실제 지정 폴더에서 CLI 시작, 종료·폴더 이동·재시작, 첫 세션을 실행하지 않는 프로젝트
생성, 저장 결과와 창 포커스·화면 배치·초안 보존을 확인했다. 이 검사는 임시 프로필과
가짜 CLI를 사용하며 실제 사용자 프로젝트·세션은 변경하지 않는다. 새 API 도구 목록은
이 소스를 배포한 뒤 호출 CLI를 다시 시작해야 반영된다.

2026-10-27 소스부터 API로 만든 로컬 Codex 세션은 프로젝트 옵션을 따로 켜지 않아도
`Folder access`의 `Trust and continue`를 호스트가 자동 확인한다. 프로젝트 첫 세션과
작업 분담의 전용 세션에도 적용하며 저장된 생성 기록으로 재시작 후에도 구분한다.
CLI의 현재 폴더·실제 확인 화면·신뢰가 적용될 Git 루트를 확인하고, 모두 현재 등록된
프로젝트 범위 안일 때만 터미널에 Enter 한 번을 보낸다. 창 활성화가 필요하지 않다.
명령 승인·로그인·사용자 질문은 각 확인 경로를 유지한다. `folder-trust`가 계속
남으면 프로젝트 범위와 실제 확인 화면을 점검하며 새 세션·새 전달 키를 만들지 않는다.
1.8.2.74부터 직접 만든 로컬 Codex 하위 세션도 실행 중인 같은 프로젝트의 부모 폴더를
상속하면 자동 확인한다. 부모와 자식의 등록 폴더, 실제 작업 경로, 신뢰 대상이 모두 같아야 한다.
더 넓은 저장소 루트, 별도 폴더 지정, SSH에는 이 예외가 적용되지 않는다. 나머지 수동 Codex
세션은 기존 프로젝트 자동 확인 옵션을 따른다.
자세한 조건은 [세션 시작 자동화](session-organization.md#api-생성-세션의-폴더-신뢰-자동-확인-2026-10-27-18196)를 참고한다. 1.8.1.96 EXE에 포함됐다.

Standard EXE 1.8.2.23부터 로컬 Codex의 `Hooks need review`도 자동 처리한다.
실행 전 계정·프로젝트 설정과 Acedia 후크 스크립트를 검증해, 이 호스트가 설치한
여섯 종류의 정확한 명령만 있는 경우에 한한다. 1번 Review 상태이면 아래 방향키를
한 번 보내고 실제 2번 선택을 다시 관측한 뒤 Enter를 한 번 보낸다. 이미 2번이면
Enter만 보낸다. 폴더 신뢰와 후크 검토는 같은 PTY에서 각각 한 번 처리한다.
계정 라우팅 세션은 Codex가 시작 화면에 사용하는 `hooks/list` 응답도 확인한다. 검토 대상의
개수와 원본 파일·명령이 모두 Acedia 관리 후크와 일치할 때만 자동 승인한다. 계정에
플러그인이 있어도 이 조건을 만족하면 처리하며, 검토 대상에 플러그인 후크나 확인할 수 없는
항목이 들어오면 사용자가 검토한다. 앱 데이터 폴더를 Windows junction으로 옮긴 경우
실제 스크립트 위치와 내용을 확인하고, 연결 대상이 실행 중 바뀌면 승인을 멈춘다.
일반 로컬 세션은 기존 설정 파일 검증을 사용한다. 설정·스크립트·선택·사용자 입력이
바뀌거나 별도 프로필·후크 경로가 있으면 수동 검토를 유지한다. 3번 선택, SSH와
개별 후크의 신뢰 해시 저장은 Codex의 기존 절차를 따른다.
설정 계층과 원문 검토 의미는 [Codex 후크 문서](https://developers.openai.com/codex/hooks)를 따른다.

검증: `npm run electron:resumed-delivery-smoke`는 격리된 실제 Electron 개발 앱과
합성 PTY CLI를 사용한다(모델 호출 없음). 1→2 이동 후 확인, 이미 2번인 상태의
확인, 외부 후크 존재 시 입력 차단, 동일 대화 재개·원문 읽음·작업 시작과 중복 전달
방지를 확인했다. 결과는 `output/resumed-development-app.json`에 기록한다.

## 세션 검색과 재시작

`acedia_sessions_list`는 세션 이름과 ID의 부분 문자열을 검색하고 `projectId`, `aiToolId`,
`active`, `parentSessionId`로 범위를 좁힌다. `parentSessionId: null`은 최상위 세션을,
부모 ID는 직계 자식만 조회한다. 기본 페이지는 50개이고 최대 100개다. 같은 조건에서
`nextAfter`를 `after`로 보내면 다음 페이지를 읽는다. 정확한 Acedia ID와 확인된 CLI 대화 ID를 반환한다.

`acedia_session_restart`는 사용자가 승인한 실행 중인 로컬 Codex·Claude 대상의 `sessionId`와
조회한 `expectedConversationId`를 받는다. 호스트가 유휴 상태와 기존 대화의 실행 주체를
중단 직전까지 다시 확인한다. 진행 중인 작업이나 질문이 있거나, 다른 창 또는 작업 분담이
대상을 사용 중이면 거부한다. 기존 대화와 현재 대화의 계정으로 재실행하고, 교체된 PTY와
대화 ID를 확인한 뒤 `restarted: true`를 반환한다. 입력 준비 상태는 `acedia_session_status`로 확인한다.

인증된 HTTP 경로는 `POST /integration/v1/workspace/list-sessions`와
`POST /integration/v1/workspace/restart-session`이다.

## 세션 등록 삭제

사용자가 삭제를 승인한 대상에 `acedia_session_delete`를 호출한다.
`acedia_projects`에서 읽은 대상 ID, 프로젝트 ID, 이름을 그대로 전달한다.

```json
{"sessionId":"대상 ID","expectedProjectId":"프로젝트 ID","expectedName":"세션 이름"}
```

인증된 HTTP 경로는 `POST /integration/v1/workspace/delete-session`이다.
실행 중인 세션, 호출자 자신, SSH 세션, 다른 작업창이 소유한 세션과 작업 분담에 예약된 세션은 거부한다.
대상 등록을 제거하고 기존 데스크톱 삭제 방식으로 자식 세션을 재연결한다.
CLI 원본 대화, 프로젝트 파일과 세이브는 그대로 둔다. CLI 기록 정리는 프로젝트 속성의 별도 저장 공간 기능을 사용한다.
디스크에 저장된 목록에서 대상이 빠지고 자식 세션이 남았음을 확인한 뒤 `saved: true, deleted: true, active: false`를 반환한다.
시간 초과나 오류가 발생하면 `acedia_projects`로 저장 결과를 다시 조회한다.

## 첫 대화 전 준비 조회와 알림 대기 (2026-11-05, Standard EXE 1.8.2.04)

`sessionId`는 Acedia의 등록 ID이고 `conversationId`는 Codex의 대화 ID다. 새 CLI가
아직 transcript나 대화 ID를 만들지 않았어도 등록 ID로 상태를 조회하고 시작할 수 있다.
세션 생성의 `active:true`는 터미널 실행만 뜻하므로 실제 입력 준비와 구분한다.

```json
{"sessionId":"Acedia 등록 ID","waitMs":10000}
```

위 인수는 `acedia_session_status` 및 `acedia_session_start`에서 받는다. status는
프로세스 시작·창 활성화·입력·승인 없이 `phase`, `reason`, `ready`, `firstMessageReady`,
`conversationId`를 반환한다. phase는 `offline`, `starting`, `folder-trust`, `hook-review`,
`question`, `working`, `ready`, `blocked`, `changed`, `unsupported`를 구분한다.
준비 조회는 인증된 `POST /integration/v1/workspace/session-status`로도 제공한다.
start는 기존 결과와 함께 `startup`에 같은 상태를 반환한다. Codex 외 제공자의 시작은
기존대로 지원하지만 해당 CLI의 준비 판정을 이 API가 보장하지는 않는다.

첫 메시지는 `acedia_session_message_send`에 등록 ID·본문·고유 requestKey만 전달하고
`expectedConversationId`는 생략한다. 메시지 API는 `waitMs` 예산 안에서 새 입력창 준비를
기다린 후 알린다. 기존 API 생성 세션의 제한된 폴더 Trust 자동 확인이 진행될 수 있지만,
훅 실행 승인·명령 승인·사용자 질문은 대신 승인하지 않는다. 준비 도중 실행 프로세스가
바뀌거나 다른 대화가 시작되면 전송하지 않는다. 직접 전달용 `acedia_session_send`는
기존 대화 ID를 고정하는 계약을 유지하며 첫 대화 없는 세션에는 사용하지 않는다.

저장은 수신·착수와 다르다. 실제 시작은 `delivery.status:started` 및 정확한 알림의 새 턴
증거로 확인하고, 본문 확인은 `readAt`으로 구분한다. 이미 실패·불확실한 알림은 같은
requestKey로 자동 재전송하지 않는다. 준비 상태와 기존 수신함·전달 기록을 먼저 확인한다.

검증: 전체 222개 파일·1,782개 검사, 최종 준비·메시지·MCP 경로 3개 파일·36개 검사 및
TypeScript/Vite 빌드를 통과했다. 설치 Codex 0.166.0을 임시 프로필·가짜 인증·loopback
응답 서버에서 실행해 Trust 대기 중 첫 알림 요청 → 폴더 Trust 1회 확인 → 빈 입력창
준비 대기 → 정확한 첫 대화·새 턴 연결 → 한글 수신·답장·중복 방지를 확인했다.
`output/session-readiness-full-tests.log`, `output/session-readiness-final-tests.log`,
`output/native-immediate-first-message-0166-final.log`에 기록했다. 창 활성화·GUI 자동화·
운영 중인 세션 입력은 사용하지 않았다. 새 API는 앱 배포와 MCP 클라이언트의 도구 목록
갱신 후 사용할 수 있다.

## 기존 세션 백그라운드 시작

[Standard EXE 1.8.1.89](release-1-8-1-89.md)부터 `acedia_session_start`와 인증된
`POST /integration/v1/workspace/start`를 제공한다.
`acedia_projects`에서 기존 세션의 정확한 ID를 조회한 뒤 다음 요청으로 시작한다.

```json
{ "sessionId": "기존 세션 ID" }
```

대상은 coordinator 창에 속한 기존 로컬 Codex·Claude·Qwen·Antigravity 세션이다.
새 세션·창을 만들거나 기존 창의 `show()`·`showInactive()`·`focus()`·`restore()`를
호출하지 않는다. 선택한 세션·탭·분할 화면·입력 포커스·초안을 유지하며, 기존 모델·effort·Fast·계정·
Dangerous·대화 재개 경로로 CLI만 시작한다. 이미 실행 중인 CLI에는 재시작이나 입력을 하지 않는다.
다른 창 소유·SSH·지원하지 않는 도구와 설정 변경으로 잠긴 대상은 오류로 반환한다.

성공 응답 `{ "sessionId": "...", "active": true, "started": true, "background": true }`는
PTY가 실제로 생성된 뒤 반환한다. 이미 실행 중이면 `started: false`다. `active`는 CLI 입력
준비나 작업 접수를 뜻하지 않는다. `acedia_projects`를 다시 읽어 현재 `conversationId`와
준비 상태를 확인한 뒤 `acedia_session_send`로 전달한다. 실패·timeout 때도 상태를 재조회하며
보이는 창 열기로 자동 전환하지 않는다.

기존 **`POST /integration/v1/sessions/:agentId/activate`**도 같은 백그라운드 시작 경로를
사용하도록 변경했다. 이 기존 API는 Codex·Claude 대상과 `202` 성공 상태를 유지하고,
PTY 확인 후 `agentId`와 위 시작 결과를 반환한다. 이전 배포본의 이 API는 창을 표시·선택했다.
Remote/Dashboard의 `/api/session/restart`에서 `restart`를 생략한 요청은 기존 백그라운드
시작 동작을 유지하며, 명시적 `restart: true`만 CLI를 재시작한다. 데스크톱의 사용자가 누른
세션 열기·펫의 보이는 창 열기는 별도 경로다.

호출 CLI는 새 도구가 포함된 앱 업데이트 후 재시작해야 한다. 창 활성화 금지는 이 API의
백그라운드 시작과 충돌하지 않는다. 실제 사용자 세션을 시작하거나 작업을 전달하는 것은
사용자가 요청한 대상·범위에 한한다.

1.8.1.89 배포 소스 검증: 전체 **202개 파일·1,534개 검사**와 TypeScript/Vite production build 통과.
실제 Electron 임시 프로필·모의 CLI에서 두 HTTP 시작 API의 OFFLINE 시작, PTY 확인,
같은 실행 중 대상의 재시작 부재, 대화 등록 ID·작업 폴더·화면 선택·포커스·초안 보존을
확인했다. 모든 기존 창의 `show`·`showInactive`·`focus`·`restore` 호출을 계수해 0회임을
검증하고 새 창이 생성되지 않은 것도 확인했다. 실제 HTTP·stdio MCP에서는 새 도구의
등록·인증·Origin·호출 세션·입력·대상 검사와 시작 결과를 검증했다.
`output/exe-89-tests.log`, `output/exe-89-build.log`,
`output/session-start-family-delivery-electron.log`에 기록했다. 실제 사용자 세션은 변경하지 않았다.

## 기존 세션 라우팅 계정 변경 (2026-11-14 소스)

`acedia_session_routing`과 인증된 `POST /integration/v1/workspace/session-routing`은
같은 계약을 사용한다. 새 소스가 반영된 호스트에서 사용할 수 있으며, 기존 CLI의 MCP 도구
목록을 갱신하려면 해당 CLI를 다시 시작한다. Computer Use나 설정창 조작은 필요하지 않다.

먼저 `acedia_projects`에서 정확한 Acedia 세션 ID를 고르고 조회한다.

```json
{"sessionId":"대상 Acedia 세션 ID"}
```

| 반환 필드 | 의미 |
| --- | --- |
| `preferredAccountId` | 저장된 다음 실행의 지정 계정. `null`은 세션별 고정 해제 |
| `accounts` | 계정별 `id`, `label`, `available`. 이메일·인증 정보·로그인 URL은 반환하지 않음 |
| `enabled` | 호스트의 전역 Codex 라우팅 사용 여부 |
| `runningMode` | 현재 `routed`, 직접 로그인 `direct`, 꺼진 세션 `inactive` |
| `runningAccountId` | 현재 실행 중인 라우팅 계정. `direct`/`inactive`이면 `null` |
| `supportsRouting`, `canEdit` | 지원 여부와 현재 저장 가능 여부 |
| `appliesOn`, `restartRequired` | `next_start`; 실행 중이면 변경 적용에 별도 재시작 필요 |

반환된 계정 ID와 이전 `preferredAccountId`를 사용해 저장한다. 계정 이름으로 추측하거나
`expectedAccountId`를 생략하지 않는다.

```json
{"sessionId":"대상 Acedia 세션 ID","accountId":"accounts에서 고른 ID","expectedAccountId":null}
```

고정을 해제하려면 `accountId: null`과 현재 조회한 `expectedAccountId`를 보낸다.
MCP `session_start`로 다시 시작하면 고정 없이 기존 자동 배정 정책을 사용한다.
데스크톱에서 수동으로 켜는 경우에는 기존 기본 계정·수동 선택 정책도 적용된다.
전역 라우팅이 꺼져 있어도 다음 실행 설정은 저장할 수 있지만, 이 API가 전역 라우팅을
켜거나 다른 세션의 계정·기본값을 변경하지는 않는다.

저장은 coordinator의 공통 snapshot을 디스크에 쓴 뒤 main에서 다시 확인해야
`saved: true`가 된다. 저장 중에는 같은 대상의 계정 변경·시작이 충돌하지 않도록 잠근다.
실행 중인 요청과 실제 계정은 즉시 바뀌지 않는다. 대화 ID, 모델·effort·Fast,
Dangerous, 직접 로그인 계정, 이름·부모·폴더·화면 배치를 유지한다.

사용자가 즉시 전환을 요청했다면 다음 순서로 처리한다.

1. 계정을 조회·저장한다. 저장 성공과 사용할 계정의 `available`을 확인한다.
2. 실행 중인 대상에만 `acedia_session_stop`을 호출한다. 진행 중 작업 중단은 사용자 요청 범위에서 수행한다.
3. 같은 Acedia ID에 `acedia_session_start`를 호출한다. 새 대화를 만들지 않는다.
4. `acedia_session_status`로 준비 상태, `acedia_session_routing`으로 실제 실행 계정을 확인한다.
5. 재개 지시도 승인된 경우 `acedia_session_message_send`로 원문을 한 번 전달하고 읽음·착수 상태를 확인한다.

`start` 성공은 PTY 시작 증거이며 모델 요청 성공이나 작업 완료 증거가 아니다.
꺼져 있던 세션은 계정 지정만으로 켜지지 않는다. API가 지원하는 범위는 기존 **로컬
Codex 라우팅 계정**이며 Claude, SSH, 다른 작업창에 분리된 세션, 직접 로그인 계정
변경은 포함하지 않는다. 없는 대상은 404, 충돌·사용 불가 계정은 409, coordinator 부재는
503, 저장 응답 시간 초과는 504다. 시간 초과 후에는 저장 여부를 다시 조회한다.

검증: `session-routing.test.mjs`, `account-pool.test.mjs`, HTTP·stdio MCP의
`workspace-management.test.mjs`, `ipc-contract.test.mjs`, `terminal-launcher.test.mjs`의
174개 검사와 TypeScript/Vite 빌드가 통과했다. `npm run electron:session-routing-smoke`는
격리 프로필의 실제 coordinator·HTTP·snapshot·ConPTY에서 실행/비활성 세션의 저장,
다음 시작에 전달된 지정 계정·고정 해제, 무자동재시작·무창활성화를 확인했다.
계정 목록은 모의 데이터이며 실제 사용자 계정·세션이나 모델 API를 호출하지 않는다.
설치본 반영·배포는 별도다.

## 기존 세션 Dangerous 설정

같은 `acedia_session_settings` 도구에서 로컬 Qwen의 다음 시작용 모델 연결을
읽고 저장할 수 있다. 용도와 요청 필드는 [Qwen 세션의 로컬 모델](qwen-local-model.md#로컬-api와-mcp)에 있다.

[Standard EXE 1.8.1.87](release-1-8-1-87.md)부터 `acedia_session_settings`와 인증된
`POST /integration/v1/workspace/session-settings`를 제공한다. 업데이트 배포본을 적용한 뒤
호출하는 CLI를 다시 시작해야 새 MCP 도구를 사용할 수 있다. UI 자동화나 Computer Use는 필요하지 않다.

먼저 `acedia_projects`에서 정확한 Acedia 세션 `id`를 확인하고 설정을 조회한다.

```json
{"sessionId":"대상 Acedia 세션 ID"}
```

반환된 `dangerous`를 `expectedDangerous`로 전달한다. 사용자가 요청한 경우에만 권한 확인
생략을 켜거나 끄며 질문·승인 우회를 위해 자동으로 켜지 않는다.

```json
{"sessionId":"대상 Acedia 세션 ID","dangerous":true,"expectedDangerous":false}
```

대상은 **로컬 Codex·Claude·Qwen·Antigravity**이며 OFFLINE 세션도 저장할 수 있다.
호출하는 세션은 실행 중이어야 한다. SSH·지원하지 않는 도구와 다른 작업창에 분리된 세션의
수정은 거부한다. 조회 결과의 `supportsDangerous`, `canEdit`로 편집 가능 여부를 확인한다.
두 설정 값은 문자열이 아닌 불리언이어야 하며 임의 실행 인수·환경변수·`restart`는 받지 않는다.

coordinator가 기존 세션만 수정하고 공통 workspace snapshot을 디스크에 저장한 뒤,
main 프로세스가 저장된 도구·Dangerous 값을 확인해야 `saved: true`를 반환한다.
응답의 `active`는 현재 터미널 존재 여부이고 `appliesOn: "next_start"`는 **다음 실행부터
적용**한다는 뜻이다. 저장만으로 OFFLINE 세션을 시작하거나 실행 중인 CLI를 재시작하지
않으며 현재 CLI 권한이 바뀌었다고 보고하지 않는다. 세션 선택·화면·포커스·입력 초안을
바꾸지 않고 모델·effort·계정·이름·새 세션 기본값도 유지한다.

같은 세션의 동시 수정을 거부하며 서로 다른 세션은 coordinator가 순서대로 저장한다.
이미 요청한 값이 저장된 재시도는 허용한다. 설정 충돌은 409, 없는 대상은 404,
coordinator 부재는 503, 응답 시간 초과는 504다. 시간 초과나 저장 실패는 성공으로
처리하지 않으며, 실제 저장 여부를 재조회한 뒤 재시도한다.

검증은 `session-launch-settings.test.mjs`, 실제 HTTP·stdio MCP를 사용하는
`workspace-management.test.mjs`, `npm run electron:workspace-mcp-smoke`로 수행한다.
Electron 검사는 임시 프로필과 모의 CLI에서 OFFLINE·실행 중 세션의 저장, 디스크 snapshot,
화면·포커스·초안 보존 및 별도로 시작한 다음 CLI의 실제 Dangerous 인수를 확인한다.
사용자 세션이나 실제 모델 서비스에 요청을 보내지 않는다.

2026-10-22 소스 검증: 전체 **199개 파일·1,489개 검사**, TypeScript/Vite 빌드와 위
실제 Electron 검사를 통과했다. 앱의 정상적인 세션 끄기로 OFFLINE 상태를 만든 뒤
저장 시 자동 시작·재시작이 없고, 명시적으로 다시 열 때 모의 CLI가 Dangerous 인수를
받는 것을 확인했다. `output/session-launch-settings-tests.log`,
`output/session-launch-settings-build.log`, `output/session-launch-settings-electron.log`.
이 소스 검증은 설치 파일 배포·사용자 세션 설정 변경을 포함하지 않는다.

## 기존 세션 소속·작업 경로 변경

[Standard EXE 1.8.1.88](release-1-8-1-88.md)부터 `acedia_sessions_relocate`와 인증된
`POST /integration/v1/workspace/relocate-sessions`를 제공한다. 앱을 종료하거나 저장 파일을
직접 편집할 필요가 없다. 대상 세션만 비활성화하고 호출 세션은 실행 중으로 유지한다.
`acedia_projects`가 각 세션의 등록 `folder`도 반환하므로 조회한 `projectId`, `folder`를
각각 `expectedProjectId`, `expectedFolder`로 전달한다.

```json
{
  "moves": [
    {
      "sessionId": "기존 세션 ID",
      "expectedProjectId": "기존 프로젝트 ID",
      "expectedFolder": "G:\\AI\\ResearchA",
      "projectId": "등록된 RnDHub 프로젝트 ID",
      "folder": "G:\\AI\\RnDHub\\ResearchA"
    }
  ]
}
```

한 요청에 1~20개 세션을 지정한다. 대상 프로젝트는 이미 등록된 로컬 프로젝트이며 새
작업 폴더는 이 PC에 존재해야 한다. API는 실제 디렉터리를 옮기거나 프로젝트 루트의
등록 경로를 바꾸지 않고, 지정한 세션의 프로젝트 소속과 작업 폴더를 갱신한다. 이미
옮겨서 옛 폴더가 없어도 등록 변경을 허용한다. 새 경로는 실경로로 정규화한다.

전체 요청의 ID·경로·기존 등록 값·실행 상태·창 소유권·부모 관계를 검증한다. 실행 중인
세션, SSH, 다른 창의 세션, 종료되지 않은 작업 분담 실행의 A·하위 세션은 수정하지
않는다. 부모·자식은 같은 프로젝트로 함께 옮기거나 먼저 조직도에서 관계를 정리한다.
작업 폴더를 상속하는 미지정 하위 세션의 경로가 바뀌면 저장 전에 거부한다. 서로 다른
대화가 고정된 세션은 고정 상태를 먼저 확인한다. 오류 시 임의로 관계·고정을 해제하지 않는다.

coordinator는 요청을 순서대로 처리하고 저장 직전에 main에서 다시 검증한다. 저장 중인
대상의 동시 시작·계정 변경을 막고, 세션 목록과 화면 그룹의 등록 정보를 같은 workspace
snapshot에 저장한다. main이 모든 대상의 저장된 프로젝트·경로를 확인한 뒤
`saved: true`, `active: false`, 정규화한 `moves`를 반환한다. 시간 초과는 성공이 아니므로
목록을 다시 조회해 실제 저장 여부를 확인한다. 이미 적용된 목적지로 재시도해도 중복 세션을 만들지 않는다.

세션 ID·이름·대화 ID·계정·Dangerous·개별 실행 옵션과 화면 배치·선택·포커스·입력
초안을 보존하며 자동 시작하지 않는다. 이동한 세션의 폴더는 직접 지정으로 저장한다.
Codex·Claude와 Antigravity의 현재 대화는 기존 조회 폴더를 기억한 채 새 작업 폴더에서
다시 시작한다. 모델 기억 저장소의 Codex·Claude 모델·effort·Fast·예약 선택도 새 경로에
이어붙여 대상 프로젝트의 기본 모델로 되돌아가는 것을 방지한다. 다른 계정의 모델을 복사하지 않는다.

검증은 `session-relocation.test.mjs`, `sessionRelocation.test.ts`, 모델 기억·spawn·IPC·HTTP·stdio MCP
검사와 `npm run electron:workspace-mcp-smoke`로 수행한다. Electron 검사는 임시 RnDHub와
모의 CLI에서 실행 중 거부, 두 세션의 등록·디스크 저장·설정·포커스 유지와 새 폴더에서의
실제 CLI 시작을 확인하며 사용자 폴더·세션을 변경하지 않는다.

2026-10-22 최종 소스 검증: 전체 **201개 파일·1,505개 검사**, TypeScript/Vite production
build와 실제 Electron 검사를 통과했다. 종료된 세션의 이동 후 비활성 유지와 만료된 요청의
늦은 검증 실패가 새 요청을 취소하지 않는 경우도 포함한다.
`output/session-relocation-tests.log`, `output/session-relocation-build.log`,
`output/session-relocation-electron.log`에 결과를 기록했다.

## 작업 중인 Codex에 범위 변경 전달

입력 대기 중인 Codex의 새 작업은 `acedia_session_message_send`를 우선 사용한다.
작업 중인 세션의 현재 턴을 사용자가 명시적으로 수정한 경우에는 같은 호스트의
Local Dashboard `POST /api/session/submit`에 `id`(Acedia 세션 ID),
`sessionId`(현재 대화 ID), `message`, `steering: true`, `requestId`를 JSON으로 전달할 수 있다.
`requestId`는 13자리 현재 epoch 밀리초, `-`, 영문·숫자·하이픈 16~80자의 조합이다.
같은 요청 재조회/재시도에는 동일 ID와 본문을 유지한다. 작업·메시지의 별도 허가는 필요하며
이 경로가 임의 위임이나 질문·입력 초안 우회를 허용하지 않는다.

긴 UTF-8 본문은 먼저 `acedia_session_message_send`의 `notify: false`로 보관하고,
steering 본문에는 반환된 messageId를 `acedia_session_message_receive`로 읽으라는 참조만
넣을 수 있다. `ok: true`는 입력 전달 성공이며 수신함 `readAt`, 실제 응답의 범위 수락,
산출물과 검사를 각각 확인해야 작업 접수·완료를 판정할 수 있다.

2026-11-12 Standard 1.8.2.08에서 사용자가 승인한 VFX_New Codex 세션의 작업 범위 변경과
검사 피드백을 전달하고, 수신함 읽음·새 범위 수락·해당 범위 산출물 및 수정 결과를 확인했다.
실제 Dashboard 주소는 현재 호스트에서 확인하며 이전 실행 포트를 고정하지 않는다.
Claude 세션에는 이 경로로 새 작업을 전달하지 않았다.

## Codex·Claude 자동 하위 실행

소스 1.8.2.11의 [자동 하위 세션 실행 계약](child-session-launch.md)을 따른다.
`acedia_session_run`과 `acedia_session_run_status`로 생성·준비·첫 지시·실제 착수를
구분하며, `acedia_task_plan.tasks[].aiToolId`로 두 제공자를 선택할 수 있다.
실행 중인 이전 EXE의 도구 목록과 배포 전 소스의 새 API를 혼동하지 않는다.

## 다른 세션으로 작업 전달

[Standard EXE 1.8.1.89](release-1-8-1-89.md)부터 hook이 아직 오지 않은 재개 세션도 정확한 계정·
대화 ID로 로그 경로를 찾는다. 이전 구현은 hook이나 Chat 조회가 먼저 `agentTranscripts`에
경로를 등록해야 전달 검사가 가능했다. 따라서 터미널·대화 ID는 살아 있고 목록에
`WAIT/ready`여도 백그라운드 재개 직후에는 `currentQuestion`이 `null`이 되어 전달을 거부했다.
목록의 `ready`는 터미널과 hook 상태의 요약이며 전달 준비 완료 자체를 보증하지 않는다.

1.8.2.27부터 Codex CLI의 업데이트 선택창은 `acedia_projects`의 `reason`과
`acedia_session_status`의 `phase`에 `cli-update`로 표시한다. 사용자 입력이나 열린
터미널 뷰가 없는 백그라운드 세션에서 정확한 메뉴를 확인하면 이번 안내만 넘긴다.
전달 큐는 빈 입력창과 기존 대화 ID가 확인된 뒤 진행한다.

보완한 경로 탐색은 선택한 계정의 transcript root와 정확한 대화 ID만 허용한다.
캐시한 경로를 재사용하고 실패 조회는 15초간 제한한다. 최신 대화·다른 계정으로 대체하지
않으며 기존 256KB tail·시작 이후 파일 갱신·대화 ID·질문·작업 중·빈 입력창·동시 입력
검사를 유지한다. 거절 시 `transcript-unavailable`, `conversation-changed`, `question-pending`,
`turn-working`, `composer-or-runtime-not-ready`, `session-changed`, `input-changed` 중 판정 사유를
오류에 포함한다. 아직 입력하지 않은 거절은 요청 키를 예약하지 않으므로 원인이 해소되면
같은 의도·본문·키로 재시도한다. 이미 전송·수신·시작되었거나 불확실한 요청은 기존의
중복 전송 방지를 따른다.

추가 회귀 검사로 실제 main의 `currentQuestion`과 resolver를 hook 경로가 없는 재개 계정
binding에서 실행해 로그 조회·캐시·다른 계정 거부를 확인했다. 관련 **2개 파일·22개 검사**
통과: `output/session-delivery-main-reader-tests.log`. 설치된 네이티브 Codex와 격리된
가짜 계정·로컬 응답 서버에서 첫 작업 완료 후 기존 대화를 재개하고, hook·Chat 조회 없이
실제 stdio MCP로 수신·새 턴 시작·한글·기존 문맥·동일 키 중복 방지를 확인했다.
`ACEDIA_DELIVERY_RESUME=1`로 실행한 `output/session-delivery-resume-cli-after.log`에 두
성공 marker를 기록했다. 실제 세 Shader 세션에는 테스트 작업을 보내지 않았다.

사용자가 다른 세션에 맡기라고 요청한 작업을 `acedia_session_send`로 전달한다.
먼저 `acedia_projects`에서 정확한 세션 `id`와 현재 `conversationId`, `state`, `reason`을
확인한다. 실행 중인 로컬 Codex가 대상이며 SSH·Claude 대상과 자기 자신은 현재 지원하지
않는다. 작업 중·질문 대기·입력 초안·용량 부족 복구 중에는 요청을 거부하고 입력하지 않는다.
수신 세션의 모델·effort·계정·대화와 CLI 프로세스를 유지한다.

```json
{
  "sessionId": "UI 세션의 Acedia id",
  "expectedConversationId": "조회한 UI 세션의 conversationId",
  "message": "Docs/NodeSelectionUIHandoff.md를 읽고 UI 초안부터 제작해 주세요.\n초안을 보여주고 피드백 후 적용해 주세요.",
  "requestKey": "node-selection-ui-draft-1",
  "waitMs": 8000
}
```

메시지는 UTF-8 최대 8 KiB이며 줄바꿈 외의 터미널 제어 문자(탭 포함)를 거부한다. 들여쓰기는
공백으로 보내야 한다. 앱은 전달 번호와 발신 프로젝트·세션을 붙여 호스트의 로컬
`session-input-files` 폴더에 UTF-8 TXT로 저장한다. 터미널에는 전달 번호와 ASCII `file://`
주소만 입력하고 별도 Enter를 보낸다. 수신 세션은 주소를 로컬 경로로 변환해 원문을 읽는다.
채팅 화면도 기록된 파일과 해시를 확인해 본문을 표시한다.
파일 저장에 실패하거나 입력·세션·대화 상태가 바뀌면 추가 입력을 멈춘다.

| 상태 | 확인한 사실 |
| --- | --- |
| `sending` | 전달 의도를 기록했으며 전송 처리 중 |
| `sent` | 메시지와 별도 Enter를 전송. CLI 접수나 작업 시작을 아직 보증하지 않음 |
| `received` | 수신 대화의 실제 사용자 메시지에서 전달 번호와 파일 참조 해시가 일치 |
| `started` | 같은 메시지에 연결된 새로운 `task_started`와 턴 ID를 확인. 작업 완료를 뜻하지 않음 |
| `failed` | 입력 전에 거부되어 전달하지 않음 |
| `unconfirmed` | 전송 결과·수신·시작을 확정할 수 없음. 받는 세션을 확인하며 자동 재전송하지 않음 |

`sentAt`, `receivedAt`, `startedAt`은 각각의 근거를 기록한다. Codex는 `task_started`를
사용자 메시지보다 먼저 기록할 수 있으므로 시간 순서와 UI 상태 확인 순서는 다를 수 있다.
`waitMs`는 0~10000이며 전달 기본값은 8000, 조회 기본값은 0이다. 확인이 늦으면 현재
상태를 반환하고 15초 후 `unconfirmed`로 안내한다. 나중에 정확한 수신·시작 근거를 찾으면
상태를 갱신한다. 인용된 오류·도구 출력·다른 대화·이전 턴은 시작 근거로 사용하지 않는다.

```json
{"requestKey":"node-selection-ui-draft-1","waitMs":10000}
```

위 인수를 `acedia_session_delivery`에 보내 상태를 확인한다. 요청마다 새 `requestKey`를
쓰고, 같은 요청을 다시 조회·호출할 때는 기존 키를 유지한다. 동일 키는 동시 호출과 앱
재시작 뒤에도 입력을 반복하지 않으며 다른 본문으로 재사용하면 거부한다. 불확실한 요청을
새 키로 다시 보내거나 무작정 Enter를 누르면 중복 실행 위험이 있으므로 수신 세션을 먼저
확인한다. 수신 결과는 요청한 호출 세션에만 MCP로 반환한다.

앱은 전송 전에 프로필의 `session-deliveries.json`에 의도를 저장한다. 전체 본문 필드와 인증
정보를 추가하지 않고 본문 해시와 세션·대화 ID·상태를 기록한다. 1.8.2.22부터
새 직접 전달에는 첫 내용 줄의 최대 200자 요약도 보존한다. 앱 재시작 중인 요청은
시작 미확인으로 복원한다. 최대 1000건을 보존하며 기록 파일 손상·저장 실패·한도 도달 시
새 전송을 거부하고 과거 요청을 지워 자동 재실행하지 않는다.

데스크톱의 보내는 세션과 받는 세션 상단에 전송·수신·작업 시작을 표시한다. 시작 미확인
또는 전송 실패는 보낸 세션의 기존 응답 필요 알림 설정을 따른다. 알림 권한과 음소거를
바꾸거나 모바일 시스템 푸시를 추가하지 않는다.

검증 명령: `npm run electron:session-delivery-smoke`, 설치 Codex 경로를
`ACEDIA_CODEX_BINARY`에 지정한 `npm run codex:session-delivery-smoke`. 격리 프로필과
로컬 응답 fixture로 실제 MCP·CLI·Unicode/여러 줄·원래 문맥·작업 시작·중복 방지를 검증한다.
실제 사용자 세션에 모의 작업을 전달하지 않는다.

2026-10-05 전달 기능 소스 검증: 전체 164개 테스트 파일의 1075개 검사와
TypeScript/Vite 빌드, 실제 stdio MCP·Codex 0.160.0 전달 검사, 실제 Electron의
3단계 안내·미확인 경고·닫기·390px 화면 검사, 격리된 앱 main/preload 브리지 검사를
통과했다. 후속 제어 문자·인증 경계 변경은 관련 27개 회귀 검사를 다시 통과했다.
한글·특수기호·이모지·줄바꿈, 기존 문맥·모델·effort 유지와 같은 요청의 앱 재시작 후
중복 방지를 확인했다. 설치 파일 배포 결과는 [1.8.1.56 릴리스 문서](release-1-8-1-56.md)에 기록한다.

workspace snapshot 저장과 첫 터미널 시작 시도가 끝난 뒤 결과를 반환한다.
`created`는 등록 여부, `active`는 Acedia의 터미널 프로세스 실행 여부다. CLI의 첫 응답을
보증하지 않는다. 시작에 실패해도 등록된 항목은 유지하며 `startError`를 함께 반환한다.
실패나 시간 초과를 성공으로 보고하지 않고, 폴더 없음·비활성 도구·잘못된 ID도 구분한다.

`electron:workspace-mcp-smoke`는 격리된 실제 Electron 창에서 모의 PixelDev 프로젝트와
두 세션의 저장·실행, 중복 방지, snapshot 영속화를 검사한다. 실제 사용자 프로젝트를
등록하거나 상용 모델을 호출하지 않는다. stdio MCP와 HTTP 인증 경계는 회귀 검사에 포함된다.

2026-10-03 소스 검증: 전체 153개 테스트 파일의 980개 검사, TypeScript/Vite 빌드와
위 실제 Electron 검사를 통과했다. 분산 계정의 native CLI 도구·계정 전환·대화 복원
검사는 [계정 분산 문서](account-pool.md)에 기록한다. 설치 파일 배포와 공개 업데이트
검증 결과는 [1.8.1.48 릴리스 문서](release-1-8-1-48.md)에 기록한다.

## Claude Desktop 외부 세션 (1.8.2.100)

Windows의 같은 PC에서 Acedia를 실행하고 Claude Desktop에 Node.js를 실행할 수 있는 환경을 준비한다.

1. Acedia 작업창의 **설정 → 에이전트 → Claude Desktop · MCP**에서 로컬 프로젝트를 고르고 연결 이름을 입력한 뒤 **외부 세션 등록**을 누른다.
2. 일회 표시되는 설정을 복사한다. Claude Desktop 설정에서 개발자 설정 파일 `claude_desktop_config.json`을 연다. 기존 설정이 있으면 `mcpServers` 내부에 새 서버 항목만 병합한다. 기존 구성을 덮어쓰지 않는다. 토큰이 포함되므로 채팅, 저장소, 프로젝트 공용 설정에 넣지 않는다.
3. Claude Desktop을 완전히 종료하고 다시 연다. 로컬 Code 탭에서 새 연결의 `acedia_sessions_list`를 호출해 등록 이름과 프로젝트, 대상의 ID와 실행 여부를 확인한다.
4. **메시지 전송**은 `acedia_session_message_send`에 대상 `sessionId`, 원문 `message`, 중복 방지용 `requestKey`를 지정한다. 같은 요청을 다시 확인할 때는 같은 키와 본문을 쓴다. 응답이 필요하면 대상에게 원래 발신 ID와 `replyTo`로 회신하도록 요청한다.
5. **답장 확인**은 `acedia_session_message_receive`로 한다. 기본값은 안 읽은 메시지 조회와 읽음 처리다. `markRead:false`는 미리보기, `unreadOnly:false`는 지난 기록, `direction:"outbox"`는 발신 기록과 전달 상태를 조회한다. Desktop 대화는 자동으로 깨어나지 않는다.

한 연결의 권한과 수신함은 이 MCP 서버를 사용하는 모든 대화에 공유된다. 프로젝트별로 연결을 나누고 접근시키려는 클라이언트에만 설정한다. 이 연결은 Desktop의 기존 대화 기록을 가져오거나 CLI를 조작하지 않는다. 등록한 프로젝트의 로컬 Codex·Claude 세션만 대상이며 외부에서 세션 시작, 파일 경로 전송, 승인 처리는 지원하지 않는다.

설정의 **새로고침**으로 마지막 호출 시각을 확인한다. 연결 정보를 잃어버리면 **연결 해제** 후 새로 등록하고 Desktop의 기존 항목을 교체한다. 해제하면 인증이 차단되며 전송이 끝난 메시지 기록은 유지된다. 아직 제출되지 않은 대기 건은 다음 전달 검사에서 권한을 재확인한다.

### 발신 대기 큐 관리 (1.8.2.101)

Codex, Claude CLI와 Claude Desktop 연결에서 호출자 자신이 보낸 미열람 대기 메시지만 관리한다. Desktop은 같은 연결을 쓰는 대화끼리 발신 권한을 공유한다. 수신 세션이 작업 중이어도 메시지 수신 여부는 별도로 확인한다.

- `acedia_session_queue_list`에 선택적으로 대상 `sessionId`를 전달한다. 전체 건수와 본문 앞 200자, 대기 사유, 보류 및 전송 중 여부를 읽음 처리 없이 확인한다. 기본 20건, 최대 50건이며 다음 페이지는 `after`에 `nextAfter`를 사용한다.
- `acedia_session_queue_cancel`은 `messageId` 한 건을 취소한다.
- `acedia_session_queue_clear`는 대상 `sessionId`와 목록에서 받은 `through`까지 이전 페이지를 포함해 비운다. 전체를 비울 때는 마지막 페이지의 순번을 쓴다. 전송 중인 항목은 건너뛰며 `skipped`로 수를 알린다. 취소 시 본문을 비우고 같은 요청 키의 재실행을 막는 기록은 유지한다.
- `acedia_session_queue_retry`는 `messageId`를 그대로 사용한다. 입력 준비와 순서, 재시도 제한이 적용되며 계속 대기할 수 있다. 이전 버전에서 보류된 메시지는 Acedia에서 먼저 재개한다.

인증된 작업창 API는 각각 POST `/integration/v1/workspace/messages/queue-{list,cancel,clear,retry}`를 사용한다.

## 수신 대기 메시지 묶음 처리 (1.8.2.105)

Acedia가 실행한 로컬 Codex·Claude 세션에서 첫 알림을 보낼 때 같은 대화에 추가 대기가 있으면 묶음 조회 방법을 안내한다. 첫 메시지는 기존 전달 절차를 유지한다. 나머지 메시지는 별도로 확인하기 전까지 큐에 남으며, 수신자가 이 기능을 사용하지 않으면 기존 순서로 전달한다.

- `acedia_inbox_list({limit:50, after:0})`은 페이지 안에서 발신자별로 미리보기를 묶는다. hasMore가 참이면 nextAfter를 after로 사용한다.
- `acedia_inbox_read_batch({sequences:[12,13]})`은 최대 20건, UTF-8 합계 128 KiB까지 원문을 조회한다. 읽음 상태는 바뀌지 않는다.
- `acedia_inbox_ack_batch({sequences:[12]})`은 같은 실행 세션과 대화에서 원문을 조회한 항목만 일괄 읽음 처리한다. 선택한 항목이 변경되면 전체 요청을 거절한다. 재시작 후에는 다시 읽어야 한다.

확인한 원문은 보존하며 작업 완료로 기록하지 않는다. 보류·만료·전송 중·전송 시도 이력이 있는 항목과 외부 계정에서 온 메시지는 대상에서 제외한다. 긴급도와 완료 여부는 수신자가 원문으로 판단한다.

## 프로젝트 일감과 Codex Goal (1.8.2.106)

데스크톱 프로젝트 보드의 **일감** 또는 Remote의 **작업 흐름 → 프로젝트 일감**에서 프로젝트를 선택하고 일감 관리를 켠다. 기본값은 꺼짐이다. 설정을 꺼도 공통 프로필의 project-issues.sqlite에 기록이 남는다. 기존 메시지를 일감으로 자동 변환하지 않는다.

1. 제목, 완료 조건, 에픽, 우선순위, 담당 세션, 검수자와 선행 일감 번호를 등록한다. 같은 프로젝트에 이미 등록된 일감만 선행으로 지정할 수 있다.
2. 배정은 담당자 기록이다. 자동으로 터미널에 입력하지 않는다. 요청자 세션은 허가된 작업을 acedia_issue_dispatch로 전달할 수 있다. 같은 일감 버전은 같은 요청 키를 사용한다. 담당자는 acedia_issue_list와 acedia_issue_get으로도 직접 확인할 수 있다.
3. 선행 일감이 모두 승인된 뒤 담당자가 acedia_issue_claim으로 착수한다. 진행 중에는 acedia_issue_block으로 막힌 이유를 남기거나 acedia_issue_submit으로 검증 근거를 제출한다. 요청과 함께 최신 id와 version을 보낸다. 충돌하면 다시 조회한다.
4. 지정된 검수 세션이나 사용자가 승인하면 후속 작업이 준비 상태가 된다. 반려 시에는 사유가 필요하다. 수정 후 다시 착수하고 제출한다. 보드에서 새로고침하면 다른 세션이 바꾼 상태를 확인할 수 있다.

### Goal

네이티브 채널이 연결된 Codex 담당 세션에서 일감을 진행 중으로 바꾸고 상세 화면의 Codex Goal에서 상태를 조회한다. 기존 목표가 없을 때 사용자가 목표와 완료 조건을 확인하고 시작한다. 같은 목표만 일시정지하거나 재개할 수 있다. 연결이 없으면 담당 터미널에서 /goal 명령으로 직접 관리한다. Goal 완료와 일감 승인은 독립적이다. 일감 상태 변경이나 관리 모드 해제만으로 실행 중인 목표는 중단되지 않는다.

데스크톱 task_orchestration과 인증된 Remote POST /api/tasks는 action=issues, body.op으로 요청한다. projects, enable, goal은 사용자 전용이다. MCP 세션은 자신이 속한 프로젝트에만 접근한다. 목록은 offset으로 50건씩, 상세 이력은 최근 50건까지 조회한다.

## 병렬 일감 관리 (1.8.2.107)

프로젝트 일감에서 **동시 작업**을 펼쳐 한도(기본 4, 범위 1~100), 자동 배정 여부(기본 꺼짐), 사용할 작업 세션을 저장한다. 기존 진행 중인 일감은 한도를 낮춰도 중단하지 않는다. 배정 확인과 진행 중 상태가 한 자리를 차지한다. 한 세션은 프로젝트 안에서 한 건만 차지할 수 있다. 검수 요청이나 막힘으로 넘기기 전에 관련 파일 수정과 빌드를 끝내야 한다.

- acedia_issue_create의 requestKey는 요청자와 프로젝트별로 고유하게 만든다. 같은 일감의 통신 재시도에는 같은 키를 사용한다. 내용이 다르면 거절한다. 이전 클라이언트의 키 없는 요청은 중복을 방지하지 못한다.
- paths에는 수정할 파일이나 디렉터리를 프로젝트 기준 상대 경로로 넣는다. 대소문자와 구분자를 통일하고 상위 디렉터리와 하위 경로도 충돌로 처리한다. Unity 빌드는 build를 true로 설정한다. 같은 프로젝트에서 한 건만 예약된다. 실제 파일 시스템 잠금이 아니므로 누락된 경로, 심볼릭 링크 별칭, 다른 프로젝트, 직접 실행한 명령에는 적용되지 않는다.
- 요청자가 승인받은 자동 전달을 원하면 MCP에서 autoDispatch를 true로 생성한다. 담당자가 지정돼 있으면 허용 목록 안의 해당 세션만 대상이다. 미지정 시 등록된 작업 세션 중 준비된 세션을 선택한다. 요청자가 실행 중이어야 하며 본인과 검수자는 제외한다. UI에서 등록한 일반 일감은 자동 전달하지 않는다.
- 약 15초마다 프로젝트별 최대 한 건을 우선순위와 생성 순서로 예약한다. 첫 부하 측정, CPU 사용률 85% 초과 또는 가용 RAM 10% 미만이나 2 GiB 미만이면 자동 배정을 미룬다. 수동 착수에도 동시 한도와 충돌 검사를 적용한다.
- 알림 전에 예약을 저장한다. 알림 수신 후 담당자는 일감과 버전을 다시 확인하고 claim 성공 후에만 작업한다. 다른 세션이 변경했으면 새로 조회한다. 세션 종료, 타임아웃, 앱 재시작은 자동 해제 사유가 아니다.
- 복구 시 기존 세션과 실제 프로세스를 확인한다. 기존 세션에서 이어가거나, 중지된 것이 확실한 경우에만 사용자가 예약을 해제한다. 해제 시 기존 자동 전달을 끄고 막힘 상태로 바꾸며 사용자가 다시 배정하기 전까지 착수를 막는다. 예약 해제는 실제 프로세스를 종료하지 않는다.
