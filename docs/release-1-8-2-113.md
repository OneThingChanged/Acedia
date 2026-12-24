---
type: Release
title: Acedia 1.8.2.113
status: ready
last_updated: 2026-12-25
---

## 한국어

- 실행 중인 로컬 Codex·Claude 세션 목록을 1분마다 저장하고 정상 종료할 때도 갱신합니다. 마지막으로 저장에 성공한 기록 1개만 유지합니다. 원본 대화는 그대로 두며 전송 전 입력과 터미널 화면은 저장하지 않습니다.
- 앱을 다시 시작하면 프로젝트별 트리에서 복구할 세션을 선택하세요. 부모만 선택하거나 하위 세션을 한 번에 고를 수 있습니다. 대화만 여는 것이 기본이며, 이전 작업을 계속하려면 확인 단계에서 해당 세션의 **작업 이어가기**를 체크하세요.
- **나중에**를 선택했다면 최근 대화 옆 시계 아이콘으로 다시 열 수 있습니다. 다른 세션을 실행해 새 기록이 저장되면 이전 복구 목록은 교체됩니다.
- 데스크톱과 Remote에서 음성을 받아쓴 뒤 초안을 검토할 수 있습니다. 데스크톱 상단의 **음성 명령**에서 로컬 Whisper 인식 결과와 명령을 확인하고 실행할 수 있습니다. 첫 사용 시 모델 다운로드가 필요합니다.
- 프로젝트 보드 안에서 **일감**을 바로 열고 상태별로 확인할 수 있습니다. 보드가 숨겨진 동안 갱신을 줄였으며, Codex에서 확인한 이미지의 하위 폴더 경로 처리를 개선했습니다.

## English

- Acedia saves the list of live local Codex and Claude sessions every minute and on full exit. Only the latest successful checkpoint is kept. Original conversations remain intact. Unsent input and terminal scrollback are excluded.
- On startup, choose sessions from the project tree. Select a parent independently or select its children together. Sessions open without a new instruction by default. Check **Continue work** during review to resume a task.
- After choosing **Later**, use the history button next to Recent conversations. The next save of live sessions replaces the recovery list.
- Review dictation drafts on desktop and Remote. Use **Voice commands** on desktop to check local Whisper recognition and confirm commands. The first use requires a model download.
- Browse issues by status directly in the project board. Hidden boards do less background work. Image links from Codex now handle nested folders more reliably.
