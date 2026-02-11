// services/apiService_Legacy.ts
// Compatibility Layer for Pipeline 1.0 Hooks (usePipeline.ts)
// Mapping to new Pipeline 2.0 Services

import { MODELS as GEMINI_MODELS } from "./core/geminiClient";
import { FAL_MODELS, getFalBalance as getFalBalanceCore } from "./core/falClient";
import * as utils from "./core/utils";
import * as api from "./apiService";
import * as step2 from "./pipeline/step2_sensing";
import * as step7 from "./pipeline/step7_brain2";
import type { AssetMetadata, Plan } from "../types";
import type { NormalizedAsset } from "./pipeline/step1_import";

// Re-exports
export const MODELS = GEMINI_MODELS;
export const fileToPart = utils.fileToPart;
export const dataUriFromInline = utils.dataUriFromInline;
export const cleanJsonText = utils.cleanJsonText;
export { removeBg, generateProductMultiView, analyzeGeneratedImageQuality } from "./apiService";

// Fal
export const getFalBalance = getFalBalanceCore;

// ------------------------------------------------------------------
// Legacy: Sensing (Mapped to Step 2)
// ------------------------------------------------------------------

export const analyzeAsset = async (file: File, index: number, model: string): Promise<AssetMetadata> => {
    // Adapter: Call Step 2 Logic for single asset (mocking NormalizedAsset)
    const part = await utils.fileToPart(file);
    const dataUri = utils.dataUriFromInline(part.inlineData) || "";

    // Use step2 logic but stripped down or just use the new Parallel analyzer
    // For legacy single call compatibility:
    const mockNormalized: any = { dataUri, meta: { format: file.type } };
    const { assets } = await step2.analyzeSensing([mockNormalized], "Legacy Product");
    return assets[0];
};

export const analyzeAllAssetsTogether = async (
    files: File[],
    productName: string,
    onProgress?: (completed: number, total: number) => void
) => {
    // Adapter: Map Files -> NormalizedAssets -> Step 2
    const normalized = await Promise.all(files.map(async (f, i) => {
        const part = await utils.fileToPart(f);
        return {
            dataUri: utils.dataUriFromInline(part.inlineData) || "",
            meta: { format: f.type, fileIndex: i }
        } as any;
    }));

    const { assets, unifiedProfile } = await step2.analyzeSensing(normalized, productName, onProgress);

    return { assets, unifiedProfile };
};

export const analyzeProductSensing = async (
    productName: string,
    assets: AssetMetadata[],
    unifiedProfile?: any
) => {
    // Pipeline 2.0 Integration: Pass-through unifiedProfile data
    if (unifiedProfile) {
        return {
            productName: unifiedProfile.productName || productName,
            category: unifiedProfile.category || "General",
            features: unifiedProfile.features || ["High Quality", "Professional"],
            designStrategy: unifiedProfile.designStrategy || "Clean Grid",
            targetAudience: unifiedProfile.targetAudience || "General Public",
            recommendedPageCount: 5,
            productDescription: unifiedProfile.productDescription,
            masterCuts: unifiedProfile.masterCuts, // Pass Dual-Masters
            // Legacy fallbacks
            sellingPoints: unifiedProfile.features || [],
            concept: unifiedProfile.designStrategy || "Modern",
            visualConcept: "White Background",
            colorPalette: ["#FFFFFF"],
            mood: "Clean",
            layoutRecommendation: "Vertical Stack",
        };
    }

    // Fallback if no profile
    return {
        productName,
        category: "General",
        sellingPoints: ["High Quality", "Professional"],
        concept: "Clean & Modern",
        visualConcept: "White Background",
        targetAudience: "General Public",
        colorPalette: ["#FFFFFF"],
        mood: "Clean",
        layoutRecommendation: "Vertical Stack",
        features: ["High Quality", "Professional"],
        designStrategy: "Clean Grid",
        recommendedPageCount: 5
    };
};

// ------------------------------------------------------------------
// Legacy: Factory / Cutout (Mapped to apiService.removeBg)
// ------------------------------------------------------------------

export const segmentWithSam = async (dataUri: string, box: any): Promise<string> => {
    // Legacy SAM2 call. Map to Rembg for now (or call SAM2 via FAL if needed, but Step 4 prefers Rembg)
    return api.removeBg(dataUri);
};

export const decideModelCutCount = (...args: any[]) => 1;

export const synthesizeAssets = async () => { return {}; }; // Mock

// ------------------------------------------------------------------
// Legacy: Brain (Mapped to Step 7)
// ------------------------------------------------------------------

export const analyzeProductPlan = async (
    productName: string,
    inventory: AssetMetadata[],
    sensingReport: any,
    unifiedProfile: any,
    feedback?: string
): Promise<{ plan: Plan }> => {
    // Legacy called this. Step 7 exports `buildWhiteAidaPlan`.
    // We need to map arguments.

    // Mock AssetPool for Step 7 (it needs it)
    const pool: any = {
        primaryAnchor: "", // Will be filled dynamically if possible? No, legacy flow is different.
        sameProduct: [],
        variations: [],
        cleaned: [],
        rejected: []
    };

    // If we are in "Legacy Mode" via usePipeline, we might likely be using the new Brain anyway if we updated usePipeline?.
    // But usePipeline expects `analyzeProductPlan` signature.

    // Call Step 7
    // Constraint: Step 7 `buildWhiteAidaPlan` is synchronous and deterministic now!
    // But legacy expects async.

    const plan = await step7.planSections(pool, productName);

    return { plan: plan as any };
};

// ------------------------------------------------------------------
// Legacy: Creation (Mapped to Step 8 / Fal)
// ------------------------------------------------------------------

export const generateModelCutWithPainter = async (...args: any[]) => { return ""; }; // Deprecated

export const generatePainterScene = async (dataUri: string, prompt: string, useFlux = false) => {
    // This was "Inpainting/Outpainting".
    // Map to MultiView or Flux Pro
    return api.generateProductMultiView(dataUri, prompt, "lifestyle");
};

export const composeCutoutOnBackground = async (
    cutoutUrl: string,
    bbox: any,
    aspect: string,
    style: string,
    type: string,
    gradient?: any
) => {
    // Simple composite Logic? Or just return the cutout on white (Step 8 Logic).
    // Legacy usePipeline tries to compose.
    // Return cutoutUrl (transparent) and let Frontend handle it?
    // OR create a simple white background composite via FAL?
    // For now, return cutoutUrl to avoid breaking flow (Frontend might layer it).
    return cutoutUrl;
};

// ------------------------------------------------------------------
// Utils
// ------------------------------------------------------------------

export const pickTopK = (assets: any[], k: number, log?: any, context?: string) => {
    // Simple quality sort
    return [...assets]
        .sort((a, b) => (b.qualityScore || 0) - (a.qualityScore || 0))
        .slice(0, k);
};
