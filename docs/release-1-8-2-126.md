---
type: Release
title: Acedia 1.8.2.126
status: ready
last_updated: 2026-12-31
---

## 한국어

- Claude Code에서 모델, 사용량, 도구 내역이 여러 줄로 늘어나면 입력창이 비어 있어도 메시지가 대기열에 남던 문제를 수정했습니다. 작성 중인 글이나 승인 요청이 있으면 자동 전달은 계속 기다립니다.
- Claude가 같은 대화로 다시 시작되는 동안 아직 전송하지 않은 요청을 보관합니다. 대화가 바뀌거나 이전 전송 결과가 불확실하면 자동으로 다시 보내지 않습니다.
- 수신함 조회에서 세션 전체 대기 건수와 현재 대화에서 일괄로 읽을 수 있는 건수를 구분합니다. 세션 상태 조회에서는 입력창을 인식하지 못한 이유도 확인할 수 있습니다.
- Claude 세션을 실행하는 PC에서 Acedia를 업데이트하세요. 복원할 때 기존 대화를 선택하고, 작성 중인 입력을 마친 뒤 대기 중인 요청의 전달 상태를 확인하세요.

## English

- Fixed a delivery stall when Claude Code displays several lines of model, usage and tool information below an empty input box. Automatic delivery still waits for drafts and approval prompts to clear.
- Acedia keeps unsent requests queued while Claude restarts the same conversation. It avoids automatic resends when the conversation changes or the previous delivery outcome is uncertain.
- Inbox queries now distinguish the session queue count from the number of messages available for batch reading in the current conversation. Session status also reports why an input box could not be recognized.
- Update Acedia on the PC running Claude. Restore the same conversation, finish any draft, then check delivery status before sending another request.
