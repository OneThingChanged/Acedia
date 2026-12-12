---
type: Release
title: Acedia 1.8.2.69
status: published
last_updated: 2026-12-12
---

## 한국어

- 로컬 Codex 부모 세션에서 기존 직속 Qwen 세션에 최대 7,000자의 작업 지시를 보내고, 최종 답변을 원래 요청에 연결된 회신으로 받을 수 있습니다.
- 실행 중인 Qwen 세션이 오프라인으로 표시되는 문제를 수정했습니다. 작업 중이거나 초안과 승인 요청이 남아 있으면 입력을 보존하고 전달을 기다립니다.
- 자동 전달에는 Qwen의 영문 입력창과 세션 훅이 필요합니다. 기존 Android 앱 1.8.2.55를 포함합니다.

## English

- Local Codex parents can send up to 7,000 characters to an existing direct Qwen child and receive its final answer as a linked inbox reply.
- Fixed active Qwen sessions appearing offline. Delivery waits during work, preserves drafts and leaves approval prompts untouched.
- Automatic delivery requires the English Qwen prompt and session hooks. Includes the existing Android app 1.8.2.55.

## 검증

- 2026-12-12 18:49:43 KST에 제품 커밋 `a7334a31c0f709f8b8525278091757142dad26dd`를 [안정 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.69)로 게시했습니다.
- 격리된 로컬 Qwen으로 한국어 지시와 부모 수신함 회신을 확인했습니다. 패키지 브리지·Dashboard·수명주기 및 포함된 APK의 전체·범위 다운로드 검사를 통과했습니다.
- 1.8.2.65와 1.8.2.68에서 업데이트를 감지했습니다. 공개 자산 세 개의 SHA-256과 다운로드한 설치 파일의 NSIS CRC, 압축 내용과 시작을 확인했습니다. EXE Authenticode 상태는 `NotSigned`입니다.
