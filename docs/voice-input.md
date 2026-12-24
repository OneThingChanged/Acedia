---
type: Product Behavior
title: "Acedia 한국어 음성 입력"
description: "데스크톱과 Remote에서 한국어 음성을 초안으로 받아쓰고 대상 세션을 검토하는 방법"
tags: [desktop, remote, speech, sessions]
status: stable
last_updated: 2026-12-24
stale_after: 2027-03-31
sources:
  - id: voice-panel
    resource: ../app/electron/remote-pwa/voice-panel.js
    title: "공통 음성 설정과 초안 확인"
  - id: dictation
    resource: ../app/electron/remote-pwa/dictation.js
    title: "녹음과 순차 인식"
  - id: segmenter
    resource: ../app/electron/remote-pwa/speech-segments.js
    title: "음성 구간 감지와 용어 및 세션 이름 처리"
  - id: speech-engine
    resource: ../app/electron/services/speech-engine.mjs
    title: "PC 인식 대기열"
  - id: speech-worker
    resource: ../app/electron/services/speech-worker.mjs
    title: "CPU 인식 모델"
  - id: voice-api
    resource: ../app/electron/services/remote-workspace-api.mjs
    title: "Remote 음성 변환 API"
---

# 한국어 음성 입력

데스크톱 채팅과 Remote 입력창에서 마이크 버튼을 누르고 말한 뒤 다시 누릅니다. 키보드에서는 입력창에 커서를 두고 **Alt+V**를 누른 채 말한 후 키를 놓습니다. 첫 사용 시 마이크 권한을 허용하고 모델 다운로드가 끝날 때까지 기다리세요. Remote에서 마이크를 쓰려면 HTTPS 또는 localhost로 접속해야 합니다.

말을 잠시 멈추면 인식한 문장이 미리보기에 차례대로 표시됩니다. **입력 완료**를 누르면 마지막 구간까지 처리해 입력창에 넣습니다. 전송은 직접 합니다. **취소**를 누르거나 녹음 중 다른 세션으로 전환하면 진행 중인 받아쓰기를 버립니다. 변환에 실패한 경우 같은 구간을 다시 시도하거나 인식된 부분만 입력할 수 있습니다.

## 인식 위치와 용어 설정

마이크 옆 화살표로 설정을 엽니다. 모델은 처음 필요할 때 내려받으므로 인터넷 연결과 저장 공간이 필요합니다.

| 선택 | 처리 위치 | 모델 다운로드 |
| --- | --- | --- |
| 빠르게 · Base | Acedia가 실행 중인 PC의 CPU, 데스크톱 기본값 | 약 80 MB |
| 정밀 · Small | 같은 PC의 CPU, 더 큰 모델로 변환 | 약 250 MB |
| 현재 기기 | 브라우저의 Whisper Base, Remote 기본값 | 약 80 MB |

Remote에서 PC 처리를 선택하면 해당 탭에서 녹음한 구간이 연결된 Acedia PC로 전달됩니다. 페이지를 다시 열면 현재 기기 모드로 돌아갑니다. 인식기는 오디오를 파일로 저장하지 않습니다. 취소 전에 이미 PC로 보낸 구간은 변환이 끝날 수 있으며 취소한 결과는 입력창에 반영되지 않습니다. 기기에서 직접 인식할 때도 최종 전송한 텍스트에는 기존 채팅 정책이 적용됩니다.

**개발 용어 보정**을 켜면 유니티, 언리얼 엔진, 아케디아, 코덱스, 엠씨피 등의 표기를 정리합니다. 개인 용어는 한 줄에 `피아이 = PI`처럼 적습니다. 저장한 용어는 같은 브라우저 또는 데스크톱 프로필의 세션에서 공유합니다. 보정은 이미 인식한 문장에 적용하며 모델을 다시 학습시키지 않습니다.

## 다른 세션에 초안 열기

“피아이 유니티 개발한테 전투 검토 부탁해”처럼 받는 사람을 앞에 붙여 말합니다. 같은 프로젝트에서 이름이 일치하는 다른 세션이 하나일 때만 대상과 편집 가능한 초안이 나타납니다. **대상 초안 열기**를 누르면 기존 초안 끝에 내용을 추가합니다. **여기에 입력**을 선택하면 편집한 본문을 현재 입력창에 넣습니다. 대상이 없거나 여럿이면 전체 문장이 현재 입력창에 남습니다.

## 제한과 검증

- 16 kHz 모노 오디오를 20 ms 단위로 검사하고 약 680 ms 동안 발화가 없거나 14초가 지나면 구간을 나눕니다. 한 번에 최대 5분이며 변환 대기 구간이 6개에 이르면 녹음을 마치고 남은 내용을 처리합니다.
- PC 인식기는 앱당 한 프로세스에서 요청을 순서대로 실행합니다. 모델을 바꾸면 이전 모델을 해제합니다. 마지막 작업 후 2분이 지나면 인식기를 종료합니다. 현재 기기 모드의 브라우저 워커는 약 1분 동안 재사용됩니다.
- 데스크톱은 작업창의 `voice_transcribe`와 `voice_sessions`를 사용합니다. Remote는 같은 출처의 `POST /api/voice/transcribe`로 세션 ID, 모델과 Base64 인코딩한 16비트 PCM을 보냅니다. 이 경로는 변환한 텍스트만 반환합니다.
- `app/`에서 `npx vitest run electron/remote-pwa/dictation.test.mjs electron/services/speech-engine.test.mjs electron/services/remote-workspace-api.test.mjs`로 녹음 종료, 중복 방지, 재시도, 세션 분리, 요청 검증을 확인할 수 있습니다.
