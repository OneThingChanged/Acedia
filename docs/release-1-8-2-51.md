---
type: Release
title: Acedia 1.8.2.51
status: unpublished
last_updated: 2026-12-02
---

# Acedia 1.8.2.51

- MCP에서 하위 세션을 만들면 실제 부모의 제공자와 현재 모델·effort·Codex Fast 설정으로 시작합니다. 부모가 GPT-6.1 Sol, xhigh, `/fast` 켜짐 상태라면 자식도 같은 설정을 사용합니다.
- 제공자나 모델 설정을 명시하면 그 선택을 우선합니다. 자식은 생성 시점의 설정을 저장합니다.
- Windows 설치 파일에는 서명을 검증한 Android APK 1.8.2.42가 포함됩니다.

## English

- Child sessions created via MCP default to the actual parent's provider, current model, effort, and Codex Fast tier. A GPT-6.1 Sol parent with xhigh effort and `/fast` enabled launches a child with those settings.
- Explicit provider or model settings take precedence. Each child saves its settings at creation.
- The Windows installer bundles the signature-verified Android APK 1.8.2.42.
