---
type: Release
title: Acedia 1.8.2.64
status: published
last_updated: 2026-12-12
---

# Acedia 1.8.2.64

- 로컬 Qwen 세션마다 OpenAI 호환 서버 주소와 모델 ID를 지정할 수 있습니다. 고급 실행 설정에서 저장하면 다음 시작에 적용되며, 로컬 API와 MCP에서도 조회·저장·연결 확인이 가능합니다.
- 데스크톱, Remote, Dashboard에서 즉시 채팅을 보낼 때 대기 중인 로컬 Codex·Claude 터미널의 초안을 지우고 빈 입력란을 확인한 뒤 전송합니다.
- Windows 설치 파일에는 서명을 검증한 기존 Android APK 1.8.2.55가 포함됩니다.

## English

- Configure a local OpenAI-compatible server and model ID per Qwen session. Saved settings apply at the next start. The local API and MCP support reading, saving, and checking the connection.
- Immediate sends from Desktop, Remote, and Dashboard chat clear a verified draft in an idle local Codex or Claude terminal and confirm the composer is empty before sending.
- The Windows installer bundles the existing signature-verified Android APK 1.8.2.55.

## 검증

- 제품 커밋 `fbc384e95fe6f8dfaf4d93871fdd6ac42f26c829`의 Windows EXE를 2026-12-12 03:50:03 KST에 안정 릴리스로 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.64)
- Windows 테스트 2,522개와 패키지 브리지·Dashboard·수명주기 검사를 통과했습니다. Windows 데브앱에서 실제 로컬 Qwen의 응답, 저장된 채팅 기록, MCP 설정 저장, 미기동 주소의 연결 실패를 검증했습니다.
- 설치 패키지에 두 변경이 반영됐고 로그인 상태에서 `/acedia/downloads/Acedia-Mobile.apk`가 검증된 APK를 반환하는 것을 확인했습니다.
- `1.8.2.62`와 `1.8.2.61`에서 업데이트를 감지했습니다. 공개 자산 세 개의 SHA-256과 공개 설치 파일의 NSIS CRC·압축 내용·시작을 검증했습니다. EXE의 Authenticode 상태는 `NotSigned`입니다.
