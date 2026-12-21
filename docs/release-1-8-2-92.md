---
type: Release
title: Acedia 1.8.2.92
status: verified
last_updated: 2026-12-21
---

## 한국어

- 데스크톱 채팅에서 바로 보내거나 대기열에서 전송할 때 로컬 Codex와 Claude의 입력란에 남은 초안을 지우고 채팅 내용을 보냅니다. **대기열이 전송되는 시점에 남아 있는 터미널 초안도 삭제됩니다.**
- Codex에서 한글과 여러 줄로 된 초안을 더 정확히 감지합니다. 작업 중이거나 승인을 기다리는 입력란은 지우지 않습니다. 전송 여부가 불확실하면 중복을 막기 위해 대기열을 멈춥니다.
- Remote의 Active 탭에서 실행 중인 대기 세션과 하위 세션을 볼 수 있습니다. 별표로 즐겨찾기를 관리하고 데스크톱과 같은 목록을 확인할 수 있습니다. 세션 목록을 갱신할 때 반복 계산도 줄였습니다.

## English

- Immediate and queued desktop chat messages now clear a recognized draft in an idle local Codex or Claude terminal before sending. **This discards unsent terminal text present when the queue drains.**
- Codex detects multiline drafts and Korean text more reliably. Active work and approval prompts are protected. Unconfirmed submissions pause the queue to prevent duplicates.
- Remote now shows live idle sessions and their live idle children in Active. Star sessions to share Favorites with the desktop. Session list updates reuse navigation data.

## 검증

- 2,623 automated tests passed. Windows x64 desktop release with the existing signed Android package 1.8.2.55.
- Packaged dashboard and lifecycle smoke checks passed. NSIS CRC, payload and startup verified. The Windows installer is unsigned.
