---
type: Release
title: Acedia 1.8.2.121
status: ready
last_updated: 2026-12-29
---

## 한국어

- Remote 채팅에서 Claude의 입력줄이 비어 있어도 전송이 막히는 문제를 개선했습니다. 커서 위치와 짧은 상태줄을 인식하고, 화면을 다시 그리는 동안 전송 준비 상태를 최대 세 번 재확인합니다. 기다리는 중에 새 입력이나 질문이 나타나면 전송을 멈춥니다.
- Windows 상태 표시줄과 리소스 관리자에서 **전용 RAM**과 **전용 커밋**을 함께 볼 수 있습니다. 프로젝트와 세션은 전용 RAM 사용량 순으로 표시됩니다. 계정 분산으로 실행한 Codex 서버와 하위 도구도 해당 세션에 포함됩니다.
- 창이 숨겨진 동안 리소스 조회를 멈추고, 리소스 관리자가 닫혀 있으면 화면에 합계만 전달합니다.
- 업데이트 전에 열어 둔 Remote 탭은 새로고침해 주세요.

## English

- Fixed cases where Remote chat could block a message to Claude even with an empty input line. Acedia recognizes more cursor positions and compact status lines and checks readiness up to three more times during a redraw. New input or a question stops the pending send.
- The Windows status bar and Resource Manager now show **private RAM** and **private commit** together. Projects and sessions are sorted by private RAM. Routed Codex servers and their tools count toward the session that launched them.
- Hidden windows pause resource polling. The status bar receives only totals when Resource Manager is closed.
- Refresh any Remote tabs that were open before updating.
