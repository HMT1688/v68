import { GenPreset, Section, AssetMetadata, TextBlock, LogEntry, PipelineStage } from "../types";
import { dataUriFromInline, fileToPart, withTimeout } from "../services/core/utils";
import { removeBg, analyzeGeneratedImageQuality, generateProductMultiView } from "../services/apiService";
export { analyzeGeneratedImageQuality };

export const makeSingleSection = (preset: GenPreset, sourceFileIndex: number): Section => {
    const id = `section-${Date.now()}-single`;
    const title = preset === "HERO_CUT" ? "히어로 컷" : preset === "PRODUCT_CUT" ? "제품 컷" : "모델 컷";
    const copy = "내용을 입력하세요";
    return {
        id,
        type: preset === "PRODUCT_CUT" ? "DETAIL" : "HERO",
        title,
        copy,
        visualPrompt: "",
        aspectRatio: "1:1",
        sourceFileIndex,
        imageUrl: undefined,
        isGenerating: false,
        textBlocks: [
            { id: `tb-${id}-t`, type: "TITLE", text: title, layout: { x: 6, y: 7, width: 88, align: "left", fontSize: 34, lineHeight: 1.15, letterSpacing: 0, color: "#111827", weight: 800 } },
            { id: `tb-${id}-c`, type: "COPY", text: copy, layout: { x: 6, y: 70, width: 88, align: "left", fontSize: 16, lineHeight: 1.4, letterSpacing: 0, color: "#374151", weight: 500 } },
        ],
    };
};

export const nowKST = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19) + " KST";

export const createBlankBackground = (aspectRatio: string, color = "#ffffff") => {
    // Simple parser: "1:1" -> {w,h} needs aspectToSize but for now simple fallback
    // Using fixed logic similar to App.tsx but safer to import aspectToSize if possible
    // For now, implementing simple ratio parser to avoid circular dependency
    let w = 1024, h = 1024;
    if (aspectRatio === "4:3") { h = 768; }
    else if (aspectRatio === "16:9") { h = 576; }
    else if (aspectRatio.includes("portrait")) {
        if (aspectRatio.includes("4:3")) { w = 768; h = 1024; }
        if (aspectRatio.includes("16:9")) { w = 576; h = 1024; }
    }

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    return canvas.toDataURL("image/png");
};

// -----------------------------
// Quality Scoring Helpers
// -----------------------------
export const scoreQuality = (q: any) => {
    if (!q) return 0;
    const penalty = (q.hasText ? 20 : 0) + (q.hasChinese ? 35 : 0) + (q.hasWatermark ? 25 : 0);
    const base = (q.overallAesthetic || 0) * 0.5 + (q.blurScore || 0) * 0.2 + (q.productVisibility || 0) * 0.3;
    return Math.max(0, Math.min(100, base - penalty));
};

// -----------------------------
// Text / Info Block Helpers
// -----------------------------
export const hasHangul = (text: string) => /[가-힣]/.test(text);
export const hasChinese = (text: string) => /[\u4E00-\u9FFF]/.test(text);
export const normalizeLine = (text: string) => text.replace(/\s+/g, " ").replace(/[•·]/g, "").trim();

export const buildInfoLines = (assets: AssetMetadata[], productName: string) => {
    const lines: string[] = [];

    assets.forEach((meta) => {
        const facts = meta.overlayTextFacts?.normalizedFactsKo || [];
        facts.forEach((f) => lines.push(f));

        const numbers = meta.overlayTextFacts?.numbers || [];
        numbers.forEach((n) => {
            const key = hasHangul(n.key) ? n.key : "규격";
            lines.push(`${key}: ${n.value}`);
        });
    });

    if (productName) lines.unshift(`제품명: ${productName}`);

    const unique = Array.from(new Set(lines.map(normalizeLine)))
        .filter((l) => l.length > 0)
        .filter((l) => !hasChinese(l))
        .filter((l) => hasHangul(l));

    return unique.slice(0, 18);
};

export const buildInfoTextBlocks = (sectionId: string, lines: string[]): TextBlock[] => {
    const blocks: TextBlock[] = [];
    const title = "상품 정보고시";
    blocks.push({
        id: `tb-${sectionId}-title`,
        type: "TITLE",
        text: title,
        layout: { x: 6, y: 8, width: 88, align: "left", fontSize: 34, lineHeight: 1.2, letterSpacing: 0, color: "#111827", weight: 800 },
    });

    const startY = 20;
    const step = 4.2;
    const maxLines = Math.max(1, Math.floor((96 - startY) / step));
    const safeLines = lines.length ? lines.slice(0, maxLines) : ["제품명: (미상)"];

    safeLines.forEach((line, idx) => {
        blocks.push({
            id: `tb-${sectionId}-line-${idx}`,
            type: "COPY",
            text: line,
            layout: { x: 6, y: startY + idx * step, width: 88, align: "left", fontSize: 16, lineHeight: 1.45, letterSpacing: 0, color: "#374151", weight: 500 },
        });
    });

    return blocks;
};

// -----------------------------
// Quality Ranking + AssetPool (client-side moved)
// -----------------------------
export type AssetPoolItem = { url: string; score: number; ts: number };
export type AssetPoolMap = Record<string, AssetPoolItem[]>;

export const ASSET_POOL_KEY = "V68_ASSET_POOL";
export const MULTI_GEN_COUNT = 4;
export const QUALITY_MIN_SCORE = 75;
export const QUALITY_MAX_RETRY = 2;

export type RankBudget = {
    /** total wall-clock budget for this call */
    maxMs?: number;
    /** total number of generator() calls allowed */
    maxGenerations?: number;
    /** per generator() timeout */
    genTimeoutMs?: number;
    /** per vision QA timeout */
    qaTimeoutMs?: number;
    /** pool size cap (avoid unbounded localStorage growth) */
    maxPoolItems?: number;
};

export const loadAssetPool = (): AssetPoolMap => {
    try {
        const raw = localStorage.getItem(ASSET_POOL_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
};

export const saveAssetPool = (pool: AssetPoolMap) => {
    try {
        localStorage.setItem(ASSET_POOL_KEY, JSON.stringify(pool));
    } catch {
        // ignore
    }
};

export const generateRankedImage = async (
    generator: () => Promise<string>,
    key: string,
    label: string,
    addLog: (msg: string, src: LogEntry["source"], status: LogEntry["status"]) => void,
    saveToPoolCallback: (key: string, items: AssetPoolItem[]) => void,
    existingPoolItems?: AssetPoolItem[],
    budget: RankBudget = {}
) => {
    const {
        maxMs = 25000,
        maxGenerations = 8,
        genTimeoutMs = 20000,
        qaTimeoutMs = 8000,
        maxPoolItems = 12,
    } = budget;

    // 1. REUSE Check
    if (existingPoolItems && existingPoolItems.length > 0) {
        // Reuse best if score > MIN
        const bestExisting = existingPoolItems.reduce((prev, current) => (prev.score > current.score ? prev : current));
        if (bestExisting.score >= QUALITY_MIN_SCORE) {
            addLog(`${label} 기존 우수 에셋 재사용 (점수 ${Math.round(bestExisting.score)})`, "PIPE", "SUCCESS");
            return bestExisting.url;
        }
    }

    let best: { url: string; score: number } | null = null;
    const candidates: { url: string; score: number }[] = [];

    const t0 = Date.now();
    let genCount = 0;

    for (let attempt = 0; attempt <= QUALITY_MAX_RETRY; attempt++) {
        // Clear candidates for new attempt batch if needed, or accumulate? 
        // Strategy: Try MULTI_GEN_COUNT. If best < MIN, retry entire batch? Or add more?
        // Current: Retry loop wraps generation.

        for (let i = 0; i < MULTI_GEN_COUNT; i++) {
            if (Date.now() - t0 > maxMs || genCount >= maxGenerations) break;

            let url = "";
            try {
                url = await withTimeout(generator, genTimeoutMs, `${label} gen`);
            } catch (e) {
                addLog(`${label} 생성 타임아웃/실패`, "FAL", "WARNING");
                continue;
            }
            if (!url) continue;

            genCount++;
            let score = 0;
            try {
                const q = await withTimeout(() => analyzeGeneratedImageQuality(url), qaTimeoutMs, `${label} qa`);
                score = scoreQuality(q);
                addLog(`${label} 후보#${genCount} (시도 ${attempt + 1}) 품질점수 ${Math.round(score)}`, "VISION", "INFO");
            } catch (e) {
                addLog(`${label} 후보#${genCount} 품질검사 타임아웃/실패`, "VISION", "WARNING");
            }
            candidates.push({ url, score });
        }

        const ranked = candidates.sort((a, b) => b.score - a.score);
        if (ranked.length) {
            const top = ranked[0];
            if (!best || top.score > best.score) best = top;

            saveToPoolCallback(
                key,
                ranked
                    .slice(0, maxPoolItems)
                    .map((r) => ({ url: r.url, score: r.score, ts: Date.now() }))
            );

            if (best.score >= QUALITY_MIN_SCORE) break; // Found good enough
        }

        if (Date.now() - t0 > maxMs || genCount >= maxGenerations) break;
    }

    if (best && best.score >= QUALITY_MIN_SCORE) {
        return best.url;
    }

    // If we exhausted retries/budget and still below score, just return best available
    if (best) {
        const budgetMsg = (Date.now() - t0 > maxMs || genCount >= maxGenerations) ? " (예산 종료)" : "";
        addLog(`${label} 품질 기준 미달이나 최선값 사용${budgetMsg} (점수 ${Math.round(best.score)})`, "VISION", "WARNING");
        return best.url;
    }

    return "";
};

