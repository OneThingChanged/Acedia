---
type: Release
title: Acedia 1.8.2.60
status: published
last_updated: 2026-12-10
---

# Acedia 1.8.2.60

- Remote 채팅에 링크된 MP4·WebM이 해당 세션의 등록된 작업 폴더 안에 있으면 프로젝트 폴더 밖에 있어도 재생하거나 원본을 내려받을 수 있습니다.
- Remote의 Active 목록에서 독립 유휴 세션을 숨겼습니다. 작업 중인 자식을 보여주는 유휴 부모는 상위 세션으로 표시됩니다.
- Remote와 Dashboard에서 JSON, CSV, YAML, 로그와 설정 파일 등 텍스트 파일을 채팅에 첨부할 수 있습니다.
- 이미지를 첨부하면 본문에 `[Image1]`, `[Image2]` 태그를 넣어 이미지마다 참조 위치를 지정할 수 있습니다.
- Windows 설치 파일에는 서명을 검증한 Android APK 1.8.2.55가 포함됩니다.

## English

- Play and download MP4 and WebM files linked in Remote chat from the session's registered working directory, even when it is outside the project folder.
- Remote Active hides standalone idle sessions and labels idle ancestors needed for active children as parent sessions.
- Attach text files such as JSON, CSV, YAML, logs, and configuration files in Remote and Dashboard chat.
- Refer to attached images in the message using `[Image1]`, `[Image2]`, and other numbered tags.
- The Windows installer bundles the signature-verified Android APK 1.8.2.55.

## 검증

- 제품 커밋 `5962fcc691651f24f63c17508d4ecb39ad2ec200`의 Windows EXE를 2026-12-10 21:30:50 KST에 안정 릴리스로 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.60)
- Windows 테스트 2,498개와 패키지 브리지·Dashboard·수명주기 검사가 통과했습니다. 설치 패키지에서 채팅에 링크된 영상의 구간 응답과 원본 다운로드, 링크되지 않은 파일 차단, Active 유휴 세션 제외, JSON 원본 첨부를 확인했습니다. 두 이미지 참조의 순서는 로컬 모의 모델 서버에 연결한 Codex CLI로 확인했습니다.
- `1.8.2.57`에서 업데이트를 감지했습니다. 공개 자산 세 개의 SHA-256 및 EXE의 NSIS CRC·압축 내용·시작 동작을 확인했습니다. EXE의 Authenticode 상태는 `NotSigned`입니다.
- 기존 Android APK 1.8.2.55의 서명과 해시, 패키지 내부 `/acedia/downloads/Acedia-Mobile.apk` 응답을 확인했습니다.
