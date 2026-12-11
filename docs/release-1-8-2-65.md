---
type: Release
title: Acedia 1.8.2.65
status: published
last_updated: 2026-12-12
---

# Acedia 1.8.2.65

- Dangerous 모드로 시작한 로컬 Qwen 세션은 `npx`의 패키지 설치 확인을 자동으로 승인합니다. 기존 세션은 업데이트 후 다시 시작하면 적용됩니다.
- Windows에서 Qwen 터미널의 크기가 바뀔 때 이전 응답과 입력줄이 잠시 겹쳐 표시되는 현상을 수정했습니다.
- Windows 설치 파일에는 서명을 검증한 Android APK 1.8.2.55가 포함됩니다.

## English

- Local Qwen sessions started in Dangerous mode automatically confirm `npx` package installs. Restart existing sessions after updating to apply the change.
- Fixed a transient duplicate response and input line when the Qwen terminal resizes on Windows.
- The Windows installer bundles the signature-verified Android APK 1.8.2.55.

## 검증

- 제품 커밋 `ac01e7c2eb12fb680b791670c216042c05061b09`의 Windows EXE를 2026-12-12 04:44:36 KST에 안정 릴리스로 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.65)
- Windows 테스트 2,525개와 패키지 브리지·Dashboard·수명주기 검사를 통과했습니다. 실제 Qwen 0.29.9 실행에서 창 크기 변경 중 중복 입력줄을 재현하고 수정 후 입력줄이 하나로 유지됨을 확인했습니다. 격리된 npm 테스트에서 Dangerous 모드의 자동 승인과 일반 모드의 확인창을 검증했습니다.
- `1.8.2.64`와 `1.8.2.62`에서 업데이트를 감지했습니다. 공개 자산 3개의 SHA-256과 내려받은 설치 파일의 NSIS CRC·압축 내용·시작을 검증했습니다.
- 설치 파일은 압축 수준 5로 빌드했습니다. EXE의 Authenticode 상태는 `NotSigned`입니다.
