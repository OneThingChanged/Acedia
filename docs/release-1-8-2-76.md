---
type: Release
title: Acedia 1.8.2.76
status: ready
last_updated: 2026-12-14
---

## 한국어

- 데스크톱 채팅에서 커서 위치에 [Image1] 같은 이미지 태그가 들어갑니다. Remote에서는 첨부 이미지를 확대하고, 두 화면 모두 대기 메시지를 입력창으로 되가져와 수정할 수 있습니다.
- 로컬 Codex와 Claude 세션이 작업을 마치고 입력창이 비면 재시작 없이 모델과 추론 강도를 변경할 수 있습니다. Codex의 기존 Fast 설정은 유지됩니다.
- Codex의 새 폴더 신뢰 안내를 인식하고, 실행 중인 부모와 동일한 로컬 폴더를 상속한 하위 세션의 확인을 자동화했습니다.
- 설정을 열 때 다른 탭의 조회를 미루고 대화 통계를 별도 스레드에서 집계합니다.
- 메시지가 1,000건 또는 16 MiB를 초과하면 읽은 기록을 보관합니다. 그래도 기준을 초과하면 대기열을 SQLite로 전환합니다. 전환된 메시지 저장소는 1.8.2.73 이상에서 열어야 합니다. 이전에 저장이 거부된 메시지는 자동 재전송되지 않습니다.
- 기존 Android 앱 1.8.2.55를 포함합니다.

## English

- Insert numbered image tags at the cursor in desktop chat, enlarge Remote attachment previews and return queued messages to the editor on both surfaces.
- Change models and reasoning effort in idle local Codex and Claude sessions without restarting. Codex keeps its current Fast setting.
- Recognize the updated Codex folder prompt and confirm matching inherited local folders for child sessions with a running parent.
- Defer settings queries until their tabs open and count conversation records off the main thread.
- Archive read messages above 1,000 entries or 16 MiB. If the queue still exceeds either threshold, it moves to SQLite and requires Acedia 1.8.2.73 or later. Previously rejected messages are not resent.
- Includes Android app 1.8.2.55.
