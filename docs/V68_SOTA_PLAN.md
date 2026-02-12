# 🚀 V68 Hybrid Pipeline: 최신 SOTA 모델 정지안 (2026.02.12)

| 공정 순서 | 단계 (Step) | 현재 모델 (Current) | 추천 최신 모델 (SOTA) | 교체 사유 및 기대 효과 |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 1** | **Sensing (분석)** | gemini-3-flash | (유지) | 초고속 분석 및 태깅 (가성비 최강) |
| **Sensing** | **Planning (설계)** | gemini-3-pro | (유지) | 복잡한 SaaS 상세페이지 레이아웃 기획 |
| **Phase 2** | **Extraction (누끼)** | birefnet/v2 | **fal-ai/ben/v2/image** | 미세 엣지(그림자, 투명도) 보존율 극대화 |
| **Filtering** | **Salvation (수정)** | nano-banana | **fal-ai/flux-2-pro/edit** | 지운 자리를 원본 배경처럼 채우는 지능형 매칭 |
| **Phase 3** | **Variation (변형)** | flux-pro/v1.1/redux | **fal-ai/flux-2-pro** | **Ultra 폐기.** 2.0 엔진으로 더 생생한 각도 변형 |
| **Generation** | **Create (생성)** | flux-pro/v1.1 | **fal-ai/flux-2-pro** | **4MP 초고해상도.** 실사 화보급 프리미엄 질감 |
| **Phase 4** | **Post-Upscale** | clarity-upscaler | (유지) | 흐릿한 엣지 복원 및 최종 선명도 강화 |

---

### 💡 핵심 결정 사항
1. **Flux 2 Pro 전면 도입**: 비용 효율이 낮은 Ultra 모델군을 배제하고, 성능이 입증된 Flux 2 Pro 라인업으로 단일화.
2. **BEN v2 누끼 엔진 채택**: 상업용 제품 이미지 추출에 최적화된 최신 SOTA 모델 적용.
3. **가이드라인**: 2026-02-12 이후 모든 생성 엔진의 기준을 Flux 2.0 세대로 전환함.

---

### ⚡ SaaS Fast Mode (UI 체감 속도 우선)
- 목적: “완벽 정본”보다 “쿠팡 usable 결과”를 빠르게 먼저 확보.
- 코드 반영 플래그(2026-02-12):
  - `VITE_SAAS_FAST_MODE=true`
  - `VITE_SKIP_FACTORY_REFINEMENT=true` (선택)
  - `VITE_FAST_SENSING_MAX_ASSETS=8`
- 동작:
  - Sensing 대상 수 상한 + OCR 대상 축소 + Step6 재시도 최소화
  - strict gate 완화(빠른 편집 진입)
  - side/back/detail은 실패 시 front 기반 즉시 fallback

*(기록 시각: 2026-02-12 00:02 KST)*
