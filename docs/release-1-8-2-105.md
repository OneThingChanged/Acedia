---
type: Release
title: Acedia 1.8.2.105
status: ready
last_updated: 2026-12-24
---

## 한국어

- 여러 터미널에서 출력이 몰릴 때 백그라운드 처리 시간을 나누고 사용 중인 터미널 입력을 우선합니다.
- Acedia가 실행한 로컬 Codex와 Claude CLI 세션은 대기 메시지를 발신자별로 조회하고 한 번에 최대 20건의 원문을 가져올 수 있습니다. 검토한 항목을 일괄 읽음 처리하면 원문은 보존하고 해당 항목의 개별 알림을 생략합니다.
- 묶음 조회를 사용하지 않으면 기존 순차 전달이 유지됩니다. 업데이트 후 기존 CLI에 새 MCP 도구가 보이지 않으면 해당 세션을 다시 여세요.
- 데스크톱 세션 시작과 터미널 출력 복구, Remote 세션 편집과 실시간 연결, 파일 및 서버 명령 처리를 기능별로 분리했습니다.

## English

- Prioritize interactive terminals and share background processing time when many sessions produce output.
- Local Codex and Claude CLI sessions launched by Acedia can preview waiting handoffs by sender and retrieve up to 20 originals at once. Acknowledging reviewed messages preserves their text and skips separate notifications for those items.
- Sequential delivery remains available. Reopen existing CLI sessions if the new MCP tools are missing after updating.
- Separated desktop session startup, terminal recovery, Remote editing and streaming, and host command handlers.
