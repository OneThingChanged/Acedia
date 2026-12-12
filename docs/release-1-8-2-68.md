---
type: Release
title: Acedia 1.8.2.68
status: published
last_updated: 2026-12-12
---

# Acedia 1.8.2.68

- Windows의 HTML 탭에서 프로젝트 내부 영상과 이 PC에 등록한 외부 MP4·WebM을 재생하고 구간을 이동할 수 있습니다. 업데이트 후 HTML 탭을 다시 열면 적용됩니다.
- Windows 로컬 Qwen 세션은 등록된 모델 서버가 꺼져 있으면 백그라운드에서 시작하고 모델이 준비될 때까지 기다립니다.
- 데스크톱과 Remote 채팅의 **관련 파일**을 기본으로 접었습니다. 제목을 누르면 목록이 펼쳐집니다.
- Windows 설치 파일에는 서명을 검증한 기존 Android APK 1.8.2.55가 포함됩니다.

## English

- Play and seek project videos and locally registered external MP4 or WebM files in Windows HTML tabs. Reopen the HTML tab after updating.
- Windows local Qwen sessions start the registered model server on demand and wait for the configured model to be ready.
- Related files start collapsed in desktop and Remote chat. Select the heading to expand the list.
- The installer bundles the existing signature-verified Android APK 1.8.2.55.

## 검증

- 제품 커밋 `4bd6058034f97f04879f688b0335816463041c29`의 Windows EXE를 2026-12-12 18:19:43 KST에 안정 릴리스로 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.68)
- Windows 테스트 2,533개와 패키지 브리지·Dashboard·수명주기 검사를 통과했습니다. 패키지의 미리보기 코드로 실제 바람골 HTML을 열어 8초 구간으로 이동한 뒤 재생이 진행되는 것을 확인했습니다. 데스크톱 채팅의 기본 접힘과 펼치기를 확인했습니다.
- `1.8.2.65`와 `1.8.2.64`에서 업데이트를 감지했습니다. 공개 자산 세 개의 SHA-256과 설치 파일의 NSIS CRC·압축 내용·시작을 확인했습니다. `/acedia` 경로에서 포함된 APK의 다운로드와 범위 요청을 검증했습니다.
- 설치 파일은 압축 수준 5로 빌드했습니다. EXE의 Authenticode 상태는 `NotSigned`입니다.
