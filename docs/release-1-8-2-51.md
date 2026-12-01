---
type: Release
title: Acedia 1.8.2.51
status: published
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

## 검증

- 제품 커밋 `ee8a082afddbb37cee558bc0dd6756b9c953ff41`의 Windows Standard EXE를 2026-12-02 00:06:04 KST에 게시했습니다. [GitHub 릴리스](https://github.com/OneThingChanged/Acedia/releases/tag/v1.8.2.51)
- 291개 파일의 테스트 2,467개와 TypeScript·Vite·NSIS 빌드, 패키지 브리지·Dashboard·수명주기 검사를 통과했습니다. 패키지 버전을 확인하고 변경된 런타임 파일 8개를 제품 커밋과 대조했습니다.
- 업데이터가 1.8.2.50과 1.8.2.49에서 새 버전을 감지했습니다. 공개 자산 세 개의 크기와 SHA-256이 로컬 산출물과 일치했고, 공개 EXE의 NSIS CRC·내부 압축 파일·설치 프로그램 시작 검사를 통과했습니다.
- Windows EXE의 Authenticode 상태는 `NotSigned`입니다. 설치 검증 범위는 설치 프로그램 시작까지입니다.
