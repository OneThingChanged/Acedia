---
type: Release
title: Acedia 1.8.2.61
status: published
last_updated: 2026-12-11
---

# Acedia 1.8.2.61

- 데스크톱과 Remote 채팅에서 반복되던 추론 요약과 도구 실행 기록을 답변마다 접힌 작업 내역 한 줄로 모았습니다.
- 작업 중 상태는 계속 표시됩니다. 도구 실행에 오류가 있으면 작업 내역을 펼치기 전에 오류 건수를 볼 수 있습니다.
- Windows 설치 파일에는 서명을 검증한 Android APK 1.8.2.55가 포함됩니다.

## English

- Desktop and Remote chat group reasoning summaries and tool activity into one collapsed section per reply.
- Live work status remains visible, and the collapsed section shows the number of tool errors.
- The Windows installer bundles the signature-verified Android APK 1.8.2.55.

## 검증

- 제품 커밋 `a15544e82696b49d5cb4102f2df8e5f71e00189d`의 Windows EXE를 2026-12-11 13:13:07 KST에 안정 릴리스로 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.61)
- Windows 테스트 2,501개와 패키지 브리지·Dashboard·수명주기 검사가 통과했습니다. 데스크톱과 Remote의 채팅 변경 및 기존 APK의 해시가 패키지에 반영됐음을 확인했습니다.
- `1.8.2.60`과 `1.8.2.57`에서 업데이트를 감지했습니다. 공개 자산 세 개의 SHA-256과 공개 EXE의 NSIS CRC·압축 내용·시작 검사를 확인했습니다. EXE의 Authenticode 상태는 `NotSigned`입니다.
