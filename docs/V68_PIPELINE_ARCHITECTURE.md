# V68 상세페이지 생성 스튜디오 - 파이프라인 아키텍처 (V2.0)
**최종 업데이트: 2026-02-10** | **역할:** 마스터 파이프라인 설계도 (Master Documentation)

본 문서는 V68 Studio의 **Gemini 3 + FAL** 기반 파이프라인 아키텍처를 상세히 기술합니다. 각 단계의 로직, 사용되는 AI 모델, 그리고 실패 시 작동하는 Fallback(구제) 메커니즘을 포함합니다.

---

## 1. 전체 파이프라인 흐름도 (High-Level Process)

```mermaid
graph TD
    %% 스타일 정의
    classDef gemini fill:#e8f0fe,stroke:#4285f4,stroke-width:2px;
    classDef fal fill:#fce8e6,stroke:#ea4335,stroke-width:2px;
    classDef logic fill:#e6f4ea,stroke:#34a853,stroke-width:2px;
    classDef fail fill:#fef7e0,stroke:#fbbc04,stroke-width:2px,stroke-dasharray: 5 5;

    Start((시작: 이미지 업로드)) --> Step1[Step 1: 정규화 & 검증]
    Step1 --> Step2{Step 2: SENSING\n(Deep Analysis)}
    Step2 -->|Gemini 3 Flash| Step3[Step 3: BRAIN 1\n(전략 수립)]

    Step3 --> CheckText{텍스트 비율 < 20%?}
    CheckText -- Yes (Clean) --> Step4[Step 4: FACTORY\n(마스터 생성)]
    CheckText -- No (Text Heavy) --> Regen[재생성 모드\n(Gemini 3 Pro)]

    subgraph "FACTORY: 정본(Master) 생성 프로토콜"
        Step4 --> BiRefNet[배경 제거\n(BiRefNet v2)]
        BiRefNet --> QualityGate{품질 점수 > 85?}
        
        QualityGate -- Pass --> MasterLock[Master Lock\n(정본 확정)]
        QualityGate -- Fail --> Salvation[Salvation Trigger\n(구제 프로토콜)]
        
        Salvation --> NanoBanana{Nano Banana\n(AI 리터칭)}
        NanoBanana --> ModeA[Mode 1: 보수적\n(배경만 제거)]
        NanoBanana --> ModeB[Mode 2: 표준\n(엣지 정리)]
        NanoBanana --> ModeC[Mode 3: 공격적\n(재구성)]
        
        ModeA --> BestPick[최적안 선택]
        ModeB --> BestPick
        ModeC --> BestPick
        BestPick --> MasterLock
    end

    MasterLock --> Step5[Step 5: ASSET POOL\n(자산 관리)]
    Regen --> Step5
    
    Step5 --> Step6[Step 6: VARIATION\n(응용 컷 생성)]
    Step6 -->|Flux Redux| Step7[Step 7: BRAIN 2\n(레이아웃 기획)]
    Step7 -->|Gemini 3 Flash| Step8[Step 8: CREATE\n(최종 합성)]
    
    Step8 -->|Flux Pro v1.1| Finish((완료: 프로젝트 내보내기))

    %% 클래스 적용
    class Step2,Step3,Regen,Step7 gemini;
    class BiRefNet,NanoBanana,Step6,Step8 fal;
    class Step1,CheckText,Step4,Step5,QualityGate,MasterLock logic;
    class Salvation,ModeA,ModeB,ModeC fail;
```

---

## 2. 핵심 모델 스택 (Model Specification)

| 역할 (Role) | **모델 ID / 엔드포인트** | **제공자 (Provider)** | **목적 (Purpose)** |
| :--- | :--- | :--- | :--- |
| **시각 분석 (Vision)** | `gemini-3-flash-preview` | Google (Gemini) | BBox 추출, 품질 점수, 리스크 감지 (메인 센싱) |
| **기획/전략 (Brain)** | `gemini-3-flash-preview` | Google (Gemini) | 인페인트 vs 재생성 전략 수립, 카피라이팅 |
| **누끼/세그 (Seg)** | `fal-ai/birefnet/v2` | FAL.ai | **정밀 배경 제거** (SOTA 정확도, 머리카락/털 인식) |
| **복원/구제 (Edit)** | `fal-ai/nano-banana-pro/edit` | FAL.ai | **마스터 복원 및 클린업** (3가지 모드 지원) |
| **변형/응용 (Var)** | `fal-ai/flux-pro/v1.1/redux` | FAL.ai | **Image-to-Image 변형** (앵글 변경, 연출샷 생성) |
| **배경 생성 (Gen)** | `fal-ai/flux-pro/v1.1` | FAL.ai | **Text-to-Image** 고품질 배경 생성 (Step 8) |
| **긴급 생성 (Fast)** | `fal-ai/flux/schnell` | FAL.ai | Flux Pro 실패 시 긴급 백업 생성 (Fallback) |

---

## 3. 단계별 상세 로직 (Detailed Constraints)

### Step 1: IMPORT (정규화)
*   **Action:** 업로드된 파일을 표준 DataURI 포맷으로 변환.
*   **Validation:** 해상도(>500px), 파일 크기(<10MB), 포맷 지원 여부 확인.
*   **Goal:** "쓰레기 입력(Garbage In)"을 원천 차단.

### Step 2: SENSING (심층 분석)
*   **Model:** `gemini-3-flash-preview`
*   **Logic:** 
    *   **BBox 추출:** `[ymin, xmin, ymax, xmax]` 좌표 확보.
    *   **리스크 감지:** 중국어 텍스트, 워터마크, 블러(Blur) 여부.
    *   **점수화:** `QualityScore` (0~100) 부여.
*   **Output:** `AssetMetadata[]` (리스크 플래그 포함)

### Step 3: BRAIN 1 (전략 수립)
*   **Logic:** 텍스트 영역 비율(Text Ratio) 계산.
    *   **< 8% (Low Text):** "Simple Inpaint" -> 단순 제거로 처리.
    *   **8% - 20% (Medium):** "Refine" -> Factory에서 정밀 클린업 수행.
    *   **> 20% (High Text):** "Regenerate" -> AI 재촬영(Re-photography) 제안.

### Step 4: FACTORY (마스터 생산) - **핵심 단계**
*   **Primary Tool:** **BiRefNet v2** (`fal-ai/birefnet/v2`)
    *   SOTA급 배경 제거를 최우선 시도.
*   **Quality Gate (품질 관문):**
    *   알파 채널이 깨끗한가?
    *   원본과의 유사도(Similarity)가 0.85 이상인가?
*   **Salvation Protocol (실패 시 구제책):**
    *   **Trigger:** 품질 기준 미달 시 작동.
    *   **Action:** **Nano Banana Edit** 3개 모드 병렬 실행.
        1.  **보수적 (Conservative):** "모양 유지, 배경만 제거" (Strength 0.75)
        2.  **표준 (Standard):** "상업용 팩샷, 엣지 정리" (Strength 0.92)
        3.  **공격적 (Aggressive):** "잘린 부분 복원, 재구성" (Strength 0.96)
    *   **Selection:** 가장 완성도 높은 후보를 '정본(Master)'으로 승격.

### Step 5: ASSET POOL (자산 관리)
*   **Role:** 원본, 클린본, 마스터, 구제본 등 모든 자산을 한곳에서 관리.
*   **UI:** 사용자가 직접 최적의 컷을 선택(Override)할 수 있도록 노출.

### Step 6: VARIATION (배리에이션)
*   **Model:** **Flux Redux** (`fal-ai/flux-pro/v1.1/redux`)
*   **Method:** **Image-to-Image** (T2I 아님).
*   **Prompts:** 측면 샷, 디테일 샷, 라이프스타일 연출.
*   **Input:** `master.packshotWhite` (검증된 정본).
*   **Goal:** 제품의 아이덴티티는 유지하되, 다양한 앵글과 뷰를 확보.

### Step 7: BRAIN 2 (레이아웃 기획)
*   **Model:** `gemini-3-flash-preview`
*   **Logic:** 
    *   타겟 오디언스 및 무드 분석.
    *   레이아웃 템플릿 선정 (기능 중심 vs 감성 중심).
    *   섹션 역할 배정 (HERO, USP, DETAIL, INFO).
    *   카피라이팅 (헤드라인, 설명글) 생성.

### Step 8: CREATE (최종 합성)
*   **Role:** 최종 이미지 조립 및 배경 생성.
*   **Composition Strategy:**
    1.  **Background (Layer 0):** **Flux Pro**로 생성된 고해상도 배경.
    2.  **Master Cutout (Layer 1):** Step 4에서 확정된 '정본'을 고정 오버레이 (Lock).
    3.  **Content (Layer 2+):** 텍스트, 그림자, 스티커 등 데코레이션.
*   **Fallback Strategy (Step 27 강화):**
    *   **Primary Failure:** Gemini/FAL이 null 반환 시 -> **즉시 Flux Pro 재호출 (강제 Fallback)**.
    *   **Zero-Blank:** USP/INFO 섹션도 배경 생성 스킵 없이 무조건 수행.
    *   **Last Resort:** 그라데이션 및 단색 배경 처리 (최후의 수단).

---

## 4. 핵심 원칙 (Key Principles)

1.  **Identity Lock (정체성 고정):** Step 4에서 확정된 'Master Cutout'은 절대적 기준(Source of Truth)입니다. 모든 생성 이미지 위에 원본 픽셀을 덮어씌워 환각(Hallucination)을 방지합니다.
2.  **Zero-Blank Policy (백지 방지):** 어떤 엔진 오류가 발생하더라도, 화면에는 반드시 '무언가'가 떠야 합니다. (Null -> Error -> Fallback -> Default)
3.  **Fail-Safe (안전 장치):**
    *   배경 생성 실패 -> Flux Schnell -> Gradient.
    *   마스터 생성 실패 -> 원본 크롭 사용.

본 아키텍처는 **BiRefNet(정확성)** + **Nano Banana(복원력)** + **Flux Redux(확장성)** 의 조합으로 **실패율 0.1% 미만**을 목표로 설계되었습니다.
