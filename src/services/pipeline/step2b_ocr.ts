import { getGeminiClient, MODELS } from "../core/geminiClient";
import { cleanJsonText } from "../core/utils";
import type { NormalizedAsset } from "./step1_import";
import type { AssetMetadata, OverlayTextFacts } from "../../types";

interface OcrStructuredResponse {
    rawText?: string;
    translatedTextKo?: string;
    languageHint?: string;
    confidence?: number;
    detectedFactsKo?: string[];
    sizeSpecs?: string[];
    materialSpecs?: string[];
    careNotes?: string[];
    notices?: string[];
    numbers?: Array<{ key?: string; value?: string }>;
    hasNonKoreanText?: boolean;
    hasChinese?: boolean;
    hasLargeOverlay?: boolean;
    textBoxes?: Array<{
        text?: string;
        language?: string;
        confidence?: number;
        bbox?: { x?: number; y?: number; w?: number; h?: number };
    }>;
}

const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v));
const SAAS_FAST_MODE =
    String((import.meta as any)?.env?.VITE_SAAS_FAST_MODE ?? "false").toLowerCase() === "true";

const safeJsonParse = (text: string): OcrStructuredResponse => {
    const cleaned = cleanJsonText(text || "");
    if (!cleaned) return {};
    try {
        return JSON.parse(cleaned);
    } catch {
        const start = cleaned.indexOf("{");
        const end = cleaned.lastIndexOf("}");
        if (start >= 0 && end > start) {
            try {
                return JSON.parse(cleaned.slice(start, end + 1));
            } catch {
                return {};
            }
        }
        return {};
    }
};

const normalizeTextBoxes = (
    boxes: OcrStructuredResponse["textBoxes"],
    dims?: { width: number; height: number }
) => {
    if (!Array.isArray(boxes)) return [];
    const W = Math.max(1, Number(dims?.width || 1));
    const H = Math.max(1, Number(dims?.height || 1));
    return boxes
        .map((box) => {
            const b = box?.bbox || {};
            const raw = [Number(b.x ?? 0), Number(b.y ?? 0), Number(b.w ?? 0), Number(b.h ?? 0)];
            const maxRaw = raw.reduce((m, n) => Math.max(m, Math.abs(n)), 0);
            const isNorm = maxRaw <= 1.5;
            const isThousand = maxRaw > 1.5 && maxRaw <= 1005;
            const x = isNorm ? Number(b.x ?? 0) : isThousand ? Number(b.x ?? 0) / 1000 : Number(b.x ?? 0) / W;
            const y = isNorm ? Number(b.y ?? 0) : isThousand ? Number(b.y ?? 0) / 1000 : Number(b.y ?? 0) / H;
            const w = isNorm ? Number(b.w ?? 0) : isThousand ? Number(b.w ?? 0) / 1000 : Number(b.w ?? 0) / W;
            const h = isNorm ? Number(b.h ?? 0) : isThousand ? Number(b.h ?? 0) / 1000 : Number(b.h ?? 0) / H;
            return {
                text: String(box?.text || "").trim(),
                language: String(box?.language || "").trim() || undefined,
                confidence: clamp(Number(box?.confidence ?? 0.75), 0, 1),
                bbox: {
                    x: clamp(x),
                    y: clamp(y),
                    w: clamp(w),
                    h: clamp(h),
                },
            };
        })
        .filter((box) => box.text.length > 0 && box.bbox.w > 0 && box.bbox.h > 0);
};

const uniqueStrings = (items: Array<string | undefined | null>) =>
    Array.from(
        new Set(
            items
                .map((v) => String(v || "").trim())
                .filter(Boolean)
        )
    );

const buildPrompt = (productName: string) => `
너는 이커머스 상세페이지 OCR/번역 파서다.
이미지의 텍스트를 최대한 정확히 읽고 한국어로 구조화한다.
제품명 참고: "${productName}"

규칙:
- 출력은 JSON만.
- 누락된 항목은 빈 배열/빈 문자열로 반환.
- 숫자/단위는 원문을 최대한 보존.
- 텍스트 박스 좌표는 x,y,w,h (정규화 0~1 권장).

JSON 스키마:
{
  "rawText": "원문 전체 텍스트",
  "translatedTextKo": "한국어 번역 요약",
  "languageHint": "zh|en|ja|ko|mixed",
  "confidence": 0.0,
  "detectedFactsKo": ["핵심 사실"],
  "sizeSpecs": ["사이즈/치수"],
  "materialSpecs": ["소재/혼용률"],
  "careNotes": ["세탁/주의사항"],
  "notices": ["기타 표기"],
  "numbers": [{"key":"항목","value":"값"}],
  "hasNonKoreanText": true,
  "hasChinese": false,
  "hasLargeOverlay": false,
  "textBoxes": [
    {"text":"문구","language":"zh","confidence":0.9,"bbox":{"x":0.1,"y":0.2,"w":0.4,"h":0.1}}
  ]
}
`.trim();

const runSingleOcr = async (
    asset: NormalizedAsset,
    productName: string
): Promise<OverlayTextFacts> => {
    const dataUri = asset.dataUri;
    const base64 = dataUri.split(",")[1] || "";
    const mimeType = asset.meta?.format || "image/png";
    if (!base64) {
        return {
            source: "STEP2B_OCR",
            confidence: 0,
            rawText: "",
            detectedText: "",
            normalizedFactsKo: [],
            numbers: [],
            textBoxes: [],
        };
    }

    try {
        const prompt = buildPrompt(productName);
        const { genAI } = getGeminiClient();
        // OCR grounding은 속도 우선: Flash 고정
        const model = (genAI as any).getGenerativeModel({
            model: MODELS.SENSING,
            generationConfig: { responseMimeType: "application/json", temperature: 0 },
        });
        const response = await model.generateContent([
            prompt,
            { inlineData: { data: base64, mimeType } },
        ]);

        const parsed = safeJsonParse(response.response.text());
        const detectedFacts = uniqueStrings([
            ...(parsed.detectedFactsKo || []),
            ...(parsed.sizeSpecs || []),
            ...(parsed.materialSpecs || []),
            ...(parsed.careNotes || []),
            ...(parsed.notices || []),
        ]);

        return {
            source: "STEP2B_OCR",
            confidence: clamp(Number(parsed.confidence ?? 0.75), 0, 1),
            rawText: String(parsed.rawText || "").trim(),
            translatedTextKo: String(parsed.translatedTextKo || "").trim(),
            detectedText: String(parsed.rawText || parsed.translatedTextKo || "").trim(),
            languageHint: String(parsed.languageHint || "unknown"),
            normalizedFactsKo: detectedFacts,
            numbers: Array.isArray(parsed.numbers)
                ? parsed.numbers
                    .map((n) => ({ key: String(n?.key || "").trim(), value: String(n?.value || "").trim() }))
                    .filter((n) => n.key && n.value)
                : [],
            schema: {
                sizeSpecs: uniqueStrings(parsed.sizeSpecs || []),
                materialSpecs: uniqueStrings(parsed.materialSpecs || []),
                careNotes: uniqueStrings(parsed.careNotes || []),
                notices: uniqueStrings(parsed.notices || []),
            },
            hasNonKoreanText: !!parsed.hasNonKoreanText,
            hasChinese: !!parsed.hasChinese,
            hasLargeOverlay: !!parsed.hasLargeOverlay,
            textBoxes: normalizeTextBoxes(parsed.textBoxes, {
                width: asset.meta?.width || 1,
                height: asset.meta?.height || 1,
            }),
        };
    } catch (e) {
        console.warn("[Step2B OCR] failed, fallback empty facts", e);
        return {
            source: "STEP2B_OCR",
            confidence: 0,
            rawText: "",
            detectedText: "",
            normalizedFactsKo: [],
            numbers: [],
            textBoxes: [],
        };
    }
};

export const enrichWithOcrFacts = async (
    normalizedAssets: NormalizedAsset[],
    sensingMetadata: AssetMetadata[],
    unifiedProfile: any,
    productName: string,
    onProgress?: (completed: number, total: number) => void
): Promise<{ assets: AssetMetadata[]; unifiedProfile: any }> => {
    const ocrFactsBySource = new Map<number, OverlayTextFacts>();
    const sourceScore = new Map<number, number>();
    const hasTextSignal = (meta: AssetMetadata) =>
        !!meta.overlayTextFacts?.hasLargeOverlay ||
        !!meta.overlayTextFacts?.hasChinese ||
        !!meta.overlayTextFacts?.hasNonKoreanText ||
        (meta.overlayTextFacts?.detectedText || "").length > 8 ||
        (meta.viewType || "").toLowerCase() === "info_graphic" ||
        !!meta.issues?.hasChineseText ||
        !!meta.issues?.hasWatermark;

    sensingMetadata.forEach((meta) => {
        const sourceIndex = typeof meta.sourceFileIndex === "number" ? meta.sourceFileIndex : meta.fileIndex;
        if (!Number.isFinite(sourceIndex)) return;
        const base = hasTextSignal(meta) ? 100 : 0;
        const quality = Math.max(0, Math.min(100, meta.qualityScore || 0));
        const score = base + quality * 0.5;
        const prev = sourceScore.get(sourceIndex) ?? -Infinity;
        if (score > prev) sourceScore.set(sourceIndex, score);
    });

    const rankedSources = Array.from(sourceScore.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([idx]) => idx)
        .filter((idx) => !!normalizedAssets[idx]);

    const strongSources = rankedSources.filter((idx) => (sourceScore.get(idx) || 0) >= 100);
    const selectedSources = (
        strongSources.length
            ? strongSources.slice(0, SAAS_FAST_MODE ? 2 : 4)
            : rankedSources.slice(0, Math.min(SAAS_FAST_MODE ? 1 : 2, rankedSources.length))
    );

    const ocrTargets = selectedSources.length
        ? selectedSources
        : normalizedAssets.map((_, idx) => idx).slice(0, Math.min(SAAS_FAST_MODE ? 1 : 2, normalizedAssets.length));

    const total = ocrTargets.length || 1;
    const concurrency = SAAS_FAST_MODE ? 2 : 3;

    for (let i = 0; i < ocrTargets.length; i += concurrency) {
        const batchIndices = ocrTargets.slice(i, i + concurrency);
        const results = await Promise.all(
            batchIndices.map((sourceIndex) =>
                runSingleOcr(normalizedAssets[sourceIndex], productName).then((fact) => ({ sourceIndex, fact }))
            )
        );
        results.forEach(({ sourceIndex, fact }) => ocrFactsBySource.set(sourceIndex, fact));
        onProgress?.(Math.min(i + concurrency, total), total);
    }

    const mergedSpecs = new Set<string>([
        ...((unifiedProfile?.consolidatedSpecs || []) as string[]).map((s) => String(s).trim()).filter(Boolean),
    ]);

    const mergedAssets = sensingMetadata.map((meta) => {
        const sourceIndex = typeof meta.sourceFileIndex === "number" ? meta.sourceFileIndex : meta.fileIndex;
        const fact = ocrFactsBySource.get(sourceIndex) || ocrFactsBySource.get(meta.fileIndex);
        if (!fact) return meta;

        const prev = meta.overlayTextFacts || {};
        const mergedFacts: OverlayTextFacts = {
            ...prev,
            ...fact,
            normalizedFactsKo: uniqueStrings([...(prev.normalizedFactsKo || []), ...(fact.normalizedFactsKo || [])]),
            numbers: [...(prev.numbers || []), ...(fact.numbers || [])],
            textBoxes: [...(prev.textBoxes || []), ...(fact.textBoxes || [])],
        };

        (mergedFacts.normalizedFactsKo || []).forEach((spec) => mergedSpecs.add(spec));

        return {
            ...meta,
            overlayTextFacts: mergedFacts,
            issues: {
                ...(meta.issues || {}),
                hasChineseText: !!mergedFacts.hasChinese,
            },
        };
    });

    const ocrSources = Array.from(ocrFactsBySource.entries()).map(([sourceIndex, fact]) => ({
        sourceIndex,
        confidence: fact.confidence || 0,
        rawText: fact.rawText || "",
        facts: fact.normalizedFactsKo || [],
    }));

    return {
        assets: mergedAssets,
        unifiedProfile: {
            ...(unifiedProfile || {}),
            consolidatedSpecs: Array.from(mergedSpecs),
            ocrGrounding: {
                completed: true,
                sourceCount: ocrSources.length,
                sources: ocrSources,
            },
        },
    };
};
