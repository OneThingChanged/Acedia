---
type: Release
title: Acedia 1.8.2.118
status: ready
last_updated: 2026-12-26
---

## 한국어

- **설정 → 계정 및 분산 → Codex → API 키 추가**에서 OpenAI 프로젝트 키를 이름별로 등록할 수 있습니다. 등록해도 기존 로그인과 새 세션 기본값은 유지됩니다.
- 새 로컬 세션을 만들 때 **Codex 계정**에서 키를 선택하세요. 기존 세션은 비활성화한 뒤 세션 속성에서 계정을 변경하고 다시 열면 됩니다. 하단 계정 메뉴에서는 새 세션의 기본 계정을 바꿀 수 있습니다.
- **API 키 · 종량제** 계정은 자동 분산에서 제외됩니다. 직접 선택한 세션과 이 계정을 상속한 하위 세션의 사용료는 해당 키의 OpenAI 프로젝트에 청구됩니다. ChatGPT 구독과 별도입니다.
- 키는 Codex CLI를 통해 이 PC의 자격 증명 저장소에 저장됩니다. 등록할 때 유료 요청을 보내지 않으며 실제 API 접근 권한과 결제 상태는 첫 요청 때 확인됩니다. Acedia에서 계정을 삭제하면 로컬 키가 지워집니다. 발급된 키를 폐기하려면 [OpenAI Platform](https://platform.openai.com/api-keys)에서 삭제하세요.

## English

- Register named OpenAI project keys in **Settings → Accounts & routing → Codex → Add API key**. Adding a key leaves your existing login and new-session default unchanged.
- Choose a key in **Codex account** when creating a local session. To switch an existing session, deactivate it, change the account in session properties and reopen it. The status bar account menu sets the default for new sessions.
- **API key · pay as you go** accounts are excluded from automatic routing. Sessions using a key and child sessions inheriting it bill the key’s OpenAI project separately from ChatGPT.
- Codex CLI saves the key in the system credential store. Registration sends no billable request. API access and billing are checked on first use. Removing the account clears the local key. To revoke the key, delete it on [OpenAI Platform](https://platform.openai.com/api-keys).
