---
type: Release
title: Acedia 1.8.2.48
status: published
last_updated: 2026-11-29
---

# Acedia 1.8.2.48

- 세션 메시지를 더 빨리 전달합니다. 받는 세션이 쉬고 있으면 바로 알리고, 작업 중이면 그 턴이 끝나는 즉시 알립니다. 7,000자 이하 본문은 알림에 첨부되어 받는 세션이 수신함을 따로 조회하지 않습니다. 답장을 기다리는 세션은 턴을 끝내면 됩니다. 새 도구 설명은 CLI 세션을 다시 시작하면 보입니다.
- 계정 분산을 켠 Codex 세션은 시작할 때 계정을 배정받고 모델 요청을 직접 보냅니다. 고정 포트 `3020`의 중계는 사용하지 않습니다. 실행 중인 세션에는 다시 시작한 뒤 적용됩니다.
- 채팅의 변경 내역에서 변경된 줄에 검수 의견을 달아 그 세션에 보낼 수 있습니다. 프로젝트 보드에서는 질문에 바로 답하고, 대기 중인 전달을 다시 확인할 수 있습니다.
- 새 세션을 만들 때 프로젝트 Git 저장소의 별도 worktree를 선택할 수 있습니다. 로그인 자동 실행은 작업창 없이 트레이에서 시작하도록 설정할 수 있습니다.
- 터미널 출력이 한꺼번에 많이 나올 때 나누어 처리해 앱이 계속 반응합니다.
- 쓰이지 않던 로컬 폴더 업데이트 기능을 제거했습니다. EXE는 GitHub, Store 설치본은 Microsoft Store에서 업데이트합니다.
- Windows 설치 파일에는 서명을 검증한 Android APK 1.8.2.42가 포함됩니다.

## English

- Session messages arrive sooner. An idle receiver is notified at once and a working one as soon as its turn ends. A text of up to 7,000 characters is attached to the notification, so the receiver does not query its inbox. A session waiting for a reply only needs to finish its turn. Restart a CLI session to see the new tool descriptions.
- Codex sessions with account routing are assigned an account at start and send model requests directly. The relay on fixed port `3020` is no longer used. Running sessions switch after a restart.
- In Chat, add review notes to changed lines and send them to that session. On the Project Board, answer a question in place and recheck a queued handoff.
- New sessions can use a separate Git worktree of the project repository. Sign-in startup can start the host in the tray without a workspace window.
- Large bursts of terminal output are processed in slices so the app stays responsive.
- The unused local-folder updater was removed. EXE installs update from GitHub and Store installs from Microsoft Store.
- The Windows installer bundles the signature-verified Android APK 1.8.2.42.

## 검증

- 제품 커밋 `1a17ce319827835f7018962b22a0099821e11814`의 Windows Standard EXE를 2026-11-29 23:26 KST에 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.48)
- 테스트 2,436개와 TypeScript·Vite 빌드, 브리지·앱 시작·설정 검색 검사를 통과했습니다. 같은 커밋에서 만든 패키지의 브리지·Dashboard·수명주기 검사도 통과했습니다.
- 격리한 개발 앱과 모의 CLI로 본문 첨부, 긴 본문의 수신함 조회, 대기 메시지 전달을 확인했습니다. 설치된 Codex 0.172.0과 모의 계정으로 직접 연결, 자동·수동 배정, 대화 유지, 네이티브 전달을 확인했습니다.
- 1.8.2.47과 1.8.2.46 업데이터에서 1.8.2.48을 감지하고 설치 파일을 받았습니다. 공개 자산 3개의 크기와 SHA-256이 로컬 빌드와 일치했고 공개 EXE의 NSIS CRC, 내부 압축 데이터, 설치 프로그램 시작 검사도 통과했습니다. EXE의 Authenticode 상태는 `NotSigned`입니다.
- 실제 Codex·Claude 세션에서 첨부한 본문이 모델에 보이는지는 확인하지 않았습니다. 보이지 않는 환경에서는 알림의 안내에 따라 수신함에서 읽습니다. 사용 중인 PC의 설치와 업데이트 적용은 별도로 확인해야 합니다.
