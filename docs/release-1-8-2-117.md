---
type: Release
title: Acedia 1.8.2.117
status: ready
last_updated: 2026-12-26
---

## 한국어

- **설정 → 계정 및 분산**에서 Codex와 Claude 계정을 추가하고 새 세션의 기본 계정을 선택할 수 있습니다. 기존 세션의 계정은 그대로 유지됩니다.
- 로컬 Claude 세션마다 서로 다른 계정을 지정하거나 **자동 분산**을 선택할 수 있습니다. 자동 분산은 기본적으로 꺼져 있습니다. 켜면 사용 한도와 실행 중인 세션 수를 고려해 계정을 배정합니다. 한도 오류로 작업이 중단되면 최근 대화 일부가 다른 계정의 새 대화로 전달될 수 있습니다. 한 계정 안에서만 작업하려면 계정을 직접 지정하세요.
- **Remote와 대시보드**에서 소유자는 계정별 남은 한도와 분산 상태를 확인할 수 있습니다. Claude의 웹 계정 선택을 켜면 새 로컬 세션에 계정을 지정할 수 있습니다. 로그인은 Acedia가 실행 중인 PC에서 완료하세요.
- 계정 카드에서 **배정된 세션**을 펼치면 프로젝트와 세션 이름이 보입니다. Remote와 대시보드에서는 이름을 눌러 해당 대화로 이동할 수 있습니다.

## English

- Add Codex and Claude accounts and choose a default for new sessions in **Settings → Accounts & routing**. Existing sessions keep their current assignments.
- Assign different logins to simultaneous local Claude sessions or opt into **Automatic routing**. Routing is off by default. It considers quota usage and active sessions. If a quota error interrupts a task, recent conversation context may be handed to a new conversation under another login. Choose a fixed login to keep work within one account.
- **Remote and Dashboard** now show owners quota and routing status by account. Enable Claude account selection on the web to choose a login for new local sessions. Complete sign-in on the host PC.
- Expand **Assigned sessions** on an account card to see projects and sessions. In Remote and Dashboard, select a session name to open its conversation.
