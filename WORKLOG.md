# V68 Studio Development Worklog
**Date:** 2026-01-30
**Status:** Alpha - Fal.ai Engine Integrated

## 🛠️ Summary of Achievements

Today, we evolved the V68 Studio from a basic Gemini-powered generator into a sophisticated, hybrid-engine eCommerce design tool capable of high-fidelity product preservation.

---

## 📅 Technical Milestones

### 1. Architecture Evolution (The "Hybrid" Shift)
*   **Initial State:** Attempted to use Vertex AI for everything. Faced region limitations (404) and model unavailability for Gemini 3.
*   **The Fix:** Implemented a **Hybrid Pipeline**.
    *   **Intelligence (Sensing/Brain):** Google AI Studio (Gemini 3 Flash/Pro) via API Key.
    *   **Production (Factory):** Google Vertex AI (Imagen 3/4) via Service Account Token.
*   **Result:** Stable access to the latest models while maintaining enterprise-grade image generation.

### 2. Typography & UX Revolution
*   **Rich Text Control:** Added a dedicated typography panel in the Right Panel.
    *   Units switched from scale multipliers to **Point (pt)** for professional designer familiarity.
    *   Implemented **Line Height**, **Letter Spacing**, and **Box Opacity** controls.
    *   Added **Smart Alignment** (Left, Center, Right) buttons.
*   **Korean eCommerce Optimization:** Tuned the Brain's persona to "Elite Coupang MD". Enforced clean, minimalist AIDA layouts instead of "cheap sales" hooks. Removed HTML tags in favor of natural line breaks (\n).

### 3. Product Preservation (The "Truck" Incident)
*   **Problem:** Imagen 3/4 was "hallucinating" products (e.g., turning a walking cane into a 4-wheeled truck) because it prioritized text prompts over image pixels.
*   **Google-side Fixes:** Attempted `editConfig: product-image` and strict Negative Prompts. Improved results but still faced inconsistency in complex backgrounds.
*   **The Solution (Fal.ai):** Transitioned the generation engine to **Fal.ai (Stable Diffusion XL + ControlNet)**.
    *   Integrated **Canny Edge ControlNet** to "lock" the product's physical shape.
    *   Set `controlnet_conditioning_scale` to 0.9 to ensure 90%+ structural fidelity.

### 4. Project Management & Exports
*   **4-Way Download System:**
    1.  Single Section (Composite with Text)
    2.  Single Section (Raw Image)
    3.  Full Page (Merged Composite Strip)
    4.  Full Page (Merged Raw Image Strip)
*   **Local Persistence:** Implemented **Save/Load Project** functionality. Users can download a `.json` file of their entire project state and resume work anytime without re-generating (saving credits).

---

## 🔒 Security & Environment
*   **Key Management:** Migrated sensitive keys (FAL_KEY) to `.env.local`.
*   **Fallback Logic:** Strengthened `withRetry` with exponential backoff to handle 429 Rate Limits and 400 Bad Request errors.

---

## 📝 Current Stack
- **Frontend:** React + Tailwind CSS
- **Vision/Logic:** Gemini 3 Flash/Pro (Google AI Studio)
- **Image Engine:** Fal.ai (SDXL + ControlNet Canny)
- **Storage:** Local (.json)

---
*End of Day Log - V68 Studio is now ready for high-fidelity product testing.*
- 2026-01-30 22:43 KST — ControlNet 비활성화 + BG-only 강제 + 422 방지
- 2026-01-30 22:54 KST — B모드 fast-sdxl 고정 / ControlNet 제거 / 422 방지
- 2026-01-30 23:34 KST — BG 전략 자동화(bgMode) + fast-sdxl BG-only 프롬프트 템플릿 적용
- 2026-01-31 00:00 KST — 누끼 파이프라인(Bria→rembg→upscale) 전환 + BG 생성 제거 + 422 방지 로그
- 2026-01-31 00:39 KST — 1컷 프리셋 버튼 + textBlocks 렌더 복구 + 오버레이 텍스트 facts 반영
- 2026-01-31 01:15 KST — 1컷/풀페이지 파이프라인 분리 + 모델컷 Gemini 생성 시도 + textBlocks SSOT 강화
- 2026-01-31 01:29 KST — 1컷 Top-K 분석/선택 + 모델컷 Pro-Image 조건 강화 + OBJECT_SCENE 프리셋 타입 추가
- 2026-01-31 01:33 KST — 1컷 Top-K 누끼 적용 + Flash/Pro 카피 1회 허용 + OBJECT_SCENE 버튼 추가
- 2026-01-31 01:34 KST — Top-K remove-bg 품질 스코어링 추가(최고 마스크 1개 선택)
