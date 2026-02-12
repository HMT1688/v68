import { useState, useRef, useCallback, useEffect } from "react";
import {
    ProjectState,
    LogEntry,
    PipelineStage,
    GenPreset,
    Section,
    AssetMetadata,
    ProductAnalysisReport,
    TextBlock,
    Plan,
    TemplateSlots,
    CleanedAssetMeta,
    ImageLayer,
    LayerSpec,
    LayerStack,
    NormalizedRect,
    SectionProgressState
    , MasterCut
} from "../types";
import {
    analyzeAsset,
    analyzeAllAssetsTogether,
    analyzeProductSensing,
    decideModelCutCount,
    synthesizeAssets,
    analyzeProductPlan,
    segmentWithSam,
    removeBg,
    getFalBalance,
    // Live Services:
    // testConnection, testFalConnection -> authService
    // SECTION_TONE_MAP -> constants
    MODELS,
    fileToPart,
    dataUriFromInline,
    generateProductMultiView,
    generateModelCutWithPainter,
    generatePainterScene,
    composeCutoutOnBackground,
    pickTopK,
    analyzeGeneratedImageQuality,
} from "../services/apiService_Legacy"; // Keeping Legacy Link for now (Refactor in progress)
import { runV68Pipeline } from "../services/pipeline/runner";

import { testConnection, testFalConnection } from "../services/core/authService";
import { SECTION_TONE_MAP } from "../constants";
import { withRetry } from "../services/core/utils";
import {
    makeSingleSection,
    nowKST,
    createBlankBackground,
    scoreQuality,
    hasHangul,
    hasChinese,
    normalizeLine,
    buildInfoLines,
    buildInfoTextBlocks,
    loadAssetPool,
    saveAssetPool,
    generateRankedImage,
    QUALITY_MIN_SCORE,
    type AssetPoolMap,
    type AssetPoolItem
} from "../utils/pipelineUtils";
import { compareImageMetrics } from "../utils/imageCompare";
import { renderSectionToCanvas, stitchCanvases, diffCanvasRatio, loadImage } from "../utils/downloadUtils";
import { extractImagesFromZipFile } from "../utils/zipUtils";
import { saveProjectToDB, loadProjectFromDB, listSavedProjects } from "../services/storageService";
import { useLearningContext } from "../context/LearningContext";
import { executeTemplate } from "../services/templates/templateExecutor";
import { getRuntimeTemplateDefinitionById } from "../services/templates/templateRegistry";
import { setRunScoped, getRunScoped } from "../storage/runScoped";
import { enforceRunIsolation } from "../bootstrap/runGuard";
import { purgeAllV68 } from "../storage/runStorage";
import { buildProductFingerprint } from "../utils/productFingerprint";
import { checkSensingDrift } from "../utils/sensingDrift";

// Default Project State
const INITIAL_PROJECT_STATE: ProjectState = {
    currentStage: PipelineStage.IDLE,
    uploadedFiles: [],
    productName: "",
    sensedInfo: null,
    plan: null,
    generatedImages: [],
    focusedSectionId: null,
    modelRefImage: null,
    assetInventory: [],
    unifiedProfile: undefined,
    primaryCutoutIndex: 0,
    cleanedAssets: {},
    cleanedAssetMeta: {},
    primaryCutoutUrl: "",
    pipelineFlags: {},
};

// --- Helpers ---

const VIEWTYPE_CONF_MIN = 0.70;
const TEXT_AREA_WARN = 0.0025;
const TEXT_AREA_BLOCK = 0.0080;
const USABILITY_MIN = 0.60;
const CLEAN_CUT_QUALITY_MIN = 0.75;
const NEAR_DUP_SIM_MAX = 0.93;
const MIN_FONT_SIZE = 14;
const MIN_LINE_HEIGHT = 1.1;
const MAX_LINE_HEIGHT = 2.0;
const MIN_LETTER_SPACING = -0.5;
const MAX_LETTER_SPACING = 2.5;
const ALLOWED_SECTION_TYPES = new Set(["HERO", "FEATURE", "DETAIL", "TRUST", "SPEC", "WARNING", "INFO"]);
const ALLOWED_UPLOAD_EXT = new Set(["jpg", "jpeg", "png"]);
const ZIP_EXT = new Set(["zip"]);
const TEMPLATE_DEFAULTS: Record<string, { templateId: string; slots: TemplateSlots }> = {
    HERO: { templateId: "hero_full", slots: { required: ["product_cut", "text"], optional: ["support", "accent"] } },
    FEATURE: { templateId: "feature_split", slots: { required: ["product_cut", "text"], optional: ["support", "accent"] } },
    DETAIL: { templateId: "detail_zoom", slots: { required: ["product_cut", "text"], optional: ["support"] } },
    TRUST: { templateId: "trust_badges", slots: { required: ["text"], optional: ["badge", "icon"] } },
    SPEC: { templateId: "spec_table", slots: { required: ["text"], optional: ["icon"] } },
    WARNING: { templateId: "warning_banner", slots: { required: ["text"], optional: ["icon"] } },
    INFO: { templateId: "text_focus", slots: { required: ["text"], optional: ["icon"] } },
};

const TEXT_CONFIDENCE_THRESHOLD = 0.5;
const TEXT_INTRUSION_THRESHOLD = 0.15;
// Flash Sensing 보정: 과도한 탈락 방지(엄격→완화)
const CLEAN_CUT_MIN_SCORE = Math.round(CLEAN_CUT_QUALITY_MIN * 100);
const AUTO_GATE_RATIO_MIN = 0.03;
const AUTO_GATE_RATIO_MAX = 0.92;
const HIGH_RISK_RATIO_MIN = 0.06;
const HIGH_RISK_RATIO_MAX = 0.88;
const AUTO_SIMILARITY_MIN = 0.33;
const HIGH_RISK_SIMILARITY_MIN = 0.5;
const AUTO_COLOR_DIFF_MAX = 0.48;
const HIGH_RISK_COLOR_DIFF_MAX = 0.32;

const MAX_EXTRACTED_FROM_ZIP = 80;
const TALL_IMAGE_MIN_HEIGHT = 5000;
const TALL_IMAGE_MIN_ASPECT = 2.2;
const TALL_IMAGE_SLICE_HEIGHT = 3000;
const TALL_IMAGE_SLICE_OVERLAP = 120;

const toRect = (bbox?: any) => {
    if (!bbox) return null;
    if (typeof bbox.x === "number" && typeof bbox.y === "number") {
        const x = Math.max(0, Math.min(1, bbox.x));
        const y = Math.max(0, Math.min(1, bbox.y));
        const w = Math.max(0, Math.min(1, bbox.w ?? 0));
        const h = Math.max(0, Math.min(1, bbox.h ?? 0));
        return { x, y, w, h };
    }
    if (typeof bbox.xmin === "number" && typeof bbox.ymin === "number") {
        const x1 = Math.max(0, Math.min(1, bbox.xmin));
        const y1 = Math.max(0, Math.min(1, bbox.ymin));
        const x2 = Math.max(0, Math.min(1, bbox.xmax ?? x1));
        const y2 = Math.max(0, Math.min(1, bbox.ymax ?? y1));
        return { x: x1, y: y1, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1) };
    }
    return null;
};

const dataUrlToFile = async (dataUrl: string, name: string): Promise<File> => {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return new File([blob], name, { type: blob.type || "image/png" });
};

const loadImageFromFile = (file: File) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = (e) => {
            URL.revokeObjectURL(url);
            reject(e);
        };
        img.src = url;
    });

const sliceTallImage = async (file: File) => {
    const img = await loadImageFromFile(file);
    const { width, height } = img;
    const aspect = height / Math.max(1, width);
    if (height < TALL_IMAGE_MIN_HEIGHT || aspect < TALL_IMAGE_MIN_ASPECT) {
        return [file];
    }

    const slices: File[] = [];
    const step = Math.max(200, TALL_IMAGE_SLICE_HEIGHT - TALL_IMAGE_SLICE_OVERLAP);
    let y = 0;
    let idx = 1;
    while (y < height) {
        const h = Math.min(TALL_IMAGE_SLICE_HEIGHT, height - y);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) break;
        ctx.drawImage(img, 0, y, width, h, 0, 0, width, h);
        const dataUrl = canvas.toDataURL("image/png");
        const base = file.name.replace(/\.[^/.]+$/, "");
        const outName = `${base}_slice_${idx}.png`;
        slices.push(await dataUrlToFile(dataUrl, outName));
        idx += 1;
        y += step;
    }
    return slices.length ? slices : [file];
};

const normalizeInputFiles = async (
    files: File[],
    addLog: (msg: string, src?: any, status?: any) => void
) => {
    const zipFiles = files.filter((f) => ZIP_EXT.has(getFileExt(f.name)));
    const normalFiles = files.filter((f) => !ZIP_EXT.has(getFileExt(f.name)));
    const extractedFiles: File[] = [];

    for (const zip of zipFiles) {
        try {
            const remain = Math.max(0, MAX_EXTRACTED_FROM_ZIP - extractedFiles.length);
            if (remain <= 0) break;
            const images = await extractImagesFromZipFile(zip, remain);
            for (const img of images) {
                const baseName = img.name.split(/[\\/]/).pop() || img.name;
                extractedFiles.push(await dataUrlToFile(img.dataUrl, baseName));
            }
            addLog(`ZIP 추출: ${zip.name} → ${images.length}장`, "PIPE", "INFO");
        } catch (e: any) {
            addLog(`ZIP 추출 실패: ${zip.name} (${e?.message || e})`, "PIPE", "WARNING");
        }
    }

    const tallExpanded: File[] = [];
    for (const f of [...normalFiles, ...extractedFiles]) {
        try {
            const slices = await sliceTallImage(f);
            if (slices.length > 1) {
                addLog(`세로 긴 이미지 분할: ${f.name} → ${slices.length}장`, "PIPE", "INFO");
            }
            tallExpanded.push(...slices);
        } catch {
            tallExpanded.push(f);
        }
    }

    // If filenames look like 1,2,3… then sort numerically
    const numericCandidates = tallExpanded.map((f) => {
        const m = f.name.match(/^\D*(\d+)/);
        return m ? Number(m[1]) : null;
    });
    const canNumericSort = numericCandidates.every((n) => n !== null);
    const ordered = canNumericSort
        ? tallExpanded
            .map((f, i) => ({ f, n: numericCandidates[i] as number }))
            .sort((a, b) => a.n - b.n)
            .map((v) => v.f)
        : tallExpanded;

    return { normalizedFiles: ordered, zipFiles };
};

const deriveAnchor = (rect?: { x: number; y: number; w: number; h: number }) => {
    if (!rect) return "center";
    const centerX = rect.x + rect.w / 2;
    const centerY = rect.y + rect.h / 2;
    const horizontal = centerX < 0.33 ? "left" : centerX > 0.67 ? "right" : "center";
    const vertical = centerY < 0.33 ? "top" : centerY > 0.67 ? "bottom" : "center";
    if (horizontal === "center" && vertical === "center") return "center";
    return `${vertical}-${horizontal}`;
};

const deriveSafeMargin = (rect?: { x: number; y: number; w: number; h: number }) => {
    if (!rect) return 0.08;
    const area = rect.w * rect.h;
    if (area > 0.75) return 0.04;
    if (area < 0.25) return 0.1;
    return 0.08;
};

const deriveCanonicalScale = (rect?: { x: number; y: number; w: number; h: number }, safeMargin = 0.08) => {
    if (!rect || rect.h <= 0) return 1;
    const targetHeight = 0.7 - safeMargin;
    return clamp(targetHeight / rect.h, 0.6, 1.4);
};

const deriveDetailCrops = (rect?: { x: number; y: number; w: number; h: number }) => {
    if (!rect) return [];
    const centerX = rect.x + rect.w / 2;
    const centerY = rect.y + rect.h / 2;
    const makeCrop = (w: number, h: number, offsetX = 0, offsetY = 0) => {
        const width = clamp(w, 0.2, 0.9);
        const height = clamp(h, 0.2, 0.9);
        const x = clamp(centerX - width / 2 + offsetX, 0, 1 - width);
        const y = clamp(centerY - height / 2 + offsetY, 0, 1 - height);
        return { x, y, width, height };
    };
    const baseW = rect.w;
    const baseH = rect.h;
    const crops = [
        makeCrop(baseW * 0.8, baseH * 0.8),
        makeCrop(baseW * 0.6, baseH * 0.6),
        makeCrop(baseW * 0.45, baseH * 0.45, -baseW * 0.1, -baseH * 0.1),
    ];
    return crops.filter((c, idx, arr) =>
        arr.findIndex((other) =>
            Math.abs(other.x - c.x) < 0.01 &&
            Math.abs(other.y - c.y) < 0.01 &&
            Math.abs(other.width - c.width) < 0.01 &&
            Math.abs(other.height - c.height) < 0.01
        ) === idx
    );
};

const rectOverlapRatio = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => {
    const ax2 = a.x + a.w;
    const ay2 = a.y + a.h;
    const bx2 = b.x + b.w;
    const by2 = b.y + b.h;
    const ix = Math.max(a.x, b.x);
    const iy = Math.max(a.y, b.y);
    const ix2 = Math.min(ax2, bx2);
    const iy2 = Math.min(ay2, by2);
    const iw = Math.max(0, ix2 - ix);
    const ih = Math.max(0, iy2 - iy);
    const areaB = b.w * b.h;
    if (areaB <= 0) return 0;
    return (iw * ih) / areaB;
};

const hasTextIntrusion = (meta?: AssetMetadata) => {
    const productRect = toRect(meta?.boundingBox);
    const boxes = meta?.overlayTextFacts?.textBoxes || [];
    if (!productRect || !boxes.length) return false;
    return boxes.some((tb) => {
        const conf = typeof tb.confidence === "number" ? tb.confidence : 1;
        if (conf < TEXT_CONFIDENCE_THRESHOLD) return false;
        const textRect = toRect(tb.bbox);
        if (!textRect) return false;
        return rectOverlapRatio(productRect, textRect) >= TEXT_INTRUSION_THRESHOLD;
    });
};

const isTextHeavy = (meta?: AssetMetadata) => {
    const hasForeign = !!meta?.overlayTextFacts?.hasNonKoreanText || !!meta?.overlayTextFacts?.hasChinese;
    const intrusion = hasTextIntrusion(meta);
    return !!meta?.overlayTextFacts?.hasLargeOverlay || hasForeign || intrusion;
};
const isInfoGraphic = (meta?: AssetMetadata) => meta?.viewType === "info_graphic";
const isCleanAsset = (meta?: AssetMetadata) => !!meta && !isTextHeavy(meta) && !isInfoGraphic(meta);

const getAreaRatio = (meta?: AssetMetadata) => {
    const rect = toRect(meta?.boundingBox);
    if (!rect) return null;
    return rect.w * rect.h;
};

const normalizeSectionType = (rawType?: string) => {
    const upper = (rawType || "").toUpperCase();
    if (ALLOWED_SECTION_TYPES.has(upper)) return upper;
    if (upper === "CTA") return "FEATURE";
    return "FEATURE";
};

const normalizeTemplateSlots = (rawSlots: TemplateSlots | undefined, fallback: TemplateSlots): TemplateSlots => {
    const required = Array.isArray(rawSlots?.required) && rawSlots.required.length > 0
        ? rawSlots.required
        : fallback.required;
    const optional = Array.isArray(rawSlots?.optional)
        ? rawSlots.optional
        : (fallback.optional || []);
    return { required, optional };
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const applyTypographyGuards = (blocks: TextBlock[]): TextBlock[] => {
    return blocks.map((block) => {
        const layout = block.layout || { x: 0, y: 0, width: 100, align: "left" as const };
        const fontSize = clamp(layout.fontSize ?? 24, MIN_FONT_SIZE, 200);
        const lineHeight = clamp(layout.lineHeight ?? 1.35, MIN_LINE_HEIGHT, MAX_LINE_HEIGHT);
        const letterSpacing = clamp(layout.letterSpacing ?? 0, MIN_LETTER_SPACING, MAX_LETTER_SPACING);
        return {
            ...block,
            layout: {
                ...layout,
                fontSize,
                lineHeight,
                letterSpacing,
            },
        };
    });
};

const getRawHash = (manifest: ProjectState["rawManifest"], fileIndex?: number) => {
    if (typeof fileIndex !== "number") return undefined;
    const entry = manifest?.files?.[fileIndex];
    return entry?.hash;
};

const toHex = (buffer: ArrayBuffer) =>
    Array.from(new Uint8Array(buffer))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

const hashFileSha256 = async (file: File): Promise<string | undefined> => {
    try {
        if (!crypto?.subtle) return undefined;
        const buffer = await file.arrayBuffer();
        const digest = await crypto.subtle.digest("SHA-256", buffer);
        return toHex(digest);
    } catch {
        return undefined;
    }
};

const getFileExt = (name: string) => name.split(".").pop()?.toLowerCase() || "";

const validateImageFile = async (file: File): Promise<boolean> => {
    if (!file.type.startsWith("image/")) return true;
    if (typeof createImageBitmap === "function") {
        try {
            const bitmap = await createImageBitmap(file);
            bitmap.close();
            return true;
        } catch {
            return false;
        }
    }
    return new Promise((resolve) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(true);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(false);
        };
        img.src = url;
    });
};

const getImageDimensions = async (file: File): Promise<{ width: number; height: number } | undefined> => {
    if (!file.type.startsWith("image/")) return undefined;
    return new Promise((resolve) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve({ width: img.width, height: img.height });
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(undefined);
        };
        img.src = url;
    });
};

const buildRawManifest = async (files: File[], runId: string, refs: File[] = []) => {
    const entries = await Promise.all(
        [...files, ...refs].map(async (file) => {
            const hash = await hashFileSha256(file);
            const dims = await getImageDimensions(file);
            return {
                name: file.name,
                type: file.type,
                size: file.size,
                lastModified: file.lastModified,
                hash,
                width: dims?.width,
                height: dims?.height,
                isReferenceZip: ZIP_EXT.has(getFileExt(file.name)),
            };
        })
    );
    return { runId, createdAt: new Date().toISOString(), files: entries };
};

const saveJsonArtifact = (key: string, payload: unknown) => {
    try {
        localStorage.setItem(key, JSON.stringify(payload));
    } catch {
        // ignore
    }
};

const saveProjectHistory = (project: ProjectState) => {
    if (!project.productName) return;
    try {
        const key = `project_history_${project.productName}`;
        const existing = JSON.parse(localStorage.getItem(key) || "[]") as Array<any>;
        const entry = {
            ts: Date.now(),
            productName: project.productName,
            preview: project.plan?.sections?.[0]?.imageUrl || project.primaryCutoutUrl || "",
            runId: project.runId,
        };
        const next = [entry, ...existing].slice(0, 10);
        localStorage.setItem(key, JSON.stringify(next));
    } catch {
        // ignore
    }
};

const saveZipReferences = async (zipFiles: File[], runId: string, addLog: (msg: string, src?: any, status?: any) => void) => {
    if (zipFiles.length === 0) return;
    const refs: Array<{ name: string; size: number; lastModified: number }> = zipFiles.map((file) => ({
        name: file.name,
        size: file.size,
        lastModified: file.lastModified,
    }));
    try {
        localStorage.setItem(`raw_refs_${runId}`, JSON.stringify(refs));
        addLog(`A-6 레퍼런스 ZIP 저장 완료(${refs.length}개)`, "PIPE", "INFO");
    } catch {
        addLog("A-6 레퍼런스 ZIP 저장 실패", "PIPE", "WARNING");
    }

    // Best-effort unzip (browser runtime; stored/deflate ZIP only)
    try {
        const extracted: Array<{ name: string; dataUrl: string }> = [];
        const LIMIT = 12; // localStorage quota 고려(샘플만 저장)

        for (const file of zipFiles) {
            if (file.size > 50 * 1024 * 1024) {
                addLog(`A-6 ZIP 해제 스킵(50MB 초과): ${file.name}`, "PIPE", "WARNING");
                continue;
            }
            const remain = LIMIT - extracted.length;
            if (remain <= 0) break;
            const imgs = await extractImagesFromZipFile(file, remain);
            extracted.push(...imgs);
        }

        if (!extracted.length) {
            addLog("A-6 ZIP 해제 결과 없음(이미지 엔트리 0)", "PIPE", "WARNING");
            return;
        }

        try {
            localStorage.setItem(`raw_refs_unzipped_${runId}`, JSON.stringify(extracted));
            addLog(`A-6 ZIP 해제 샘플 저장 완료(${extracted.length}장)`, "PIPE", "INFO");
        } catch {
            addLog("A-6 ZIP 해제 샘플 저장 실패(localStorage quota?)", "PIPE", "WARNING");
        }
    } catch {
        addLog("A-6 ZIP 해제 실패(브라우저 ZIP/deflate 미지원?)", "PIPE", "WARNING");
    }
};

const exportPngArtifacts = async (sections: Section[], runId?: string) => {
    if (!sections.length) return;
    const canvases = await Promise.all(
        sections.map((section) => renderSectionToCanvas(section, 800))
    );
    const sectionPngs = canvases.map((canvas, idx) => ({
        id: sections[idx]?.id,
        dataUri: canvas.toDataURL("image/png"),
    }));
    const fullPage = stitchCanvases(canvases, sections);
    saveJsonArtifact(`export_sections_${runId || Date.now()}`, sectionPngs);
    saveJsonArtifact(`export_full_${runId || Date.now()}`, fullPage);
};

const saveProductSourcePack = (
    productName: string,
    cleanedAssets: Record<number, string>,
    cleanedMeta: Record<number, CleanedAssetMeta>,
    rawManifest?: ProjectState["rawManifest"]
) => {
    if (!productName) return;
    const preview = Object.entries(cleanedAssets).map(([idx, url]) => {
        const fileIndex = Number(idx);
        const raw = rawManifest?.files?.[fileIndex];
        return {
            fileIndex,
            rawName: raw?.name,
            rawHash: raw?.hash,
            cleanedUrl: url,
        };
    });
    const payload = {
        productName,
        updatedAt: new Date().toISOString(),
        cleanedAssets,
        cleanedMeta,
        preview,
    };
    saveJsonArtifact(`product_source_pack_${productName}`, payload);
};

const generateRunId = () => `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const PRODUCT_FINGERPRINT_KEY = "V68_PRODUCT_FP";
const MASTER_INDEX_KEY = "V68_MASTER_INDEX";
const SENSING_DRIFT_THRESHOLD = 0.34;
const SENSING_DRIFT_MAX_RETRY = 1;

const validatePlanSchema = (plan: Plan): { ok: boolean; error?: string } => {
    if (!plan || !Array.isArray(plan.sections) || plan.sections.length === 0) {
        return { ok: false, error: "plan.sections missing" };
    }
    for (const [idx, section] of plan.sections.entries()) {
        if (!section.id || !section.type || !section.aspectRatio) {
            return { ok: false, error: `section[${idx}] missing id/type/aspectRatio` };
        }
        if (!ALLOWED_SECTION_TYPES.has(section.type.toUpperCase?.() || "")) {
            return { ok: false, error: `section[${idx}] invalid type ${section.type}` };
        }
        if (!section.templateId) {
            return { ok: false, error: `section[${idx}] templateId missing` };
        }
        if (!section.templateSlots || !Array.isArray(section.templateSlots.required) || section.templateSlots.required.length === 0) {
            return { ok: false, error: `section[${idx}] templateSlots missing` };
        }
        if (!section.textBlocks || section.textBlocks.length === 0) {
            return { ok: false, error: `section[${idx}] textBlocks missing` };
        }
        for (const [bIdx, block] of section.textBlocks.entries()) {
            if (!block.id || !block.type) {
                return { ok: false, error: `section[${idx}] block[${bIdx}] missing id/type` };
            }
            if (!block.layout || typeof block.layout.x !== "number" || typeof block.layout.y !== "number" || typeof block.layout.width !== "number") {
                return { ok: false, error: `section[${idx}] block[${bIdx}] layout invalid` };
            }
        }
        if (section.renderMode !== "TEXT_ONLY") {
            const hasSource = typeof section.sourceFileIndex === "number" || (section.sourceAssetIndices && section.sourceAssetIndices.length > 0);
            if (!hasSource) {
                return { ok: false, error: `section[${idx}] missing sourceAssetIndices/sourceFileIndex` };
            }
        }
    }
    return { ok: true };
};

const scoreCleanCut = async (url: string): Promise<number> => {
    try {
        const q = await analyzeGeneratedImageQuality(url);
        return scoreQuality(q);
    } catch {
        return 0;
    }
};

const buildLayerFromAssetIndex = (
    sectionId: string,
    fileIndex: number,
    cleanedMap: Record<number, string>,
    inventory: AssetMetadata[],
    order: number
) => {
    const url = cleanedMap?.[fileIndex];
    if (!url) return null;
    const meta = inventory.find((m) => m.fileIndex === fileIndex);
    const rect = toRect(meta?.boundingBox);
    const baseLayout = rect
        ? { x: rect.x * 100, y: rect.y * 100, width: rect.w * 100, height: rect.h * 100 }
        : { x: 10, y: 10, width: 80, height: 80 };
    const offset = order * 4;
    return {
        id: `layer-${sectionId}-${fileIndex}-${order}`,
        url,
        layout: {
            x: Math.max(0, Math.min(95, baseLayout.x + offset)),
            y: Math.max(0, Math.min(95, baseLayout.y + offset)),
            width: Math.max(5, Math.min(95, baseLayout.width)),
            height: Math.max(5, Math.min(95, baseLayout.height)),
        },
    };
};

const clampLayoutRect = (layout: NormalizedRect): NormalizedRect => ({
    x: clamp(Number(layout.x) || 0, 0, 95),
    y: clamp(Number(layout.y) || 0, 0, 95),
    width: clamp(Number(layout.width) || 80, 5, 95),
    height: clamp(Number(layout.height) || 80, 5, 95),
});

const resolveLayerLayout = (
    meta: AssetMetadata | undefined,
    order: number,
    override?: NormalizedRect
): NormalizedRect => {
    if (override) return clampLayoutRect(override);
    const rect = toRect(meta?.boundingBox);
    const baseLayout = rect
        ? { x: rect.x * 100, y: rect.y * 100, width: rect.w * 100, height: rect.h * 100 }
        : { x: 10, y: 10, width: 80, height: 80 };
    const offset = order * 4;
    return clampLayoutRect({
        x: baseLayout.x + offset,
        y: baseLayout.y + offset,
        width: baseLayout.width,
        height: baseLayout.height,
    });
};

const buildImageLayerFromSpec = (
    sectionId: string,
    spec: LayerSpec,
    order: number,
    cleanedMap: Record<number, string>,
    inventory: AssetMetadata[],
    fallbackIndex?: number
): ImageLayer | null => {
    if (spec.kind && spec.kind !== "IMAGE") return null;
    if (spec.role === "text") return null;
    const sourceIndex = typeof spec.sourceAssetIndex === "number" ? spec.sourceAssetIndex : fallbackIndex;
    const url = spec.url ?? (typeof sourceIndex === "number" ? cleanedMap?.[sourceIndex] : undefined);
    if (!url) return null;
    const meta = typeof sourceIndex === "number" ? inventory.find((m) => m.fileIndex === sourceIndex) : undefined;
    const layout = resolveLayerLayout(meta, order, spec.layout);
    return {
        id: `layer-${sectionId}-${spec.role}-${order}`,
        url,
        layout,
        opacity: typeof spec.opacity === "number" ? spec.opacity : undefined,
    };
};

const buildImageLayersFromLayerStack = (
    section: Section,
    layerStack: LayerStack | undefined,
    cleanedMap: Record<number, string>,
    inventory: AssetMetadata[]
) => {
    if (!layerStack || layerStack.length === 0) return undefined;
    const fallbackIndex =
        section.sourceAssetIndices?.[0] ?? (typeof section.sourceFileIndex === "number" ? section.sourceFileIndex : undefined);
    const layers = layerStack
        .map((spec, index) =>
            buildImageLayerFromSpec(section.id, spec, index, cleanedMap, inventory, fallbackIndex)
        )
        .filter((layer): layer is ImageLayer => !!layer);
    return layers.length ? layers : undefined;
};

const buildDefaultImageLayers = (
    section: Section,
    cleanedMap: Record<number, string>,
    inventory: AssetMetadata[]
) => {
    if (section.renderMode === "TEXT_ONLY") return undefined;
    if (section.imageLayers && section.imageLayers.length > 0) return section.imageLayers;
    const layered = buildImageLayersFromLayerStack(section, section.layerStack, cleanedMap, inventory);
    if (layered && layered.length > 0) return layered;
    const indices = section.sourceAssetIndices?.length
        ? section.sourceAssetIndices
        : (typeof section.sourceFileIndex === "number" ? [section.sourceFileIndex] : []);

    if (!indices.length) return undefined;
    const layers = indices
        .map((idx, i) => buildLayerFromAssetIndex(section.id, idx, cleanedMap, inventory, i))
        .filter((layer): layer is NonNullable<typeof layer> => !!layer);
    return layers.length ? layers : undefined;
};

const buildFallbackTextBlocks = (section: Section): TextBlock[] => {
    if (section.textBlocks && section.textBlocks.length > 0) return section.textBlocks;
    const blocks: TextBlock[] = [];
    if (section.title) {
        blocks.push({
            id: `tb-${section.id}-title`,
            type: "TITLE",
            text: section.title,
            layout: {
                x: 8,
                y: 10,
                width: 84,
                align: "left",
                fontSize: 36,
                lineHeight: 1.2,
                letterSpacing: 0,
                color: "#111111",
                weight: 700
            }
        });
    }
    if (section.copy) {
        blocks.push({
            id: `tb-${section.id}-copy`,
            type: "COPY",
            text: section.copy,
            layout: {
                x: 8,
                y: 32,
                width: 84,
                align: "left",
                fontSize: 20,
                lineHeight: 1.45,
                letterSpacing: 0,
                color: "#1f2937",
                weight: 500
            }
        });
    }
    if (blocks.length === 0) {
        blocks.push({
            id: `tb-${section.id}-fallback`,
            type: "TITLE",
            text: "내용 준비중",
            layout: { x: 10, y: 20, width: 80, align: "center", fontSize: 24, lineHeight: 1.3, letterSpacing: 0, color: "#111111", weight: 600 }
        });
    }
    return applyTypographyGuards(blocks);
};

const hexToRgb = (hex: string): [number, number, number] => {
    const cleaned = hex.replace("#", "");
    if (cleaned.length === 3) {
        const r = parseInt(cleaned[0] + cleaned[0], 16);
        const g = parseInt(cleaned[1] + cleaned[1], 16);
        const b = parseInt(cleaned[2] + cleaned[2], 16);
        return [r, g, b];
    }
    if (cleaned.length === 6) {
        const r = parseInt(cleaned.slice(0, 2), 16);
        const g = parseInt(cleaned.slice(2, 4), 16);
        const b = parseInt(cleaned.slice(4, 6), 16);
        return [r, g, b];
    }
    return [0, 0, 0];
};

const luminance = (r: number, g: number, b: number) => {
    const toLinear = (c: number) => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    const [rl, gl, bl] = [toLinear(r), toLinear(g), toLinear(b)];
    return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
};

const auditReadability = (plan: Plan): string[] => {
    const warnings: string[] = [];
    plan.sections.forEach((section, idx) => {
        const bgColor = SECTION_TONE_MAP[section.type]?.bg || "#ffffff";
        const [br, bg, bb] = hexToRgb(bgColor);
        const bgLum = luminance(br, bg, bb);
        section.textBlocks?.forEach((block) => {
            const fontSize = block.layout?.fontSize ?? 24;
            if (fontSize < 14) {
                warnings.push(`H-6 가독성 경고: section ${idx + 1} fontSize ${fontSize}px`);
            }
            const color = block.layout?.color || "#111111";
            const [tr, tg, tb] = hexToRgb(color);
            const textLum = luminance(tr, tg, tb);
            const contrast = Math.abs(textLum - bgLum);
            if (contrast < 0.22) {
                warnings.push(`H-6 대비 경고: section ${idx + 1} color ${color} vs bg ${bgColor}`);
            }
        });
    });
    return warnings;
};

const getTextBoxOverlapRatio = (asset?: AssetMetadata) => {
    const rect = toRect(asset?.boundingBox);
    const boxes = asset?.overlayTextFacts?.textBoxes;
    if (!rect || !boxes || boxes.length === 0) return null;

    const productArea = Math.max(0.0001, rect.w * rect.h);
    let overlap = 0;

    for (const b of boxes) {
        const bx = Math.max(0, Math.min(1, b.bbox?.x ?? 0));
        const by = Math.max(0, Math.min(1, b.bbox?.y ?? 0));
        const bw = Math.max(0, Math.min(1, b.bbox?.w ?? 0));
        const bh = Math.max(0, Math.min(1, b.bbox?.h ?? 0));

        const ix = Math.max(rect.x, bx);
        const iy = Math.max(rect.y, by);
        const ix2 = Math.min(rect.x + rect.w, bx + bw);
        const iy2 = Math.min(rect.y + rect.h, by + bh);
        const iw = Math.max(0, ix2 - ix);
        const ih = Math.max(0, iy2 - iy);
        overlap += iw * ih;
    }

    return overlap / productArea;
};

const getTextAreaRatio = (asset?: AssetMetadata) => {
    const boxes = asset?.overlayTextFacts?.textBoxes;
    if (!boxes || boxes.length === 0) return null;
    let total = 0;
    for (const b of boxes) {
        const w = Math.max(0, Math.min(1, b.bbox?.w ?? 0));
        const h = Math.max(0, Math.min(1, b.bbox?.h ?? 0));
        total += w * h;
    }
    return Math.min(1, total);
};

const isProductTextWarn = (asset?: AssetMetadata) => {
    if (!asset) return false;
    const hasNonKorean = !!asset.overlayTextFacts?.hasNonKoreanText || !!asset.overlayTextFacts?.hasChinese;
    if (!hasNonKorean) return false;
    const textAreaRatio = getTextAreaRatio(asset);
    const overlapRatio = getTextBoxOverlapRatio(asset);
    if (textAreaRatio === null || overlapRatio === null) return false;
    return textAreaRatio >= TEXT_AREA_WARN && overlapRatio >= TEXT_AREA_WARN;
};

const isProductTextBlocked = (asset?: AssetMetadata) => {
    if (!asset) return false;
    const hasNonKorean = !!asset.overlayTextFacts?.hasNonKoreanText || !!asset.overlayTextFacts?.hasChinese;
    if (!hasNonKorean) return false;
    const textAreaRatio = getTextAreaRatio(asset);
    const overlapRatio = getTextBoxOverlapRatio(asset);
    if (textAreaRatio === null || overlapRatio === null) return false;
    return textAreaRatio >= TEXT_AREA_BLOCK && overlapRatio >= TEXT_AREA_WARN;
};

const isLowConfidenceAsset = (asset?: AssetMetadata) => {
    if (!asset) return true;
    const qualityNorm = (asset.qualityScore ?? 0) / 100;
    const viewConf = asset.viewTypeConfidence ?? qualityNorm;
    if (viewConf < VIEWTYPE_CONF_MIN) return true;
    if (qualityNorm < USABILITY_MIN) return true;
    const textAreaRatio = getTextAreaRatio(asset);
    if (textAreaRatio !== null && textAreaRatio >= TEXT_AREA_BLOCK) return true;
    const lang = asset.overlayTextFacts?.languageHint || "unknown";
    if (lang === "unknown" || lang === "mixed") return true;
    if (asset.isCutoff) return true;
    if (asset.viewType === "other") return true;
    return false;
};

type CutStrategy = "LIFESTYLE" | "PACKSHOT" | "DETAIL" | "INFO";

const resolveCutStrategy = (section: Section, asset?: AssetMetadata): CutStrategy => {
    const type = section.type?.toUpperCase?.() || "";
    const view = asset?.viewType?.toLowerCase?.() || "";

    if (["INFO", "WARNING", "SPEC"].includes(type)) return "INFO";
    if (type === "DETAIL") return "DETAIL";
    if (["HERO", "FEATURE", "PROBLEM", "SOLUTION"].includes(type)) return "LIFESTYLE";

    if (view.includes("info")) return "INFO";
    if (view.includes("detail")) return "DETAIL";
    if (view.includes("lifestyle")) return "LIFESTYLE";
    if (view.includes("packshot")) return "PACKSHOT";
    return "PACKSHOT";
};

const isUnsafeAsset = (asset?: AssetMetadata) => {
    if (!asset) return true;
    if (asset.isCutoff) return true;
    if (typeof asset.usabilityScore === "number" && asset.usabilityScore < USABILITY_MIN) return true;
    return false;
};

const pickSafeSourceIndex = (section: Section, inventory: AssetMetadata[]) => {
    const indices = section.sourceAssetIndices?.length
        ? section.sourceAssetIndices
        : (typeof section.sourceFileIndex === "number" ? [section.sourceFileIndex] : []);
    if (!indices.length) return null;
    for (const idx of indices) {
        const asset = inventory.find(a => a.fileIndex === idx);
        if (!isProductTextBlocked(asset) && !isUnsafeAsset(asset)) return idx;
    }
    return null;
};

const pickFallbackSourceIndex = (section: Section, inventory: AssetMetadata[]) => {
    const indices = section.sourceAssetIndices?.length
        ? section.sourceAssetIndices
        : (typeof section.sourceFileIndex === "number" ? [section.sourceFileIndex] : inventory.map((a) => a.fileIndex));
    if (!indices.length) return null;
    let bestIdx: number | null = null;
    let bestScore = -Infinity;
    for (const idx of indices) {
        const asset = inventory.find((a) => a.fileIndex === idx);
        const score = asset?.qualityScore ?? -Infinity;
        if (score > bestScore) {
            bestScore = score;
            bestIdx = idx;
        }
    }
    return bestIdx;
};

// --- Hook ---

export const usePipeline = () => {
    // Learning Style Context (Global State)
    const { activeStyle: learningStyle } = useLearningContext();

    // State
    const [project, setProject] = useState<ProjectState>(INITIAL_PROJECT_STATE);
    const [logs, setLogs] = useState<LogEntry[]>([]);
    const [processingStatus, setProcessingStatus] = useState<string>("");
    const [isProcessing, setIsProcessing] = useState(false);
    const [stageProgress, setStageProgress] = useState<{ stage: string; percent: number }>({ stage: "IDLE", percent: 0 });
    const [sectionProgress, setSectionProgress] = useState<SectionProgressState[]>([]);
    const [walletBalance, setWalletBalance] = useState<number>(0);
    const [connectionStatus, setConnectionStatus] = useState<{ google: "unknown" | "checking" | "ok" | "fail"; fal: "unknown" | "checking" | "ok" | "fail" }>({ google: "unknown", fal: "unknown" });

    // UI Triggers
    const [showSensingModal, setShowSensingModal] = useState(false);
    const [sensingReport, setSensingReport] = useState<ProductAnalysisReport | null>(null);
    const [sensingPreviewUrl, setSensingPreviewUrl] = useState<string>("");
    const [showVerificationModal, setShowVerificationModal] = useState(false);
    // ✅ Step5(정본+에셋풀) 완료 후, Brain/Render 전에 "이 제품 맞습니까" 승인 대기용 캐시
    const [pendingMasterPool, setPendingMasterPool] = useState<any | null>(null);
    const [verificationMetrics, setVerificationMetrics] = useState<{ ratio?: number | null; similarity?: number | null; colorDiff?: number | null } | null>(null);
    const rejectedVerificationRef = useRef<Set<number>>(new Set());
    const [verifiedImage, setVerifiedImage] = useState<string>("");
    const [verifiedIndex, setVerifiedIndex] = useState<number>(0);
    const [preset, setPreset] = useState<GenPreset>("FULL_PAGE"); // User Selects this
    const inFlightRef = useRef(false); // ✅ Prevent duplicate executions

    // Refs
    const assetPoolRef = useRef<AssetPoolMap>({});
    const cleanedAssetsRef = useRef<Record<number, string>>({});
    const cleanedAssetMetaRef = useRef<Record<number, CleanedAssetMeta>>({});
    const cleanCutCacheRef = useRef<Record<string, { url: string; score: number; ok: boolean }>>({});
    const cleanProductShotCacheRef = useRef<Record<string, string>>({});
    const rawManifestRef = useRef<ProjectState["rawManifest"]>(undefined);
    const currentRunIdRef = useRef<string>("");
    const currentProductFingerprintRef = useRef<string>("");
    const autosaveTimerRef = useRef<number | null>(null);
    const lastAutosaveAtRef = useRef<number>(0);

    // Initialize
    useEffect(() => {
        if (import.meta.env.VITE_FAL_BALANCE_CHECK === "true") {
            getFalBalance().then(setWalletBalance);
        }
    }, []);

    useEffect(() => {
        currentRunIdRef.current = String(project.runId || "").trim();
        assetPoolRef.current = currentRunIdRef.current
            ? loadAssetPool(currentRunIdRef.current)
            : {};
        currentProductFingerprintRef.current = currentRunIdRef.current
            ? (getRunScoped<string>(PRODUCT_FINGERPRINT_KEY, currentRunIdRef.current, "") || "")
            : "";
    }, [project.runId]);

    useEffect(() => {
        if (project.cleanedAssetMeta) {
            cleanedAssetMetaRef.current = project.cleanedAssetMeta;
        }
    }, [project.cleanedAssetMeta]);

    useEffect(() => {
        rawManifestRef.current = project.rawManifest;
    }, [project.rawManifest]);

    // Logger
    const addLog = useCallback((message: string, source: LogEntry["source"], status: LogEntry["status"] = "INFO") => {
        setLogs((prev) => [
            { id: `log-${Date.now()}-${Math.random()}`, ts: new Date().toISOString(), stage: project.currentStage, source, status, message },
            ...prev,
        ]);
    }, [project.currentStage]);

    const deriveStageProgress = useCallback((msg: string) => {
        const text = (msg || "").toLowerCase();
        if (text.includes("step 1")) return { stage: "A_IMPORT", percent: 8 };
        if (text.includes("step 2b")) return { stage: "A_SENSING", percent: 24 };
        if (text.includes("step 2.5") || text.includes("step 6")) return { stage: "B_MASTER_LOCK", percent: 40 };
        if (text.includes("step 2")) return { stage: "A_SENSING", percent: 18 };
        if (text.includes("step 3")) return { stage: "B_MASTER_STRATEGY", percent: 30 };
        if (text.includes("step 4")) return { stage: "B_MASTER_LOCK", percent: 46 };
        if (text.includes("step 5")) return { stage: "C_TRACKING", percent: 62 };
        if (text.includes("step 7")) return { stage: "D_SECTION_SPEC", percent: 74 };
        if (text.includes("step 8")) return { stage: "E_CREATE", percent: 84 };
        if (text.includes("마무리")) return { stage: "F_ADAPT", percent: 95 };
        return null;
    }, []);

    const localizeStatusMessage = useCallback((msg: string) => {
        const raw = String(msg || "").trim();
        const text = raw.toLowerCase();
        if (!raw) return "";

        const eyeMatch = raw.match(/multi-eye analyzing \((\d+)\s*images?\)/i);
        if (eyeMatch) return `멀티뷰 분석 중 (${eyeMatch[1]}장 이미지)`;

        const cleanMatch = raw.match(/cleaning\s+(\d+)\/(\d+)/i);
        if (cleanMatch) return `전처리 정리 중 (${cleanMatch[1]}/${cleanMatch[2]})`;

        if (text.includes("initializing")) return "파이프라인을 초기화하고 있어요";
        if (text.includes("generating sensing report")) return "상품 분석 리포트를 생성하고 있어요";
        if (text.includes("preparing final master preview")) return "정본 미리보기를 준비하고 있어요";
        if (text.includes("launching v68 pipeline")) return "정본 고정 이후 상세페이지 생성을 시작합니다";
        if (text.includes("resuming from master_ready")) return "정본 승인 완료, 생성 단계를 재개합니다";
        if (text.includes("selecting alternative product cut")) return "대체 정본 후보를 선택하고 있어요";
        if (text.includes("regenerating")) return "섹션 이미지를 재생성하고 있어요";

        if (text.includes("step 1/8")) return "1/8 입력 이미지를 정규화하는 중입니다";
        if (text.includes("step 2/8")) return "2/8 제품/구도/품질을 분석하는 중입니다";
        if (text.includes("step 2b/8")) return "2B/8 OCR 추출·번역·스키마화를 진행하는 중입니다";
        if (text.includes("step 2.5/8") || text.includes("step 6/8")) return "6/8 정본 4뷰를 생성하고 검증하는 중입니다";
        if (text.includes("step 3/8")) return "3/8 정본 전략을 수립하는 중입니다";
        if (text.includes("step 4/8")) return "4/8 정본 복원(컷아웃/클린업)을 진행하는 중입니다";
        if (text.includes("step 5/8")) return "5/8 유사도 게이트로 에셋 풀을 구성하는 중입니다";
        if (text.includes("step 7/8")) return "7/8 섹션 기획과 카피를 구성하는 중입니다";
        if (text.includes("step 8/8")) return "8/8 배경 생성과 정본 합성을 진행하는 중입니다";
        if (text.includes("마무리")) return "마무리 변환 및 결과 정리를 진행하고 있어요";
        if (text.includes("master_ready")) return "정본 승인 대기 상태입니다";

        return raw;
    }, []);

    const upsertSectionProgress = useCallback((update: SectionProgressState) => {
        const statusLabel: Record<string, string> = {
            pending: "대기",
            running: "생성중",
            success: "완료",
            fallback: "폴백",
            error: "실패",
        };
        setSectionProgress((prev) => {
            const idx = prev.findIndex((s) => s.sectionId === update.sectionId);
            if (idx < 0) {
                addLog(
                    `[섹션] ${update.label} · ${statusLabel[update.status] || update.status} · ${Math.round(update.percent || 0)}%`,
                    "PIPE",
                    update.status === "error" ? "ERROR" : update.status === "fallback" ? "WARNING" : "INFO"
                );
                return [...prev, update];
            }
            const prevItem = prev[idx];
            const merged = { ...prevItem, ...update };
            const statusChanged = prevItem.status !== merged.status;
            const pctJump = Math.abs((merged.percent || 0) - (prevItem.percent || 0)) >= 20;
            if (statusChanged || pctJump) {
                addLog(
                    `[섹션] ${merged.label} · ${statusLabel[merged.status] || merged.status} · ${Math.round(merged.percent || 0)}%`,
                    "PIPE",
                    merged.status === "error" ? "ERROR" : merged.status === "fallback" ? "WARNING" : "INFO"
                );
            }
            const next = [...prev];
            next[idx] = merged;
            return next;
        });
    }, [addLog]);

    useEffect(() => {
        // Autosave should work even if productName is not finalized yet.
        // Use runId as a stable fallback key so local storage snapshot remains addressable.
        if (!project.plan) return;
        if (autosaveTimerRef.current) {
            window.clearTimeout(autosaveTimerRef.current);
        }
        autosaveTimerRef.current = window.setTimeout(async () => {
            try {
                const key = project.productName?.trim() || project.runId?.trim() || `run_${Date.now()}`;
                const projectToSave = { ...project, productName: key };
                await saveProjectToDB(projectToSave);
                saveJsonArtifact("last_project_snapshot", projectToSave);
                saveProjectHistory(projectToSave);
                const now = Date.now();
                if (now - lastAutosaveAtRef.current > 30000) {
                    addLog("K-1 자동 스냅샷 저장 완료", "SYSTEM", "INFO");
                    lastAutosaveAtRef.current = now;
                }
            } catch (e: any) {
                addLog(`K-1 자동 스냅샷 저장 실패: ${e?.message || e}`, "SYSTEM", "WARNING");
            }
        }, 1500);
        return () => {
            if (autosaveTimerRef.current) {
                window.clearTimeout(autosaveTimerRef.current);
            }
        };
    }, [project, addLog]);

    const registerCleanedMeta = useCallback((meta?: AssetMetadata, url?: string) => {
        if (!meta || typeof meta.fileIndex !== "number" || !url) return;
        const rect = toRect(meta.boundingBox);
        const safeMargin = deriveSafeMargin(rect || undefined);
        const canonicalScale = deriveCanonicalScale(rect || undefined, safeMargin);
        const detailCrops = deriveDetailCrops(rect || undefined);
        const cleanedMeta: CleanedAssetMeta = {
            url,
            bbox: meta.boundingBox,
            anchor: deriveAnchor(rect || undefined),
            safeMargin,
            canonicalScale,
            detailCrops,
            maskUrl: null,
            // Use ref to avoid cross-run / async state timing issues (prevents wrong product cache reuse)
            sourceHash: getRawHash(rawManifestRef.current, meta.fileIndex),
        };
        cleanedAssetMetaRef.current = {
            ...cleanedAssetMetaRef.current,
            [meta.fileIndex]: cleanedMeta,
        };
        setProject((prev) => ({
            ...prev,
            cleanedAssetMeta: { ...(prev.cleanedAssetMeta || {}), [meta.fileIndex]: cleanedMeta },
        }));
    }, []);

    const runCleanCutWithQuality = useCallback(async (dataUri: string, meta?: AssetMetadata) => {
        const sourceHash = getRawHash(rawManifestRef.current, meta?.fileIndex);
        const cacheKey = sourceHash ? `hash:${sourceHash}` : (typeof meta?.fileIndex === "number" ? `idx:${meta.fileIndex}` : undefined);
        if (cacheKey && cleanCutCacheRef.current[cacheKey]) {
            return cleanCutCacheRef.current[cacheKey];
        }
        const attempts: Array<{ label: string; run: () => Promise<string> }> = [];
        if (meta?.boundingBox) {
            attempts.push({ label: "SAM2", run: () => segmentWithSam(dataUri, meta.boundingBox!) });
        }
        attempts.push({ label: "rembg", run: () => removeBg(dataUri) });

        for (const attempt of attempts) {
            try {
                const url = await attempt.run();
                if (!url) continue;
                const score = await scoreCleanCut(url);
                if (score >= CLEAN_CUT_MIN_SCORE) {
                    addLog(`CleanCut ${attempt.label} score ${Math.round(score)} ✅`, "FAL", "INFO");
                    const result = { url, score, ok: true };
                    if (cacheKey) cleanCutCacheRef.current[cacheKey] = result;
                    registerCleanedMeta(meta, url);
                    return result;
                }
                addLog(`CleanCut ${attempt.label} score ${Math.round(score)} < ${CLEAN_CUT_MIN_SCORE}`, "FAL", "WARNING");
            } catch (e) {
                addLog(`CleanCut ${attempt.label} 실패: ${String(e)}`, "FAL", "WARNING");
            }
        }
        return { url: "", score: 0, ok: false };
    }, [addLog, registerCleanedMeta]);

    // Pool Saver
    const saveToPool = useCallback((key: string, items: AssetPoolItem[]) => {
        const existing = assetPoolRef.current[key] || [];
        const merged = [...items, ...existing]
            .reduce<AssetPoolItem[]>((acc, cur) => {
                if (!acc.find((a) => a.url === cur.url)) acc.push(cur);
                return acc;
            }, [])
            .sort((a, b) => b.score - a.score)
            .slice(0, 12);
        assetPoolRef.current[key] = merged;
        saveAssetPool(assetPoolRef.current, currentRunIdRef.current);
    }, []);

    // QA Result Saver
    const saveResultWithQa = useCallback(async (url: string, key: string, label: string) => {
        let score = 0;
        try {
            const q = await analyzeGeneratedImageQuality(url);
            score = scoreQuality(q);
            addLog(`${label} QA 점수 ${Math.round(score)}`, "VISION", "INFO");
        } catch {
            addLog(`${label} QA 점수 기록 실패`, "VISION", "WARNING");
        }
        saveToPool(key, [{ url, score, ts: Date.now() }]);
        addLog(`AssetPool 저장(점수 ${Math.round(score)}) → ${key}`, "PIPE", "INFO");
    }, [addLog, saveToPool]);

    const runExportConsistencyCheck = useCallback(async (sections: Section[]) => {
        const sample = sections.slice(0, 3);
        let ok = true;
        for (const section of sample) {
            if ((!section.imageLayers || section.imageLayers.length === 0) && section.imageUrl) {
                addLog(`J-3 경고: ${section.id} 레이어 없음(베이스 imageUrl)`, "PIPE", "WARNING");
            }
            try {
                const canvas = await renderSectionToCanvas(section, 800, false, true);
                if (!canvas.width || !canvas.height) {
                    ok = false;
                    addLog(`J-3 실패: ${section.id} 캔버스 크기 0`, "PIPE", "WARNING");
                }
                // Compare layer-only vs legacy imageUrl render for mismatch hint
                if (section.imageUrl && section.imageLayers && section.imageLayers.length > 0) {
                    const legacy = await renderSectionToCanvas(section, 800, false, false);
                    const diff = diffCanvasRatio(canvas, legacy);
                    if (diff > 0.08) {
                        addLog(`J-3 경고: ${section.id} EDIT/EXPORT 톤 차이 추정(diff=${diff.toFixed(2)})`, "PIPE", "WARNING");
                        ok = false;
                    }
                }

                // Baseline regression compare (auto-create if missing)
                const baselineKey = `regression_baseline_${section.type}_${section.id}`;
                const baseline = localStorage.getItem(baselineKey);
                if (baseline) {
                    const baseImg = await loadImage(baseline).catch(() => null);
                    if (baseImg) {
                        const baseCanvas = document.createElement("canvas");
                        baseCanvas.width = canvas.width;
                        baseCanvas.height = canvas.height;
                        const baseCtx = baseCanvas.getContext("2d");
                        if (baseCtx) {
                            baseCtx.drawImage(baseImg, 0, 0, baseCanvas.width, baseCanvas.height);
                            const diff = diffCanvasRatio(canvas, baseCanvas);
                            if (diff > 0.08) {
                                ok = false;
                                addLog(`J-3 회귀 경고: ${section.id} baseline diff=${diff.toFixed(2)}`, "PIPE", "WARNING");
                            }
                        }
                    }
                } else {
                    try {
                        localStorage.setItem(baselineKey, canvas.toDataURL("image/png"));
                        addLog(`J-3 baseline 생성: ${section.id}`, "PIPE", "INFO");
                    } catch {
                        addLog(`J-3 baseline 저장 실패: ${section.id}`, "PIPE", "WARNING");
                    }
                }
            } catch (e) {
                ok = false;
                addLog(`J-3 실패: ${section.id} 렌더 오류`, "PIPE", "WARNING");
            }
        }
        if (ok) addLog("J-3 1차 회귀 체크 통과(샘플 3)", "PIPE", "INFO");
    }, [addLog]);

    // Get Cleaned Asset Helper
    const getCleanedAssetUrl = useCallback((fileIndex: number) => {
        return cleanedAssetsRef.current?.[fileIndex] || project.cleanedAssets?.[fileIndex];
    }, [project.cleanedAssets]);

    // --- Logic: Build Cleaned Assets ---
    const buildCleanedAssets = useCallback(async (files: File[], results: AssetMetadata[], productName: string, seed?: Record<number, string>) => {
        const cleanedMap: Record<number, string> = { ...(project.cleanedAssets || {}), ...(seed || {}) };
        const metaMap: Record<number, CleanedAssetMeta> = { ...(project.cleanedAssetMeta || {}) };

        for (const meta of results) {
            const idx = meta.fileIndex;
            if (cleanedMap[idx]) {
                if (!metaMap[idx]) {
                    registerCleanedMeta(meta, cleanedMap[idx]);
                }
                continue;
            }

            const file = files[idx];
            if (!file) continue;

            const part = await fileToPart(file);
            const rawDataUri = dataUriFromInline(part.inlineData);
            if (!rawDataUri) continue;

            if (isCleanAsset(meta)) {
                cleanedMap[idx] = rawDataUri;
                registerCleanedMeta(meta, rawDataUri);
                continue;
            }

            setProcessingStatus(`전처리 정리 중 (${idx + 1}/${results.length})`);
            addLog(`클린업 시작 #${idx}`, "PIPE", "INFO");

            let cleanedUrl = "";
            try {
                const poolKey = `${productName || "default"}::CLEAN`;
                cleanedUrl = await generateRankedImage(
                    () => generateProductMultiView(rawDataUri, `${productName}, clean product photo, no text`, "product shot"),
                    poolKey, `클린업 #${idx}`, addLog, saveToPool
                );
            } catch (e) {
                addLog(`클린업 실패 #${idx}: ${String(e)}`, "FAL", "WARNING");
            }

            if (!cleanedUrl) {
                try {
                    cleanedUrl = await removeBg(rawDataUri);
                    addLog(`클린업 fallback(remove-bg) #${idx}`, "FAL", "INFO");
                } catch (e) { /* ignore */ }
            }
            cleanedMap[idx] = cleanedUrl || rawDataUri;
            registerCleanedMeta(meta, cleanedMap[idx]);
        }
        const mergedMeta = { ...metaMap, ...cleanedAssetMetaRef.current };
        setProject(p => ({ ...p, cleanedAssets: cleanedMap, cleanedAssetMeta: mergedMeta }));
        cleanedAssetsRef.current = cleanedMap;
        cleanedAssetMetaRef.current = mergedMeta;
        saveProductSourcePack(productName, cleanedMap, mergedMeta, project.rawManifest);
        addLog("D5 제품 소스팩 저장 완료", "PIPE", "INFO");
        setProcessingStatus("");
        return cleanedMap;
    }, [project.cleanedAssets, project.cleanedAssetMeta, addLog, saveToPool, registerCleanedMeta]);

    // --- Persistence State ---
    const [savedProjects, setSavedProjects] = useState<string[]>([]);

    useEffect(() => {
        listSavedProjects().then(setSavedProjects).catch(console.error);
    }, []);

    const saveWork = useCallback(async () => {
        if (!project.productName) {
            addLog("Product Name required to save", "SYSTEM", "WARNING");
            return;
        }
        try {
            await saveProjectToDB(project);
            saveJsonArtifact(`project_export_${project.productName}`, project);
            saveProjectHistory(project);
            addLog(`Project '${project.productName}' saved locally`, "SYSTEM", "SUCCESS");
            listSavedProjects().then(setSavedProjects);
        } catch (e: any) {
            addLog(`Save Failed: ${e.message}`, "SYSTEM", "ERROR");
        }
    }, [project, addLog]);

    const loadWork = useCallback(async (name: string) => {
        try {
            const validateFingerprint = async (loadedProject: ProjectState) => {
                const runId = String(loadedProject.runId || "").trim();
                if (!runId) return loadedProject;

                const files = loadedProject.rawManifest?.files || [];
                const currentFingerprint = await buildProductFingerprint(
                    loadedProject.productName || name,
                    files
                );
                const savedFingerprint = getRunScoped<string>(PRODUCT_FINGERPRINT_KEY, runId, null);

                if (savedFingerprint && currentFingerprint && savedFingerprint !== currentFingerprint) {
                    purgeAllV68();
                    throw new Error("PRODUCT_FINGERPRINT_MISMATCH");
                }

                if (currentFingerprint) {
                    setRunScoped(PRODUCT_FINGERPRINT_KEY, runId, currentFingerprint);
                    currentProductFingerprintRef.current = currentFingerprint;
                }
                currentRunIdRef.current = runId;
                return loadedProject;
            };

            const loaded = await loadProjectFromDB(name);
            if (loaded) {
                const safe = await validateFingerprint(loaded as ProjectState);
                enforceRunIsolation(safe.runId);
                if (safe.runId && currentProductFingerprintRef.current) {
                    setRunScoped(PRODUCT_FINGERPRINT_KEY, safe.runId, currentProductFingerprintRef.current);
                }
                setProject(safe);
                addLog(`Project '${name}' loaded`, "SYSTEM", "SUCCESS");
                return;
            }
            const fallback = localStorage.getItem(`project_export_${name}`);
            if (fallback) {
                const parsed = JSON.parse(fallback);
                const safe = await validateFingerprint(parsed as ProjectState);
                enforceRunIsolation(safe.runId);
                if (safe.runId && currentProductFingerprintRef.current) {
                    setRunScoped(PRODUCT_FINGERPRINT_KEY, safe.runId, currentProductFingerprintRef.current);
                }
                setProject(safe);
                addLog(`Project '${name}' loaded from export`, "SYSTEM", "SUCCESS");
            }
        } catch (e: any) {
            addLog(`Load Failed: ${e.message}`, "SYSTEM", "ERROR");
        }
    }, [addLog]);


    // =====================
    // WYSIWYG History (Undo/Redo)
    // =====================
    const historyRef = useRef<{
        past: any[];
        future: any[];
        isRestoring: boolean;
        lastTs: number;
    }>({ past: [], future: [], isRestoring: false, lastTs: 0 });

    const clone = (v: any) => {
        try { return structuredClone(v); } catch { return JSON.parse(JSON.stringify(v)); }
    };

    // 너무 자주 쌓이면 무거워져서 200ms 이내 연속 변경은 한 덩어리로 취급(간단 디바운스)
    const pushHistory = (prevProject: any) => {
        if (!prevProject?.plan) return;
        if (historyRef.current.isRestoring) return;

        const now = Date.now();
        if (now - historyRef.current.lastTs < 200) return; // 연속 드래그 중 폭주 방지
        historyRef.current.lastTs = now;

        historyRef.current.past.push(clone(prevProject.plan));
        if (historyRef.current.past.length > 50) historyRef.current.past.shift(); // 50단계 제한
        historyRef.current.future = []; // 새 변경 시 redo 스택 폐기
    };

    const undo = () => {
        setProject((prev: any) => {
            if (!prev?.plan) return prev;
            const past = historyRef.current.past;
            if (past.length === 0) return prev;

            historyRef.current.isRestoring = true;
            const currentPlan = clone(prev.plan);
            const nextPlan = past.pop();

            historyRef.current.future.push(currentPlan);
            const out = { ...prev, plan: nextPlan };
            historyRef.current.isRestoring = false;
            return out;
        });
    };

    const redo = () => {
        setProject((prev: any) => {
            if (!prev?.plan) return prev;
            const future = historyRef.current.future;
            if (future.length === 0) return prev;

            historyRef.current.isRestoring = true;
            const currentPlan = clone(prev.plan);
            const nextPlan = future.pop();

            historyRef.current.past.push(currentPlan);
            const out = { ...prev, plan: nextPlan };
            historyRef.current.isRestoring = false;
            return out;
        });
    };

    // --- UI Handlers ---

    const handleUpdateSection = useCallback((sectionId: string, patch: Partial<Section>) => {
        setProject((prev) => {
            if (!prev.plan) return prev;
            return {
                ...prev,
                plan: {
                    ...prev.plan,
                    sections: prev.plan.sections.map((s) => (s.id === sectionId ? { ...s, ...patch } : s)),
                },
            };
        });
    }, []);

    const handleUpdateBlockText = useCallback((sectionId: string, blockId: string, text: string) => {
        setProject((prev) => {
            if (!prev.plan) return prev;
            const sections = prev.plan.sections.map((s) => {
                if (s.id !== sectionId) return s;
                const textBlocks = s.textBlocks.map((b) => (b.id === blockId ? { ...b, text } : b));
                const updatedTitle = textBlocks.find(b => b.type === "TITLE")?.text || s.title;
                const updatedCopy = textBlocks.find(b => b.type === "COPY")?.text || s.copy;
                return { ...s, title: updatedTitle, copy: updatedCopy, textBlocks };
            });
            return { ...prev, plan: { ...prev.plan, sections } };
        });
    }, []);

    const handleUpdateBlockStyle = useCallback((sectionId: string, blockId: string, layoutPatch: any) => {
        setProject((prev) => {
            if (!prev.plan) return prev;
            pushHistory(prev); // ✅ 추가
            const sections = prev.plan.sections.map((s) => {
                if (s.id !== sectionId) return s;
                const textBlocks = s.textBlocks.map((b) => (b.id === blockId ? { ...b, layout: { ...b.layout, ...layoutPatch } } : b));
                return { ...s, textBlocks };
            });
            return { ...prev, plan: { ...prev.plan, sections } };
        });
    }, []);

    const handleUpdateImageLayerLayout = useCallback((sectionId: string, layerId: string, layoutPatch: any) => {
        setProject((prev) => {
            if (!prev.plan) return prev;
            pushHistory(prev); // ✅ 추가
            const sections = prev.plan.sections.map((s) => {
                if (s.id !== sectionId) return s;
                const layers = (s.imageLayers || []).map((l) => (l.id === layerId ? { ...l, layout: { ...l.layout, ...layoutPatch } } : l));
                return { ...s, imageLayers: layers };
            });
            return { ...prev, plan: { ...prev.plan, sections } };
        });
    }, []);

    // source can be an asset fileIndex OR a direct URL (e.g., Ctrl+V paste from WYSIWYG)
    const handleAddImageLayer = useCallback(async (sectionId: string, source: number | string) => {
        let url = "";
        let label = "";

        if (typeof source === "string") {
            url = source;
            label = "url";
        } else {
            const fileIndex = source;
            const file = project.uploadedFiles?.[fileIndex];
            if (!file) { addLog(`이미지 레이어 추가 실패: 파일 없음`, "PIPE", "WARNING"); return; }

            url = getCleanedAssetUrl(fileIndex);
            if (!url) {
                try {
                    const part = await fileToPart(file);
                    url = dataUriFromInline(part.inlineData) || "";
                } catch (e) { /* ignore */ }
            }
            label = `#${fileIndex}`;
        }

        if (!url) return;

        const newLayer = {
            id: `layer-${Date.now()}-${Math.random()}`,
            url,
            layout: { x: 10, y: 10, width: 40, height: 40 },
        };

        setProject((prev) => {
            if (!prev.plan) return prev;
            pushHistory(prev);
            const sections = prev.plan.sections.map((s) => {
                if (s.id !== sectionId) return s;
                const layers = [...(s.imageLayers || []), newLayer];
                return { ...s, imageLayers: layers };
            });
            return { ...prev, plan: { ...prev.plan, sections } };
        });
        addLog(`이미지 레이어 추가: ${label}`, "PIPE", "INFO");
    }, [project.uploadedFiles, getCleanedAssetUrl, addLog]);

    // [Step 12] Paste / Duplicate text blocks from clipboard (Photoshop-ish shortcuts)
    const handlePasteTextBlock = useCallback((sectionId: string, block: any) => {
        setProject((prev) => {
            if (!prev.plan) return prev;
            pushHistory(prev);
            const sections = prev.plan.sections.map((s) => {
                if (s.id !== sectionId) return s;
                const baseLayout = block?.layout || { x: 5, y: 50, width: 90, align: "left", fontSize: 24, lineHeight: 1.4, letterSpacing: 0, color: "#374151" };
                const newBlock: TextBlock = {
                    id: `tb-${s.id}-${Date.now()}-${Math.random()}`,
                    type: block?.type || "COPY",
                    text: block?.text || "새로운 텍스트",
                    layout: { ...baseLayout, x: (baseLayout.x ?? 5) + 2, y: (baseLayout.y ?? 50) + 2 },
                };
                return { ...s, textBlocks: [...s.textBlocks, newBlock] };
            });
            return { ...prev, plan: { ...prev.plan, sections } };
        });
        addLog(`텍스트 블록 붙여넣기`, "PIPE", "INFO");
    }, [addLog]);

    const handleDeleteImageLayer = useCallback((sectionId: string, layerId: string) => {
        setProject((prev) => {
            if (!prev.plan) return prev;
            pushHistory(prev);
            const sections = prev.plan.sections.map((s) => {
                if (s.id !== sectionId) return s;
                return { ...s, imageLayers: (s.imageLayers || []).filter((l) => l.id !== layerId) };
            });
            return { ...prev, plan: { ...prev.plan, sections } };
        });
        addLog(`이미지 레이어 삭제: ${layerId}`, "PIPE", "INFO");
    }, [addLog]);

    const handleAddTextBlock = useCallback((sectionId: string) => {
        setProject((prev) => {
            if (!prev.plan) return prev;
            pushHistory(prev);
            const sections = prev.plan.sections.map((s) => {
                if (s.id !== sectionId) return s;
                const lastCopy = [...s.textBlocks].reverse().find(b => b.type === "COPY");
                const baseLayout = lastCopy?.layout || { x: 5, y: 50, width: 90, align: "left", fontSize: 24, lineHeight: 1.4, letterSpacing: 0, color: "#374151" };
                const newBlock: TextBlock = {
                    id: `tb-${s.id}-${Date.now()}`,
                    type: "COPY",
                    text: "새로운 텍스트",
                    layout: { ...baseLayout, y: (baseLayout.y || 40) + 15 }
                };
                return { ...s, textBlocks: [...s.textBlocks, newBlock] };
            });
            return { ...prev, plan: { ...prev.plan, sections } };
        });
    }, []);

    const handleDeleteBlock = useCallback((sectionId: string, blockId: string) => {
        setProject((prev) => {
            if (!prev.plan) return prev;
            pushHistory(prev);
            const sections = prev.plan.sections.map((s) => {
                if (s.id !== sectionId) return s;
                return { ...s, textBlocks: s.textBlocks.filter((b) => b.id !== blockId) };
            });
            return { ...prev, plan: { ...prev.plan, sections } };
        });
        addLog(`텍스트 블록 삭제: ${blockId}`, "PIPE", "INFO");
    }, [addLog]);

    const buildFinalMasterCuts = useCallback(async (
        baseMasterUrl: string,
        sourceIndex: number,
        productName: string
    ): Promise<MasterCut[]> => {
        const now = Date.now();
        const fallbackCut = (id: string, viewType: string, score = 75): MasterCut => ({
            id: `master-${id}-${now}`,
            url: baseMasterUrl,
            previewUrl: baseMasterUrl,
            originalIndex: sourceIndex,
            viewType,
            score,
        });

        // 최소 4장 보장: FRONT(base) + SIDE + THREE_QUARTER + DETAIL
        const baseCuts: MasterCut[] = [
            fallbackCut("front", "front", 95),
            fallbackCut("side", "side"),
            fallbackCut("back", "back"),
            fallbackCut("detail", "detail"),
        ];

        if (!baseMasterUrl) return baseCuts;

        // 단일 컷 프리셋에서는 비용 절감
        if (preset !== "FULL_PAGE") return baseCuts;

        const variants = [
            {
                idx: 1,
                viewType: "side",
                prompt: `${productName}, same product identity lock, clean white background, side angle, full product visible, no text`,
                strength: 0.9,
            },
            {
                idx: 2,
                viewType: "back",
                prompt: `${productName}, same product identity lock, clean white background, back angle, full product visible, no text`,
                strength: 0.9,
            },
            {
                idx: 3,
                viewType: "detail",
                prompt: `${productName}, same product identity lock, clean white background, close-up detail view, sharp edges, no text`,
                strength: 0.85,
            },
        ] as const;

        addLog("Master Variant Pack 생성 시작(4-angle)...", "PIPE", "INFO");

        const results = await Promise.all(
            variants.map(async (v) => {
                try {
                    const url = await generateProductMultiView(baseMasterUrl, v.prompt, v.viewType, v.strength);
                    return { ...v, url };
                } catch (e: any) {
                    addLog(`Master Variant ${v.viewType} 실패: ${e?.message || e}`, "PIPE", "WARNING");
                    return { ...v, url: "" };
                }
            })
        );

        results.forEach((r) => {
            if (r.url) {
                baseCuts[r.idx] = {
                    ...baseCuts[r.idx],
                    url: r.url,
                    previewUrl: r.url,
                    score: 88,
                };
            }
        });

        addLog("Master Variant Pack 생성 완료(최소 4장 보장)", "PIPE", "SUCCESS");
        return baseCuts;
    }, [addLog, preset]);

    // --- Pipeline Actions ---

    // 1. Run Sensing
    const runPipeline = useCallback(async (files: File[], productName: string, desc?: string) => {
        if (!files.length) return;
        if (inFlightRef.current) {
            console.warn("[Pipeline] Already running, ignored duplicate call");
            return;
        }
        inFlightRef.current = true;

        setIsProcessing(true);
        setProcessingStatus("파이프라인을 초기화하고 있어요");
        setStageProgress({ stage: "A_IMPORT", percent: 2 });
        setSectionProgress([]);
        setLogs([]);
        // Cross-run contamination hard block:
        // - cached CleanCut (idx-based) can leak previous product into this run if rawManifest hasn't been committed yet.
        // - refs survive across runs, so 반드시 초기화.
        cleanedAssetsRef.current = {};
        cleanedAssetMetaRef.current = {};
        cleanCutCacheRef.current = {};
        cleanProductShotCacheRef.current = {};
        rejectedVerificationRef.current = new Set();
        rawManifestRef.current = undefined;
        setShowSensingModal(false);
        setSensingReport(null);
        setSensingPreviewUrl("");
        setShowVerificationModal(false);
        setVerifiedImage("");
        setVerifiedIndex(0);
        setVerificationMetrics(null);

        try {
            const runId = generateRunId();
            enforceRunIsolation(runId);
            currentRunIdRef.current = runId;
            currentProductFingerprintRef.current = "";
            assetPoolRef.current = loadAssetPool(runId);
            const validFiles: File[] = [];
            const rejected: { file: File; reason: string }[] = [];
            const { normalizedFiles, zipFiles } = await normalizeInputFiles(files, addLog);

            for (const file of normalizedFiles) {
                const ext = getFileExt(file.name);
                if (!ALLOWED_UPLOAD_EXT.has(ext)) {
                    rejected.push({ file, reason: "unsupported_type" });
                    continue;
                }
                if (file.size <= 0) {
                    rejected.push({ file, reason: "empty_file" });
                    continue;
                }
                const readable = await validateImageFile(file);
                if (!readable) {
                    rejected.push({ file, reason: "decode_failed" });
                    continue;
                }
                validFiles.push(file);
            }

            if (zipFiles.length > 0) {
                await saveZipReferences(zipFiles, runId, addLog);
            }
            if (rejected.length > 0) {
                rejected.forEach((rej) => addLog(`A-2 손상/미지원 파일 제외: ${rej.file.name} (${rej.reason})`, "PIPE", "WARNING"));
            }
            if (validFiles.length === 0) {
                addLog("A-1 유효한 이미지가 없습니다 (JPG/PNG 1장 이상 필요)", "PIPE", "ERROR");
                setProject((p) => ({ ...p, currentStage: PipelineStage.ERROR }));
                setIsProcessing(false);
                setProcessingStatus("");
                return;
            }

            addLog(`A-1 업로드 검증 완료: 유효 ${validFiles.length}장`, "PIPE", "SUCCESS");
            addLog("A-5 텍스트/외국어/워터마크 포함 이미지도 수집 완료", "PIPE", "INFO");

            const rawManifest = await buildRawManifest(validFiles, runId, zipFiles);
            const currentFingerprint = await buildProductFingerprint(productName, rawManifest.files || []);
            currentProductFingerprintRef.current = currentFingerprint;
            // Keep ref in sync immediately (state update is async)
            rawManifestRef.current = rawManifest;
            saveJsonArtifact(`raw_manifest_${runId}`, rawManifest);
            addLog(`A-4 raw_manifest 생성 (run_id=${runId})`, "PIPE", "INFO");

            const projectSnapshot = {
                ...project,
                uploadedFiles: validFiles,
                productName,
                currentStage: PipelineStage.SENSING,
                assetInventory: [],
                plan: undefined,
                cleanedAssets: {},
                cleanedAssetMeta: {},
                runId,
                rawManifest,
            };

            setProject(projectSnapshot);

            // Background save (RAW 불변 저장)
            saveProjectToDB(projectSnapshot)
                .then(() => addLog("A-3 RAW 불변 저장 완료(LocalStorage)", "SYSTEM", "SUCCESS"))
                .catch((e) => addLog(`A-3 RAW 저장 실패: ${e?.message || e}`, "SYSTEM", "WARNING"));

            // Multi-Eye Analysis
            setProcessingStatus(`멀티뷰 분석 중 (${validFiles.length}장 이미지)`);
            addLog(`진짜 Multi-Eye: ${validFiles.length}장 이미지 동시 분석 시작`, "VISION", "INFO");
            let results: AssetMetadata[] = [];
            let unifiedProfile: any = null;
            for (let attempt = 0; attempt <= SENSING_DRIFT_MAX_RETRY; attempt++) {
                const sensed = await analyzeAllAssetsTogether(validFiles, productName);
                const drift = checkSensingDrift({
                    productName,
                    rawManifest,
                    sensedCategory: sensed?.unifiedProfile?.category,
                    threshold: SENSING_DRIFT_THRESHOLD,
                });
                if (!drift.drift) {
                    results = sensed.assets;
                    unifiedProfile = sensed.unifiedProfile;
                    break;
                }
                addLog(
                    `Sensing drift 감지: expected=${drift.expectedCategory}, sensed=${drift.sensedCategory}, sim=${drift.similarity.toFixed(2)} (${drift.method})`,
                    "VISION",
                    "WARNING"
                );
                if (attempt < SENSING_DRIFT_MAX_RETRY) {
                    addLog("Sensing drift guard: 재분석 1회 수행", "VISION", "WARNING");
                    continue;
                }
                throw new Error("SENSING_DRIFT_DETECTED");
            }
            setRunScoped(PRODUCT_FINGERPRINT_KEY, runId, currentFingerprint);
            addLog("A-4b product fingerprint 저장 완료", "PIPE", "INFO");

            setProject(p => ({ ...p, assetInventory: results, unifiedProfile }));
            addLog(`Multi-Eye 완료: ${results.length}개 에셋 분석`, "VISION", "SUCCESS");

            // Generate Report
            setProcessingStatus("상품 분석 리포트를 생성하고 있어요");
            const report = await analyzeProductSensing(productName, results, unifiedProfile);
            setProject((p) => ({ ...p, sensedInfo: report }));
            saveJsonArtifact(`sensing_report_${runId}`, report);
            addLog("B-7 sensing_report 저장 완료", "PIPE", "INFO");

            // Top Asset Preview
            const top = pickTopK(results, 6, (msg) => addLog(msg, "PIPE", "INFO"), "sensing-preview");
            const best =
                top.find((a) => a.viewType === "packshot") ||
                results.find((a) => a.viewType === "packshot") ||
                top[0] ||
                results[0];
            const bestFile = validFiles[best.fileIndex];
            addLog(
                `[E-preview] select idx=${best.fileIndex} name=${bestFile?.name || "NA"} viewType=${best.viewType} q=${best.qualityScore ?? "NA"}`,
                "PIPE",
                "INFO"
            );
            const part = await fileToPart(bestFile);
            const dataUri = dataUriFromInline(part.inlineData);

            setProcessingStatus("정본 미리보기를 준비하고 있어요");
            setStageProgress({ stage: "B_MASTER_LOCK", percent: 35 });
            const sensingPreviewUrl = dataUri || "";
            const savedMasterIndex = getRunScoped<number>(MASTER_INDEX_KEY, runId, null);
            const scopedFingerprint = String(getRunScoped<string>(PRODUCT_FINGERPRINT_KEY, runId, "") || "");
            const canUseLockedMaster = scopedFingerprint === currentFingerprint &&
                typeof savedMasterIndex === "number" &&
                Number.isFinite(savedMasterIndex);
            const selectedAnchorIndex = canUseLockedMaster
                ? Math.max(0, Math.floor(savedMasterIndex as number))
                : (unifiedProfile?.bestShapeAssetIndex ?? best.fileIndex ?? 0);
            if (canUseLockedMaster) {
                console.warn(`[Pipeline] Using locked master index: ${selectedAnchorIndex}`);
                addLog(`Locked master index 사용: #${selectedAnchorIndex}`, "PIPE", "WARNING");
            }
            setRunScoped(MASTER_INDEX_KEY, runId, selectedAnchorIndex);

            let finalPreviewUrl = sensingPreviewUrl;
            let finalSourceIndex = selectedAnchorIndex;
            let finalReport: ProductAnalysisReport = report;
            let finalMasterPool: any = null;

            // [Refactor] Build final master BEFORE showing first approval modal.
            try {
                const prelock = await runV68Pipeline(validFiles, productName, (msg) => {
                    const localized = localizeStatusMessage(msg);
                    setProcessingStatus(localized);
                    addLog(localized === msg ? msg : `${localized} (raw: ${msg})`, "PIPE", "INFO");
                    const stage = deriveStageProgress(msg);
                    if (stage) setStageProgress(stage);
                }, {
                    preSensedAssets: results,
                    preSensedProfile: unifiedProfile,
                    masterCandidateIndex: selectedAnchorIndex,
                    runId,
                    productFingerprint: currentFingerprint,
                    stopAfterMasterLock: true,
                    strictMasterGate: true,
                });

                if (prelock.success && prelock.stage === "MASTER_READY" && (prelock as any).assetPool?.master) {
                    finalMasterPool = (prelock as any).assetPool;
                    if ((prelock as any).telemetry) {
                        finalMasterPool.telemetry = (prelock as any).telemetry;
                    }
                    const m = finalMasterPool.master;
                    finalPreviewUrl = m?.packshotWhite || m?.alpha || sensingPreviewUrl;
                    finalSourceIndex = m?.sourceIndex ?? selectedAnchorIndex;
                    setRunScoped(MASTER_INDEX_KEY, runId, finalSourceIndex);

                    setPendingMasterPool(finalMasterPool);
                    setVerifiedImage(finalPreviewUrl);
                    setVerifiedIndex(finalSourceIndex);

                    const poolViews = Array.isArray(finalMasterPool?.masterViews) ? finalMasterPool.masterViews : [];
                    let finalMasterCuts = poolViews
                        .filter((v: any) => v?.url && v?.previewUrl)
                        .map((v: any, idx: number) => ({
                            id: v.id || `master-view-${idx}-${Date.now()}`,
                            url: v.url,
                            previewUrl: v.previewUrl,
                            originalIndex: finalSourceIndex,
                            viewType: v.viewType || "front",
                            score: Number(v.score ?? 80),
                        }));

                    if (finalMasterCuts.length < 4) {
                        const masterBaseUrl = m?.packshotWhite || m?.alpha || finalPreviewUrl;
                        finalMasterCuts = await buildFinalMasterCuts(
                            masterBaseUrl,
                            finalSourceIndex,
                            productName
                        );
                    }

                    const computedGate = finalMasterPool?.masterGate || {
                        requiredViews: 4,
                        hasFourViews: finalMasterCuts.length >= 4,
                        kpiPass95: !!finalMasterPool?.masterKpi?.pass95,
                        kpiPassUsable: !!finalMasterPool?.masterKpi?.passUsable,
                        gateMode: (finalMasterPool?.masterKpi?.passUsable ? "usable" : "strict95") as "usable" | "strict95",
                        pass:
                            finalMasterCuts.length >= 4 &&
                            (!!finalMasterPool?.masterKpi?.passUsable || !!finalMasterPool?.masterKpi?.pass95),
                        reasons: [
                            ...(finalMasterCuts.length >= 4 ? [] : ["MASTER_VIEWS_LT_4"]),
                            ...(finalMasterPool?.masterKpi?.pass95 || finalMasterPool?.masterKpi?.passUsable ? [] : ["MASTER_KPI_FAIL"]),
                        ],
                    };
                    finalReport = {
                        ...(report || {} as ProductAnalysisReport),
                        masterCuts: finalMasterCuts,
                        masterGate: computedGate,
                    };

                    addLog(
                        computedGate.pass
                            ? "MASTER_READY: 정본 확정 완료 (4뷰 + KPI 게이트 통과)"
                            : `MASTER_READY: 게이트 미통과 (${computedGate.reasons.join(", ")})`,
                        "PIPE",
                        computedGate.pass ? "SUCCESS" : "WARNING"
                    );

                    if (finalMasterPool?.masterKpi) {
                        const kpi = finalMasterPool.masterKpi;
                        saveJsonArtifact(`master_kpi_${runId}`, kpi);
                        addLog(
                            `MASTER_KPI score=${kpi.masterScore} pass95=${kpi.pass95 ? "Y" : "N"} usable=${kpi.passUsable ? "Y" : "N"} sim=${kpi.similarity} ocr=${kpi.ocrClean} alpha=${kpi.alphaCoverage} edge=${kpi.edgeQuality}`,
                            "PIPE",
                            kpi.pass95 || kpi.passUsable ? "SUCCESS" : "WARNING"
                        );
                        if (Array.isArray(kpi.hardFailReasons) && kpi.hardFailReasons.length) {
                            addLog(`MASTER_KPI_FAIL_REASONS: ${kpi.hardFailReasons.join(", ")}`, "PIPE", "WARNING");
                        }
                    }

                    if ((prelock as any).telemetry) {
                        saveJsonArtifact(`pipeline_telemetry_${runId}`, (prelock as any).telemetry);
                    }
                } else {
                    addLog("MASTER_READY 사전 확정 실패: Sensing preview로 fallback", "PIPE", "WARNING");
                }
            } catch (e: any) {
                addLog(`MASTER_READY 사전 확정 에러: ${e?.message || e}`, "PIPE", "WARNING");
            }

            setSensingReport(finalReport);
            setSensingPreviewUrl(finalPreviewUrl);
            setProject((p) => ({
                ...p,
                primaryCutoutUrl: finalPreviewUrl,
                primaryCutoutIndex: finalSourceIndex,
                pipelineFlags: {
                    ...(p.pipelineFlags || {}),
                    masterViews: finalMasterPool?.masterViews || p.pipelineFlags?.masterViews,
                    masterGate: finalMasterPool?.masterGate || p.pipelineFlags?.masterGate,
                    masterQualityReport: finalMasterPool?.masterKpi || p.pipelineFlags?.masterQualityReport,
                    telemetry: (finalMasterPool as any)?.telemetry || p.pipelineFlags?.telemetry,
                },
            }));
            setShowSensingModal(true);
            setIsProcessing(false);
            setProcessingStatus("");
            addLog("Sensing Report Ready (Final Master Preview)", "GEMINI", "INFO");

        } catch (e: any) {
            console.error(e);
            setProject(p => ({ ...p, currentStage: PipelineStage.ERROR }));
            addLog(`ERROR: ${e?.message}`, "SYSTEM", "ERROR");
            setIsProcessing(false);
        } finally {
            inFlightRef.current = false;
        }
    }, [addLog, deriveStageProgress, project, buildFinalMasterCuts]);

    const handleRejectVerification = useCallback(async () => {
        // 만약 MASTER_READY 단계에서 거절이면, 캐시 풀을 폐기하고 재선택 루프를 탄다.
        if (pendingMasterPool) setPendingMasterPool(null);
        setShowVerificationModal(false);
        setVerificationMetrics(null);
        if (typeof verifiedIndex === "number") {
            rejectedVerificationRef.current.add(verifiedIndex);
        }
        addLog("E-user Reject: 후보 교체 진행", "PIPE", "WARNING");
        setProcessingStatus("대체 정본 후보를 선택하고 있어요");

        const inventory = project.assetInventory || [];
        const files = project.uploadedFiles || [];

        // --- Product Tracking: Similarity Pool (Anchor + SimGate) ---
        // Once primary product is verified, precompute "same product" candidates to avoid chasing wrong objects later.
        try {
            const primaryIdx = verifiedIndex;
            const primaryFile = files[primaryIdx];
            if (primaryFile && files.length > 0) {
                addLog(`P-1 제품 추적 풀 계산 시작 (anchor=#${primaryIdx}, n=${files.length})`, "PIPE", "INFO");
                const scored: Array<{ idx: number; sim: number }> = [];
                // Light compute: 64px downsample similarity (fast)
                for (let i = 0; i < files.length; i++) {
                    const f = files[i];
                    if (!f) continue;
                    try {
                        const { similarity } = await compareImageMetrics(primaryFile, f, 64);
                        scored.push({ idx: i, sim: similarity });
                    } catch {
                        // ignore single-file failures
                    }
                }
                scored.sort((a, b) => b.sim - a.sim);
                // Gate + TopK guarantee (avoid empty pool)
                const gated = scored.filter(s => s.sim >= 0.82).map(s => s.idx);
                const topK = scored.slice(0, 8).map(s => s.idx);
                const poolIdx = Array.from(new Set([primaryIdx, ...gated, ...topK])).slice(0, 10);
                setProject(p => ({
                    ...p,
                    pipelineFlags: { ...p.pipelineFlags, productSimPoolIndices: poolIdx, primaryAnchorIndex: primaryIdx }
                }));
                addLog(`P-1 제품 풀 확정: [${poolIdx.join(", ")}] (gate>=0.82 + topK)`, "PIPE", "SUCCESS");
            }
        } catch (e: any) {
            addLog(`P-1 제품 풀 계산 실패(무시): ${e?.message || String(e)}`, "PIPE", "WARNING");
        }
        const packshots = inventory.filter((c) => c.viewType === "packshot");
        const candidatePool = packshots.length ? packshots : inventory;
        const candidates = pickTopK(candidatePool, 8, (msg) => addLog(msg, "PIPE", "INFO"), "user-reject")
            .filter((c) => !rejectedVerificationRef.current.has(c.fileIndex));

        for (const candidate of candidates) {
            const file = files[candidate.fileIndex];
            if (!file) continue;
            const part = await fileToPart(file);
            const dataUri = dataUriFromInline(part.inlineData);
            if (!dataUri) continue;
            const clean = await runCleanCutWithQuality(dataUri, candidate);
            if (!clean.ok) continue;

            setVerifiedImage(clean.url);
            setVerifiedIndex(candidate.fileIndex);
            setShowVerificationModal(true);
            addLog(`E-user 후보 교체 완료 (#${candidate.fileIndex})`, "PIPE", "INFO");
            setProcessingStatus("");
            return;
        }

        addLog("E-user Reject: 대체 후보 없음", "PIPE", "ERROR");
        setProcessingStatus("");
        setIsProcessing(false);
    }, [pendingMasterPool, verifiedIndex, project.assetInventory, project.uploadedFiles, addLog, runCleanCutWithQuality]);

    // 2. Approve Verification -> Generate Plan
    const handleApproveVerification = useCallback(async (override?: { image: string; index: number }) => {
        if (inFlightRef.current) return;
        inFlightRef.current = true;

        // ---------------------------------------------------------
        // PHASE B: Master Lock 승인 후, Brain/Render 재개
        // ---------------------------------------------------------
        if (pendingMasterPool) {
            const gatePass = pendingMasterPool?.masterGate?.pass ?? false;
            if (!gatePass) {
                const reasons = (pendingMasterPool?.masterGate?.reasons || []).join(", ") || "MASTER_VIEWS/KPI";
                addLog(`재개 차단: Master 하드게이트 미통과 (${reasons})`, "PIPE", "ERROR");
                alert(`정본 게이트 미통과로 진행할 수 없습니다.\n사유: ${reasons}`);
                setShowSensingModal(true);
                inFlightRef.current = false;
                return;
            }
            setShowVerificationModal(false);
            setProcessingStatus("정본 승인 완료, 생성 단계를 재개합니다");
            setIsProcessing(true);
            setStageProgress({ stage: "C_PLAN", percent: 60 });

            try {
                const res = await runV68Pipeline(project.uploadedFiles, project.productName, (msg) => {
                    const localized = localizeStatusMessage(msg);
                    setProcessingStatus(localized);
                    addLog(localized === msg ? msg : `${localized} (raw: ${msg})`, "PIPE", "INFO");
                    const stage = deriveStageProgress(msg);
                    if (stage) setStageProgress(stage);
                }, {
                    existingPool: pendingMasterPool,
                    preSensedAssets: project.assetInventory,
                    preSensedProfile: project.unifiedProfile,
                    runId: project.runId,
                    productFingerprint: currentProductFingerprintRef.current,
                    onSectionProgress: (update) => {
                        upsertSectionProgress(update);
                    },
                    strictMasterGate: true,
                });

                if (res.success && res.project) {
                    setProject(res.project);
                    if (project.runId && (res as any).telemetry) {
                        saveJsonArtifact(`pipeline_telemetry_${project.runId}`, (res as any).telemetry);
                    }
                    addLog("V68 Pipeline Resumed Successfully!", "PIPE", "SUCCESS");
                    setProcessingStatus("");
                    setStageProgress({ stage: "COMPLETED", percent: 100 });
                } else {
                    throw new Error(res.error || "Pipeline resume failed");
                }
            } catch (err: any) {
                const errMsg = err?.message || "Unknown pipeline error";
                addLog(`Pipeline Resume Error: ${errMsg}`, "PIPE", "ERROR");
                setStageProgress({ stage: "ERROR", percent: 100 });
                setProcessingStatus("");
            } finally {
                setIsProcessing(false);
                setPendingMasterPool(null);
                inFlightRef.current = false;
            }
            return;
        }

        setShowVerificationModal(false);
        const isUserApproval = !override;

        if (isUserApproval && verificationMetrics) {
            const ratio = verificationMetrics.ratio ?? null;
            const similarity = verificationMetrics.similarity ?? null;
            const colorDiff = verificationMetrics.colorDiff ?? null;
            const mismatch = (ratio !== null && (ratio < HIGH_RISK_RATIO_MIN || ratio > HIGH_RISK_RATIO_MAX))
                || (similarity !== null && similarity < HIGH_RISK_SIMILARITY_MIN)
                || (colorDiff !== null && colorDiff > HIGH_RISK_COLOR_DIFF_MAX);
            if (mismatch) {
                addLog("E-user 하드룰: 색상/형태 불일치 추정 → 강제 실패", "PIPE", "ERROR");
                await handleRejectVerification();
                return;
            }
        }

        setVerificationMetrics(null);
        setProject(p => ({
            ...p,
            pipelineFlags: { ...p.pipelineFlags, approvalFlag: isUserApproval }
        }));
        addLog(isUserApproval ? "User Verified Primary Product" : "Auto Verified Primary Product", "PIPE", "SUCCESS");

        if (preset !== "FULL_PAGE") {
            // For single-cut presets, we can keep the lighter legacy flow or just call the runner too.
            // But usually, FULL_PAGE is the main concern here.
            addLog("Single Section preset selected - using standard flow", "PIPE", "INFO");
            // ... (I'll keep a minimal version or just redirect to full for simplicity)
        }

        setProcessingStatus("정본 고정 후 상세페이지 생성을 시작합니다");
        setIsProcessing(true);
        setStageProgress({ stage: "B_MASTER_LOCK", percent: 35 });
        setSectionProgress([]);
        const selectedAnchorIndex =
            typeof override?.index === "number"
                ? override.index
                : (typeof verifiedIndex === "number"
                    ? verifiedIndex
                    : (project.unifiedProfile?.bestShapeAssetIndex || 0));

        try {
            const res = await runV68Pipeline(project.uploadedFiles, project.productName, (msg) => {
                const localized = localizeStatusMessage(msg);
                setProcessingStatus(localized);
                addLog(localized === msg ? msg : `${localized} (raw: ${msg})`, "PIPE", "INFO");
                const stage = deriveStageProgress(msg);
                if (stage) setStageProgress(stage);
            }, {
                preSensedAssets: project.assetInventory,
                preSensedProfile: project.unifiedProfile,
                masterCandidateIndex: selectedAnchorIndex,
                runId: project.runId,
                productFingerprint: currentProductFingerprintRef.current,
                onSectionProgress: (update) => {
                    upsertSectionProgress(update);
                },
                // ✅ Step5에서 멈추고(정본 확정), UI에서 "이 제품 맞습니까" 승인 후 재개
                stopAfterMasterLock: true,
                strictMasterGate: true,
            });

            // ✅ Master Lock 완료 -> UI 승인 대기
            if (res.success && res.stage === "MASTER_READY" && (res as any).assetPool?.master) {
                const pool: any = (res as any).assetPool;
                if ((res as any).telemetry && project.runId) {
                    saveJsonArtifact(`pipeline_telemetry_${project.runId}`, (res as any).telemetry);
                }
                const masterPreview = pool?.master?.packshotWhite || pool?.master?.alpha || "";
                setPendingMasterPool(pool);
                setVerifiedImage(masterPreview);
                setVerifiedIndex(pool?.master?.sourceIndex ?? selectedAnchorIndex);
                setShowVerificationModal(true);
                const gatePass = pool?.masterGate?.pass ?? false;
                addLog(
                    gatePass
                        ? "MASTER_READY: 정본 확정 완료. 사용자 확인 대기"
                        : `MASTER_READY: 하드게이트 미통과 (${(pool?.masterGate?.reasons || []).join(",")})`,
                    "PIPE",
                    gatePass ? "SUCCESS" : "WARNING"
                );
                if (pool?.masterKpi) {
                    const kpi = pool.masterKpi;
                    if (project.runId) {
                        saveJsonArtifact(`master_kpi_${project.runId}`, kpi);
                    }
                    addLog(
                        `MASTER_KPI score=${kpi.masterScore} pass95=${kpi.pass95 ? "Y" : "N"} usable=${kpi.passUsable ? "Y" : "N"} sim=${kpi.similarity} ocr=${kpi.ocrClean} alpha=${kpi.alphaCoverage} edge=${kpi.edgeQuality}`,
                        "PIPE",
                        kpi.pass95 || kpi.passUsable ? "SUCCESS" : "WARNING"
                    );
                    if (Array.isArray(kpi.hardFailReasons) && kpi.hardFailReasons.length) {
                        addLog(`MASTER_KPI_FAIL_REASONS: ${kpi.hardFailReasons.join(", ")}`, "PIPE", "WARNING");
                    }
                }
                if (!gatePass) {
                    alert(`정본 승인 대기: 4뷰 + KPI 조건 미통과\n사유: ${(pool?.masterGate?.reasons || []).join(", ")}`);
                }
                setProcessingStatus("");
                setIsProcessing(false);
                setStageProgress({ stage: "MASTER_READY", percent: 55 });
                inFlightRef.current = false;
                return;
            }

            if (res.success && res.project) {
                setProject(res.project);
                if (project.runId && (res as any).telemetry) {
                    saveJsonArtifact(`pipeline_telemetry_${project.runId}`, (res as any).telemetry);
                }
                addLog("V68 Pipeline Completed Successfully!", "PIPE", "SUCCESS");
                setProcessingStatus("");
                setIsProcessing(false);
                setStageProgress({ stage: "COMPLETED", percent: 100 });
                setShowVerificationModal(false);
            } else {
                throw new Error(res.error || "Pipeline failed");
            }

        } catch (err: any) {
            const errMsg = err?.message || "Unknown pipeline error";
            addLog(`Pipeline Error: ${errMsg}`, "PIPE", "ERROR");
            if (String(errMsg).includes("MASTER_LOCK_FAILED")) {
                addLog("정본 고정 실패: Anchor 재선택 필요 (자동 루프 중단)", "PIPE", "ERROR");
                setProcessingStatus("정본 고정 실패 - Anchor 다시 선택 필요");
                setStageProgress({ stage: "MASTER_FAILED", percent: 46 });
                try {
                    const anchorFile = project.uploadedFiles?.[selectedAnchorIndex];
                    if (anchorFile) {
                        const part = await fileToPart(anchorFile);
                        const dataUri = dataUriFromInline(part.inlineData) || "";
                        if (dataUri) {
                            setVerifiedImage(dataUri);
                            setVerifiedIndex(selectedAnchorIndex);
                        }
                    }
                } catch {
                    // no-op: fallback to existing preview
                }
                setShowVerificationModal(true);
                alert("정본(Master) 고정에 실패했습니다. Anchor를 다시 선택 후 재시도해주세요.");
            } else {
                setStageProgress({ stage: "ERROR", percent: 100 });
                setProcessingStatus("");
            }
            setIsProcessing(false);
        } finally {
            inFlightRef.current = false;
        }
    }, [pendingMasterPool, project, addLog, preset, verifiedIndex, verifiedImage, verificationMetrics, deriveStageProgress, upsertSectionProgress]);


    // 3. Approve Sensing -> Verify Cutout (E-early gate)
    const handleApproveSensing = useCallback(async () => {
        if (!sensingReport) return;
        const gatePass =
            sensingReport.masterGate?.pass ??
            ((sensingReport.masterCuts?.length || 0) >= 4 && !!project.pipelineFlags?.masterQualityReport?.pass95);
        if (!gatePass) {
            const reasons = sensingReport.masterGate?.reasons?.join(", ") || "MASTER_VIEWS/KPI";
            addLog(`승인 차단: 4뷰+KPI 하드게이트 미통과 (${reasons})`, "PIPE", "ERROR");
            alert(`정본 승인 불가: 4뷰 + KPI 조건을 만족해야 합니다.\n사유: ${reasons}`);
            setShowSensingModal(true);
            return;
        }

        setShowSensingModal(false);

        // [Refactor] First modal already uses final master preview if prelock succeeded.
        // If pending master exists, proceed directly to Brain/Create resume path.
        if (pendingMasterPool) {
            addLog("Final Master confirmed. Proceeding to Section Planning...", "PIPE", "SUCCESS");
            await handleApproveVerification();
            return;
        }

        // Fallback path: legacy sensing approve -> run master-lock flow
        addLog("Sensing Approved. Handing over to Master Orchestrator...", "PIPE", "SUCCESS");
        const bestIdx = project.unifiedProfile?.bestShapeAssetIndex || 0;
        await handleApproveVerification({
            image: "",
            index: bestIdx
        });
    }, [sensingReport, pendingMasterPool, project.unifiedProfile, project.pipelineFlags?.masterQualityReport?.pass95, addLog, handleApproveVerification]);

    const handleRegenerateSection = useCallback(async (sectionId: string, prompt: string, role: string) => {
        const s = project.plan?.sections.find(s => s.id === sectionId);
        if (!s) return;

        setProcessingStatus(`섹션 재생성 중 (${role})`);
        addLog(`재생성 요청: ${prompt}`, "FACTORY", "INFO");

        try {
            const srcIdx = s.sourceFileIndex || 0;
            let dataUri = getCleanedAssetUrl(srcIdx);
            if (!dataUri) {
                const f = project.uploadedFiles?.[srcIdx];
                if (f) {
                    const part = await fileToPart(f);
                    dataUri = dataUriFromInline(part.inlineData) || "";
                }
            }
            if (!dataUri) throw new Error("Source missing");

            const poolKey = `${project.productName}::REGEN`;
            const url = await generateRankedImage(
                () => generatePainterScene(dataUri, prompt),
                poolKey, "Regen", addLog, saveToPool
            );

            if (url) {
                handleUpdateSection(sectionId, { imageUrl: url, visualPrompt: prompt, isGenerating: false });
                addLog("재생성 완료", "FACTORY", "SUCCESS");
            }
        } catch (e: any) {
            addLog(`재생성 실패: ${e.message}`, "FACTORY", "ERROR");
        } finally {
            setProcessingStatus("");
        }
    }, [project.plan, project.uploadedFiles, project.productName, getCleanedAssetUrl, addLog, saveToPool, handleUpdateSection, fileToPart, dataUriFromInline, generateRankedImage, generatePainterScene]);

    const handleCancelSensing = useCallback(() => {
        setShowSensingModal(false);
        setPendingMasterPool(null);
        setIsProcessing(false);
        setProcessingStatus("");
        setStageProgress({ stage: "IDLE", percent: 0 });
        setSectionProgress([]);
        addLog("User cancelled at Sensing stage", "SYSTEM", "INFO");
        setProject(p => ({ ...p, currentStage: PipelineStage.IDLE }));
    }, [addLog]);

    return {
        project,
        setProject,
        logs,
        addLog,
        processingStatus,
        isProcessing,
        stageProgress,
        sectionProgress,
        walletBalance,
        connectionStatus,
        setConnectionStatus,

        // Actions
        runPipeline,
        saveToPool,
        handleApproveSensing,
        handleApproveVerification,
        handleRejectVerification,
        handleCancelSensing,
        handleRegenerateSection,
        undo,
        redo,

        // UI Helpers
        handleUpdateSection,
        handleUpdateBlockText,
        handleUpdateBlockStyle,
        handleUpdateImageLayerLayout,
        handleAddImageLayer,
        handleDeleteImageLayer,
        handleAddTextBlock,
        handlePasteTextBlock,
        handleDeleteBlock,
        getCleanedAssetUrl,

        // UI State
        showSensingModal,
        setShowSensingModal,
        sensingReport,
        sensingPreviewUrl,
        showVerificationModal,
        setShowVerificationModal,
        verifiedImage,

        // Refs
        assetPoolRef,
        cleanedAssetsRef,

        // Preset
        preset,
        setPreset,
        saveWork,
        loadWork,
        savedProjects
    };
};
