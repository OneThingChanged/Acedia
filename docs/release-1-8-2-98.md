---
type: Release
title: Acedia 1.8.2.98
status: ready
last_updated: 2026-12-22
---

## 한국어

- 실행 중인 분산 Codex 세션에 연결된 App Server 채널이 있으면 세션 간 메시지를 Native API로 전달합니다. 대상이 작업 중이면 입력이 가능해질 때까지 큐에서 기다립니다.
- 새 메시지를 저장할 때 전달 경로를 고정합니다. 전송 결과가 불확실해도 터미널로 중복 전송하지 않습니다. Claude와 네이티브 채널이 없는 세션은 기존 경로를 사용합니다.
- 터미널 상단의 최신 전달 배너에서 **원문 보기**를 눌러 보관된 메시지를 확인할 수 있습니다. 사용자가 열어도 AI의 읽음 상태는 바뀌지 않습니다.
- 채팅 카드에 전달 시각과 네이티브 전달 여부를 표시합니다. AI의 원문 읽음과 응답 시작을 따로 확인할 수 있습니다.

## English

- Session messages now prefer the Native API when a running routed Codex conversation has a matching App Server channel. Busy sessions retain messages in the queue.
- New messages keep their initial delivery route to prevent duplicate submissions after an uncertain result. Claude and sessions without a native channel continue using the existing route.
- Use **Show original** on the latest terminal delivery notice to view the stored message without marking it read by the AI.
- Chat cards show the message timestamp, native delivery indicator, and separate receipts for text read and response started.
