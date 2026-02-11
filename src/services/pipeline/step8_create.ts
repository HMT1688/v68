// services/pipeline/step8_create.ts
import { withRetry } from "../core/utils";
import type { Plan, Section } from "../../types";
import type { AssetPool } from "./step5_assets";
import { FAL_MODELS, requireFalClient, pickFalImageUrl, subscribeFal } from "../core/falClient";
import { uploadDataUriToGcs } from "../core/gcsClient";
import * as fal from "@fal-ai/serverless-client";

/**
 * [V68] Hard Guard: Ensure image is a valid HTTP(S) URL.
 * If data URI or blob, upload to FAL storage.
 */
async function ensureHttpImage(input: string | undefined): Promise<string> {
    if (!input) return "";

    const isGcs =
        input.includes("storage.googleapis.com") ||
        input.includes("gs://") ||
        input.includes(process.env.GCS_BUCKET || "");

    const isData = input.startsWith("data:") || input.startsWith("blob:");

    // data:/blob: -> upload to GCS (existing path)
    if (isData) {
        try {
            return await uploadDataUriToGcs(input);
        } catch (e) {
            console.error("[Create] ensureHttpImage uploadDataUriToGcs failed:", e);
            return input;
        }
    }

    // external http(s) -> mirror to GCS signedUrl to avoid CORS/taint
    if (input.startsWith("http") && !isGcs) {
        try {
            const r = await fetch("http://localhost:8888/api/gcs/mirrorUrl", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ url: input }),
            });
            const j = await r.json();
            if (r.ok && j?.signedUrl) return j.signedUrl as string;
        } catch (e) {
            // ignore, fallback to original url
        }
    }

    return input;
}

// 실제 API 호출 구현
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
        "1:1": "square", // [V68] User specific: square over square_hd
    };

    const raw = String(aspectRatio ?? "").trim();
    const normalized = mapping[raw] ?? raw;

    return ALLOWED.has(normalized) ? normalized : "portrait_4_3";
};

type SectionPolicy = "MASTER_LOCK" | "CONTEXT_ONLY" | "TEXT_HEAVY";

export interface SectionProgressUpdate {
    sectionId: string;
    label: string;
    status: "pending" | "running" | "success" | "fallback" | "error";
    percent: number;
    previewUrl?: string;
}

const resolveSectionPolicy = (sectionType?: string): SectionPolicy => {
    const t = (sectionType || "").toUpperCase();
    if (t === "USE" || t.includes("LIFESTYLE")) return "CONTEXT_ONLY";
    if (t === "USP" || t === "INFO" || t === "SPEC" || t === "WARNING") return "TEXT_HEAVY";
    return "MASTER_LOCK";
};

/**
 * [중요] 422 방지 룰:
 * - Nano Banana(edit) : image_urls (Array)
 * - BiRefNet/Redux/Fill/Clarity : image_url (String)
 * - Flux Pro/Schnell : prompt (String) 중심
 * - 서로 스키마가 다른 모델에 fallbackModelId를 "같은 input"으로 걸면 안 됨
 */
export const callEngine = async (
    engine: string,
    prompt: string,
    refImage: string | undefined,
    aspectRatio: string | undefined,
    sectionType: string | undefined,
    policy: SectionPolicy
): Promise<string | null> => {
    console.log(`[Create] Calling Engine: ${engine} for Section: ${sectionType || "Unknown"} (policy: ${policy})`);

    requireFalClient();

    const size = mapAspectToFalSize(aspectRatio);
    const engineLower = (engine || "").toLowerCase();

    // ──────────────────────────────────────────────
    // 1) PRODUCT PHOTOGRAPHY (HERO 전용)
    //    스키마: { product_image_url: string, aspect_ratio?: { ratio: string } }
    //    ⚠️ prompt 파라미터 없음 — 모델 자체가 전문 촬영 배경을 자동 생성
    // ──────────────────────────────────────────────
    if (engineLower.includes("product-photography") || engineLower.includes("product_photography")) {
        if (!refImage) {
            console.warn("[Create] Product Photography requires refImage, falling through to FLUX Pro");
        } else {
            try {
                const PRODUCT_PHOTO = FAL_MODELS.PRODUCT_PHOTOGRAPHY || "fal-ai/image-apps-v2/product-photography";
                console.log(`[Create] 📸 Using Product Photography: ${PRODUCT_PHOTO}`);
                const sanitizedRef = await ensureHttpImage(refImage);

                // FAL 공식 스키마: product_image_url (string) + aspect_ratio (object with ratio)
                const ratioMap: Record<string, string> = {
                    "3:2": "16:9", "2:3": "9:16", "3:4": "3:4", "4:3": "4:3",
                    "16:9": "16:9", "9:16": "9:16", "1:1": "1:1",
                };
                const ratioValue = ratioMap[aspectRatio || "1:1"] || "1:1";

                const photoInput: any = {
                    product_image_url: sanitizedRef,
                    aspect_ratio: { ratio: ratioValue },
                };

                const photoOut: any = await subscribeFal(PRODUCT_PHOTO, photoInput, { logs: true });
                const url = pickFalImageUrl(photoOut);
                if (url) return url;
            } catch (e) {
                console.warn("[Create] Product Photography failed, fallback to FLUX Pro.", e);
            }
        }
    }

    // ──────────────────────────────────────────────
    // 2) FLUX KONTEXT (USP, DETAIL — 제품 일관성 유지)
    //    스키마: { prompt: string, image_url?: string, aspect_ratio?: string, guidance_scale?: number }
    //    ⚠️ aspect_ratio는 STRING enum ("1:1", "16:9" 등), object 아님!
    // ──────────────────────────────────────────────
    if (engineLower.includes("kontext")) {
        try {
            const KONTEXT = FAL_MODELS.FLUX_KONTEXT || "fal-ai/flux-pro/kontext";
            console.log(`[Create] 🔗 Using FLUX Kontext: ${KONTEXT}`);

            // Kontext aspect_ratio는 string enum: 21:9, 16:9, 4:3, 3:2, 1:1, 2:3, 3:4, 9:16, 9:21
            const kontextAR = aspectRatio || "1:1";

            const kontextInput: any = {
                prompt: `${prompt}, professional product photography, maintain product identity`,
                guidance_scale: 3.5,
                num_images: 1,
                output_format: "jpeg",
                aspect_ratio: kontextAR,
            };

            // refImage가 있으면 정본 기반 편집
            if (refImage) {
                kontextInput.image_url = await ensureHttpImage(refImage);
            }

            const kontextOut: any = await subscribeFal(KONTEXT, kontextInput, { logs: true });
            const url = pickFalImageUrl(kontextOut);
            if (url) return url;
        } catch (e) {
            console.warn("[Create] FLUX Kontext failed, fallback to FLUX Pro.", e);
        }
    }

    // ──────────────────────────────────────────────
    // 3) NANO BANANA EDIT (USE/Lifestyle — 컨텍스트 배경 생성)
    //    스키마: { prompt: string, image_urls: string[], image_size: string }
    //    ⚠️ image_urls는 ARRAY! image_url 아님!
    // ──────────────────────────────────────────────
    const NANO_BANANA_EDIT =
        (FAL_MODELS as any).NANO_BANANA_EDIT || "fal-ai/nano-banana-pro/edit";

    const wantsBanana =
        policy === "CONTEXT_ONLY" &&
        !!refImage &&
        engineLower.includes("banana");

    if (wantsBanana) {
        try {
            console.log(`[Create] 🍌 Using Nano Banana EDIT: ${NANO_BANANA_EDIT}`);
            const sanitizedRef = await ensureHttpImage(refImage);
            const bananaInput: any = {
                prompt: `${prompt}, generate background/props only, do NOT create product, keep center empty`,
                image_urls: [sanitizedRef], // ✅ Array
                image_size: size,
            };

            const bananaOut: any = await subscribeFal(NANO_BANANA_EDIT, bananaInput, {
                logs: true,
                // ❌ 스키마가 달라서 fallbackModelId 금지
            });
            const url = pickFalImageUrl(bananaOut);
            if (url) return url;
        } catch (e) {
            console.warn("[Create] Nano Banana failed, fallback to Flux background.", e);
        }
    }

    // ──────────────────────────────────────────────
    // 4) FLUX REDUX (Img2Img variation — 드리프트 제어)
    //    스키마: { prompt: string, image_url: string, image_size: string }
    //    ⚠️ image_url은 단일 STRING!
    // ──────────────────────────────────────────────
    const FLUX_REDUX =
        (FAL_MODELS as any).FLUX_REDUX ||
        (FAL_MODELS as any).VARIATION_REDUX ||
        "fal-ai/flux-pro/v1.1/redux";

    const wantsRedux =
        !!refImage &&
        policy !== "CONTEXT_ONLY" &&
        engineLower.includes("redux");

    if (wantsRedux) {
        try {
            console.log(`[Create] 🔁 Using FLUX_REDUX: ${FLUX_REDUX}`);
            const sanitizedRef = await ensureHttpImage(refImage);
            const reduxInput: any = {
                prompt: `${prompt}, preserve product silhouette and identity, change background/style only, no duplicate product`,
                image_url: sanitizedRef, // ✅ String
                image_size: size,
            };

            const reduxOut: any = await subscribeFal(FLUX_REDUX, reduxInput, {
                logs: true,
            });
            const url = pickFalImageUrl(reduxOut);
            if (url) return url;
        } catch (e) {
            console.warn("[Create] Redux failed, fallback to Flux background.", e);
        }
    }

    // ──────────────────────────────────────────────
    // 5) 최종 안정 루트: FLUX_PRO → FLUX_SCHNELL (동일 스키마)
    //    스키마: { prompt: string, image_size: string }
    // ──────────────────────────────────────────────
    const baseBgPrompt =
        `${prompt}, background only, no product object, no duplicate product, leave center area clean`;

    const fluxModel = FAL_MODELS.FLUX_PRO;
    const fluxInput: any = { prompt: baseBgPrompt, image_size: size };

    console.log(`[Create] ✅ Using FLUX_PRO (bg-only): ${fluxModel}`);
    const out: any = await subscribeFal(fluxModel, fluxInput, {
        logs: true,
        fallbackModelId: FAL_MODELS.FLUX_SCHNELL, // ✅ prompt+image_size 동일 스키마라 안전
    });

    return pickFalImageUrl(out);
};

const createDefaultBackground = (aspectRatio?: string): string => {
    const size = mapAspectToFalSize(aspectRatio);
    const width = size.includes("portrait") ? 900 : 1200;
    const height = size.includes("portrait") ? 1200 : 900;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(1, "#f2f4f8");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    return canvas.toDataURL("image/png");
};

// [V68 Step 30] Support 레이어 비활성화 — 쿠팡풍 심플 레이아웃
// 정본 하나 + 배경으로 충분. 겹침/검정 블록 원인 제거.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const pickSupportUrls = (_pool: AssetPool, _masterRef: string, _sectionIndex: number, _policy: SectionPolicy): string[] => {
    return []; // 향후 필요 시 복구
};

/**
 * Step 8: CREATE - 최종 이미지 생성 및 합성
 */
export const executeCreate = async (
    plan: Plan,
    pool: AssetPool,
    onSectionProgress?: (update: SectionProgressUpdate) => void
): Promise<Plan> => {
    // [V68] Master lock: always use transparent master alpha for compositing (stage bg is filled to avoid black bleed)
    const masterPackshot = pool.master?.packshotWhite || pool.primaryAnchor;
    const masterAlpha = pool.master?.alpha || "";
    if (!masterAlpha) {
        throw new Error("MASTER_ALPHA_MISSING: transparent master cutout is required");
    }

    const updatedSections: Section[] = [];
    const total = plan.sections.length || 1;

    for (let sectionIndex = 0; sectionIndex < plan.sections.length; sectionIndex++) {
        const section = plan.sections[sectionIndex];
        const policy = resolveSectionPolicy(section.type);
        const label = section.title || section.type || `Section ${sectionIndex + 1}`;
        const startPct = Math.round((sectionIndex / total) * 100);
        onSectionProgress?.({ sectionId: section.id, label, status: "running", percent: startPct });

        // 생성 프롬프트 없으면 기존 이미지 활용
        if (!section.generationParams?.prompt) {
            if (!section.content) section.content = { title: section.title, direction: "left", description: section.copy };
            if (!section.content.image) section.content.image = pool.cleaned[0] || pool.primaryAnchor;
            onSectionProgress?.({
                sectionId: section.id,
                label,
                status: "success",
                percent: Math.round(((sectionIndex + 1) / total) * 100),
                previewUrl: section.content.image,
            });
            updatedSections.push(section);
            continue;
        }

        const { prompt, engine } = section.generationParams;
        let finalImage: string | null = null;
        let usedFallbackBg = false;

        const hasCleaned = pool.cleaned && pool.cleaned.length > 0;
        const fallbackToOriginal = (idx: number) => pool.original[idx % pool.original.length] || null;

        const refImageCandidate =
            (pool.variations && pool.variations.length > 0)
                ? pool.variations[sectionIndex % pool.variations.length]
                : (hasCleaned ? pool.cleaned[sectionIndex % pool.cleaned.length] : fallbackToOriginal(sectionIndex));

        // ref는 "컨텍스트"용일 뿐, 제품 동일성은 masterAlpha 레이어로 보장
        const refImage =
            (policy === "CONTEXT_ONLY" && masterPackshot)
                ? masterPackshot
                : (refImageCandidate || masterPackshot || fallbackToOriginal(sectionIndex));

        try {
            console.log(`[Create] Sequential Queue: Processing Section ${sectionIndex + 1}/${plan.sections.length}`);
            await withRetry(async () => {
                const res = await callEngine(engine, prompt, refImage || undefined, section.aspectRatio, section.type, policy);

                // [V68] Gemini/FAL response shapes 대응
                const imageUrl = (typeof res === 'string') ? res : (
                    (res as any)?.imageUrl ||
                    (res as any)?.url ||
                    (res as any)?.images?.[0]?.url ||
                    (res as any)?.images?.[0]?.image_url
                );

                if (!imageUrl) throw new Error("gemini/primary engine returned null");
                finalImage = imageUrl;
            }, 1, 2000);
        } catch (e) {
            console.warn(`[Create] Primary engine ${engine} failed, forcing FAL fallback:`, e);
            usedFallbackBg = true;
            onSectionProgress?.({
                sectionId: section.id,
                label,
                status: "fallback",
                percent: Math.round(((sectionIndex + 0.5) / total) * 100),
            });

            // 🚨 Emergency Fallback: FLUX_PRO로 강제 재시도 (USP/INFO 채우기용)
            try {
                finalImage = await callEngine(FAL_MODELS.FLUX_PRO, prompt, refImage || undefined, section.aspectRatio, section.type, "MASTER_LOCK");
            } catch (fallbackErr) {
                console.error("[Create] Critical Error: Fallback engine also failed.", fallbackErr);
            }
        }

        const effectiveBg = finalImage || createDefaultBackground(section.aspectRatio);
        if (!finalImage) usedFallbackBg = true;

        if (!section.content) section.content = { title: section.title, direction: "left", description: section.copy };
        section.content.image = effectiveBg;

        // [V68 Step 30] 쿠팡풍 심플 레이아웃: 정본을 크고 깔끔하게
        const productLayout =
            policy === "MASTER_LOCK"
                ? { x: 10, y: 5, width: 80, height: 85 }    // HERO: 제품 크게 중앙
                : policy === "CONTEXT_ONLY"
                    ? { x: 15, y: 10, width: 70, height: 75 } // USE: 여유 있는 배치
                    : { x: 20, y: 5, width: 60, height: 60 }; // INFO: 중간 크기

        // [V68 Step 30] 깔끔한 2레이어 구조: 배경 + 정본(흰 배경 팩샷)
        const sanitizedBg = await ensureHttpImage(effectiveBg);
        const sanitizedMaster = await ensureHttpImage(masterAlpha);

        section.imageLayers = (() => {
            const layers: any[] = [];
            layers.push({ id: `bg-${section.id}`, url: sanitizedBg, layout: { x: 0, y: 0, width: 100, height: 100 }, role: "bg" });

            const t = String(section.type || "").toUpperCase();

            // Layout presets (percent)
            const L_FULL = productLayout;
            const L_LEFT = { x: 5, y: 10, width: 44, height: 80 };
            const L_RIGHT = { x: 51, y: 10, width: 44, height: 80 };
            const G1 = { x: 6, y: 10, width: 42, height: 38 };
            const G2 = { x: 52, y: 10, width: 42, height: 38 };
            const G3 = { x: 6, y: 54, width: 42, height: 38 };
            const G4 = { x: 52, y: 54, width: 42, height: 38 };

            // Source crops (normalized 0..1)
            const C_FULL = undefined;
            const C_ZOOM_CENTER = { x: 0.2, y: 0.2, width: 0.6, height: 0.6 };
            const C_TOP = { x: 0.0, y: 0.0, width: 1.0, height: 0.45 };
            const C_MID = { x: 0.0, y: 0.275, width: 1.0, height: 0.45 };
            const C_BOTTOM = { x: 0.0, y: 0.55, width: 1.0, height: 0.45 };
            const C_Q1 = { x: 0.0, y: 0.0, width: 0.5, height: 0.5 };
            const C_Q2 = { x: 0.5, y: 0.0, width: 0.5, height: 0.5 };
            const C_Q3 = { x: 0.0, y: 0.5, width: 0.5, height: 0.5 };
            const C_Q4 = { x: 0.5, y: 0.5, width: 0.5, height: 0.5 };

            if (t.includes("USP")) {
                layers.push({ id: `prod-a-${section.id}`, url: sanitizedMaster, layout: L_LEFT, role: "product" });
                layers.push({ id: `prod-b-${section.id}`, url: sanitizedMaster, layout: L_RIGHT, role: "product", crop: C_ZOOM_CENTER });
            } else if (t.includes("COMPARE")) {
                layers.push({ id: `prod-a-${section.id}`, url: sanitizedMaster, layout: L_LEFT, role: "product", crop: C_TOP });
                layers.push({ id: `prod-b-${section.id}`, url: sanitizedMaster, layout: L_RIGHT, role: "product", crop: C_BOTTOM });
            } else if (t.includes("DETAIL")) {
                layers.push({ id: `prod-q1-${section.id}`, url: sanitizedMaster, layout: G1, role: "product", crop: C_Q1 });
                layers.push({ id: `prod-q2-${section.id}`, url: sanitizedMaster, layout: G2, role: "product", crop: C_Q2 });
                layers.push({ id: `prod-q3-${section.id}`, url: sanitizedMaster, layout: G3, role: "product", crop: C_Q3 });
                layers.push({ id: `prod-q4-${section.id}`, url: sanitizedMaster, layout: G4, role: "product", crop: C_Q4 });
            } else if (t.includes("USE")) {
                layers.push({ id: `prod-a-${section.id}`, url: sanitizedMaster, layout: L_FULL, role: "product" });
                layers.push({ id: `prod-b-${section.id}`, url: sanitizedMaster, layout: { x: 62, y: 58, width: 30, height: 30 }, role: "product", crop: C_MID });
            } else {
                layers.push({ id: `master-${section.id}`, url: sanitizedMaster, layout: L_FULL, role: "product" });
            }

            return layers;
        })();

        section.isGenerating = false;
        updatedSections.push(section);

        onSectionProgress?.({
            sectionId: section.id,
            label,
            status: usedFallbackBg ? "fallback" : "success",
            percent: Math.round(((sectionIndex + 1) / total) * 100),
            previewUrl: effectiveBg,
        });
    }

    // 🛡️ [V68] Step D: Final Output Gate (안전한 최소 조건)
    // - 최소 1개 섹션이라도 product 레이어 URL이 있어야 성공
    const hasAnyProduct =
        updatedSections.some(s => (s.imageLayers || []).some((l: any) => (l.role === "product") && !!l.url));

    if (updatedSections.length > 0 && !hasAnyProduct) {
        throw new Error("OUTPUT_VALIDATION_FAILED: product layer가 없습니다. (masterAlpha 누락/합성 실패)");
    }

    return { ...plan, sections: updatedSections };
};
