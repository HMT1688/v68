// services/pipeline/step6_variation.ts
import { FAL_MODELS, requireFalClient, subscribeFal, pickFalImageUrl } from "../core/falClient";
import { withTimeout } from "../core/utils";
import type { AssetPool } from "./step5_assets";

// Variations to generate
const MIN_VARIATIONS = 8;
const VAR_TIMEOUT_MS = 25000;
const CLEANUP_TIMEOUT_MS = 20000;

// Prompts designed to work from a clean Product Anchor
const VARIATION_PROMPTS = [
    { type: "angle", prompt: "side view, minimalistic, white background, soft shadow", model: FAL_MODELS.FLUX_REDUX },
    { type: "angle_alt", prompt: "three quarter view, minimalistic, white background", model: FAL_MODELS.FLUX_REDUX },
    { type: "context", prompt: "on a wooden table, warm lighting, cozy atmosphere, product photography", model: FAL_MODELS.FLUX_REDUX },
    { type: "creative", prompt: "floating in air, dramatic lighting, gradient background, advertising shot", model: FAL_MODELS.FLUX_REDUX },
    { type: "detail", prompt: "close up shot, texture detail, professional lighting, macro photography", model: FAL_MODELS.FLUX_REDUX }
];

/**
 * Helper: Call FAL for Variation
 */
async function generateVariation(imageUrl: string, promptInfo: any): Promise<string | null> {
    try {
        console.log(`[Variation] Generating ${promptInfo.type} variation...`);
        const result: any = await withTimeout(
            () => subscribeFal(
                promptInfo.model,
                {
                    prompt: promptInfo.prompt,
                    image_url: imageUrl,
                    strength: 0.75,
                    image_size: "landscape_4_3"
                },
                { logs: true, fallbackModelId: FAL_MODELS.FLUX2_FLEX }
            ),
            VAR_TIMEOUT_MS,
            `variation:${promptInfo.type}`
        );

        let generatedUrl = pickFalImageUrl(result) || null;

        // ------------------------------------------------------------------
        // SAFETY GATE: Text 0% Enforcement (Auto-Inpaint)
        // ------------------------------------------------------------------
        if (generatedUrl) {
            console.log(`[Variation] Safety Gate: Running Text Cleanup for ${promptInfo.type}...`);
            try {
                const safetyResult: any = await withTimeout(
                    () => subscribeFal(
                        FAL_MODELS.FLUX_KONTEXT,
                        {
                            prompt: "remove text, remove watermark, clean background",
                            image_url: generatedUrl
                        },
                        { fallbackModelId: FAL_MODELS.FLUX_PRO }
                    ),
                    CLEANUP_TIMEOUT_MS,
                    `variation_cleanup:${promptInfo.type}`
                );
                const cleaned = pickFalImageUrl(safetyResult);
                if (cleaned) {
                    generatedUrl = cleaned;
                }
            } catch (e) {
                console.warn("[Variation] Safety Gate warning: Cleanup failed, using raw generation.", e);
            }
        }

        return generatedUrl;
    } catch (e) {
        console.warn(`[Variation] Failed to generate ${promptInfo.type}:`, e);
        return null;
    }
}

/**
 * Step 6: VARIATION - Seed Pool Expansion
 * Goal: Generate variations strictly from the PRIMARY ANCHOR.
 * This ensures "Product Identity" remains consistent across all assets.
 */
export const executeVariation = async (
    pool: AssetPool
): Promise<AssetPool> => {
    requireFalClient();

    if (!pool.primaryAnchor) {
        console.warn("[Variation] No Primary Anchor found. Skipping variation step.");
        return pool;
    }

    const anchor = pool.primaryAnchor;
    console.log(`[Variation] 🚀 Starting variation generation using Primary Anchor...`);

    const newVariations: string[] = [];

    // Strategy: Run all prompts against the Anchor.
    // To ensure volume (MIN_VARIATIONS), we can run some prompts (like Context/Creative) multiple times or just run the set.
    // Given 5 prompts, we might want to run them twice to get ~10 images.

    // Pass 1
    const pass1Promises = VARIATION_PROMPTS.map(p => generateVariation(anchor, p));
    // Pass 2 (Repeat to get diversity in generation seeds)
    const pass2Promises = VARIATION_PROMPTS.slice(0, 3).map(p => generateVariation(anchor, p)); // Angle/Context often most useful

    const allPromises = [...pass1Promises, ...pass2Promises];
    const results = await Promise.all(allPromises);

    results.forEach(url => {
        if (url) newVariations.push(url);
    });

    console.log(`[Variation] Generated ${newVariations.length} new variation assets.`);

    return {
        ...pool,
        variations: newVariations
    };
};
