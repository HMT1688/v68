// services/pipeline/step4_factory.ts
import { FAL_MODELS, requireFalClient, subscribeFal, pickFalImageUrl } from "../core/falClient";
import type { NormalizedAsset } from "./step1_import";
import type { RefineInstruction } from "./step3_brain1";
import { analyzeGeneratedImageQuality, scoreQuality } from "../../utils/pipelineUtils";
import { removeBg, generateGeminiImage, generateNanoBananaSalvation } from "../apiService";
import type { AssetMetadata, MasterEmbedding } from "../../types";
import { diagnoseImage, restoreImage } from "./restorationService";
import { compareImageMetrics } from "../../utils/imageCompare";
import { createImageEmbedding, cosineSimilarity } from "../../utils/imageEmbedding";
import { ALLOW_AGGRESSIVE_SALVATION, ENABLE_NANO_SALVATION, LOW_COST_MODE } from "../core/costGuard";

const MASTER_QUALITY_MIN = 70;
const MASTER_SIMILARITY_MIN = 0.33; // [V68 tune] cutout-vs-crop instability 반영
const MASTER_EMBED_SIM_MIN = 0.38;  // [V68 tune] 임베딩 게이트 완화
const QUALITY_MISREAD_SCORE_MAX = 5;
const QUALITY_MISREAD_SIM_MIN = 0.82;
const QUALITY_MISREAD_EMB_MIN = 0.90;
const ANALYSIS_FIRST_MODE =
    String((import.meta as any)?.env?.VITE_ANALYSIS_FIRST_MODE ?? "true").toLowerCase() !== "false";

export interface MasterRefinement {
    sourceIndex: number;
    primaryUrl: string;
    packshotWhite: string;
    alpha: string;
    embed: MasterEmbedding | string;
    similarity: number;
    embeddingSimilarity?: number;
    qualityScore: number;
    validated: boolean;
    fallback?: boolean;
    candidates?: string[]; // [V68] Store salvation candidates for UI
}

// ------------------------------------------------------------------
// HELPER: Vision Quality Check (Immediate)
// ------------------------------------------------------------------
async function checkQuality(imageUrl: string, label: string): Promise<number> {
    try {
        console.log(`[Factory] Checking quality for ${label}...`);
        const result = await analyzeGeneratedImageQuality(imageUrl);
        const score = scoreQuality(result);
        console.log(`[Factory] Quality Score (${label}): ${score}`);
        return score;
    } catch (e) {
        console.warn(`[Factory] Quality check failed for ${label}, assuming 0.`, e);
        return 0;
    }
}

async function checkSimilarity(candidateUrl: string, primaryUrl: string, label: string): Promise<number> {
    try {
        const metrics = await compareImageMetrics(primaryUrl, candidateUrl);
        const similarity = typeof metrics?.similarity === "number" ? metrics.similarity : 0;
        console.log(`[Factory] Similarity (${label}): ${similarity.toFixed(3)}`);
        return similarity;
    } catch (e) {
        console.warn(`[Factory] Similarity check failed for ${label}.`, e);
        return 0;
    }
}

const makeMasterEmbedLegacy = (input: string, sourceIndex: number): string => {
    // Fast deterministic fingerprint (fallback for "MASTER_EMBED")
    let hash = 2166136261;
    for (let i = 0; i < input.length; i++) {
        hash ^= input.charCodeAt(i);
        hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
    }
    return `master_${sourceIndex}_${(hash >>> 0).toString(16)}`;
};

const toWhitePackshot = async (imageUrl: string): Promise<string> => {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = (e) => reject(e);
        el.src = imageUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.width || 1200;
    canvas.height = img.height || 1200;
    const ctx = canvas.getContext("2d");
    if (!ctx) return imageUrl;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
};

const estimateAlphaCoverage = async (imageUrl: string): Promise<number> => {
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.crossOrigin = "anonymous";
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = imageUrl;
        });
        const size = 512;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return 0;
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        let fg = 0;
        const total = size * size;
        for (let i = 3; i < data.length; i += 4) {
            if (data[i] > 4) fg++;
        }
        return total > 0 ? fg / total : 0;
    } catch {
        return 0;
    }
};

const checkEmbeddingSimilarity = async (candidateUrl: string, primaryUrl: string, label: string) => {
    try {
        const [a, b] = await Promise.all([
            createImageEmbedding(primaryUrl),
            createImageEmbedding(candidateUrl),
        ]);
        const sim = cosineSimilarity(a.vector, b.vector);
        console.log(`[Factory] Embedding Similarity (${label}): ${sim.toFixed(3)}`);
        return { similarity: sim, primaryEmbedding: a, candidateEmbedding: b };
    } catch (e) {
        console.warn(`[Factory] Embedding similarity failed for ${label}`, e);
        return { similarity: 0, primaryEmbedding: undefined as any, candidateEmbedding: undefined as any };
    }
};

const toPixelRect = (bbox: any, width: number, height: number) => {
    if (!bbox || typeof bbox.x !== "number" || typeof bbox.y !== "number") return null;
    const bx = Number(bbox.x || 0);
    const by = Number(bbox.y || 0);
    const bw = Number(bbox.w || 0);
    const bh = Number(bbox.h || 0);
    const rawMax = Math.max(Math.abs(bx), Math.abs(by), Math.abs(bw), Math.abs(bh));

    let x = 0, y = 0, w = 0, h = 0;
    if (rawMax <= 1.5) {
        // normalized 0..1
        x = Math.round(bx * width);
        y = Math.round(by * height);
        w = Math.round(bw * width);
        h = Math.round(bh * height);
    } else if (rawMax <= 1005) {
        // normalized 0..1000
        x = Math.round((bx / 1000) * width);
        y = Math.round((by / 1000) * height);
        w = Math.round((bw / 1000) * width);
        h = Math.round((bh / 1000) * height);
    } else {
        // pixel
        x = Math.round(bx);
        y = Math.round(by);
        w = Math.round(bw);
        h = Math.round(bh);
    }

    const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
    const cx = clamp(x, 0, width - 1);
    const cy = clamp(y, 0, height - 1);
    const cw = clamp(w, 1, width - cx);
    const ch = clamp(h, 1, height - cy);
    return { x: cx, y: cy, w: cw, h: ch };
};

const cropByBbox = async (imageUrl: string, bbox: any, label: string): Promise<string> => {
    if (!bbox) return imageUrl;
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.crossOrigin = "anonymous";
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = imageUrl;
        });
        const rect = toPixelRect(bbox, img.width, img.height);
        if (!rect) return imageUrl;

        const marginX = Math.round(rect.w * 0.04);
        const marginY = Math.round(rect.h * 0.04);
        const sx = Math.max(0, rect.x - marginX);
        const sy = Math.max(0, rect.y - marginY);
        const ex = Math.min(img.width, rect.x + rect.w + marginX);
        const ey = Math.min(img.height, rect.y + rect.h + marginY);
        const sw = Math.max(16, ex - sx);
        const sh = Math.max(16, ey - sy);

        const canvas = document.createElement("canvas");
        canvas.width = sw;
        canvas.height = sh;
        const ctx = canvas.getContext("2d");
        if (!ctx) return imageUrl;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
        console.log(`[Factory] ✂️ ${label} cropped by bbox (${sw}x${sh})`);
        return canvas.toDataURL("image/png");
    } catch (e) {
        console.warn(`[Factory] Crop by bbox failed for ${label}, using original`, e);
        return imageUrl;
    }
};

// ------------------------------------------------------------------
// HELPER: Base Generator (Legacy Wrapper)
// ------------------------------------------------------------------
// Note: We mostly use apiService's removeBg and generateGeminiImage now.
// This is kept for any legacy calls or specific refinement if needed.
async function callFalRefinement(imageUrl: string, prompt: string, modelId: string, bbox?: any): Promise<string> {
    requireFalClient();
    console.log(`[Factory] Calling Model: ${modelId} (Guided: ${!!bbox})`);

    if (modelId === FAL_MODELS.REMBG || modelId === FAL_MODELS.BIREFNET_V2) {
        return removeBg(imageUrl, bbox, "birefnet");
    }

    if (modelId === FAL_MODELS.SAM) {
        return removeBg(imageUrl, bbox, "sam2");
    }

    // Default to a Flux call
    const result: any = await subscribeFal(
        modelId,
        {
            prompt: prompt,
            image_url: imageUrl,
            strength: 0.75,
            image_size: "landscape_4_3"
        },
        { logs: true, fallbackModelId: FAL_MODELS.FLUX_SCHNELL }
    );

    const url = pickFalImageUrl(result);
    if (url) return url;

    throw new Error(`Unknown response format from ${modelId}`);
}


/**
 * Step 4: FACTORY - Intelligent Self-Healing Strategy (V3.1 Shortest Formula)
 */
export const executeRefinement = async (
    assets: NormalizedAsset[],
    instructions: RefineInstruction[],
    metadata: AssetMetadata[],
    unifiedProfile?: any
): Promise<{ refinedAssets: string[]; master?: MasterRefinement }> => {
    requireFalClient();
    // [V3.8] Performance Optimization: Concurrent Processing
    const BATCH_SIZE = 2; // Process 2 assets at a time to stay safe with FAL concurrency
    const totalResults: string[] = new Array(assets.length);
    const masterIndex = instructions.find((inst) => inst.action === "reconstruct")?.assetIndex ?? 0;
    let masterResult: MasterRefinement | undefined;

    for (let i = 0; i < instructions.length; i += BATCH_SIZE) {
        const batch = instructions.slice(i, i + BATCH_SIZE);
        console.log(`[Factory] 🚀 Processing Batch: ${i / BATCH_SIZE + 1} (${batch.length} assets)`);

        await Promise.all(batch.map(async (inst) => {
            let targetIndex = inst.assetIndex;
            let original = assets[targetIndex];
            if (!original?.dataUri) {
                const mappedSource = metadata.find((m) => Number(m.fileIndex) === Number(inst.assetIndex))?.sourceFileIndex;
                if (typeof mappedSource === "number" && Number.isFinite(mappedSource) && assets[mappedSource]?.dataUri) {
                    targetIndex = mappedSource;
                    original = assets[targetIndex];
                }
            }
            if (!original?.dataUri) {
                console.warn(`[Factory] skip invalid assetIndex=${inst.assetIndex} (no dataUri)`);
                return;
            }

            const meta = metadata.find((m) =>
                Number(m.fileIndex) === Number(inst.assetIndex) ||
                Number(m.fileIndex) === Number(targetIndex) ||
                Number(m.sourceFileIndex) === Number(targetIndex)
            );
            if (!meta) console.warn(`[Factory] meta missing for index=${inst.assetIndex}`);

            const bbox = (meta as any)?.productBBox || meta?.boundingBox;
            const label = `Asset #${targetIndex}`;
            const isMasterStep = targetIndex === masterIndex || inst.action === "reconstruct";

            try {
                if (ANALYSIS_FIRST_MODE && !isMasterStep) {
                    totalResults[targetIndex] = original.dataUri;
                    return;
                }

                let currentUrl = original.dataUri!;
                let score = 0;
                let primaryUrl = original.dataUri!;

                // --- Phase A-0: Anchor Crop (Master only, strict bbox-first) ---
                if (isMasterStep && bbox) {
                    currentUrl = await cropByBbox(currentUrl, bbox, label);
                    primaryUrl = currentUrl;
                }

                // --- Phase 0: Conditional Normalization (Streamlined) ---
                if (isMasterStep || (meta && meta.qualityScore < 60)) {
                    try {
                        const diagnosis = await diagnoseImage(currentUrl);
                        if (diagnosis.needs_upscale || diagnosis.needs_deblur || diagnosis.needs_inpaint) {
                            currentUrl = await restoreImage(currentUrl, diagnosis);
                            console.log(`[Factory] ✅ ${label} Normalized.`);
                        }
                    } catch (e) {
                        console.warn(`[Factory] Normalization skipped for ${label}`, e);
                    }
                }

                // --- Phase A: Segmentation (BiRefNet First) ---
                let cutoutUrl = "";
                try {
                    // [V68] Direct BiRefNet v2
                    cutoutUrl = await removeBg(currentUrl, bbox, "birefnet");

                    if (isMasterStep) {
                        const coverage = await estimateAlphaCoverage(cutoutUrl);
                        score = await checkQuality(cutoutUrl, `${label}-BiRefNet`);
                        const alphaLooksBroken = coverage < 0.0025 || coverage > 0.985;
                        if (score < 60 || alphaLooksBroken) {
                            console.log(
                                `[Factory] Low Gate (score=${score}, alphaCoverage=${coverage.toFixed(4)}). Trying SAM2 as backup...`
                            );
                            cutoutUrl = await removeBg(currentUrl, bbox, "sam2");
                            score = await checkQuality(cutoutUrl, `${label}-SAM2`);
                            const samCoverage = await estimateAlphaCoverage(cutoutUrl);
                            if (samCoverage < 0.0025 || samCoverage > 0.985) {
                                console.warn(
                                    `[Factory] SAM2 alpha coverage abnormal (${samCoverage.toFixed(4)}), invalidating cutout`
                                );
                                cutoutUrl = "";
                            }
                        }
                    }
                } catch (e) {
                    console.warn(`[Factory] Segmentation failed for ${label}`, e);
                    cutoutUrl = ""; // [V68 Fix] Keep alpha contract strict (do not fallback to opaque source)
                }

                // --- Phase B: Master Candidate Generation (Strict Flow) ---
                if (isMasterStep) {
                    let candidates: string[] = [];
                    let selectedUrl = cutoutUrl || primaryUrl;
                    let isFallback = false;

                    let similarity = 0;
                    let emb = { similarity: 0, primaryEmbedding: undefined as any, candidateEmbedding: undefined as any };

                    if (cutoutUrl) {
                        // 1. Initial Quality Gate (BiRefNet)
                        // [V68 fix] Compare White Packshot vs Original Crop to reduce transparency diff penalty
                        const checkUrl = await toWhitePackshot(cutoutUrl).catch(() => cutoutUrl);

                        similarity = await checkSimilarity(checkUrl, primaryUrl, `${label}-birefnet`);
                        emb = await checkEmbeddingSimilarity(checkUrl, primaryUrl, `${label}-birefnet`);

                        // Specific Gate Logic:
                        // - Quality >= 70
                        // - Similarity OR Embedding 중 하나라도 기준 통과
                        const identityLikely =
                            similarity >= MASTER_SIMILARITY_MIN ||
                            emb.similarity >= MASTER_EMBED_SIM_MIN;
                        const qualityLikelyMisread =
                            score <= QUALITY_MISREAD_SCORE_MAX &&
                            (similarity >= QUALITY_MISREAD_SIM_MIN || emb.similarity >= QUALITY_MISREAD_EMB_MIN);
                        const effectiveQuality = qualityLikelyMisread ? MASTER_QUALITY_MIN : score;
                        if (qualityLikelyMisread) {
                            console.warn(
                                `[Factory] ⚠️ QA score looks misread(score=${score}) with strong identity(sim=${similarity.toFixed(2)}, emb=${emb.similarity.toFixed(2)}). Using effectiveQuality=${effectiveQuality}`
                            );
                        }
                        const isBiRefNetValid =
                            effectiveQuality >= MASTER_QUALITY_MIN &&
                            identityLikely;
                        score = effectiveQuality;

                        if (isBiRefNetValid) {
                            console.log(`[Factory] ✅ BiRefNet Passed Gate (Score:${score}, Sim:${similarity.toFixed(2)})`);
                            candidates = [cutoutUrl];
                        } else {
                            console.warn(`[Factory] ⚠️ BiRefNet Failed Gate (Score:${score}, Sim:${similarity.toFixed(2)}). Triggering Salvation...`);
                        }
                    } else {
                        console.warn(`[Factory] ⚠️ No transparent cutout secured for ${label}. Triggering Salvation...`);
                    }

                    if (candidates.length === 0) {
                        const shouldTrySalvation =
                            !!ENABLE_NANO_SALVATION &&
                            (
                                !cutoutUrl ||
                                (score < MASTER_QUALITY_MIN && similarity < 0.55 && emb.similarity < 0.62)
                            );

                        if (!shouldTrySalvation) {
                            console.log(
                                `[Factory] Salvation skipped (identity is already strong). score=${score.toFixed(1)} sim=${similarity.toFixed(2)} emb=${emb.similarity.toFixed(2)}`
                            );
                            if (cutoutUrl) {
                                // [Fix] 스킵했으면 기존 cutout을 채택해야 함(불필요 fallback 방지)
                                candidates = [cutoutUrl];
                                selectedUrl = cutoutUrl;
                                isFallback = false;
                            }
                        }

                        // 2. Salvation (Nano Banana) - 비용 최적화: 순차 실행 + 조기 중단
                        if (shouldTrySalvation) {
                            const modes = LOW_COST_MODE
                                ? (["standard"] as const)
                                : ALLOW_AGGRESSIVE_SALVATION
                                    ? (["standard", "conservative", "aggressive"] as const)
                                    : (["standard", "conservative"] as const);

                            const successfulCandidates: string[] = [];
                            for (const mode of modes) {
                                try {
                                    const url = await generateNanoBananaSalvation(original.dataUri, mode);
                                    if (url) successfulCandidates.push(url);
                                    if (LOW_COST_MODE && successfulCandidates.length > 0) break;
                                } catch (e) {
                                    console.warn(`[Factory] Salvation (${mode}) failed`, e);
                                }
                            }

                            if (successfulCandidates.length > 0) {
                                console.log(`[Factory] ✅ Salvation Success: ${successfulCandidates.length} candidates.`);
                                candidates = successfulCandidates;

                                // Default to "Standard" (first one) or best available
                                selectedUrl = candidates[0];

                                // Re-validate strictly for metadata, but loosely for acceptance
                                score = await checkQuality(selectedUrl, `${label}-salvation-A`);
                                similarity = await checkSimilarity(selectedUrl, primaryUrl, `${label}-salvation-A`);
                                emb = await checkEmbeddingSimilarity(selectedUrl, primaryUrl, `${label}-salvation-A`);
                            } else {
                                console.error(`[Factory] ❌ All Salvation Attempts Failed.`);
                                isFallback = true;
                            }
                        }
                    }

                    // 3. Emergency Fallback (If both BiRefNet and Salvation failed)
                    if (isFallback || candidates.length === 0) {
                        console.warn(`[Factory] 🚨 ACTIVATING EMERGENCY FALLBACK (Original Crop)`);
                        selectedUrl = primaryUrl; // Original Crop
                        candidates = [primaryUrl];
                        isFallback = true;

                        // Mock metrics for fallback
                        similarity = 1.0;
                        emb = { similarity: 1.0 } as any;
                        score = 100; // Force valid to prevent UI lock
                    }

                    // 4. Construct Master Record

                    // [V68 Fix] Emergency White Packshot Ensure
                    // If fallback, forcing a white canvas with 'selectedUrl' (original) if not already processed.
                    let packshotWhite = selectedUrl;
                    try {
                        packshotWhite = await toWhitePackshot(selectedUrl);
                    } catch (e) {
                        console.warn("[Factory] toWhitePackshot failed, using raw url", e);
                        packshotWhite = selectedUrl;
                    }

                    const finalEmbed = emb.candidateEmbedding || makeMasterEmbedLegacy(packshotWhite, targetIndex);

                    masterResult = {
                        sourceIndex: targetIndex,
                        primaryUrl: original.dataUri, // Keep original source
                        packshotWhite: packshotWhite, // The Default 'A' choice on white
                        alpha: cutoutUrl,           // ✅ strict: transparent cutout only
                        embed: finalEmbed,
                        similarity: similarity,
                        embeddingSimilarity: emb.similarity,
                        qualityScore: score,
                        validated: !!cutoutUrl,      // strict alpha contract
                        fallback: isFallback,
                        candidates: candidates        // The precious list for UI
                    };

                    console.log(`[Factory] 🏆 Master Candidates: [${candidates.length}] ${candidates.join(", ")}`);
                } // End isMasterStep

                totalResults[targetIndex] = cutoutUrl;

            } catch (e: any) {
                console.error(`[Factory] Critical Error processing ${label}`, e);
                totalResults[targetIndex] = original?.dataUri || "";
                if (isMasterStep) {
                    // Emergency catch inside loop
                    const fallbackUrl = original?.dataUri || "";
                    masterResult = {
                        sourceIndex: targetIndex,
                        primaryUrl: fallbackUrl,
                        packshotWhite: fallbackUrl,
                        alpha: "",
                        embed: "error_fallback",
                        similarity: 1.0,
                        embeddingSimilarity: 1.0,
                        qualityScore: 50,
                        validated: false,
                        fallback: true,
                        candidates: []
                    };
                }
            }
        }));
    }

    // Double safety if masterResult is still undefined
    if (!masterResult) {
        // ... (This block is mostly unreachable due to the loop logic above, but kept for safety)
        const fallback = totalResults[masterIndex] || assets[masterIndex]?.dataUri || "";
        masterResult = {
            sourceIndex: masterIndex,
            primaryUrl: fallback,
            packshotWhite: fallback,
            alpha: "",
            embed: "emergency_fallback",
            similarity: 1,
            qualityScore: 50,
            validated: false,
            fallback: true,
            candidates: []
        };
    }

    return {
        refinedAssets: totalResults.map((url, idx) => url || assets[idx]?.dataUri || ""),
        master: masterResult,
    };
};
