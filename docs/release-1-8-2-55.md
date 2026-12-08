---
type: Release
title: Acedia 1.8.2.55
status: published
last_updated: 2026-12-08
---

# Acedia 1.8.2.55

- Android에서 `/acedia` 같은 하위 경로로 연결할 때 영상 다운로드에도 로그인 정보를 전달합니다.
- Claude 사용량을 새로고침하면 서버가 비활성으로 보고한 한도를 지웁니다. 계정 전체 한도가 만료되었거나 비활성일 때 하단바에 현재 계정의 활성 모델 한도를 표시합니다.
- Windows 설치 파일에는 같은 버전의 서명된 Android APK가 포함됩니다.

## English

- Android downloads carry the login cookie when Remote is hosted under a path such as `/acedia`.
- Refreshing Claude usage clears limits the server reports as inactive. The status bar shows an active model limit for the current account when its account-wide quota has expired or is inactive.
- The Windows installer bundles the signed Android APK for the same version.

## 검증

- 제품 커밋 `be5505d3ce8f9f8cb23e776b353c1fbe3ab67fde`의 Windows EXE와 Android APK를 2026-12-08 20:42:15 KST에 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.55)
- Windows 테스트 2,477개와 Android 테스트 29개가 통과했습니다. 만료된 Claude 5시간 한도 60%가 비활성 응답 뒤 사라지고 같은 계정의 Fable 주간 99%가 선택되는 사례를 검증했습니다.
- 패키지 브리지, Dashboard, 수명주기와 로그인한 `/acedia/downloads/Acedia-Mobile.apk` 응답을 검사했습니다. 내장 APK와 공개 APK의 원본 바이트가 일치했습니다.
- 1.8.2.53에서 업데이트를 감지했습니다. 공개 자산 네 개의 SHA-256, EXE의 NSIS CRC와 시작 동작, APK의 기존 릴리스 서명과 versionCode 25를 확인했습니다. Windows EXE의 Authenticode 상태는 `NotSigned`입니다.
- Android 실기기 설치와 영상 저장은 별도 확인입니다.
