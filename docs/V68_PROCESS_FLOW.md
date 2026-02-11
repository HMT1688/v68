# V68 파이프라인 프로세스 구조도 (V68 Pipeline Process Flow)

**작성일**: 2026-02-09
**상태**: 최적화 단계 (v2.0 - Redux 적용)
**목적**: 전체 데이터 흐름과 단계별 사용 AI 모델의 명확한 시각화

## 1. 전체 흐름도 (Process Overview)

```mermaid
graph TD
    %% 스타일 정의
    classDef input fill:#eeeeee,stroke:#333,stroke-width:1px;
    classDef ai fill:#e3f2fd,stroke:#1565c0,stroke-width:2px;
    classDef core fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px;
    classDef ui fill:#fff3e0,stroke:#e65100,stroke-width:2px;
    classDef fail fill:#ffebee,stroke:#c62828,stroke-width:1px;
    classDef master fill:#f3e5f5,stroke:#7b1fa2,stroke-width:2px;

    User((사용자)) -->|이미지 업로드| Step1[Step 1: 정규화 및 Import]:::input
    Step1 --> Step2[Step 2: 감지 및 분석]:::ai

    %% 1단계: 분석 (생성 X)
    subgraph "Phase 1: 분석 단계 (Analysis Phase)"
        Step2 -- "Gemini 3.0 Flash" --> Meta[메타데이터 & 통합 프로필 추출]:::ai
        Meta -->|분석 결과만 표시| Popup{사용자 승인 (Approve)}:::ui
    end

    Popup -- 승인(Yes) --> Step3[Step 3: 전략 수립 (Brain)]:::ai
    Step3 --> Step4[Step 4: 팩토리 (Factory)]:::core

    %% 2단계: 정본 생성 (핵심)
    subgraph "Phase 2: 정본 생성 단계 (Master Creation)"
        Step4 --> Refine[최적 후보 이미지 선정]:::core
        Refine -- "SAM2 (Segmentation)" --> Cutout[정밀 누끼 (Raw Cutout)]:::core
        Cutout -- "Flux Kontext (NEW) 🔥" --> Restore[복원 및 클린업 (Restoration)]:::core
        Restore --> Gate{품질 점수 > 70?}:::core
        Gate -- 성공(Yes) --> Master[정본 확정 (Golden Anchor)]:::master
        Gate -- 실패(No) --> Fallback[실패 시: 누끼 원본 사용]:::fail
    end

    Master --> Step5[Step 5: 에셋 풀 구성]:::core
    Fallback --> Step5
    
    Step5 --> Step7[Step 7: 섹션 기획 (Planning)]:::ai
    Step7 --> Step8[Step 8: 최종 생성 (Creation)]:::ai

    %% 3단계: 합성 및 완성
    subgraph "Phase 3: 합성 단계 (Synthesis)"
        Step8 -- "Flux Pro (배경 생성)" --> BgGen[배경 이미지]:::ai
        Step8 -- "Flux Redux (변형 생성)" --> VarGen[컨텍스트 이미지]:::ai
        BgGen --> Overlay[정본 오버레이 (Master Lock)]:::master
        VarGen --> Overlay
    end

    Overlay --> Final((완성)):::ui
```

---

## 2. 단계별 상세 설명 (Step-by-Step Detail)

### Step 1: 입력 및 정규화 (Import)
- **역할**: 사용자가 업로드한 이미지를 분석 가능한 크기와 포맷으로 변환합니다.
- **주요 작업**: 이미지 리사이징, 포맷 변환, 해시 생성.

### Step 2: 감지 및 분석 (Sensing)
- **역할**: 이미지를 **분석(Analyze)만** 수행하며, **이미지는 생성하지 않습니다.**
- **사용 모델**: `Gemini 3.0 Flash`
- **산출물**:
    - **통합 프로필 (Unified Profile)**: 제품명, 카테고리, 특징, 톤앤매너 텍스트 정보.
    - **메타데이터**: 해상도, 블러 여부, 텍스트 포함 여부 등.
- **UI 동작**: 이 단계 직후 **"분석 결과 승인 팝업"**이 뜹니다.

### Step 3: 전략 수립 (Brain Planning)
- **역할**: 승인된 정보를 바탕으로 어떤 컨셉으로 상세페이지를 만들지 전략을 짭니다.
- **사용 모델**: `Gemini 3.0 Flash` (빠른 기획)

### Step 4: 팩토리 (Factory - Master Creation) 🔥 **[핵심]**
- **역할**: 가장 깨끗한 원본 이미지를 하나 골라, 배경을 지우고 잡티를 제거하여 **"정본(Master)"**을 만듭니다.
- **사용 모델 프로세스**:
    1.  **후보 선정**: Step 2 점수가 가장 높은 이미지 선택.
    2.  **누끼 따기**: `SAM2` (Segment Anything Model 2) 사용.
    3.  **복원 (Restoration)**: `Flux Kontext` (`fal-ai/flux-pro/kontext`) 사용.
        - *기존 Flux Pro/Redux에서 Kontext(Targeted Edit)로 교체하여 텍스트/로고 제거 성능 강화.*
        - 마스크 없이도 프롬프트만으로 특정 영역을 수정합니다.
    4.  **확정 (Lock)**: 품질 점수(70점) 통과 시 이를 "Golden Anchor"로 잠금.

### Step 7: 섹션 기획 (Section Planning)
- **역할**: 상세페이지의 각 구획(섹션)별 내용을 기획합니다.
- **사용 모델**: `Gemini 3.0 Pro` (정밀 기획)

### Step 8: 최종 생성 (Creation & Synthesis)
- **역할**: 기획된 대로 이미지를 생성하고 합칩니다.
- **사용 모델**:
    - **배경 생성**: `Flux Pro` (`fal-ai/flux-pro/v1.1`) - 프롬프트만 입력.
    - **변형 생성**: `Flux Redux` - 필요 시 스타일 변형.
- **합성 규칙 (Master Lock)**:
    - AI가 생성한 배경 위에, Step 4에서 확정한 **정본(Master)**을 그대로 얹습니다.
    - 이를 통해 제품이 변형되거나(Drift), 로고가 이상해지는 것을 **100% 방지**합니다.

---

## 3. V3.7 Updates (Kontext Fix)

### ✅ Kontext 도입 (Text Removal Upgrade)
- **문제**: `Flux Redux`는 Variation 모델이라 텍스트를 완전히 지우지 못하고 변형하는 경향이 있음.
- **해결**: Inpainting/Editing 전용 모델인 **`Flux Kontext`**로 교체하여 심볼/마크/텍스트 제거 성능을 극대화.

### ✅ 정본 중심 설계 (Anchor First)
- 모든 생성 과정은 **Step 4에서 만든 정본**을 기준으로 이루어집니다.
- 섹션별로 제품을 새로 생성하지 않고, **배경만 생성하여 합성**하는 방식을 사용합니다.
