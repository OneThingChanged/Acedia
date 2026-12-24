---
type: Release
title: Acedia 1.8.2.101
status: ready
last_updated: 2026-12-24
---

## 한국어

- Remote에서 Claude Code 질문 양식을 인식하고, 답변 전송에 실패했을 때 안전하게 다시 시도할 수 있도록 개선했습니다.
- 설정 → 에이전트 → Claude Desktop · MCP에서 로컬 프로젝트를 연결할 수 있습니다. Node.js가 필요합니다. 같은 연결을 쓰는 대화는 수신함을 공유하며, 답장은 MCP로 조회합니다.
- Codex, Claude CLI, Claude Desktop에서 자신이 보낸 대기 메시지를 조회하고 개별 취소, 대상별 일괄 삭제, 재시도할 수 있습니다. 일괄 삭제는 지정한 순번까지만 적용하며 전송 중인 메시지는 건너뜁니다.

## English

- Remote recognizes Claude Code question forms and supports safe retries for failed answers.
- Register a local project in Settings → Agents → Claude Desktop · MCP. Requires Node.js. Chats using the same connector share a mailbox. Retrieve replies through MCP.
- Codex, Claude CLI and Claude Desktop can inspect, cancel, clear and retry their own queued messages. Clearing applies through a specified sequence for one destination and skips messages in flight.

## 검증

- 302개 테스트 파일에서 2,596개 검사 통과. Windows EXE 전용 릴리스.
