import type { Section } from "../types";
import { renderSectionToCanvas } from "./downloadUtils";

export interface CoupangPreflightItem {
    sectionId: string;
    sectionType: string;
    width: number;
    height: number;
    centerOccupancy: number;
    hasText: boolean;
    hasChinese: boolean;
    hasWatermark: boolean;
    hardFails: string[];
    warnings: string[];
}

export interface CoupangPreflightReport {
    generatedAt: string;
    passHardGate: boolean;
    warningCount: number;
    hardFailCount: number;
    items: CoupangPreflightItem[];
}

const HARD_FAIL_TEXT_CHINESE = "TEXT_CONTAMINATION_CHINESE";
const HARD_FAIL_WATERMARK = "WATERMARK_DETECTED";
const WARN_TEXT_DETECTED = "TEXT_DETECTED";
const WARN_VISION_QA_FAILED = "VISION_QA_FAILED";

const CHINESE_REGEX = /[\u3400-\u9FFF]/;
const WATERMARK_REGEX = /(watermark|shutterstock|gettyimages?|istockphoto|sample\s*only|demo\s*image)/i;

const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v));

const overlapRatio = (
    a: { x: number; y: number; w: number; h: number },
    b: { x: number; y: number; w: number; h: number }
) => {
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w);
    const y2 = Math.min(a.y + a.h, b.y + b.h);
    const iw = Math.max(0, x2 - x1);
    const ih = Math.max(0, y2 - y1);
    const bArea = Math.max(1e-6, b.w * b.h);
    return clamp((iw * ih) / bArea, 0, 1);
};

const getCenterOccupancy = (section: Section) => {
    const centerZone = { x: 25, y: 20, w: 50, h: 60 };
    const products = (section.imageLayers || []).filter((layer: any) => layer.role === "product");
    if (!products.length) return 0;
    return products.reduce((max, layer: any) => {
        const l = layer.layout || { x: 0, y: 0, width: 0, height: 0 };
        const rect = { x: l.x || 0, y: l.y || 0, w: l.width || 0, h: l.height || 0 };
        return Math.max(max, overlapRatio(rect, centerZone));
    }, 0);
};

const sectionNeedsTextClean = (sectionType: string) => {
    const t = String(sectionType || "").toUpperCase();
    // INFO/SPEC 섹션은 텍스트가 의도된 경우가 많아서 경고에서 제외
    return !(t.includes("INFO") || t.includes("SPEC"));
};

const pushUnique = (target: string[], code: string) => {
    if (!target.includes(code)) target.push(code);
};

const collectTextSignals = (section: Section): string[] => {
    const textBlocks = (section.textBlocks || []).map((tb) => String(tb?.text || "").trim()).filter(Boolean);
    const contentFeatures = (section.content?.features || []).map((v) => String(v || "").trim()).filter(Boolean);
    const contentSpecs = (section.content?.specs || []).map((v) => String(v || "").trim()).filter(Boolean);
    const layerUrlSignals = (section.imageLayers || [])
        .map((layer: any) => String(layer?.url || ""))
        .filter(Boolean);

    return [
        String(section.title || "").trim(),
        String(section.copy || "").trim(),
        String(section.content?.title || "").trim(),
        String(section.content?.subHeading || "").trim(),
        String(section.content?.description || "").trim(),
        String(section.qaNotes || "").trim(),
        ...textBlocks,
        ...contentFeatures,
        ...contentSpecs,
        ...layerUrlSignals,
    ].filter(Boolean);
};

const runLocalSignalScan = (section: Section) => {
    const signals = collectTextSignals(section);
    const hasText = signals.some((s) => s.length > 0);
    const hasChinese = signals.some((s) => CHINESE_REGEX.test(s));
    const hasWatermark = signals.some((s) => WATERMARK_REGEX.test(s));
    return { hasText, hasChinese, hasWatermark };
};

interface SectionEvalResult {
    item: CoupangPreflightItem;
    renderedDataUrl?: string;
}

const evaluateSectionBase = async (
    section: Section,
    targetWidth: 750 | 1000
): Promise<SectionEvalResult> => {
    const hardFails: string[] = [];
    const warnings: string[] = [];
    const localScan = runLocalSignalScan(section);
    const centerOccupancy = getCenterOccupancy(section);

    let width: number = targetWidth;
    let height = 0;
    let renderedDataUrl: string | undefined;

    if (centerOccupancy < 0.08) hardFails.push("CENTER_OCCUPANCY_TOO_LOW");
    if (centerOccupancy > 0.98) hardFails.push("CENTER_OCCUPANCY_TOO_HIGH");

    if (localScan.hasChinese) hardFails.push(HARD_FAIL_TEXT_CHINESE);
    if (localScan.hasWatermark) hardFails.push(HARD_FAIL_WATERMARK);
    if (localScan.hasText && sectionNeedsTextClean(section.type)) warnings.push(WARN_TEXT_DETECTED);

    try {
        const canvas = await renderSectionToCanvas(section, targetWidth, false, true, true, 5);
        width = canvas.width;
        height = canvas.height;
        if (width !== targetWidth || height < 450) {
            hardFails.push("RESOLUTION_INVALID");
        }
        renderedDataUrl = canvas.toDataURL("image/png");
    } catch {
        hardFails.push("SECTION_RENDER_FAILED");
    }

    return {
        item: {
            sectionId: section.id,
            sectionType: section.type,
            width,
            height,
            centerOccupancy,
            hasText: localScan.hasText,
            hasChinese: localScan.hasChinese,
            hasWatermark: localScan.hasWatermark,
            hardFails,
            warnings,
        },
        renderedDataUrl,
    };
};

const finalizeReport = (items: CoupangPreflightItem[]): CoupangPreflightReport => {
    const hardFailCount = items.reduce((sum, item) => sum + item.hardFails.length, 0);
    const warningCount = items.reduce((sum, item) => sum + item.warnings.length, 0);
    return {
        generatedAt: new Date().toISOString(),
        passHardGate: hardFailCount === 0,
        warningCount,
        hardFailCount,
        items,
    };
};

/**
 * Light preflight (download-safe):
 * - no external AI API calls
 * - local checks only
 */
export const runCoupangPreflightLight = async (
    sections: Section[],
    targetWidth: 750 | 1000 = 750
): Promise<CoupangPreflightReport> => {
    const items: CoupangPreflightItem[] = [];
    for (const section of sections) {
        const { item } = await evaluateSectionBase(section, targetWidth);
        items.push(item);
    }
    return finalizeReport(items);
};

/**
 * Deep preflight (generation-only):
 * - includes Vision QA (analyzeGeneratedImageQuality)
 */
export const runCoupangPreflightDeep = async (
    sections: Section[],
    targetWidth: 750 | 1000 = 750
): Promise<CoupangPreflightReport> => {
    const items: CoupangPreflightItem[] = [];
    const { analyzeGeneratedImageQuality } = await import("../services/apiService");

    for (const section of sections) {
        const { item, renderedDataUrl } = await evaluateSectionBase(section, targetWidth);
        if (renderedDataUrl) {
            try {
                const qa = await analyzeGeneratedImageQuality(renderedDataUrl);
                const hasText = !!qa?.hasText;
                const hasChinese = !!qa?.hasChinese;
                const hasWatermark = !!qa?.hasWatermark;

                item.hasText = item.hasText || hasText;
                item.hasChinese = item.hasChinese || hasChinese;
                item.hasWatermark = item.hasWatermark || hasWatermark;

                if (hasChinese) pushUnique(item.hardFails, HARD_FAIL_TEXT_CHINESE);
                if (hasWatermark) pushUnique(item.hardFails, HARD_FAIL_WATERMARK);
                if (hasText && sectionNeedsTextClean(section.type)) pushUnique(item.warnings, WARN_TEXT_DETECTED);
            } catch {
                pushUnique(item.warnings, WARN_VISION_QA_FAILED);
            }
        }
        items.push(item);
    }

    return finalizeReport(items);
};

// Backward compatibility: default runCoupangPreflight keeps deep behavior.
export const runCoupangPreflight = runCoupangPreflightDeep;

export const preflightReportToText = (report: CoupangPreflightReport) => {
    const lines: string[] = [];
    lines.push(`[COUPANG_PREFLIGHT] generatedAt=${report.generatedAt}`);
    lines.push(`hardFailCount=${report.hardFailCount}, warningCount=${report.warningCount}, pass=${report.passHardGate}`);
    lines.push("");
    report.items.forEach((item, idx) => {
        lines.push(`${idx + 1}. ${item.sectionId} (${item.sectionType}) ${item.width}x${item.height}`);
        lines.push(`   centerOccupancy=${item.centerOccupancy.toFixed(3)} hasText=${item.hasText} hasChinese=${item.hasChinese} hasWatermark=${item.hasWatermark}`);
        if (item.hardFails.length) lines.push(`   HARD_FAIL: ${item.hardFails.join(", ")}`);
        if (item.warnings.length) lines.push(`   WARN: ${item.warnings.join(", ")}`);
    });
    return lines.join("\n");
};
