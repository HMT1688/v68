// src/config/modelRegistry.ts
/**
 * [V68] Single Model Registry (AI Studio + FAL) — 안정성/오타 방지용 단일 소스
 * - 원칙: "프로젝트 내부에서 모델 문자열 하드코딩 금지"
 * - 원칙: 기존 코드가 참조하던 키들은 alias로 유지(하위호환)
 */

// --------------------
// gemini (AI Studio)
// --------------------
export const gemini = {
    // 3-Layer Safety Net (확정)
    PRIMARY: "gemini-3-pro-preview",
    FALLBACK_1: "gemini-3-flash-preview",
    FALLBACK_2: "gemini-2.5-pro",

    // (선택) 실험용 — 지금은 Flash와 동일하게 두는 게 안전
    EXPERIMENTAL: "gemini-3-flash-preview",
} as const;

export type geminiModel = typeof gemini[keyof typeof gemini];

// --------------------
// fal (Image pipeline)
// --------------------
export const fal = {
    // Segmentation / Cleanup
    BIREFNET_V2: "fal-ai/birefnet/v2",           // input: image_url (string)
    SAM2: "fal-ai/sam2/image",                  // input: image_url (string)  (옵션)
    CLARITY: "fal-ai/clarity-upscaler",         // input: image_url (string)

    // Phase 1 Policy: unify generation/edit core on FLUX 2 Pro Edit
    FLUX_2_PRIMARY: "fal-ai/flux-2-pro/edit",

    // Salvation (Edit) - temporary Nano disable (alias to FLUX 2 Pro Edit)
    NANO_BANANA_EDIT: "fal-ai/flux-2-pro/edit", // input: image_urls (string[])  ✅ 배열

    // Generation (T2I)
    FLUX_PRO: "fal-ai/flux-pro/v1.1",           // legacy fallback
    FLUX_SCHNELL: "fal-ai/flux/schnell",        // input: prompt (string)

    // Img2Img / Variation
    FLUX_REDUX: "fal-ai/flux-pro/v1.1/redux",
    FLUX_KONTEXT: "fal-ai/flux-pro/kontext",
    // FLUX_PRO, REALISM, CLAY removed (defined above or not needed here)

    // Inpaint / Fill
    FLUX_FILL: "fal-ai/flux-pro/v1/fill",       // input: image_url (string) + mask_url (string)

    // --------------------
    // Backward-compatible aliases (기존 코드 절대 안 깨지게)
    // --------------------
    // Step8 / 기존 코드에서 쓰던 명칭들
    BG_PRIMARY: "fal-ai/flux-2-pro/edit",
    BG_FALLBACK: "fal-ai/flux/schnell",
    VARIATION_REDUX: "fal-ai/flux-pro/v1.1/redux",
    SALVATION_EDIT: "fal-ai/flux-2-pro/edit",

    // 과거/혼재 키들
    REMBG: "fal-ai/birefnet/v2",
    SEGMENT: "fal-ai/birefnet/v2",
    NANO_BANANA: "fal-ai/flux-2-pro/edit",


    // Specialized (Required by falClient)
    FLUX_SUBJECT: "fal-ai/flux-subject",
    PRODUCT_PHOTOGRAPHY: "fal-ai/image-apps-v2/product-photography", // [Deprecated in Phase1]
    FLUX_2_FLEX: "fal-ai/flux-2-flex",
    FLUX_2_PRO_EDIT: "fal-ai/flux-2-pro/edit",
} as const;

export type falModel = typeof fal[keyof typeof fal];
