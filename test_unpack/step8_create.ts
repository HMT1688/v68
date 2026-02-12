// services/pipeline/step8_create.ts
import type { Plan, Section, MasterViewType, ImageLayer } from "../../types";
import type { AssetPool } from "./step5_assets";
import { FAL_MODELS, requireFalClient, pickFalImageUrl, subscribeFal } from "../core/falClient";
import { uploadDataUriToGcs } from "../core/gcsClient";
import { executeTemplate } from "../templates/templateExecutor";
import { getRuntimeTemplateDefinitionById } from "../templates/templateRegistry";
import { compareImageMetrics } from "../../utils/imageCompare";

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

const normalizeViewType = (viewType?: string): MasterViewType => {
    const raw = String(viewType || "").toLowerCase();
    if (raw === "main" || raw === "front") return "front";
    if (raw === "side" || raw === "left" || raw === "right") return "side";
    if (raw === "back" || raw === "rear") return "back";
    if (raw === "detail" || raw === "closeup") return "detail";
    if (raw === "three_quarter") return "three_quarter";
    return "front";
};

export const callEngine = async (
    engine: string,
    prompt: string,
    refImage: string | undefined,
    aspectRatio: string | undefined
): Promise<string | null> => {
    requireFalClient();

    const engineLower = String(engine || "").toLowerCase();
    const size = mapAspectToFalSize(aspectRatio);
    const sanitizedRef = refImage ? await ensureHttpImage(refImage) : "";

    if (engineLower.includes("product-photography") || engineLower.includes("product_photography")) {
        if (!sanitizedRef) return null;
        const PRODUCT_PHOTO = FAL_MODELS.PRODUCT_PHOTOGRAPHY || "fal-ai/image-apps-v2/product-photography";
        const out: any = await subscribeFal(PRODUCT_PHOTO, {
            product_image_url: sanitizedRef,
            aspect_ratio: { ratio: "1:1" },
        }, { logs: true });
        return pickFalImageUrl(out);
    }

    if (engineLower.includes("kontext")) {
        const KONTEXT = FAL_MODELS.FLUX_KONTEXT || "fal-ai/flux-pro/kontext";
        const input: any = {
            prompt,
            guidance_scale: 3.5,
            num_images: 1,
            output_format: "png",
            aspect_ratio: aspectRatio || "1:1",
        };
        if (sanitizedRef) input.image_url = sanitizedRef;
        const out: any = await subscribeFal(KONTEXT, input, { logs: true });
        return pickFalImageUrl(out);
    }

    if (engineLower.includes("banana")) {
        if (!sanitizedRef) return null;
        const model = (FAL_MODELS as any).NANO_BANANA_EDIT || "fal-ai/nano-banana-pro/edit";
        const out: any = await subscribeFal(model, {
            prompt,
            image_urls: [sanitizedRef],
            image_size: size,
        }, { logs: true });
        return pickFalImageUrl(out);
    }

    if (engineLower.includes("redux")) {
        if (!sanitizedRef) return null;
        const model =
            (FAL_MODELS as any).FLUX_REDUX ||
            (FAL_MODELS as any).VARIATION_REDUX ||
            "fal-ai/flux-pro/v1.1/redux";
        const out: any = await subscribeFal(model, {
            prompt,
            image_url: sanitizedRef,
            image_size: size,
            output_format: "png",
        }, { logs: true });
        return pickFalImageUrl(out);
    }

    if (engineLower.includes("flux-2-pro/edit")) {
        if (!sanitizedRef) return null;
        const model = (FAL_MODELS as any).FLUX2_PRO_EDIT || "fal-ai/flux-2-pro/edit";
        const out: any = await subscribeFal(model, {
            prompt,
            image_urls: [sanitizedRef],
            image_size: size,
        }, { logs: true });
        return pickFalImageUrl(out);
    }

    const out: any = await subscribeFal(FAL_MODELS.FLUX_PRO, {
        prompt,
        image_size: size,
        output_format: "png",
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

const buildMasterTokenMap = async (
    pool: AssetPool,
    primaryAnchorUrl: string
): Promise<Map<string, string>> => {
    const tokenMap = new Map<string, string>();
    tokenMap.set("{{PRIMARY_ANCHOR}}", primaryAnchorUrl);
    tokenMap.set("{{MASTER}}", primaryAnchorUrl);

    const masterViews = Array.isArray(pool.masterViews) ? pool.masterViews : [];
    for (const view of masterViews as any[]) {
        const key = `{{MASTER_${normalizeViewType(view.viewType).toUpperCase()}}}`;
        const value = String(view.previewUrl || view.url || "").trim();
        if (!value) continue;
        tokenMap.set(key, await ensureHttpImage(value));
    }

    return tokenMap;
};

const isContractToken = (value: string) => /^{{[A-Z0-9_]+}}$/.test(String(value).trim());

const resolveContractUrl = async (
    rawUrl: string | undefined,
    tokenMap: Map<string, string>
): Promise<string> => {
    const value = String(rawUrl || "").trim();
    if (!value) return "";

    if (tokenMap.has(value)) {
        return tokenMap.get(value)!;
    }

    if (isContractToken(value)) {
        throw new Error(`SECTION_CONTRACT_UNRESOLVED_TOKEN:${value}`);
    }

    return ensureHttpImage(value);
};

const getFallbackProductLayout = (section: Section) => {
    const productLayer = (section.imageLayers || []).find((layer: any) => layer?.role === "product");
    return productLayer?.layout || { x: 10, y: 5, width: 80, height: 85 };
};

const getImageSize = async (url: string): Promise<{ width: number; height: number } | null> => {
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.crossOrigin = "anonymous";
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = url;
        });
        return { width: img.width, height: img.height };
    } catch {
        return null;
    }
};

const validateIdentityAgainstPrimaryAnchor = async (
    section: Section,
    primaryAnchorUrl: string,
    layers: ImageLayer[]
): Promise<{ pass: boolean; reasons: string[] }> => {
    const reasons: string[] = [];
    const constraints = section.identityConstraints || {};
    const silhouetteMin = constraints.silhouetteSimilarityMin ?? 0.62;
    const patternMin = constraints.patternConsistencyMin ?? silhouetteMin;
    const colorMax = constraints.colorDeviationMax ?? 0.26;
    const bboxRatioDeltaMax = constraints.bboxRatioDeltaMax ?? 0.22;

    const productLayers = layers.filter((l: any) => l?.role === "product" && !!l?.url);
    if (!productLayers.length) {
        return { pass: false, reasons: ["IDENTITY_PRODUCT_LAYER_MISSING"] };
    }

    const primaryLayer = productLayers.reduce((best, curr) => {
        const bestArea = (best.layout?.width || 0) * (best.layout?.height || 0);
        const currArea = (curr.layout?.width || 0) * (curr.layout?.height || 0);
        return currArea > bestArea ? curr : best;
    }, productLayers[0]);

    try {
        const cmp = await compareImageMetrics(primaryAnchorUrl, primaryLayer.url, 96);
        if (cmp.similarity < silhouetteMin) reasons.push("IDENTITY_SILHOUETTE_LOW");
        if (cmp.similarity < patternMin) reasons.push("IDENTITY_PATTERN_LOW");
        if (cmp.colorDiff > colorMax) reasons.push("IDENTITY_COLOR_DEVIATION_HIGH");
    } catch {
        reasons.push("IDENTITY_COMPARE_FAILED");
    }

    const [baseSize, targetSize] = await Promise.all([
        getImageSize(primaryAnchorUrl),
        getImageSize(primaryLayer.url),
    ]);
    if (baseSize && targetSize) {
        const baseRatio = baseSize.width / Math.max(1, baseSize.height);
        const targetRatio = targetSize.width / Math.max(1, targetSize.height);
        const ratioDelta = Math.abs(targetRatio - baseRatio) / Math.max(0.0001, Math.abs(baseRatio));
        if (ratioDelta > bboxRatioDeltaMax) reasons.push("IDENTITY_ASPECT_RATIO_DELTA_HIGH");
    }

    return { pass: reasons.length === 0, reasons };
};

/**
 * Step 8: PURE EXECUTOR
 * - 전략/우선순위/텍스트 수정 없음
 * - Step7 section contract만 실행
 */
export const executeCreate = async (
    plan: Plan,
    pool: AssetPool,
    onSectionProgress?: (update: SectionProgressUpdate) => void
): Promise<Plan> => {
    const primaryAnchor = pool.primaryAnchor || pool.master?.packshotWhite || "";
    if (!primaryAnchor) throw new Error("PRIMARY_ANCHOR_MISSING");
    const primaryAnchorUrl = await ensureHttpImage(primaryAnchor);
    const masterTokenMap = await buildMasterTokenMap(pool, primaryAnchorUrl);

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

        if (section.templateId) {
            try {
                const def = await getRuntimeTemplateDefinitionById(section.templateId);
                const templateAssets = [{ fileIndex: 0, viewType: "front", qualityScore: 100 }] as any;
                const exec = executeTemplate({
                    section,
                    assets: templateAssets,
                    templateDefinition: def,
                });
                section.layerStack = exec.layerStack;
            } catch {
                // keep going with section contract
            }
        }

        if (!Array.isArray(section.imageLayers) || section.imageLayers.length === 0) {
            throw new Error(`SECTION_CONTRACT_MISSING_IMAGE_LAYERS:${section.id}`);
        }

        const prompt = section.generationParams?.prompt;
        const engine = section.generationParams?.engine;
        const styleLevel = typeof section.styleLevel === "number" ? section.styleLevel : 0;
        const shouldGenerate = styleLevel >= 2 && section.allowBackgroundGen === true && !!prompt && !!engine;

        let generatedBg: string | null = null;
        if (shouldGenerate) {
            try {
                generatedBg = await callEngine(engine!, prompt!, primaryAnchorUrl, section.aspectRatio);
            } catch {
                generatedBg = null;
            }
        }

        const bgSeed = generatedBg || createWhiteBackground(section.aspectRatio);
        const bgUrl = await ensureHttpImage(bgSeed);
        const failedGeneration = shouldGenerate && !generatedBg;
        let failedIdentity = false;

        let finalLayers: ImageLayer[];
        if (failedGeneration) {
            finalLayers = [
                { id: `bg-${section.id}`, role: "bg", url: bgUrl, layout: { x: 0, y: 0, width: 100, height: 100 } },
                { id: `product-${section.id}`, role: "product", url: primaryAnchorUrl, layout: getFallbackProductLayout(section) },
            ];
        } else {
            const tokenMap = new Map(masterTokenMap);
            tokenMap.set("{{BG}}", bgUrl);

            finalLayers = [];
            for (const layer of section.imageLayers) {
                const resolvedUrl = await resolveContractUrl(layer.url, tokenMap);
                finalLayers.push({
                    ...layer,
                    url: resolvedUrl,
                });
            }

            if (shouldGenerate) {
                const identity = await validateIdentityAgainstPrimaryAnchor(section, primaryAnchorUrl, finalLayers);
                if (!identity.pass) {
                    failedIdentity = true;
                    console.warn(`[Step8] Identity validation failed for ${section.id}: ${identity.reasons.join(", ")}`);
                    finalLayers = [
                        { id: `bg-${section.id}`, role: "bg", url: await ensureHttpImage(createWhiteBackground(section.aspectRatio)), layout: { x: 0, y: 0, width: 100, height: 100 } },
                        { id: `product-${section.id}`, role: "product", url: primaryAnchorUrl, layout: getFallbackProductLayout(section) },
                    ];
                }
            }
        }

        if (!section.content) {
            section.content = {
                title: section.title,
                direction: "left",
                description: section.copy,
            };
        }
        const nextSection: Section = {
            ...section,
            content: {
                ...(section.content || {}),
                image: finalLayers.find((l) => l.role === "bg")?.url || bgUrl,
            },
            imageLayers: finalLayers,
            isGenerating: false,
        };
        updatedSections.push(nextSection);

        onSectionProgress?.({
            sectionId: section.id,
            label,
            status: failedGeneration || failedIdentity ? "fallback" : "success",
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
