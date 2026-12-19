---
type: Release
title: Acedia 1.8.2.83
status: ready
last_updated: 2026-12-19
---

## 한국어

- 데스크톱 채팅에서 GIF 파일을 붙여넣거나 Acedia 뷰어에서 GIF를 복사할 때 원본 애니메이션을 보존합니다. 첨부 미리보기에 GIF와 PNG 형식을 표시합니다. 복사한 앱에서 정지 화면만 제공하면 원본 GIF 파일을 직접 첨부하세요.
- Windows에서 기본 로그인으로 시작하는 Codex 하위 세션의 반복적인 훅 검토를 줄였습니다. 허용된 폴더에서 검토 대상이 모두 검증된 Acedia 훅이면 이번 실행에만 해당 해시를 신뢰합니다. 확인할 수 없는 훅은 직접 검토해야 합니다.

## English

- Desktop chat preserves animated GIF files on paste and when copied from the Acedia viewer. Attachment previews show GIF and PNG labels. If the source app copies only a still image, attach the original GIF file.
- Codex child sessions using direct login on Windows can skip repeated hook reviews in authorized folders when every pending hook matches a verified Acedia command. Trust applies to those hashes for one launch. Unverified hooks still require review.
