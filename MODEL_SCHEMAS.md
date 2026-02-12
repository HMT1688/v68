# 🛠️ V68 AI Model Schema Specifications

이 문서는 V68 Studio 파이프라인에서 사용하는 주요 FAL 모델들의 입력 스키마 규격을 정리한 것입니다. 422 에러 방지를 위해 반드시 아래 형식을 준수해야 합니다.

---

### 🍌 Nano Banana (Salvation/Edit)
가장 빈번하게 에러가 발생하는 구간으로, 엔드포인트에 따라 입력 키가 달라집니다.

| 엔드포인트 | 입력 키 (Key) | 데이터 타입 (Type) | 상세 내용 |
| :--- | :--- | :--- | :--- |
| `nano-banana-pro` | `image_url` | `string` | 단일 이미지 처리 시 사용 |
| **`nano-banana-pro/edit`** | **`image_urls`** | **`string[]` (Array)** | **V68 표준.** 멀티 자산 편집을 위해 반드시 배열로 전달 필요 |

> [!IMPORTANT]
> 현재 `step8_create.ts`에서 **422 에러**가 발생하는 이유는 `/edit` 모델을 쓰면서 주소를 배열(`[]`)로 감싸지 않고 단일 문자열로 보냈기 때문입니다.

---

### 🎨 FLUX Engine (Generation/Fill)

| 엔드포인트 | 입력 키 (Key) | 데이터 타입 | 특이사항 |
| :--- | :--- | :--- | :--- |
| `flux-pro/v1.1` | `prompt` | `string` | 기본 T2I 생성 |
| `flux/schnell` | `prompt` | `string` | 고속 생성 (폴백용) |
| **`flux-pro/v1/fill`** | **`image_url`** + **`mask_url`** | `string` | 인페인팅용 (마스크 필수) |
| `flux-pro/v1.1/redux` | `image_url` | `string` | 이미지 변형 생성 (Variation) |

---

### ✂️ Segmentation (Cleaning)

| 엔드포인트 | 입력 키 (Key) | 데이터 타입 | 상세 내용 |
| :--- | :--- | :--- | :--- |
| `birefnet/v2` | `image_url` | `string` | 최신 SOTA 누끼 모델 |
| `sam2/image` | `image_url` | `string` | 세그멘테이션 보조 모델 (현재 코드 사용) |

---

### 🔍 진단 및 복원 (Diagnosis/Clarity)

| 엔드포인트 | 입력 키 (Key) | 데이터 타입 | 상세 내용 |
| :--- | :--- | :--- | :--- |
| `clarity-upscaler` | `image_url` | `string` | 4K급 업스케일링 및 복원 |

---

### 📅 최종 업데이트: 2026-02-09 KST
이 규격은 [modelRegistry.ts](file:///C:/Users/PC/Downloads/v68%20v.20/src/config/modelRegistry.ts)의 설계 원칙과 100% 일치해야 합니다.

---

## 🔗 Step ↔ 모델 매핑 템플릿
아래 템플릿은 파이프라인 Step별로 실제 호출되는 모델/엔드포인트를 기록하여 운영 혼선을 줄이기 위한 보완 자료입니다. 필요하면 `docs/V68_MASTER.md`에도 같은 표를 복사하세요.

| Step | 설명 | 사용 모델 / 엔드포인트 | 주석 / 리소스 |
| :--- | :--- | :--- | :--- |
| Step1_import | 원본 수집·정리 | 없음 (브라우저 처리) | `src/services/pipeline/step1_import.ts` |
| Step2_sensing | QuickTag/BBox/멀티뷰 분석 | Gemini(`gemini-3-flash-preview`, 통합분석 fallback 체인) + FAL(`sam2`,`birefnet`) | `src/services/pipeline/step2_sensing.ts` |
| Step2B_ocr | OCR→번역→스키마화 | `gemini-3-flash-preview` | `src/services/pipeline/step2b_ocr.ts` |
| Step3_brain1 | 정본 전략/앵커 후보 선정 | `gemini-3-pro-preview` (fallback chain) | `src/services/pipeline/step3_brain1.ts` |
| Step4_factory | 시드 컷아웃/복원/세이프티 폴백 | FAL `fal-ai/birefnet/v2` + `fal-ai/sam2/image` + 필요 시 `nano-banana-pro/edit` | `src/services/pipeline/step4_factory.ts` |
| Step5_assets | KPI/유사도 게이트 기반 풀 구성 | QA: `gemini-3-flash-preview` | `src/services/pipeline/step5_assets.ts`, `src/utils/masterQualityKpi.ts` |
| Step6_master_gen | 멀티소스 정본 재구성(MPR) + 4뷰 게이트 | FAL(`birefnet`,`flux fill`,`flux redux`,`nano`) + QA | `src/services/pipeline/step2_5_master_gen.ts` |
| Step7_brain2 | 상세페이지 섹션 기획 최종화 | `gemini-3-pro-preview` (strict fallback) | `src/services/pipeline/step7_brain2.ts` |
| Step8_create | 상세페이지 렌더/합성 | Flux/Inpaint (`fal-ai/flux-pro/v1/fill`, `fal-ai/flux-pro/v1.1`, `fal-ai/nano-banana-pro/edit`) | `src/services/pipeline/step8_create.ts`, `src/services/apiService.ts` |
| Step9_export | PSD/zip output | N/A (파일 조립) | `src/services/pipeline/step9_export.ts` |

---

## ✅ 품질 우선 권장 구조 (v2026-02)
질문하신 구조는 **방향이 맞고**, 실제 품질 상향 관점에서 현재 최선에 가깝습니다. 단, Step2B에서 OCR 엔진을 분리해야 안정적으로 올라갑니다.

| 단계 | 권장 모델/엔진 | 목적 |
| :--- | :--- | :--- |
| Step1: Import/Normalize | 내부 전처리 | 해상도/비율/노이즈 정규화 |
| Step2A: QuickTag/BBox/뷰타입 | `gemini-3-flash-preview` + bbox heuristics | 빠른 분류/구도 추정 |
| Step2B-1: OCR | Vision `DOCUMENT_TEXT_DETECTION` (또는 Document AI Form Parser) | 긴 상세페이지의 조밀한 텍스트 추출 |
| Step2B-2: 번역(ko) | Cloud Translation Advanced | OCR 원문을 한국어로 일관 번역 |
| Step2B-3: 정형 스키마화 | Gemini Structured Output (`application/json` + schema) | 사이즈/혼용률/주의사항 JSON화 |
| Step2C: metadata merge | rule + confidence merge | `overlayTextFacts`, `consolidatedSpecs`에 병합 |
| Step3~ | Master lock / Create | 정본 확정 후 생성 파이프라인 진행 |

> 운영 팁: Step2B 출력에는 반드시 `source(ocr|translation|llm)`, `confidence`, `rawTextRef`를 남겨서 품질 회귀 시 디버깅 가능하게 유지하세요.

---

## 🛒 쿠팡 적합성 + FAL 호출 정확성 프리플라이트

### A) 쿠팡 적합성(핵심)
- 대표이미지(메인)는 **정사각형 권장** + 최소 해상도 기준 충족(운영 시 1000px 이상 권장).
- 노이즈 요소 금지: **워터마크/과도한 테두리/콜라주형 합성/가독 불가 텍스트**.
- 상품 식별성이 우선: 배경보다 **제품 실루엣/경계 품질**을 먼저 보장.

### B) FAL 스키마 프리체크(필수)
- `fal-ai/nano-banana-pro/edit` → `image_urls: string[]` (단일 `image_url` 금지)
- `fal-ai/flux-pro/v1/fill` → `prompt + image_url + mask_url`
- `fal-ai/birefnet/v2`, `fal-ai/sam2/image`, `fal-ai/clarity-upscaler` → `image_url: string`
- `fal-ai/flux-pro/v1.1`, `fal-ai/flux/schnell` → `prompt: string`

### C) 운영 룰
- 배경 생성/변형 결과는 `output_format: "png"` 우선(경계 아티팩트 완화).
- Master 승인 조건: `alpha 존재 + coverage/edge KPI 통과 + similarity 통과`.
- 실패 시: **고정 체인 아님(분기형)**. 기본은 `BiRefNet` 우선, 품질/커버리지 이상 시 `SAM2` 보조, 필요시에만 `Salvation(Nano)` 진입.
