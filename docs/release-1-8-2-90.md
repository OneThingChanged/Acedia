---
type: Release
title: Acedia 1.8.2.90
status: verified
last_updated: 2026-12-21
---

## 한국어

- 발신 터미널을 닫아도 등록된 세션이 남아 있으면 저장된 메시지가 전달됩니다. 수신자가 작업 중이거나 질문에 답해야 할 때는 기다립니다.
- 구버전에서 발신자 오프라인으로 막힌 기존 대기열은 보류됩니다. 새 메시지는 계속 전달됩니다. 과거 지시를 다시 실행하려면 수신 세션 상단에서 **이전 보류 N건 전달 재개**를 선택하세요.
- 수신 대기 건수와 차단 사유를 확인할 수 있습니다. **대기열 비우기**는 확인한 범위의 보류 및 대기 메시지 원문을 삭제합니다. 전송 중인 건과 이후 도착한 건은 유지됩니다.
- 미전달 자동 알림은 24시간 후 만료됩니다. 원문은 기록에 남습니다. 수신 확인을 순환 처리하고 반복 저장 비용을 줄였습니다.

## English

- Stored messages can reach their recipient after the sender closes its terminal. The receiving session still waits for active work and questions to finish.
- Existing queues blocked by an offline sender are held on upgrade. New messages can proceed. Use **Resume held messages** in the receiving session to deliver older instructions.
- The queue shows its count and blocking reason. **Clear queue** removes confirmed waiting and held message bodies while preserving in-flight and later arrivals.
- Unsent notifications expire after 24 hours and retain their history. Receipt checks now rotate across sessions and saves reuse unchanged message data.

## 검증

- Windows에서 302개 파일의 테스트 2,616개와 패키지 실행, Dashboard 연결, 종료·재시작 검사를 통과했다.
- 별도 SQLite에서 대기 1,100건을 보류하고 1,080건 삭제 후 20건을 재개했다. 단계마다 다시 열어 상태를 확인했다.
- 같은 테스트에서 한 건을 변경하는 저장 10회는 전체 직렬화 133ms, 변경분 직렬화 78ms였다. 단일 측정이며 실제 전송 시간과는 다르다.
- Windows x64 설치 파일은 Authenticode 미서명이다. 기존 서명된 모바일 1.8.2.55를 포함한다.
