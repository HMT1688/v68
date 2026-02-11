// services/pipeline/step7_brain2.ts
import { getGeminiClient, MODELS, requestGeminiWithFallback } from "../core/geminiClient";
import { cleanJsonText } from "../core/utils";
import type { AssetPool } from "./step5_assets";
import type { Section, Plan, AssetMetadata } from "../../types";
import { BASE_TEMPLATES, getTemplateById } from "../templates/baseTemplates";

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
    const blocks: TextBlock[] = [];
    blocks.push({
        id: `tb_${sectionIdx}_title`,
        type: "TITLE",
        text: title,
        layout: { x: 6, y: 8, width: 88, align: style?.align || "center", fontSize: 34 },
    } as any);

    if (bullets.length) {
        blocks.push({
            id: `tb_${sectionIdx}_bullets`,
            type: "BULLETS",
            text: bullets.map(b => `• ${b}`).join("\n"),
            layout: { x: 8, y: 20, width: 84, align: "left", fontSize: 22 },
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
    const defaultTemplate = getTemplateById("daily_essentials") || BASE_TEMPLATES[0];
    const defaultSections: Section[] = defaultTemplate.roles.map((role, idx) => ({
        id: `section_${idx}_${Date.now()}`,
        type: role.role,
        title: role.title,
        copy: role.description,
        aspectRatio: role.aspectRatio,
        textBlocks: [
            { id: `tb_${idx}_title`, type: "TITLE", text: role.title, layout: { x: 5, y: 10, width: 90, align: "center", fontSize: 32 } },
        ],
        isGenerating: false,
    }));

    const defaultActionPlan: Plan = {
        productName,
        sections: defaultSections,
        metadata: { totalSections: defaultSections.length, templateUsed: defaultTemplate.id }
    };

    try {
        const context = await analyzeProductContext(productName, pool);
        const concept = context.brandVibe || "Clean";
        // NOTE: sellingPoints는 참고용. Step11부터 화면에 찍히는 문구는 스펙(evidence)에서만 구성한다.
        const sellingPoints = (context.sellingPoints || []).slice(0, 3);

        const allSpecs = (pool.textData?.consolidatedSpecs || []).map(s => String(s).trim()).filter(Boolean);

        const isLowQuality = pool.primaryAnchorQualityScore < 65;
        console.log(`[Brain 2] Quality Score: ${pool.primaryAnchorQualityScore}, LowQualityMode: ${isLowQuality}`);

        const mk = (
            idx: number,
            type: string,
            layout: any,
            title: string,
            desc: string,
            prompt: string,
            engine: string,
            aspectRatio: string,
            templateSlots: { required: string[]; optional?: string[] },
            evidencePicker: () => string[],
            opts?: { align?: "left" | "center" }
        ): Section => {
            const evidenceTags = evidencePicker();
            const bullets = type === "COMPARE"
                ? evidenceTags.map(s => sanitizeCompareCopy(s)).map(s => s || "").filter(Boolean)
                : evidenceTags;

            // COMPARE는 과장/우월/효과 주장 금지: 스펙 라인만 노출
            const safeCopy = (type === "COMPARE")
                ? (bullets.join(" / ") || "스펙 기반 비교(참고용)")
                : (bullets.join(" / ") || desc);

            const textBlocks = buildBulletBlocks(idx, title, bullets, { align: opts?.align || "center" });
            if (type === "COMPARE") {
                // 비교 섹션은 항상 디스클레이머 1줄
                textBlocks.push({
                    id: `tb_${idx}_note`,
                    type: "CAPTION",
                    text: "※ 비교 문구는 스펙/표기 기반이며, 사용 환경에 따라 차이가 있을 수 있어요.",
                    layout: { x: 8, y: 86, width: 84, align: "center", fontSize: 14 },
                } as any);
            }

            return {
                id: `section_${idx}_${Date.now()}`,
                type,
                title,
                copy: safeCopy,
                layout,
                aspectRatio,
                textBlocks,
                isGenerating: false,
                evidenceTags,
                content: {
                    title: title.slice(0, 25),
                    description: safeCopy.slice(0, 60)
                },
                generationParams: { prompt, engine },
                templateSlots
            } as any;
        };

        const safeSections: Section[] = [
            mk(
                0,
                "HERO",
                isLowQuality ? "HERO_GRID" : "HERO_SPLIT",
                productName,
                "핵심 USP 강조",
                `Premium studio background only, no product, for ${productName}`,
                "product-photography",
                "3:2",
                { required: ["bg", "product_cut", "text"], optional: ["support"] },
                () => pickEvidenceSpecs(allSpecs, { max: 2, preferNumber: true, keywords: [/브랜드|재질|소재|인모|100%|human/i] })
            ),
            mk(
                1,
                "USP",
                "USP_3GRID",
                "특장점",
                "스펙 기반 핵심 포인트",
                `Minimal icon background only, no product, for ${productName}`,
                "kontext",
                "1:1",
                { required: ["bg", "text"], optional: ["icon", "product_cut"] },
                () => pickEvidenceSpecs(allSpecs, { max: 3 })
            ),
            mk(
                2,
                "COMPARE",
                "COMPARE_2",
                "비교",
                "스펙 기반 비교(과장/효과 표현 금지)",
                `Clean comparison background only, no product, for ${productName}`,
                "flux-pro",
                "3:2",
                { required: ["bg", "product_cut", "text"], optional: ["support"] },
                () => pickEvidenceSpecs(allSpecs, { max: 2, preferNumber: true })
            ),
            mk(
                3,
                "USE",
                isLowQuality ? "USE_3GRID" : "USE_CARD",
                "활용 제안",
                "사용 시나리오(문구는 근거 기반)",
                `Lifestyle background only, empty center, no product, for ${productName}`,
                "banana",
                "3:4",
                { required: ["bg", "product_cut", "text"], optional: ["support"] },
                () => pickEvidenceSpecs(allSpecs, { max: 2, keywords: [/착용|사용|관리|세척|보관|고정|클립|밴드/i] })
            ),
            mk(
                4,
                "DETAIL",
                "DETAIL_GRID_2",
                "디테일",
                "크롭/분할 컷(근거 기반)",
                `Macro texture background only, no product, for ${productName}`,
                "kontext",
                "3:4",
                { required: ["bg", "text"], optional: ["product_cut", "support"] },
                () => pickEvidenceSpecs(allSpecs, { max: 4, keywords: [/소재|재질|텍스처|마감|결|열|내열|두께|밀도|망/i] }),
                { align: "left" }
            ),
            mk(
                5,
                "INFO",
                "INFO_TABLE",
                "상세 정보",
                "스펙 요약",
                `Clean spec background only, no product, for ${productName}`,
                "flux-pro",
                "3:2",
                { required: ["text"], optional: ["bg", "product_cut"] },
                () => pickEvidenceSpecs(allSpecs, { max: 8 })
            ),
        ];

        return {
            productName,
            sections: safeSections,
            metadata: {
                concept,
                totalSections: safeSections.length,
                templateUsed: "AIDA_LOCKED_v1",
                isLowQualityMode: isLowQuality
            }
        };

    } catch (e) {
        console.error("[Brain 2] Planning failed:", e);
        return defaultActionPlan;
    }
};
