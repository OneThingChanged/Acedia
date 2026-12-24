---
type: Release
title: Acedia 1.8.2.107
status: ready
last_updated: 2026-12-24
---

## 한국어

- 데스크톱 프로젝트 보드 → 일감 또는 Remote → 작업 흐름 → 프로젝트 일감에서 프로젝트별로 일감 관리를 켤 수 있습니다. 에픽, 담당자, 선행 일감, 검수 및 재작업 이력을 관리합니다.
- 네이티브 연결이 있는 담당 Codex 세션의 Goal을 조회하고 시작·일시정지·재개할 수 있습니다. 완료 승인은 별도로 진행합니다.
- 동시 작업은 기본 4건, 세션당 1건입니다. 일감에 등록한 수정 경로가 겹치거나 Unity 빌드 예약이 중복되면 착수를 보류합니다. 외부 프로그램의 파일 수정이나 빌드는 차단하지 않습니다.
- 자동 배정은 기본 꺼짐입니다. 프로젝트에서 작업 세션을 선택하고 자동 배정을 켜면 MCP로 자동 전달을 지정한 일감을 부하와 우선순위에 따라 배정합니다. 전달 여부가 불확실하면 예약을 유지합니다. 작업 중단을 확인한 후 해제하세요.
- 기존 CLI에서 acedia_issue 도구가 보이지 않으면 MCP 연결을 다시 불러오거나 세션을 다시 여세요.

## English

- Enable issue tracking per project in Project board → Issues or Remote → Task flow → Project issues. Organize work by epic, assignee, dependencies and review history.
- Inspect, start, pause and resume the assigned Codex session's Goal with a native connection. Issue approval remains separate.
- The default limit is four concurrent issues per project and one per session. Reservations prevent overlapping declared write paths and concurrent declared Unity builds within a project. They do not lock files or control external builds.
- Automatic assignment is off by default. Choose workers and enable scheduling for issues explicitly marked for automatic dispatch via MCP. Scheduling considers load and priority. Verify that work has stopped before releasing an uncertain reservation.
- Reload MCP or reopen an existing CLI session if the new issue tools are missing.
