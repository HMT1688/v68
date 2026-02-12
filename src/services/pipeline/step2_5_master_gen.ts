import { FAL_MODELS, pickFalImageUrl, subscribeFal } from "../core/falClient";
import { uploadDataUriToGcs } from "../core/gcsClient";
import { analyzeGeneratedImageQuality, generateNanoBananaView, generateProductMultiView, removeBg } from "../apiService";
import { whitePreviewFromImageUrl } from "../../utils/imageNode";
import { evaluateMasterQualityKpi } from "../../utils/masterQualityKpi";
import { compareImageMetrics } from "../../utils/imageCompare";
import type { MasterGateReport, MasterView, MasterViewType, AssetMetadata } from "../../types";
import type { AssetPool } from "./step5_assets";
import type { NormalizedAsset } from "./step1_import";
import { ENABLE_NANO_MASTER_VIEW, FRONT_ONLY_MASTER_USAGE, LOW_COST_MODE, MASTER_GATE_MODE, MASTER_VIEW_ATTEMPT_LIMIT, SAAS_FAST_MODE, USABLE_OUTPUT_MODE } from "../core/costGuard";

const REQUIRED_VIEWS: MasterViewType[] = ["front", "side", "back", "detail"];
const MIN_SOURCE_VIEW_SCORE = USABLE_OUTPUT_MODE ? 50 : 62;
const MIN_SYNTH_VIEW_SCORE = USABLE_OUTPUT_MODE ? 45 : 58;
const HARD_EXCLUDE_TEXT_HEAVY_SOURCES =
    String((import.meta as any)?.env?.VITE_HARD_EXCLUDE_TEXT_HEAVY_SOURCES ?? "true").toLowerCase() !== "false";

const VIEW_DIRECTIVES: Record<MasterViewType, string[]> = {
    front: [
        "front orthographic angle, full body centered",
    ],
    side: [
        "true side profile (90-degree), keep full length visible",
        "left side profile, minimal perspective, full body",
        "right side profile, strict silhouette separation",
    ],
    back: [
        "strict rear/back view, full body visible",
        "rear angle with handle orientation preserved",
        "back profile with full shaft and tip included",
    ],
    detail: [
        "detail close-up of functional head and grip texture",
        "detail crop emphasizing material and connector finish",
        "macro-like close detail while keeping product identity",
    ],
    three_quarter: [
        "three-quarter angle, full body visible",
    ],
};

const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, v));

const envNum = (key: string, fallback: number) => {
    const raw = (import.meta as any)?.env?.[key];
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
};

const PLANAR_DEPTH_VARIANCE_MAX = envNum("VITE_MASTER_PLANAR_DEPTH_VARIANCE_MAX", 0.06);
const PLANAR_STRUCTURAL_SIM_MIN = envNum("VITE_MASTER_PLANAR_STRUCTURAL_SIM_MIN", 0.94);
const PLANAR_ASPECT_VARIANCE_MAX = envNum("VITE_MASTER_PLANAR_ASPECT_VARIANCE_MAX", 0.22);

type PlanarGateProfile = {
    isPlanar: boolean;
    depthVariance: number;
    structuralSimilarity: number;
    bboxAspectVariance: number;
    depthVariancePass: boolean;
    structuralSimilarityPass: boolean;
    bboxAspectPass: boolean;
    sampleCount: number;
};

const mean = (arr: number[]) => {
    if (!arr.length) return 0;
    return arr.reduce((sum, x) => sum + x, 0) / arr.length;
};

const stdDev = (arr: number[]) => {
    if (arr.length <= 1) return 0;
    const m = mean(arr);
    const v = arr.reduce((sum, x) => sum + (x - m) * (x - m), 0) / arr.length;
    return Math.sqrt(v);
};

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const hasTextToClean = (meta?: AssetMetadata) =>
    !!meta?.overlayTextFacts?.hasLargeOverlay ||
    !!meta?.overlayTextFacts?.hasChinese ||
    !!meta?.overlayTextFacts?.hasNonKoreanText ||
    (meta?.overlayTextFacts?.detectedText || "").length > 24;

const isTextHeavyMeta = (meta?: AssetMetadata) =>
    !!meta?.overlayTextFacts?.hasLargeOverlay ||
    !!meta?.overlayTextFacts?.hasChinese ||
    (meta?.overlayTextFacts?.detectedText || "").length > 18;

const buildGate = async (
    views: MasterView[],
    masterKpi?: AssetPool["masterKpi"] | null
): Promise<MasterGateReport> => {
    const identityReasons: string[] = [];
    const diversityReasons: string[] = [];
    const qualityReasons: string[] = [];
    const softWarnings: string[] = [];

    const hasFourViews = views.length >= 4 && views.every((v) => !!v.url);
    if (!hasFourViews) diversityReasons.push("MASTER_VIEWS_LT_4");

    const validViewCount = views.filter((v) => !!v.url && !!v.previewUrl).length;
    if (validViewCount === 0) identityReasons.push("MASTER_PRODUCT_MISSING");

    const front = views.find((v) => v.viewType === "front") || views[0];
    if (!front?.url || !front?.previewUrl) identityReasons.push("MASTER_FRONT_INVALID");

    const uniquePreview = new Set(views.map((v) => String(v.previewUrl || "").trim()).filter(Boolean));
    const nonFallbackCount = views.filter((v) => v.source !== "fallback").length;
    if (uniquePreview.size < 3) diversityReasons.push("MASTER_DIVERSITY_LOW");
    if (nonFallbackCount < 2) diversityReasons.push("MASTER_DIVERSITY_SOURCE_WEAK");

    const identitySimilarityMin = MASTER_GATE_MODE === "usable" ? 62 : 88;
    const identityAlphaMin = MASTER_GATE_MODE === "usable" ? 45 : 70;
    const hasValidSimilarity = isFiniteNumber(masterKpi?.similarity);
    const hasValidAlphaCoverage = isFiniteNumber(masterKpi?.alphaCoverage);

    if (hasValidSimilarity && (masterKpi!.similarity < identitySimilarityMin)) {
        identityReasons.push(
            MASTER_GATE_MODE === "usable" ? "MASTER_IDENTITY_SIM_LT_62" : "MASTER_IDENTITY_SIM_LT_88"
        );
    }
    if (hasValidAlphaCoverage && (masterKpi!.alphaCoverage < identityAlphaMin)) {
        identityReasons.push(
            MASTER_GATE_MODE === "usable" ? "MASTER_IDENTITY_ALPHA_LT_45" : "MASTER_IDENTITY_ALPHA_LT_70"
        );
    }

    let kpiPass95 = false;
    let kpiPassUsable = false;
    let qualityPass = false;

    if (!masterKpi) {
        qualityReasons.push("KPI_COMPUTE_FAILED");
    } else {
        kpiPass95 = !!masterKpi.pass95;
        kpiPassUsable = !!masterKpi.passUsable;
        qualityPass = MASTER_GATE_MODE === "usable" ? kpiPassUsable : kpiPass95;
        if (!qualityPass) {
            qualityReasons.push(MASTER_GATE_MODE === "usable" ? "MASTER_KPI_USABLE_FAIL" : "MASTER_KPI_FAIL");
        }
    }

    const planarProfile = await detectPlanarGateProfile(views);
    const diversityOnlyReasons = diversityReasons.filter((r) => r.startsWith("MASTER_DIVERSITY"));
    const diversityRelaxedForPlanar = planarProfile.isPlanar && diversityOnlyReasons.length > 0;
    if (diversityRelaxedForPlanar) {
        softWarnings.push("MASTER_DIVERSITY_RELAXED_PLANAR");
    }
    if (diversityReasons.length > 0) {
        softWarnings.push(...diversityReasons);
    }

    const identityPass = identityReasons.length === 0;
    const diversityPass = diversityReasons.length === 0;
    const hardReasons = [...identityReasons, ...qualityReasons];
    const pass = hardReasons.length === 0;

    return {
        requiredViews: 4,
        hasFourViews,
        kpiPass95,
        kpiPassUsable,
        gateMode: MASTER_GATE_MODE,
        checks: {
            identityPass,
            diversityPass,
            qualityPass,
            identityReasons,
            diversityReasons,
            qualityReasons,
            diversityRelaxed: diversityRelaxedForPlanar,
            hardBlockReasons: hardReasons,
        },
        planarProfile,
        softWarnings,
        pass,
        reasons: hardReasons,
    };
};

const measureDiversity = (views: MasterView[]) => {
    const uniquePreview = new Set(views.map((v) => String(v.previewUrl || "").trim()).filter(Boolean));
    const nonFallbackCount = views.filter((v) => v.source !== "fallback").length;
    return {
        uniquePreviewCount: uniquePreview.size,
        nonFallbackCount,
    };
};

const scoreSimilarityRange = (similarity: number, min: number, max: number) => {
    if (similarity >= min && similarity <= max) return 100;
    if (similarity < min) return clamp((similarity / Math.max(min, 0.01)) * 100);
    const overflow = (similarity - max) / Math.max(1 - max, 0.01);
    return clamp(100 - overflow * 100);
};

const analyzeAlphaShape = async (alphaUrl: string): Promise<{ coverage: number; components: number } | null> => {
    if (typeof window === "undefined") return null;
    try {
        const bmp = await loadBitmap(alphaUrl);
        if (!bmp) return null;

        const maxSide = 192;
        const scale = Math.min(1, maxSide / Math.max(bmp.width || 1, bmp.height || 1));
        const w = Math.max(48, Math.floor((bmp.width || 1) * scale));
        const h = Math.max(48, Math.floor((bmp.height || 1) * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(bmp, 0, 0, w, h);

        const rgba = ctx.getImageData(0, 0, w, h).data;
        const total = w * h;
        const solid = new Uint8Array(total);
        let nonTransparent = 0;
        for (let i = 0; i < total; i++) {
            const a = rgba[i * 4 + 3];
            if (a > 18) {
                solid[i] = 1;
                nonTransparent++;
            }
        }
        const coverage = total > 0 ? nonTransparent / total : 0;

        const visited = new Uint8Array(total);
        let components = 0;
        const minComponentSize = Math.max(10, Math.floor(total * 0.0005));
        const stack = new Int32Array(total);

        for (let idx = 0; idx < total; idx++) {
            if (!solid[idx] || visited[idx]) continue;
            let ptr = 0;
            let size = 0;
            stack[ptr++] = idx;
            visited[idx] = 1;

            while (ptr > 0) {
                const cur = stack[--ptr];
                size++;
                const x = cur % w;
                const y = Math.floor(cur / w);

                const neighbors = [
                    cur - 1,
                    cur + 1,
                    cur - w,
                    cur + w,
                ];
                for (let n = 0; n < neighbors.length; n++) {
                    const nb = neighbors[n];
                    if (nb < 0 || nb >= total) continue;
                    const nx = nb % w;
                    const ny = Math.floor(nb / w);
                    if (Math.abs(nx - x) + Math.abs(ny - y) !== 1) continue;
                    if (!solid[nb] || visited[nb]) continue;
                    visited[nb] = 1;
                    stack[ptr++] = nb;
                }
            }

            if (size >= minComponentSize) components++;
        }

        return { coverage, components };
    } catch {
        return null;
    }
};

const scoreMasterCandidate = async (
    candidatePreviewUrl: string,
    candidateAlphaUrl: string,
    frontPreviewUrl: string,
    viewType: MasterViewType,
    existingViews: MasterView[]
): Promise<number> => {
    let similarity = 0.82;
    let colorDiff = 0.18;
    try {
        const cmp = await compareImageMetrics(frontPreviewUrl, candidatePreviewUrl, 96);
        similarity = cmp.similarity;
        colorDiff = cmp.colorDiff;
    } catch {
        // keep defaults
    }

    const simWindow =
        viewType === "detail"
            ? { min: 0.52, max: 0.97 }
            : { min: 0.62, max: 0.95 };
    const simScore = scoreSimilarityRange(similarity, simWindow.min, simWindow.max);
    const diversityScore = clamp(colorDiff * 220);

    let coverageScore = 75;
    let componentPenalty = 0;
    const shape = await analyzeAlphaShape(candidateAlphaUrl);
    if (shape) {
        const targetCoverage = viewType === "detail" ? { min: 0.03, max: 0.65 } : { min: 0.05, max: 0.78 };
        coverageScore = scoreSimilarityRange(shape.coverage, targetCoverage.min, targetCoverage.max);
        if (shape.components >= 4) componentPenalty = 30;
        else if (shape.components === 3) componentPenalty = 15;
    }

    let duplicatePenalty = 0;
    for (const existing of existingViews) {
        try {
            const cmp = await compareImageMetrics(existing.previewUrl, candidatePreviewUrl, 80);
            if (cmp.similarity > 0.988) {
                duplicatePenalty = Math.max(duplicatePenalty, 35);
            } else if (cmp.similarity > 0.978) {
                duplicatePenalty = Math.max(duplicatePenalty, 18);
            }
        } catch {
            // ignore comparison failure
        }
    }

    const totalScore = clamp(
        simScore * 0.55 +
        coverageScore * 0.25 +
        diversityScore * 0.20 -
        componentPenalty -
        duplicatePenalty
    );
    return Number(totalScore.toFixed(2));
};

const hasTextContamination = async (imageUrl: string) => {
    if (SAAS_FAST_MODE) return false;
    try {
        const qa = await analyzeGeneratedImageQuality(imageUrl);
        return !!qa?.hasText || !!qa?.hasChinese || !!qa?.hasWatermark;
    } catch {
        // QA 실패시 false 반환(과도한 중단 방지)
        return false;
    }
};

const loadBitmap = async (url: string): Promise<ImageBitmap | null> => {
    if (typeof window === "undefined") return null;
    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const blob = await res.blob();
        return await createImageBitmap(blob);
    } catch {
        return null;
    }
};

const extractAlphaBBoxStats = async (
    imageUrl: string
): Promise<{ widthRatio: number; heightRatio: number; aspectRatio: number } | null> => {
    const bmp = await loadBitmap(imageUrl);
    if (!bmp) return null;

    const maxSide = 256;
    const scale = Math.min(1, maxSide / Math.max(bmp.width || 1, bmp.height || 1));
    const w = Math.max(48, Math.floor((bmp.width || 1) * scale));
    const h = Math.max(48, Math.floor((bmp.height || 1) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);

    const rgba = ctx.getImageData(0, 0, w, h).data;
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const alpha = rgba[idx + 3];
            if (alpha <= 18) continue;
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
        }
    }

    if (maxX < minX || maxY < minY) return null;
    const boxW = Math.max(1, maxX - minX + 1);
    const boxH = Math.max(1, maxY - minY + 1);
    return {
        widthRatio: boxW / Math.max(1, w),
        heightRatio: boxH / Math.max(1, h),
        aspectRatio: boxW / Math.max(1, boxH),
    };
};

const detectPlanarGateProfile = async (views: MasterView[]): Promise<PlanarGateProfile> => {
    const fallback: PlanarGateProfile = {
        isPlanar: false,
        depthVariance: 1,
        structuralSimilarity: 0,
        bboxAspectVariance: 1,
        depthVariancePass: false,
        structuralSimilarityPass: false,
        bboxAspectPass: false,
        sampleCount: 0,
    };

    if (typeof window === "undefined") return fallback;

    const front = views.find((v) => v.viewType === "front");
    const side = views.find((v) => v.viewType === "side");
    const back = views.find((v) => v.viewType === "back");
    if (!front || !side || !back) return fallback;

    const viewTriplet = [front, side, back];
    const bboxStats = (
        await Promise.all(
            viewTriplet.map(async (view) => {
                const fromAlpha = await extractAlphaBBoxStats(view.url);
                if (fromAlpha) return fromAlpha;
                return extractAlphaBBoxStats(view.previewUrl);
            })
        )
    ).filter(Boolean) as Array<{ widthRatio: number; heightRatio: number; aspectRatio: number }>;

    if (bboxStats.length < 3) return fallback;

    const widthRatios = bboxStats.map((s) => s.widthRatio);
    const aspectRatios = bboxStats.map((s) => s.aspectRatio);
    const depthVariance = stdDev(widthRatios);
    const bboxAspectVariance = stdDev(aspectRatios);

    const pairs: Array<[MasterView, MasterView]> = [
        [front, side],
        [front, back],
        [side, back],
    ];
    let simSum = 0;
    let simCount = 0;
    for (const [a, b] of pairs) {
        try {
            const cmp = await compareImageMetrics(a.previewUrl, b.previewUrl, 96);
            simSum += cmp.similarity;
            simCount += 1;
        } catch {
            // ignore failed pair
        }
    }
    const structuralSimilarity = simCount > 0 ? simSum / simCount : 0;

    const depthVariancePass = depthVariance <= PLANAR_DEPTH_VARIANCE_MAX;
    const structuralSimilarityPass = structuralSimilarity >= PLANAR_STRUCTURAL_SIM_MIN;
    const bboxAspectPass = bboxAspectVariance <= PLANAR_ASPECT_VARIANCE_MAX;
    const isPlanar = depthVariancePass && structuralSimilarityPass && bboxAspectPass;

    return {
        isPlanar,
        depthVariance,
        structuralSimilarity,
        bboxAspectVariance,
        depthVariancePass,
        structuralSimilarityPass,
        bboxAspectPass,
        sampleCount: bboxStats.length,
    };
};

const createTextMaskDataUri = async (
    imageUrl: string,
    textBoxes: Array<{ bbox: { x: number; y: number; w: number; h: number } }>
): Promise<string | null> => {
    if (typeof window === "undefined") return null;
    if (!textBoxes.length) return null;

    const bmp = await loadBitmap(imageUrl);
    if (!bmp) return null;
    const W = bmp.width || 1;
    const H = bmp.height || 1;

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#fff";

    textBoxes.forEach((tb) => {
        const b = tb.bbox;
        const x = Math.max(0, Math.floor((b.x || 0) * W));
        const y = Math.max(0, Math.floor((b.y || 0) * H));
        const w = Math.max(1, Math.floor((b.w || 0) * W));
        const h = Math.max(1, Math.floor((b.h || 0) * H));
        const pad = Math.max(6, Math.floor(Math.max(w, h) * 0.08));
        const rx = Math.max(0, x - pad);
        const ry = Math.max(0, y - pad);
        const rw = Math.min(W - rx, w + pad * 2);
        const rh = Math.min(H - ry, h + pad * 2);
        ctx.fillRect(rx, ry, rw, rh);
    });

    return canvas.toDataURL("image/png");
};

const viewPrompt = (productName: string, viewType: MasterViewType) => {
    const base = `${productName}, same product identity lock, clean white background, no text, no watermark`;
    if (viewType === "side") return `${base}, strict side view, full product visible`;
    if (viewType === "back") return `${base}, strict back view, full product visible`;
    if (viewType === "detail") return `${base}, close-up detail crop, sharp material texture`;
    return `${base}, front view`;
};

const ensureHttpImage = async (url: string): Promise<string> => {
    if (!url) return "";
    if (url.startsWith("http://") || url.startsWith("https://")) return url;
    if (url.startsWith("data:")) {
        try {
            return await uploadDataUriToGcs(url);
        } catch {
            return url;
        }
    }
    return url;
};

const viewHintScore = (meta: AssetMetadata, target: MasterViewType) => {
    const joined = `${meta.viewType || ""} ${meta.description || ""}`.toLowerCase();
    const has = (re: RegExp) => re.test(joined);

    if (target === "side") {
        if (has(/side|profile|left|right|측면|옆/)) return 1;
        if (has(/front|main|정면|메인/)) return 0.45;
        return 0.25;
    }
    if (target === "back") {
        if (has(/back|rear|후면|뒷|뒤/)) return 1;
        if (has(/side|profile|left|right|측면/)) return 0.55;
        if (has(/front|main|정면|메인/)) return 0.35;
        return 0.2;
    }
    if (target === "detail") {
        if (has(/detail|close|macro|texture|zoom|디테일|확대|클로즈/)) return 1;
        if (has(/side|profile|측면/)) return 0.4;
        return 0.3;
    }

    if (has(/front|main|hero|정면|메인|대표/)) return 1;
    return 0.5;
};

const resolveSourceIndexFromMeta = (meta: AssetMetadata): number => {
    if (Number.isFinite(meta.sourceFileIndex)) return Number(meta.sourceFileIndex);
    if (Number.isFinite(meta.fileIndex)) return Number(meta.fileIndex);
    return 0;
};

const collectViewSourceCandidates = (
    target: MasterViewType,
    sensingMetadata: AssetMetadata[],
    usedSourceIndices: Set<number>,
    frontSourceIndex: number
): number[] => {
    const scored = new Map<number, number>();
    const textHeavyBySource = new Map<number, boolean>();

    for (const meta of sensingMetadata) {
        const sourceIdx = resolveSourceIndexFromMeta(meta);
        if (!Number.isFinite(sourceIdx)) continue;
        if (usedSourceIndices.has(sourceIdx)) continue;

        const quality = clamp(meta.qualityScore || 0, 0, 100) / 100;
        const viewScore = viewHintScore(meta, target);
        const noHand = (meta as any)?.hasHand ? 0.4 : 1;
        const noPerson = (meta as any)?.hasPerson ? 0.6 : 1;
        const productDominant = (meta as any)?.isProductDominant === false ? 0.45 : 1;
        const textHeavy = isTextHeavyMeta(meta);
        const textPenalty = textHeavy ? 0.58 : 1;

        let score = (
            viewScore * 0.5 +
            quality * 0.35 +
            (noHand * noPerson * productDominant) * 0.15
        ) * 100 * textPenalty;

        if (sourceIdx === frontSourceIndex) {
            // 정면과 같은 소스 재사용은 detail에서만 약하게 허용
            score *= target === "detail" ? 0.75 : 0.45;
        }

        const prev = scored.get(sourceIdx) ?? -Infinity;
        if (score > prev) {
            scored.set(sourceIdx, score);
            textHeavyBySource.set(sourceIdx, textHeavy);
        }
    }

    const ordered = Array.from(scored.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([idx]) => idx);

    const cleanFirst = ordered.filter((idx) => !textHeavyBySource.get(idx));
    const fallback = ordered.filter((idx) => textHeavyBySource.get(idx));
    if (HARD_EXCLUDE_TEXT_HEAVY_SOURCES && cleanFirst.length > 0) {
        return cleanFirst.slice(0, 4);
    }
    return [...cleanFirst, ...fallback].slice(0, 4);
};

const collectFrontSourceCandidates = (
    sensingMetadata: AssetMetadata[],
    currentFrontSourceIndex: number
): number[] => {
    const scored = new Map<number, number>();
    const textHeavyBySource = new Map<number, boolean>();

    for (const meta of sensingMetadata) {
        const sourceIdx = resolveSourceIndexFromMeta(meta);
        if (!Number.isFinite(sourceIdx)) continue;
        if (sourceIdx === currentFrontSourceIndex) continue;

        const quality = clamp(meta.qualityScore || 0, 0, 100) / 100;
        const textHeavy = isTextHeavyMeta(meta);
        const noHand = (meta as any)?.hasHand ? 0.5 : 1;
        const noPerson = (meta as any)?.hasPerson ? 0.6 : 1;
        const dominant = (meta as any)?.isProductDominant === false ? 0.45 : 1;

        let score = (
            quality * 0.55 +
            (noHand * noPerson * dominant) * 0.30 +
            (textHeavy ? 0.15 : 1) * 0.15
        ) * 100;

        if (textHeavy) score *= 0.55;

        const prev = scored.get(sourceIdx) ?? -Infinity;
        if (score > prev) {
            scored.set(sourceIdx, score);
            textHeavyBySource.set(sourceIdx, textHeavy);
        }
    }

    const ordered = Array.from(scored.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([idx]) => idx);
    const cleanFirst = ordered.filter((idx) => !textHeavyBySource.get(idx));
    const fallback = ordered.filter((idx) => textHeavyBySource.get(idx));
    if (HARD_EXCLUDE_TEXT_HEAVY_SOURCES && cleanFirst.length > 0) {
        return cleanFirst.slice(0, 6);
    }
    return [...cleanFirst, ...fallback].slice(0, 6);
};

const pickBestMetaForSource = (
    sourceIndex: number,
    target: MasterViewType,
    sensingMetadata: AssetMetadata[]
): AssetMetadata | undefined => {
    const metas = sensingMetadata.filter((m) => resolveSourceIndexFromMeta(m) === sourceIndex);
    if (!metas.length) return undefined;
    return metas
        .slice()
        .sort((a, b) => {
            const aScore = viewHintScore(a, target) * 0.6 + clamp(a.qualityScore || 0, 0, 100) / 100 * 0.4;
            const bScore = viewHintScore(b, target) * 0.6 + clamp(b.qualityScore || 0, 0, 100) / 100 * 0.4;
            return bScore - aScore;
        })[0];
};

const createMasterView = (params: {
    viewType: MasterViewType;
    alphaUrl: string;
    previewUrl: string;
    source: MasterView["source"];
    score?: number;
}): MasterView => ({
    id: `master-view-${params.viewType}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    viewType: params.viewType,
    url: params.alphaUrl,
    previewUrl: params.previewUrl,
    source: params.source,
    score: params.score ?? 80,
});

const tryDetextInpaint = async (
    sourceImageUrl: string,
    meta?: AssetMetadata
): Promise<{ alphaUrl: string; previewUrl: string } | null> => {
    if (SAAS_FAST_MODE) return null;
    const textBoxes = meta?.overlayTextFacts?.textBoxes || [];
    if (!hasTextToClean(meta) || !textBoxes.length) return null;
    const safeSource = await ensureHttpImage(sourceImageUrl);
    if (!safeSource) return null;

    try {
        const maskDataUri = await createTextMaskDataUri(safeSource, textBoxes);
        if (!maskDataUri) return null;
        const maskUrl = await ensureHttpImage(maskDataUri);
        const inpaintOut: any = await subscribeFal(FAL_MODELS.FLUX_FILL, {
            prompt: "문자/워터마크 영역만 배경 패턴으로 복원. 제품 형태/재질/색상 유지. 새로운 글자/숫자/로고 생성 금지.",
            image_url: safeSource,
            mask_url: maskUrl,
            output_format: "png",
            guidance_scale: 3.5,
        });
        const inpaintUrl = pickFalImageUrl(inpaintOut);
        if (!inpaintUrl) return null;
        if (await hasTextContamination(inpaintUrl)) {
            console.warn("[Step6] de-text inpaint produced new text artifacts -> fallback");
            return null;
        }

        const alphaUrl = await removeBg(inpaintUrl, undefined, "birefnet");
        if (!alphaUrl) return null;
        const previewDataUri = await whitePreviewFromImageUrl(alphaUrl, 1000);
        const previewUrl = await ensureHttpImage(previewDataUri);
        if (!previewUrl) return null;
        return { alphaUrl, previewUrl };
    } catch (e) {
        console.warn("[Step6] de-text inpaint failed, keep original master", e);
        return null;
    }
};

const buildMasterViewFromSource = async (
    targetView: MasterViewType,
    sourceIndex: number,
    frontPreviewUrl: string,
    sensingMetadata: AssetMetadata[],
    originalAssets: NormalizedAsset[],
    existingViews: MasterView[]
): Promise<MasterView | null> => {
    const sourceMeta = pickBestMetaForSource(sourceIndex, targetView, sensingMetadata);
    const sourceUrl = originalAssets[sourceIndex]?.dataUri;
    if (!sourceUrl) return null;

    const segBox = ((sourceMeta as any)?.productBBox || sourceMeta?.boundingBox) as any;
    let alphaUrl = "";
    let previewUrl = "";

    try {
        alphaUrl = await removeBg(sourceUrl, segBox, "birefnet");
        if (!alphaUrl) return null;
        const previewDataUri = await whitePreviewFromImageUrl(alphaUrl, 1000);
        previewUrl = await ensureHttpImage(previewDataUri);
        if (!previewUrl) return null;
    } catch {
        return null;
    }

    if (await hasTextContamination(previewUrl)) {
        const cleaned = await tryDetextInpaint(sourceUrl, sourceMeta);
        if (!cleaned) return null;
        alphaUrl = cleaned.alphaUrl;
        previewUrl = cleaned.previewUrl;
        if (await hasTextContamination(previewUrl)) return null;
    }

    const score = await scoreMasterCandidate(
        previewUrl,
        alphaUrl,
        frontPreviewUrl,
        targetView,
        existingViews
    );
    if (score < MIN_SOURCE_VIEW_SCORE) return null;

    return createMasterView({
        viewType: targetView,
        alphaUrl,
        previewUrl,
        source: "factory",
        score,
    });
};

const buildMasterViewFromDetailSeed = async (
    seed: { sourceIndex: number; alphaUrl: string; previewUrl: string; score?: number },
    frontPreviewUrl: string,
    existingViews: MasterView[]
): Promise<MasterView | null> => {
    const alphaUrl = String(seed.alphaUrl || "");
    const previewUrl = String(seed.previewUrl || "");
    if (!alphaUrl || !previewUrl) return null;
    if (await hasTextContamination(previewUrl)) return null;

    const score = await scoreMasterCandidate(
        previewUrl,
        alphaUrl,
        frontPreviewUrl,
        "detail",
        existingViews
    );
    const minScore = Math.max(42, MIN_SOURCE_VIEW_SCORE - 8);
    if (score < minScore) return null;

    return createMasterView({
        viewType: "detail",
        alphaUrl,
        previewUrl,
        source: "factory",
        score,
    });
};

const buildFrontViewFromSource = async (
    sourceIndex: number,
    sensingMetadata: AssetMetadata[],
    originalAssets: NormalizedAsset[]
): Promise<MasterView | null> => {
    const sourceMeta = pickBestMetaForSource(sourceIndex, "front", sensingMetadata);
    const sourceUrl = originalAssets[sourceIndex]?.dataUri;
    if (!sourceUrl) return null;
    const segBox = ((sourceMeta as any)?.productBBox || sourceMeta?.boundingBox) as any;

    try {
        let alphaUrl = await removeBg(sourceUrl, segBox, "birefnet");
        if (!alphaUrl) return null;
        let previewDataUri = await whitePreviewFromImageUrl(alphaUrl, 1000);
        let previewUrl = await ensureHttpImage(previewDataUri);
        if (!previewUrl) return null;

        if (await hasTextContamination(previewUrl)) {
            const cleaned = await tryDetextInpaint(sourceUrl, sourceMeta);
            if (!cleaned) return null;
            alphaUrl = cleaned.alphaUrl;
            previewUrl = cleaned.previewUrl;
            if (await hasTextContamination(previewUrl)) return null;
        }

        const baseQuality = clamp(sourceMeta?.qualityScore || 68, 0, 100);
        const textRisk = isTextHeavyMeta(sourceMeta) ? 26 : 0;
        const score = clamp(baseQuality - textRisk, 0, 100);
        if (score < 45) return null;

        return createMasterView({
            viewType: "front",
            alphaUrl,
            previewUrl,
            source: "factory",
            score: Number(score.toFixed(2)),
        });
    } catch {
        return null;
    }
};

const selectBestFrontFromSources = async (
    candidateIndices: number[],
    sensingMetadata: AssetMetadata[],
    originalAssets: NormalizedAsset[]
): Promise<{ sourceIndex: number; view: MasterView } | null> => {
    let best: { sourceIndex: number; view: MasterView; score: number } | null = null;
    const deduped = Array.from(new Set(candidateIndices.filter((idx) => Number.isFinite(idx))));
    for (const idx of deduped) {
        const view = await buildFrontViewFromSource(idx, sensingMetadata, originalAssets);
        if (!view) continue;
        const meta = pickBestMetaForSource(idx, "front", sensingMetadata);
        const contaminationPenalty = isTextHeavyMeta(meta) ? 24 : 0;
        const qualityBonus = clamp(meta?.qualityScore || 60, 0, 100) * 0.2;
        const score = clamp((view.score || 60) - contaminationPenalty + qualityBonus, 0, 100);
        if (!best || score > best.score) {
            best = { sourceIndex: idx, view, score };
        }
    }
    return best ? { sourceIndex: best.sourceIndex, view: best.view } : null;
};

const synthesizeMasterView = async (
    basePreviewUrl: string,
    productName: string,
    viewType: MasterViewType,
    fallback: MasterView,
    existingViews: MasterView[],
    attemptBoost = 0
): Promise<MasterView> => {
    const directives = VIEW_DIRECTIVES[viewType] || [];
    const candidates: MasterView[] = [];
    const maxAttempts = SAAS_FAST_MODE
        ? 1
        : Math.max(1, MASTER_VIEW_ATTEMPT_LIMIT + Math.max(0, attemptBoost));

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const directive = directives[attempt % Math.max(1, directives.length)];
        try {
            let generated = "";
            if (ENABLE_NANO_MASTER_VIEW) {
                try {
                    const nanoViewType: "front" | "side" | "back" | "detail" =
                        viewType === "three_quarter" ? "side" : viewType;
                    generated = await generateNanoBananaView(
                        basePreviewUrl,
                        nanoViewType,
                        productName,
                        directive
                    );
                } catch (e) {
                    console.warn(`[Step6] ${viewType} nano-view failed(attempt=${attempt + 1}), fallback to flux redux`, e);
                    generated = await generateProductMultiView(basePreviewUrl, viewPrompt(productName, viewType), viewType, 0.9);
                }
            } else {
                generated = await generateProductMultiView(basePreviewUrl, viewPrompt(productName, viewType), viewType, 0.9);
            }

            if (!generated) continue;
            if (!SAAS_FAST_MODE && await hasTextContamination(generated)) {
                console.warn(`[Step6] ${viewType} generated text contamination(attempt=${attempt + 1}) -> skip`);
                continue;
            }

            const alpha = await removeBg(generated, undefined, "birefnet");
            if (!alpha) continue;
            const previewDataUri = await whitePreviewFromImageUrl(alpha, 1000);
            const preview = await ensureHttpImage(previewDataUri);
            if (!preview) continue;
            if (!SAAS_FAST_MODE && await hasTextContamination(preview)) {
                console.warn(`[Step6] ${viewType} preview text contamination(attempt=${attempt + 1}) -> skip`);
                continue;
            }

            const score = await scoreMasterCandidate(
                preview,
                alpha,
                basePreviewUrl,
                viewType,
                existingViews
            );
            candidates.push(
                createMasterView({
                    viewType,
                    alphaUrl: alpha,
                    previewUrl: preview,
                    source: "step2_5_gen",
                    score,
                })
            );
            if (LOW_COST_MODE && score >= 72) break;
        } catch (e) {
            console.warn(`[Step6] ${viewType} synthesis attempt failed(attempt=${attempt + 1})`, e);
        }
    }

    if (!candidates.length) {
        return { ...fallback, viewType, source: "fallback", score: 62 };
    }
    candidates.sort((a, b) => (b.score || 0) - (a.score || 0));
    const best = candidates[0];
    if ((best.score || 0) < MIN_SYNTH_VIEW_SCORE) {
        return { ...fallback, viewType, source: "fallback", score: 62 };
    }
    return best;
};

export const finalizeMasterGeneration = async (
    pool: AssetPool,
    sensingMetadata: AssetMetadata[],
    originalAssets: NormalizedAsset[],
    productName: string,
    onProgress?: (message: string) => void
): Promise<AssetPool> => {
    const sourceIndex = Number.isFinite(pool.master?.sourceIndex) ? pool.master.sourceIndex : 0;
    let activeFrontSourceIndex = sourceIndex;
    let sourceMeta = sensingMetadata.find((m) => m.fileIndex === sourceIndex || m.sourceFileIndex === sourceIndex);

    const originalMasterCandidate = {
        sourceIndex,
        packshotWhite: String(pool.master?.packshotWhite || ""),
        alpha: String(pool.master?.alpha || ""),
        similarityHint: pool.master?.similarityToPrimary,
        embeddingSimilarityHint: pool.master?.embeddingSimilarityToPrimary,
    };

    let frontAlpha = pool.master?.alpha || "";
    let frontPreview = pool.master?.packshotWhite || "";
    let sourceUrl = originalAssets[sourceIndex]?.dataUri || frontPreview;

    const frontSourceCandidates = [
        activeFrontSourceIndex,
        ...collectFrontSourceCandidates(sensingMetadata, activeFrontSourceIndex),
    ];
    if (!FRONT_ONLY_MASTER_USAGE) {
        onProgress?.("Step 6/8: 멀티소스 정본 앵커 통합(MPR)...");
        const selectedFront = await selectBestFrontFromSources(frontSourceCandidates, sensingMetadata, originalAssets);
        if (selectedFront) {
            activeFrontSourceIndex = selectedFront.sourceIndex;
            sourceMeta = sensingMetadata.find(
                (m) => m.fileIndex === activeFrontSourceIndex || m.sourceFileIndex === activeFrontSourceIndex
            );
            sourceUrl = originalAssets[activeFrontSourceIndex]?.dataUri || sourceUrl;
            frontAlpha = selectedFront.view.url;
            frontPreview = selectedFront.view.previewUrl;
            console.log(`[Step6] multi-source front selected source=${activeFrontSourceIndex}`);
        }
    }

    if (!frontAlpha && sourceUrl) {
        try {
            const bbox = ((sourceMeta as any)?.productBBox || sourceMeta?.boundingBox) as any;
            frontAlpha = await removeBg(sourceUrl, bbox, "birefnet");
        } catch {
            frontAlpha = "";
        }
    }
    if (!frontPreview && frontAlpha) {
        try {
            const previewDataUri = await whitePreviewFromImageUrl(frontAlpha, 1000);
            frontPreview = await ensureHttpImage(previewDataUri);
        } catch {
            frontPreview = frontAlpha;
        }
    }

    let detextApplied = false;
    if (!SAAS_FAST_MODE && sourceUrl && frontPreview && hasTextToClean(sourceMeta)) {
        onProgress?.("Step 6/8: 텍스트 오염 제거(De-text Inpaint)...");
        const cleaned = await tryDetextInpaint(sourceUrl, sourceMeta);
        if (cleaned) {
            frontAlpha = cleaned.alphaUrl;
            frontPreview = cleaned.previewUrl;
            detextApplied = true;
        }
    }

    const frontContaminated = !SAAS_FAST_MODE && frontPreview ? await hasTextContamination(frontPreview) : false;
    const needsFrontReanchor = frontContaminated || (hasTextToClean(sourceMeta) && !detextApplied);
    if (!SAAS_FAST_MODE && !FRONT_ONLY_MASTER_USAGE && needsFrontReanchor) {
        onProgress?.("Step 6/8: 정본 앵커 재선정(텍스트 오염 회피)...");
        const frontCandidates = collectFrontSourceCandidates(sensingMetadata, activeFrontSourceIndex);
        const replacement = await selectBestFrontFromSources(frontCandidates, sensingMetadata, originalAssets);
        if (replacement) {
            activeFrontSourceIndex = replacement.sourceIndex;
            sourceMeta = sensingMetadata.find(
                (m) => m.fileIndex === activeFrontSourceIndex || m.sourceFileIndex === activeFrontSourceIndex
            );
            sourceUrl = originalAssets[activeFrontSourceIndex]?.dataUri || sourceUrl;
            frontAlpha = replacement.view.url;
            frontPreview = replacement.view.previewUrl;
            console.log(`[Step6] front re-anchor selected source=${activeFrontSourceIndex}`);
        }
    }

    const front = createMasterView({
        viewType: "front",
        alphaUrl: frontAlpha || pool.master?.alpha || pool.master?.packshotWhite || sourceUrl,
        previewUrl: frontPreview || pool.master?.packshotWhite || sourceUrl,
        source: "factory",
        score: pool.master?.qualityScore || 85,
    });

    pool.master = {
        ...pool.master,
        sourceIndex: activeFrontSourceIndex,
        alpha: front.url,
        packshotWhite: front.previewUrl,
        validated: !!front.url,
    };

    // Guard: if cutout is empty, restore original masterCandidate alpha before KPI evaluation.
    if (!pool.master.alpha && originalMasterCandidate.alpha) {
        console.warn("[Step6] Empty cutoutUrl detected. Reverting alpha to original masterCandidate for KPI.");
        pool.master.alpha = originalMasterCandidate.alpha;
        if (!pool.master.packshotWhite && originalMasterCandidate.packshotWhite) {
            pool.master.packshotWhite = originalMasterCandidate.packshotWhite;
        }
    }

    onProgress?.("Step 6/8: 정본 4뷰 생성(Master Gen)...");
    const usedSourceIndices = new Set<number>([activeFrontSourceIndex]);
    const generatedViews: MasterView[] = [];
    const detailSeeds = Array.isArray(pool.detailSeeds) ? pool.detailSeeds : [];
    for (const viewType of REQUIRED_VIEWS.slice(1)) {
        if (FRONT_ONLY_MASTER_USAGE) {
            generatedViews.push(
                createMasterView({
                    viewType,
                    alphaUrl: front.url,
                    previewUrl: front.previewUrl,
                    source: "fallback",
                    score: front.score || 78,
                })
            );
            continue;
        }

        let chosen: MasterView | null = null;
        if (viewType === "detail" && detailSeeds.length > 0) {
            const orderedSeeds = detailSeeds
                .slice()
                .sort((a, b) => (Number(b.score || 0) - Number(a.score || 0)));

            for (const seed of orderedSeeds) {
                if (
                    Number.isFinite(seed.sourceIndex) &&
                    usedSourceIndices.has(Number(seed.sourceIndex)) &&
                    orderedSeeds.length > 1
                ) {
                    continue;
                }
                const fromSeed = await buildMasterViewFromDetailSeed(
                    seed,
                    front.previewUrl,
                    [front, ...generatedViews]
                );
                if (fromSeed) {
                    chosen = fromSeed;
                    if (Number.isFinite(seed.sourceIndex)) usedSourceIndices.add(Number(seed.sourceIndex));
                    console.log(`[Step6] detail selected from sensing seed source=${seed.sourceIndex}`);
                    break;
                }
            }
        }

        if (!chosen) {
            const candidates = collectViewSourceCandidates(
                viewType,
                sensingMetadata,
                usedSourceIndices,
                activeFrontSourceIndex
            );

            for (const candidateSourceIdx of candidates) {
                const fromSource = await buildMasterViewFromSource(
                    viewType,
                    candidateSourceIdx,
                    front.previewUrl,
                    sensingMetadata,
                    originalAssets,
                    [front, ...generatedViews]
                );
                if (fromSource) {
                    chosen = fromSource;
                    usedSourceIndices.add(candidateSourceIdx);
                    break;
                }
            }
        }

        if (!chosen) {
            chosen = await synthesizeMasterView(
                front.previewUrl,
                productName,
                viewType,
                front,
                [front, ...generatedViews],
                SAAS_FAST_MODE ? 0 : 0
            );
        }
        generatedViews.push(chosen);
    }

    const masterViews: MasterView[] = [front, ...generatedViews];
    let diversity = measureDiversity(masterViews);
    if (!SAAS_FAST_MODE && !FRONT_ONLY_MASTER_USAGE && (diversity.uniquePreviewCount < 3 || diversity.nonFallbackCount < 2)) {
        const retryTargets: MasterViewType[] = ["side", "back", "detail"];
        for (const vt of retryTargets) {
            const idx = masterViews.findIndex((v) => v.viewType === vt);
            if (idx < 0) continue;
            const current = masterViews[idx];
            const retried = await synthesizeMasterView(
                front.previewUrl,
                productName,
                vt,
                current,
                masterViews.filter((_, i) => i !== idx),
                USABLE_OUTPUT_MODE ? 2 : 1
            );
            masterViews[idx] = retried;
        }
        diversity = measureDiversity(masterViews);
        console.log(
            `[Step6] diversity recovery: unique=${diversity.uniquePreviewCount}, nonFallback=${diversity.nonFallbackCount}`
        );
    }
    while (masterViews.length < 4) masterViews.push({ ...front, viewType: "detail", source: "fallback" });
    pool.masterViews = masterViews.slice(0, 4);

    // Recompute KPI against finalized front view (de-text may have changed anchor)
    try {
        let recalculated = await evaluateMasterQualityKpi({
            referenceUrl: sourceUrl,
            packshotWhiteUrl: pool.master.packshotWhite,
            alphaUrl: pool.master.alpha,
            similarityHint: pool.master.similarityToPrimary,
            embeddingSimilarityHint: pool.master.embeddingSimilarityToPrimary,
        });

        if (!recalculated) {
            console.warn("[Step6] KPI_COMPUTE_FAILED: final master KPI is null. Retrying with original masterCandidate once.");
            onProgress?.("Step 6/8: KPI_COMPUTE_FAILED - 원본 마스터 후보로 KPI 재시도...");
            recalculated = await evaluateMasterQualityKpi({
                referenceUrl: originalAssets[originalMasterCandidate.sourceIndex]?.dataUri || sourceUrl,
                packshotWhiteUrl: originalMasterCandidate.packshotWhite || pool.master.packshotWhite,
                alphaUrl: originalMasterCandidate.alpha || pool.master.alpha,
                similarityHint: originalMasterCandidate.similarityHint,
                embeddingSimilarityHint: originalMasterCandidate.embeddingSimilarityHint,
            });
        }

        if (recalculated) {
            pool.masterKpi = recalculated;
        } else {
            console.warn("[Step6] KPI_COMPUTE_FAILED: retry also failed (masterKpi remains null).");
            pool.masterKpi = null;
        }
    } catch (e) {
        console.warn("[Step6] master KPI recompute failed", e);
        pool.masterKpi = null;
    }

    const gate = await buildGate(pool.masterViews, pool.masterKpi);
    pool.masterGate = gate;
    return pool;
};
