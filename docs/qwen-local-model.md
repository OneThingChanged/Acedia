---
type: Feature
title: Qwen 세션의 로컬 모델
status: stable
last_updated: 2026-12-12
---

# Qwen 세션의 로컬 모델

새 로컬 Qwen 세션이나 기존 세션의 **실행 옵션 → 고급 실행 설정 → 모델 연결**에서
**로컬 OpenAI 호환**을 선택합니다. 서버 주소(예: `http://127.0.0.1:8080/v1`)와 서버의
`GET /v1/models`에 나오는 모델 ID를 입력합니다. **기존 Qwen 설정**으로 돌아가면
세션에 저장한 로컬 연결을 해제합니다.

설정은 세션의 실행 옵션에 저장되며 다음 시작부터 적용됩니다. 실행 중인 터미널의
모델을 바꾸려면 그 세션을 종료한 뒤 다시 엽니다. 로컬 연결은 이 PC의 loopback
주소를 사용합니다. API 키가 필요 없는 로컬 서버에 보낼 자리표시자만 사용합니다.
시작 전 모델 목록에서 선택한 모델을 확인합니다. 서버가 꺼져 있거나 모델 ID를
찾을 수 없으면 시작 오류에 이유와 해당 연결 정보가 표시됩니다.

## Windows 서버 자동 시작

이 PC에서만 적용하는 `qwen-local-model-startup.json` 파일을 Acedia의 로컬 데이터
폴더에 저장합니다. Standard EXE와 Store가 공유하는 위치는
`%USERPROFILE%/.acedia/shared-v1/local`입니다. 예시는 다음과 같습니다.

```json
{
  "connection": {
    "baseUrl": "http://127.0.0.1:52864/v1",
    "model": "qwen3.5:9b-q4_K_M"
  },
  "powerShellPath": "C:/Program Files/PowerShell/7/pwsh.exe",
  "scriptPath": "D:/LocalLLM/scripts/start-acedia-llama.ps1"
}
```

`powerShellPath`와 `scriptPath`에는 이 PC의 실제 파일 경로를 입력합니다. 세션의
주소와 모델 ID가 등록과 일치하고 포트에서 연결을 거부하면 Acedia가 스크립트를
백그라운드에서 실행합니다. 스크립트는 서버 준비를 확인한 뒤 종료해야 합니다.
Acedia는 모델 목록을 다시 확인한 뒤 세션을 엽니다. 같은 연결을 동시에 열면 한
번의 시작 결과를 공유합니다. 등록 파일을 제거하면 자동 시작을 해제합니다.

메시지와 모델 응답은 기존 Qwen 채팅 기록에서 볼 수 있습니다. Qwen Code의 승인
모드와 대화 기록 경로는 계속 해당 세션의 기존 설정을 사용합니다.

## 로컬 API와 MCP

인증된 `POST /integration/v1/workspace/session-settings`와
`acedia_session_settings`는 같은 설정을 읽고 저장합니다.

- `{ "sessionId": "…" }`로 읽습니다. 로컬 Qwen 세션의 `qwenLocalModel`은 주소와 모델 ID 또는 `null`입니다.
- 저장할 때 `qwenLocalModel`에 `{ "baseUrl": "http://127.0.0.1:8080/v1", "model": "model-id" }`를, `expectedQwenLocalModel`에 조회한 기존 값을 넣습니다. `qwenLocalModel: null`로 해제할 수 있습니다.
- `probeQwenLocalModel: true`와 `sessionId`로 저장한 연결을 확인합니다. `connection`에 광고한 모델 목록과 결과가 표시됩니다. 주요 실패 값은 `unreachable`, `http-error`, `invalid-model-list`, `model-not-found`입니다.
- `qwenLocalModelAutoStart`는 이 PC에 해당 연결의 시작 스크립트가 등록되어 있는지 표시합니다. 조회 및 연결 검사 요청으로는 서버를 시작할 수 없습니다.
- 로컬 Dashboard의 `GET /api/chat?id=<sessionId>`에서 같은 세션의 응답과 대화 수명주기를 확인할 수 있습니다.

## 실제 GGUF 검증

2026-12-12 Windows에서 Qwen Code 0.25.1, llama-server b13171 CUDA 12.4,
`qwen3.5:9b-q4_K_M`을 사용했습니다. 서버를 loopback, 컨텍스트 4,096, 슬롯 하나로 열어
`GET /health`와 `GET /v1/models`를 확인했습니다.

`app/scripts/qwen-local-model-smoke.mjs`는 격리 레지스트리에 Qwen 세션을 생성하고,
인증된 세션 설정 API로 연결을 저장한 뒤 실제 Windows ConPTY에서 시작합니다.
일반 Dashboard 채팅 전송으로 고유한 테스트 문장을 입력하고, Qwen 요청과
llama-server의 스트리밍 응답, 같은 Acedia 세션의 채팅 기록과 `idle` 상태를 대조합니다.
이어 응답하지 않는 포트로 바꿔 `unreachable`과 시작 오류를 확인합니다.
실제 모델 검사는 모의 모델을 사용하는 `qwen-chat-cli-smoke.mjs`와 별도입니다.

실제 실행에서 로컬 MCP로 저장값과 연결 상태를 다시 확인했습니다. 일반 채팅으로 보낸
`ACEDIA_GGUF_EE513791` 표식을 llama-server가 응답에 반환했습니다. 사용량은 입력
3,791토큰, 출력 54토큰이었으며 같은 세션의 채팅 기록과 `idle` 상태를 확인했습니다.
검증에 사용한 모델 서버와 터미널은 종료했습니다.

검증 스크립트에는 실행 중인 모델의 `ACEDIA_LOCAL_QWEN_URL`, `ACEDIA_LOCAL_QWEN_MODEL`,
상세 로그의 `ACEDIA_LOCAL_QWEN_SERVER_LOG`, 결과를 저장할 폴더의
`ACEDIA_LOCAL_QWEN_RESULTS`, 아직 없는 격리 프로젝트 경로의 `ACEDIA_LOCAL_QWEN_WORKSPACE`가 필요합니다.
`app/`에서 `node scripts/qwen-local-model-smoke.mjs`로 실행하면 `verified.json`을 기록합니다.

Qwen Code의 기본 시스템 지침, 프로젝트 문맥, 도구 스키마가 4,096을 넘을 수 있습니다.
4,096 검증에는 스크립트에 있는 짧은 시스템 프롬프트와 축소한 도구 목록을 사용했습니다.
일반 프로젝트에서 기존 프롬프트와 도구를 사용하려면 서버 컨텍스트를 그 크기에 맞춰야 합니다.
