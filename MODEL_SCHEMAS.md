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
| `sam2/image` | `image_url` | `string` | 세그멘테이션 보조 모델 |

---

### 🔍 진단 및 복원 (Diagnosis/Clarity)

| 엔드포인트 | 입력 키 (Key) | 데이터 타입 | 상세 내용 |
| :--- | :--- | :--- | :--- |
| `clarity-upscaler` | `image_url` | `string` | 4K급 업스케일링 및 복원 |

---

### 📅 최종 업데이트: 2026-02-09 KST
이 규격은 [modelRegistry.ts](file:///C:/Users/PC/Downloads/v68%20v.20/src/config/modelRegistry.ts)의 설계 원칙과 100% 일치해야 합니다.
