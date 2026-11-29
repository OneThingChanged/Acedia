---
type: Release
title: Acedia 1.8.2.47
status: published
last_updated: 2026-11-29
---

# Acedia 1.8.2.47

- 세션을 다시 선택하거나 채팅에서 터미널로 전환할 때 키보드 포커스를 터미널로 되돌립니다. Claude의 `/status` 화면에서 Esc로 닫을 수 있습니다.
- Windows 설치 파일에는 서명을 검증한 Android APK 1.8.2.42가 포함됩니다.

## English

- Terminal focus returns when you reselect a session or switch from Chat to Terminal, so Esc can dismiss the Claude `/status` panel.
- The Windows installer bundles the signature-verified Android APK 1.8.2.42.

## 검증

- 제품 커밋 `c3f29d7cf10d8dbc9d9b9c310ab6a61f14d5b389`의 Windows Standard EXE를 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.47)
- 테스트 2,410개와 TypeScript·Vite 빌드가 통과했습니다. 설치 파일에서 꺼낸 앱 패키지와 키보드 포커스 수정이 포함된 렌더러를 빌드 결과와 대조했습니다.
- 1.8.2.46 업데이터에서 1.8.2.47을 감지하고 설치 파일을 받았습니다. 공개 자산 3개의 크기와 SHA-256이 로컬 빌드와 일치했고 공개 EXE의 NSIS CRC, 내부 압축 데이터, 설치 프로그램 시작 검사도 통과했습니다. EXE의 Authenticode 상태는 `NotSigned`입니다.
