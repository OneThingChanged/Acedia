---
type: Release
title: Acedia 1.8.2.53
status: published
last_updated: 2026-12-06
---

# Acedia 1.8.2.53

- 사이드바의 **Active** 목록에서 작업 중인 하위 세션이 있는 그룹을 **작업 중** 구역에 표시합니다. 꺼져 있거나 오래전에 열었던 부모 아래에서도 진행 중인 세션을 찾기 쉽습니다.
- Windows 설치 파일에는 서명을 검증한 Android APK 1.8.2.42가 포함됩니다.

## English

- The sidebar's **Active** list puts groups with working child sessions in the **Working** section. Running work stays easy to find under a stopped or older parent.
- The Windows installer bundles the signature-verified Android APK 1.8.2.42.

## 검증

- 제품 커밋 `d803d831a5753c1a2ca4c453d06ddfb5125ee4a4`의 Windows Standard EXE를 2026-12-06 22:41:32 KST에 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.53)
- 테스트 파일 291개에서 검사 2,474개가 통과했습니다. PTY, 패키지 브리지, Dashboard, 수명주기 검사도 통과했고 패키지의 화면 파일 30개가 로컬 빌드와 일치했습니다.
- 1.8.2.48과 1.8.2.52 기준으로 업데이트를 감지했습니다. 공개 자산 세 개의 크기와 SHA-256이 로컬 산출물과 일치했고, 공개 EXE의 NSIS CRC, 압축 파일, 설치 프로그램 시작 검사를 통과했습니다.
- Windows EXE의 Authenticode 상태는 `NotSigned`입니다. 설치 검증 범위는 설치 프로그램 시작까지입니다.
