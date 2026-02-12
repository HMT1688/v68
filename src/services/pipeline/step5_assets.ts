// services/pipeline/step5_assets.ts
import type { AssetMetadata, OverlayTextFacts, MasterEmbedding, MasterCut, MasterQualityReport, MasterView, MasterGateReport } from "../../types";
import { compareImageMetrics } from "../../utils/imageCompare";
import type { MasterRefinement } from "./step4_factory";
import { createImageEmbedding, cosineSimilarity } from "../../utils/imageEmbedding";
import { evaluateMasterQualityKpi } from "../../utils/masterQualityKpi";
import { uploadDataUriToGcs } from "../core/gcsClient";
import { MASTER_GATE_MODE } from "../core/costGuard";
import { getRunScoped, setRunScoped } from "../../storage/runScoped";
import { getActiveRunId, purgeAllV68 } from "../../storage/runStorage";

interface DetailCutSeed {
    sourceIndex: number;
    cutoutUrl: string;
    previewUrl: string;
}

interface RunReuseContext {
    runId?: string;
    productFingerprint?: string;
}

interface AnchorReuseCache {
    runId: string;
    fingerprint: string;
    primaryAnchor: string;
    primaryAlpha: string;
    sourceIndex: number;
    qualityScore: number;
    validated: boolean;
}

const ANCHOR_CACHE_KEY = "V68_ANCHOR_CACHE";
const PRODUCT_FP_KEY = "V68_PRODUCT_FP";

export interface MasterBundle {
    sourceIndex: number;
    packshotWhite: string;
    alpha: string;
    embed: MasterEmbedding | string;
    similarityToPrimary: number;
    embeddingSimilarityToPrimary?: number;
    qualityScore: number;
    validated: boolean;
}

export interface AssetPool {
    cleaned: string[];      // Assets with text removed (Basic clean)
    master: MasterBundle;
    primaryAnchor: string;
    primaryAnchorQualityScore: number; // [NEW] Quality score of the anchor (restored)
    sameProduct: string[];
    rejected: string[];
    salvationCandidates?: string[]; // [V68] AI Generated Candidates
    masterKpi?: MasterQualityReport | null;
    masterViews: MasterView[]; // hard contract: 4 views are finalized in Step2.5
    masterGate?: MasterGateReport;
    detailSeeds?: Array<{
        sourceIndex: number;
        alphaUrl: string;
        previewUrl: string;
        score?: number;
    }>;

    // Legacy groups
    cutout: string[];
    variations: string[];
    regenerated: string[];
    outpainted: string[];
    original: string[];

    textData: {
        consolidatedSpecs: string[];
        productName: string;
        keywords: string[];
        rawOverlayFacts: OverlayTextFacts[];
    };
}

/**
 * Step 5: ASSET POOL - 정제된 자원 저장소
 * Error Rate Goal: 0% (Pure logic)
 */
export const createAssetPool = async (
    originalAssets: { dataUri: string; meta: any }[],
    sensingMetadata: AssetMetadata[],
    refinedAssets: string[], // Factory Output
    masterCandidate?: MasterRefinement,
    masterCuts?: MasterCut[], // [NEW] From Step 2
    detailCuts?: DetailCutSeed[], // [NEW] From Step 2 detail extraction
    runContext?: RunReuseContext
): Promise<AssetPool> => {
    const getSimThresholdByViewType = (viewType?: string): number => {
        const vt = (viewType || "").toLowerCase();
        if (vt.includes("lifestyle") || vt.includes("wearing") || vt.includes("use")) return 0.5;
        if (vt.includes("detail") || vt.includes("texture")) return 0.45;
        return 0.55;
    };

    // 1. Initial Filtering (Clean vs Dirty)
    const cleanedAssets: string[] = [];
    const infoGraphics: string[] = [];
    const candidateMap = new Map<string, { url: string; viewType: string; sourceIndex: number }>();

    const registerCandidate = (url: string | undefined, meta: AssetMetadata, sourceIndex: number) => {
        if (!url) return;
        if (!candidateMap.has(url)) {
            candidateMap.set(url, { url, viewType: meta.viewType || "front", sourceIndex });
        }
    };

    sensingMetadata.forEach((meta, idx) => {
        const sourceIndex =
            typeof meta.sourceFileIndex === "number" && Number.isFinite(meta.sourceFileIndex)
                ? meta.sourceFileIndex
                : meta.fileIndex;
        const originalUrl = originalAssets[sourceIndex]?.dataUri || originalAssets[idx]?.dataUri;
        const refinedUrl = refinedAssets[sourceIndex] || refinedAssets[idx];

        // "Dirty" condition (Text, Chinese, InfoGraphic)
        const isDirty = meta.issues.hasChineseText ||
            meta.viewType === "info_graphic" ||
            (meta.overlayTextFacts?.detectedText?.length || 0) > 20 ||
            meta.issues.hasWatermark;

        if (isDirty) {
            if (originalUrl) infoGraphics.push(originalUrl);
        } else {
            // Track B: Candidate for Product Pool
            if (refinedUrl) {
                cleanedAssets.push(refinedUrl);
                registerCandidate(refinedUrl, meta, sourceIndex);
            }

            // Also keep clean originals as candidates for "sameProduct" check
            if (meta.qualityScore >= 60 && originalUrl) {
                registerCandidate(originalUrl, meta, sourceIndex);
            }
        }
    });

    // 2. Identify Primary Anchor
    // Priority: 
    // 0. Dual-Master Extraction (Step 2) - Highest Priority
    // 1. First refined asset (usually from Index 0 or best quality)
    // 2. First clean original
    // 3. Fallback to first original
    const activeRunId = String(runContext?.runId || getActiveRunId() || "").trim();
    const runtimeFingerprint = String(runContext?.productFingerprint || "").trim();
    const scopedFingerprint = activeRunId
        ? String(getRunScoped<string>(PRODUCT_FP_KEY, activeRunId, "") || "").trim()
        : "";

    let allowAnchorReuse =
        !!activeRunId &&
        !!runtimeFingerprint &&
        !!scopedFingerprint &&
        runtimeFingerprint === scopedFingerprint;

    if (activeRunId && runtimeFingerprint && scopedFingerprint && runtimeFingerprint !== scopedFingerprint) {
        console.warn("[AssetPool] fingerprint mismatch detected. Purging V68 cache and forcing regeneration.");
        purgeAllV68();
        allowAnchorReuse = false;
    }

    const cachedAnchor = allowAnchorReuse
        ? getRunScoped<AnchorReuseCache>(ANCHOR_CACHE_KEY, activeRunId, null)
        : null;
    const cachedAnchorValid =
        !!cachedAnchor &&
        cachedAnchor.runId === activeRunId &&
        cachedAnchor.fingerprint === runtimeFingerprint &&
        !!cachedAnchor.primaryAnchor &&
        !!cachedAnchor.validated;
    if (allowAnchorReuse && !cachedAnchorValid) {
        console.warn("[AssetPool] Anchor invalid → force regeneration");
    }
    const reusableAnchor = cachedAnchorValid ? cachedAnchor! : null;

    let primaryAnchor = "";
    let primaryAlpha = "";
    let primarySourceIndex = 0;

    const hasMasterCandidate =
        !!masterCandidate?.packshotWhite &&
        !!masterCandidate?.alpha &&
        (masterCandidate?.validated ?? true);

    if (hasMasterCandidate) {
        // [V68 Fix] Priority 1: Step4 Final Master (validated by factory gate)
        primaryAnchor = masterCandidate!.packshotWhite;
        primaryAlpha = masterCandidate!.alpha;
        primarySourceIndex = masterCandidate!.sourceIndex ?? 0;
        console.log(`[AssetPool] 🏆 Using Factory Master Anchor: index=${primarySourceIndex}`);
    } else if (masterCuts && masterCuts.length > 0 && masterCuts[0].previewUrl) {
        // [Fallback] Step2 Dual-Master result
        const best = masterCuts[0];
        primaryAnchor = best.previewUrl; // White BG URL
        primaryAlpha = best.url;         // Transparent URL
        primarySourceIndex = best.originalIndex;
        console.log(`[AssetPool] 🏆 Using Sensing Master Anchor: index=${primarySourceIndex}`);
    } else if (allowAnchorReuse && reusableAnchor) {
        primaryAnchor = reusableAnchor.primaryAnchor;
        primaryAlpha = reusableAnchor.primaryAlpha || "";
        primarySourceIndex = Number.isFinite(reusableAnchor.sourceIndex as any)
            ? Number(reusableAnchor.sourceIndex)
            : 0;
        console.log(`[AssetPool] ♻️ Reusing run-scoped anchor: index=${primarySourceIndex}`);
    } else {
        // [Legacy] Last-resort fallback
        primaryAnchor = cleanedAssets[0] || originalAssets[0]?.dataUri || "";
        primaryAlpha = "";
        primarySourceIndex = 0;
    }

    // [V68] Safety Guard: Ensure primaryAnchor is URL, not data:
    if (primaryAnchor.startsWith("data:")) {
        console.warn("[AssetPool] ⚠️ primaryAnchor is data: URI. Uploading to GCS...");
        try {
            primaryAnchor = await uploadDataUriToGcs(primaryAnchor);
            console.log(`[AssetPool] ✅ Anchor uploaded: ${primaryAnchor.slice(0, 50)}...`);
        } catch (e) {
            console.error("[AssetPool] ❌ Anchor upload failed. Pipeline may fail.", e);
        }
    }
    if (primaryAlpha.startsWith("data:")) {
        try {
            primaryAlpha = await uploadDataUriToGcs(primaryAlpha);
        } catch (e) {
            console.warn("[AssetPool] Alpha upload failed, clearing alpha (strict mode).", e);
            primaryAlpha = "";
        }
    }
    console.log(`[AssetPool] 🔒 Final Anchor: ${primaryAnchor.startsWith("https") ? "URL ✓" : "⚠️ NOT URL"}`);

    const primaryEmbed = masterCandidate?.embed || `master_${primarySourceIndex}`;
    const primaryEmbedVector =
        typeof primaryEmbed === "string"
            ? null
            : primaryEmbed.vector;

    // 3. Similarity Gate (The 3-Lock)
    // Filter everything against Primary Anchor
    const sameProductPool: string[] = [];
    const rejectedPool: string[] = [];

    // Include master/anchor as mandatory candidate
    if (primaryAnchor) {
        candidateMap.set(primaryAnchor, { url: primaryAnchor, viewType: "front", sourceIndex: primarySourceIndex });
    }
    const candidates = Array.from(candidateMap.values());

    console.log(`[AssetPool] 🔒 Running Similarity Gate on ${candidates.length} candidates...`);

    // We can run this in parallel
    const simChecks = candidates.map(async (candidate) => {
        if (candidate.url === primaryAnchor) {
            return { url: candidate.url, allowed: true, score: 1.0, threshold: 0 };
        }
        try {
            const threshold = getSimThresholdByViewType(candidate.viewType);
            const res = await compareImageMetrics(primaryAnchor, candidate.url);
            let embedSim = 0;
            if (primaryEmbedVector?.length) {
                const candidateEmbedding = await createImageEmbedding(candidate.url);
                embedSim = cosineSimilarity(primaryEmbedVector, candidateEmbedding.vector);
            }
            const finalSim = Math.max(res.similarity, embedSim);
            const allowed = finalSim >= threshold;
            return { url: candidate.url, allowed, score: finalSim, threshold, pixelSim: res.similarity, embedSim };
        } catch (e) {
            console.warn("[AssetPool] Sim check failed", e);
            return { url: candidate.url, allowed: false, score: 0, threshold: 1, pixelSim: 0, embedSim: 0 };
        }
    });

    const results = await Promise.all(simChecks);

    results.forEach(r => {
        if (r.allowed) {
            sameProductPool.push(r.url);
        } else {
            rejectedPool.push(r.url);
        }
        console.log(`[AssetPool] sim=${r.score.toFixed(3)} (px=${r.pixelSim?.toFixed?.(3) ?? "0.000"}, emb=${r.embedSim?.toFixed?.(3) ?? "0.000"}) threshold=${r.threshold.toFixed(2)} -> ${r.allowed ? "ALLOW" : "REJECT"}`);
    });

    // Ensure Anchor is in sameProductPool
    if (!sameProductPool.includes(primaryAnchor)) {
        sameProductPool.unshift(primaryAnchor);
    }

    // [V68] Expose Salvation Candidates to the main pool
    if (masterCandidate?.candidates) {
        masterCandidate.candidates.forEach(c => {
            if (!sameProductPool.includes(c)) sameProductPool.push(c);
        });
    }

    console.log(`[AssetPool] 🔒 Gate Result: Anchor=${primaryAnchor.slice(0, 30)}..., Same=${sameProductPool.length}, Rejected=${rejectedPool.length}`);


    // Find quality score for the primary anchor
    const anchorIndex = Number.isFinite(primarySourceIndex) ? primarySourceIndex : 0;
    const primaryAnchorQualityScore = masterCandidate?.qualityScore || sensingMetadata[anchorIndex]?.qualityScore || 50;

    // 4. Construct Pool
    const pool: AssetPool = {
        cleaned: cleanedAssets,
        master: {
            sourceIndex: primarySourceIndex,
            packshotWhite: primaryAnchor,
            alpha: primaryAlpha,
            embed: primaryEmbed,
            similarityToPrimary: masterCandidate?.similarity || 1,
            embeddingSimilarityToPrimary: masterCandidate?.embeddingSimilarity,
            qualityScore: primaryAnchorQualityScore,
            validated: masterCandidate?.validated ?? !!primaryAlpha,
        },
        primaryAnchor,
        primaryAnchorQualityScore,
        masterKpi: null,
        masterViews: [],
        detailSeeds: (detailCuts || [])
            .map((d) => ({
                sourceIndex: Number.isFinite(d.sourceIndex as any) ? Number(d.sourceIndex) : 0,
                alphaUrl: String(d.cutoutUrl || ""),
                previewUrl: String(d.previewUrl || d.cutoutUrl || ""),
                score: 70,
            }))
            .filter((d) => !!d.alphaUrl && !!d.previewUrl),
        masterGate: {
            requiredViews: 4,
            hasFourViews: false,
            kpiPass95: false,
            kpiPassUsable: false,
            gateMode: MASTER_GATE_MODE,
            checks: {
                identityPass: false,
                diversityPass: false,
                qualityPass: false,
                identityReasons: ["MASTER_FRONT_INVALID"],
                diversityReasons: ["MASTER_VIEWS_NOT_READY"],
                qualityReasons: ["MASTER_KPI_NOT_READY"],
            },
            pass: false,
            reasons: ["MASTER_VIEWS_NOT_READY"],
        },
        sameProduct: sameProductPool,
        rejected: rejectedPool,
        salvationCandidates: masterCandidate?.candidates || [],

        cutout: cleanedAssets,
        variations: [],
        regenerated: [],
        outpainted: [],
        original: originalAssets.map(a => a.dataUri),
        textData: {
            consolidatedSpecs: [],
            productName: "",
            keywords: [],
            rawOverlayFacts: [],
        }
    };

    // 5. Text Data Collection
    const allSpecs = new Set<string>();
    sensingMetadata.forEach(meta => {
        meta.overlayTextFacts?.normalizedFactsKo?.forEach(fact => allSpecs.add(fact));
        if (meta.overlayTextFacts) pool.textData.rawOverlayFacts.push(meta.overlayTextFacts);
    });

    pool.textData.consolidatedSpecs = Array.from(allSpecs);

    // 6. Master KPI Auto Measurement (v1)
    try {
        const referenceUrl =
            masterCandidate?.primaryUrl ||
            originalAssets[primarySourceIndex]?.dataUri ||
            "";
        pool.masterKpi = await evaluateMasterQualityKpi({
            referenceUrl,
            packshotWhiteUrl: primaryAnchor,
            alphaUrl: primaryAlpha,
            similarityHint: masterCandidate?.similarity,
            embeddingSimilarityHint: masterCandidate?.embeddingSimilarity,
        });
        if (pool.masterKpi) {
            console.log(
                `[AssetPool][MasterKPI] score=${pool.masterKpi.masterScore.toFixed(1)} pass95=${pool.masterKpi.pass95} sim=${pool.masterKpi.similarity.toFixed(1)} ocr=${pool.masterKpi.ocrClean.toFixed(1)} alpha=${pool.masterKpi.alphaCoverage.toFixed(1)} edge=${pool.masterKpi.edgeQuality.toFixed(1)}`
            );
        }
    } catch (e) {
        console.warn("[AssetPool] master KPI evaluation failed", e);
    }

    if (activeRunId && primaryAnchor) {
        const cache: AnchorReuseCache = {
            runId: activeRunId,
            fingerprint: runtimeFingerprint || scopedFingerprint || "",
            primaryAnchor,
            primaryAlpha,
            sourceIndex: primarySourceIndex,
            qualityScore: primaryAnchorQualityScore,
            validated: pool.master.validated,
        };
        setRunScoped(ANCHOR_CACHE_KEY, activeRunId, cache);
    }

    return pool;
};
