// services/pipeline/restorationService.ts
import { FAL_MODELS, requireFalClient, pickFalImageUrl, subscribeFal } from "../core/falClient";
import { getGeminiClient, MODELS, callGeminiWithRetry } from "../core/geminiClient";
import { withRetry, cleanJsonText } from "../core/utils";

export interface Diagnosis {
    resolution_score: number; // 0-100
    blur_score: number;       // 0-100 (100 = very blurry)
    noise_score: number;      // 0-100
    text_coverage: number;    // 0-100 (%)
    overall_usability: number; // 0-100
    needs_upscale: boolean;
    needs_deblur: boolean;
    needs_inpaint: boolean;
}

/**
 * Stage 3.5A: Quality Diagnosis (Gemini Vision)
 */
export const diagnoseImage = async (urlOrDataUri: string): Promise<Diagnosis> => {
    const { genAI } = getGeminiClient();
    const model = genAI.getGenerativeModel({
        model: MODELS.SENSING,
        generationConfig: { responseMimeType: "application/json" },
    });

    const prompt = `
Analyze the technical quality of this product image. 
Score the following from 0 to 100:
1. resolution_score (100 = high res, 0 = pixelated)
2. blur_score (100 = extreme motion blur, 0 = sharp)
3. noise_score (100 = extreme grain/noise, 0 = clean)
4. text_coverage (Percentage of image covered by text/watermarks)

Also provide booleans:
- needs_upscale (true if resolution < 60)
- needs_deblur (true if blur_score > 40)
- needs_inpaint (true if text_coverage > 10)

Output ONLY valid JSON.
`.trim();

    let imagePart;
    if (urlOrDataUri.startsWith("data:")) {
        imagePart = { inlineData: { data: urlOrDataUri.split(",")[1], mimeType: "image/png" } };
    } else {
        try {
            const resp = await fetch(urlOrDataUri);
            const blob = await resp.blob();
            const base64 = await new Promise<string>((resolve) => {
                const r = new FileReader();
                r.onload = () => resolve((r.result as string).split(",")[1]);
                r.readAsDataURL(blob);
            });
            imagePart = { inlineData: { data: base64, mimeType: "image/png" } };
        } catch (e) {
            console.warn("[Restoration] Failed to fetch image for diagnosis", e);
            throw e;
        }
    }

    const result = await callGeminiWithRetry(
        () => model.generateContent([{ text: prompt }, imagePart]),
        "Diagnosis: Quality Check",
        { tier: "flash" }
    );
    return JSON.parse(cleanJsonText(result.response.text()));
};

/**
 * Stage 3.5B: Restoration Pipeline (FAL)
 */
export const restoreImage = async (imageUrl: string, diagnosis: Diagnosis): Promise<string> => {
    requireFalClient();
    let currentUrl = imageUrl;

    // 1. Pre-Inpaint (Text Removal) - Highest impact for subsequent segmentation
    if (diagnosis.needs_inpaint) {
        console.log("[Restoration] Stage 1: Clean Up (Removing Text Artifacts)...");
        try {
            // [V3.7] Avoid 422: Don't use FILL if we don't have a specific layer mask yet
            // Using FLUX_PRO with low strength to "clean" the image generally
            // [V3.7] Using FLUX_KONTEXT for superior text/logo removal without masks.
            const prompt = "remove text, remove logo, remove packaging text, clean product packaging, maintain original shape, pure background";
            const res: any = await subscribeFal(
                FAL_MODELS.FLUX_KONTEXT,
                {
                    prompt: prompt,
                    image_url: currentUrl,
                    image_prompt_strength: 0.75, // Critical for Kontext: Balance maintenance vs edit
                    guidance_scale: 3.5,
                },
                { logs: true }
            );
            currentUrl = pickFalImageUrl(res) || currentUrl;
        } catch (e) {
            console.warn("[Restoration] Clean up stage failed, skipping", e);
        }
    }

    // 2. Upscale / Deblur (FAL Clarity)
    if (diagnosis.needs_upscale || diagnosis.needs_deblur) {
        console.log("[Restoration] Stage 2: Upscaling & Debluring...");
        try {
            const res: any = await subscribeFal(
                FAL_MODELS.CLARITY_UPSCALER,
                {
                    image_url: currentUrl,
                    scale: 2,
                    creativity: 0.35, // Low creativity to maintain SKU identity
                },
                { logs: true }
            );
            currentUrl = pickFalImageUrl(res) || currentUrl;
        } catch (e) {
            console.warn("[Restoration] Upscale failed", e);
        }
    }

    return currentUrl;
};
