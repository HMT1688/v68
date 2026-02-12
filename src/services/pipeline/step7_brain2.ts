// services/pipeline/step7_brain2.ts
import { getGeminiClient, MODELS, requestGeminiWithFallback } from "../core/geminiClient";
import { cleanJsonText } from "../core/utils";
import { FAL_MODELS } from "../core/falClient";
import type { AssetPool } from "./step5_assets";
import type { Section, Plan, AssetMetadata } from "../../types";
import { BASE_TEMPLATES, getTemplateById } from "../templates/baseTemplates";
import { listRuntimeTemplates } from "../templates/templateRegistry";

// Step 11: evidenceTags가 데이터로만 남지 않게, 화면 출력(textBlocks)로 변환한다.
// 원칙: 화면에 찍히는 문구는 pool.textData.consolidatedSpecs(추출 스펙)에서만 구성.

type TextBlock = Section["textBlocks"][number];

const BAN_COMPARE_PATTERNS: RegExp[] = [
    /최고/,
    /1위/,
    /타사/,
    /경쟁/,
    /완벽/,
    /혁신/,
    /효과/,
    /개선/,
    /치료/,
    /의학/,
];

const SECTION_TEMPLATE_CLASS_MAP: Record<string, string> = {
    HERO: "C01",
    USP: "C03",
    COMPARE: "C04",
    USE: "C06",
    DETAIL: "C08",
    INFO: "C10",
};

const DEFAULT_ASSET_ORDER_BY_TYPE: Record<string, string[]> = {
    HERO: ["front"],
    USP: ["front", "side"],
    COMPARE: ["front", "back"],
    USE: ["front", "side"],
    DETAIL: ["detail", "front", "side", "back"],
    INFO: ["back", "detail"],
};

type SectionStylePolicy = Pick<
    Section,
    | "styleLevel"
    | "renderMode"
    | "identityLock"
    | "allowBackgroundGen"
    | "allowLightingAdjust"
    | "allowContextInsert"
    | "allowSurfaceEnhance"
    | "identityConstraints"
>;

const buildStylePolicy = (sectionType: string): SectionStylePolicy => {
    const t = String(sectionType || "").toUpperCase();

    // Level 3: HERO (Studio Reconstruct)
    if (t === "HERO") {
        return {
            styleLevel: 3,
            renderMode: "studio_reconstruct",
            identityLock: "strict",
            allowBackgroundGen: true,
            allowLightingAdjust: true,
            allowContextInsert: true,
            allowSurfaceEnhance: true,
            identityConstraints: {
                silhouetteSimilarityMin: 0.68,
                alphaCoverageDeltaMax: 0.18,
                bboxRatioDeltaMax: 0.18,
                patternConsistencyMin: 0.7,
                colorDeviationMax: 0.22,
            },
        };
    }

    // Level 2: Feature / Usage (Contextual Compose)
    if (["FEATURE", "USAGE", "USP", "USE"].includes(t)) {
        return {
            styleLevel: 2,
            renderMode: "contextual_compose",
            identityLock: "strong",
            allowBackgroundGen: true,
            allowLightingAdjust: true,
            allowContextInsert: true,
            allowSurfaceEnhance: true,
            identityConstraints: {
                silhouetteSimilarityMin: 0.62,
                alphaCoverageDeltaMax: 0.2,
                bboxRatioDeltaMax: 0.22,
                patternConsistencyMin: 0.64,
                colorDeviationMax: 0.26,
            },
        };
    }

    // Level 1: Option / Size (Clean Layout)
    if (["OPTION", "SIZE", "COMPARE", "DETAIL"].includes(t)) {
        return {
            styleLevel: 1,
            renderMode: "clean_layout",
            identityLock: "absolute",
            allowBackgroundGen: false,
            allowLightingAdjust: false,
            allowContextInsert: false,
            allowSurfaceEnhance: false,
            identityConstraints: {
                silhouetteSimilarityMin: 0.72,
                alphaCoverageDeltaMax: 0.14,
                bboxRatioDeltaMax: 0.14,
                patternConsistencyMin: 0.75,
                colorDeviationMax: 0.18,
            },
        };
    }

    // Level 0: Info / Text Dominant
    if (t === "INFO") {
        return {
            styleLevel: 0,
            renderMode: "text_dominant",
            identityLock: "absolute",
            allowBackgroundGen: false,
            allowLightingAdjust: false,
            allowContextInsert: false,
            allowSurfaceEnhance: false,
            identityConstraints: {
                silhouetteSimilarityMin: 0.8,
                alphaCoverageDeltaMax: 0.12,
                bboxRatioDeltaMax: 0.12,
                patternConsistencyMin: 0.8,
                colorDeviationMax: 0.14,
            },
        };
    }

    return {
        styleLevel: 1,
        renderMode: "clean_layout",
        identityLock: "absolute",
        allowBackgroundGen: false,
        allowLightingAdjust: false,
        allowContextInsert: false,
        allowSurfaceEnhance: false,
        identityConstraints: {
            silhouetteSimilarityMin: 0.72,
            alphaCoverageDeltaMax: 0.14,
            bboxRatioDeltaMax: 0.14,
            patternConsistencyMin: 0.75,
            colorDeviationMax: 0.18,
        },
    };
};

const buildCreativePromptByStyle = (
    productName: string,
    sectionType: string,
    style: SectionStylePolicy
) => {
    if (!style.allowBackgroundGen) return { prompt: "", engine: "" };

    const mode = style.renderMode || "contextual_compose";
    const lock = style.identityLock || "strong";
    const styleLevel = style.styleLevel ?? 1;
    const baseIdentity = `
Identity lock: ${lock}.
No silhouette distortion, no aspect ratio change, no pattern relocation, no product feature mutation.
Keep color deviation within tolerance and preserve material identity.
No text, no watermark, no logo artifacts.
`.trim();

    if (styleLevel >= 2 && (mode === "studio_reconstruct" || mode === "contextual_compose")) {
        const sectionHint = (sectionType || "").toUpperCase() === "HERO"
            ? "premium studio-reconstruct hero visual"
            : "contextual composition for e-commerce storytelling";
        return {
            prompt: `
Create a ${sectionHint} for ${productName}.
Allow controlled creative exploration:
- background style may be proposed by the model
- lighting direction may vary
- surface enhancement may be applied
- contextual props may be used when helpful
Do not hardcode exact gradient type, shadow depth, or fixed composition layout.
${baseIdentity}
`.trim(),
            engine: "flux-2-pro/edit",
        };
    }

    return { prompt: "", engine: "" };
};

const buildTextLayoutContract = (sectionType: string, layoutName?: string) => {
    const type = String(sectionType || "").toUpperCase();
    const layout = String(layoutName || "").toUpperCase();

    const base = {
        textSafeArea: { top: 6, left: 6, right: 6, bottom: 8 },
        contentPadding: 2,
        maxTitleLines: 2,
        autoFontScale: true,
        overflowGuard: true,
        minFontSize: 24,
    };

    const isSplit = type === "COMPARE" || layout.includes("SPLIT");
    if (isSplit) {
        return {
            ...base,
            leftPanelWidth: 55,
            rightPanelWidth: 45,
            // left panel 내부(55%)만 텍스트 허용. right=47 => right-edge 53%
            textSafeArea: { top: 6, left: 6, right: 47, bottom: 8 },
        };
    }

    if (type === "HERO") {
        return {
            ...base,
            maxTitleLines: 2,
            textSafeArea: { top: 5, left: 6, right: 6, bottom: 10 },
        };
    }

    if (type === "DETAIL") {
        return {
            ...base,
            maxTitleLines: 2,
            textSafeArea: { top: 6, left: 7, right: 7, bottom: 8 },
        };
    }

    return base;
};

const normalizeViewToken = (raw?: string) => {
    const t = String(raw || "").toLowerCase();
    if (t === "main" || t === "front") return "front";
    if (t === "side" || t === "left" || t === "right") return "side";
    if (t === "back" || t === "rear") return "back";
    if (t === "detail" || t === "closeup") return "detail";
    return "front";
};

const toMasterViewToken = (raw?: string) => {
    const view = normalizeViewToken(raw).toUpperCase();
    return `{{MASTER_${view}}}`;
};

const buildLayerContractBySectionType = (sectionType: string, assetOrder: string[]) => {
    const t = String(sectionType || "").toUpperCase();
    const order = assetOrder.length ? assetOrder : (DEFAULT_ASSET_ORDER_BY_TYPE[t] || ["front"]);
    const v = (idx: number, fallback: string) => toMasterViewToken(order[idx] || fallback);
    const baseBg = {
        id: `bg_contract_${t}`,
        role: "bg",
        url: "{{BG}}",
        layout: { x: 0, y: 0, width: 100, height: 100 },
    };

    if (t === "DETAIL") {
        return [
            baseBg,
            { id: `prod_q1_${t}`, role: "product", url: "{{PRIMARY_ANCHOR}}", layout: { x: 6, y: 10, width: 42, height: 38 }, crop: { x: 0.15, y: 0.02, width: 0.7, height: 0.24 } },
            { id: `prod_q2_${t}`, role: "product", url: "{{PRIMARY_ANCHOR}}", layout: { x: 52, y: 10, width: 42, height: 38 }, crop: { x: 0.15, y: 0.26, width: 0.7, height: 0.24 } },
            { id: `prod_q3_${t}`, role: "product", url: "{{PRIMARY_ANCHOR}}", layout: { x: 6, y: 54, width: 42, height: 38 }, crop: { x: 0.15, y: 0.5, width: 0.7, height: 0.24 } },
            { id: `prod_q4_${t}`, role: "product", url: "{{PRIMARY_ANCHOR}}", layout: { x: 52, y: 54, width: 42, height: 38 }, crop: { x: 0.08, y: 0.04, width: 0.84, height: 0.9 } },
        ] as any[];
    }

    if (t === "USP" || t === "COMPARE") {
        return [
            baseBg,
            { id: `prod_a_${t}`, role: "product", url: v(0, "front"), layout: { x: 5, y: 10, width: 44, height: 80 } },
            { id: `prod_b_${t}`, role: "product", url: v(1, "side"), layout: { x: 51, y: 10, width: 44, height: 80 } },
        ] as any[];
    }

    if (t === "USE") {
        return [
            baseBg,
            { id: `prod_a_${t}`, role: "product", url: v(0, "front"), layout: { x: 15, y: 10, width: 70, height: 75 } },
            { id: `prod_b_${t}`, role: "product", url: v(1, "side"), layout: { x: 62, y: 58, width: 30, height: 30 } },
        ] as any[];
    }

    if (t === "INFO") {
        return [
            baseBg,
            { id: `prod_a_${t}`, role: "product", url: v(0, "back"), layout: { x: 18, y: 18, width: 64, height: 64 } },
        ] as any[];
    }

    // HERO/default
    return [
        baseBg,
        { id: `prod_main_${t}`, role: "product", url: v(0, "front"), layout: { x: 10, y: 5, width: 80, height: 85 } },
    ] as any[];
};

const pickLearnedTemplateId = (sectionType: string, targetWidth = 1000): string | undefined => {
    const classId = SECTION_TEMPLATE_CLASS_MAP[(sectionType || "").toUpperCase()];
    if (!classId) return undefined;
    const all = listRuntimeTemplates({ targetWidth });
    const byClass = all.find((tpl) => tpl.class === classId);
    if (byClass) return byClass.id;
    const fallback = listRuntimeTemplates().find((tpl) => tpl.class === classId);
    return fallback?.id;
};

const hasNumber = (s: string) => /\d/.test(s);

function sanitizeCompareCopy(line: string): string {
    let out = line;
    for (const re of BAN_COMPARE_PATTERNS) out = out.replace(re, "");
    out = out.replace(/\s+/g, " ").trim();
    // 너무 비면 원문 대신 스펙 라인 그대로 쓰게 상위에서 fallback 처리
    return out;
}

function pickEvidenceSpecs(all: string[], opts: { max: number; preferNumber?: boolean; keywords?: RegExp[] }): string[] {
    const uniq: string[] = [];
    const push = (s: string) => {
        const t = s.trim();
        if (!t) return;
        if (!uniq.includes(t)) uniq.push(t);
    };

    // 1) 키워드 우선
    if (opts.keywords && opts.keywords.length) {
        for (const s of all) {
            if (uniq.length >= opts.max) break;
            if (opts.keywords.some(k => k.test(s))) push(s);
        }
    }
    // 2) 숫자 포함 우선
    if (opts.preferNumber) {
        for (const s of all) {
            if (uniq.length >= opts.max) break;
            if (hasNumber(s)) push(s);
        }
    }
    // 3) 나머지
    for (const s of all) {
        if (uniq.length >= opts.max) break;
        push(s);
    }
    return uniq.slice(0, opts.max);
}

function buildBulletBlocks(sectionIdx: number, title: string, bullets: string[], style?: { align?: any }): TextBlock[] {
    const clampText = (s: string, max = 22) => {
        const t = String(s || "").replace(/\s+/g, " ").trim();
        if (t.length <= max) return t;
        return `${t.slice(0, max - 1)}…`;
    };
    const splitHeadline = (s: string) => {
        const raw = String(s || "").trim();
        if (raw.length <= 14) return raw;
        const words = raw.split(" ").filter(Boolean);
        if (words.length >= 2) {
            const mid = Math.ceil(words.length / 2);
            const l1 = words.slice(0, mid).join(" ");
            const l2 = words.slice(mid).join(" ");
            if (l1.length <= 14 && l2.length <= 14) return `${l1}\n${l2}`;
        }
        return `${raw.slice(0, 13)}\n${raw.slice(13, 26)}`.trim();
    };
    const blocks: TextBlock[] = [];
    const headline = splitHeadline(title);
    const titleLen = (headline || "").replace(/\n/g, "").length;
    const shortBullets = bullets
        .slice(0, 4)
        .map((b) => clampText(b, 18));
    const bulletCharLen = shortBullets.reduce((sum, b) => sum + (b || "").length, 0);
    const titleFont = titleLen > 24 ? 58 : 62;
    const bulletFont =
        bulletCharLen > 72 || shortBullets.length >= 4 ? 22 :
            bulletCharLen > 48 || shortBullets.length >= 3 ? 24 :
                26;

    blocks.push({
        id: `tb_${sectionIdx}_title`,
        type: "TITLE",
        text: headline,
        layout: {
            x: 6,
            y: 7,
            width: 88,
            align: style?.align || "center",
            fontSize: titleFont,
            lineHeight: 1.12,
            letterSpacing: -1.4,
            weight: 800,
        },
    } as any);

    if (shortBullets.length) {
        blocks.push({
            id: `tb_${sectionIdx}_bullets`,
            type: "BULLETS",
            text: shortBullets.map(b => `• ${b}`).join("\n"),
            layout: {
                x: 8,
                y: 24,
                width: 84,
                align: "left",
                fontSize: bulletFont,
                lineHeight: 1.36,
                letterSpacing: -0.2,
                weight: 600,
            },
        } as any);
    }
    return blocks;
}

/**
 * Helper: Perform Holistic Product Analysis using Top Assets
 */
async function analyzeProductContext(productName: string, pool: AssetPool): Promise<any> {
    try {
        const { genAI } = getGeminiClient();
        // [V68 Update] Use Pro for deep context analysis, Flash for fallback
        const proModel = genAI.getGenerativeModel({ model: MODELS.SENSING_PRO });
        const flashModel = genAI.getGenerativeModel({ model: MODELS.SENSING });

        const bestAssets = pool.original
            .slice(0, 3)
            .map(dataUri => ({
                inlineData: { data: dataUri.split(",")[1] || "", mimeType: "image/png" }
            }));

        const prompt = `
            Analyze these product images for a detail page.
            Product: "${productName}"
            
            Return JSON:
            {
               "targetAudience": "e.g. 20s-30s women",
               "brandVibe": "e.g. Minimalist",
               "sellingPoints": ["Point 1", "Point 2", "Point 3"]
            }
        `;

        if (bestAssets.length === 0) return {};

        const parts = [prompt, ...bestAssets];

        const result = await requestGeminiWithFallback(
            async (modelId) => {
                const { genAI } = getGeminiClient();
                const model = genAI.getGenerativeModel({ model: modelId });
                return model.generateContent(parts);
            },
            "Brain 2: Context Analysis"
        );
        const text = result.response.text();
        return JSON.parse(cleanJsonText(text));
    } catch (e) {
        console.warn("[Brain 2] Context Analysis failed:", e);
        return { targetAudience: "General", brandVibe: "Modern", sellingPoints: [] };
    }
}

/**
 * Step 7: BRAIN 2차 - 섹션 배치 및 생성 기획
 */
export const planSections = async (
    pool: AssetPool,
    productName: string
): Promise<Plan> => {
    const PHASE1_NEGATIVE = "collage, grid layout, multiple products, busy layout, split composition";

    const clampLine = (raw: string, maxChars = 42) => {
        const one = String(raw || "")
            .replace(/\r?\n+/g, " ")
            .replace(/\s+/g, " ")
            .trim();
        if (!one) return "";
        return one.length <= maxChars ? one : `${one.slice(0, maxChars - 1)}…`;
    };

    const splitBodyLines = (raw: string) =>
        String(raw || "")
            .split(/\r?\n|\/|·|•|\|/)
            .map((s) => clampLine(s, 40))
            .filter(Boolean);

    const toTemplateClass = (type: string): "HERO_SINGLE" | "FEATURE_SINGLE" | "USE_SINGLE" => {
        const t = String(type || "").toUpperCase();
        if (t === "HERO") return "HERO_SINGLE";
        if (t === "USE") return "USE_SINGLE";
        return "FEATURE_SINGLE";
    };

    const buildSingleImageLayers = (sectionId: string) =>
        [
            { id: `bg_${sectionId}`, role: "bg", url: "{{BG}}", layout: { x: 0, y: 0, width: 100, height: 100 } },
            { id: `product_main_${sectionId}`, role: "product", url: "{{PRIMARY_ANCHOR}}", layout: { x: 18, y: 8, width: 64, height: 84 } },
        ] as any[];

    const buildConstrainedTextBlocks = (
        idx: number,
        title: string,
        subtitle: string,
        bodyCandidates: string[]
    ): TextBlock[] => {
        const titleLine = clampLine(title, 24);
        const subtitleLine = clampLine(subtitle, 34);
        const bodyLines = bodyCandidates.flatMap(splitBodyLines).slice(0, 2);

        const lines = [titleLine, subtitleLine, ...bodyLines].filter(Boolean).slice(0, 3);
        const blocks: TextBlock[] = [];

        const yByLine = [8, 20, 32];
        lines.forEach((line, lineIdx) => {
            blocks.push({
                id: `tb_${idx}_${lineIdx}`,
                type: lineIdx === 0 ? "TITLE" : lineIdx === 1 ? "SUB_HEADLINE" : "COPY",
                text: line,
                layout: {
                    x: 8,
                    y: yByLine[lineIdx] ?? 32 + lineIdx * 10,
                    width: 84,
                    align: "center",
                    fontSize: lineIdx === 0 ? 56 : lineIdx === 1 ? 30 : 26,
                    lineHeight: 1.2,
                    letterSpacing: lineIdx === 0 ? -1.0 : -0.2,
                    weight: lineIdx === 0 ? 800 : 600,
                },
            } as any);
        });
        return blocks;
    };

    const buildPhase1Sections = (allSpecs: string[], concept = "Clean"): Section[] => {
        const sectionDefs = [
            {
                type: "HERO",
                title: productName,
                subtitle: "핵심 포인트 한눈에",
                aspectRatio: "3:2" as const,
                promptHint: "Background regeneration mode, premium and minimal commercial tone, single centered product composition.",
                evidence: () => pickEvidenceSpecs(allSpecs, { max: 2, preferNumber: true, keywords: [/브랜드|재질|소재|인모|100%|human/i] }),
            },
            {
                type: "FEATURE",
                title: "핵심 특징",
                subtitle: "근거 기반 요약",
                aspectRatio: "1:1" as const,
                promptHint: "Minimal feature backdrop with clean negative space and consistent lighting tone.",
                evidence: () => pickEvidenceSpecs(allSpecs, { max: 2 }),
            },
            {
                type: "FEATURE",
                title: "주요 장점",
                subtitle: "상업용 가독성 우선",
                aspectRatio: "3:2" as const,
                promptHint: "Simple commercial scene with one subject and low visual density.",
                evidence: () => pickEvidenceSpecs(allSpecs, { max: 2, preferNumber: true }),
            },
            {
                type: "USE",
                title: "활용 제안",
                subtitle: "실사용 맥락",
                aspectRatio: "3:4" as const,
                promptHint: "Usage-oriented background while keeping centered single-product composition.",
                evidence: () => pickEvidenceSpecs(allSpecs, { max: 2, keywords: [/착용|사용|관리|세척|보관|고정|클립|밴드/i] }),
            },
            {
                type: "FEATURE",
                title: "상세 포인트",
                subtitle: "클린 레이아웃",
                aspectRatio: "3:2" as const,
                promptHint: "Neutral studio-like background with restrained contrast and no collage elements.",
                evidence: () => pickEvidenceSpecs(allSpecs, { max: 2 }),
            },
            {
                type: "INFO",
                title: "상세 정보",
                subtitle: "핵심 스펙 요약",
                aspectRatio: "3:2" as const,
                promptHint: "Text-dominant clean section with stable white composition.",
                evidence: () => pickEvidenceSpecs(allSpecs, { max: 2 }),
            },
        ] as const;

        return sectionDefs.map((def, idx) => {
            const evidenceTags = def.evidence().slice(0, 2);
            const safeCopy = clampLine(evidenceTags.join(" / ") || def.subtitle, 84);
            const textBlocks = buildConstrainedTextBlocks(idx, def.title, def.subtitle, evidenceTags);
            const stylePolicy = buildStylePolicy(def.type);
            const styleLevel = stylePolicy.styleLevel ?? 1;
            const generationEngine = styleLevel === 0 ? "" : FAL_MODELS.FLUX2_PRO_EDIT;
            const generationPrompt = [
                `Commercial e-commerce section for ${productName}.`,
                `Section intent: ${def.type}.`,
                `Brand tone: ${concept}.`,
                def.promptHint,
                "Keep exactly one centered product and a low-density background.",
            ].join(" ");

            const sectionId = `section_${idx}_${Date.now()}`;
            const templateClass = toTemplateClass(def.type);
            return {
                id: sectionId,
                type: def.type,
                title: def.title,
                copy: safeCopy,
                layout: templateClass,
                aspectRatio: def.aspectRatio,
                textBlocks,
                isGenerating: false,
                evidenceTags,
                assetOrder: ["front"],
                content: {
                    title: clampLine(def.title, 25),
                    description: clampLine(safeCopy, 60),
                },
                generationParams:
                    styleLevel === 0
                        ? undefined
                        : {
                            prompt: generationPrompt,
                            engine: generationEngine,
                            ...(def.type === "HERO" ? { negativePrompt: PHASE1_NEGATIVE } : {}),
                        },
                engine: generationEngine || undefined,
                templateSlots: { required: ["bg", "product_main", "text"], optional: [] },
                templateId: undefined,
                templateClass,
                imageLayers: buildSingleImageLayers(sectionId),
                ...(buildTextLayoutContract(def.type, templateClass) as any),
                ...(stylePolicy as any),
            } as any;
        });
    };

    const allSpecs = (pool.textData?.consolidatedSpecs || []).map((s) => String(s).trim()).filter(Boolean);

    try {
        const context = await analyzeProductContext(productName, pool);
        const concept = context?.brandVibe || "Clean";
        const sections = buildPhase1Sections(allSpecs, concept);
        return {
            productName,
            sections,
            metadata: {
                concept,
                totalSections: sections.length,
                templateUsed: "PHASE1_STRUCTURAL_SIMPLIFICATION",
                phase: "V68_PHASE1",
                constraints: {
                    maxVisualElementsPerSection: 2,
                    maxTextLinesPerSection: 3,
                    unifiedEngine: FAL_MODELS.FLUX2_PRO_EDIT,
                    allowedTemplateClass: ["HERO_SINGLE", "FEATURE_SINGLE", "USE_SINGLE"],
                },
            },
        };
    } catch (e) {
        console.error("[Brain 2] Planning failed:", e);
        const sections = buildPhase1Sections(allSpecs, "Clean");
        return {
            productName,
            sections,
            metadata: {
                concept: "Clean",
                totalSections: sections.length,
                templateUsed: "PHASE1_STRUCTURAL_SIMPLIFICATION_FALLBACK",
                phase: "V68_PHASE1",
                constraints: {
                    maxVisualElementsPerSection: 2,
                    maxTextLinesPerSection: 3,
                    unifiedEngine: FAL_MODELS.FLUX2_PRO_EDIT,
                    allowedTemplateClass: ["HERO_SINGLE", "FEATURE_SINGLE", "USE_SINGLE"],
                },
                fallback: true,
            },
        };
    }
};
