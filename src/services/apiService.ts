// services/apiService.ts
import * as fal from "@fal-ai/serverless-client"; // [V68] Import FAL
import { FAL_MODELS, requireFalClient, subscribeFal } from "./core/falClient";
import { getGeminiClient, MODELS } from "./core/geminiClient";
import { withRetry, cleanJsonText } from "./core/utils";
import { pickFalImageUrl } from "./core/falClient";
import { addPaddingToImage } from "../utils/downloadUtils";
import { fal as endpoints } from "../config/modelRegistry";
import { uploadDataUriToGcs } from "./core/gcsClient";
import { canRunNano, noteNanoCall, noteNanoDenied } from "./core/costGuard";
import type { BoundingBox } from "../types";

// ----------------------------
// REMBG (Background Removal)
// ----------------------------
export const removeBg = async (
    imageDataUriOrUrl: string,
    bbox?: BoundingBox,
    engine: "birefnet" | "rembg" | "sam2" = "birefnet"
): Promise<string> => {
    requireFalClient();

    let modelId: string = FAL_MODELS.BIREFNET_V2;
    if (engine === "sam2") modelId = FAL_MODELS.SAM;
    if (engine === "rembg") modelId = FAL_MODELS.REMBG;
    const input: any = { image_url: imageDataUriOrUrl };

    if (bbox && engine === "sam2") {
        // [V3.4] SAM2 Fix: Convert normalized (0..1) to absolute pixels
        try {
            console.log(`[SAM2] Converting normalized BBox to pixels...`, bbox);
            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
                const i = new Image();
                i.crossOrigin = "anonymous";
                i.onload = () => resolve(i);
                i.onerror = reject;
                i.src = imageDataUriOrUrl;
            });

            const bx = Number(bbox.x || 0);
            const by = Number(bbox.y || 0);
            const bw = Number(bbox.w || 0);
            const bh = Number(bbox.h || 0);
            const maxRaw = Math.max(Math.abs(bx), Math.abs(by), Math.abs(bw), Math.abs(bh));

            // bbox format detection:
            // - <=1.5: normalized 0..1
            // - <=1005: normalized 0..1000
            // - else: pixel coords
            let x1 = 0, y1 = 0, x2 = img.width - 1, y2 = img.height - 1;
            let mode: "norm_1" | "norm_1000" | "pixel" = "norm_1000";

            if (maxRaw <= 1.5) {
                mode = "norm_1";
                x1 = Math.round(bx * img.width);
                y1 = Math.round(by * img.height);
                x2 = Math.round((bx + bw) * img.width);
                y2 = Math.round((by + bh) * img.height);
            } else if (maxRaw <= 1005) {
                mode = "norm_1000";
                x1 = Math.round((bx / 1000) * img.width);
                y1 = Math.round((by / 1000) * img.height);
                x2 = Math.round(((bx + bw) / 1000) * img.width);
                y2 = Math.round(((by + bh) / 1000) * img.height);
            } else {
                mode = "pixel";
                x1 = Math.round(bx);
                y1 = Math.round(by);
                x2 = Math.round(bx + bw);
                y2 = Math.round(by + bh);
            }

            const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
            let x_min = clamp(x1, 0, img.width - 1);
            let y_min = clamp(y1, 0, img.height - 1);
            let x_max = clamp(x2, 0, img.width - 1);
            let y_max = clamp(y2, 0, img.height - 1);

            // ensure valid box
            if (x_max <= x_min) x_max = Math.min(img.width - 1, x_min + 1);
            if (y_max <= y_min) y_max = Math.min(img.height - 1, y_min + 1);

            console.log(
                `[SAM2] Parsed Pixels(${mode}): ${x_min}, ${y_min}, ${x_max}, ${y_max} (Original: ${img.width}x${img.height})`
            );

            // Official Schema: box_prompts: [{ x_min, y_min, x_max, y_max }]
            input.box_prompts = [{ x_min, y_min, x_max, y_max }];
        } catch (e) {
            console.warn(`[SAM2] Failed to load image for BBox conversion, falling back to auto`, e);
            // If image load fails, we don't send box_prompts and let it auto-segment
        }
    }

    // ✅ SAM2는 기본적으로 마스크(흑/백)만 반환될 수 있음.
    // apply_mask=true로 "마스크 적용된 이미지(알파 포함)"를 받아서 누끼/합성에 사용.
    if (engine === "sam2") {
        input.apply_mask = true;
        input.output_format = "png";
    }

    const out: any = await withRetry(() => subscribeFal(modelId, input, { logs: true }), 2, 2000);

    return pickFalImageUrl(out) || "";
};

// ----------------------------
// QA: Generated Image Quality Check (Gemini Vision)
// ----------------------------
export const analyzeGeneratedImageQuality = async (urlOrDataUri: string) => {
    const { genAI } = getGeminiClient();
    // QA는 속도 우선: Flash 고정
    const model = genAI.getGenerativeModel({
        model: MODELS.SENSING,
        generationConfig: { responseMimeType: "application/json" },
    });

    const prompt = `
You are a strict QA inspector for e-commerce product images.
Check for text/watermarks, Chinese characters, blur, and product visibility.
Return ONLY valid JSON (no markdown).

Schema:
{
  "hasText": true|false,
  "hasChinese": true|false,
  "hasWatermark": true|false,
  "blurScore": 0-100,
  "productVisibility": 0-100,
  "overallAesthetic": 0-100,
  "notes": "short"
}
  `.trim();

    // Helper to handle URL vs DataURI for Gemini
    let imagePart;
    if (urlOrDataUri.startsWith("data:")) {
        imagePart = { inlineData: { data: urlOrDataUri.split(",")[1], mimeType: "image/png" } };
    } else {
        // Remote URL: Fetch it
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
            console.warn("[QA] Failed to fetch image for analysis, skipping QA", e);
            return { overallAesthetic: 50 }; // Default neutral
        }
    }

    const result = await withRetry(
        () => model.generateContent([{ text: prompt }, imagePart]),
        1,
        800
    );
    return JSON.parse(cleanJsonText(result.response.text()));
};

// ----------------------------
// MULTI-VIEW GENERATION (FAL ControlNet)
// ----------------------------
export const generateProductMultiView = async (
    referenceImageUrl: string,
    prompt: string,
    viewType: string,
    strength: number = 0.92 // 0.92 (Aggressive rewrite to remove chinese text)
): Promise<string> => {
    requireFalClient();

    // Pre-process: Add Padding (Outpainting Effect)
    // 잘린 이미지가 들어와도 완성을 유도하기 위해 20% 여백 추가
    const paddedImageUrl = await addPaddingToImage(referenceImageUrl, 0.2);

    // 프롬프트 보정: 텍스트 및 인물 제거 강화 + 완결성(Full View)
    // D-1 Integrity: "Do not change shape" emphasize
    const engineeredPrompt = `
Product photography of ${prompt}. 
View: ${viewType}, Full view showing complete product shape, uncropped edges.
Single isolated product object, centered composition.

**INTEGRITY CHECK**:
- Maintain exact product proportions and details.
- Clean text removal (if requested) but preserve logos if essential (unless 'clean' request).

🚫 NEGATIVE: No human, no face, no model, no body parts, no hands.
🚫 NEGATIVE: No extra text, no watermark, no chinese characters, no phantom objects.
Professional studio lighting, 8k resolution, highly detailed, photorealistic.
Clean white background, minimal style.
`.trim();

    // Using Flux Redux (Image-to-Image / Variation) as per user request
    const modelId = endpoints.FLUX_REDUX;

    const out: any = await withRetry(
        () =>
            subscribeFal(
                modelId,
                {
                    prompt: engineeredPrompt,
                    image_url: paddedImageUrl, // Use Padded Image
                    strength: 0.85,
                    guidance_scale: 7.5,
                    num_inference_steps: 40,
                    enable_safety_checker: false,
                },
                { logs: true, fallbackModelId: FAL_MODELS.FLUX_SCHNELL } // Schnel Fallback
            ),
        2,
        30000
    );

    const url = out?.images?.[0]?.url;
    if (!url) throw new Error("fal multi-view generation failed");
    return url;
};

// ----------------------------
// NANO BANANA SALVATION (User Requested: "Gemini 3 Pro Image Edit" equivalent)
// ----------------------------
export const generateNanoBananaSalvation = async (
    referenceImageUrl: string,
    mode: "standard" | "conservative" | "aggressive"
): Promise<string> => {
    requireFalClient();
    if (!canRunNano()) {
        noteNanoDenied();
        throw new Error("[CostGuard] Nano Banana call skipped (budget reached)");
    }
    noteNanoCall();

    let prompt = "";
    let strength = 0.95;

    // 1) Conservative (보수형): Keep exact, remove bg only
    if (mode === "conservative") {
        prompt = `
Keep the product exactly the same as the input: same shape, proportions, details, textures, colors, print, logos, and defects.
Do not redesign or beautify the product. Do not add or remove parts.
Remove only the background and unwanted artifacts (hands, props, reflections, glare, watermark, text).
Output a clean white seamless background (#FFFFFF).
Preserve crisp edges; avoid halo, fringing, or cut marks.
Keep the product centered, full product visible, with natural perspective.
Very soft shadow only if it already exists; otherwise no shadow.

NEGATIVE / DO-NOT:
Do not change color temperature or saturation.
Do not sharpen excessively.
Do not invent missing areas.
        `.trim();
        strength = 0.75; // Proven sweet spot for conservatism
    }
    // 2) Standard (표준형): Packshot, cleanup, slight enhance
    else if (mode === "standard") {
        prompt = `
Create a production-ready packshot on a pure white background.
Identity lock: product must match the input exactly (geometry, proportions, texture pattern, stitching, seams, labels, logo placement, material).
Remove background clutter and all non-product elements (hands, table, hangers, tags if not part of product, watermarks, text overlays).
Fix edge issues: remove fringing/halo, close small holes, restore clean silhouette.
If the product edge is damaged or missing due to cutout, reconstruct only the missing boundary consistent with the original product—no redesign.
Keep lighting neutral and consistent; remove harsh glare if it hides product details.
Output: 1 product, centered, full visible, white background, minimal soft contact shadow.

NEGATIVE / DO-NOT:
No extra props, no new patterns, no new labels, no style changes.
No dramatic relighting or background gradient.
        `.trim();
        strength = 0.92; // High freedom for cleanup
    }
    // 3) Aggressive (공격형/구제용): Fix missing parts, obstructions
    else if (mode === "aggressive") {
        prompt = `
Salvage a clean master packshot from this image.
Strict identity preservation: match the input product exactly (overall form, proportions, features, surface details, brand marks, color, material).
Remove all obstructions and contamination: hands, supports, packaging, reflections, strong shadows, background objects, text/watermark.
If parts of the product are occluded or missing, reconstruct them conservatively using the visible parts as reference; keep symmetry and consistent material/texture.
Remove perspective distortion only if severe; otherwise keep original viewpoint.
Final output: pure white background (#FFFFFF), product isolated, crisp silhouette, no halo, no artifacts, minimal natural contact shadow.

NEGATIVE / DO-NOT:
Do not “improve” the design, do not change style, do not add decorative elements.
Do not change the product color or logo placement.
        `.trim();
        strength = 0.96; // Max freedom for reconstruction
    }

    console.log(`[Salvation] Running Nano Banana (${mode})...`);

    // [V68 Fix] Upload to GCS instead of FAL storage (browser must not call fal storage)
    let finalImageUrl = referenceImageUrl;
    if (referenceImageUrl.startsWith("data:")) {
        console.log(`[Salvation] Uploading Data URI to GCS...`);
        finalImageUrl = await uploadDataUriToGcs(referenceImageUrl);
    }

    // [V68 Safety Guard] Data URI fallback 금지 (Nano Banana rejects long Data URIs)
    if (finalImageUrl.startsWith("data:")) {
        throw new Error("[Salvation] GCS upload failed; refusing to call FAL with dataUri");
    }

    const input = {
        prompt: prompt,
        image_urls: [finalImageUrl], // [V68 Schema Fix] Nano Banana requires plural Array
    };

    const out: any = await withRetry(() => subscribeFal(FAL_MODELS.NANO_BANANA, input, { logs: true }), 2, 30000);

    const url = out?.images?.[0]?.url;
    if (!url) throw new Error("Nano Banana salvation failed");
    return url;
};

// ----------------------------
// NANO BANANA VIEW VARIATION (Master multi-view)
// ----------------------------
export const generateNanoBananaView = async (
    referenceImageUrl: string,
    viewType: "front" | "side" | "back" | "detail",
    productName: string,
    directive?: string
): Promise<string> => {
    requireFalClient();
    if (!canRunNano()) {
        noteNanoDenied();
        throw new Error("[CostGuard] Nano view generation skipped (budget reached)");
    }
    noteNanoCall();

    let finalImageUrl = referenceImageUrl;
    if (referenceImageUrl.startsWith("data:")) {
        finalImageUrl = await uploadDataUriToGcs(referenceImageUrl);
    }
    if (finalImageUrl.startsWith("data:")) {
        throw new Error("[NanoView] GCS upload failed; refusing dataUri");
    }

    const viewPromptMap: Record<string, string> = {
        front: "front view, full product visible",
        side: "strict side view, full product visible",
        back: "strict back view, full product visible",
        detail: "detail close-up while preserving exact product identity",
    };

    const prompt = `
Create a clean white-background product master variation for ${productName}.
${viewPromptMap[viewType] || viewPromptMap.front}.
${directive ? `Camera instruction: ${directive}.` : ""}
Strict identity lock: preserve exact geometry, color, texture, logo, and proportions.
Single complete product only, all parts must stay physically connected and plausible.
No extra parts, no duplicate products, no broken or floating parts.
No text, no letters, no typography, no watermark.
    `.trim();

    const out: any = await withRetry(
        () =>
            subscribeFal(
                FAL_MODELS.NANO_BANANA,
                {
                    prompt,
                    image_urls: [finalImageUrl],
                },
                { logs: true }
            ),
        2,
        20000
    );

    const url = out?.images?.[0]?.url || out?.image?.url || out?.url;
    if (!url) throw new Error("Nano Banana view generation failed");
    return url;
};

// Legacy Export (can map to one of the above if needed, but keeping for compatibility)
export const generateGeminiImage = async (prompt: string, referenceImageUrl?: string): Promise<string> => {
    return generateNanoBananaSalvation(referenceImageUrl || "", "standard");
};
