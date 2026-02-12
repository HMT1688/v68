// services/pipeline/step8_create.ts
import type { Plan, Section, ImageLayer } from "../../types";
import type { AssetPool } from "./step5_assets";
import { FAL_MODELS, requireFalClient, pickFalImageUrl, subscribeFal } from "../core/falClient";
import { uploadDataUriToGcs } from "../core/gcsClient";

export interface SectionProgressUpdate {
    sectionId: string;
    label: string;
    status: "pending" | "running" | "success" | "fallback" | "error";
    percent: number;
    previewUrl?: string;
}

async function ensureHttpImage(input: string | undefined): Promise<string> {
    if (!input) return "";

    const isGcs =
        input.includes("storage.googleapis.com") ||
        input.includes("gs://") ||
        input.includes(process.env.GCS_BUCKET || "");

    const isData = input.startsWith("data:") || input.startsWith("blob:");
    if (isData) {
        try {
            return await uploadDataUriToGcs(input);
        } catch {
            return input;
        }
    }

    if (input.startsWith("http") && !isGcs) {
        try {
            const r = await fetch("http://localhost:8888/api/gcs/mirrorUrl", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ url: input }),
            });
            const j = await r.json();
            if (r.ok && j?.signedUrl) return j.signedUrl as string;
        } catch {
            // noop
        }
    }

    return input;
}

const mapAspectToFalSize = (aspectRatio?: string): string => {
    const ALLOWED = new Set([
        "square_hd", "square",
        "portrait_4_3", "portrait_16_9",
        "landscape_4_3", "landscape_16_9",
    ]);

    const mapping: Record<string, string> = {
        "landscape_3_2": "landscape_4_3",
        "3:2": "landscape_4_3",
        "16:9": "landscape_16_9",
        "4:3": "portrait_4_3",
        "1:1": "square",
    };

    const raw = String(aspectRatio || "");
    const normalized = mapping[raw] || raw;
    return ALLOWED.has(normalized) ? normalized : "portrait_4_3";
};

export const callEngine = async (
    engine: string,
    prompt: string,
    refImage: string | undefined,
    aspectRatio: string | undefined,
    negativePrompt?: string
): Promise<string | null> => {
    requireFalClient();

    const engineLower = String(engine || "").toLowerCase();
    const size = mapAspectToFalSize(aspectRatio);
    const sanitizedRef = refImage ? await ensureHttpImage(refImage) : "";
    const promptWithNegative = [String(prompt || "").trim(), negativePrompt ? `Negative prompt: ${negativePrompt}` : ""]
        .filter(Boolean)
        .join("\n");

    // Phase1 Policy: unify generation engine to flux-2-pro/edit.
    // legacy engine names are accepted but routed to FLUX2 edit.
    if (!engineLower.includes("flux-2-pro/edit")) {
        console.warn(`[Step8][Phase1] engine override ${engine} -> ${FAL_MODELS.FLUX2_PRO_EDIT}`);
    }

    if (!sanitizedRef) return null;
    const out: any = await subscribeFal(FAL_MODELS.FLUX2_PRO_EDIT, {
        prompt: promptWithNegative || prompt,
        image_urls: [sanitizedRef],
        image_size: size,
    }, { logs: true });
    return pickFalImageUrl(out);
};

const createWhiteBackground = (aspectRatio?: string): string => {
    const size = mapAspectToFalSize(aspectRatio);
    const width = size.includes("portrait") ? 900 : 1200;
    const height = size.includes("portrait") ? 1200 : 900;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    return canvas.toDataURL("image/png");
};

const getFallbackProductLayout = (section: Section) => {
    const type = String(section.type || "").toUpperCase();
    if (type === "HERO") return { x: 18, y: 8, width: 64, height: 84 };
    if (type === "USE") return { x: 20, y: 10, width: 60, height: 82 };
    return { x: 19, y: 9, width: 62, height: 83 };
};

const trimTextBlocksToLineBudget = (blocks: any[], maxLines = 3) => {
    const input = Array.isArray(blocks) ? blocks : [];
    const result: any[] = [];
    let usedLines = 0;

    const sanitizeLine = (line: string, maxChars = 48) => {
        const one = String(line || "").replace(/\s+/g, " ").trim();
        if (!one) return "";
        return one.length <= maxChars ? one : `${one.slice(0, maxChars - 1)}…`;
    };

    for (let i = 0; i < input.length; i++) {
        if (usedLines >= maxLines) break;
        const block = input[i];
        const rawLines = String(block?.text || "")
            .split(/\r?\n/)
            .map((l) => sanitizeLine(l))
            .filter(Boolean);

        const perBlockMax = i === 0 ? 1 : i === 1 ? 1 : 2;
        const allow = Math.min(perBlockMax, maxLines - usedLines);
        const nextLines = rawLines.slice(0, allow);
        if (!nextLines.length) continue;

        result.push({
            ...block,
            text: nextLines.join("\n"),
        });
        usedLines += nextLines.length;
    }

    return result.slice(0, 3);
};

/**
 * Step 8: Phase1 Simplified Executor
 * - 2-layer composition only (bg + single product)
 * - max 3 text lines per section
 * - unified generation engine: flux-2-pro/edit (styleLevel > 0)
 */
export const executeCreate = async (
    plan: Plan,
    pool: AssetPool,
    onSectionProgress?: (update: SectionProgressUpdate) => void
): Promise<Plan> => {
    const primaryAnchor = pool.master?.alpha || pool.primaryAnchor || pool.master?.packshotWhite || "";
    if (!primaryAnchor) throw new Error("PRIMARY_ANCHOR_MISSING");
    const primaryAnchorUrl = await ensureHttpImage(primaryAnchor);

    const updatedSections: Section[] = [];
    const total = plan.sections.length || 1;

    for (let sectionIndex = 0; sectionIndex < plan.sections.length; sectionIndex++) {
        const section = plan.sections[sectionIndex];
        const label = section.title || section.type || `Section ${sectionIndex + 1}`;
        onSectionProgress?.({
            sectionId: section.id,
            label,
            status: "running",
            percent: Math.round((sectionIndex / total) * 100),
        });

        const prompt = section.generationParams?.prompt || `Commercial section for ${plan.productName || "product"}.`;
        const styleLevel = typeof section.styleLevel === "number" ? section.styleLevel : 0;
        const sectionType = String(section.type || "").toUpperCase();
        const isHero = sectionType === "HERO";
        const shouldGenerate = styleLevel > 0 && section.allowBackgroundGen !== false;
        const enforcedEngine = styleLevel === 0 ? "" : FAL_MODELS.FLUX2_PRO_EDIT;
        const heroNegative = "collage, grid layout, multiple products, busy layout, split composition";
        const negativePrompt = isHero
            ? heroNegative
            : (section.generationParams?.negativePrompt || "");
        const finalPrompt = [
            prompt,
            shouldGenerate ? "Background regeneration mode. Keep single centered product composition." : "",
        ]
            .filter(Boolean)
            .join("\n");

        let generatedBg: string | null = null;
        if (shouldGenerate) {
            try {
                generatedBg = await callEngine(
                    enforcedEngine,
                    finalPrompt,
                    primaryAnchorUrl,
                    section.aspectRatio,
                    negativePrompt
                );
            } catch {
                generatedBg = null;
            }
        }

        const bgSeed = generatedBg || createWhiteBackground(section.aspectRatio);
        const bgUrl = await ensureHttpImage(bgSeed);
        const failedGeneration = shouldGenerate && !generatedBg;
        const finalLayers: ImageLayer[] = [
            { id: `bg-${section.id}`, role: "bg", url: bgUrl, layout: { x: 0, y: 0, width: 100, height: 100 } },
            { id: `product-main-${section.id}`, role: "product", url: primaryAnchorUrl, layout: getFallbackProductLayout(section) },
        ];

        if (!section.content) {
            section.content = {
                title: section.title,
                direction: "left",
                description: section.copy,
            };
        }
        const safeTextBlocks = trimTextBlocksToLineBudget(section.textBlocks || [], 3);
        const nextSection: Section = {
            ...section,
            content: {
                ...(section.content || {}),
                image: finalLayers.find((l) => l.role === "bg")?.url || bgUrl,
            },
            generationParams: styleLevel === 0 ? undefined : {
                ...(section.generationParams || {}),
                prompt: finalPrompt,
                engine: enforcedEngine,
                ...(negativePrompt ? { negativePrompt } : {}),
            },
            engine: styleLevel === 0 ? section.engine : enforcedEngine,
            textBlocks: safeTextBlocks,
            imageLayers: finalLayers,
            isGenerating: false,
        };
        updatedSections.push(nextSection);

        onSectionProgress?.({
            sectionId: section.id,
            label,
            status: failedGeneration ? "fallback" : "success",
            percent: Math.round(((sectionIndex + 1) / total) * 100),
            previewUrl: finalLayers.find((l) => l.role === "bg")?.url || bgUrl,
        });
    }

    const hasAnyProduct =
        updatedSections.some((s) => (s.imageLayers || []).some((l: any) => l.role === "product" && !!l.url));
    if (updatedSections.length > 0 && !hasAnyProduct) {
        throw new Error("OUTPUT_VALIDATION_FAILED: product layer missing");
    }

    return { ...plan, sections: updatedSections };
};
