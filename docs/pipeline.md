아래 스펙은 사용자가 정리한 1~10단계를 그대로 유지하면서 **(1) MD 문서화**, **(2) 생성 이미지의 “객체화(레이어/오브젝트)”**, **(3) PSD 저장(레이어 유지)**, **(4) WYSIWYG에서 위치/크기/순서/블렌딩/마스크 편집**을 가능하게 만드는 출력 계약을 추가한 버전입니다.

---

## 0) 모델/역할 정의

- **Eye (분류/추출)**  
  - `gemini-3-flash-preview`
- **Brain (기획/카피/슬롯 설계)**  
  - `gemini-3-pro-preview`
- **Painter/Factory (이미지 생성/수정/클린업)**  
  - FAL:
    - `fal-ai/sam2/image` (세그먼트)
    - `fal-ai/imageutils/rembg` (누끼/배경제거)
    - `fal-ai/flux-pro/kontext` (인페인트/아웃페인트/텍스트 제거/수리)
    - `fal-ai/flux-pro/v1.1-pro` (주 생성)
    - `fal-ai/flux-pro/v1.1-ultra` (크리에이티브 확장)
    - `fal-ai/clarity-upscaler` (업스케일)
    - `fal-ai/nano-banana-pro` (선택: 톤/스타일 보강)

**하드 룰:** 최종 산출물 이미지에는 **원본 텍스트 픽셀 0%**.

---

## 1) 임포트 (브레인)

- **모델:** 없음(로직)  
- 원본 상페 이미지(중국 모델/중국어 정보/워터마크 포함) 전부 수집 + RAW 저장(IndexedDB)

---

## 2) 분석/추출 (눈 + 브레인)

- **모델(눈):** `gemini-3-flash-preview`  
- **모델(보조/정리):** `gemini-3-pro-preview` (필요시)

하는 일:
- viewType 분류: `packshot / detail / lifestyle / info_graphic`
- flags: `chinese / large_overlay / text_heavy / watermark`
- OCR 후보 추출(재질/사이즈/구성/주의사항)
- (가능하면) 제품 bbox 좌표 추정

---

## 3) 트랙 분리 (브레인)

- **모델:** 없음(로직) 또는 `gemini-3-pro-preview`

- **INFO 트랙:** `info_graphic`, `text_heavy`, `large_overlay` → **OCR 전용**
- **VISUAL 트랙:** `packshot/detail/텍스트 적은 lifestyle` → **제품 seed 후보**
- **하드 룰:** INFO 트랙 이미지는 **절대 제품 seed로 사용 금지**

---

## 4) 제품 구현 = Clean Seed Pool 만들기 (화가/공장)

목표: **텍스트 0인 제품 PNG 최소 N장(예: 4~8)** 확보

- **세그먼트:** `fal-ai/sam2/image`
- **누끼/배경 제거:** `fal-ai/imageutils/rembg`
- **텍스트 제거/수리:** `fal-ai/flux-pro/kontext`
- **업스케일:** `fal-ai/clarity-upscaler`

규칙:
- Fail-safe로 **“원본 그대로 사용” 금지**
- 실패하면: 다른 컷으로 대체 → 부족하면 `kontext`로 텍스트 제거/수리 → 그래도 부족하면 생성으로 보강(5)

산출물:
- `seed_pool[]` = **클린 제품 에셋 풀(썸네일로 UI 노출)**
- 저장해서 다음에도 재사용(Asset Library)

---

## 5) 베리에이션(각도/상황) 확장 (화가)

- **주 생성:** `fal-ai/flux-pro/v1.1-pro`
- **확장:** `fal-ai/flux-pro/v1.1-ultra` (필요시)
- **아웃페인트/확장:** `fal-ai/flux-pro/kontext`
- **스타일 보강:** `fal-ai/nano-banana-pro` (선택: 톤/연출만)

하는 일:
- `seed_pool` 기반으로 배경/오브제/구도 변주 생성
- 같은 이미지 반복 티 제거: `crop/zoom/배경/오브제/인물` 중 최소 1개 변주 강제

---

## 6) 상세페이지 구성/스토리/카피 기획 (브레인)

- **모델:** `gemini-3-pro-preview`

입력: OCR 구조화 데이터 + `seed_pool/variation_pool` 상태  
출력:
- 섹션 순서/연결
- 섹션별 슬롯 요구(이미지 몇 장, 어떤 타입)
- 한국어 카피 초안(쿠팡 리스크 고려)

---

## 7) 이미지 배치/합성(섹션별 2~3장 가능) (화가 + 로직)

- **모델:** 주로 로직(레이어/배치), 필요 시  
  - `fal-ai/flux-pro/v1.1-pro` / `fal-ai/flux-pro/kontext`

하드 룰:
- 섹션 이미지에는 **원본 텍스트 픽셀 0**
- INFO 트랙은 이미지로 쓰지 않고, **텍스트 오브젝트 생성에만 사용(8)**

---

## 8) 타이포/정보 오브젝트 생성 + 배치 (브레인 + 렌더러)

- **카피/표현:** `gemini-3-pro-preview`
- **이미지로 타이포가 필요하면:** `gemini-3-pro-image-preview` (선택)

하는 일:
- OCR 정보 → 한국어로 재작성 → 배지/표/아이콘 형태로 “새로 렌더”
- 즉 **“글씨는 항상 새로 그린다”** (텍스트는 오브젝트)

---

## 9) WYSIWYG 후보정/재생성 (사람)

- **재생성 버튼 모델:**
  - 배경/연출: `fal-ai/flux-pro/v1.1-pro` / `fal-ai/flux-pro/v1.1-ultra`
  - 수정/아웃페인트: `fal-ai/flux-pro/kontext`

기능:
- `seed_pool/저장 라이브러리`에서 교체
- 오브젝트 이동/크기/문구 수정

---

## 10) 다운/익스포트

- **모델:** 없음(로직)

저장 항목:
- 결과물(최종 PNG/JPG)
- `seed_pool`(재사용 에셋)
- `info_schema`(OCR 구조화 데이터)

---

# A) “객체화” 출력 계약 (WYSIWYG 편집 가능 조건)

WYSIWYG에서 **위치/크기/정렬/레이어 순서/마스크/블렌딩/그룹**이 가능하려면,
이미지를 “하나의 합성 결과물”로만 갖고 있으면 안 되고, **아래처럼 오브젝트 트리를 저장**해야 합니다.

## A-1) 오브젝트 타입(최소 세트)

- `imageLayer`: 제품/배경/소품 이미지 레이어
- `textLayer`: 타이포/카피(폰트/자간/행간/정렬 포함)
- `shapeLayer`: 박스/배지/라인/아이콘 배경
- `maskLayer`: 이미지/그룹 마스크(알파/클리핑)
- `groupLayer`: 묶음(섹션 단위 그룹)

## A-2) 레이어 공통 속성(필수)

- `id`, `name`, `type`
- `visible`, `locked`
- `zIndex` 또는 `stackIndex`
- `transform`: `{ x, y, width, height, rotation, scaleX, scaleY, anchor }`
- `opacity` (0~1)
- `blendMode`: `normal | multiply | screen | overlay | softLight | hardLight | colorBurn | colorDodge | darken | lighten`
- `clipPath/maskRef` (선택)

## A-3) 프로젝트 저장 포맷(권장)

- `project.json` : 오브젝트 트리(섹션별 그룹)
- `assets/` : 레이어 이미지 원본(PNG 권장, 투명 포함)
- `exports/` : 최종 렌더 결과(PNG/JPG), PSD, 썸네일

이 구조만 지키면 “나중에도 에셋으로 재사용”이 쉬워집니다.

---

# B) PSD 저장(레이어 유지) 가능 여부와 조건

## 결론
**가능합니다.** 단, PSD는 포토샵 포맷 특성상 “완전한 100% 호환”은 구현체에 따라 제한이 있습니다.
하지만 WYSIWYG 요구(이동/크기/순서/블렌딩/마스크/텍스트 레이어)는 **현실적으로 구현 가능 범위**입니다.

## 구현 방식(현실적인 선택지)

### B-1) Web(브라우저)에서 PSD Export
- `ag-psd` 같은 PSD writer 라이브러리로 **레이어/텍스트/블렌딩/마스크**를 PSD로 내보내는 방식
- 장점: 사용자 로컬에서 즉시 export 가능
- 단점: 일부 고급 기능(스마트 오브젝트, 복잡한 필터, 일부 블렌드/효과)은 제한될 수 있음

### B-2) Node(서버/로컬 CLI)에서 PSD Export
- WYSIWYG에서 `project.json + assets/`를 저장 → Node에서 PSD 생성
- 장점: 큰 파일/고해상도 PSD 처리 안정적
- 단점: export 단계에서 실행 환경 필요

## PSD로 유지되는 것(목표)
- 레이어(이미지/텍스트/도형)
- 레이어 그룹(섹션 그룹)
- opacity
- blendMode(일부 제한 가능)
- 마스크(알파/클리핑) — 구현에 따라 지원 범위 다름

---

# C) “원본 텍스트 0%”를 보장하려면(필수 체크)

프로젝트가 현재 망가지는 원인과 직결되는 규칙입니다.

- **INFO 트랙 원본 이미지는 절대 최종 레이어로 들어가면 안 됨**
- CleanCut 실패 시 **“원본 사용” 금지**
- Fail-safe는 반드시 아래 중 하나:
  1) `kontext`로 텍스트 제거 후 사용
  2) 다른 seed로 교체
  3) (최후) 생성 기반으로 제품 컷 재구성(단, 동일성 유지)

---

# D) WYSIWYG에서 가능한 편집 범위(요구사항 답)

요청하신 아래 항목은 **오브젝트 트리 + PSD export**로 모두 대응 가능합니다.

- 위치 이동: 가능
- 크기/회전: 가능
- 맨 위/아래(레이어 순서): 가능
- 블렌딩 처리(Blend Mode): 가능(일부 모드 제한 가능)
- 투명도: 가능
- 마스크/클리핑: 가능(지원 범위 내)
- 그룹/섹션 단위 이동: 가능
- 텍스트 수정: 가능(텍스트 레이어로 유지될 때)

---

# E) 최소 구현 우선순위(권장)

1) `seed_pool`를 UI에서 썸네일로 확인 + 저장(Asset Library)
2) Fail-safe에서 “원본 사용” 제거 → 텍스트 제거 후만 통과
3) 오브젝트 트리(`project.json`) 저장
4) PSD export(ag-psd 또는 Node export)

이 순서로 가면 “지금 당장 결과물 퀄”과 “상용화 편집성”이 동시에 올라갑니다.
"""
