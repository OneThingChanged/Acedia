---
type: Release
title: Acedia 1.8.2.57
status: published
last_updated: 2026-12-09
---

# Acedia 1.8.2.57

- Remote에서 Claude 질문에 답할 때 긴 한국어 질문과 최신 Claude Code의 답변 검토 화면을 인식해 답변을 제출합니다.
- Remote의 계정 관리에서 Claude 멀티계정을 켜고 계정을 추가할 수 있습니다. 호스트 PC에서 Claude 로그인을 완료하면 새 Remote 세션마다 로그인된 계정을 선택할 수 있습니다.
- 앱에 포함되는 WebSocket 라이브러리의 보안 업데이트를 적용했습니다.
- Windows 설치 파일에는 서명을 검증한 Android APK 1.8.2.55가 포함됩니다.

## English

- Remote submits answers to Claude questions with wrapped Korean text and recognizes the review screen in current versions of Claude Code.
- Enable Claude multi-account in Remote account settings to add profiles. After signing in on the host PC, select a signed-in profile for each new Remote session.
- Updated the bundled WebSocket library with security fixes.
- The Windows installer bundles the signature-verified Android APK 1.8.2.55.

## 검증

- 제품 커밋 `090370b83d0085bfb29819afb9e4046ce08fc06c`의 Windows EXE를 2026-12-09 19:03:26 KST에 안정 릴리스로 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.57)
- Windows 테스트 2,483개와 패키지 브리지·Dashboard·수명주기 검사가 통과했습니다. Claude Code 2.1.334와 모의 모델 서버로 단일 선택, 다중 선택, 직접 입력, 줄바꿈된 긴 한국어 질문의 답변 제출을 확인했습니다.
- 설치 패키지에서 Remote Claude 계정 설정 API와 인증된 `/acedia/downloads/Acedia-Mobile.apk`를 검증했습니다. 내장 APK는 기존 공개 1.8.2.55 APK와 해시가 일치합니다.
- 업데이터에서 1.8.2.55 기준으로 새 버전을 감지했습니다. 공개 자산 세 개의 SHA-256, EXE의 NSIS CRC와 설치 프로그램 시작 검사가 통과했습니다. EXE의 Authenticode 상태는 `NotSigned`입니다.
- 배포용 npm 의존성 감사에서 취약점이 보고되지 않았습니다. 전체 감사에서 보고된 빌드 도구 의존성은 별도 갱신 대상입니다.
