// src/services/pipeline/step2_sensing.ts
import { getGeminiClient, requestGeminiWithFallback } from "../core/geminiClient";
import { FAL_MODELS, subscribeFal, pickFalImageUrl } from "../core/falClient";
import { gemini as geminiModels } from "../../config/modelRegistry";
import { uploadDataUriToGcs } from "../core/gcsClient";

import type { NormalizedAsset } from "./step1_import";
import type { AssetMetadata, MasterCut } from "../../types";

type MasterCutWithSource = MasterCut & {
    sourcePreviewUrl?: string;
};

type NormalizedAssetWithSource = NormalizedAsset & {
    sourceIndex?: number;
};

type AssetMetadataWithSensing = AssetMetadata & {
    productBBox?: any;
    handBBox?: any;
    quickTagConfidence?: number;
};

import { cropGridImage, detectGridType, type GridType } from "../../utils/gridCrop";
import { getDimsFromDataUri, cropDataUri, whitePreviewFromImageUrl } from "../../utils/imageNode";

const ANALYSIS_FIRST_MODE =
    String((import.meta as any)?.env?.VITE_ANALYSIS_FIRST_MODE ?? "true").toLowerCase() !== "false";
const SAAS_FAST_MODE =
    String((import.meta as any)?.env?.VITE_SAAS_FAST_MODE ?? "false").toLowerCase() === "true";
const FAST_SENSING_MAX_ASSETS = Math.max(
    2,
    Number((import.meta as any)?.env?.VITE_FAST_SENSING_MAX_ASSETS ?? 8)
);
const DETAIL_CANDIDATE_LIMIT = Math.max(
    1,
    Number((import.meta as any)?.env?.VITE_DETAIL_CANDIDATE_LIMIT ?? 4)
);

/**
 * Step 2: SENSING (Node-safe, sharp 기반)
 *
 * 목표:
 * - 콜라주면 자동 분해(grid crop)
 * - QuickTag로 손/사람/제품주도 + productBBox/handBBox 확보
 * - 정본 후보: hasHand=false AND isProductDominant=true 우선
 * - productBBox 있으면 SAM2 box PRIORITY -> BiRefNet -> SAM2 fallback
 *
 * 중요:
 * - productBBox는 "제품만"(손 제외), 좌표는 "원본 픽셀"
 * - meta.boundingBox를 productBBox로 덮어쓰지 말 것(오염 위험) → 별도 필드로 유지
 * - 모델별 JSON 스키마 절대 섞지 말 것:
 *   - QuickTag 스키마(고정)
 *   - Product analysis 스키마(고정)
 */

// ------------------------- helpers -------------------------

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const toBool = (v: any, d = false): boolean => {
    if (typeof v === "boolean") return v;
    if (typeof v === "string") return ["true", "1", "yes", "y"].includes(v.trim().toLowerCase());
    if (typeof v === "number") return v !== 0;
    return d;
};

const safeJsonParse = (raw: string): any => {
    const text = (raw || "").trim();
    const noFence = text.replace(/```json/gi, "").replace(/```/g, "").trim();
    try {
        return JSON.parse(noFence);
    } catch { }
    const first = noFence.indexOf("{");
    const last = noFence.lastIndexOf("}");
    if (first >= 0 && last > first) return JSON.parse(noFence.slice(first, last + 1));
    throw new Error("SENSING_JSON_PARSE_FAILED");
};


type BBox = { x: number; y: number; w: number; h: number } | null;

const normalizeBBox = (b: any, W: number, H: number): { x: number; y: number; w: number; h: number } | null => {
    if (!b) return null;
    const x = clamp(Number(b.x ?? 0), 0, W);
    const y = clamp(Number(b.y ?? 0), 0, H);
    const w = clamp(Number(b.w ?? 0), 0, W - x);
    const h = clamp(Number(b.h ?? 0), 0, H - y);
    if (w <= 1 || h <= 1) return null;
    return { x, y, w, h };
};

const area = (b: { x: number; y: number; w: number; h: number }) => b.w * b.h;

// productBBox 보정 (SAM2 box_prompt에 쓸만한 형태로)
const sanitizeProductBBox = (
    b: { x: number; y: number; w: number; h: number } | null,
    W: number,
    H: number
): { x: number; y: number; w: number; h: number } | null => {
    if (!b) return null;

    const imgArea = W * H;
    const minSide = Math.max(48, Math.round(Math.min(W, H) * 0.08)); // 최소 한 변
    const minArea = imgArea * 0.015; // 이미지 대비 최소 면적(1.5%)

    // center
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;

    // 1) 너무 얇거나 작은 박스면 확장
    let w = b.w;
    let h = b.h;

    const tooThin = Math.min(w, h) < minSide;
    const tooSmall = area(b) < minArea;

    if (tooThin || tooSmall) {
        w = Math.max(w, minSide);
        h = Math.max(h, minSide);

        if (w * h < minArea) {
            const scale = Math.sqrt(minArea / Math.max(1, w * h));
            w = Math.round(w * scale);
            h = Math.round(h * scale);
        }
    }

    // 2) 패딩(제품 경계 보존)
    const pad = Math.max(12, Math.round(Math.max(w, h) * 0.08));
    w = w + pad * 2;
    h = h + pad * 2;

    // 3) 좌표 복원 + 클램프
    const x = clamp(Math.round(cx - w / 2), 0, W - 1);
    const y = clamp(Math.round(cy - h / 2), 0, H - 1);
    const ww = clamp(Math.round(w), 1, W - x);
    const hh = clamp(Math.round(h), 1, H - y);

    if (ww < 2 || hh < 2) return null;
    return { x, y, w: ww, h: hh };
};

const intersects = (
    a: { x: number; y: number; w: number; h: number },
    b: { x: number; y: number; w: number; h: number }
) => {
    const ax2 = a.x + a.w,
        ay2 = a.y + a.h;
    const bx2 = b.x + b.w,
        by2 = b.y + b.h;
    return !(ax2 <= b.x || bx2 <= a.x || ay2 <= b.y || by2 <= a.y);
};

const intersectRect = (
    a: { x: number; y: number; w: number; h: number },
    b: { x: number; y: number; w: number; h: number }
): { x: number; y: number; w: number; h: number } | null => {
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w);
    const y2 = Math.min(a.y + a.h, b.y + b.h);
    const w = x2 - x1;
    const h = y2 - y1;
    if (w <= 1 || h <= 1) return null;
    return { x: x1, y: y1, w, h };
};

const translateToCrop = (
    box: { x: number; y: number; w: number; h: number },
    crop: { x: number; y: number; w: number; h: number }
) => {
    const nx = clamp(box.x - crop.x, 0, crop.w);
    const ny = clamp(box.y - crop.y, 0, crop.h);
    const maxW = Math.max(0, crop.w - nx);
    const maxH = Math.max(0, crop.h - ny);
    const nw = clamp(box.w, 0, maxW);
    const nh = clamp(box.h, 0, maxH);
    return { x: nx, y: ny, w: nw, h: nh };
};

/**
 * productBBox 내부에서 handBBox와 겹치지 않는 가장 큰 사각형 선택
 * - 후보 4개: left/right/above/below
 */
const computeSafeCropRect = (
    productBBox: { x: number; y: number; w: number; h: number },
    handBBox: { x: number; y: number; w: number; h: number } | null
): { x: number; y: number; w: number; h: number } => {
    if (!handBBox) return productBBox;
    if (!intersects(productBBox, handBBox)) return productBBox;

    const p = productBBox;
    const h = handBBox;

    const candidates = [
        { x: p.x, y: p.y, w: Math.max(0, h.x - p.x), h: p.h }, // left
        { x: h.x + h.w, y: p.y, w: Math.max(0, p.x + p.w - (h.x + h.w)), h: p.h }, // right
        { x: p.x, y: p.y, w: p.w, h: Math.max(0, h.y - p.y) }, // above
        { x: p.x, y: h.y + h.h, w: p.w, h: Math.max(0, p.y + p.h - (h.y + h.h)) }, // below
    ].filter((r) => r.w >= 40 && r.h >= 40);

    if (candidates.length === 0) return p;
    candidates.sort((a, b) => b.w * b.h - a.w * a.h);
    return candidates[0];
};

// ------------------------- QuickTag (Gemini) -------------------------

interface QuickTags {
    hasHand: boolean;
    hasPerson: boolean;
    isProductDominant: boolean;
    hasTextOverlay: boolean;
    hasChinese: boolean;
    textDensity: number; // 0..1
    productBBox: BBox; // 제품만(손 제외)
    handBBox: BBox; // 손만
    confidence: number;
}

const QUICKTAG_SCHEMA = `{
  "hasHand": true/false,
  "hasPerson": true/false,
  "isProductDominant": true/false,
  "hasTextOverlay": true/false,
  "hasChinese": true/false,
  "textDensity": 0.0-1.0,
  "productBBox": {"x":0,"y":0,"w":100,"h":100} or null,
  "handBBox": {"x":0,"y":0,"w":100,"h":100} or null,
  "confidence": 0.0-1.0
}`;

const normalizeQuickTags = (parsed: any, dims: { width: number; height: number }): QuickTags => {
    const rawProductBBox = normalizeBBox(parsed?.productBBox, dims.width, dims.height);
    const productBBox = sanitizeProductBBox(rawProductBBox, dims.width, dims.height);
    const handBBox = normalizeBBox(parsed?.handBBox, dims.width, dims.height);

    return {
        hasHand: toBool(parsed?.hasHand, false),
        hasPerson: toBool(parsed?.hasPerson, false),
        // 실패시 제품 버리는 게 최악(q1)이라 기본값 true
        isProductDominant: parsed?.isProductDominant === undefined ? true : toBool(parsed?.isProductDominant, true),
        hasTextOverlay: toBool(parsed?.hasTextOverlay, false),
        hasChinese: toBool(parsed?.hasChinese, false),
        textDensity: clamp(Number(parsed?.textDensity ?? 0), 0, 1),
        productBBox,
        handBBox,
        confidence: clamp(Number(parsed?.confidence ?? 0.5), 0, 1),
    };
};

const runQuickTagging = async (dataUri: string, dims: { width: number; height: number }): Promise<QuickTags> => {
    const fallback: QuickTags = {
        hasHand: false,
        hasPerson: false,
        isProductDominant: true,
        hasTextOverlay: false,
        hasChinese: false,
        textDensity: 0,
        productBBox: null,
        handBBox: null,
        confidence: 0.3,
    };

    try {
        const { genAI } = getGeminiClient();
        const model = (genAI as any).getGenerativeModel({
            model: geminiModels.FALLBACK_1, // gemini-3-flash-preview
            generationConfig: { responseMimeType: "application/json", temperature: 0 },
        });

        const promptSoft = `
Return ONLY valid JSON with this exact schema:
${QUICKTAG_SCHEMA}

Hard rules:
- 손(hand)/사람(person)은 제품(product)이 아니다.
- productBBox는 "제품만 포함" (손 포함 금지)
- handBBox는 "손만 포함" (제품 포함 금지)
- 좌표는 "원본 이미지 픽셀 기준"
- isProductDominant=true: 제품이 주 피사체
- hasTextOverlay=true: 제품 외 대형 텍스트/배너/인포그래픽 비중이 큼
- hasChinese=true: 중국어 문자가 명확히 보임
- textDensity: 텍스트 점유율 추정(0~1)
- 불확실하면 null/false로 두고 confidence를 낮춰라.

- mannequin / dummy head / doll head / wig stand / training head(연습용 두상)은 "person"이 아니다: hasPerson=false.
- hasPerson=true는 실제 인간(실제 사람)만 해당.
- 사람처럼 보여도 "상품/소품"이면 isProductDominant=true로 두고 productBBox를 반드시 찍어라.
- 제품이 존재하면 productBBox는 null 금지(근사 bbox라도 출력하고 confidence로 불확실성 표현).
    `.trim();

        const promptHard = `
Return ONLY valid JSON with this exact schema:
${QUICKTAG_SCHEMA}

MUST RULES:
- 제품이 존재하면 productBBox는 절대 null이면 안 된다. 근사 bbox라도 반드시 출력.
- 만약 확신이 낮으면 confidence를 낮춰라(0.1~0.6). bbox는 유지.
- 손/사람 제외보다 "제품 포함"이 더 중요하다.
- 텍스트/중국어 배너가 크면 hasTextOverlay/hasChinese를 true로 명확히 표기.
    `.trim();

        const base64 = dataUri.split(",")[1];
        const mimeType = dataUri.split(";")[0].split(":")[1] || "image/jpeg";

        // 1차 시도 (Soft)
        let result = await model.generateContent([promptSoft, { inlineData: { data: base64, mimeType } }]);
        let parsed = safeJsonParse(result.response.text());
        let qt = normalizeQuickTags(parsed, dims);

        // ✅ bbox가 null이고, "위험한 케이스(손/사람 있거나 제품이 지배적이지 않음)"일 때만 1회 재시도 (속도 최적화)
        if (!qt.productBBox && (qt.hasHand || qt.hasPerson || !qt.isProductDominant)) {
            try {
                console.log("[QuickTag] critical failure (null bbox & risky) -> retrying with HARD PROMPT");
                result = await model.generateContent([promptHard, { inlineData: { data: base64, mimeType } }]);
                parsed = safeJsonParse(result.response.text());
                qt = normalizeQuickTags(parsed, dims);
            } catch (e) {
                console.warn("[QuickTag] hard retry failed", e);
            }
        }

        return qt;
    } catch (e) {
        console.warn("[QuickTag] failed -> fallback", e);
        return fallback;
    }
};

// ------------------------- extraction -------------------------

// import sharp from "sharp"; // ❌ Removed top-level import for browser safety

// ------------------------- Helpers for Hand Punch-out -------------------------

type Box = { x: number; y: number; w: number; h: number };

type CleanCutOpts = {
    box?: Box;       // product bbox
    handBox?: Box;   // hand bbox for removal
};

async function fetchAsBuffer(url: string): Promise<Buffer> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch failed: ${res.status} ${url}`);
    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
}

function toBase64Png(buf: Buffer) {
    return `data:image/png;base64,${buf.toString("base64")}`;
}

async function fetchAsBlob(url: string): Promise<Blob> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch failed: ${res.status} ${url}`);
    return await res.blob();
}

async function blobToBitmap(blob: Blob): Promise<ImageBitmap> {
    return await createImageBitmap(blob);
}

async function blobToDataUrl(blob: Blob): Promise<string> {
    return await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result));
        fr.onerror = reject;
        fr.readAsDataURL(blob);
    });
}

async function punchOutHandFromCutoutBrowser(
    cutoutUrl: string,
    handMaskUrl: string
): Promise<string> {
    const [cutBlob, handBlob] = await Promise.all([
        fetchAsBlob(cutoutUrl),
        fetchAsBlob(handMaskUrl),
    ]);

    const cutImg = await blobToBitmap(cutBlob);
    const handImg = await blobToBitmap(handBlob);

    const canvas = document.createElement("canvas");
    canvas.width = cutImg.width;
    canvas.height = cutImg.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d ctx");

    // 1) 제품 cutout draw
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(cutImg, 0, 0);

    // 2) 손 마스크를 destination-out 으로 펀칭 (살짝 blur)
    ctx.globalCompositeOperation = "destination-out";
    ctx.filter = "blur(3px)";
    ctx.drawImage(handImg, 0, 0);
    ctx.filter = "none";

    const outBlob: Blob = await new Promise((resolve) =>
        canvas.toBlob((b) => resolve(b!), "image/png")
    );

    const dataUrl = await blobToDataUrl(outBlob);
    return await uploadDataUriToGcs(dataUrl);
}

// ------------------------- extraction -------------------------

/**
 * cutout(PNG with alpha)에서 handMask(PNG with alpha)의 alpha 영역을 dest-out으로 제거
 * - Browser: Canvas API 사용
 * - Node: sharp 동적 로드 (Vite 번들링 방지 위함)
 */
async function punchOutHandFromCutout(
    cutoutUrl: string,
    handMaskUrl: string
): Promise<string> {
    const isBrowser = typeof window !== "undefined";

    if (isBrowser) {
        return await punchOutHandFromCutoutBrowser(cutoutUrl, handMaskUrl);
    }

    // ✅ Node-only (GST 등): sharp는 여기서만 동적 로드
    // Vite Static Analysis 완전 회피: new Function 사용
    let sharp;
    try {
        const requireFunc = new Function('return import("sharp")');
        const sharpMod = await requireFunc();
        sharp = sharpMod.default;
    } catch (e) {
        console.error("Failed to load sharp in Node environment", e);
        throw e;
    }

    const [cutBuf, handBuf] = await Promise.all([
        fetchAsBuffer(cutoutUrl),
        fetchAsBuffer(handMaskUrl),
    ]);

    const cutMeta = await sharp(cutBuf).metadata();
    const W = cutMeta.width ?? 0;
    const H = cutMeta.height ?? 0;
    if (!W || !H) throw new Error("invalid cutout metadata");

    // hand alpha → 살짝 확장
    const handAlpha = await sharp(handBuf)
        .ensureAlpha()
        .extractChannel("alpha")
        .blur(3)
        .threshold(10)
        .png()
        .toBuffer();

    // overlay: RGB black + alpha=handAlpha
    const blackRgb = await sharp({
        create: { width: W, height: H, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
        .png()
        .toBuffer();

    const handOverlay = await sharp(blackRgb)
        .ensureAlpha()
        .joinChannel(handAlpha)
        .png()
        .toBuffer();

    const punched = await sharp(cutBuf)
        .ensureAlpha()
        .composite([{ input: handOverlay, blend: "dest-out" }])
        .png()
        .toBuffer();

    // upload result
    const uploadedUrl = await uploadDataUriToGcs(toBase64Png(punched));
    return uploadedUrl;
}

// ------------------------- extraction -------------------------

/**
 * runCleanCut
 * - box 있으면 SAM2 box PRIORITY
 * - 그 다음 BiRefNet
 * - 마지막 SAM2 fallback
 * - handBox 있으면 결과에서 손 펀칭(제거)
 */
const runCleanCut = async (
    inputDataUriOrUrl: string,
    opts?: CleanCutOpts
): Promise<string | null> => {
    let url = inputDataUriOrUrl;

    // data: -> URL (FAL Create 422 방지)
    if (url.startsWith("data:")) {
        url = await uploadDataUriToGcs(url);
    }

    // 0) SAM2 PRIORITY (box)
    if (opts?.box && opts.box.w > 0 && opts.box.h > 0) {
        try {
            const x1 = Math.round(opts.box.x);
            const y1 = Math.round(opts.box.y);
            const x2 = Math.round(opts.box.x + opts.box.w);
            const y2 = Math.round(opts.box.y + opts.box.h);

            const sam2Input: any = {
                image_url: url,
                // ✅ fal-ai/sam2/image 스키마: box_prompts
                box_prompts: [{ x_min: x1, y_min: y1, x_max: x2, y_max: y2 }],
                // ✅ 중요한 옵션: 마스크를 실제 이미지에 적용해서(알파 포함) "누끼" 형태로 받기
                apply_mask: true,
                output_format: "png",
            };

            console.log(`[Extraction] SAM2(PRIORITY) box: ${x1}, ${y1}, ${x2}, ${y2}`);
            const res: any = await subscribeFal(FAL_MODELS.SAM, sam2Input);
            const cut = pickFalImageUrl(res);
            if (cut) {
                // ✅ 손 제거(있으면) - Priority에서도 적용
                if (opts?.handBox && opts.handBox.w > 0 && opts.handBox.h > 0) {
                    try {
                        console.log("[HandPunch] enabled:", !!opts?.handBox, "handBox=", opts?.handBox);
                        console.log("[HandPunch] before cutoutUrl=", cut);

                        const hx1 = Math.round(opts.handBox.x);
                        const hy1 = Math.round(opts.handBox.y);
                        const hx2 = Math.round(opts.handBox.x + opts.handBox.w);
                        const hy2 = Math.round(opts.handBox.y + opts.handBox.h);

                        console.log(`[Extraction] SAM2(HAND) box: ${hx1}, ${hy1}, ${hx2}, ${hy2}`);

                        const handMaskInput: any = {
                            image_url: url,
                            box_prompts: [{ x_min: hx1, y_min: hy1, x_max: hx2, y_max: hy2 }],
                            apply_mask: true,
                            output_format: "png",
                        };

                        const handRes: any = await subscribeFal(FAL_MODELS.SAM, handMaskInput);
                        const handMaskUrl = pickFalImageUrl(handRes);
                        console.log("[HandPunch] handMaskUrl=", handMaskUrl);

                        if (handMaskUrl) {
                            const punched = await punchOutHandFromCutout(cut, handMaskUrl);
                            console.log("[HandPunch] after cutoutUrl=", punched);
                            return punched;
                        }
                    } catch (e) {
                        console.warn("[Extraction] hand punch-out failed (ignored)", e);
                    }
                }
                return cut;
            }
        } catch (e) {
            console.warn("[Extraction] SAM2(PRIORITY) failed, trying BiRefNet...", e);
        }
    }

    // 1) BiRefNet
    try {
        const res: any = await subscribeFal(FAL_MODELS.BIREFNET_V2, { image_url: url });
        const cut = pickFalImageUrl(res);
        if (cut) return cut;
    } catch (e) {
        console.warn("[Extraction] BiRefNet failed.", e);
    }

    // 2) SAM2 fallback
    try {
        const res: any = await subscribeFal(FAL_MODELS.SAM, { image_url: url, apply_mask: true, output_format: "png" });
        const cut = pickFalImageUrl(res);
        if (cut) {
            // ✅ 손 제거(있으면) - Fallback에서도 적용
            if (opts?.handBox && opts.handBox.w > 0 && opts.handBox.h > 0) {
                try {
                    const hx1 = Math.round(opts.handBox.x);
                    const hy1 = Math.round(opts.handBox.y);
                    const hx2 = Math.round(opts.handBox.x + opts.handBox.w);
                    const hy2 = Math.round(opts.handBox.y + opts.handBox.h);

                    console.log(`[Extraction] SAM2(HAND) box: ${hx1}, ${hy1}, ${hx2}, ${hy2}`);

                    const handMaskInput: any = {
                        image_url: url,
                        box_prompts: [{ x_min: hx1, y_min: hy1, x_max: hx2, y_max: hy2 }],
                        apply_mask: true,
                        output_format: "png",
                    };

                    const handRes: any = await subscribeFal(FAL_MODELS.SAM, handMaskInput);
                    const handMaskUrl = pickFalImageUrl(handRes);

                    if (handMaskUrl) {
                        return await punchOutHandFromCutout(cut, handMaskUrl);
                    }
                } catch (e) {
                    console.warn("[Extraction] hand punch-out failed (ignored)", e);
                }
            }
            return cut;
        }
    } catch (e) {
        console.warn("[Extraction] SAM2 failed.", e);
    }

    return null;
};

// ------------------------- collage expand -------------------------

const expandCollages = async (assets: NormalizedAsset[]): Promise<NormalizedAssetWithSource[]> => {
    const out: NormalizedAssetWithSource[] = [];

    for (const [sourceIndex, asset] of assets.entries()) {
        let gridType: GridType = "single";
        try {
            gridType = await detectGridType(asset.dataUri);
        } catch (e) {
            console.warn("[Sensing] detectGridType failed -> single", e);
            gridType = "single";
        }

        if (gridType === "single") {
            out.push({ ...asset, sourceIndex }); // ✅ 원본 인덱스 고정
            continue;
        }

        console.log(`[Sensing] Expanding collage: ${asset.file?.name || "image"} -> ${gridType}`);
        const cells = await cropGridImage(asset.dataUri, gridType);

        for (let i = 0; i < cells.length; i++) {
            const dims = await getDimsFromDataUri(cells[i]);
            out.push({
                file: asset.file,
                dataUri: cells[i],
                sourceIndex,              // ✅ 원본 인덱스 고정
                meta: {
                    ...asset.meta,
                    width: dims.width,
                    height: dims.height,
                    fileIndex: out.length,
                    issues: [...(asset.meta.issues || []), `cropped_from_${gridType}_cell_${i}`],
                },
            });
        }
    }

    return out;
};

// ------------------------- local metadata -------------------------

const buildLocalMetadata = async (
    asset: NormalizedAsset,
    index: number,
    dims: { width: number; height: number },
    sourceFileIndex?: number
): Promise<AssetMetadata> => {
    const minDim = Math.min(dims.width, dims.height);
    const maxDim = Math.max(dims.width, dims.height);
    const aspect = maxDim / (minDim || 1);

    let qualityScore = 60;
    if (minDim >= 1000) qualityScore += 20;
    if (aspect > 2.5) qualityScore -= 10;

    return {
        id: `asset_${index}`,
        fileIndex: index,
        sourceFileIndex: typeof sourceFileIndex === "number" ? sourceFileIndex : index,
        boundingBox: { x: 0, y: 0, w: dims.width, h: dims.height },
        qualityScore,
        viewType: "front",
        issues: {} as any,
        scaleHint: "unknown",
        overlayTextFacts: {
            source: "SENSING",
            confidence: 0.25,
            rawText: "",
            translatedTextKo: "",
            detectedText: "",
            normalizedFactsKo: [],
            numbers: []
        },
        hasHand: false,
        hasPerson: false,
        isProductDominant: true,
    };
};

// ------------------------- main -------------------------

export const analyzeSensing = async (
    assets: NormalizedAsset[],
    productName: string,
    onProgress?: (completed: number, total: number) => void
): Promise<{ assets: AssetMetadata[]; unifiedProfile: any }> => {
    // 0) collage expand
    let expandedAssets: NormalizedAssetWithSource[] = assets as NormalizedAssetWithSource[];
    try {
        const expanded = await expandCollages(assets);
        if (expanded.length > assets.length) {
            console.log(`[Sensing] Collage expanded: ${assets.length} -> ${expanded.length}`);
            expandedAssets = expanded;
        }
    } catch (e) {
        console.warn("[Sensing] collage expand skipped", e);
    }
    if (SAAS_FAST_MODE && expandedAssets.length > FAST_SENSING_MAX_ASSETS) {
        console.log(
            `[Sensing][FAST] limiting expanded assets: ${expandedAssets.length} -> ${FAST_SENSING_MAX_ASSETS}`
        );
        expandedAssets = expandedAssets.slice(0, FAST_SENSING_MAX_ASSETS);
    }

    // 1) local meta + dims
    const metaList: AssetMetadataWithSensing[] = [];
    const dimsList: { width: number; height: number }[] = [];

    for (const [i, a] of expandedAssets.entries()) {
        const dims = await getDimsFromDataUri(a.dataUri);
        dimsList.push(dims);
        metaList.push(await buildLocalMetadata(a, i, dims, a.sourceIndex) as AssetMetadataWithSensing);
        onProgress?.(i, expandedAssets.length * 2);
    }

    // 2) quick tag
    console.log(`[Sensing] Running quick tag analysis for ${metaList.length} images...`);
    const tagsList: QuickTags[] = new Array(metaList.length);
    const concurrency = SAAS_FAST_MODE ? 8 : 6;

    for (let start = 0; start < metaList.length; start += concurrency) {
        const batch = [];
        for (let i = start; i < Math.min(metaList.length, start + concurrency); i++) {
            batch.push(
                runQuickTagging(expandedAssets[i].dataUri, dimsList[i]).then((t) => {
                    tagsList[i] = t;
                })
            );
        }
        await Promise.all(batch);
        console.log(`[Sensing] quickTag batch done: ${Math.min(metaList.length, start + concurrency)}/${metaList.length}`);
    }

    for (let i = 0; i < metaList.length; i++) {
        const t = tagsList[i];
        metaList[i].hasHand = t.hasHand;
        metaList[i].hasPerson = t.hasPerson;
        metaList[i].isProductDominant = t.isProductDominant;
        metaList[i].overlayTextFacts = {
            ...(metaList[i].overlayTextFacts || {}),
            hasLargeOverlay: t.hasTextOverlay || t.textDensity >= 0.18,
            hasChinese: t.hasChinese,
            hasNonKoreanText: t.hasChinese || t.textDensity >= 0.08,
            confidence: Math.max(metaList[i].overlayTextFacts?.confidence || 0, t.confidence || 0),
        };
        metaList[i].issues = {
            ...(metaList[i].issues || {}),
            hasChineseText: !!t.hasChinese,
        } as any;

        // ❌ boundingBox 덮어쓰기 금지
        // metaList[i].boundingBox = t.productBBox

        // ✅ 별도 필드
        metaList[i].productBBox = t.productBBox;
        metaList[i].handBBox = t.handBBox;
        metaList[i].quickTagConfidence = t.confidence;

        if (t.hasHand) console.log(`[Sensing] Asset ${i}: hasHand=true (master 후보에서 제외)`);
    }

    // 3) master 후보 선택: 손 없는 + 제품 주도 우선
    const strict = metaList.filter(
        (m) =>
            !m.hasHand &&
            m.isProductDominant !== false &&
            !m.overlayTextFacts?.hasLargeOverlay &&
            !m.overlayTextFacts?.hasChinese
    );
    const noHandClean = metaList.filter(
        (m) => !m.hasHand && !m.overlayTextFacts?.hasLargeOverlay && !m.overlayTextFacts?.hasChinese
    );
    const noHand = metaList.filter((m) => !m.hasHand);
    const candidates =
        strict.length >= 2
            ? strict
            : noHandClean.length >= 2
                ? noHandClean
                : noHand.length
                    ? noHand
                    : metaList;

    if (strict.length < metaList.length) {
        console.log(`[Sensing] strict filtered out: ${metaList.length - strict.length} assets`);
    }

    const sorted = [...candidates].sort((a, b) => (b.qualityScore || 0) - (a.qualityScore || 0));
    let topIndices = sorted.slice(0, 2).map((m) => m.fileIndex ?? 0);

    // q1 방지: 최소 2장 채움
    if (topIndices.length < 2) {
        const allSorted = [...metaList].sort((a, b) => (b.qualityScore || 0) - (a.qualityScore || 0));
        for (const m of allSorted) {
            const idx = m.fileIndex ?? 0;
            if (!topIndices.includes(idx)) topIndices.push(idx);
            if (topIndices.length >= 2) break;
        }
    }

    console.log(`[Sensing] Top Assets Selected: ${topIndices.join(", ")}`);

    const processMasterCut = async (
        asset: NormalizedAssetWithSource,
        expandedIndex: number, // renamed from originalIndex to avoid confusion
        viewType: "front" | "side"
    ): Promise<MasterCutWithSource | null> => {
        if (ANALYSIS_FIRST_MODE) {
            const sIdx = asset.sourceIndex ?? expandedIndex;
            const sourceDataUri = assets[sIdx]?.dataUri ?? assets[expandedIndex]?.dataUri ?? asset.dataUri;
            let sourcePreviewUrl = sourceDataUri;
            try {
                sourcePreviewUrl = await uploadDataUriToGcs(sourceDataUri);
            } catch {
                // keep dataUri fallback
            }
            return {
                id: `master-analysis-${expandedIndex}-${Date.now()}`,
                url: sourcePreviewUrl,
                previewUrl: sourcePreviewUrl,
                sourcePreviewUrl,
                originalIndex: sIdx,
                viewType,
                score: 0,
            };
        }

        const bbox = tagsList[expandedIndex]?.productBBox || null;
        // ✅ 손 제거를 위해 handBox 전달
        const handBox = tagsList[expandedIndex]?.handBBox || undefined;

        const cutoutUrl = await runCleanCut(asset.dataUri, {
            box: bbox ? bbox : undefined,
            handBox: handBox ? handBox : undefined
        });

        if (!cutoutUrl) return null;

        try {
            // Node preview: cutoutUrl -> white JPG dataUri -> fal upload
            const previewBase64 = await whitePreviewFromImageUrl(cutoutUrl, 800);
            const previewUrl = await uploadDataUriToGcs(previewBase64);

            // ✅ 진짜 원본(크롭 전) 찾기
            const sIdx = asset.sourceIndex ?? expandedIndex;
            const sourceDataUri = assets[sIdx]?.dataUri ?? assets[expandedIndex]?.dataUri;
            const sourcePreviewUrl = await uploadDataUriToGcs(sourceDataUri);

            const cut: MasterCutWithSource = {
                id: `master-${expandedIndex}-${Date.now()}`,
                url: cutoutUrl,
                previewUrl,
                sourcePreviewUrl,
                originalIndex: sIdx,
                viewType,
                score: 0,
            };
            return cut;
        } catch (e) {
            console.warn("[Master] preview upload failed", e);
            // preview 실패는 치명 아님: url은 유지
            const cut: MasterCutWithSource = {
                id: `master-${expandedIndex}-${Date.now()}`,
                url: cutoutUrl,
                previewUrl: cutoutUrl,
                sourcePreviewUrl: asset.dataUri, // ✅ Fallback
                originalIndex: asset.sourceIndex ?? expandedIndex,
                viewType,
                score: 0,
            };
            return cut;
        }
    };

    // 4) masterCuts 2장
    const cutResults = await Promise.all(
        topIndices.slice(0, 2).map(async (idx, i) => {
            const viewType = i === 0 ? "front" : "side";
            const res = await processMasterCut(expandedAssets[idx], idx, viewType);
            if (res) res.score = metaList[idx]?.qualityScore || 0;
            return res;
        })
    );
    const masterCuts: MasterCut[] = cutResults.filter(Boolean) as MasterCut[];

    // 5) 디테일 컷: productBBox 있으면 손 있어도 safe-crop + box 우선
    const detailCuts: { sourceIndex: number; cutoutUrl: string; previewUrl: string }[] = [];
    const baseDetailCandidates = metaList
        .map((m, i) => ({ m, i }))
        .filter(({ i }) => !!tagsList[i]?.productBBox)
        .sort((a, b) => (b.m.qualityScore || 0) - (a.m.qualityScore || 0));
    const detailLimit = ANALYSIS_FIRST_MODE
        ? Math.min(SAAS_FAST_MODE ? 1 : 2, DETAIL_CANDIDATE_LIMIT)
        : SAAS_FAST_MODE
            ? Math.min(2, DETAIL_CANDIDATE_LIMIT)
            : DETAIL_CANDIDATE_LIMIT;
    const filteredDetailCandidates = baseDetailCandidates.filter(({ m, i }) => {
        if (!ANALYSIS_FIRST_MODE) return true;
        const t = tagsList[i];
        const textHeavy =
            !!t?.hasChinese ||
            !!t?.hasTextOverlay ||
            (t?.textDensity || 0) >= 0.22 ||
            !!m.overlayTextFacts?.hasChinese ||
            !!m.overlayTextFacts?.hasLargeOverlay;
        return !textHeavy;
    });
    const detailCandidatesIdx = (
        filteredDetailCandidates.length > 0 ? filteredDetailCandidates : baseDetailCandidates
    )
        .slice(0, detailLimit)
        .map(({ i }) => i);

    if (ANALYSIS_FIRST_MODE) {
        console.log(`[Sensing] ANALYSIS_FIRST_MODE: light detail extraction enabled (${detailCandidatesIdx.length} candidates)`);
    }

    for (const idx of detailCandidatesIdx) {
        const t = tagsList[idx];
        if (!t?.productBBox) continue;

        const p = t.productBBox; // 원본 좌표계 productBBox
        const h = t.handBBox;

        let inputDataUri = expandedAssets[idx].dataUri;
        let boxForSeg = p;
        let handBoxForSeg = h; // ✅ 원본 좌표계 handBox

        if (t.hasHand && h) {
            const safeRect = computeSafeCropRect(p, h); // 원본 좌표계 crop
            try {
                inputDataUri = await cropDataUri(inputDataUri, safeRect);

                // ✅ crop 후 bbox는 crop 좌표계로 변환
                const pInSafe = intersectRect(p, safeRect) ?? safeRect;
                boxForSeg = translateToCrop(pInSafe, safeRect);
                handBoxForSeg = translateToCrop(h, safeRect); // ✅ handBox도 변환 (중요)

                console.log(`[Detail] Safe-crop applied idx=${idx} -> translated box`);
            } catch (e) {
                console.warn("[Detail] safe-crop failed, using original", e);
                inputDataUri = expandedAssets[idx].dataUri;
                boxForSeg = p;
                handBoxForSeg = h;
            }
        }

        // ✅ handBox 전달
        const cutoutUrl = await runCleanCut(inputDataUri, {
            box: boxForSeg,
            handBox: handBoxForSeg ? handBoxForSeg : undefined
        });

        if (!cutoutUrl) continue;

        try {
            const previewBase64 = await whitePreviewFromImageUrl(cutoutUrl, 800);
            const previewUrl = await uploadDataUriToGcs(previewBase64);
            detailCuts.push({
                sourceIndex: expandedAssets[idx].sourceIndex ?? idx,
                cutoutUrl,
                previewUrl
            });
        } catch (e) {
            console.warn("[Detail] preview upload failed", e);
            detailCuts.push({
                sourceIndex: expandedAssets[idx].sourceIndex ?? idx,
                cutoutUrl,
                previewUrl: cutoutUrl
            });
        }
    }

    // 6) 제품 분석(별도 스키마: QuickTag랑 섞지 말 것)
    const analysisImages = topIndices.slice(0, 2).map((i) => ({
        inlineData: {
            data: expandedAssets[i].dataUri.split(",")[1],
            mimeType: expandedAssets[i].meta?.format || "image/jpeg",
        },
    }));

    let unifiedProfile: any = {
        consolidatedDescription: productName,
        bestShapeAssetIndex: masterCuts[0]?.originalIndex ?? (topIndices[0] ?? 0),
        masterCuts,
        detailCuts,
        primeAssetIndices: topIndices.slice(0, 2),
    };

    try {
        const ANALYSIS_SCHEMA = `{
  "productName": "Refined Name",
  "category": "Category",
  "productDescription": "1-line compelling visual description for a catalog.",
  "features": ["Feature 1", "Feature 2"],
  "designStrategy": "Visual concept suggestion",
  "targetAudience": "Target customer",
  "textureHint": "Material description",
  "lightingHint": "Lighting description",
  "layoutType": "single | grid_1x2 | grid_2x1 | grid_2x2 | grid_3x2 | grid_2x3 | info_panel",
  "gridCells": 1
}`;

        const prompt = `
너는 전문 제품 포토그래퍼이자 마케터야.
아래 제품 이미지를 분석해.

제품명(참고): "${productName}"

중요:
- 출력 언어는 무조건 한국어(ko-KR).
- 영어 문장/영어 키워드는 쓰지 마. (브랜드/고유명사만 예외)
- JSON "키"는 스키마 그대로 유지하고, "값"만 한국어로 작성.

Return ONLY valid JSON with this exact schema:
${ANALYSIS_SCHEMA}
`.trim();

        const result = await requestGeminiWithFallback(
            async (modelId) => {
                const { genAI } = getGeminiClient();
                const model = (genAI as any).getGenerativeModel({
                    model: modelId,
                    generationConfig: { responseMimeType: "application/json" },
                });
                return model.generateContent([prompt, ...analysisImages]);
            },
            "Sensing: Gemini 3.0"
        );

        const parsed = safeJsonParse(result.response.text());
        unifiedProfile = { ...unifiedProfile, ...parsed };
        metaList.forEach((m) => ((m as any).description = parsed.productDescription));
    } catch (e) {
        console.error("[Sensing] Gemini analysis failed", e);
        unifiedProfile.consolidatedDescription = "Analysis Failed";
    }

    return { assets: metaList, unifiedProfile };
};
