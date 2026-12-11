---
type: Release
title: Acedia 1.8.2.62
status: published
last_updated: 2026-12-11
---

# Acedia 1.8.2.62

- Remote와 Dashboard 채팅의 예약 대기열에서 자동 갱신 중에도 드래그한 텍스트의 선택 범위를 유지합니다.
- 선택 중 대기열이 바뀌면 메시지는 정상적으로 전송하고, 화면에는 선택을 해제한 뒤 최신 대기열을 표시합니다.
- Windows 설치 파일에는 서명을 검증한 Android APK 1.8.2.55가 포함됩니다.

## English

- Remote and Dashboard chat preserve text selection in the message queue across automatic refreshes.
- Queue delivery continues while text is selected. The displayed queue refreshes when the selection is cleared.
- The Windows installer bundles the signature-verified Android APK 1.8.2.55.

## 검증

- 제품 커밋 `262cd75d575900c7221c19fe51acb580d3d5bcc0`의 Windows EXE를 2026-12-11 23:00:15 KST에 안정 릴리스로 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.62)
- Windows 테스트 2,504개와 패키지 브리지·Dashboard·수명주기 검사가 통과했습니다. 패키지에 선택 범위 수정이 반영됐고 로그인 상태에서 `/acedia/downloads/Acedia-Mobile.apk`가 검증된 APK를 반환하는 것을 확인했습니다.
- `1.8.2.61`과 `1.8.2.60`에서 업데이트를 감지했습니다. 공개 자산 세 개의 SHA-256과 공개 EXE의 NSIS CRC·압축 내용·시작 검사를 확인했습니다. EXE의 Authenticode 상태는 `NotSigned`입니다.
