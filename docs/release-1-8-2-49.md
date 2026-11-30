---
type: Release
title: Acedia 1.8.2.49
status: published
last_updated: 2026-12-01
---

# Acedia 1.8.2.49

- 하단바의 Codex·Claude 메뉴에서 계정별 5시간·주간 한도를 확인하고 새 세션의 기본 계정을 선택할 수 있습니다. Codex 계정 분산을 켜면 계정 직접 선택, 자동 배정, 시작할 때 묻기를 같은 메뉴에서 사용할 수 있습니다.
- 프로젝트 보드를 **새 창에서 열기**로 분리할 수 있습니다. 워크보드의 세션 카드를 더블클릭하면 해당 대화가 열립니다. 부모 카드를 한 번 클릭하면 자식 세션을 접거나 펼칩니다.
- Google 도구는 Antigravity CLI를 사용합니다. 이전 Gemini 기본 선택은 새 세션에서 Antigravity로 이어집니다. 기존 Gemini 대화 기록은 보존됩니다.
- Windows 설치 파일에는 서명을 검증한 Android APK 1.8.2.42가 포함됩니다.

## English

- Use the Codex and Claude menus in the status bar to check five-hour and weekly quotas and choose the account for new sessions. With Codex account routing enabled, the same menu offers a specific account, automatic assignment, and a prompt at launch.
- Use **Open in new window** in the Project Board header to detach the board. Double-click a session card on the Work board to open its conversation. Single-click a parent card to fold or unfold its child sessions.
- Google sessions use Antigravity CLI. A saved Gemini preference selects Antigravity for new sessions. Existing Gemini conversation records are preserved.
- The Windows installer bundles the signature-verified Android APK 1.8.2.42.

## 검증

- 제품 커밋 `97e08924088dd0a5706883e87ab613c206cd7dcf`의 Windows Standard EXE를 2026-12-01 00:33:27 KST에 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.49)
- GitHub 러너는 독립 Android APK 자산을 찾지 못했습니다. 1.8.2.48의 공개 EXE에 포함된 APK와 SHA-256이 일치하는 1.8.2.42 APK의 서명을 검증해 로컬에서 같은 제품 커밋을 빌드했습니다.
- 전체 289개 파일·2,443개 테스트, 의존성 감사, TypeScript·Vite·NSIS 빌드, 패키지 브리지·Dashboard·수명주기 검사를 통과했습니다. 패키지의 렌더러와 제품 버전을 빌드 산출물에 대조했습니다.
- 업데이터는 1.8.2.48과 1.8.2.47에서 1.8.2.49를 감지했습니다. 공개 자산 세 개의 크기와 SHA-256이 로컬 빌드와 일치했고, 내려받은 EXE의 NSIS CRC·내부 압축 파일·설치 프로그램 시작 검사도 통과했습니다. Authenticode는 `NotSigned`이며 검증은 설치 시작 단계까지 진행했습니다.
