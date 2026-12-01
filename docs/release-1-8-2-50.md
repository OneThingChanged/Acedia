---
type: Release
title: Acedia 1.8.2.50
status: published
last_updated: 2026-12-01
---

# Acedia 1.8.2.50

- 대기 중인 로컬 Codex·Claude로 작업을 전달할 때 사용자가 허용하면 터미널 입력창의 초안을 비울 수 있습니다. 같은 요청 키로 기존 메시지를 이어서 전달하며, 질문이나 승인을 기다리는 동안에는 하달을 보류합니다.
- 데스크톱과 Remote 채팅에서 Claude의 모델과 effort를 같은 세션에 바로 적용할 수 있습니다. Claude가 입력 대기 상태일 때 변경할 수 있으며, 계정 기본값은 보존합니다.
- Remote 이미지 뷰어에 펜 색상, 굵기, 되돌리기를 추가했습니다. 편집한 이미지를 새 PNG로 채팅 작성창에 첨부할 수 있습니다.
- 세션 관리 MCP에서 세션을 검색하고, 유휴 세션을 기존 대화로 재시작하고, 승인된 비활성 세션의 등록을 삭제할 수 있습니다.
- Windows 설치 파일에는 서명을 검증한 Android APK 1.8.2.42가 포함됩니다.

## English

- With the user's authorization, clear a pending terminal draft before delivering a handoff to an idle local Codex or Claude session. Retrying the original request key reuses the queued message. Questions and approvals pause delivery.
- Apply Claude model and effort changes to the same session from desktop and Remote chat. The session can receive these changes when it is idle, and account defaults are preserved.
- Draw in the Remote image viewer with adjustable pen color and width, undo strokes, and attach the result to the chat draft as a new PNG.
- The session management MCP can search sessions, restart idle sessions in the same conversation, and remove the registration of an approved inactive session.
- The Windows installer bundles the signature-verified Android APK 1.8.2.42.

## 검증

- 제품 커밋 `df6575930cc8fa58c20d17446adc8223268cb163`의 Windows Standard EXE를 2026-12-01 21:33:09 KST에 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.50)
- 전체 291개 파일·2,465개 테스트, 프로덕션 의존성 감사, TypeScript·Vite·NSIS 빌드, 패키지 브리지·Dashboard·수명주기 검사를 통과했습니다. 패키지의 제품 버전과 변경 파일을 빌드 소스에 대조했습니다.
- 업데이터는 1.8.2.49와 1.8.2.48에서 새 릴리스를 감지했습니다. 공개 자산 세 개의 크기와 SHA-256이 로컬 산출물과 일치했습니다. 공개 EXE의 NSIS CRC·내부 압축 파일·설치 프로그램 시작 검사를 통과했습니다.
- Windows EXE의 Authenticode 상태는 `NotSigned`입니다. 설치 검증 범위는 설치 프로그램 시작까지입니다.
