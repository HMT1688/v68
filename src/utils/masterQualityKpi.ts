import { compareImageMetrics } from "./imageCompare";
import { analyzeGeneratedImageQuality } from "../services/apiService";
import type { MasterQualityReport } from "../types";

const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, v));

const loadImageData = async (url: string, size = 512) => {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("MASTER_KPI_NO_CANVAS_CTX");
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size);
    return data;
};

const scoreCoverage = (ratio: number): number => {
    const low = 0.04;
    const high = 0.78;
    if (ratio >= low && ratio <= high) return 100;
    if (ratio < low) return clamp((ratio / low) * 100);
    const over = (ratio - high) / (1 - high);
    return clamp(100 - over * 100);
};

const scoreEdge = (rgba: Uint8ClampedArray, width: number, height: number): { score: number; edgeHarshRatio: number; semiRatio: number } => {
    let nonTransparent = 0;
    let semi = 0;

    for (let i = 3; i < rgba.length; i += 4) {
        const a = rgba[i];
        if (a > 4) nonTransparent++;
        if (a > 4 && a < 250) semi++;
    }

    const semiRatio = nonTransparent > 0 ? semi / nonTransparent : 1;

    let harshEdges = 0;
    let edgePairs = 0;

    for (let y = 0; y < height - 1; y++) {
        for (let x = 0; x < width - 1; x++) {
            const idx = (y * width + x) * 4 + 3;
            const a = rgba[idx];
            const ar = rgba[idx + 4];
            const ad = rgba[idx + width * 4];
            const dr = Math.abs(a - ar);
            const dd = Math.abs(a - ad);
            if (dr > 180) harshEdges++;
            if (dd > 180) harshEdges++;
            edgePairs += 2;
        }
    }

    const edgeHarshRatio = edgePairs > 0 ? harshEdges / edgePairs : 1;
    const harshScore = clamp(100 - edgeHarshRatio * 220);
    const semiTarget = 0.06;
    const semiPenalty = clamp((Math.abs(semiRatio - semiTarget) / 0.25) * 100);
    const semiScore = 100 - semiPenalty;
    const score = clamp(harshScore * 0.7 + semiScore * 0.3);

    return { score, edgeHarshRatio, semiRatio };
};

const scoreOcrClean = (qa: any): { score: number; penalties: Record<string, number> } => {
    const penalties = {
        text: qa?.hasText ? 45 : 0,
        chinese: qa?.hasChinese ? 25 : 0,
        watermark: qa?.hasWatermark ? 20 : 0,
    };
    const score = clamp(100 - penalties.text - penalties.chinese - penalties.watermark);
    return { score, penalties };
};

export interface MasterKpiInput {
    referenceUrl?: string;
    packshotWhiteUrl?: string;
    alphaUrl?: string;
    similarityHint?: number;
    embeddingSimilarityHint?: number;
}

export const evaluateMasterQualityKpi = async (input: MasterKpiInput): Promise<MasterQualityReport | null> => {
    const { referenceUrl, packshotWhiteUrl, alphaUrl, similarityHint, embeddingSimilarityHint } = input;
    if (!packshotWhiteUrl || !alphaUrl) return null;

    try {
        let similarity = 0;
        if (typeof similarityHint === "number") similarity = Math.max(similarity, similarityHint * 100);
        if (typeof embeddingSimilarityHint === "number") similarity = Math.max(similarity, embeddingSimilarityHint * 100);

        if (referenceUrl) {
            try {
                const cmp = await compareImageMetrics(referenceUrl, packshotWhiteUrl);
                similarity = Math.max(similarity, cmp.similarity * 100);
            } catch {
                // ignore
            }
        }

        let ocrClean = 70;
        let qaRaw: any = null;
        let ocrPenalties: Record<string, number> = {};
        try {
            qaRaw = await analyzeGeneratedImageQuality(packshotWhiteUrl);
            const ocr = scoreOcrClean(qaRaw);
            ocrClean = ocr.score;
            ocrPenalties = ocr.penalties;
        } catch {
            // keep default
        }

        const alphaImage = await loadImageData(alphaUrl, 512);
        const rgba = alphaImage.data;
        const total = alphaImage.width * alphaImage.height;
        let nonTransparent = 0;
        for (let i = 3; i < rgba.length; i += 4) {
            if (rgba[i] > 4) nonTransparent++;
        }
        const coverageRatio = total > 0 ? nonTransparent / total : 0;
        const alphaCoverage = scoreCoverage(coverageRatio);

        const edge = scoreEdge(rgba, alphaImage.width, alphaImage.height);
        const edgeQuality = edge.score;

        const masterScore = clamp(
            0.45 * similarity +
            0.20 * ocrClean +
            0.20 * alphaCoverage +
            0.15 * edgeQuality
        );

        const hardFailReasons: string[] = [];
        if (similarity < 88) hardFailReasons.push("SIMILARITY_LT_88");
        if (ocrClean < 90) hardFailReasons.push("OCR_CLEAN_LT_90");
        if (alphaCoverage < 70) hardFailReasons.push("ALPHA_COVERAGE_LT_70");
        if (edgeQuality < 70) hardFailReasons.push("EDGE_QUALITY_LT_70");

        const usableFailReasons: string[] = [];
        if (similarity < 62) usableFailReasons.push("SIMILARITY_LT_62");
        if (ocrClean < 55) usableFailReasons.push("OCR_CLEAN_LT_55");
        if (alphaCoverage < 45) usableFailReasons.push("ALPHA_COVERAGE_LT_45");
        if (edgeQuality < 45) usableFailReasons.push("EDGE_QUALITY_LT_45");
        const passUsable = masterScore >= 72 && usableFailReasons.length === 0;

        return {
            version: "master-kpi-v1",
            computedAt: new Date().toISOString(),
            similarity: Number(similarity.toFixed(2)),
            ocrClean: Number(ocrClean.toFixed(2)),
            alphaCoverage: Number(alphaCoverage.toFixed(2)),
            edgeQuality: Number(edgeQuality.toFixed(2)),
            masterScore: Number(masterScore.toFixed(2)),
            pass95: masterScore >= 95 && hardFailReasons.length === 0,
            passUsable,
            usableFailReasons,
            hardFailReasons,
            diagnostics: {
                coverageRatio,
                edgeHarshRatio: edge.edgeHarshRatio,
                semiRatio: edge.semiRatio,
                ocrPenalties,
                qaRaw,
            },
        };
    } catch (e) {
        console.warn("[MasterKPI] evaluation failed", e);
        return null;
    }
};
